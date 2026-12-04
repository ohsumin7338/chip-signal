# CHIP SIGNAL

**Semiconductor Market Intelligence** — Monitor the Market. Trust the Data.

반도체 시장에 영향을 주는 환율과 생산 지표를 공식 원천에서 조회하고, 그 값의 출처·시각·저장·장애 복구 과정을 직접 확인하는 대시보드입니다. SKT ALEPH 과제 T04 제출용이며 투자 권유가 아닙니다.

- 핵심 추적 지표: **ECB 유로 기준환율 EUR/KRW** (`ecb-eur-krw`, 단위 `KRW/EUR`)
- 보조 지표: 미 연준 G.17 반도체·전자부품 생산지수(월별), ECB 주요 통화
- API 키 없음. 런타임 의존성 없음

SOXX 대신 환율을 쓰는 이유는 [docs/DATA_SOURCE_POLICY.md](docs/DATA_SOURCE_POLICY.md)에 있습니다.

## 실행

Node.js 20 이상이 필요합니다.

```
npm run dev              # http://localhost:4173
npm test                 # 단위 검사
npm install              # 브라우저 검사용 playwright-core (설치된 Edge/Chrome 사용)
npm run test:browser     # 실제 브라우저 검사
npm run verify:assets    # 공식 패키지 해시 검사
npm run verify:records   # 평가용 기록을 원본부터 재검증
npm run verify:security  # 비밀값·개인정보 검사 (Git 이력 포함)
npm run collect          # 오늘(KST) 평가용 기록 1건 수집. 최대 2건, 덮어쓰지 않음
npm run receipt -- ...   # 플랫폼 영수증과 확정 기록 대조
```

## 구조

```
api/            Vercel 함수. quote(현재값) · history(과거 고시값) · semiconductor(G.17)
api/_lib/       ECB 호출·해석·정규화, 응답 공용 처리
js/core/        LIVE와 FIXTURE가 함께 쓰는 엔진(분류·검증·저장 계산·비교·제한시간)
js/storage.js   IndexedDB 트랜잭션. chip-signal.live / chip-signal.fixture 분리
js/*-adapter.js 실제 조회와 공식 fixture 재생의 입구
js/failure-lab.js · integrity.js · audit.js · main.js · charts.js   화면
data/live/      평가용 확정 기록(evidence.json)과 원본 XML
assets/studio-task-assets/t04-real-information-board/   공식 패키지 원본(수정 금지)
scripts/        수집·검증·로컬 서버
tests/          unit, browser, evidence(검사 결과 JSON)
```

조회 한 번의 흐름: `adapter → withDeadline → processOutcome(분류·검증·비교) → IndexedDB 트랜잭션 → 저장소에서 다시 읽어 표시`

## 출처

Source: European Central Bank (ECB). Board of Governors of the Federal Reserve System (US), G.17 Industrial Production and Capacity Utilization.
