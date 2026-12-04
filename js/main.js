import { h, $, $$, fill, fmtValue, fmtFixed, formatKst, changeNode, pctNode, statusChip, table, download, getJson, ERROR_TEXT, NONE, parseValue } from './ui.js';
import { Store } from './storage.js';
import { liveAdapter } from './live-adapter.js';
import { runReading } from './core/pipeline.js';
import { compare, previousRow } from './core/engine.js';
import { SIGNAL } from './core/signal.js';
import { kstDate, addDays, nextEcbPublication } from './core/timezone.js';
import { validateReading } from './core/validator.js';
import { pctChange, sma, simpleReturns, volatility, RANGES, rangeStart, rangeAvailable, cross } from './analytics.js';
import { renderChart, sparkline } from './charts.js';
import { inspect } from './integrity.js';
import { mountLab, runSuite } from './failure-lab.js';
import { renderAudit } from './audit.js';

const C = { price: '#3d8bea', ma5: '#d9772e', ma20: '#c94b9b' };
const MIN_REFRESH_MS = 10_000;
const AUTO_REFRESH_MS = 5 * 60_000;
const VIEWS = ['overview', 'market', 'semiconductor', 'records', 'integrity', 'lab', 'audit'];

const store = new Store('live');
const app = {
  view: 'overview', state: null, captures: [], damaged: 0, busy: false, lastClick: 0, blockedUntil: 0,
  session: null, storageError: null, history: null, semi: null, evidence: null, registry: null, security: null,
  range: '3M', inspectTarget: 'live', integrity: null, evidenceChecks: [], suite: null, auditBusy: false
};
const el = (v) => $(`#view-${v}`);

/* ── 조회 ─────────────────────────────────────────────── */
async function reload() {
  const { state, captures, damaged } = await store.load();
  Object.assign(app, { state, captures, damaged });
}

async function refresh({ manual = false } = {}) {
  if (app.busy) return;
  const now = Date.now();
  if (manual && now < app.blockedUntil) return notice(`원천이 요청한 대기 시간이 ${Math.ceil((app.blockedUntil - now) / 1000)}초 남았습니다.`);
  if (manual && now - app.lastClick < MIN_REFRESH_MS) return notice('방금 조회했습니다. 10초 뒤에 다시 시도하세요.');
  app.lastClick = now;
  app.busy = true;
  app.storageError = null;
  notice('');
  renderLive();
  try {
    const out = await runReading(store, liveAdapter());
    app.session = { result: out.result, error_code: out.error_code, timing: out.timing, cacheHit: Boolean(out.outcome.capture?.cache?.hit), at: new Date().toISOString() };
    const wait = out.state.last_run?.retry_after_seconds;
    app.blockedUntil = out.error_code === 'rate_limit' ? Date.now() + (wait ?? 60) * 1000 : 0;
    await reload();
  } catch (e) {
    // 저장이 끝나지 않았으면 성공으로 표시하지 않는다. 기존 기록은 트랜잭션이 보호한다.
    app.storageError = e.message;
    app.session = { result: 'storage_error', error_code: null, timing: null, at: new Date().toISOString() };
  }
  app.busy = false;
  renderLive();
  await runIntegrity();
}

function notice(text) { fill($('#notice'), text ? h('div', { class: 'stale-box' }, text) : null); }

/* ── 머리글 ───────────────────────────────────────────── */
function renderTop() {
  const fixture = app.view === 'lab';
  fill($('#mode'), h('a', { href: '#overview', class: fixture ? '' : 'on', 'aria-current': fixture ? null : 'true' }, 'LIVE'), h('a', { href: '#lab', class: fixture ? 'on fixture' : '', 'aria-current': fixture ? 'true' : null }, 'FIXTURE'));
  fill($('#top-status'), fixture ? h('span', { class: 'chip stale' }, '합성 데이터') : statusChip(app.state?.status, { busy: app.busy }));
  $('#last-ok').textContent = formatKst(app.state?.current_reading?.fetched_at) ?? '없음';
  const b = $('#refresh');
  b.disabled = app.busy || fixture;
  b.title = fixture ? 'FIXTURE 모드에서는 외부 조회를 하지 않습니다' : '';
  b.textContent = app.busy ? '조회 중…' : '새로고침';
}

/* ── Overview ─────────────────────────────────────────── */
function failureBox() {
  const st = app.state?.status;
  if (app.storageError) return h('div', { class: 'stale-box', role: 'alert' }, h('div', {}, h('b', {}, '저장하지 못했습니다'), h('p', {}, `${app.storageError}. 기존 기록은 그대로입니다.`)), retryButton());
  if (st?.freshness !== 'stale') return null;
  const run = app.state.last_run;
  return h('div', { class: 'stale-box', role: 'alert' }, h('div', {}, h('b', {}, `${ERROR_TEXT[st.error_code].label} (${st.error_code})`), h('p', {}, ERROR_TEXT[st.error_code].help),
    h('p', { class: 'dim' }, `실패한 조회: ${formatKst(run?.at) ?? '알 수 없음'}${run?.retry_after_seconds ? ` · Retry-After ${run.retry_after_seconds}초` : ''}${run?.detail ? ` · ${run.detail}` : ''}`)), retryButton());
}
const retryButton = () => h('button', { type: 'button', class: 'primary', disabled: app.busy, onclick: () => refresh({ manual: true }) }, '다시 시도');

