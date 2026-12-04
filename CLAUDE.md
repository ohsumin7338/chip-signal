# CHIP SIGNAL 작업 규칙

- `assets/studio-task-assets/` 아래 공식 파일은 수정하지 않는다. 바뀌면 `npm run verify:assets`가 실패한다.
- `data/live/`는 실제 조회 기록이다. 손으로 고치거나 만들지 않고 `npm run collect`로만 추가한다(정확히 2건).
- 영수증은 플랫폼이 발급한다. `npm run receipt`는 대조만 한다.
- 상태 전이·비교 규칙은 `js/core/engine.js` 한 곳에만 둔다. LIVE나 FIXTURE 전용 분기를 만들지 않는다.
- fixture의 `expected`는 판정 함수와 테스트에서만 읽는다.
- 없는 값은 0이나 추정치로 채우지 않는다. 관측하지 못한 평가 조건은 미검증으로 둔다.
- 변경 후: `npm test`, `npm run test:browser`, `npm run verify:security`.
