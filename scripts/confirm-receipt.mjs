// 플랫폼이 발급한 t04_day 영수증의 값을 확정 기록과 대조해 결과만 남긴다. 영수증을 만들지는 않는다.
// 사용: node scripts/confirm-receipt.mjs --created-at <server_created_at> --source-url <..> --observed-at <..> --value <..> --unit <..>
import { readFile, writeFile, rename } from 'node:fs/promises';
import { kstDate } from '../js/core/timezone.js';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const [created, url, observed, value, unit] = ['created-at', 'source-url', 'observed-at', 'value', 'unit'].map(arg);
const stop = (m) => { console.error(m); process.exit(1); };
if (![created, url, observed, value, unit].every(Boolean)) stop('영수증에 적힌 5개 값을 모두 넣으세요: --created-at --source-url --observed-at --value --unit');
if (Number.isNaN(Date.parse(created)) || Number.isNaN(Date.parse(observed)) || !/([zZ]|[+-]\d{2}:\d{2})$/.test(created)) stop('시각은 시간대가 포함된 ISO 형식이어야 합니다(예: 2026-12-04T14:30:00Z).');

const file = new URL('../data/live/evidence.json', import.meta.url);
const doc = JSON.parse(await readFile(file, 'utf8'));
const date = kstDate(created);
const rec = doc.records.find((r) => r.record_date === date);
if (!rec) stop(`영수증의 KST 날짜는 ${date}인데 같은 날짜의 확정 기록이 없습니다.`);
if (rec.receipt.status === 'confirmed') stop(`${date} 기록은 이미 대조를 마쳤습니다.`);
const checks = [
  ['source_url', url === rec.reading.source_url, url, rec.reading.source_url],
  ['source_observed_at', Date.parse(observed) === Date.parse(rec.reading.source_time), observed, rec.reading.source_time],
  ['normalized_value', Number(value) === rec.normalized_value, value, rec.normalized_value],
  ['unit', unit === rec.unit, unit, rec.unit]
];
for (const [k, ok, a, b] of checks) console.log(`${ok ? 'OK  ' : 'FAIL'} ${k}: 영수증 ${a} / 저장값 ${b}`);
if (checks.some((c) => !c[1])) stop('일치하지 않아 기록을 바꾸지 않았습니다. 저장값을 영수증에 맞춰 고치지 마세요.');
rec.receipt = { status: 'confirmed', server_created_at: new Date(created).toISOString(), payload: { source_url: url, source_observed_at: observed, normalized_value: Number(value), unit } };
const tmp = new URL('../data/live/evidence.json.tmp', import.meta.url);
await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`);
await rename(tmp, file);
console.log(`${date} 영수증 대조 완료`);
