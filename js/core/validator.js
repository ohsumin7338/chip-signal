// normalized-reading.schema.json / reading-status.schema.json 과 같은 규칙을 적용한다.
// 단위 테스트(tests/unit/validator.test.mjs)가 공식 스키마 파일을 직접 읽어 규칙이 어긋나지 않는지 대조한다.
import { kstDate, RECORD_TZ } from './timezone.js';

export const NORMALIZED_KEYS = Object.freeze([
  'signal_id', 'normalized_value', 'unit', 'source_name', 'source_url',
  'source_time', 'fetched_at', 'record_timezone', 'record_date'
]);
export const ERROR_CODES = Object.freeze(['timeout', 'auth', 'rate_limit', 'offline', 'schema_error']);

export class SchemaError extends Error {
  constructor(field, message) { super(`${field}: ${message}`); this.name = 'SchemaError'; this.field = field; }
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[Tt]([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?([Zz]|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
const SECRET_PARAM = /(api[-_]?key|apikey|token|secret|passw|auth|signature|access[-_]?key)/i;

function realCalendarDate(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function isDateTime(v) {
  if (typeof v !== 'string') return false;
  const m = DATE_TIME.exec(v);
  return Boolean(m) && realCalendarDate(+m[1], +m[2], +m[3]) && !Number.isNaN(Date.parse(v));
}
const length = (s) => [...s].length;

function text(reading, field, max) {
  const v = reading[field];
  if (typeof v !== 'string' || v.trim() === '') throw new SchemaError(field, '비어 있지 않은 문자열이어야 합니다');
  if (length(v) > max) throw new SchemaError(field, `${max}자를 넘을 수 없습니다`);
}

export function validateReading(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new SchemaError('reading', '객체가 아닙니다');
  for (const k of NORMALIZED_KEYS) if (!Object.hasOwn(r, k)) throw new SchemaError(k, '필수 필드가 없습니다');
  for (const k of Object.keys(r)) if (!NORMALIZED_KEYS.includes(k)) throw new SchemaError(k, '허용되지 않은 추가 필드입니다');

  text(r, 'signal_id', 100);
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(r.signal_id)) throw new SchemaError('signal_id', '형식이 올바르지 않습니다');
  // 문자열 "105"를 숫자로 바꿔 주지 않는다. 원천 형식이 바뀌었다는 신호이기 때문이다.
  if (typeof r.normalized_value !== 'number' || !Number.isFinite(r.normalized_value)) {
    throw new SchemaError('normalized_value', `유한한 number여야 합니다(받은 타입: ${r.normalized_value === null ? 'null' : typeof r.normalized_value})`);
  }
  text(r, 'unit', 24);
  text(r, 'source_name', 120);

  let url;
  try { url = new URL(r.source_url); } catch { throw new SchemaError('source_url', '절대 URL이 아닙니다'); }
  if (typeof r.source_url !== 'string' || !r.source_url.startsWith('https://')) throw new SchemaError('source_url', 'HTTPS여야 합니다');
  if (url.username || url.password || [...url.searchParams.keys()].some((k) => SECRET_PARAM.test(k))) {
    throw new SchemaError('source_url', '인증 정보가 포함된 URL은 저장하지 않습니다');
  }

  if (r.source_time !== null && !isDateTime(r.source_time)) throw new SchemaError('source_time', 'date-time 또는 null이어야 합니다');
  if (!isDateTime(r.fetched_at)) throw new SchemaError('fetched_at', 'date-time이어야 합니다');
  if (r.record_timezone !== RECORD_TZ) throw new SchemaError('record_timezone', `${RECORD_TZ}여야 합니다`);
  if (typeof r.record_date !== 'string' || r.record_date !== kstDate(r.fetched_at)) {
    throw new SchemaError('record_date', 'fetched_at의 Asia/Seoul 날짜와 다릅니다');
  }
  return true;
}

export function validateStatus(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  if (Object.keys(s).sort().join() !== 'error_code,freshness') return false;
  if (s.freshness === 'fresh') return s.error_code === 'none';
  return s.freshness === 'stale' && ERROR_CODES.includes(s.error_code);
}
