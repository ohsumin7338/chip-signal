import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { queryDaily, parseDailyXml } from '../../api/_lib/ecb.js';
import { createQuoteHandler } from '../../api/quote.js';
import { parseHistoryCsv, queryHistory } from '../../api/history.js';
import { parseG17 } from '../../api/semiconductor.js';
import { outcomeFromApi } from '../../js/live-adapter.js';
import { classify } from '../../js/core/engine.js';
import { sma, volatility, sampleStd, pctChange, rangeAvailable, cross } from '../../js/analytics.js';

// 실제로 받은 ECB 응답 원본을 파서 시험에 쓴다
const XML = readFileSync(new URL('../../data/live/raw/2026-12-04.ecb-daily.xml', import.meta.url), 'utf8');
const reply = (status, body = XML, headers = {}) => async () => new Response(body, { status, headers: { 'last-modified': 'Thu, 03 Dec 2026 14:56:37 GMT', ...headers } });
const call = async (handler, { url = '/api/quote', method = 'GET' } = {}) => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = JSON.parse(b); } };
  await handler({ url, method }, res);
  return res;
};

test('정상 응답을 원본 그대로 정규화한다', async () => {
  const q = await queryDaily({ fetchImpl: reply(200) });
  assert.equal(q.ok, true);
  assert.equal(q.reading.normalized_value, 1430.79);
  assert.equal(q.reading.source_time, '2026-12-03T14:56:37.000Z');
  assert.equal(q.reading.fetched_at, q.attempt.finished_at);
});
test('Last-Modified가 없으면 원천 시각을 지어내지 않는다', async () => {
  const q = await queryDaily({ fetchImpl: async () => new Response(XML) });
  assert.equal(q.reading.source_time, null);
});
test('외부 실패 5종 분류', async () => {
  const code = async (fetchImpl, deadlineMs) => (await queryDaily({ fetchImpl, deadlineMs })).error_code;
  assert.equal(await code((u, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))), 30), 'timeout');
  assert.equal(await code(reply(401)), 'auth');
  assert.equal(await code(reply(403)), 'auth');
  assert.equal(await code(reply(429, '', { 'retry-after': '60' })), 'rate_limit');
  assert.equal(await code(async () => { throw new TypeError('fetch failed'); }), 'offline');
  for (const b of ['<html></html>', XML.replace('1430.79', 'abc'), XML.replace('1430.79', ''), XML.replace("currency='KRW'", "currency='XXX'"), XML.replace('1430.79', '0')]) assert.equal(await code(reply(200, b)), 'schema_error');
  assert.equal(await code(reply(500)), 'schema_error');
});
test('문자열 환율은 문서화된 형식일 때만 숫자로 바꾼다', () => assert.throws(() => parseDailyXml(XML.replace('1430.79', '1,430.79'))));

