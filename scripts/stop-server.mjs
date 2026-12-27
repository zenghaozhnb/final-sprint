#!/usr/bin/env node
/** Stop the detached local service started by scripts/launch.mjs. */
import { LOCAL_URL, probeService, sleep } from './local-service.mjs';

async function main() {
  const status = await probeService();
  if (status.state === 'down') {
    console.log('[final-sprint] 稳定服务当前没有运行。');
    return;
  }
  if (status.state === 'compatible') {
    console.error('[final-sprint] 端口上是旧版/开发预览服务，无法安全停止；请关闭运行它的终端。');
    process.exitCode = 1;
    return;
  }
  if (status.state === 'occupied') {
    console.error(`[final-sprint] ${LOCAL_URL} 被其他程序占用，它不是本项目的稳定服务，未执行停止操作。`);
    process.exitCode = 1;
    return;
  }

  try {
    process.kill(status.pid, 'SIGTERM');
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
  console.log(`[final-sprint] 正在停止稳定服务（PID ${status.pid}）...`);

  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(150);
    const after = await probeService(400);
    if (after.state === 'down') {
      console.log('[final-sprint] 稳定服务已停止。');
      return;
    }
  }

  console.error('[final-sprint] 停止超时，请查看任务管理器中的对应 node.exe 进程。');
  process.exitCode = 1;
}

main().catch((error) => {
  console.error('[final-sprint] 停止失败：', error);
  process.exitCode = 1;
});
