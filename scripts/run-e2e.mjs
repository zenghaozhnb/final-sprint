import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Run E2E on a separate port so they never disturb the everyday service (4173)
// or an open browser tab that is using it.
const port = Number(process.env.E2E_PORT || 4174);
const base = `http://127.0.0.1:${port}`;
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

console.log('\n[1/3] Building production bundle...');
const build = spawnSync(npmCommand, ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (build.status !== 0) process.exit(build.status ?? 1);

console.log(`\n[2/3] Starting the stable local server on ${base}...`);
const server = spawn(
  process.execPath,
  [path.join(root, 'scripts', 'serve-dist.mjs'), '--host', '127.0.0.1', '--port', String(port)],
  {
    cwd: root,
    stdio: 'inherit',
  },
);

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${base}/healthz`);
      if (response.ok) {
        const info = await response.json();
        if (info?.ok === true && info.app === 'final-sprint') return;
      }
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
  const scripts = [
    'e2e-flow',
    'e2e-recite',
    'e2e-import',
    'e2e-data',
    'e2e-settings',
    'e2e-install',
    'e2e-mobile',
    'e2e-mobile-focus',
    'e2e-offline',
  ];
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
  if (server.exitCode === null) server.kill();
}

process.exit(exitCode);
