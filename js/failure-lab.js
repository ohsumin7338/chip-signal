// Failure Lab — 공식 fixture를 실제 공통 경로(runReading → engine → IndexedDB)로 재생한다.
// expected는 판정 함수 judge()에서만 읽고, 처리 경로에는 넘기지 않는다.
import { h, $, fill, fmtValue, formatKst, statusChip, changeNode, ERROR_TEXT, NONE, table, sha256Hex } from './ui.js';
import { runReading } from './core/pipeline.js';
import { replayAdapter } from './replay-adapter.js';
import { canonicalJson } from './core/canonical.js';
import { pctChange } from './analytics.js';
import { previousRow } from './core/engine.js';
import { Store } from './storage.js';

const BASE = 'assets/studio-task-assets/t04-real-information-board/';
const A = 'T04-NORMAL-D1-A', B = 'T04-NORMAL-D1-B', D2 = 'T04-NORMAL-D2', RECOVER = 'T04-RECOVER-D2';
export const FAILURES = ['T04-TIMEOUT', 'T04-AUTH-401', 'T04-RATE-429', 'T04-OFFLINE', 'T04-SCHEMA-BREAK'];
const FAIL_CRITERION = { 'T04-TIMEOUT': 'T04-C12', 'T04-AUTH-401': 'T04-C13', 'T04-RATE-429': 'T04-C14', 'T04-OFFLINE': 'T04-C15', 'T04-SCHEMA-BREAK': 'T04-C16' };

const store = new Store('fixture');
const lab = { pkg: null, fixtures: {}, integrity: {}, path: null, log: [], verdict: null, busy: false, suite: null, idOf: {} };
let root;
let onSuite = () => {};
let ready = Promise.resolve();

export async function loadFixtures() {
  const get = async (p) => new Uint8Array(await (await fetch(BASE + p, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r; })).arrayBuffer());
  const parse = (b) => JSON.parse(new TextDecoder().decode(b));
  const [manifest, fm] = (await Promise.all([get('asset-manifest.json'), get('fixture-manifest.json')])).map(parse);
  lab.pkg = manifest.package_id;
  await Promise.all(fm.fixtures.map(async (f) => {
    const bytes = await get(`fixtures/${f.file}`);
    const doc = parse(bytes);
    const want = manifest.files.find((x) => x.path === `fixtures/${f.file}`);
    const raw = bytes.length === want.bytes && (await sha256Hex(bytes)) === want.sha256;
    const canon = `sha256-${await sha256Hex(new TextEncoder().encode(canonicalJson(doc)))}` === f.canonical_sha256;
    lab.fixtures[f.fixture_id] = doc;
    lab.integrity[f.fixture_id] = { raw, canon, ok: raw && canon && doc.fixture_id === f.fixture_id, sha: want.sha256 };
  }));
}

/** 공식 순서를 따랐을 때만 expected와 비교할 수 있다. */
export function officialPath(path) {
  const p = path.join('>');
  const base = `${A}>${B}`;
  if ([A, base, `${base}>${D2}`].includes(p)) return true;
  return FAILURES.some((f) => p === `${base}>${f}` || new RegExp(`^${base}>${f}(>${RECOVER})+$`).test(p));
}

export function judge(fixture, before, after, idOf) {
  const e = fixture.expected;
  const row = after.current_reading && after.daily_readings.find((r) => r.record_date === after.current_reading.record_date);
  const checks = [
    ['freshness', e.freshness, after.status?.freshness ?? null],
    ['error_code', e.error_code, after.status?.error_code ?? null],
    ['일별 행 수', e.row_count, after.daily_readings.length],
    ['저장값', e.stored_value, row?.normalized_value ?? null],
    ['변화 절대값', e.delta, after.last_delta]
  ];
  if (e.record_date) checks.push(['record_date', e.record_date, row?.record_date ?? null]);
  if (e.same_record_id_as) checks.push([`record_id = ${e.same_record_id_as}`, idOf[e.same_record_id_as] ?? null, row?.record_id ?? null]);
  if (e.error_code !== 'none') {
    const kept = (s) => JSON.stringify([s.daily_readings, s.current_reading, s.last_comparison]);
    checks.push(['마지막 정상값·행·비교 보존', e.preserve_last_good, kept(before) === kept(after)]);
  }
  return checks.map(([name, expected, actual]) => ({ name, expected, actual, ok: Object.is(expected, actual) }));
}

async function reset() {
  await store.reset();
  lab.path = [];
  lab.idOf = {};
  lab.verdict = null;
  lab.log.push({ at: new Date(), what: 'reset', to: '합성 평가 상태만 비움' });
  await render();
}

