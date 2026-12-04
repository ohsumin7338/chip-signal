// 평가용 확정 기록을 원본 바이트부터 다시 검증한다. 불일치면 종료 코드 1, 아직 미완성이면 2.
import { readFile } from 'node:fs/promises';
import { parseDailyXml, sha256 } from '../api/_lib/ecb.js';
import { validateReading } from '../js/core/validator.js';
import { compare } from '../js/core/engine.js';
import { kstDate, addDays } from '../js/core/timezone.js';

const root = new URL('../', import.meta.url);
const { records } = JSON.parse(await readFile(new URL('data/live/evidence.json', root), 'utf8'));
let bad = 0;
const check = (name, ok, seen) => { if (!ok) bad += 1; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} — ${seen}`); };
for (const r of records) {
  console.log(`\n[${r.record_date}]`);
  let valid = true;
  try { validateReading(r.reading); } catch (e) { valid = e.message; }
  check('공식 9필드 스키마', valid === true, valid === true ? '통과' : valid);
  const bytes = await readFile(new URL(r.raw.path, root));
  check('원본 SHA-256', sha256(bytes) === r.raw.sha256 && bytes.length === r.raw.bytes, `${r.raw.sha256.slice(0, 16)}… ${bytes.length} bytes`);
  const raw = parseDailyXml(bytes.toString('utf8'));
  check('원본 값 = 저장값', Number(raw.raw_rate) === r.normalized_value && r.reading.normalized_value === r.normalized_value, `${raw.raw_rate} / ${r.normalized_value} ${r.unit}`);
  check('원천 고시 시각', new Date(r.source.last_modified).toISOString() === r.reading.source_time, r.reading.source_time);
  check('KST 날짜', kstDate(r.reading.fetched_at) === r.record_date, r.reading.fetched_at);
}
console.log('\n[전체]');
check('날짜 중복 없음', new Set(records.map((r) => r.record_date)).size === records.length, records.map((r) => r.record_date).join(', '));
const sealed = records.filter((r) => r.receipt.status === 'confirmed').length;
console.log(`확정 기록 ${records.length}/2건, 영수증 대조 ${sealed}/2건`);
if (records.length === 2) {
  const [a, b] = [...records].sort((x, y) => Date.parse(x.receipt.server_created_at ?? x.reading.fetched_at) - Date.parse(y.receipt.server_created_at ?? y.reading.fetched_at));
  const c = compare(a, b);
  console.log(`${addDays(a.record_date, 1) === b.record_date ? '전일 대비' : '이전 조회 기록 대비'}: ${c.direction} ${c.magnitude} ${c.unit}`);
}
if (bad) process.exit(1);
if (records.length !== 2 || sealed !== 2) { console.log('→ 아직 미완성입니다. C22~C24는 충족으로 볼 수 없습니다.'); process.exit(2); }
