# 데이터 사전

## 정규화 읽기 (공식 9필드)

| 필드 | EUR/KRW에서의 값 | 원본 위치 |
|---|---|---|
| signal_id | `ecb-eur-krw` | 고정값 |
| normalized_value | 숫자. 원본 자릿수 유지 | `Cube[@currency="KRW"]/@rate` |
| unit | `KRW/EUR` (1유로당 원) | ECB 고시 방식 |
| source_name | `European Central Bank (ECB)` | `gesmes:Sender/gesmes:name` |
| source_url | 일별 XML 주소 | 고정값 |
| source_time | 파일 고시 시각(UTC ISO) 또는 null | HTTP `Last-Modified` |
| fetched_at | 서버가 응답 수신을 마친 시각 | 서버 시계 |
| record_timezone | `Asia/Seoul` | 계약 |
| record_date | fetched_at의 KST 날짜 | 계산 |

## 일별 행 (기본키 `signal_id + record_date`)
`record_id`, `signal_id`, `record_date`, `normalized_value`, `unit`, `first_fetched_at`, `last_fetched_at`, `reading`

## 조회 메타데이터 (행과 분리 저장)
`source`(기준일, 원본 환율 문자열, Last-Modified), `attempt`(시작·종료·소요·HTTP 상태), `raw`(원본 XML, 크기, SHA-256), `cache`

## 평가용 확정 기록 `data/live/evidence.json`
일별 행에 `source`, `attempt`, `raw.path`와 `receipt`를 더한 것입니다. 영수증의 `source_observed_at`은 `reading.source_time`과 같은 뜻입니다.

## 계산
- 변화 = 현재 − 이전(저장값 자릿수까지), 수익률 = (현재/이전 − 1)×100
- 이동평균: 최근 5·20개 고시값의 산술평균. 표본이 모자라면 비움
- 변동성: 최근 20개 일별 수익률의 표본표준편차(가격 21개 필요). 연율화 = ×√252
- 이동평균·변동성은 과거 고시값에만 쓰고, 직접 수집한 일별 기록에는 쓰지 않음