async function play(id) {
  const fixture = lab.fixtures[id];
  if (!lab.integrity[id]?.ok) throw new Error(`${id} 파일이 공식 해시와 다릅니다. 공식 패키지를 다시 받으세요.`);
  const before = (await store.load()).state;
  const out = await runReading(store, replayAdapter(fixture));
  const after = (await store.load()).state; // 반환값이 아니라 저장소에서 다시 읽은 상태로 판정한다
  if (lab.path) lab.path.push(id);
  const row = after.current_reading && after.daily_readings.find((r) => r.record_date === after.current_reading.record_date);
  if (out.result === 'success') lab.idOf[id] = row.record_id;
  const official = Boolean(lab.path && officialPath(lab.path));
  lab.verdict = { id, official, checks: official ? judge(fixture, before, after, lab.idOf) : [] };
  const st = (s) => (s ? `${s.freshness}/${s.error_code}` : '초기');
  lab.log.push({ at: new Date(), what: id, virtual_now: fixture.virtual_now, from: st(before.status), to: st(after.status), value: after.current_reading?.normalized_value ?? null, rows: after.daily_readings.length, ms: out.timing.request_ms, ok: official ? lab.verdict.checks.every((c) => c.ok) : null, detail: out.detail });
  await render();
  return { before, after, checks: lab.verdict.checks, official, shown: $('[data-lab="status"]', root).textContent, out };
}

async function exclusive(fn) {
  if (lab.busy) return undefined;
  lab.busy = true; lab.error = null;
  await render();
  try { return await fn(); } catch (e) { lab.error = e.message; return undefined; } finally { lab.busy = false; await render(); }
}

const sequence = (ids) => exclusive(async () => { await reset(); for (const id of ids) await play(id); });

/** 공식 시나리오 전체를 실제로 실행하고 C12~C21, C26을 관측값으로 판정한다. */
export function runSuite() {
  return exclusive(async () => {
    await ready; // 첫 화면의 실제 조회가 끝난 뒤에 시작해야 '재생 중 외부 호출'을 정확히 셀 수 있다
    const startedAt = performance.now();
    const liveStore = new Store('live');
    const liveBefore = JSON.stringify((await liveStore.load()).state.daily_readings);
    const apiCalls = () => performance.getEntriesByType('resource').filter((r) => r.startTime >= startedAt && new URL(r.name).pathname.startsWith('/api/')).length;
    const criteria = {};
    const scenarios = [];
    const put = (id, ok, observed) => { criteria[id] = { ok, observed, at: new Date().toISOString() }; };
    const pass = (steps) => steps.every((s) => s.official && s.checks.length > 0 && s.checks.every((c) => c.ok));

    await reset();
    const n = [await play(A), await play(B), await play(D2)];
    scenarios.push({ name: '정상 · 같은 날 갱신 · 다음 날 추가', ids: [A, B, D2], ok: pass(n) });
    const [, b, d] = n;
    put('T04-C20', pass(n.slice(0, 2)) && b.after.daily_readings.length === 1, `같은 날짜 2회 성공 → 행 ${b.after.daily_readings.length}건, 값 ${b.after.daily_readings[0].normalized_value}, record_id 유지`);
    put('T04-C21', pass(n) && d.after.daily_readings.length === 2 && d.after.daily_readings[0].record_id !== d.after.daily_readings[1].record_id, `다음 날짜 성공 → 행 ${d.after.daily_readings.length}건 (${d.after.daily_readings.map((r) => r.record_date).join(', ')})`);

    const kept = [], marked = [], recovered = [];
    for (const f of FAILURES) {
      await reset();
      const s = [await play(A), await play(B), await play(f)];
      const fail = s[2];
      const code = lab.fixtures[f].expected.error_code;
      put(FAIL_CRITERION[f], pass(s) && fail.shown.includes(code), `화면 상태 "${fail.shown.trim()}", 요청 ${fail.out.timing.request_ms}ms`);
      kept.push(fail.after.current_reading.normalized_value === 105 && fail.after.daily_readings.length === 1 && $('[data-lab="value"]', root).textContent.trim() === '105');
      marked.push(Boolean($('[data-lab="stale"]', root)));
      const retryShown = Boolean($('[data-act="retry"]', root));
      const r1 = await play(RECOVER);
      const r2 = await play(RECOVER);
      const next = r2.after.daily_readings.filter((r) => r.record_date === '2026-08-25').length;
      recovered.push(retryShown && pass([r1, r2]) && next === 1);
      scenarios.push({ name: `${ERROR_TEXT[code].label} → 복구 2회`, ids: [A, B, f, RECOVER, RECOVER], ok: pass([...s, r1, r2]) && next === 1 });
    }
    const all = (xs) => xs.length === 5 && xs.every(Boolean);
    put('T04-C17', all(kept), `5개 실패 중 ${kept.filter(Boolean).length}개에서 값 105와 행 1건 유지`);
    put('T04-C18', all(marked), `5개 실패 중 ${marked.filter(Boolean).length}개에서 "오래된 값" 표시 확인`);
    put('T04-C19', all(recovered), `다시 시도 → RECOVER-D2: 5개 유형 중 ${recovered.filter(Boolean).length}개가 fresh/none, 2026-08-25 행 1건(2회 재생해도 1건)`);
    const synthetic = FAILURES.every((f) => lab.integrity[f].ok) && [A, B, RECOVER].every((f) => new URL(lab.fixtures[f].payload.source_url).hostname.endsWith('.invalid'));
    const liveSame = JSON.stringify((await liveStore.load()).state.daily_readings) === liveBefore;
    const calls = apiCalls();
    put('T04-C26', synthetic && liveSame && calls === 0, `공식 해시 일치, 재생 중 /api 호출 ${calls}건, 실제 기록 ${liveSame ? '변화 없음' : '변경됨'}`);
    lab.suite = { at: new Date().toISOString(), scenarios, criteria };
    onSuite(lab.suite);
    return lab.suite;
  });
}

