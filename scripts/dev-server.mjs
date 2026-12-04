// 로컬 실행용 서버. Vercel과 같은 경로·보안 헤더로 정적 파일과 /api 함수를 제공한다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.md': 'text/markdown', '.xml': 'text/xml' };
const PUBLIC = ['index.html', 'favicon.svg', 'css', 'js', 'data', 'assets', `tests${sep}evidence`];
const API = ['quote', 'history', 'semiconductor'];

export async function createServer({ handlers = {} } = {}) {
  const { headers } = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
  return http.createServer(async (req, res) => {
    for (const h of headers[0].headers) res.setHeader(h.key, h.value);
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    try {
      const api = /^\/api\/([a-z]+)$/.exec(path);
      if (api && API.includes(api[1])) {
        const fn = handlers[api[1]] ?? (await import(`../api/${api[1]}.js`)).default;
        return await fn(req, res);
      }
      const rel = normalize(path === '/' ? 'index.html' : path.slice(1));
      if (!PUBLIC.some((p) => rel === p || rel.startsWith(p + sep))) throw Object.assign(new Error(), { code: 'ENOENT' });
      const body = await readFile(join(root, rel));
      res.setHeader('content-type', `${TYPES[extname(rel)] ?? 'application/octet-stream'}; charset=utf-8`);
      res.setHeader('cache-control', 'no-store');
      res.end(body);
    } catch (e) {
      res.statusCode = ['ENOENT', 'EISDIR'].includes(e.code) ? 404 : 500;
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      res.end(res.statusCode === 404 ? 'Not found' : 'Server error');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  (await createServer()).listen(port, '127.0.0.1', () => console.log(`CHIP SIGNAL → http://localhost:${port}`));
}
