import { createHash } from 'node:crypto';

const maxResponseBytes = 4096;
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function gateTurnstileConfiguration(env) {
  return { directoryUrl: env.GATE_TURNSTILE_DIRECTORY_URL, directoryToken: env.GATE_TURNSTILE_DIRECTORY_TOKEN,
    controllerUrl: env.GATE_TURNSTILE_CONTROLLER_URL, controllerToken: env.GATE_TURNSTILE_CONTROLLER_TOKEN };
}

export function createExternalDirectory({ directoryUrl, directoryToken } = {}, { production = false } = {}) {
  if (directoryUrl == null && directoryToken == null) return null;
  let endpoint;
  try { if (typeof directoryUrl === 'string') endpoint = new URL(directoryUrl); } catch { /* Report the setting, not its value. */ }
  const httpLocal = !production && endpoint?.protocol === 'http:' && loopback.has(endpoint.hostname);
  if (!endpoint || (endpoint.protocol !== 'https:' && !httpLocal) || endpoint.username || endpoint.password || /[?#]/.test(endpoint.href)) {
    throw new Error('GATE_TURNSTILE_DIRECTORY_URL must be an HTTPS lookup URL without credentials, a query, or a fragment (HTTP loopback is development only).');
  }
  if (typeof directoryToken !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(directoryToken)) {
    throw new Error('Set GATE_TURNSTILE_DIRECTORY_TOKEN to a read-only directory bearer token.');
  }

  const key = 'external:' + createHash('sha256').update(endpoint.href).digest('hex');
  return Object.freeze({ key, async active(id) {
    const url = new URL(endpoint);
    url.searchParams.set('id', id);
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000),
        headers: { accept: 'application/json', authorization: `Bearer ${directoryToken}`, 'cache-control': 'no-store' } });
      if (response.status === 404) { await response.body?.cancel(); return false; }
      const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (response.status !== 200 || contentType !== 'application/json' || !response.body) { await response.body?.cancel(); return null; }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > maxResponseBytes) return null;
        chunks.push(chunk);
      }
      const row = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
      return row?.id === id && typeof row.active === 'boolean' ? row.active : null;
    } catch { return null; }
  } });
}
