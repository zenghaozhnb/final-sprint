// @vitest-environment node
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverScript = path.join(projectRoot, 'scripts', 'serve-dist.mjs');
const packageVersion = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).version as string;
const TITLE = '<title>大学生期末刷刷计划</title>';
const HTML = `<!doctype html><html lang="zh-CN"><head>${TITLE}</head><body><div id="root"></div></body></html>`;
const JS_BODY = 'console.log("stable server fixture");\n';
const GZ_BODY = gzipSync(Buffer.from('fake-traineddata'));

let fixtureRoot = '';
let child: ChildProcess | undefined;
let base = '';
let stderr = '';

async function waitForServer(process: ChildProcess): Promise<string> {
  const stdout = process.stdout;
  if (!stdout) throw new Error('server stdout pipe was not created');
  return await new Promise<string>((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`server did not print its URL. stderr: ${stderr}`)), 8000);
    stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const match = buffer.match(/local server ready: (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    process.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    process.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited before becoming ready (code ${code}). stderr: ${stderr}`));
    });
  });
}

function rawStatus(rawPath: string, method = 'GET'): Promise<number> {
  const url = new URL(base);
  return new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      { hostname: url.hostname, port: Number(url.port), path: rawPath, method },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  fixtureRoot = mkdtempSync(path.join(tmpdir(), 'final-sprint-server-'));
  mkdirSync(path.join(fixtureRoot, 'assets'), { recursive: true });
  mkdirSync(path.join(fixtureRoot, 'tesseract', 'lang'), { recursive: true });
  writeFileSync(path.join(fixtureRoot, 'index.html'), HTML);
  writeFileSync(path.join(fixtureRoot, 'sw.js'), 'self.addEventListener("fetch", () => {});\n');
  writeFileSync(path.join(fixtureRoot, 'assets', 'app-abc123.js'), JS_BODY);
  writeFileSync(path.join(fixtureRoot, 'tesseract', 'lang', 'chi_sim.traineddata.gz'), GZ_BODY);

  child = spawn(
    process.execPath,
    [serverScript, '--root', fixtureRoot, '--host', '127.0.0.1', '--port', '0'],
    { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  base = await waitForServer(child);
}, 15_000);

afterAll(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 2000))]);
  }
  if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
});

describe('stable local server', () => {
  it('reports a machine-readable health payload without caching', async () => {
    const response = await fetch(`${base}/healthz`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      ok: true,
      app: 'final-sprint',
      version: packageVersion,
      pid: child?.pid,
    });
  });

  it('serves index.html at the root and on extension-less SPA paths', async () => {
    for (const route of ['/', '/practice/deep-link']) {
      const response = await fetch(`${base}${route}`);
      expect(response.status, route).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(await response.text()).toContain(TITLE);
    }
  });

  it('uses the right MIME and caching policy for hashed assets and the service worker', async () => {
    const asset = await fetch(`${base}/assets/app-abc123.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await asset.text()).toBe(JS_BODY);

    const sw = await fetch(`${base}/sw.js`);
    expect(sw.status).toBe(200);
    expect(sw.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(sw.headers.get('cache-control')).toBe('no-cache');
  });

  it('answers HEAD without a body and never falls back for a missing asset', async () => {
    const head = await fetch(`${base}/assets/app-abc123.js`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(Number(head.headers.get('content-length'))).toBe(Buffer.byteLength(JS_BODY));
    expect(await head.text()).toBe('');

    const missing = await fetch(`${base}/assets/missing.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await missing.text()).not.toContain(TITLE);
  });

  it('streams the bundled OCR .gz language files as raw bytes (no implicit decoding)', async () => {
    const response = await fetch(`${base}/tesseract/lang/chi_sim.traineddata.gz`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/gzip');
    expect(response.headers.get('content-encoding')).toBeNull();
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.equals(GZ_BODY)).toBe(true);
  });

  it('rejects unsupported methods and path traversal attempts', async () => {
    expect(await rawStatus('/healthz', 'POST')).toBe(405);
    expect(await rawStatus('/%2e%2e%2fpackage.json')).not.toBe(200);
    expect(await rawStatus('/..%5cpackage.json')).not.toBe(200);
  });
});
