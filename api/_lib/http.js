// 자체 API 공용 응답 처리. 허용한 필드만 JSON으로 내보낸다.
const STATUS = { none: 200, timeout: 504, offline: 503, auth: 502, rate_limit: 503, schema_error: 502 };

export function send(res, body, { cacheControl = 'no-store', status } = {}) {
  res.statusCode = status ?? STATUS[body.error_code] ?? 500;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', body.ok ? cacheControl : 'no-store');
  if (body.retry_after) res.setHeader('retry-after', body.retry_after);
  res.end(JSON.stringify(body));
}

/** GET만 허용하고, 정해진 쿼리 값 외에는 거절한다. 사용자 입력은 외부 주소에 들어가지 않는다. */
export function guard(req, res, allowed = {}) {
  if (req.method !== 'GET') {
    res.setHeader('allow', 'GET');
    send(res, { ok: false, error: 'method_not_allowed' }, { status: 405 });
    return false;
  }
  const q = new URL(req.url, 'http://local').searchParams;
  for (const [k, v] of q) {
    if (!allowed[k]?.includes(v)) {
      send(res, { ok: false, error: 'unsupported_parameter' }, { status: 400 });
      return false;
    }
  }
  return true;
}
