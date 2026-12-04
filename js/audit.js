// Audit Report — 공식 criterion-registry.json의 35개 조건을 실제 관측값으로만 판정한다.
// 관측하지 못한 조건은 '미검증'이며 추정해서 MET로 만들지 않는다.
import { h, fill, $, formatKst } from './ui.js';

const GROUPS = [
  ['실제 공개 데이터와 화면 표시', 1, 10], ['비밀키 보호', 11, 11], ['장애 재현과 복구', 12, 19],
  ['일별 저장', 20, 21], ['실제 날짜별 기록과 제출', 22, 35]
];
const LABEL = { met: ['MET', 'ok'], not_met: ['NOT_MET', 'bad'], unknown: ['미검증', ''] };

const ACCESS = { where: '공개 배포 설정, 공개 저장소', how: '배포 후 새 시크릿 창에서 결과물·소스 URL을 직접 연다' };
const PLAN = {
  1: ACCESS, 2: ACCESS, 29: ACCESS, 30: ACCESS, 31: ACCESS, 32: ACCESS, 33: ACCESS,
  3: { where: 'api/quote.js, api/_lib/ecb.js', how: '이 화면에서 ECB를 실제 조회해 저장까지 성공했는지 본다' },
  4: { where: 'Overview 현재값', how: '렌더링된 글자를 DOM에서 읽는다' }, 5: { where: 'Overview 단위', how: '렌더링된 글자를 DOM에서 읽는다' },
  6: { where: 'Overview 근거표', how: '출처 이름과 링크를 DOM에서 읽는다' }, 7: { where: 'Overview 근거표', how: '원천 고시 시각을 DOM에서 읽는다' },
  8: { where: 'Overview 근거표', how: '조회 시각을 DOM에서 읽는다' }, 9: { where: 'Overview 근거표', how: '기준 시간대를 DOM에서 읽는다' },
  10: { where: 'js/integrity.js', how: '원본 XML, 저장값, 화면 글자를 따로 읽어 비교한다' },
  11: { where: 'scripts/scan-secrets.mjs', how: '소스·배포 파일·API 응답·Git 전체 이력을 검사한 결과 파일을 읽는다' },
  12: { where: 'Failure Lab', how: 'T04-TIMEOUT 재생' }, 13: { where: 'Failure Lab', how: 'T04-AUTH-401 재생' }, 14: { where: 'Failure Lab', how: 'T04-RATE-429 재생' },
  15: { where: 'Failure Lab', how: 'T04-OFFLINE 재생' }, 16: { where: 'Failure Lab', how: 'T04-SCHEMA-BREAK 재생' }, 17: { where: 'js/core/engine.js', how: '5개 실패 직후 저장소와 화면을 다시 읽는다' },
  18: { where: 'Failure Lab 처리 결과', how: '5개 실패 직후 "오래된 값" 표시를 DOM에서 찾는다' }, 19: { where: 'Failure Lab 다시 시도', how: '5개 실패마다 RECOVER-D2를 두 번 재생한다' },
  20: { where: 'js/storage.js', how: 'D1-A → D1-B 재생 후 행 수와 record_id 비교' }, 21: { where: 'js/storage.js', how: 'D2 재생 후 새 행 확인' },
  22: { where: 'data/live/evidence.json, Daily Records', how: '확정 기록 2건, 서로 다른 KST 날짜, 봉인 영수증 대조 여부를 본다' },
  23: { where: 'Daily Records, scripts/confirm-receipt.mjs', how: '영수증 4필드와 저장값·화면값을 비교한다' },
  24: { where: 'Daily Records 변화 계산', how: '영수증 시간순으로 다시 계산해 화면 글자와 비교한다' },
  25: { where: 'scripts/scan-secrets.mjs', how: '이메일·전화번호·사용자 경로 패턴 검사 결과를 읽는다(제출 전 육안 확인 별도)' },
  26: { where: 'js/replay-adapter.js', how: '공식 해시, 합성 도메인, 재생 중 외부 호출 0건, 실제 기록 불변을 본다' },
  27: { where: 'docs/SUBMISSION_TEMPLATE.md', how: '제출 화면에서 4개 항목 구분을 확인한다' }, 28: { where: 'docs/SUBMISSION_TEMPLATE.md', how: '학생이 직접 쓴 3개 항목을 확인한다' },
  34: { where: '제출 필드', how: '결과물 HTTPS URL 1개를 확인한다' }, 35: { where: '제출 필드', how: '전체 커밋 식별자가 든 소스 URL 1개를 확인한다' }
};

const res = (state, observed, at) => ({ state, observed, at: at ?? new Date().toISOString() });
const bool = (ok, observed, at) => res(ok ? 'met' : 'not_met', observed, at);
const unknown = (why) => ({ state: 'unknown', observed: why, at: null });

