// 공개될 파일, 실제 API 응답, Git 전체 이력에서 비밀값과 개인정보 패턴을 찾는다.
// 발견한 값 자체는 출력하지 않고 위치와 종류만 남긴다.
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, sep } from 'node:path';
import { createServer } from './dev-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const SKIP = new Set(['node_modules', '.git', '.claude', '.vercel']); // 모두 .gitignore/.vercelignore 대상
const isEnv = (n) => /^\.env/.test(n) && n !== '.env.example';

const SECRET = [
  ['개인키 블록', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS 키', /\bAKIA[0-9A-Z]{16}\b/], ['GitHub 토큰', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,})\b/],
  ['sk- 형식 키', /\bsk-[A-Za-z0-9_-]{20,}\b/], ['Google API 키', /\bAIza[0-9A-Za-z_-]{30,}\b/], ['JWT', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['키 쿼리 파라미터', /[?&](api[-_]?key|token|access[-_]?key)=[A-Za-z0-9_-]{8,}/i],
  ['키 대입', /(api[-_]?key|secret|password|passwd|access[-_]?token)["']?\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{12,}["']/i],
  ['환경변수 키 값', /^[A-Z_]*(KEY|SECRET|TOKEN|PASSWORD)=\S+/m]
];
const PERSONAL = [
  ['이메일', /\b[\w.+-]+@(?!users\.noreply\.github\.com|anthropic\.com)[\w-]+\.[a-z]{2,}\b/i],
  ['휴대전화', /\b01[016789]-?\d{3,4}-?\d{4}\b/], ['주민등록번호 형식', /\b\d{6}-[1-4]\d{6}\b/],
  ['사용자 홈 경로', /[A-Z]:[\\/]+Users[\\/]+(?!USERNAME)[\w.-]+/i]
];
const name = userInfo().username;
if (name.length >= 4) PERSONAL.push(['OS 계정명', new RegExp(`\\b${name.replace(/[^\w]/g, '.')}\\b`, 'i')]);

const found = { secrets: [], personal: [] };
// 실제 환경변수 파일이 있으면 그 값 원문도 직접 찾는다
const literal = [];
for (const f of (await readdir(root)).filter(isEnv)) {
  for (const l of (await readFile(join(root, f), 'utf8')).split(/\r?\n/)) {
    const v = /^\s*[\w.]+\s*=\s*["']?(.*?)["']?\s*$/.exec(l)?.[1];
    if (v && v.length >= 8) literal.push(v);
  }
}
function scan(where, text) {
  for (const [kind, re] of SECRET) if (re.test(text)) found.secrets.push({ where, kind });
  if (literal.some((v) => text.includes(v))) found.secrets.push({ where, kind: '환경변수 파일의 값' });
  for (const [kind, re] of PERSONAL) if (re.test(text)) found.personal.push({ where, kind });
}

const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name).slice(root.length))
  .filter((p) => !p.split(sep).some((x) => SKIP.has(x)) && !isEnv(p.split(sep).at(-1)) && !/\.(png|jpg|zip)$/i.test(p) && !p.endsWith(`evidence${sep}security.json`));
for (const f of files) scan(f.split(sep).join('/'), await readFile(join(root, f), 'utf8'));

const server = (await createServer()).listen(0, '127.0.0.1');
await new Promise((r) => { server.once('listening', r); });
const base = `http://127.0.0.1:${server.address().port}`;
const paths = ['/', '/api/quote', '/api/history', '/api/semiconductor', '/api/quote?signal=nope', '/.env', '/package.json'];
const statuses = {};
for (const p of paths) {
  const r = await fetch(base + p);
  statuses[p] = r.status;
  scan(`응답 ${p}`, `${JSON.stringify([...r.headers])}\n${await r.text()}`);
}
server.close();
if (statuses['/.env'] !== 404) found.secrets.push({ where: '/.env', kind: '환경변수 파일이 노출됨' });

const git = { scanned: false, commits: 0 };
if (existsSync(join(root, '.git'))) {
  const run = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    git.commits = run('rev-list', '--all').trim().split('\n').filter(Boolean).length;
    if (git.commits) { scan('Git 전체 이력', run('log', '--all', '-p', '--format=%H%n%an <%ae>%n%cn <%ce>%n%B')); git.scanned = true; }
  } catch { /* 커밋이 없는 저장소 */ }
}
const out = { checked_at: new Date().toISOString(), files: files.length, responses: paths.length, statuses, git, secrets: { findings: found.secrets.length, items: found.secrets }, personal: { findings: found.personal.length, items: found.personal } };
await mkdir(join(root, 'tests/evidence'), { recursive: true });
await writeFile(join(root, 'tests/evidence/security.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`파일 ${out.files}개, 응답 ${out.responses}개, 커밋 ${git.scanned ? git.commits : '검사 안 함(Git 저장소 없음)'}`);
console.log(`비밀값 ${out.secrets.findings}건, 개인정보 패턴 ${out.personal.findings}건`);
for (const x of [...found.secrets, ...found.personal]) console.log(`  - ${x.kind}: ${x.where}`);
process.exit(found.secrets.length || found.personal.length ? 1 : 0);
