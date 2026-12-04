// 조회 1회의 공통 경로: adapter 호출(제한시간) → 엔진 → 저장소 트랜잭션
import { withDeadline } from './engine.js';

let lastSeq = 0;
const nextSeq = () => { lastSeq = Math.max(lastSeq + 1, Date.now()); return lastSeq; };

/** adapter: { mode, deadline_ms, meta, request(signal) → outcome } */
export async function runReading(store, adapter) {
  const started_seq = nextSeq();
  const t0 = performance.now();
  const outcome = await withDeadline(adapter.request, adapter.deadline_ms);
  const received = performance.now();
  const committed = await store.commit(outcome, { mode: adapter.mode, at: new Date().toISOString(), ...adapter.meta, started_seq });
  return { ...committed, outcome, timing: { request_ms: Math.round(received - t0), store_ms: Math.round(performance.now() - received) } };
}
