# 공식 fixture 검사

## 파일 무결성 (`npm run verify:assets`)
31/31 통과. 상세는 [evidence/assets.json](evidence/assets.json).
- 원본 바이트 SHA-256: manifest의 17개 파일 모두 일치
- 정규화 SHA-256: fixture 9개 모두 일치. `aleph-json-canonical-v1`의 글로 된 정의는 공식 자료에 없어, 키를 정렬하고 공백을 없앤 JSON으로 계산했을 때 공개 해시 9개가 전부 재현되는 것으로 규칙을 확인했습니다.
- 별도로 받은 README·public-contract·asset-manifest는 ZIP 안의 파일과 바이트 단위로 같습니다.

## 상태 전이 (`npm test`)
정상, 실패 5종, 실패별 복구, 반복 복구 등 14개 순서를 재생해 공식 `expected`와 공식 참조 코드(`adapter-reset.example.js`)의 결과 양쪽과 비교했고 모두 같았습니다.

## 실제 화면 (`npm run test:browser`)
| 검사 | 결과 | 관측 |
|---|---|---|
| [실제 원천] Audit 검사 실행: NOT_MET 0건, 미검증은 미검증으로 남음 | 통과 | MET 19, NOT_MET 0, 미검증 16 |
| Failure Lab: 초기화해도 실제 기록은 그대로이고 외부 조회가 없다 | 통과 |  |
