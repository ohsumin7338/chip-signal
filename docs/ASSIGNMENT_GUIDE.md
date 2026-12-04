# 두 날짜 기록과 제출 순서

## 영수증을 남기는 곳
ALEPH Studio → 과제 4 → 제출 준비 → "선택 과정 기록 남기기" 펼치기 → **실제 공개 원천 기록**. 정확히 2건이어야 하므로 날짜마다 한 번만 누릅니다.

## 1일차 (2026-12-04 KST) — 기록 확보, 플랫폼 기록 1건 저장됨
플랫폼에 저장한 값입니다. 플랫폼 화면에 "현재 과정 기록 1개 · 2026-12-04"로 표시되는 것을 확인했습니다.

| 필드 | 값 |
|---|---|
| source_url | `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml` |
| source_observed_at | `2026-12-03T14:56:37.000Z` |
| normalized_value | `1430.79` |
| unit | `KRW/EUR` |

영수증의 `server_created_at`은 KST로 2026-12-04여야 이 기록과 짝이 됩니다.

## 2일차 (2026-12-05 KST) — 기록 확보, 플랫폼 기록 2건 저장됨
`npm run collect`로 새로 조회한 값입니다. 플랫폼 화면에 "현재 과정 기록 2개 · 2026-12-04 · 2026-12-05"로 표시되는 것을 확인했습니다.

| 필드 | 값 |
|---|---|
| source_url | `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml` |
| source_observed_at | `2026-12-04T14:56:20.000Z` |
| normalized_value | `1425.57` |
| unit | `KRW/EUR` |

정확히 2건이 되었으므로 기록 버튼을 더 누르지 않습니다.

## 영수증 대조 (각각 한 번)
```
npm run receipt -- --created-at <server_created_at> --source-url <url> --observed-at <source_observed_at> --value <값> --unit <단위>
npm run verify:records
```
영수증 파일이나 내부 식별자는 저장소에 넣지 않습니다. 대조에 쓴 4개 값과 발급 시각만 기록됩니다.

1일차 영수증을 그날 발급받지 못했다면 기록을 고치지 말고 두 날짜를 새로 확보해야 합니다. `data/live`의 해당 기록과 원본 XML을 저장소 밖으로 옮긴 뒤 다시 수집합니다.

## 배포와 제출
1. Git 작성자 이메일이 공개 이력에 남습니다. GitHub noreply 주소를 먼저 설정합니다.
2. 커밋한 뒤 `npm run verify:security`로 이력까지 검사합니다. 결과 파일도 커밋합니다.
3. 공개 GitHub 저장소에 올리고 Vercel에서 가져옵니다. 환경변수는 필요 없습니다.
4. Vercel의 Deployment Protection이 꺼져 있는지 확인하고 새 시크릿 창에서 두 URL을 엽니다.
5. 소스 URL은 `https://github.com/<계정>/<저장소>/commit/<40자리 커밋>` 형식입니다.