/** ctx: { live, integrity, suite, security, evidence, evidenceChecks, evidenceDelta } */
export function evaluate(n, ctx) {
  const id = `T04-C${String(n).padStart(2, '0')}`;
  if (n >= 12 && n <= 21 || n === 26) {
    const r = ctx.suite?.criteria[id];
    return r ? bool(r.ok, r.observed, r.at) : unknown('공식 시나리오를 아직 실행하지 않았습니다');
  }
  const screen = $('[data-record="live"]');
  const txt = (f) => $(`[data-f="${f}"]`, screen ?? document.createElement('i'))?.textContent.trim();
  if (n === 3) {
    const st = ctx.live?.status;
    if (!st || !ctx.live.current_reading) return unknown('아직 성공한 실제 조회가 없습니다');
    const at = ctx.live.current_reading.fetched_at;
    return st.freshness === 'fresh' ? bool(true, `조회 성공 · ${formatKst(at)}`, at) : bool(false, `최근 조회 실패: ${st.error_code} (마지막 성공 ${formatKst(at)})`);
  }
  if (n >= 4 && n <= 9) {
    if (!ctx.live?.current_reading) return unknown('저장된 실제 조회값이 없습니다');
    const f = { 4: 'normalized_value', 5: 'unit', 6: 'source_name', 7: 'source_time', 8: 'fetched_at', 9: 'record_timezone' }[n];
    const ok = Boolean(txt(f)) && ctx.live.current_reading[f] !== null;
    return bool(ok, `화면 글자: "${txt(f) ?? ''}"`);
  }
  if (n === 10) {
    const r = ctx.integrity;
    if (!r || r.ok === null) return unknown('정합성 검사를 마치지 못했습니다');
    return bool(r.ok, `${r.rows.filter((x) => x.ok).length}/${r.rows.length}개 항목 일치, 원본 해시 ${r.bytesOk ? '일치' : '불일치'}`, r.at);
  }
  if (n === 11 || n === 25) {
    const s = ctx.security;
    if (!s) return unknown('보안 검사 결과 파일이 없습니다');
    const part = n === 11 ? s.secrets : s.personal;
    if (part.findings > 0) return bool(false, `${part.findings}건 발견`, s.checked_at);
    if (n === 11 && !s.git.scanned) return unknown(`소스 ${s.files}개와 API 응답 ${s.responses}개에서 0건. Git 저장소가 없어 이력은 아직 검사하지 못했습니다`);
    if (n === 11) return bool(true, `소스 ${s.files}개, API 응답 ${s.responses}개, 커밋 ${s.git.commits}개에서 0건`, s.checked_at);
    return unknown('자동 패턴 검사 0건. 제출문까지 포함한 육안 확인이 남았습니다');
  }
  if (n >= 22 && n <= 24) {
    const recs = ctx.evidence?.records ?? [];
    const sealed = recs.filter((r) => r.receipt.status === 'confirmed').length;
    const days = new Set(recs.map((r) => r.record_date)).size;
    if (recs.length !== 2 || days !== 2 || sealed !== 2) return unknown(`확정 기록 ${recs.length}/2건, 서로 다른 KST 날짜 ${days}개. 봉인 영수증은 이 화면에서 볼 수 없어 대조 ${sealed}/2건`);
    if (n === 22) return bool(ctx.receiptDates?.length === 2 && ctx.receiptDates[0] !== ctx.receiptDates[1], `영수증 KST 날짜 ${ctx.receiptDates?.join(', ')}`);
    if (n === 23) return bool(ctx.evidenceChecks.every((c) => c.ok === true && c.receiptOk), '두 기록의 원본·저장·화면·영수증 대조');
    return bool(ctx.evidenceDelta.ok, `재계산 ${ctx.evidenceDelta.recomputed} / 화면 ${ctx.evidenceDelta.shown}`);
  }
  if (PLAN[n] === ACCESS) return unknown('이 화면은 자기 주소의 공개 여부를 판정할 수 없습니다. 제출할 두 URL을 새 시크릿 창에서 직접 확인합니다');
  return unknown('제출 단계에서 확인합니다');
}

export function renderAudit(el, { registry, ctx, onRun, busy }) {
  const open = new Set([...el.querySelectorAll('details[open]')].map((d) => d.dataset.id));
  if (!registry) { fill(el, h('p', { class: 'empty' }, '공식 평가 기준을 불러오지 못했습니다.')); return; }
  const results = registry.criteria.map((c) => ({ c, plan: PLAN[c.ordinal], r: evaluate(c.ordinal, ctx) }));
  const count = (s) => results.filter((x) => x.r.state === s).length;
  fill(el,
    h('div', { class: 'view-head' }, h('h1', {}, 'Audit Report'), h('p', { class: 'note' }, '공식 criterion-registry.json의 문구를 그대로 읽어 자체 점검합니다. 공식 채점 결과가 아닙니다.')),
    h('section', { class: 'panel audit-sum' },
      h('span', { class: 'ok-text' }, h('b', { data: { count: 'met' } }, count('met')), 'MET'),
      h('span', { class: 'error-text' }, h('b', { data: { count: 'not_met' } }, count('not_met')), 'NOT_MET'),
      h('span', { class: 'dim' }, h('b', { data: { count: 'unknown' } }, count('unknown')), '미검증'),
      h('span', { class: 'dim' }, `전체 ${results.length}개`),
      h('button', { type: 'button', class: 'primary', id: 'run-audit', disabled: busy, onclick: onRun }, busy ? '검사 중…' : '지금 검사 실행')),
    GROUPS.map(([name, a, b]) => h('section', { class: 'panel' }, h('h2', {}, name),
      results.slice(a - 1, b).map(({ c, plan, r }) => h('details', { class: 'audit-row', open: open.has(c.id), data: { id: c.id, state: r.state } },
        h('summary', {}, h('span', { class: 'mono dim' }, c.id), h('span', {}, c.condition_text_ko), h('span', { class: `chip ${LABEL[r.state][1]}` }, LABEL[r.state][0])),
        h('dl', { class: 'kv' }, [['관측 결과', r.observed], ['검사 방법', plan.how], ['구현·증거 위치', plan.where], ['사용 fixture', c.fixture_ids.join(', ') || '없음'], ['검사 시각', r.at ? formatKst(r.at) : '검사하지 않음']].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])))))));
}
