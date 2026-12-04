import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { emptyState, processOutcome, compare, exactDiff, withDeadline } from '../../js/core/engine.js';
import { runReading } from '../../js/core/pipeline.js';
import { replayAdapter } from '../../js/replay-adapter.js';
import { validateReading, validateStatus, NORMALIZED_KEYS } from '../../js/core/validator.js';
import { kstDate, formatKst, parseKst, isTargetDay, nextEcbPublication } from '../../js/core/timezone.js';
import { hydrate } from '../../js/storage.js';

const base = new URL('../../assets/studio-task-assets/t04-real-information-board/', import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, base), 'utf8'));
const FX = Object.fromEntries(readdirSync(new URL('fixtures/', base)).map((f) => json(`fixtures/${f}`)).map((f) => [f.fixture_id, f]));
// 공식 참조 코드는 CommonJS라 격리된 컨텍스트에서 그대로 불러 동작을 비교한다
const mod = { exports: {} };
vm.runInThisContext(`(function(module){${readFileSync(new URL('adapter-reset.example.js', base), 'utf8')}\n})`)(mod);
const ref = mod.exports;

class MemoryStore {
  state = emptyState();
  async commit(outcome, meta) { const o = processOutcome(this.state, outcome, meta); this.state = o.state; return o; }
}
const replay = async (store, ids) => { for (const id of ids) await runReading(store, replayAdapter(FX[id])); return store.state; };
const A = 'T04-NORMAL-D1-A', B = 'T04-NORMAL-D1-B', D2 = 'T04-NORMAL-D2', R = 'T04-RECOVER-D2';
const FAILS = ['T04-TIMEOUT', 'T04-AUTH-401', 'T04-RATE-429', 'T04-OFFLINE', 'T04-SCHEMA-BREAK'];
const core = (s) => ({ rows: s.daily_readings.map(({ record_id, ...r }) => r), cur: s.current_reading, status: s.status, delta: s.last_delta, cmp: s.last_comparison });
const expectFixture = (s, f) => {
  const e = f.expected;
  assert.deepEqual(s.status, { freshness: e.freshness, error_code: e.error_code });
  assert.equal(s.daily_readings.length, e.row_count);
  assert.equal(s.current_reading.normalized_value, e.stored_value);
  assert.equal(s.last_delta, e.delta);
};

for (const seq of [[A], [A, B], [A, B, D2], ...FAILS.map((f) => [A, B, f]), ...FAILS.map((f) => [A, B, f, R]), [A, B, 'T04-TIMEOUT', R, R]]) {
  test(`공식 순서 ${seq.join(' → ')}: expected와 참조 구현 모두 일치`, async () => {
    const s = await replay(new MemoryStore(), seq);
    expectFixture(s, FX[seq.at(-1)]);
    assert.deepEqual(core(s), core(seq.reduce((st, id) => ref.runFixture(st, FX[id]), ref.resetEvaluationState())));
  });
}

test('같은 날짜 갱신은 record_id와 first_fetched_at을 유지하고, 다음 날짜는 새 id를 만든다', async () => {
  const store = new MemoryStore();
  const a = (await replay(store, [A])).daily_readings[0];
  const b = (await replay(store, [B])).daily_readings[0];
  assert.equal(a.record_id, b.record_id);
  assert.equal(a.first_fetched_at, b.first_fetched_at);
  assert.notEqual(a.last_fetched_at, b.last_fetched_at);
  assert.equal(b.reading.source_time, null);
  const d = (await replay(store, [D2])).daily_readings;
  assert.notEqual(d[0].record_id, d[1].record_id);
  assert.deepEqual(d[0], b);
});

test('정상값이 없을 때 실패하면 값도 행도 만들지 않는다', async () => {
  const s = await replay(new MemoryStore(), ['T04-OFFLINE']);
  assert.equal(s.current_reading, null);
  assert.equal(s.daily_readings.length, 0);
});

test('Retry-After를 관측한다', async () => assert.equal((await replay(new MemoryStore(), [A, 'T04-RATE-429'])).last_run.retry_after_seconds, 60));

test('늦게 도착한 이전 요청은 최신 값을 덮지 않는다', () => {
  const ok = (v) => ({ kind: 'http', status: 200, headers: {}, payload: { ...FX[A].payload, normalized_value: v } });
  const newer = processOutcome(emptyState(), ok(2), { started_seq: 20 });
  const older = processOutcome(newer.state, ok(1), { started_seq: 10 });
  assert.equal(older.result, 'superseded');
  assert.equal(older.state.current_reading.normalized_value, 2);
});

