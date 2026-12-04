// 공통 처리 엔진. LIVE와 FIXTURE가 같은 함수를 쓴다.
//   transport 결과(outcome) → classify → 검증 → 일별 저장/오류 기록 → 비교 재계산
// 모든 함수는 순수 함수이며, 실제 저장은 storage.js가 트랜잭션 안에서 수행한다.
import { validateReading, validateStatus, ERROR_CODES } from './validator.js';

const clone = (v) => JSON.parse(JSON.stringify(v));
export const INSUFFICIENT = Object.freeze({ state: 'insufficient', direction: null, magnitude: null, unit: null });

export function emptyState() {
  return {
    schema_version: 'chip-signal-state-v1',
    daily_readings: [],
    current_reading: null,
    status: null,
    last_delta: null,
    last_comparison: { ...INSUFFICIENT },
    last_run: null,
    sequence: 0,
    last_started_seq: 0
  };
}

// 부동소수 꼬리(예: 1430.79-1441.01)를 없앤다. 저장값의 실제 소수 자릿수까지만 계산한다.
const decimals = (n) => {
  const [base, exp] = String(n).split('e');
  return Math.max(0, (base.split('.')[1] || '').length - Number(exp || 0));
};
export function exactDiff(a, b) {
  const d = Math.min(12, Math.max(decimals(a), decimals(b)));
  return Number((a - b).toFixed(d)) + 0;
}

export function compare(previous, current) {
  if (!previous) return { ...INSUFFICIENT };
  if (previous.unit !== current.unit) return { state: 'unit_mismatch', direction: null, magnitude: null, unit: null };
  const signed = exactDiff(current.normalized_value, previous.normalized_value);
  return {
    state: 'comparable',
    direction: signed > 0 ? 'increase' : signed < 0 ? 'decrease' : 'unchanged',
    magnitude: Math.abs(signed),
    unit: current.unit
  };
}

export function previousRow(rows, current) {
  return rows
    .filter((r) => r.signal_id === current.signal_id && r.record_date < current.record_date)
    .sort((a, b) => b.record_date.localeCompare(a.record_date))[0] || null;
}

// outcome: {kind:'timeout'} | {kind:'offline'} | {kind:'http', status, headers, payload}
export function classify(outcome) {
  if (outcome.kind === 'timeout') return 'timeout';
  if (outcome.kind === 'offline') return 'offline';
  if (outcome.status === 401 || outcome.status === 403) return 'auth';
  if (outcome.status === 429) return 'rate_limit';
  if (outcome.status >= 200 && outcome.status < 300) return 'none';
  return 'schema_error'; // 공식 참조 코드와 동일: 그 밖의 응답은 계약 밖 형식으로 본다
}

export function retryAfterSeconds(outcome, nowMs = Date.now()) {
  const raw = outcome.headers?.['retry-after'];
  if (raw === undefined || raw === null || raw === '') return null;
  if (/^\d+$/.test(String(raw).trim())) return Number(raw);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - nowMs) / 1000));
}

function applySuccess(state, reading, newId) {
  const i = state.daily_readings.findIndex((r) => r.signal_id === reading.signal_id && r.record_date === reading.record_date);
  const existing = i >= 0 ? state.daily_readings[i] : null;
  const row = {
    record_id: existing ? existing.record_id : newId(reading),
    signal_id: reading.signal_id,
    record_date: reading.record_date,
    normalized_value: reading.normalized_value,
    unit: reading.unit,
    first_fetched_at: existing ? existing.first_fetched_at : reading.fetched_at,
    last_fetched_at: reading.fetched_at,
    reading: clone(reading)
  };
  if (existing) state.daily_readings[i] = row; else state.daily_readings.push(row);
  state.daily_readings.sort((a, b) => a.record_date.localeCompare(b.record_date));
  state.current_reading = clone(reading);
  state.status = { freshness: 'fresh', error_code: 'none' };
  state.last_comparison = compare(previousRow(state.daily_readings, row), row);
  state.last_delta = state.last_comparison.magnitude;
}

/**
 * 조회 한 번의 결과를 상태에 반영한다.
 * meta.started_seq: 요청 시작 순번. 더 늦게 시작한 요청이 이미 반영됐다면 이 응답은 버린다.
 */
export function processOutcome(input, outcome, meta = {}) {
  const state = clone(input);
  if (meta.started_seq && meta.started_seq < state.last_started_seq) {
    return { state, result: 'superseded', error_code: null, detail: '더 최근에 시작한 조회가 이미 반영되어 이 응답은 무시했습니다' };
  }
  let code = classify(outcome);
  let detail = outcome.detail || null;
  if (code === 'none') {
    try {
      validateReading(outcome.payload);
    } catch (e) {
      code = 'schema_error';
      detail = e.message;
    }
  }
  if (code === 'none') {
    applySuccess(state, outcome.payload, meta.record_id_for || ((r) => `${meta.mode || 'rec'}-${r.signal_id}-${r.record_date}`));
  } else {
    if (!ERROR_CODES.includes(code)) throw new TypeError(`unsupported error code: ${code}`);
    state.status = { freshness: 'stale', error_code: code }; // 값·행·비교 결과는 건드리지 않는다
  }
  if (!validateStatus(state.status)) throw new TypeError('status contract violated');
  state.sequence += 1;
  if (meta.started_seq) state.last_started_seq = meta.started_seq;
  state.last_run = {
    fixture_id: meta.fixture_id || null,
    at: meta.virtual_now || meta.at || outcome.payload?.fetched_at || null,
    outcome: code === 'none' ? 'success' : 'error',
    error_code: code,
    retry_after_seconds: retryAfterSeconds(outcome),
    detail
  };
  return { state, result: code === 'none' ? 'success' : 'error', error_code: code, detail };
}

/** 제한시간 안에 끝나지 않으면 실제로 중단하고 timeout 결과를 돌려준다. LIVE/FIXTURE 공용. */
export async function withDeadline(run, deadlineMs) {
  const controller = new AbortController();
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve({ kind: 'timeout', detail: `제한시간 ${deadlineMs}ms 초과` }); }, deadlineMs);
  });
  const work = Promise.resolve().then(() => run(controller.signal)).catch((e) => {
    if (controller.signal.aborted) return { kind: 'timeout', detail: `제한시간 ${deadlineMs}ms 초과` };
    throw e;
  });
  try { return await Promise.race([work, expired]); } finally { clearTimeout(timer); }
}
