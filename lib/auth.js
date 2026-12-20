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
export const cookieOf = (h, n) => { const m = (h.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(n + '=')); return m ? decodeURIComponent(m.slice(n.length + 1)) : ''; };
export async function tokens() {
  const out = {};
  if (process.env.SITE_PASSWORD) out.user = await sign(process.env.SITE_PASSWORD, 'user');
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
