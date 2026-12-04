// 설치된 Edge/Chrome으로 실제 화면을 조작하는 검사. 결과는 tests/evidence/browser.json에 남긴다.
// [실제 원천]은 ECB·연준을 실제로 호출하고, [모의 원천]은 시험용 서버 응답을 쓴다(실제 기록 파일은 건드리지 않음).
import { chromium } from 'playwright-core';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createServer } from '../../scripts/dev-server.mjs';
import { createQuoteHandler } from '../../api/quote.js';
import { queryDaily } from '../../api/_lib/ecb.js';

const root = new URL('../../', import.meta.url);
const shots = new URL('tests/evidence/screens/', root);
await mkdir(shots, { recursive: true });
const XML = await readFile(new URL('data/live/raw/2026-12-04.ecb-daily.xml', root), 'utf8');

const listen = async (opts) => { const s = (await createServer(opts)).listen(0, '127.0.0.1'); await new Promise((r) => { s.once('listening', r); }); return { s, url: `http://127.0.0.1:${s.address().port}/` }; };
const mock = { now: '2026-12-04T03:00:00Z', mode: 'ok', rate: '1430.79', calls: 0 };
const mockFetch = async () => {
  mock.calls += 1;
  if (mock.mode === 'offline') throw new TypeError('down');
  if (mock.mode === 'timeout') return new Promise(() => {});
  if (mock.mode === 'auth') return new Response('', { status: 401 });
  if (mock.mode === 'rate_limit') return new Response('', { status: 429, headers: { 'retry-after': '5' } });
  return new Response(mock.mode === 'schema_error' ? '<changed/>' : XML.replace('1430.79', mock.rate), { headers: { 'last-modified': 'Thu, 03 Dec 2026 14:56:37 GMT' } });
};
// 요청마다 새 핸들러: 서버 캐시 없이 매번 모의 원천까지 간다
const quote = (req, res) => createQuoteHandler({ query: () => queryDaily({ fetchImpl: mockFetch, deadlineMs: 300, now: () => new Date(mock.now) }) })(req, res);
const live = await listen();
const fake = await listen({ handlers: { quote } });

const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
const results = [];
const t = async (name, fn) => {
  const started = Date.now();
  try { const observed = await fn(); results.push({ name, ok: true, observed: observed ?? null, ms: Date.now() - started }); console.log(`OK   ${name}${observed ? ` — ${observed}` : ''}`); } catch (e) { results.push({ name, ok: false, observed: e.message.split('\n').slice(0, 6).join(' '), ms: Date.now() - started }); console.log(`FAIL ${name}\n     ${e.message}`); }
};
const open = async (base, size = { width: 1366, height: 768 }) => {
  const ctx = await browser.newContext({ viewport: size });
  const page = await ctx.newPage();
  page.problems = []; page.hosts = new Set();
  page.on('pageerror', (e) => page.problems.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') page.problems.push(m.text()); });
  page.on('requestfailed', (r) => page.problems.push(`requestfailed ${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
  page.on('request', (r) => page.hosts.add(new URL(r.url()).host));
  await page.goto(base);
  return page;
};
const settled = (p) => p.waitForFunction(() => document.documentElement.dataset.ready && !document.querySelector('#refresh').textContent.includes('조회 중'), null, { timeout: 20000 });
const status = (p) => p.locator('#top-status').innerText();
const go = (p, v) => p.evaluate((x) => { location.hash = x; }, v);
const rows = (p) => p.evaluate(() => new Promise((ok) => { const q = indexedDB.open('chip-signal.live'); q.onsuccess = () => { const g = q.result.transaction('daily').objectStore('daily').getAll(); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; }));
let skew = 0; // 10초 연속 조회 제한을 기다리지 않고 시계를 앞으로 옮긴다
const again = async (p) => { skew += 60_000; await p.clock.setFixedTime(Date.now() + skew); await p.click('#refresh'); await settled(p); };

await t('[실제 원천] 첫 방문에서 조회·저장·정합성 일치, 외부 직접 호출 없음', async () => {
  const p = await open(live.url);
  await settled(p);
  assert.match(await status(p), /fresh \/ none/);
  await go(p, 'integrity');
  await p.waitForSelector('[data-integrity="true"]');
  await go(p, 'market'); await p.waitForSelector('#mk-price svg');
  await go(p, 'semiconductor'); await p.waitForSelector('#semi-chart svg', { timeout: 20000 });
  assert.equal(p.hosts.size, 1, [...p.hosts].join());
  assert.deepEqual(p.problems, []);
  return `값 ${await p.locator('[data-record="live"] [data-f="normalized_value"]').textContent()}`;
});
await t('[실제 원천] Audit 검사 실행: NOT_MET 0건, 미검증은 미검증으로 남음', async () => {
  const p = await open(live.url); await settled(p);
  await go(p, 'audit'); await p.waitForSelector('#run-audit'); await p.click('#run-audit');
  await p.waitForFunction(() => document.querySelector('#run-audit')?.textContent === '지금 검사 실행' && document.querySelector('[data-id="T04-C19"]')?.dataset.state === 'met', null, { timeout: 30000 });
  const c = async (k) => Number(await p.locator(`[data-count="${k}"]`).textContent());
  const [met, no, un] = [await c('met'), await c('not_met'), await c('unknown')];
  assert.equal(met + no + un, 35); assert.equal(no, 0);
  for (const id of ['01', '22', '23', '24', '27', '28', '34', '35']) assert.notEqual(await p.locator(`[data-id="T04-C${id}"]`).getAttribute('data-state'), 'not_met');
  return `MET ${met}, NOT_MET ${no}, 미검증 ${un}`;
});
for (const [w, hgt] of [[1366, 768], [1920, 1080], [390, 844]]) {
  await t(`[실제 원천] ${w}×${hgt} 전체 화면: 가로 넘침·콘솔 오류 없음`, async () => {
    const p = await open(live.url, { width: w, height: hgt }); await settled(p);
    await p.waitForSelector('#ov-chart svg', { timeout: 20000 });
    for (const v of ['overview', 'market', 'semiconductor', 'records', 'integrity', 'lab', 'audit']) {
      await go(p, v); await p.waitForTimeout(v === 'semiconductor' ? 1500 : 250);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} 가로 넘침`);
      await p.screenshot({ path: decodeURIComponent(new URL(`${w}-${v}.png`, shots).pathname.slice(1)) });
    }
    assert.deepEqual(p.problems, []);
  });
}

