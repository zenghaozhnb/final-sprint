import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = 'http://127.0.0.1:4173';
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

console.log('\n[1/3] Building production bundle...');
const build = spawnSync(npmCommand, ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (build.status !== 0) process.exit(build.status ?? 1);

console.log('\n[2/3] Starting preview server...');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const preview = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  cwd: root,
  stdio: 'inherit',
});

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Preview server did not become ready in time.');
}

let exitCode = 0;
try {
  await waitForServer();
  console.log('\n[3/3] Running browser scenarios...');
  const scripts = ['e2e-flow', 'e2e-recite', 'e2e-import', 'e2e-data', 'e2e-settings', 'e2e-mobile', 'e2e-offline'];
  for (const script of scripts) {
    console.log(`\n=== ${script} ===`);
    const run = spawnSync(process.execPath, [path.join(root, 'scripts', `${script}.mjs`), base], {
      cwd: root,
      stdio: 'inherit',
    });
    if (run.status !== 0) {
      exitCode = run.status ?? 1;
      break;
    }
  }
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  if (preview.exitCode === null) preview.kill();
}

process.exit(exitCode);
