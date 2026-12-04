# 데이터 원천과 이용 조건

조사일: 2026-12-04. 약관은 바뀔 수 있으므로 제출 전 다시 확인합니다.

## SOXX를 핵심 지표로 쓰지 않은 이유

| 후보 | SOXX 지원 | 확인한 조건 | 판단 |
|---|---|---|---|
| Twelve Data Basic(무료) | 키가 없어 실제 응답은 확인하지 못함 | [요금 안내](https://twelvedata.com/pricing): 내부 시험·평가 전용이며 사용자에게 표시하거나 외부에 공유할 수 없음. 분당 8·일 800 크레딧 | 공개 대시보드에 쓸 수 없음 |
| Twelve Data 개인 유료 | 위와 같음 | [이용 구분](https://support.twelvedata.com/en/articles/5332349-commercial-and-personal-usage): 개인·내부 용도 | 공개 표시 불가 |
| Twelve Data 비즈니스 | 위와 같음 | [약관](https://twelvedata.com/terms) 2.4: 외부 표시·재배포는 별도 권한이나 계약 필요 | 유료. 결제하지 않음 |
| Alpha Vantage | 키가 없어 실제 응답은 확인하지 못함 | [문서](https://www.alphavantage.co/documentation/): 실시간·15분 지연 미국 시세는 거래소 규제 대상이며 유료. [약관](https://www.alphavantage.co/terms_of_service/) 2조: 서면 합의가 없으면 개인·비상업 용도이며, 다른 사람이 정보에 직간접으로 접근하게 하는 사용은 상업적 사용으로 분류 | 공개 대시보드에 쓸 수 없음 |

비공식 API와 스크래핑은 검토 대상에서 뺐습니다.

## 채택한 원천

### 1. ECB 유로 기준환율 — 핵심 지표
- 현재값: `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml`
- 과거값: `https://data-api.ecb.europa.eu/service/data/EXR/...`
- 조건: [ECB 이용 안내](https://www.ecb.europa.eu/services/disclaimer/html/index.en.html) — 정확히 옮기고 ECB를 출처로 밝히면 자유 이용 가능
- 갱신: ECB 영업일마다 1회, 16:00 CET 전후. 실시간 시세가 아니며 거래 기준으로 쓰는 것은 권장되지 않음
- 인증 없음. 공개된 호출 한도는 찾지 못했고, 서버에서 30초 캐시와 중복 요청 합치기로 호출을 줄임
- 제공하지 않는 것: 시가·고가·저가, 거래량, 장중 값

**원천 시각**: XML은 기준일(날짜)만 주고 시각은 주지 않습니다. 시각을 지어내지 않고 ECB 서버가 응답에 붙인 `Last-Modified`(파일 고시 시각)를 `source_time`으로 저장하며, 기준일은 따로 보관합니다. 헤더가 없으면 `null`입니다.

### 2. 미 연준 G.17 — 보조 지표
- `https://www.federalreserve.gov/releases/g17/Current/ipdisk/ip_sa.txt`의 `G3344`(반도체 및 기타 전자부품), `B50001`(전체)
- 조건: [연준 이사회 안내](https://www.federalreserve.gov/disclaimer.htm) — 별도 표시가 없으면 공개 저작물, 출처 표기 요청
- 월 1회. 생산량 지수이며 주가가 아님

## 대안 비교

| | ECB EUR/KRW | G.17 반도체 생산지수 |
|---|---|---|
| 갱신 | 영업일마다 | 월 1회 |
| 이틀 조회 시 변화 | 대개 있음 | 거의 항상 0 |
| 반도체 관련성 | 간접(결제 통화·원가) | 직접 |

핵심 지표는 2026-12-04에 사용자가 EUR/KRW로 확정했습니다.