const p = await open(fake.url); await settled(p);
await t('[모의 원천] 같은 KST 날짜 3회 성공 → 1행, record_id 유지', async () => {
  const a = await rows(p);
  mock.now = '2026-12-04T09:00:00Z'; mock.rate = '1432.5'; await again(p);
  mock.now = '2026-12-04T14:59:59Z'; mock.rate = '1433.01'; await again(p);
  const b = await rows(p);
  assert.equal(b.length, 1); assert.equal(a[0].record_id, b[0].record_id); assert.equal(a[0].first_fetched_at, b[0].first_fetched_at); assert.equal(b[0].normalized_value, 1433.01);
  return '23:59:59 KST까지 1행';
});
await t('[모의 원천] KST 자정이 지나면 새 행, 이전 행 보존, 변화량·화면 일치', async () => {
  mock.now = '2026-12-04T15:00:00Z'; mock.rate = '1440.02'; await again(p);
  const b = await rows(p);
  assert.deepEqual(b.map((r) => [r.record_date, r.normalized_value]), [['2026-12-04', 1433.01], ['2026-12-05', 1440.02]]);
  assert.match(await p.locator('.strip').first().innerText(), /KST 전일 대비\s+▲ \+7\.01 KRW\/EUR/);
  return '▲ +7.01 KRW/EUR';
});
await t('[모의 원천] 새로고침 뒤에도 기록 유지', async () => {
  mock.now = '2026-12-04T15:05:00Z'; await p.reload(); await settled(p);
  assert.equal((await rows(p)).length, 2);
});
for (const code of ['timeout', 'auth', 'rate_limit', 'offline', 'schema_error']) {
  await t(`[모의 원천] 실제 조회 경로의 ${code}: 값·행 유지, stale 표시, 다시 시도로 회복`, async () => {
    const before = JSON.stringify(await rows(p));
    mock.mode = code; await again(p);
    assert.match(await status(p), new RegExp(`stale / ${code}`));
    assert.equal(await p.locator('[data-record="live"] [data-f="normalized_value"]').textContent(), '1,440.02');
    assert.equal(await p.locator('#view-overview .stale-tag').count(), 1);
    assert.equal(JSON.stringify(await rows(p)), before);
    mock.mode = 'ok'; skew += 60_000; await p.clock.setFixedTime(Date.now() + skew);
    await p.locator('#view-overview .stale-box button').click(); await settled(p);
    assert.match(await status(p), /fresh \/ none/);
    assert.equal((await rows(p)).length, 2);
  });
}
await t('[모의 원천] 저장 실패는 성공으로 표시하지 않고 기존 기록을 지킨다', async () => {
  const before = JSON.stringify(await rows(p));
  await p.evaluate(() => { window.realPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function put() { throw new DOMException('full', 'QuotaExceededError'); }; });
  mock.rate = '9999'; await again(p);
  assert.match(await p.locator('#view-overview').innerText(), /저장하지 못했습니다/);
  assert.ok(!(await p.locator('#view-overview').innerText()).includes('9,999'));
  await p.evaluate(() => { IDBObjectStore.prototype.put = window.realPut; });
  assert.equal(JSON.stringify(await rows(p)), before);
  mock.rate = '1440.02';
});
await t('[모의 원천] 두 탭이 동시에 조회해도 같은 날짜는 1행', async () => {
  const q = await p.context().newPage(); await q.goto(fake.url); await settled(q);
  skew += 60_000;
  for (const x of [p, q]) await x.clock.setFixedTime(Date.now() + skew);
  await Promise.all([p.click('#refresh'), q.click('#refresh')]); await settled(p); await settled(q);
  assert.equal((await rows(p)).length, 2); await q.close();
});
await t('[모의 원천] 한 번도 성공한 적 없으면 숫자 대신 데이터 없음', async () => {
  mock.mode = 'offline';
  const n = await open(fake.url); await settled(n);
  assert.match(await n.locator('[data-record="live"]').innerText(), /데이터 없음/);
  assert.equal((await rows(n)).length, 0); mock.mode = 'ok';
});
await t('Failure Lab: 초기화해도 실제 기록은 그대로이고 외부 조회가 없다', async () => {
  const before = JSON.stringify(await rows(p)); const calls = mock.calls;
  await go(p, 'lab'); await p.click('[data-key="T04-TIMEOUT"]');
  await p.waitForSelector('[data-act="retry"]:not([disabled])', { timeout: 10000 });
  assert.match(await p.locator('[data-lab="status"]').innerText(), /stale \/ timeout/);
  assert.equal(await p.locator('[data-lab="value"]').innerText(), '105');
  await p.click('[data-act="retry"]');
  await p.waitForFunction(() => document.querySelector('[data-lab="value"]').textContent === '120');
  assert.match(await p.locator('.lab-state').innerText(), /2건[\s\S]*2026-08-25[\s\S]*\+15 pt[\s\S]*14\.29%/);
  await p.click('[data-key="reset"]'); await p.waitForFunction(() => document.querySelector('[data-lab="value"]').textContent === '데이터 없음');
  assert.equal(JSON.stringify(await rows(p)), before); assert.equal(mock.calls, calls);
  assert.ok(await p.locator('#refresh').isDisabled());
});
await t('[시험용 가짜 영수증] 2건이 모두 맞을 때만 C22~C24가 MET, 값이 어긋나면 NOT_MET', async () => {
  const ev = JSON.parse(await readFile(new URL('data/live/evidence.json', root), 'utf8'));
  const a = structuredClone(ev.records[0]);
  const b = structuredClone(a);
  b.record_date = b.reading.record_date = '2026-12-05'; b.record_id = 'live-test-2'; b.reading.fetched_at = b.attempt.finished_at = '2026-12-05T01:00:00.000Z';
  const seal = (r, at) => { r.receipt = { status: 'confirmed', server_created_at: at, payload: { source_url: r.reading.source_url, source_observed_at: r.reading.source_time, normalized_value: r.normalized_value, unit: r.unit } }; };
  seal(a, '2026-12-04T14:30:00.000Z'); seal(b, '2026-12-05T01:05:00.000Z');
  const states = async (records) => {
    const ctx = await browser.newContext(); const x = await ctx.newPage();
    await x.route('**/data/live/evidence.json', (r) => r.fulfill({ json: { ...ev, records } }));
    await x.goto(fake.url); await settled(x); await x.waitForSelector('[data-id="T04-C22"]', { state: 'attached' }); await x.waitForTimeout(1200);
    const s = await x.evaluate(() => ['22', '23', '24'].map((n) => document.querySelector(`[data-id="T04-C${n}"]`).dataset.state)); await ctx.close(); return s;
  };
  assert.deepEqual(await states([a, b]), ['met', 'met', 'met']);
  const bad = structuredClone(b); bad.receipt.payload.normalized_value = 1;
  assert.deepEqual(await states([a, bad]), ['met', 'not_met', 'met']);
  return '보합(0) 변화도 그대로 계산';
});

await browser.close(); live.s.close(); fake.s.close(); live.s.closeAllConnections(); fake.s.closeAllConnections();
const failed = results.filter((r) => !r.ok).length;
await writeFile(new URL('tests/evidence/browser.json', root), `${JSON.stringify({ checked_at: new Date().toISOString(), total: results.length, failed, results }, null, 2)}\n`);
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
