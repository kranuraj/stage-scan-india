// Daily rebuild, called by Vercel Cron (see vercel.json). Vercel signs the
// call with CRON_SECRET; the function then pings the project's deploy hook,
// which rebuilds the site from fresh NSE, BSE and Yahoo data.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('forbidden', { status: 403 });
  const hook = process.env.DEPLOY_HOOK_URL;
  if (!hook) return new Response('DEPLOY_HOOK_URL is not set', { status: 503 });
  const r = await fetch(hook, { method: 'POST' });
  return new Response(r.ok ? 'rebuild started' : `deploy hook failed: ${r.status}`, { status: r.ok ? 200 : 502 });
}
