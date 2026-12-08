const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {
  createSantaCycle,
  createStore,
  handleApi,
  RoomStore,
  sendJson,
} = require('../lib/santaApp');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function createServerApp(options = {}) {
  const store = createStore(options);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = reqUrl.pathname;

      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname, store);
        return;
      }

      serveStatic(req, res, pathname);
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, {
        error: err.message || 'Đã xảy ra lỗi máy chủ.',
      });
    }
  });

  return { server, store };
}

function serveStatic(_req, res, pathname) {
  let targetPath = pathname === '/' ? '/index.html' : pathname;

  if (/^\/room\/[A-Za-z0-9]+\/?$/.test(pathname)) {
    targetPath = '/index.html';
  }

  const normalized = path.normalize(targetPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500);
      res.end('Internal Server Error');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createServerApp();
  server.listen(port, () => {
    console.log(`Secret Santa server running at http://localhost:${port}`);
  });
}

module.exports = {
  createServerApp,
  createSantaCycle,
  RoomStore,
};