test('제한시간이 지나면 실제로 abort 신호를 보낸다', async () => {
  let aborted = false;
  const o = await withDeadline((sig) => new Promise(() => sig.addEventListener('abort', () => { aborted = true; })), 30);
  assert.equal(o.kind, 'timeout');
  assert.ok(aborted);
});

test('비교: 없음·단위 다름·보합·부동소수', () => {
  const r = (v, unit = 'pt') => ({ normalized_value: v, unit });
  assert.equal(compare(null, r(1)).state, 'insufficient');
  assert.deepEqual(compare(r(1, 'USD'), r(1)), { state: 'unit_mismatch', direction: null, magnitude: null, unit: null });
  assert.deepEqual(compare(r(5), r(5)), { state: 'comparable', direction: 'unchanged', magnitude: 0, unit: 'pt' });
  assert.equal(exactDiff(1430.79, 1441.01), -10.22);
  assert.equal(exactDiff(0.3, 0.1), 0.2);
});

test('검증기는 공식 스키마의 규칙과 같다', () => {
  const schema = json('normalized-reading.schema.json');
  assert.deepEqual([...NORMALIZED_KEYS].sort(), [...schema.required].sort());
  const good = FX[A].payload;
  assert.ok(validateReading(good));
  const p = schema.properties;
  const bad = {
    signal_id: ['', 'ABC', 'a'.repeat(p.signal_id.maxLength + 1)], normalized_value: ['105', null, NaN, Infinity, undefined, true],
    unit: ['', 'x'.repeat(p.unit.maxLength + 1), 1], source_name: ['', 'x'.repeat(p.source_name.maxLength + 1)],
    source_url: ['http://example.com', 'nope', 'https://example.com/?apikey=abc', 'https://u:p@localhost/', null], source_time: ['2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-08-24', 5],
    fetched_at: [null, '2026-08-24 00:00:00', 'x'], record_timezone: ['UTC'], record_date: ['2026-08-23', '2026-8-24', null]
  };
  for (const [k, vs] of Object.entries(bad)) for (const v of vs) assert.throws(() => validateReading({ ...good, [k]: v }), undefined, `${k}=${String(v)}`);
  for (const k of schema.required) { const { [k]: _, ...rest } = good; assert.throws(() => validateReading(rest), undefined, k); }
  assert.throws(() => validateReading({ ...good, extra: 1 }));
  for (const [f, e, ok] of [['fresh', 'none', true], ['stale', 'auth', true], ['fresh', 'auth', false], ['stale', 'none', false], ['stale', 'boom', false]]) assert.equal(validateStatus({ freshness: f, error_code: e }), ok);
  assert.equal(validateStatus({ freshness: 'fresh', error_code: 'none', x: 1 }), false);
});

test('KST 자정 경계와 표시 왕복', () => {
  assert.equal(kstDate('2026-12-04T14:59:59.999Z'), '2026-12-04');
  assert.equal(kstDate('2026-12-04T15:00:00.000Z'), '2026-12-05');
  assert.equal(kstDate('2026-12-31T15:00:00Z'), '2027-01-01');
  assert.equal(formatKst('2026-12-04T15:00:01Z'), '2026-12-05 00:00:01 KST');
  assert.equal(parseKst('2026-12-05 00:00:01 KST'), '2026-12-04T15:00:01.000Z');
});

test('ECB 휴무일과 서머타임을 반영한 다음 고시 예정', () => {
  assert.equal(isTargetDay('2026-12-25'), false);
  assert.equal(isTargetDay('2027-03-26'), false); // 성금요일
  assert.equal(isTargetDay('2027-03-29'), false); // 부활절 월요일
  assert.equal(nextEcbPublication('2026-12-04T16:00:00Z'), '2026-12-07T15:00:00.000Z');
  assert.equal(nextEcbPublication('2026-07-01T10:00:00Z'), '2026-07-01T14:00:00.000Z');
});

test('손상된 저장 데이터는 격리하고 남은 정상 행으로 복구한다', async () => {
  const s = await replay(new MemoryStore(), [A, B, D2]);
  const { daily_readings: rows, ...head } = s;
  const broken = structuredClone(rows);
  broken[1].normalized_value = 'x';
  const h = hydrate(broken, { ...head, current_reading: { bad: true } });
  assert.equal(h.damaged, 1);
  assert.equal(h.state.current_reading.normalized_value, 105);
  assert.equal(h.state.last_comparison.state, 'insufficient');
});