function renderOverview() {
  const s = app.state;
  const r = s?.current_reading;
  const row = r && s.daily_readings.find((x) => x.record_date === r.record_date);
  const prev = row && previousRow(s.daily_readings, row);
  const cap = r && app.captures.find((c) => c.record_date === r.record_date);
  const krw = app.history?.ok ? app.history.series.KRW : null;
  const [h1, h0] = krw ? [krw.at(-1), krw.at(-2)] : [];
  const stale = s?.status?.freshness === 'stale';
  const f = (name, text) => h('span', { data: { f: name } }, text);
  const prevLabel = prev && addDays(prev.record_date, 1) === row.record_date ? '전일 대비' : '이전 기록 대비';

  fill(el('overview'),
    h('section', { class: `panel quote ${stale ? 'is-stale' : ''}`, data: { record: 'live' }, 'aria-live': 'polite' },
      h('div', { class: 'quote-main' },
        h('div', { class: 'quote-name' }, h('b', {}, 'EUR / KRW'), h('span', { class: 'dim' }, 'ECB 유로 기준환율')),
        h('div', {}, r ? [h('span', { class: 'big', data: { f: 'normalized_value' } }, fmtValue(r.normalized_value)), h('span', { class: 'unit', data: { f: 'unit' } }, r.unit)] : h('span', { class: 'big dim' }, app.busy ? '조회 중' : NONE)),
        stale && r && h('div', {}, h('span', { class: 'stale-tag' }, '오래된 값 · 마지막 정상값')),
        h('div', {}, h('span', { class: 'dim' }, '직전 고시 대비 '), h1 && h0 ? [pctNode(pctChange(h1[1], h0[1])), h('span', { class: 'dim' }, ` (${h0[0]} → ${h1[0]})`)] : h('span', { class: 'dim' }, app.history === null ? '불러오는 중' : NONE)),
        h('p', { class: 'note' }, '1유로를 사는 데 필요한 원화입니다. 오르면 원화 약세를 뜻합니다.')),
      h('div', { class: 'quote-src' }, r ? h('dl', { class: 'kv' }, [
        ['출처', [f('source_name', r.source_name)]],
        ['출처 URL', h('a', { href: r.source_url, target: '_blank', rel: 'noreferrer', data: { f: 'source_url' } }, r.source_url)],
        ['원천 고시 시각', r.source_time ? f('source_time', formatKst(r.source_time)) : h('span', { class: 'warn-text' }, '원천이 제공하지 않음')],
        ['환율 기준일', cap?.source?.reference_date ?? '—'],
        ['조회 시각', [f('fetched_at', formatKst(r.fetched_at)), app.session?.cacheHit && h('span', { class: 'dim' }, ' · 서버가 30초 이내 응답을 재사용함(새 조회 아님)')]],
        ['기준 시간대', f('record_timezone', r.record_timezone)],
        ['저장 날짜', f('record_date', r.record_date)],
        ['데이터 유형', '일별 기준환율(실시간 시세 아님)'],
        ['지표 ID', f('signal_id', r.signal_id)]
      ].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : h('p', { class: 'empty' }, '정상 조회가 한 번 끝나면 출처와 시각이 표시됩니다.'))),
    failureBox(),
    app.damaged > 0 && h('div', { class: 'stale-box' }, `저장된 기록 ${app.damaged}건이 계약과 맞지 않아 계산에서 제외했습니다.`),
    h('section', { class: 'panel strip' },
      h('div', {}, h('small', {}, `KST ${prevLabel}`), h('b', {}, row ? changeNode(s.last_comparison) : '—'), h('em', {}, prev ? `${prev.record_date} 기록과 비교` : '다음 날짜에 조회하면 계산')),
      h('div', {}, h('small', {}, 'KST 기록 기준 수익률'), h('b', {}, prev ? pctNode(pctChange(row.normalized_value, prev.normalized_value)) : h('span', { class: 'dim' }, '계산 불가')), h('em', {}, '저장값으로 계산')),
      h('div', {}, h('small', {}, '수집 상태'), h('b', {}, s?.status ? ERROR_TEXT[s.status.error_code].label : '미조회'), h('em', {}, '최근 조회 1회 기준')),
      h('div', {}, h('small', {}, '일별 기록'), h('b', {}, `${s?.daily_readings.length ?? 0}건`), h('em', {}, '이 브라우저에 저장')),
      h('div', {}, h('small', {}, '거래량'), h('b', { class: 'dim' }, '제공 안 함'), h('em', {}, '원천에 없는 항목'))),
    h('section', { class: 'panel' },
      h('div', { class: 'head-row' }, h('h2', {}, 'EUR/KRW 추세'), rangeControl()),
      h('div', { class: 'chart', id: 'ov-chart' })),
    h('section', { class: 'panel' }, h('div', { class: 'head-row' }, h('h2', {}, '평가용 확정 기록'), h('a', { href: '#records' }, '계산 근거 보기')), evidenceBrief()));
  drawPrice($('#ov-chart'), { ma: false, height: 220 });
}

function rangeControl() {
  const pts = app.history?.ok ? app.history.series.KRW : null;
  return h('div', { class: 'seg', role: 'group', 'aria-label': '기간' }, Object.keys(RANGES).map((k) => {
    const on = Boolean(pts && rangeAvailable(pts, k));
    return h('button', { type: 'button', disabled: !on, 'aria-pressed': String(app.range === k), title: k === '1D' ? '원천이 하루 한 번만 고시해 장중 데이터가 없습니다' : null, data: { range: k }, onclick: () => { app.range = k; renderOverview(); renderMarket(); $(`#view-${app.view} [data-range="${k}"]`)?.focus(); } }, k);
  }));
}

function slice() {
  const pts = app.history.series.KRW;
  const from = rangeStart(pts, app.range);
  const vals = pts.map((p) => p[1]);
  return { pts, vals, from, labels: pts.slice(from).map((p) => p[0]) };
}
function drawPrice(host, { ma, height }) {
  if (!app.history) return fill(host, h('p', { class: 'empty' }, '과거 고시값을 불러오는 중입니다.'));
  if (!app.history.ok) return fill(host, historyError());
  const { vals, from, labels } = slice();
  const series = [{ name: '기준환율', short: '환율', color: C.price, values: vals.slice(from) }];
  if (ma) series.push({ name: '5영업일 이동평균', short: 'MA5', color: C.ma5, values: sma(vals, 5).slice(from) }, { name: '20영업일 이동평균', short: 'MA20', color: C.ma20, dash: '6 4', values: sma(vals, 20).slice(from) });
  return renderChart(host, { title: 'EUR/KRW 기준환율', labels, series, unit: SIGNAL.unit, height });
}
const historyError = () => h('div', { class: 'stale-box' }, h('div', {}, h('b', {}, `과거 고시값: ${ERROR_TEXT[app.history.error_code]?.label ?? '불러오지 못함'}`), h('p', {}, '현재값과 저장된 기록에는 영향이 없습니다.')), h('button', { type: 'button', onclick: loadHistory }, '다시 불러오기'));

/* ── Market Analysis ──────────────────────────────────── */
function renderMarket() {
  const host = el('market');
  const head = h('div', { class: 'view-head' }, h('h1', {}, 'Market Analysis'), h('p', { class: 'note' }, 'ECB가 영업일마다 고시한 과거 기준환율입니다. 직접 수집한 KST 일별 기록과는 별도 데이터입니다.'));
  if (!app.history?.ok) return fill(host, head, app.history ? historyError() : h('p', { class: 'empty' }, '과거 고시값을 불러오는 중입니다.'));
  const { vals, from, labels } = slice();
  const win = vals.slice(from);
  const vol = volatility(vals, 20);
  const hi = Math.max(...win), lo = Math.min(...win);
  const ret = simpleReturns(vals).slice(from);
  const ma5 = sma(vals, 5).slice(from), ma20 = sma(vals, 20).slice(from);
  const stat = (k, v, sub) => h('div', {}, h('small', {}, k), h('b', {}, v), h('em', {}, sub));
  fill(host, head,
    h('div', { class: 'head-row' }, rangeControl(), h('span', { class: 'note' }, `${labels[0]} ~ ${labels.at(-1)}, 고시 ${labels.length}회`)),
    h('section', { class: 'panel strip' },
      stat('누적 가격 수익률', pctNode(pctChange(win.at(-1), win[0])), '기간 첫 고시 대비'),
      stat('기간 최고', fmtValue(hi), labels[win.indexOf(hi)]),
      stat('기간 최저', fmtValue(lo), labels[win.indexOf(lo)]),
      stat('20일 변동성', vol ? `${fmtFixed(vol.daily, 3)}%` : '표본 부족', '일별 수익률 표본표준편차'),
      stat('연율화 변동성', vol ? `${fmtFixed(vol.annualized, 2)}%` : '표본 부족', '일별 × √252')),
    h('section', { class: 'panel' }, h('h2', {}, '기준환율과 이동평균'), h('div', { class: 'chart', id: 'mk-price' })),
    h('section', { class: 'panel' }, h('h2', {}, '일별 단순수익률 (%)'), h('div', { class: 'chart', id: 'mk-ret' })),
    h('section', { class: 'panel' }, h('details', {}, h('summary', {}, '표로 보기'), table(['고시일', { t: '환율', num: true }, { t: '수익률', num: true }, { t: 'MA5', num: true }, { t: 'MA20', num: true }],
      labels.map((d, i) => h('tr', {}, h('td', { class: 'mono' }, d), h('td', { class: 'num' }, fmtValue(win[i])), h('td', { class: 'num' }, pctNode(ret[i])), h('td', { class: 'num' }, fmtFixed(ma5[i] ?? NaN)), h('td', { class: 'num' }, fmtFixed(ma20[i] ?? NaN)))).reverse(), { cls: 'compact scroll' })),
      h('p', { class: 'note' }, 'ECB는 하루 한 값만 고시하므로 시가·고가·저가(캔들)와 거래량은 없습니다. 없는 값은 만들지 않습니다.')));
  drawPrice($('#mk-price'), { ma: true, height: 290 });
  return renderChart($('#mk-ret'), { kind: 'bar', title: '일별 단순수익률', labels, series: [{ name: '일별 수익률', values: ret }], unit: '%', height: 170 });
}

/* ── Semiconductor ────────────────────────────────────── */
const WATCH = [
  ['SOXX', 'iShares Semiconductor ETF', '반도체 ETF'], ['NVDA', 'NVIDIA', 'GPU·AI 반도체'], ['AMD', 'AMD', 'CPU·GPU'], ['AVGO', 'Broadcom', '네트워크·ASIC'],
  ['TSM', 'TSMC ADR', '파운드리'], ['ASML', 'ASML', '제조 장비'], ['MU', 'Micron', '메모리']
];
function renderSemi() {
  const s = app.semi;
  let body;
  if (!s) body = h('p', { class: 'empty' }, '미 연준 생산지수를 불러오는 중입니다.');
  else if (!s.ok) body = h('div', { class: 'stale-box' }, h('div', {}, h('b', {}, `생산지수: ${ERROR_TEXT[s.error_code]?.label ?? '불러오지 못함'}`), h('p', {}, s.detail ?? '')), h('button', { type: 'button', onclick: loadSemi }, '다시 불러오기'));
  else {
    const g = s.series.G3344;
    const v = g.map((x) => x[1]);
    body = [
      h('section', { class: 'panel strip' },
        h('div', {}, h('small', {}, '최근 지수'), h('b', {}, fmtValue(v.at(-1))), h('em', {}, `${g.at(-1)[0]} · 2017=100`)),
        h('div', {}, h('small', {}, '전월 대비'), h('b', {}, pctNode(pctChange(v.at(-1), v.at(-2)))), h('em', {}, g.at(-2)[0])),
        h('div', {}, h('small', {}, '전년 동월 대비'), h('b', {}, pctNode(pctChange(v.at(-1), v.at(-13)))), h('em', {}, g.at(-13)[0])),
        h('div', {}, h('small', {}, '원천 고시 시각'), h('b', {}, s.last_modified ? formatKst(new Date(s.last_modified).toISOString()).slice(0, 10) : NONE), h('em', {}, '매월 1회 갱신')),
        h('div', {}, h('small', {}, '출처'), h('b', {}, h('a', { href: s.source_url, target: '_blank', rel: 'noreferrer' }, '연준 G.17')), h('em', {}, '계절조정'))),
      h('section', { class: 'panel' }, h('h2', {}, '미국 반도체 생산과 전체 산업생산 (2017=100)'), h('div', { class: 'chart', id: 'semi-chart' }), h('p', { class: 'note' }, '생산량을 나타내는 월별 지수이며 주가가 아닙니다. NAICS 3344에는 반도체 외 전자부품도 포함됩니다. 최근 몇 달은 이후 발표에서 수정될 수 있습니다.'))
    ];
  }
  fill(el('semiconductor'), h('div', { class: 'view-head' }, h('h1', {}, 'Semiconductor')), body,
    h('section', { class: 'panel' }, h('h2', {}, '관심 종목'),
      h('p', { class: 'note' }, '조사한 무료 시세 API는 공개 사이트 표시를 허용하지 않아 가격을 조회하지 않습니다. 목록은 산업 이해를 위한 것이며 SOXX의 실제 보유 종목이나 비중이 아닙니다.'),
      table(['티커', '이름', '분류', { t: '가격', num: true }, { t: '수익률', num: true }], WATCH.map(([t, n, c]) => h('tr', {}, h('td', { class: 'mono' }, t), h('td', {}, n), h('td', { class: 'dim' }, c), h('td', { class: 'num dim' }, '미조회'), h('td', { class: 'num dim' }, '미조회'))), { cls: 'compact' })));
  if (s?.ok) {
    const at = new Map(s.series.B50001);
    const g = s.series.G3344;
    renderChart($('#semi-chart'), { title: '반도체 생산지수', labels: g.map((x) => x[0]), unit: '', height: 290, series: [{ name: '반도체·전자부품', short: '반도체', color: C.price, values: g.map((x) => x[1]) }, { name: '전체 산업생산', short: '전체', color: C.ma5, values: g.map((x) => at.get(x[0]) ?? null) }] });
  }
}

/* ── Daily Records ────────────────────────────────────── */
/** 평가용 두 기록의 변화. 영수증이 둘 다 있으면 server_created_at 순, 아니면 조회 날짜순. */
function orderedEvidence() {
  const recs = [...(app.evidence?.records ?? [])];
  const sealed = recs.length > 0 && recs.every((r) => r.receipt.server_created_at);
  return recs.sort((a, b) => (sealed ? Date.parse(a.receipt.server_created_at) - Date.parse(b.receipt.server_created_at) : a.record_date.localeCompare(b.record_date)));
}
const consecutive = (a, b) => addDays(a.record_date, 1) === b.record_date;

function evidenceBrief() {
  const recs = orderedEvidence();
  if (!recs.length) return h('p', { class: 'empty' }, app.evidence === null ? '불러오는 중입니다.' : '확정 기록을 불러오지 못했거나 아직 없습니다.');
  return h('div', {}, table(['KST 조회 날짜', { t: '값', num: true }, '단위', '원천 고시 시각', { t: '변화', num: false }], recs.map((r, i) => h('tr', {}, h('td', { class: 'mono' }, r.record_date), h('td', { class: 'num' }, fmtValue(r.normalized_value)), h('td', {}, r.unit), h('td', { class: 'mono' }, formatKst(r.reading.source_time)), h('td', {}, i ? [changeNode(compare(recs[i - 1], r)), h('span', { class: 'dim' }, consecutive(recs[i - 1], r) ? ' 전일 대비' : ' 이전 기록 대비')] : h('span', { class: 'dim' }, '첫 기록')))), { cls: 'compact' }),
    recs.length < 2 && h('p', { class: 'note' }, `확정 기록 ${recs.length}/2건입니다. 두 번째는 다른 KST 날짜에 실제로 조회해야 생깁니다.`));
}

function renderRecords() {
  const ev = orderedEvidence();
  const ops = [...(app.state?.daily_readings ?? [])];
  const link = (u) => h('a', { href: u, target: '_blank', rel: 'noreferrer', class: 'url', data: { f: 'source_url' } }, u);
  const last = ev.length === 2 ? ev : null;
  const cmp = last && compare(last[0], last[1]);
  fill(el('records'),
    h('div', { class: 'view-head' }, h('h1', {}, 'Daily Records')),
    h('section', { class: 'panel' },
      h('div', { class: 'head-row' }, h('h2', {}, '평가용 확정 기록'), exportButtons('evidence', ev)),
      h('p', { class: 'note' }, '배포 파일에 고정된 실제 조회 기록입니다. 방문자가 다시 조회해도 바뀌거나 늘어나지 않습니다.'),
      ev.length ? table(['KST 조회 날짜', { t: '값', num: true }, '단위', '출처', '원천 고시 시각', '조회 시각', '시간대', '영수증 대조'], ev.map((r) => h('tr', { data: { record: `evidence:${r.record_date}` } },
        h('td', { class: 'mono' }, h('span', { data: { f: 'record_date' } }, r.record_date), h('div', { class: 'dim', data: { f: 'signal_id' } }, r.signal_id)), h('td', { class: 'num' }, h('span', { data: { f: 'normalized_value' } }, fmtValue(r.normalized_value))), h('td', {}, h('span', { data: { f: 'unit' } }, r.unit)), h('td', {}, h('div', { data: { f: 'source_name' } }, r.reading.source_name), link(r.reading.source_url)),
        h('td', { class: 'mono' }, h('span', { data: { f: 'source_time' } }, formatKst(r.reading.source_time)), h('div', { class: 'dim utc' }, r.reading.source_time)), h('td', { class: 'mono' }, h('span', { data: { f: 'fetched_at' } }, formatKst(r.reading.fetched_at))), h('td', {}, h('span', { data: { f: 'record_timezone' } }, r.reading.record_timezone)),
        h('td', { class: r.receipt.status === 'confirmed' ? 'ok-text' : 'dim' }, r.receipt.status === 'confirmed' ? '✓ 일치' : '채점 때 대조')))) : h('p', { class: 'empty' }, '확정 기록이 없습니다.'),
      ev.length === 2 && ev.some((r) => r.receipt.status !== 'confirmed') && h('p', { class: 'note' }, '두 기록은 조회한 날 ALEPH 플랫폼의 과정 기록에도 같은 URL·시각·값·단위로 남겼습니다. 봉인 영수증의 발급 시각은 학생 화면에 보이지 않아 이 사이트에서는 대조하지 못했고, 일치로 표시하지 않습니다.'),
      cmp ? h('div', { class: 'calc' }, h('div', {}, `${last[1].record_date} ${fmtValue(last[1].normalized_value)} − ${last[0].record_date} ${fmtValue(last[0].normalized_value)}`), h('div', {}, `${consecutive(last[0], last[1]) ? '전일 대비' : '이전 조회 기록 대비'} `, changeNode(cmp, { field: 'evidence_delta' }), ' · ', pctNode(pctChange(last[1].normalized_value, last[0].normalized_value))))
        : h('div', { class: 'calc' }, `변화량 계산에는 2건이 필요합니다 (현재 ${ev.length}건)`)),
    h('section', { class: 'panel' },
      h('div', { class: 'head-row' }, h('h2', {}, '이 브라우저의 일별 기록'), exportButtons('live', ops)),
      h('p', { class: 'note' }, '새로고침에 성공할 때마다 오늘(KST) 행을 갱신합니다. 같은 지표·같은 날짜는 항상 한 건입니다.'),
      ops.length ? table(['KST 조회 날짜', { t: '값', num: true }, '단위', '원천 고시 시각', '첫 조회', '마지막 조회', '이전 기록 대비', 'record_id'], ops.map((r) => h('tr', {}, h('td', { class: 'mono' }, r.record_date), h('td', { class: 'num' }, fmtValue(r.normalized_value)), h('td', {}, r.unit), h('td', { class: 'mono' }, formatKst(r.reading.source_time) ?? '없음'), h('td', { class: 'mono' }, formatKst(r.first_fetched_at)), h('td', { class: 'mono' }, formatKst(r.last_fetched_at)), h('td', {}, changeNode(compare(previousRow(ops, r), r))), h('td', { class: 'mono dim' }, r.record_id))).reverse()) : h('p', { class: 'empty' }, '아직 저장된 조회가 없습니다.')));
}

function exportButtons(kind, rows) {
  const name = `chip-signal-${kind}-${kstDate(new Date().toISOString())}`;
  const cols = ['record_id', 'signal_id', 'record_date', 'normalized_value', 'unit', 'source_name', 'source_url', 'source_time', 'fetched_at', 'record_timezone'];
  const csv = () => `﻿${[cols.join(','), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? r.reading[c] ?? '').replaceAll('"', '""')}"`).join(','))].join('\r\n')}\r\n`;
  return [h('button', { type: 'button', disabled: !rows.length, onclick: () => download(`${name}.csv`, 'text/csv;charset=utf-8', csv()) }, 'CSV'), h('button', { type: 'button', disabled: !rows.length, onclick: () => download(`${name}.json`, 'application/json', JSON.stringify(rows, null, 2)) }, 'JSON')];
}

/* ── Data Integrity ───────────────────────────────────── */
async function runIntegrity() {
  const fresh = await store.load().catch(() => null); // 저장소에서 다시 읽는다
  const r = fresh?.state.current_reading;
  const cap = r && fresh.captures.find((c) => c.record_date === r.record_date);
  app.liveRaw = cap?.raw?.body ?? null;
  app.integrity = r ? await inspect({ reading: r, rawBody: cap?.raw?.body ?? null, rawSha: cap?.raw?.sha256 ?? null, source: cap?.source ?? null, attempt: cap?.attempt ?? null, screen: $('[data-record="live"]') }) : null;
  app.evidenceChecks = await Promise.all((app.evidence?.records ?? []).map(async (e) => {
    const body = await fetch(e.raw.path, { cache: 'no-store' }).then((x) => (x.ok ? x.text() : null)).catch(() => null);
    const c = await inspect({ reading: e.reading, rawBody: body, rawSha: e.raw.sha256, source: e.source, attempt: e.attempt, screen: $(`[data-record="evidence:${e.record_date}"]`) });
    const p = e.receipt.payload;
    return { ...c, date: e.record_date, body, receiptOk: e.receipt.status === 'confirmed' && p.source_url === e.reading.source_url && Date.parse(p.source_observed_at) === Date.parse(e.reading.source_time) && p.normalized_value === e.normalized_value && p.unit === e.unit };
  }));
  renderIntegrity();
  renderAuditView();
  renderRail();
}

function renderIntegrity() {
  const targets = [['live', '현재 조회값'], ...app.evidenceChecks.map((c) => [c.date, `확정 기록 ${c.date}`])];
  const cur = app.inspectTarget === 'live' ? app.integrity : app.evidenceChecks.find((c) => c.date === app.inspectTarget);
  const body = app.inspectTarget === 'live' ? app.liveRaw : cur?.body;
  const verdict = (ok) => h('td', { class: ok === null ? 'dim' : ok ? 'ok-text' : 'error-text' }, ok === null ? '미검증' : ok ? '✓ 일치' : '✕ 불일치');
  const txt = (v) => (v === null || v === undefined || v === '' ? '없음' : String(v));
  fill(el('integrity'),
    h('div', { class: 'view-head' }, h('h1', {}, 'Data Integrity'), h('p', { class: 'note' }, '원본 XML, 저장소, 화면 글자를 각각 다시 읽어 비교합니다.')),
    h('div', { class: 'head-row' }, h('div', { class: 'seg', role: 'group', 'aria-label': '검사 대상' }, targets.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(app.inspectTarget === k), onclick: () => { app.inspectTarget = k; renderIntegrity(); } }, l))), h('button', { type: 'button', onclick: () => runIntegrity() }, '다시 검사'), cur && h('span', { class: `chip ${cur.ok === null ? '' : cur.ok ? 'ok' : 'bad'}`, data: { integrity: String(cur.ok) } }, cur.ok === null ? '미검증 항목 있음' : cur.ok ? '전체 일치' : '불일치 있음')),
    cur ? [
      h('section', { class: 'panel' }, table(['검사 항목', 'API 원본', '정규화·저장값', '화면 표시값', '판정'], cur.rows.map((r) => h('tr', {}, h('td', {}, r.name, h('div', { class: 'dim' }, r.from)), h('td', { class: 'mono any' }, txt(r.raw)), h('td', { class: 'mono any' }, txt(r.stored)), h('td', { class: 'mono any' }, txt(r.shown)), verdict(r.ok))))),
      h('section', { class: 'panel' }, h('h2', {}, '원본 응답'),
        h('p', { class: 'note' }, `보관한 원본의 SHA-256: ${cur.bytesOk === null ? '미검증' : cur.bytesOk ? '수신 당시와 일치' : '수신 당시와 다름'}. 환율 기준일은 ${txt(cur.reference_date)}이며, 원천이 시각 없이 날짜만 주므로 원천 시각에는 파일 고시 시각(Last-Modified)을 씁니다.`),
        body && h('details', {}, h('summary', {}, '원본 XML 보기'), h('pre', { class: 'raw', tabindex: 0 }, body)))
    ] : h('p', { class: 'empty' }, '검사할 값이 없습니다. 먼저 새로고침으로 조회하세요.'));
}

/* ── Audit ────────────────────────────────────────────── */
function renderAuditView() {
  const ev = orderedEvidence();
  let evidenceDelta = { ok: false, recomputed: null, shown: null };
  if (ev.length === 2) {
    const c = compare(ev[0], ev[1]);
    const shown = $('[data-f="evidence_delta"]')?.textContent ?? '';
    const m = /^(▲|▼|■) [+−]?([\d,.]+) (.+)$/.exec(shown.trim());
    const dir = { '▲': 'increase', '▼': 'decrease', '■': 'unchanged' }[m?.[1]];
    evidenceDelta = { ok: Boolean(m) && dir === c.direction && parseValue(m[2]) === c.magnitude && m[3] === c.unit, recomputed: `${c.direction} ${c.magnitude} ${c.unit}`, shown };
  }
  renderAudit(el('audit'), {
    registry: app.registry, busy: app.auditBusy,
    ctx: { live: app.state, integrity: app.integrity, suite: app.suite, security: app.security, evidence: app.evidence, evidenceChecks: app.evidenceChecks, receiptDates: ev.filter((r) => r.receipt.server_created_at).map((r) => kstDate(r.receipt.server_created_at)), evidenceDelta },
    onRun: async () => {
      app.auditBusy = true; renderAuditView();
      await runSuite();
      await runIntegrity();
      app.auditBusy = false; renderAuditView();
      $('#run-audit')?.focus();
    }
  });
}

/* ── 오른쪽 보조 영역 ─────────────────────────────────── */
function renderRail() {
  const s = app.state;
  const r = s?.current_reading;
  const sess = app.session;
  const ok = sess?.result === 'success';
  const reached = ok || ['auth', 'rate_limit', 'schema_error'].includes(sess?.error_code);
  const step = (name, state, note) => h('li', { class: state === null ? '' : state ? 'ok' : 'bad' }, h('span', {}, name), h('span', {}, note ?? ''));
  const hist = app.history?.ok ? app.history.series : null;
  const pairs = hist && [['USD/KRW', '미국 (교차 계산)', cross(hist.KRW, hist.USD), 2], ['EUR/USD', '유로권', hist.USD, 4], ['EUR/JPY', '일본', hist.JPY, 2], ['EUR/CNY', '중국', hist.CNY, 4]];
  const next = nextEcbPublication(new Date().toISOString());
  fill($('#rail'),
    h('section', {}, h('h2', {}, '마지막 정상값'), r ? h('div', {}, h('b', {}, `${fmtValue(r.normalized_value)} ${r.unit}`), h('div', { class: 'dim' }, formatKst(r.fetched_at))) : h('p', { class: 'dim' }, NONE)),
    h('section', {}, h('h2', {}, 'API Health'), h('ul', { class: 'trace' },
      step('원천 응답', sess ? reached : null, sess?.timing ? `${sess.timing.request_ms}ms` : app.busy ? '조회 중' : ''),
      step('형식 검증', sess && reached ? ok : null, ok ? '9개 필드' : ''),
      step('일별 저장', sess ? (ok ? true : sess.result === 'storage_error' ? false : null) : null, ok ? `${sess.timing.store_ms}ms` : ''),
      step('원본·저장·화면 대조', app.integrity ? app.integrity.ok : null, app.integrity ? `${app.integrity.rows.filter((x) => x.ok).length}/${app.integrity.rows.length}` : '')), !sess && !app.busy && h('p', { class: 'note' }, '최근 5분 안에 조회한 값이 있어 원천을 다시 부르지 않았습니다.')),
    h('section', {}, h('h2', {}, '원천 고시 일정'), h('dl', { class: 'kv' }, h('dt', {}, '다음 예정'), h('dd', {}, next ? `${formatKst(next).slice(5, 16)} KST 전후` : '—'), h('dt', {}, '주기'), h('dd', {}, 'ECB 영업일마다 1회')), h('p', { class: 'note' }, '휴일 규칙으로 계산한 예정이며 실제 고시는 늦어질 수 있습니다.')),
    h('section', {}, h('h2', {}, '공급망 통화'), pairs ? h('div', {}, table(['통화쌍', { t: '최근', num: true }, { t: '직전 대비', num: true }], pairs.map(([n, d, p, dg]) => h('tr', {}, h('td', {}, n, h('small', {}, d)), h('td', { class: 'num' }, fmtFixed(p.at(-1)[1], dg), h('small', {}, sparkline(p.slice(-22).map((x) => x[1])))), h('td', { class: 'num' }, pctNode(pctChange(p.at(-1)[1], p.at(-2)[1]))))), { cls: 'watch' }), h('p', { class: 'note' }, `ECB ${hist.KRW.at(-1)[0]} 고시 기준`)) : h('p', { class: 'dim' }, app.history ? '불러오지 못했습니다' : '불러오는 중')),
    h('section', {}, h('h2', {}, '이용 조건'), h('p', { class: 'note' }, 'ECB 자료는 정확히 옮기고 출처를 밝히면 자유롭게 이용할 수 있습니다. 연준 G.17은 공개 저작물입니다.')));
}

/* ── 조립 ─────────────────────────────────────────────── */
function renderLive() { renderTop(); renderOverview(); renderRecords(); renderRail(); renderAuditView(); }

async function loadHistory() {
  app.history = null; renderOverview(); renderMarket();
  app.history = await getJson('/api/history').catch(() => ({ ok: false, error_code: 'offline' }));
  renderOverview(); renderMarket(); renderRail();
  if (!app.busy) await runIntegrity();
}
async function loadSemi() {
  app.semi = null; renderSemi();
  app.semi = await getJson('/api/semiconductor').catch(() => ({ ok: false, error_code: 'offline' }));
  renderSemi();
}

function route() {
  const v = location.hash.slice(1);
  app.view = VIEWS.includes(v) ? v : 'overview';
  for (const name of VIEWS) el(name).hidden = name !== app.view;
  for (const a of $$('.side a')) {
    if (a.getAttribute('href') === `#${app.view}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  renderTop();
  window.scrollTo(0, 0);
}

