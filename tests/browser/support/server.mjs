// Static, localhost-only test server. Production files are never rewritten.
// Dedicated URL prefixes replace only external auth/cloud services in tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep, extname } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const prefixes = ['/session/time-tracker/', '/auth/time-tracker/', '/time-tracker/'];

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:8768');
    const prefix = prefixes.find(value => url.pathname.startsWith(value));
    if (!prefix) { res.writeHead(404).end(); return; }
    let relative = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
    if (relative === '__setup') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<button id="login">Entrar</button>');
      return;
    }
    if (req.headers.cookie?.includes('focus-test-slow=1')) {
      // A cached reopening must succeed while every static network request hangs.
      await new Promise(resolve => setTimeout(resolve, 10_000).unref());
      if (res.destroyed) return;
    }
    if (prefix.startsWith('/session/') && relative === 'js/cloud.js') relative = 'tests/browser/support/cloud-mock.js';
    if (prefix.startsWith('/auth/') && relative === 'js/vendor/firebase/firebase-auth.js') relative = 'tests/browser/support/auth-mock.js';
    const path = resolve(root, relative);
    if (!path.startsWith(resolve(root) + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
}).listen(8768, '127.0.0.1');
