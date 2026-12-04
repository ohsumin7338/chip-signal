// 공식 fixture의 transport를 실제로 재현한다. 외부 호출은 하지 않으며 expected는 읽지 않는다.
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

export function replayAdapter({ fixture_id, virtual_now, transport, payload }) {
  return {
    mode: 'fixture',
    deadline_ms: transport.deadline_ms,
    meta: { fixture_id, virtual_now },
    async request(signal) {
      await sleep(transport.delay_ms, signal); // T04-TIMEOUT은 5000ms라서 1500ms 제한에 실제로 걸린다
      if (transport.mode === 'offline') return { kind: 'offline', detail: '합성 네트워크 연결 중단' };
      return { kind: 'http', status: transport.status, headers: transport.headers, payload: structuredClone(payload), detail: transport.status >= 400 ? `외부 원천 HTTP ${transport.status}: ${payload?.message ?? ''}` : null };
    }
  };
}