const cell = (v) => (v === null || v === undefined ? '없음' : String(v));

async function render() {
  if (!root) return;
  const { state } = await store.load();
  const cur = state.current_reading;
  const row = cur && state.daily_readings.find((r) => r.record_date === cur.record_date);
  const stale = state.status?.freshness === 'stale';
  const prev = row && previousRow(state.daily_readings, row);
  const last = state.last_run;
  const btn = (label, fn, extra = {}) => h('button', { type: 'button', disabled: lab.busy, onclick: fn, ...extra }, label);
  const focusKey = document.activeElement?.dataset?.key;

  fill(root,
    h('div', { class: 'fixture-banner' }, h('b', {}, 'SYNTHETIC FIXTURE MODE'), h('span', {}, '공식 합성 지표(pt)와 가상 시계만 사용합니다. 실제 환율 기록과 저장소가 분리되어 있고 외부 API를 호출하지 않습니다.')),
    h('div', { class: 'lab-grid' },
      h('section', { class: 'panel' },
        h('h2', {}, '재생'),
        h('div', { class: 'btn-row' },
          btn('전체 공식 시나리오 검사', () => runSuite(), { class: 'primary', data: { key: 'suite' } }),
          btn('정상 시나리오', () => sequence([A, B, D2]), { data: { key: 'normal' } }),
          btn('초기화', () => exclusive(reset), { data: { key: 'reset' } })),
        h('h3', {}, '실패 유형 5가지'),
        h('p', { class: 'note' }, '초기화 → D1-A → D1-B로 정상값 105를 만든 뒤 실패를 재생합니다.'),
        h('div', { class: 'fail-list' }, FAILURES.map((f) => {
          const code = lab.fixtures[f]?.expected.error_code;
          return btn([h('b', {}, ERROR_TEXT[code]?.label ?? f), h('code', {}, f)], () => sequence([A, B, f]), { class: `fail-btn ${last?.fixture_id === f ? 'on' : ''}`, data: { key: f } });
        })),
        h('h3', {}, '개별 fixture'),
        h('div', { class: 'btn-row' },
          h('select', { id: 'fixture-pick', 'aria-label': '재생할 fixture', disabled: lab.busy, onchange: (e) => { lab.pick = e.target.value; } }, Object.keys(lab.fixtures).sort().map((id) => h('option', { value: id, selected: id === lab.pick }, id))),
          btn('현재 상태에 재생', () => exclusive(() => play($('#fixture-pick').value)), { data: { key: 'one' } })),
        lab.error && h('p', { class: 'error-text', role: 'alert' }, lab.error)),

      h('section', { class: `panel lab-state ${stale ? 'is-stale' : ''}`, 'aria-live': 'polite' },
        h('div', { class: 'lab-head' }, h('h2', {}, '처리 결과'), h('span', { data: { lab: 'status' } }, statusChip(state.status, {}))),
        h('div', { class: 'lab-value' }, h('span', { class: 'big', data: { lab: 'value' } }, cur ? fmtValue(cur.normalized_value) : NONE), cur && h('span', { class: 'unit' }, cur.unit),
          stale && cur && h('span', { class: 'stale-tag', data: { lab: 'stale' } }, '오래된 값 · 마지막 정상값')),
        stale && h('div', { class: 'stale-box' }, h('div', {}, h('b', {}, ERROR_TEXT[state.status.error_code].label), h('p', {}, ERROR_TEXT[state.status.error_code].help), last?.retry_after_seconds !== null && last?.retry_after_seconds !== undefined && h('p', {}, `Retry-After ${last.retry_after_seconds}초 (원천 헤더 관측값)`), last?.detail && h('p', { class: 'dim' }, last.detail)),
          btn('다시 시도', () => exclusive(() => play(RECOVER)), { class: 'primary', data: { act: 'retry', key: 'retry' }, title: 'T04-RECOVER-D2 재생' })),
        h('dl', { class: 'kv' }, [
          ['fixture ID', last?.fixture_id ?? '없음'], ['virtual_now', last?.at ?? '없음'],
          ['일별 행 수', `${state.daily_readings.length}건`], ['record_id', row?.record_id ?? '없음'],
          ['record_date', row?.record_date ?? '없음'], ['source_time', cur ? cell(cur.source_time ?? 'null (원본 그대로 보존)') : '없음'],
          ['이전 날짜 대비', changeNode(state.last_comparison)], ['수익률(참고)', prev ? `${pctChange(row.normalized_value, prev.normalized_value).toFixed(2)}%` : '계산 불가']
        ].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),

      h('section', { class: 'panel' },
        h('h2', {}, '예상 결과와 비교'),
        !lab.verdict && h('p', { class: 'empty' }, 'fixture를 재생하면 실제 처리 결과를 공식 예상값과 항목별로 비교합니다.'),
        lab.verdict && !lab.verdict.official && h('p', { class: 'empty' }, `${lab.verdict.id}: 공식 재생 순서가 아니어서 예상값과 비교하지 않았습니다. 초기화 후 다시 재생하세요.`),
        lab.verdict?.official && table(['항목', '예상', '실제', '판정'], lab.verdict.checks.map((c) => h('tr', {}, h('td', {}, c.name), h('td', { class: 'mono' }, cell(c.expected)), h('td', { class: 'mono' }, cell(c.actual)), h('td', { class: c.ok ? 'ok-text' : 'error-text' }, c.ok ? '✓ 일치' : '✕ 불일치'))), { cls: 'compact' })),

      h('section', { class: 'panel wide' },
        h('div', { class: 'lab-head' }, h('h2', {}, '상태 전이 로그'), h('span', { class: 'dim' }, `${lab.log.length}건`)),
        lab.log.length ? table([{ t: '실행 시각' }, 'fixture', 'virtual_now', '전이', { t: '값', num: true }, { t: '행', num: true }, { t: '요청', num: true }, '판정'], lab.log.slice(-60).reverse().map((l) => h('tr', { class: l.what === 'reset' ? 'sep' : null },
          h('td', { class: 'mono' }, formatKst(l.at).slice(11, 19)), h('td', { class: 'mono' }, l.what), h('td', { class: 'mono' }, l.virtual_now ?? ''), h('td', { class: 'mono' }, l.from ? `${l.from} → ${l.to}` : l.to),
          h('td', { class: 'num' }, l.what === 'reset' ? '' : cell(l.value)), h('td', { class: 'num' }, l.rows ?? ''), h('td', { class: 'num' }, l.ms === undefined ? '' : `${l.ms}ms`), h('td', { class: l.ok ? 'ok-text' : l.ok === false ? 'error-text' : 'dim' }, l.what === 'reset' ? '' : l.ok === null ? '비교 안 함' : l.ok ? '✓' : '✕'))), { cls: 'compact scroll' })
          : h('p', { class: 'empty' }, '아직 실행하지 않았습니다.')),

      h('section', { class: 'panel wide' },
        h('h2', {}, '공식 패키지와 시나리오'),
        h('p', { class: 'note mono' }, lab.pkg),
        h('div', { class: 'two' },
          table(['fixture', '원본 SHA-256', '정규화 SHA-256'], Object.keys(lab.fixtures).sort().map((id) => h('tr', {}, h('td', { class: 'mono' }, id), ...['raw', 'canon'].map((k) => h('td', { class: lab.integrity[id][k] ? 'ok-text' : 'error-text' }, lab.integrity[id][k] ? '✓ 일치' : '✕ 불일치')))), { cls: 'compact' }),
          lab.suite ? table(['시나리오', '단계', '결과'], lab.suite.scenarios.map((s) => h('tr', {}, h('td', {}, s.name), h('td', { class: 'num' }, s.ids.length), h('td', { class: s.ok ? 'ok-text' : 'error-text' }, s.ok ? '✓ 통과' : '✕ 실패'))), { cls: 'compact', caption: `마지막 전체 검사 ${formatKst(lab.suite.at)}` })
            : h('p', { class: 'empty' }, '전체 공식 시나리오 검사를 실행하면 정상·실패·복구 결과가 여기에 표시됩니다.')))));
  if (focusKey) $(`[data-key="${focusKey}"]`, root)?.focus();
}

export async function mountLab(el, { suiteDone, ready: whenReady }) {
  ready = whenReady;
  root = el;
  onSuite = suiteDone;
  try { await loadFixtures(); await render(); } catch (e) { fill(root, h('p', { class: 'error-text', role: 'alert' }, `공식 fixture를 불러오지 못했습니다: ${e.message}`)); }
}
