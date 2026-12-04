// 자체 /api/quote 응답을 공통 outcome으로 옮긴다. 검증과 저장은 하지 않는다.
export const LIVE_DEADLINE_MS = 12_000;

export function outcomeFromApi(body) {
  if (body && body.ok === true) {
    return { kind: 'http', status: 200, headers: {}, payload: body.reading, capture: { source: body.source, attempt: body.attempt, raw: body.raw, cache: body.cache } };
  }
  const detail = body?.detail ?? null;
  const headers = body?.retry_after ? { 'retry-after': body.retry_after } : {};
  switch (body?.error_code) {
    case 'timeout': return { kind: 'timeout', detail };
    case 'offline': return { kind: 'offline', detail };
    case 'auth': return { kind: 'http', status: body.upstream_status ?? 401, headers, payload: null, detail };
    case 'rate_limit': return { kind: 'http', status: 429, headers, payload: null, detail };
    default: return { kind: 'http', status: 599, headers, payload: null, detail: detail ?? '서버 응답 형식이 계약과 다릅니다' };
  }
}

export function liveAdapter({ fetchImpl = (...a) => fetch(...a), online = () => navigator.onLine } = {}) {
  return {
    mode: 'live',
    deadline_ms: LIVE_DEADLINE_MS,
    meta: {},
    async request(signal) {
      if (!online()) return { kind: 'offline', detail: '브라우저가 오프라인입니다' };
      let res;
      try { res = await fetchImpl('/api/quote', { signal, cache: 'no-store' }); } catch (e) {
        if (signal.aborted) throw e;
        return { kind: 'offline', detail: 'CHIP SIGNAL 서버에 연결하지 못했습니다' };
      }
      let body = null;
      try { body = await res.json(); } catch (e) { if (signal.aborted) throw e; }
      return outcomeFromApi(body);
    }
  };
}
