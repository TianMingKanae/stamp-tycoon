// 本機試玩用的靜態伺服器：npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL(process.argv[2] === 'site' ? '../site/' : '..', import.meta.url)), port = +process.env.PORT || 5173;
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
createServer(async (q, r) => {
  try {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
    if (p.startsWith('..')) throw 0;
    const b = await readFile(join(root, p)); r.writeHead(200, { 'content-type': (type[extname(p)] || 'application/octet-stream') + ';charset=utf-8', 'cache-control': 'no-store' }).end(b);
  } catch { r.writeHead(404).end('404'); }
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));
