// 추적 지표 정의 한 곳. 서버·브라우저·수집 스크립트가 모두 이 값을 쓴다.
export const SIGNAL = Object.freeze({
  signal_id: 'ecb-eur-krw',
  unit: 'KRW/EUR',
  source_name: 'European Central Bank (ECB)',
  source_url: 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
  currency: 'KRW'
});
