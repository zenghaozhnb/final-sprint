#!/usr/bin/env node
/**
 * Zero-dependency local production server for the built `dist/` directory.
 *
 * `vite preview` is fine for tests, but it is tied to the terminal / agent job
 * that launched it. This server is intentionally tiny, only binds loopback by
 * default, and can be started as an independent background process by
 * `scripts/launch.mjs`.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');
const APP_ID = 'final-sprint';

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.wasm', 'application/wasm'],
  ['.gz', 'application/gzip'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.pdf', 'application/pdf'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);

function optionValue(argv, name, fallback) {
  const index = argv.indexOf(name);
  if (index === -1 || index + 1 >= argv.length) return fallback;
  return argv[index + 1];
}

function sendText(res, status, message, extraHeaders = {}) {
  const body = Buffer.from(`${message}\n`, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function cacheControlFor(relativePath) {
  const normalized = relativePath.split(path.sep).join('/').toLowerCase();
  const fileName = normalized.split('/').pop() ?? '';
  if (
    normalized === 'index.html' ||
    normalized === 'sw.js' ||
    normalized === 'registerSW.js'.toLowerCase() ||
    normalized === 'manifest.webmanifest' ||
    fileName.startsWith('workbox-') && fileName.endsWith('.js')
  ) {
    return 'no-cache';
  }
  if (normalized.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  if (normalized === 'tesseract/worker.min.js' || normalized.startsWith('tesseract/core/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

async function resolveFile(root, pathname) {
  const relative = pathname.replace(/^\/+/, '');
  let target = path.resolve(root, relative);
  if (target !== root && !target.startsWith(root + path.sep)) {
    return { kind: 'forbidden' };
  }

  let info = null;
  try {
    info = await stat(target);
  } catch {
    info = null;
  }

  if (info?.isDirectory()) {
    target = path.join(target, 'index.html');
    try {
      info = await stat(target);
    } catch {
      info = null;
    }
  }

  if (info?.isFile()) return { kind: 'file', filePath: target, info };

  // History-style SPA fallback for extension-less paths. Hash routing already
  // keeps ordinary navigation under "/", this is just a compatibility fallback.
  if (path.extname(pathname) === '') {
    const fallback = path.join(root, 'index.html');
    try {
      const fallbackInfo = await stat(fallback);
      if (fallbackInfo.isFile()) return { kind: 'file', filePath: fallback, info: fallbackInfo };
    } catch {
      // The startup check reports a missing build, so a racing delete is a 404.
    }
  }

  return { kind: 'missing' };
}

async function handleRequest(req, res, options) {
  const { root, version } = options;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (pathname.includes('\0')) {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (pathname === '/healthz') {
    const body = Buffer.from(
      JSON.stringify({ ok: true, app: APP_ID, version, pid: process.pid }),
      'utf8',
    );
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }

  const resolved = await resolveFile(root, pathname);
  if (resolved.kind === 'forbidden') {
    sendText(res, 403, 'Forbidden');
    return;
  }
  if (resolved.kind !== 'file') {
    sendText(res, 404, 'Not Found');
    return;
  }

  const { filePath, info } = resolved;
  const relativePath = path.relative(root, filePath);
  const extension = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME_TYPES.get(extension) ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Last-Modified': info.mtime.toUTCString(),
    'Cache-Control': cacheControlFor(relativePath),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  };

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = createReadStream(filePath);
  stream.on('error', () => {
    // Headers may already be sent; terminating the response is the only
    // correct signal to the browser in that case.
    if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
    else res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function openBrowser(url) {
  let command;
  let args;
  if (process.platform === 'win32') {
    command = 'explorer.exe';
    args = [url];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {
    console.error(`[final-sprint] 无法自动打开浏览器，请手动访问 ${url}`);
  });
  child.unref();
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      [
        'Usage: node scripts/serve-dist.mjs [options]',
        '',
        'Options:',
        '  --host <host>   Bind address (default: 127.0.0.1)',
        '  --port <port>   TCP port; 0 picks a free port (default: 4173)',
        '  --root <dir>    Directory to serve (default: dist/)',
        '  --open          Open the URL in the default browser after startup',
      ].join('\n'),
    );
    return;
  }

  const host = optionValue(argv, '--host', process.env.HOST ?? '127.0.0.1');
  const portText = optionValue(argv, '--port', process.env.PORT ?? '4173');
  const port = Number(portText);
  const root = path.resolve(optionValue(argv, '--root', path.join(PROJECT_ROOT, 'dist')));

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: ${portText}`);
  }

  const indexPath = path.join(root, 'index.html');
  if (!existsSync(indexPath)) {
    console.error('[final-sprint] 未找到生产构建：' + indexPath);
    console.error('[final-sprint] 请先运行 npm run build（或双击项目根目录的「启动刷刷计划.cmd」）。');
    process.exitCode = 1;
    return;
  }

  const packageJson = JSON.parse(await readFile(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const version = String(packageJson.version ?? 'unknown');

  const server = createServer((req, res) => {
    handleRequest(req, res, { root, version }).catch((error) => {
      console.error('[final-sprint] request failed:', error);
      if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
      else res.destroy();
    });
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[final-sprint] ${host}:${port} 已被占用，稳定服务未启动。`);
    } else {
      console.error('[final-sprint] server error:', error);
    }
    process.exit(1);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
    const url = `http://${displayHost.includes(':') ? `[${displayHost}]` : displayHost}:${actualPort}`;
    console.log(`[final-sprint] local server ready: ${url} (v${version}, pid ${process.pid})`);
    if (argv.includes('--open')) openBrowser(url);
  });
}

main().catch((error) => {
  console.error('[final-sprint] fatal:', error);
  process.exitCode = 1;
});
