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
// Passwords live only in Vercel environment variables (SITE_PASSWORD for
// everyone, ADMIN_PASSWORD for the owner). A signed HttpOnly cookie remembers
// the browser for a year; changing a password signs out whoever used it.
import { COOKIE, sign, same, cookieOf, tokens, weekKey, secsToWeekEnd } from './lib/auth.js';
const OPEN = /^\/(robots\.txt|manifest\.webmanifest|icons\/)/;
const page = (err) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>Stage Scan India</title><link rel="apple-touch-icon" href="/icons/icon-180.png"><meta name="color-scheme" content="light">
<style>*{box-sizing:border-box}html,body{height:100%}body{margin:0;min-height:100dvh;display:grid;place-items:center;color:#000;font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;padding:20px;
background:#e9ebf0 url(/icons/preview.jpg) center top/cover no-repeat;overflow:hidden}
body::before{content:"";position:fixed;inset:0;background:linear-gradient(180deg,rgba(242,242,247,.15),rgba(242,242,247,.55))}
.c{position:relative;width:100%;max-width:380px;background:rgba(255,255,255,.82);-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);border-radius:24px;padding:32px 26px 24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.18),0 0 0 .5px rgba(0,0,0,.06)}
img{width:64px;height:64px;border-radius:15px;box-shadow:0 4px 14px rgba(0,0,0,.15)}h1{font-size:23px;margin:14px 0 4px;letter-spacing:-.02em}
.t{margin:0 0 18px;color:#5d5d63;font-size:14.5px}.f{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:0 0 20px}
.f span{font-size:12px;font-weight:500;background:rgba(0,102,204,.09);color:#0059b3;border-radius:999px;padding:4px 10px}
input{width:100%;font-size:17px;font-family:inherit;padding:13px 14px;border:0;border-radius:12px;background:rgba(118,118,128,.12);color:#000;outline:none}
input:focus{box-shadow:0 0 0 3px rgba(0,102,204,.35)}button{width:100%;margin-top:12px;font-weight:600;font-size:17px;font-family:inherit;padding:13px;border:0;border-radius:12px;background:#0066cc;color:#fff;cursor:pointer}
.e{color:#d70015;font-size:14px;margin:10px 0 0}
.k{display:flex;gap:10px;align-items:flex-start;text-align:left;margin:14px 2px 0;font-size:12.5px;line-height:1.45;color:#3c3c43;cursor:pointer}
.k input{flex:none;width:18px;height:18px;margin:1px 0 0;padding:0;accent-color:#0066cc;cursor:pointer}
form:has(.k input:not(:checked)) button{background:#a7b8cc;cursor:not-allowed;pointer-events:none}.n{margin:16px 0 0;font-size:13px;color:#6e6e73}</style></head><body><form class="c" method="post" action="/__login">
<img src="/icons/icon-180.png" alt=""><h1>Stage Scan India</h1><p class="t">Weinstein stage analysis for every NSE and BSE stock, updated every week.</p>
<div class="f"><span>Stage 2 breakouts</span><span>Trend Score</span><span>Sector rotation</span><span>RS leaders</span></div>
<input type="password" name="pw" placeholder="Password" autocomplete="current-password" autofocus required aria-label="Password">
<label class="k"><input type="checkbox" name="agree" value="1" required><span>I understand this site is for <b>learning only</b>. Nothing here is investment advice or a buy or sell recommendation. No personal data is collected; one cookie keeps me signed in.</span></label>
${err ? `<div class="e">${err}</div>` : ''}<button type="submit">Unlock</button>
<p class="n">Invite only. No password? Ask the person who shared this link.</p></form></body></html>`,
  { status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
const YEAR = 'Path=/; Max-Age=31536000; Secure; SameSite=Lax';

export default async function middleware(req) {
  const url = new URL(req.url);
  const h = req.headers;
  const ua = h.get('user-agent') || '';
  if (url.pathname === '/robots.txt') return pass();
  if (url.pathname === '/api/refresh') return pass(); // Vercel Cron; the function checks CRON_SECRET itself
  if (!ua || ua.length < 20 || BOTS.test(ua)) return deny('Automated access is not allowed.');
  if (!h.get('accept-language')) return deny('Automated access is not allowed.');

  const t = await tokens();
  if (!t.user && !t.admin) return deny('Site is locked: no password is configured.', 503);
  if (url.pathname === '/__login' && req.method === 'POST') {
    let given = '', agreed = false;
    try { const f = await req.formData(); given = String(f.get('pw') || ''); agreed = f.get('agree') === '1'; } catch {}
    if (!agreed) return page('Please tick the box to continue.');
    let role = '';
    if (given && t.admin && same(await sign(given, 'admin'), t.admin)) role = 'admin';
    else if (given && t.user && same(await sign(given, 'user/w' + weekKey()), t.user)) role = 'user';
    if (role) {
      const hd = new Headers({ location: '/', 'cache-control': 'no-store' });
      const life = role === 'admin' ? YEAR : `Path=/; Max-Age=${secsToWeekEnd()}; Secure; SameSite=Lax`;
      hd.append('set-cookie', `${COOKIE}=${t[role]}; HttpOnly; ${life}`);
      hd.append('set-cookie', `ssi_role=${role}; ${life}`);
      return new Response(null, { status: 303, headers: hd });
    }
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return page('Wrong password. Try again.');
  }
  if (url.pathname === '/__logout') {
    const hd = new Headers({ location: '/', 'cache-control': 'no-store' });
    hd.append('set-cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    hd.append('set-cookie', `ssi_role=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
    return new Response(null, { status: 303, headers: hd });
  }
  const c = cookieOf(h, COOKIE);
  if (!OPEN.test(url.pathname) && !same(c, t.user) && !same(c, t.admin)) {
    return PROTECTED.test(url.pathname) || url.pathname.startsWith('/api/') ? deny('Not available.', 404) : page(false);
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
