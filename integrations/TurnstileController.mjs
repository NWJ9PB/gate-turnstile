const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function createTurnstileController({ controllerUrl, controllerToken } = {}, { production = false } = {}) {
  if (controllerUrl == null && controllerToken == null) return null;
  let url;
  try { if (typeof controllerUrl === 'string') url = new URL(controllerUrl); } catch { /* Do not echo settings. */ }
  const local = !production && url?.protocol === 'http:' && loopback.has(url.hostname);
  if (!url || (url.protocol !== 'https:' && !local) || url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error('GATE_TURNSTILE_CONTROLLER_URL must be a fixed HTTPS URL without credentials, a query, or a fragment (HTTP loopback is development only).');
  }
  if (typeof controllerToken !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(controllerToken)) {
    throw new Error('Set GATE_TURNSTILE_CONTROLLER_TOKEN to a controller bearer token.');
  }

  return Object.freeze({ async open(deviceId, commandId) {
    try {
      const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
        headers: { authorization: `Bearer ${controllerToken}`, 'content-type': 'application/json', accept: 'application/json', 'idempotency-key': commandId },
        body: JSON.stringify({ deviceId, commandId }),
      });
      const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (response.status !== 200 || contentType !== 'application/json' || !response.body) {
        await response.body?.cancel();
        return 'unconfirmed';
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > 4096) return 'unconfirmed';
        chunks.push(chunk);
      }
      const ack = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
      if (ack?.commandId !== commandId || typeof ack.accepted !== 'boolean') return 'unconfirmed';
      return ack.accepted ? 'accepted' : 'declined';
    } catch { return 'unconfirmed'; }
  } });
}
