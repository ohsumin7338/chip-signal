// DOM 도우미와 표시 규칙. 화면 숫자는 저장값의 자릿수를 그대로 보여 주고 반올림하지 않는다.
import { formatKst, parseKst } from './core/timezone.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'data') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}
export const fill = (el, ...children) => { el.replaceChildren(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false)); return el; };

export const NONE = '데이터 없음';

export function fmtValue(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return NONE;
  const digits = (String(n).split('.')[1] ?? '').length;
  return n.toLocaleString('en-US', { minimumFractionDigits: Math.min(digits, 12), maximumFractionDigits: 12 });
}
export const parseValue = (text) => {
  const t = String(text).trim().replaceAll(',', '');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
export const fmtFixed = (n, d = 2) => (Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
export const fmtSigned = (n, d = 2) => (Number.isFinite(n) ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtFixed(Math.abs(n), d)}` : '—');
export { formatKst, parseKst };

export const DIRECTION = {
  increase: { mark: '▲', sign: '+', label: '상승', cls: 'up' },
  decrease: { mark: '▼', sign: '−', label: '하락', cls: 'down' },
  unchanged: { mark: '■', sign: '', label: '보합', cls: 'flat' }
};

/** 비교 결과를 부호·기호·글자로 함께 보여 준다(색에만 의존하지 않음). */
export function changeNode(cmp, { field } = {}) {
  if (cmp?.state === 'insufficient' || !cmp) return h('span', { class: 'dim' }, '이전 기록 없음');
  if (cmp.state === 'unit_mismatch') return h('span', { class: 'warn-text' }, '단위가 달라 비교하지 않음');
  const d = DIRECTION[cmp.direction];
  return h('span', { class: `change ${d.cls}`, data: field ? { f: field } : {} }, `${d.mark} ${d.sign}${fmtValue(cmp.magnitude)} ${cmp.unit}`);
}
export function pctNode(p, d = 2) {
  if (p === null || !Number.isFinite(p)) return h('span', { class: 'dim' }, '계산 불가');
  const dir = DIRECTION[p > 0 ? 'increase' : p < 0 ? 'decrease' : 'unchanged'];
  return h('span', { class: `change ${dir.cls}` }, `${dir.mark} ${dir.sign}${fmtFixed(Math.abs(p), d)}%`);
}

export const ERROR_TEXT = {
  none: { label: '정상', help: '최근 조회가 성공했습니다.' },
  timeout: { label: '응답 시간 초과', help: '원천이 제한시간 안에 답하지 않았습니다. 잠시 후 다시 시도하세요.' },
  auth: { label: '원천 접근 거부', help: '데이터 제공처가 요청을 거절했습니다(401/403). 제공처 설정과 이용 권한을 확인하세요.' },
  rate_limit: { label: '호출 제한', help: '원천의 요청 한도에 걸렸습니다. 안내된 시간이 지난 뒤 다시 시도하세요.' },
  offline: { label: '연결 끊김', help: '네트워크에 연결하지 못했습니다. 인터넷 연결을 확인하세요.' },
  schema_error: { label: '응답 형식 불일치', help: '원천 응답이 약속된 형식과 다릅니다. 값으로 쓰지 않고 거부했습니다.' }
};

export function statusChip(status, { busy = false } = {}) {
  if (busy) return h('span', { class: 'chip busy' }, '조회 중');
  if (!status) return h('span', { class: 'chip' }, '아직 조회하지 않음');
  const ok = status.freshness === 'fresh';
  return h('span', { class: `chip ${ok ? 'ok' : 'stale'}` }, `${ok ? '●' : '▲'} ${status.freshness} / ${status.error_code}`);
}

export function table(head, rows, { cls = '', caption } = {}) {
  return h('div', { class: 'table-wrap' }, h('table', { class: cls },
    caption && h('caption', {}, caption),
    h('thead', {}, h('tr', {}, head.map((c) => h('th', { scope: 'col', class: c.num ? 'num' : null }, c.t ?? c)))),
    h('tbody', {}, rows)));
}

export function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getJson(url, deadlineMs = 12_000) {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(deadlineMs) });
  if (!res.ok && !res.headers.get('content-type')?.includes('json')) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