async function boot() {
  performance.setResourceTimingBufferSize(5000);
  window.addEventListener('hashchange', route);
  $('#refresh').addEventListener('click', () => refresh({ manual: true }));
  route();
  try { await reload(); } catch (e) { app.storageError = e.message; }
  renderLive(); renderMarket(); renderSemi(); renderIntegrity();
  [app.evidence, app.registry, app.security] = await Promise.all([
    getJson('data/live/evidence.json').then((d) => { d.records.forEach((r) => validateReading(r.reading)); return d; }).catch(() => ({ records: [] })),
    getJson('assets/studio-task-assets/t04-real-information-board/criterion-registry.json').catch(() => null),
    getJson('tests/evidence/security.json').catch(() => null)
  ]);
  renderLive();
  const first = {};
  first.done = new Promise((r) => { first.resolve = r; });
  mountLab(el('lab'), { ready: first.done, suiteDone: (s) => { app.suite = s; renderAuditView(); } });
  const side = Promise.all([loadHistory(), loadSemi()]);
  // 같은 날 5분 이내에 성공했다면 원천을 다시 부르지 않는다
  const last = app.state?.current_reading;
  const recent = last && app.state.status?.freshness === 'fresh' && Date.now() - Date.parse(last.fetched_at) < AUTO_REFRESH_MS && last.record_date === kstDate(new Date().toISOString());
  if (recent) await runIntegrity(); else await refresh();
  document.documentElement.dataset.ready = 'quote';
  await side;
  document.documentElement.dataset.ready = 'all';
  first.resolve();
}
boot();
