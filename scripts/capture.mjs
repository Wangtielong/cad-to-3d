#!/usr/bin/env node
// Universal headless Chrome verification capture script for cad-to-3d projects.
// Starts an ephemeral static server for <projectDir>, captures standard verification views,
// and exits non-zero if ANY console error, pageerror, failed network request, or WebGL warning occurs.
//
// Usage:
//   node scripts/capture.mjs <projectDir> <outDir> [--views overview-day,overview-night,top-plan]
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const args = process.argv.slice(2);
const projectDir = path.resolve(args[0] || '.');
const outDir = path.resolve(args[1] || path.join(projectDir, 'screenshots'));
fs.mkdirSync(outDir, { recursive: true });

// Locate puppeteer-core across common install locations
function loadPuppeteer() {
  const candidates = [
    path.join(projectDir, 'package.json'),
    path.join(process.cwd(), 'package.json'),
    '/tmp/cadtools/package.json',
    path.join(process.env.HOME || '', 'Claude/light-scene/package.json'),
  ];
  for (const pkg of candidates) {
    if (fs.existsSync(pkg)) {
      try { return createRequire(pkg)('puppeteer-core'); } catch {}
    }
  }
  try { return createRequire(import.meta.url)('puppeteer-core'); } catch {}
  try { return createRequire(import.meta.url)('puppeteer'); } catch {}
  console.error('Error: puppeteer-core not found. Install with: npm install --no-save puppeteer-core');
  process.exit(2);
}

function findChrome() {
  const paths = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of paths) if (fs.existsSync(p)) return p;
  console.error('Error: Chrome/Chromium executable not found. Set CHROME_PATH.');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.resolve(projectDir, rel);
  if (!full.startsWith(projectDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('Not Found'); return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const whitePath = path.join(projectDir, 'data/white.json');
const white = fs.existsSync(whitePath) ? JSON.parse(fs.readFileSync(whitePath, 'utf8')) : null;
const multiFloor = white && Object.keys(white.floors || {}).length > 1;

const JOBS = [
  ['01-overview-day.png', 'view=overview&look=day'],
  ['02-overview-night.png', 'view=overview&look=night&scene=all'],
  ['03-top-plan.png', 'view=top&look=day'],
];
if (multiFloor) JOBS.push(['04-explode-day.png', 'view=explode&look=day']);

const puppeteer = loadPuppeteer();
const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-to-3d-chrome-'));
const useSwift = process.env.CAD_SWIFTSHADER === '1';
const chromeArgs = useSwift
  ? ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-gpu', '--enable-unsafe-swiftshader']
  : ['--no-first-run', '--no-default-browser-check', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'];

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: 'new',
  userDataDir: tmpProfile,
  protocolTimeout: 180000,
  args: chromeArgs,
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
});

let bad = 0;
try {
  for (const [name, qs] of JOBS) {
    const page = await browser.newPage();
    const logs = [];
    page.on('pageerror', e => { const m = 'pageerror: ' + e.message; logs.push(m); console.error('  !', m); });
    page.on('console', m => {
      const t = m.text();
      if (m.type() === 'error' || (m.type() === 'warning' && /WebGL|GL_|shader/i.test(t))) {
        const msg = `${m.type()}: ${t}`;
        logs.push(msg); console.error('  !', msg);
      }
    });
    page.on('requestfailed', r => { const msg = `requestfailed: ${r.url()} (${r.failure()?.errorText})`; logs.push(msg); console.error('  !', msg); });
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${port}/index.html?shot=1&dpr=1&${qs}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction('window.__ready || window.__w', { timeout: 60000 });
    await page.evaluate(() => {
      if (window.__w?.settle) { window.__w.settle(); for (let i = 0; i < 6; i++) window.__w.frame(1 / 30); }
    });
    await new Promise(r => setTimeout(r, 700));
    await page.evaluate(() => {
      if (window.__w?.frame) { window.__w.kick?.(); window.__w.frame(1 / 30); }
    });
    const outPath = path.join(outDir, name);
    await page.screenshot({ path: outPath, type: 'png' });
    console.log(`${name}  ${((Date.now() - t0) / 1000).toFixed(1)}s  ${logs.length ? logs.join(' | ') : '(0 errors / 0 warnings)'}`);
    bad += logs.length;
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
  fs.rmSync(tmpProfile, { recursive: true, force: true });
}

process.exit(bad ? 1 : 0);
