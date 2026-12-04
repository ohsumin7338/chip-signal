// ECB 공급자 전용 어댑터: 외부 호출 → 원본 해석 → 공식 9필드로 정규화
import { SIGNAL } from '../../js/core/signal.js';
import { kstDate, RECORD_TZ } from '../../js/core/timezone.js';
import { validateReading } from '../../js/core/validator.js';
import { withDeadline, classify } from '../../js/core/engine.js';
import { createHash } from 'node:crypto';

export const UPSTREAM_DEADLINE_MS = 8000;

/** 외부 원천을 한 번 호출해 outcome으로 돌려준다. 호출 주소는 코드에 고정된 값만 쓴다. */
export async function fetchUpstream(url, { fetchImpl = fetch, deadlineMs = UPSTREAM_DEADLINE_MS, maxBytes = 6_000_000 } = {}) {
  return withDeadline(async (signal) => {
    let res;
    try {
      res = await fetchImpl(url, { signal, redirect: 'follow', cache: 'no-store', headers: { 'user-agent': 'chip-signal/1.0', accept: '*/*' } });
    } catch (e) {
      if (signal.aborted) throw e;
      return { kind: 'offline', detail: '외부 원천에 연결하지 못했습니다' };
    }
    const headers = {};
    for (const k of ['last-modified', 'retry-after', 'content-type', 'date']) {
      const v = res.headers.get(k);
      if (v !== null) headers[k] = v;
    }
    let bytes;
    try {
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (signal.aborted) throw e;
      return { kind: 'offline', detail: '응답을 받는 도중 연결이 끊어졌습니다' };
    }
    if (bytes.length > maxBytes) return { kind: 'http', status: 200, headers, body: null, detail: '응답이 예상보다 큽니다' };
    return { kind: 'http', status: res.status, headers, bytes, body: bytes.toString('utf8') };
  }, deadlineMs);
}

export class ProviderFormatError extends Error {}

/** ECB XML은 환율을 문자열 속성으로 준다. 문서화된 형식을 확인한 뒤에만 숫자로 바꾼다. */
export function parseDailyXml(xml, currency = SIGNAL.currency) {
  const days = [...String(xml).matchAll(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>/g)];
  if (days.length !== 1) throw new ProviderFormatError('기준일 Cube가 정확히 1개가 아닙니다');
  const rates = [...xml.matchAll(new RegExp(`<Cube\\s+currency=['"]${currency}['"]\\s+rate=['"]([^'"]*)['"]\\s*/>`, 'g'))];
  if (rates.length !== 1) throw new ProviderFormatError(`${currency} 환율이 정확히 1개가 아닙니다`);
  const raw = rates[0][1];
  if (!/^\d+(\.\d+)?$/.test(raw) || Number(raw) <= 0) throw new ProviderFormatError(`${currency} 환율 형식이 바뀌었습니다`);
  return { reference_date: days[0][1], raw_rate: raw };
}

/**
 * source_time은 ECB 서버가 준 Last-Modified(파일 고시 시각)이다.
 * 헤더가 없으면 추정하지 않고 null로 둔다(실제 C07·C23은 충족되지 않은 것으로 다룬다).
 */
export function normalizeDaily(outcome, fetchedAt) {
  const { reference_date, raw_rate } = parseDailyXml(outcome.body);
  const lm = outcome.headers['last-modified'] ? new Date(outcome.headers['last-modified']) : null;
  const reading = {
    signal_id: SIGNAL.signal_id,
    normalized_value: Number(raw_rate),
    unit: SIGNAL.unit,
    source_name: SIGNAL.source_name,
    source_url: SIGNAL.source_url,
    source_time: lm && !Number.isNaN(lm.getTime()) ? lm.toISOString() : null,
    fetched_at: fetchedAt,
    record_timezone: RECORD_TZ,
    record_date: kstDate(fetchedAt)
  };
  validateReading(reading);
  return { reading, reference_date, raw_rate };
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** 조회 1회: 외부 호출부터 정규화까지. 성공/실패 모두 같은 모양으로 돌려준다. */
export async function queryDaily({ fetchImpl, deadlineMs, now = () => new Date() } = {}) {
  const started = now();
  const outcome = await fetchUpstream(SIGNAL.source_url, { fetchImpl, deadlineMs });
  const finished = now();
  const attempt = { started_at: started.toISOString(), finished_at: finished.toISOString(), duration_ms: finished - started, upstream_status: outcome.status ?? null };
  let code = classify(outcome);
  let detail = outcome.detail || null;
  if (code === 'none') {
    try {
      const { reading, reference_date, raw_rate } = normalizeDaily(outcome, attempt.finished_at);
      return {
        ok: true, error_code: 'none', reading, attempt,
        source: { reference_date, raw_rate, data_type: 'daily_reference_rate', last_modified: outcome.headers['last-modified'] ?? null },
        raw: { content_type: outcome.headers['content-type'] ?? null, bytes: outcome.bytes.length, sha256: sha256(outcome.bytes), body: outcome.body },
        bytes: outcome.bytes
      };
    } catch (e) {
      code = 'schema_error';
      detail = e.message;
    }
  } else if (code === 'schema_error') detail ||= `외부 원천이 예상하지 못한 상태(HTTP ${outcome.status})로 응답했습니다`;
  return { ok: false, error_code: code, detail, attempt, retry_after: outcome.headers?.['retry-after'] ?? null };
}
