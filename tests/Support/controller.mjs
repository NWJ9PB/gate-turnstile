import { serve } from '../../../../tests/Support/http.mjs';

export async function controller(t) {
  const token = 'test-open-token';
  const control = { requests: [], respond: null };
  const base = await serve(t, async (req, res) => {
    if (req.url !== '/open' || req.method !== 'POST' || req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(403).end(); return;
    }
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    control.requests.push({ body, key: req.headers['idempotency-key'] });
    if (control.respond) await control.respond(req, res, body);
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ commandId: body.commandId, accepted: true }));
  });
  return { control, config: { controllerUrl: base + '/open', controllerToken: token } };
}
