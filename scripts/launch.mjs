#!/usr/bin/env node
/**
 * One-command launcher for everyday use.
 *
 * - Builds `dist/` automatically when it is missing.
 * - Reuses the service if it is already healthy.
 * - Otherwise starts `scripts/serve-dist.mjs` as an independent background
 *   process (not tied to this terminal or to an agent session) and opens the
 *   stable origin in the default browser.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_URL, probeService, sleep } from './local-service.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_INDEX = path.join(ROOT, 'dist', 'index.html');
const SERVER_SCRIPT = path.join(ROOT, 'scripts', 'serve-dist.mjs');
const LOG_DIR = path.join(ROOT, 'artifacts', 'logs');
const OUT_LOG = path.join(LOG_DIR, 'stable-server.log');
const ERR_LOG = path.join(LOG_DIR, 'stable-server.err.log');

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

function tailOf(file, maxChars = 1200) {
  try {
    return readFileSync(file, 'utf8').slice(-maxChars).trim();
  } catch {
    return '';
  }
}

function ensureBuild() {
  if (existsSync(DIST_INDEX)) return;
  console.log('[final-sprint] 未找到生产构建，先执行一次构建（只需在首次或清理 dist 后等待）...');
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npmCommand, ['run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0 || !existsSync(DIST_INDEX)) {
    console.error('[final-sprint] 构建失败。请先在项目目录执行 npm install，再重试。');
    process.exit(1);
  }
}

function startDetachedServer() {
  mkdirSync(LOG_DIR, { recursive: true });
  const outFd = openSync(OUT_LOG, 'a');
  const errFd = openSync(ERR_LOG, 'a');
  let child;
  try {
    child = spawn(process.execPath, [SERVER_SCRIPT], {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', outFd, errFd],
      windowsHide: true,
    });
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }
  child.unref();

  let exitedEarly = false;
  child.once('exit', () => {
    exitedEarly = true;
  });
  child.once('error', () => {
    exitedEarly = true;
  });
  return { exitedEarly: () => exitedEarly };
}

function reportFailure(status) {
  if (status.state === 'occupied') {
    console.error(
      `[final-sprint] ${LOCAL_URL} 被其他程序占用，无法启动稳定服务。请关闭占用 4173 端口的程序后重试。`,
    );
    return;
  }
  const errorTail = tailOf(ERR_LOG);
  console.error('[final-sprint] 稳定服务启动超时。');
  if (errorTail) console.error(errorTail);
  console.error(`[final-sprint] 日志：${OUT_LOG} / ${ERR_LOG}`);
}

async function main() {
  let status = await probeService();

  if (status.state === 'down') {
    ensureBuild();
    console.log('[final-sprint] 正在启动稳定本地服务...');
    const server = startDetachedServer();

    for (let attempt = 0; attempt < 60; attempt += 1) {
      await sleep(200);
      status = await probeService(700);
      if (status.state === 'stable' || status.state === 'compatible' || status.state === 'occupied') break;
      if (server.exitedEarly()) break;
    }

    if (status.state === 'stable') {
      console.log(`[final-sprint] 稳定服务已就绪（v${status.version}，后台 PID ${status.pid}）。`);
    } else if (status.state === 'compatible') {
      console.log('[final-sprint] 检测到兼容的本地预览服务，直接使用它。');
    } else {
      reportFailure(status);
      process.exit(1);
    }
  } else if (status.state === 'stable') {
    console.log(`[final-sprint] 稳定服务已在运行（v${status.version}，后台 PID ${status.pid}）。`);
  } else if (status.state === 'compatible') {
    console.log('[final-sprint] 检测到兼容的本地预览服务，直接使用它。');
    console.log('[final-sprint] 日常使用建议关闭旧预览，再运行本项目以启用可独立后台运行的稳定服务。');
  } else {
    reportFailure(status);
    process.exit(1);
  }

  console.log(`[final-sprint] 地址固定为：${LOCAL_URL}/ （请勿改成 localhost，否则浏览器会把它当成另一份数据空间）`);
  console.log('[final-sprint] 关闭这个黑色窗口不会停止服务。下次双击开始脚本只会重新打开页面。');

  if (process.env.FINAL_SPRINT_NO_OPEN !== '1') openBrowser(`${LOCAL_URL}/`);
}

main().catch((error) => {
  console.error('[final-sprint] 启动失败：', error);
  process.exitCode = 1;
});