test('/api/quote: 캐시는 원래 조회 시각을 유지하고 동시 요청은 원천을 한 번만 부른다', async () => {
  let calls = 0; let clock = 1_000_000;
  const handler = createQuoteHandler({ query: () => { calls += 1; return queryDaily({ fetchImpl: reply(200) }); }, now: () => clock });
  const [a, b] = await Promise.all([call(handler), call(handler)]);
  assert.equal(calls, 1);
  assert.equal(a.body.reading.fetched_at, b.body.reading.fetched_at);
  clock += 10_000;
  const c = await call(handler);
  assert.equal(c.body.cache.hit, true);
  assert.equal(c.body.reading.fetched_at, a.body.reading.fetched_at);
  clock += 30_000;
  await call(handler);
  assert.equal(calls, 2);
  assert.equal(a.headers['cache-control'], 'no-store');
});
test('/api/quote: 429 뒤에는 Retry-After 동안 원천을 부르지 않는다', async () => {
  let calls = 0; let clock = 1_000_000;
  const handler = createQuoteHandler({ query: () => { calls += 1; return queryDaily({ fetchImpl: reply(429, '', { 'retry-after': '60' }) }); }, now: () => clock });
  const r = await call(handler);
  assert.equal(r.body.error_code, 'rate_limit');
  assert.equal(r.headers['retry-after'], '60');
  clock += 59_000; await call(handler); assert.equal(calls, 1);
  clock += 2_000; await call(handler); assert.equal(calls, 2);
});
test('/api/quote: GET과 허용한 지표만 받는다', async () => {
  const handler = createQuoteHandler({ query: () => assert.fail('호출하면 안 됨') });
  assert.equal((await call(handler, { method: 'POST' })).statusCode, 405);
  assert.equal((await call(handler, { url: '/api/quote?signal=https://evil.example' })).statusCode, 400);
  assert.equal((await call(handler, { url: '/api/quote?url=x' })).statusCode, 400);
});
test('서버 오류 응답이 브라우저에서 같은 코드로 분류된다', async () => {
  for (const [f, code] of [[reply(401), 'auth'], [reply(403), 'auth'], [reply(429), 'rate_limit'], [reply(200, 'x'), 'schema_error'], [async () => { throw new Error(); }, 'offline']]) {
    const r = await call(createQuoteHandler({ query: () => queryDaily({ fetchImpl: f }) }));
    assert.equal(classify(outcomeFromApi(r.body)), code);
  }
  assert.equal(classify(outcomeFromApi(null)), 'schema_error');
});
test('이력 CSV: 빈 관측은 건너뛰고 형식이 바뀌면 거부한다', async () => {
  const head = 'KEY,FREQ,CURRENCY,X,Y,Z,TIME_PERIOD,OBS_VALUE,T';
  const line = (c, d, v) => `k,D,${c},EUR,S,A,${d},${v},"a, b"`;
  const all = ['KRW', 'USD', 'JPY', 'CNY'].map((c) => line(c, '2026-12-02', '1.5'));
  const s = parseHistoryCsv([head, ...all, line('KRW', '2026-12-01', ''), line('KRW', '2026-12-03', '2')].join('\n'));
  assert.deepEqual(s.KRW, [['2026-12-02', 1.5], ['2026-12-03', 2]]);
  assert.throws(() => parseHistoryCsv([head, ...all, line('KRW', '2026-12-03', 'abc')].join('\n')));
  assert.throws(() => parseHistoryCsv('A,B\n1,2'));
  assert.equal((await queryHistory({ fetchImpl: async () => new Response('', { status: 429 }) })).error_code, 'rate_limit');
});
test('G.17: 필요한 계열만 읽고 아직 없는 달은 만들지 않는다', () => {
  const row = (id, y, n) => `"${id}"         ${y}  ${Array.from({ length: n }, (_, i) => `${100 + i}.5000`).join('  ')}`;
  const s = parseG17(['"G3344: title"', row('G3344', 2018, 12), row('G3344', 2025, 12), row('G3344', 2026, 10), row('B50001', 2025, 12), row('B50001', 2026, 10), row('G33441', 2026, 3)].join('\n'));
  assert.equal(s.G3344.length, 22);
  assert.deepEqual(s.G3344.at(-1), ['2026-10', 109.5]);
  assert.throws(() => parseG17('nothing'));
});
test('분석: 표본이 부족하면 null', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5, 6], 5), [null, null, null, null, 3, 4]);
  assert.equal(volatility(Array(20).fill(1), 20), null);
  assert.equal(volatility(Array(21).fill(1), 20).daily, 0);
  assert.ok(Math.abs(sampleStd([2, 4, 4, 4, 5, 5, 7, 9]) - 2.13809) < 1e-5);
  assert.equal(pctChange(1, 0), null);
  assert.equal(pctChange(1, undefined), null);
  assert.equal(pctChange(120, 105).toFixed(2), '14.29');
  assert.equal(rangeAvailable([['2026-01-01', 1], ['2026-01-20', 1]], '1M'), false);
  assert.equal(rangeAvailable([['2025-01-01', 1], ['2026-01-20', 1]], '1D'), false);
  assert.deepEqual(cross([['d1', 10], ['d2', 20]], [['d2', 5]]), [['d2', 4]]);
});
