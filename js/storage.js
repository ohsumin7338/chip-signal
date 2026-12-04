// IndexedDB 저장소. LIVE와 FIXTURE는 서로 다른 데이터베이스를 쓴다.
// daily 저장소의 기본키가 [signal_id, record_date]이므로 같은 날짜 행이 두 개 생길 수 없다.
import { processOutcome, emptyState, compare, previousRow } from './core/engine.js';
import { validateReading, validateStatus } from './core/validator.js';

export const DB = Object.freeze({ live: 'chip-signal.live', fixture: 'chip-signal.fixture' });

function open(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('daily', { keyPath: ['signal_id', 'record_date'] });
      req.result.createObjectStore('captures', { keyPath: ['signal_id', 'record_date'] });
      req.result.createObjectStore('kv');
    };
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(new Error('브라우저 저장소를 열 수 없습니다'));
    req.onblocked = () => reject(new Error('다른 탭이 저장소를 사용 중입니다'));
  });
}

/** 저장된 내용을 그대로 믿지 않고 계약을 다시 검사한다. 깨진 행은 계산에서 빼고 따로 센다. */
export function hydrate(rows, head) {
  const state = { ...emptyState(), ...(head && typeof head === 'object' ? head : {}) };
  const good = [];
  const bad = [];
  for (const row of rows) {
    try {
      validateReading(row.reading);
      if (row.signal_id !== row.reading.signal_id || row.record_date !== row.reading.record_date || row.normalized_value !== row.reading.normalized_value || row.unit !== row.reading.unit || !row.record_id) throw new Error('행과 reading이 다릅니다');
      good.push(row);
    } catch { bad.push(row); }
  }
  state.daily_readings = good.sort((a, b) => a.record_date.localeCompare(b.record_date));
  try { if (state.current_reading) validateReading(state.current_reading); } catch { state.current_reading = null; }
  if (bad.length || !state.current_reading) {
    const last = state.daily_readings.at(-1);
    state.current_reading ??= last ? structuredClone(last.reading) : null;
    const row = state.current_reading && state.daily_readings.find((r) => r.record_date === state.current_reading.record_date);
    state.last_comparison = compare(row && previousRow(state.daily_readings, row), row);
    state.last_delta = state.last_comparison.magnitude;
  }
  if (state.status && !validateStatus(state.status)) state.status = null;
  return { state, damaged: bad.length };
}

export class Store {
  constructor(kind) { this.kind = kind; this.name = DB[kind]; this.db = null; }
  async #open() { this.db ||= open(this.name).catch((e) => { this.db = null; throw e; }); return this.db; }

  async #tx(mode, body) {
    const db = await this.#open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['daily', 'captures', 'kv'], mode);
      let result;
      let failure = null;
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(failure ?? new Error(tx.error?.name === 'QuotaExceededError' ? '브라우저 저장 공간이 부족합니다' : '저장 트랜잭션이 취소되었습니다'));
      body(tx, (v) => { result = v; }, (e) => { failure = e; tx.abort(); });
    });
  }

  /** 읽기 → 엔진 계산 → 쓰기를 한 트랜잭션에서 처리한다. 중간에 실패하면 전부 되돌아간다. */
  commit(outcome, meta) {
    return this.#tx('readwrite', (tx, done, fail) => {
      const rows = tx.objectStore('daily').getAll();
      const head = tx.objectStore('kv').get('state');
      head.onsuccess = () => {
        try {
          const before = hydrate(rows.result, head.result).state;
          const out = processOutcome(before, outcome, meta);
          done(out);
          if (out.result === 'superseded') return;
          const { daily_readings, ...rest } = out.state;
          if (out.result === 'success') {
            const { signal_id, record_date } = outcome.payload;
            tx.objectStore('daily').put(daily_readings.find((r) => r.signal_id === signal_id && r.record_date === record_date));
            if (outcome.capture) tx.objectStore('captures').put({ signal_id, record_date, saved_at: new Date().toISOString(), ...outcome.capture });
          }
          tx.objectStore('kv').put(rest, 'state');
        } catch (e) { fail(e); }
      };
    });
  }

  /** 메모리의 복사본이 아니라 저장소에서 매번 다시 읽는다. */
  load() {
    return this.#tx('readonly', (tx, done) => {
      const rows = tx.objectStore('daily').getAll();
      const caps = tx.objectStore('captures').getAll();
      const head = tx.objectStore('kv').get('state');
      head.onsuccess = () => done({ ...hydrate(rows.result, head.result), captures: caps.result });
    });
  }

  reset() {
    if (this.kind !== 'fixture') throw new Error('실제 기록은 초기화하지 않습니다');
    return this.#tx('readwrite', (tx) => { for (const s of ['daily', 'captures', 'kv']) tx.objectStore(s).clear(); });
  }
}
