// 產生要部署的 site/：node tools/pack.mjs [版本號]
// 每個檔案的網址都帶版本號，更新後瀏覽器才不會拿到新舊混雜的模組。
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'site'), v = '?v=' + (process.argv[2] || 'dev').slice(0, 8);
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
for (const f of ['index.html', 'manifest.webmanifest', 'icon.svg', 'img', 'css', 'js']) cpSync(join(root, f), join(out, f), { recursive: true });
const js = readdirSync(join(out, 'js')).filter(f => f.endsWith('.js'));
for (const f of js) {
  const p = join(out, 'js', f), s = readFileSync(p, 'utf8').replace(/(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.\/[\w-]+\.js)\2/g, (_, a, q, u) => a + q + u + v + q);
  if (/['"]\.\/[\w-]+\.js['"]/.test(s)) throw new Error(f + ' 還有沒帶版本號的匯入');
  writeFileSync(p, s);
}
const pre = js.filter(f => f !== 'main.js').map(f => `<link rel="modulepreload" href="js/${f}${v}">`).join('\n');
const html = readFileSync(join(out, 'index.html'), 'utf8').replace('css/style.css', '$&' + v).replace('js/main.js', '$&' + v).replace('</head>', pre + '\n</head>');
if (html.split(v).length !== js.length + 2) throw new Error('index.html 的網址沒有全部換到');
writeFileSync(join(out, 'index.html'), html);
console.log('site', v, js.length + ' 個模組');
