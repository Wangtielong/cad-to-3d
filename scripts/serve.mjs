#!/usr/bin/env node
// Zero-dependency local static preview server (with Range support & no-cache).
// Usage: PORT=8780 node scripts/serve.mjs [rootDir]
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(process.argv[2] || process.cwd());
const PORT = parseInt(process.env.PORT || '8780', 10);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
};

const srv = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const fp = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!fp.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(fp, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ext = path.extname(fp).toLowerCase();
    const hdr = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Accept-Ranges': 'bytes',
    };
    if (req.headers.range) {
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range);
      const a = m && m[1] ? parseInt(m[1], 10) : 0;
      const b = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
      res.writeHead(206, { ...hdr, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
      fs.createReadStream(fp, { start: a, end: b }).pipe(res);
    } else {
      res.writeHead(200, { ...hdr, 'Content-Length': st.size });
      fs.createReadStream(fp).pipe(res);
    }
  });
});

srv.listen(PORT, HOST, 511, () => {
  console.log(`WHITE_MODEL_READY http://${HOST}:${PORT}/ (root=${ROOT}, pid=${process.pid})`);
});
