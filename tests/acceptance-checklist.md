# 평가 기준 35개 현황

2026-12-05 KST 자체 점검입니다. 공식 채점이 아니며, 최신 상태는 앱의 Audit Report에서 다시 계산됩니다.

| ID | 조건 | 상태 | 근거 |
|---|---|---|---|
| T04-C01 | 제출한 모든 URL(결과물·소스)은 계정 생성 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C02 | 제출한 모든 URL(결과물·소스)은 로그인 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C03 | 비개인 공개 원천의 실제 동적 값을 조회할 수 있다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C04 | 실제 조회 화면에 값이 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C05 | 실제 조회 화면에 단위가 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C06 | 실제 조회 화면에 출처가 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C07 | 실제 조회 화면에 출처 시각이 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C08 | 실제 조회 화면에 조회 시각이 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C09 | 실제 조회 화면에 기준 시간대가 표시된다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C10 | 정상 한 건의 원자료·저장값·화면값이 일치한다. | 자체 점검 MET | Overview·Data Integrity, 실제 ECB 조회 (browser.json) |
| T04-C11 | 브라우저 코드·배포 파일·네트워크 응답·Git 기록에 비밀키 원문이 0건이다. | 자체 점검 MET | 로컬 소스·API 응답·Git 전체 이력 0건(security.json). 배포 주소의 API 응답 3개도 0건 |
| T04-C12 | 느린 외부 응답을 합성 재생하면 별도 실패 상태가 표시된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C13 | 외부 원천의 401 또는 403 거절을 합성 재생하면 별도 실패 상태가 표시된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C14 | 외부 원천의 호출 제한을 합성 재생하면 별도 실패 상태가 표시된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C15 | 오프라인 상태를 합성 재생하면 별도 실패 상태가 표시된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C16 | 응답 형식 변경을 합성 재생하면 별도 실패 상태가 표시된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C17 | 실패 뒤 마지막 정상값이 지워지지 않는다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C18 | 실패 뒤 마지막 정상값에 오래된 값 표시가 붙는다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C19 | 실패 상태에 다시 시도 행동이 보이며, 공개 asset T04-RECOVER-D2를 재생하면 상태가 fresh, error_code가 none으로 돌아오고 다음 날짜의 일별 기록이 정확히 한 건 추가된다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C20 | 기준 시간대의 같은 날짜에 여러 번 성공해도 일별 기록은 한 건이다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C21 | 기준 시간대의 다음 날짜에 성공하면 새 일별 기록이 생긴다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C22 | 서로 다른 Asia/Seoul 실제 날짜에 조회한 공개 원천 기록이 정확히 2건 보존되어 있다. | 미검증 | 확정 기록 2/2건. 플랫폼 기록 2개(12-04, 12-05) 저장 확인. 서버 발급 시각을 볼 수 없어 영수증 대조 0/2건 |
| T04-C23 | 두 기록 각각의 공개 원천 URL·원천 관측 시각·정규화 값·단위가 저장된 일별 값과 화면 표시값에서 일치한다. | 미검증 | 확정 기록 2/2건. 플랫폼 기록 2개(12-04, 12-05) 저장 확인. 서버 발급 시각을 볼 수 없어 영수증 대조 0/2건 |
| T04-C24 | 두 기록을 조회 날짜순으로 놓고 같은 계산 규칙으로 어제 대비 변화값을 다시 계산하면 화면값과 일치한다. | 미검증 | 확정 기록 2/2건. 플랫폼 기록 2개(12-04, 12-05) 저장 확인. 서버 발급 시각을 볼 수 없어 영수증 대조 0/2건 |
| T04-C25 | 공개 심사 화면과 제출 파일에 실제 개인정보 또는 개인 기록이 0건이다. | 미검증 | 자동 패턴 검사 0건. 제출문 포함 육안 확인 필요 |
| T04-C26 | 다섯 실패 재생에는 합성 시험값만 사용한다. | 자체 점검 MET | Failure Lab 공식 fixture 재생 (browser.json, npm test) |
| T04-C27 | 짧은 확인 방법에 ① 어디로 가나요, ② 3단계 이내 무엇을 하나요, ③ 무엇이 보이면 통과인가요, ④ 안 될 때 무엇이 보이나요가 구분되어 있다. | 미검증 | 초안은 docs/SUBMISSION_TEMPLATE.md. 제출 화면에서 확인 |
| T04-C28 | 제출문에 ① AI에게 맡긴 일, ② 학생이 직접 판단한 일, ③ AI 제안을 따르지 않은 일(없으면 없었던 이유)이 구분되어 있다. | 미검증 | 본인이 직접 작성해야 함 |
| T04-C29 | 제출한 모든 URL(결과물·소스)은 인증 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C30 | 제출한 모든 URL(결과물·소스)은 초대 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C31 | 제출한 모든 URL(결과물·소스)은 비밀번호 입력 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C32 | 제출한 모든 URL(결과물·소스)은 OAuth 연결 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C33 | 제출한 모든 URL(결과물·소스)은 CAPTCHA 통과 없이 새 시크릿 창에서 열린다. | 미검증 | 배포 주소와 저장소는 로그인 없이 200 응답. 제출할 최종 커밋 URL은 시크릿 창에서 확인 필요 |
| T04-C34 | 결과물 URL 필드에 HTTPS URL 한 개가 제출되어 있다. | 미검증 | 제출 전 |
| T04-C35 | 소스 URL 필드에 HTTPS URL 한 개가 제출되어 있고, URL에는 전체 소스 상태를 다시 받을 수 있는 40자리 또는 64자리 소문자 16진수 commit 식별자가 포함되어 있다. | 미검증 | 제출 전 |

합계: 미검증 15개, 자체 점검 MET 20개
