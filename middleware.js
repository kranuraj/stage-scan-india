// Edge guard for every request (Vercel Routing Middleware).
// 1. Turns away AI crawlers, scrapers and command-line download tools.
// 2. Serves code and data only to the site's own pages, not to a URL
//    typed in the address bar, a download manager or a script.
export const config = { matcher: '/((?!favicon\\.ico).*)' };

const BOTS = new RegExp([
  'gptbot', 'chatgpt', 'oai-searchbot', 'openai', 'claudebot', 'claude-web', 'claude-user', 'claude-searchbot', 'anthropic',
  'perplexity', 'google-extended', 'googleother', 'gemini', 'bard', 'bytespider', 'bytedance', 'ccbot', 'commoncrawl',
  'cohere', 'diffbot', 'amazonbot', 'applebot', 'facebookbot', 'meta-externalagent', 'meta-externalfetcher', 'youbot',
  'mistral', 'deepseek', 'imagesift', 'omgili', 'timpibot', 'velenpublic', 'webzio', 'petalbot', 'ai2bot', 'duckassist',
  'scrapy', 'crawler', 'spider', 'scraper', 'httrack', 'wget', 'curl', 'python', 'aiohttp', 'httpx', 'go-http', 'java/',
  'okhttp', 'node-fetch', 'axios', 'undici', 'libwww', 'lwp-', 'headless', 'phantomjs', 'puppeteer', 'playwright',
  'selenium', 'postman', 'insomnia', 'semrush', 'ahrefs', 'mj12bot', 'dotbot', 'screaming frog', 'sitebulb', 'archive.org',
  'ia_archiver', 'firecrawl', 'jina', 'apify', 'browserless', 'zyte', 'brightdata', 'scrapingbee',
].map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'), 'i');

const PROTECTED = /^\/(data\/|app\.js|style\.css|theme\.js|vendor\/)/;
const deny = (msg, status = 403) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
const pass = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

// ---- password gate ----
// The password lives only in the SITE_PASSWORD environment variable on Vercel.
// A signed cookie remembers the browser for a year; changing the password
// signs everyone out.
const COOKIE = 'ssi_auth';
const OPEN = /^\/(robots\.txt|manifest\.webmanifest|icons\/)/;
const enc = new TextEncoder();
async function sign(pw) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('stage-scan-india/v1'));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const cookieOf = (h, n) => (h.get('cookie') || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === n)?.[1] || '';
const page = (err) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>Stage Scan India</title><link rel="apple-touch-icon" href="/icons/icon-180.png"><meta name="color-scheme" content="light dark">
<style>*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f2f2f7;color:#000;font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;padding:20px}
@media (prefers-color-scheme:dark){body{background:#000;color:#fff}.c{background:#1c1c1e!important}input{background:rgba(118,118,128,.24)!important;color:#fff!important}}
.c{width:100%;max-width:360px;background:#fff;border-radius:22px;padding:30px 24px 26px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.1)}
img{width:64px;height:64px;border-radius:15px}h1{font-size:22px;margin:14px 0 4px;letter-spacing:-.02em}p{margin:0 0 20px;color:#8e8e93;font-size:14px}
input{width:100%;font:17px inherit;font-family:inherit;padding:13px 14px;border:0;border-radius:12px;background:rgba(118,118,128,.12);color:#000;outline:none}
input:focus{box-shadow:0 0 0 3px rgba(0,102,204,.35)}button{width:100%;margin-top:12px;font:600 17px inherit;font-family:inherit;padding:13px;border:0;border-radius:12px;background:#0066cc;color:#fff;cursor:pointer}
.e{color:#d70015;font-size:14px;margin:10px 0 0}</style></head><body><form class="c" method="post" action="/__login">
<img src="/icons/icon-180.png" alt=""><h1>Stage Scan India</h1><p>Enter the password to continue.</p>
<input type="password" name="pw" placeholder="Password" autocomplete="current-password" autofocus required aria-label="Password">
${err ? '<div class="e">Wrong password. Try again.</div>' : ''}<button type="submit">Unlock</button></form></body></html>`,
  { status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });

export default async function middleware(req) {
  const url = new URL(req.url);
  const h = req.headers;
  const ua = h.get('user-agent') || '';
  if (url.pathname === '/robots.txt') return pass();
  if (!ua || ua.length < 20 || BOTS.test(ua)) return deny('Automated access is not allowed.');
  if (!h.get('accept-language')) return deny('Automated access is not allowed.');

  const pw = process.env.SITE_PASSWORD;
  if (!pw) return deny('Site is locked: no password is configured.', 503);
  const token = await sign(pw);
  if (url.pathname === '/__login' && req.method === 'POST') {
    let given = '';
    try { given = String((await req.formData()).get('pw') || ''); } catch {}
    if (given && same(await sign(given), token)) {
      return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store',
        'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` } });
    }
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return page(true);
  }
  if (url.pathname === '/__logout') return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  if (!OPEN.test(url.pathname) && !same(cookieOf(h, COOKIE), token)) {
    return PROTECTED.test(url.pathname) ? deny('Not available.', 404) : page(false);
  }
  if (PROTECTED.test(url.pathname)) {
    const site = h.get('sec-fetch-site');
    const dest = h.get('sec-fetch-dest');
    const mode = h.get('sec-fetch-mode');
    let ok;
    if (site) ok = site === 'same-origin' && dest !== 'document' && mode !== 'navigate';
    else { const ref = h.get('referer'); try { ok = !!ref && new URL(ref).host === url.host; } catch { ok = false; } }
    if (!ok) return deny('Not available.', 404);
  }
  return pass();
}
