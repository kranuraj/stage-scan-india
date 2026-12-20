// Owner-only settings sync: watchlists and chart preferences, kept in a
// private Vercel Blob so they follow the owner to every device.
import { get, put } from '@vercel/blob';
import { roleOf } from '../lib/auth.js';

const PATH = 'owner/state.json';
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function GET(request) {
  if ((await roleOf(request.headers)) !== 'admin') return json({ error: 'forbidden' }, 403);
  try {
    const r = await get(PATH, { access: 'private' });
    if (!r || r.statusCode !== 200) return json({ t: 0, data: {} });
    return json(JSON.parse(await new Response(r.stream).text()));
  } catch { return json({ t: 0, data: {} }); }
}

export async function PUT(request) {
  if ((await roleOf(request.headers)) !== 'admin') return json({ error: 'forbidden' }, 403);
  if (request.headers.get('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin') return json({ error: 'forbidden' }, 403);
  const body = await request.text();
  if (body.length > 256 * 1024) return json({ error: 'too large' }, 413);
  let o; try { o = JSON.parse(body); } catch { return json({ error: 'bad json' }, 400); }
  if (!o || typeof o.data !== 'object') return json({ error: 'bad shape' }, 400);
  const state = { t: Date.now(), data: o.data };
  await put(PATH, JSON.stringify(state), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  return json({ ok: true, t: state.t });
}
