// Keeps email-alert state in the private Vercel Blob store between builds.
//   node scripts/alert-store.mjs get   -> data/raw/alert_state.json and
//                                         data/raw/owner_watchlist.txt
//   node scripts/alert-store.mjs put   <- data/raw/alert_state.json
// The watchlist is every list the owner saved on the site (synced through
// api/sync.js), so alerts follow what the owner watches.
import { get, put } from '@vercel/blob';
import fs from 'node:fs';

const STATE = 'data/raw/alert_state.json', WL = 'data/raw/owner_watchlist.txt';
const read = async (path) => { try { const r = await get(path, { access: 'private' }); return r && r.statusCode === 200 ? await new Response(r.stream).text() : null; } catch { return null; } };
fs.mkdirSync('data/raw', { recursive: true });

if (process.argv[2] === 'get') {
  const st = await read('alerts/state.json');
  if (st) fs.writeFileSync(STATE, st);
  const owner = await read('owner/state.json');
  let syms = [];
  try { syms = Object.values(JSON.parse(JSON.parse(owner).data['ssi.watchlists'] || '{}')).flat(); } catch {}
  if (syms.length) fs.writeFileSync(WL, [...new Set(syms)].join('\n') + '\n');
  console.log(`alert state ${st ? 'restored' : 'new'}; owner watchlist ${syms.length} stocks`);
} else if (process.argv[2] === 'put') {
  if (fs.existsSync(STATE)) await put('alerts/state.json', fs.readFileSync(STATE, 'utf8'), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  console.log('alert state saved');
}
