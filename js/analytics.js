// 과거 영업일 이력에만 쓰는 분석 함수. 표본이 부족하면 0이 아니라 null을 돌려준다.

export function pctChange(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return (current / previous - 1) * 100;
}

export function sma(values, n) {
  return values.map((_, i) => (i + 1 < n ? null : values.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));
}

export function simpleReturns(values) {
  return values.map((v, i) => (i === 0 ? null : pctChange(v, values[i - 1])));
}

export function sampleStd(xs) {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (xs.length - 1));
}

/** 최근 n개 일별 수익률(%)의 표본 표준편차. 가격은 n+1개 이상 필요하다. */
export function volatility(values, n = 20) {
  if (values.length < n + 1) return null;
  const daily = sampleStd(simpleReturns(values.slice(-(n + 1))).slice(1));
  return { daily, annualized: daily * Math.sqrt(252) };
}

export const RANGES = { '1D': 0, '1W': 7, '1M': 30, '3M': 91, '1Y': 365 };

/** 마지막 관측일에서 거꾸로 센 달력 구간의 시작 인덱스. */
export function rangeStart(points, range) {
  const last = new Date(`${points.at(-1)[0]}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - RANGES[range]);
  const from = last.toISOString().slice(0, 10);
  const i = points.findIndex(([d]) => d >= from);
  return i < 0 ? points.length - 1 : i;
}

/** 원천이 일 단위 값만 주므로 1D는 항상 비활성이다. 나머지는 이력이 구간을 덮을 때만 켠다. */
export function rangeAvailable(points, range) {
  if (range === '1D' || points.length < 2) return false;
  const first = new Date(`${points[0][0]}T00:00:00Z`);
  const last = new Date(`${points.at(-1)[0]}T00:00:00Z`);
  return (last - first) / 86_400_000 >= RANGES[range];
}

/** 두 통화 계열을 날짜로 맞춰 교차 환율을 만든다. 한쪽이라도 없는 날은 버린다. */
export function cross(numerator, denominator) {
  const den = new Map(denominator);
  return numerator.filter(([d]) => den.has(d)).map(([d, v]) => [d, v / den.get(d)]);
}
