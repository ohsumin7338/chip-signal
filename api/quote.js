// GET /api/quote — ECB 일별 기준환율(EUR/KRW) 조회
import { queryDaily } from './_lib/ecb.js';
import { guard, send } from './_lib/http.js';
import { SIGNAL } from '../js/core/signal.js';
import { retryAfterSeconds } from '../js/core/engine.js';

// 같은 인스턴스에서 짧은 시간의 연속 호출이 원천까지 가지 않게 한다.
// 캐시로 돌려줄 때도 fetched_at은 실제 원천 조회 시각 그대로이므로 새 조회로 기록되지 않는다.
const CACHE_MS = 30_000;

export function createQuoteHandler({ query = queryDaily, now = () => Date.now() } = {}) {
  let cached = null;
  let inflight = null;
  let blockedUntil = 0;
  return async function handler(req, res) {
    if (!guard(req, res, { signal: [SIGNAL.signal_id] })) return;
    const served = (hit) => ({ hit, served_at: new Date(now()).toISOString() });
    if (cached && now() - cached.at < CACHE_MS) return send(res, { ...cached.body, cache: served(true) });
    if (now() < blockedUntil) {
      return send(res, { ok: false, error_code: 'rate_limit', detail: '원천이 알려 준 대기 시간이 지나지 않아 호출하지 않았습니다', upstream_status: 429, retry_after: String(Math.ceil((blockedUntil - now()) / 1000)), cache: served(false) });
    }
    inflight ||= query().finally(() => { inflight = null; });
    const q = await inflight;
    if (!q.ok) {
      const wait = retryAfterSeconds({ headers: { 'retry-after': q.retry_after } }, now());
      if (q.error_code === 'rate_limit') blockedUntil = now() + Math.min(wait ?? 60, 3600) * 1000;
      return send(res, { ok: false, error_code: q.error_code, detail: q.detail, upstream_status: q.attempt.upstream_status, attempt: q.attempt, retry_after: wait === null ? null : String(wait), cache: served(false) });
    }
    const body = { ok: true, error_code: 'none', reading: q.reading, source: q.source, attempt: q.attempt, raw: q.raw };
    cached = { at: now(), body };
    return send(res, { ...body, cache: served(false) });
  };
}
export default createQuoteHandler();
