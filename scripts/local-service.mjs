/**
 * Shared helpers for the long-running local production service.
 * Keep the origin stable: IndexedDB data is scoped to scheme + host + port.
 */
export const LOCAL_HOST = '127.0.0.1';
export const LOCAL_PORT = 4173;
export const LOCAL_URL = `http://${LOCAL_HOST}:${LOCAL_PORT}`;

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers: { accept: '*/*' } });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {number} timeoutMs
 * @returns {Promise<{state: 'stable', version: string, pid: number} | {state: 'compatible'} | {state: 'occupied'} | {state: 'down'}>}
 */
export async function probeService(timeoutMs = 1200) {
  let health;
  try {
    health = await fetchWithTimeout(`${LOCAL_URL}/healthz`, timeoutMs);
  } catch {
    health = null;
  }

  if (health?.ok) {
    try {
      const info = await health.json();
      if (info?.ok === true && info.app === 'final-sprint' && Number.isInteger(info.pid)) {
        return { state: 'stable', version: String(info.version ?? 'unknown'), pid: info.pid };
      }
    } catch {
      // Not our health endpoint; fall through to compatibility probing.
    }
  }

  let response;
  try {
    response = await fetchWithTimeout(`${LOCAL_URL}/`, timeoutMs);
  } catch {
    return { state: 'down' };
  }
  if (!response.ok) return { state: 'occupied' };
  const html = await response.text();
  if (html.includes('<title>大学生期末刷刷计划')) return { state: 'compatible' };
  return { state: 'occupied' };
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
