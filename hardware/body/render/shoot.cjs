// Pictures of Flo's body: node shoot.cjs <outdir> [name=query ...]
// Serves hardware/body over http, opens render/render.html with each query and
// saves <outdir>/<name>.png. Example: node shoot.cjs ../renders hero="view=hero&colour=lime"
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const [outDir, ...jobs] = process.argv.slice(2);
const TYPES = { '.png': 'image/png', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.stl': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  });
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fs.mkdirSync(outDir, { recursive: true });
  for (const job of jobs) {
    const [name, query] = job.split('=', 2).length === 2 ? [job.slice(0, job.indexOf('=')), job.slice(job.indexOf('=') + 1)] : [job, ''];
    const params = new URLSearchParams(query);
    const w = +(params.get('w') || 1600), h = +(params.get('h') || 1200);
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(`http://127.0.0.1:${port}/render/render.html?${query}`);
    await page.waitForFunction(() => window.READY === true, null, { timeout: 180000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    console.log(name, errs.length ? 'ERRORS: ' + errs.join(' | ') : 'ok');
    await page.close();
  }
  await browser.close();
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
