// Shared sign-in helpers for middleware.js and api/*.
// Two passwords: SITE_PASSWORD (everyone) and ADMIN_PASSWORD (owner only).
// The cookie holds an HMAC of the password, so changing a password signs
// out everyone who used it.
export const COOKIE = 'ssi_auth';
const enc = new TextEncoder();
export async function sign(pw, role) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('stage-scan-india/v1/' + role));
  return role[0] + '.' + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
export const cookieOf = (h, n) => { const m = (h.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(n + '=')); try { return m ? decodeURIComponent(m.slice(n.length + 1)) : ''; } catch { return ''; } };
// Users are signed out every week: their token includes the current week,
// which turns over at Monday 00:00 India time.
const IST = 5.5 * 3600e3, WEEK = 7 * 864e5, MON = 4 * 864e5; // 1970-01-01 was a Thursday
export const weekKey = (now = Date.now()) => Math.floor((now + IST - MON) / WEEK);
export const secsToWeekEnd = (now = Date.now()) => Math.max(60, Math.floor(((weekKey(now) + 1) * WEEK + MON - IST - now) / 1000));
export async function tokens() {
  const out = {};
  if (process.env.SITE_PASSWORD) out.user = await sign(process.env.SITE_PASSWORD, 'user/w' + weekKey());
  if (process.env.ADMIN_PASSWORD) out.admin = await sign(process.env.ADMIN_PASSWORD, 'admin');
  return out;
}
// returns 'admin', 'user' or ''
export async function roleOf(h) {
  const c = cookieOf(h, COOKIE), t = await tokens();
  if (same(c, t.admin)) return 'admin';
  if (same(c, t.user)) return 'user';
  return '';
}
