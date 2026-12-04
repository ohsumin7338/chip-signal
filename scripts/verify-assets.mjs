// 공식 패키지 무결성 검사. 결과는 tests/evidence/assets.json 에 실제 관측값으로 남긴다.
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { sep } from 'node:path';
import { canonicalJson } from '../js/core/canonical.js';

const base = new URL('../assets/studio-task-assets/t04-real-information-board/', import.meta.url);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const json = async (p) => JSON.parse(await readFile(new URL(p, base), 'utf8'));
const checks = [];
const check = (name, ok, observed) => { checks.push({ name, ok, observed }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} — ${observed}`); };

const manifest = await json('asset-manifest.json');
const contract = await json('public-contract.json');
const fm = await json('fixture-manifest.json');
const registry = await json('criterion-registry.json');
const PKG = 'aleph-t04-real-information-board-public-contract-v2';
check('package_id', manifest.package_id === PKG && contract.package_id === PKG, manifest.package_id);
check('contract_version', contract.contract_version === '2.0.0', contract.contract_version);
check('fixture contract version', contract.fixture_contract.version === '1.1.0' && fm.contract_version === '1.1.0', fm.contract_version);
const ids = registry.criteria.map((c) => c.id);
check('평가 기준 35개', ids.length === 35 && ids.every((id, i) => id === `T04-C${String(i + 1).padStart(2, '0')}`), `${ids.length}개`);

const present = (await readdir(base, { recursive: true })).map((p) => p.split(sep).join('/')).filter((p) => p !== 'fixtures').sort();
const listed = [...manifest.files.map((f) => f.path), 'asset-manifest.json'].sort();
check('파일 목록 일치', JSON.stringify(present) === JSON.stringify(listed), `보관 ${present.length}개 / 목록 ${manifest.files.length}개 + manifest`);

for (const f of manifest.files) {
  let b;
  try { b = await readFile(new URL(f.path, base)); } catch { check(`원본 SHA-256 ${f.path}`, false, '파일 없음'); continue; }
  check(`원본 SHA-256 ${f.path}`, b.length === f.bytes && sha(b) === f.sha256, `${b.length} bytes, ${sha(b).slice(0, 12)}…`);
}
for (const f of fm.fixtures) {
  const d = await json(`fixtures/${f.file}`);
  const h = `sha256-${sha(canonicalJson(d))}`;
  check(`정규화 SHA-256 ${f.file}`, d.fixture_id === f.fixture_id && h === f.canonical_sha256, h.slice(0, 19) + '…');
}
const failed = checks.filter((c) => !c.ok);
await mkdir(new URL('../tests/evidence/', import.meta.url), { recursive: true });
await writeFile(new URL('../tests/evidence/assets.json', import.meta.url), `${JSON.stringify({ checked_at: new Date().toISOString(), total: checks.length, failed: failed.length, checks }, null, 2)}\n`);
console.log(`\n${checks.length - failed.length}/${checks.length} 통과`);
if (failed.length) { console.error('일치하지 않는 파일이 있습니다. 파일을 고치지 말고 공식 패키지를 다시 받으세요.'); process.exit(1); }
