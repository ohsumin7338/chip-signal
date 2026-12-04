// 평가용 실제 일별 기록을 수집해 확정 스냅샷으로 저장한다.
//   node scripts/collect-live.mjs          오늘(KST) 기록 1건 수집
//   node scripts/collect-live.mjs --dry    저장 없이 조회만
// 이미 있는 날짜는 덮어쓰지 않으며 정확히 2건까지만 받는다.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { queryDaily } from '../api/_lib/ecb.js';
import { processOutcome, emptyState } from '../js/core/engine.js';
import { formatKst } from '../js/core/timezone.js';

const root = new URL('../', import.meta.url);
const file = new URL('data/live/evidence.json', root);
const dry = process.argv.includes('--dry');

let evidence = { schema_version: 'chip-signal-evidence-v1', signal_id: 'ecb-eur-krw', required_count: 2, records: [] };
try { evidence = JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const q = await queryDaily();
if (!q.ok) {
  console.error(`조회 실패: ${q.error_code} — ${q.detail ?? ''} (HTTP ${q.attempt.upstream_status ?? '-'})`);
  console.error('기록을 만들지 않았습니다. 값을 추정해 채우지 않습니다.');
  process.exit(1);
}
const { reading } = q;
console.log(JSON.stringify({ reading, source: q.source, attempt: q.attempt, sha256: q.raw.sha256 }, null, 2));
if (dry) process.exit(0);

const refuse = (m) => { console.error(`\n저장하지 않음: ${m}`); process.exit(2); };
if (!reading.source_time) refuse('원천 시각(Last-Modified)이 없어 C07·C23 증거로 쓸 수 없습니다.');
if (evidence.records.some((r) => r.record_date === reading.record_date)) refuse(`${reading.record_date} 확정 기록이 이미 있습니다(영수증 대조용이라 덮어쓰지 않음).`);
if (evidence.records.length >= 2) refuse('평가용 기록은 정확히 2건이며 이미 확보되었습니다.');

// 화면과 같은 공통 엔진을 통과한 행만 기록한다.
const { state, result } = processOutcome(emptyState(), { kind: 'http', status: 200, headers: {}, payload: reading }, { mode: 'live', at: reading.fetched_at });
if (result !== 'success') refuse('공통 검증을 통과하지 못했습니다.');

const rawPath = `data/live/raw/${reading.record_date}.ecb-daily.xml`;
await mkdir(new URL('data/live/raw/', root), { recursive: true });
await writeFile(new URL(rawPath, root), q.bytes, { flag: 'wx' });
evidence.records.push({
  ...state.daily_readings[0],
  saved_at: new Date().toISOString(),
  source: q.source,
  attempt: q.attempt,
  raw: { path: rawPath, bytes: q.raw.bytes, sha256: q.raw.sha256, content_type: q.raw.content_type },
  receipt: { status: 'pending', server_created_at: null, payload: null }
});
evidence.records.sort((a, b) => a.record_date.localeCompare(b.record_date));
const tmp = new URL('data/live/evidence.json.tmp', root);
await writeFile(tmp, `${JSON.stringify(evidence, null, 2)}\n`);
await rename(tmp, file);

console.log(`\n저장 완료 (${evidence.records.length}/2건): ${fileURLToPath(file)}`);
console.log('\n── t04_day 과정영수증에 넣을 값 ──');
console.log(`source_url          ${reading.source_url}`);
console.log(`source_observed_at  ${reading.source_time}   (${formatKst(reading.source_time)})`);
console.log(`normalized_value    ${reading.normalized_value}`);
console.log(`unit                ${reading.unit}`);
