// Connects the page to Supabase (saved tags) and Spotify (playlists).
(() => {
const C = window.CONFIG, home = location.origin + location.pathname, SP = 'https://api.spotify.com/v1';
const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)), del: k => localStorage.removeItem(k) };
const err = (code, message, x) => Object.assign(new Error(message || code), { code }, x);
const el = id => document.getElementById(id);

// ---- Spotify sign-in (authorization code with PKCE, no secret needed) ----
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = () => b64(crypto.getRandomValues(new Uint8Array(48)));
async function connect() {
  const v = rnd(), state = rnd(); ls.set('sp_login', { v, state });
  const ch = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: C.spotifyClientId, response_type: 'code', redirect_uri: home, state, code_challenge_method: 'S256', code_challenge: ch, scope: 'playlist-read-private playlist-read-collaborative user-read-currently-playing user-read-playback-state user-modify-playback-state' });
}
async function token(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: C.spotifyClientId, ...body }) });
  if (!r.ok) { if (r.status < 500) ls.del('sp'); throw err(r.status < 500 ? 'needs_reauth' : 'upstream_error', 'sign-in failed', { retryable: r.status >= 500 }) }
  const d = await r.json(); ls.set('sp', { a: d.access_token, r: d.refresh_token || body.refresh_token, x: Date.now() + (d.expires_in - 60) * 1000, s: d.scope ?? ls.get('sp')?.s ?? '' });
}
let renewing;
async function access() {
  const s = ls.get('sp'); if (!s) throw err('server_not_connected');
  if (Date.now() < s.x) return s.a;
  await (renewing ||= token({ grant_type: 'refresh_token', refresh_token: s.r }).finally(() => renewing = null));
  return ls.get('sp').a;
}
// When Spotify says to slow down, every request waits together instead of asking again and again.
let gate = 0, hits = 0; const nap = ms => new Promise(r => setTimeout(r, ms));
const slowDown = r => { hits++; const s = Math.max(+r.headers.get('Retry-After') || 0, Math.min(60, 4 * 2 ** Math.min(hits, 4))); gate = Math.max(gate, Date.now() + s * 1000); return err('rate_limited', '', { retryAfterMs: s * 1000 }) };
async function get(path, again, now) {
  const left = gate - Date.now(); if (left > 0) { if (now || left > 90000) throw err('rate_limited', '', { retryAfterMs: left }); await nap(left + Math.random() * 800) }
  const r = await fetch(SP + path, { headers: { Authorization: 'Bearer ' + await access() } });
  if (r.status === 204) return {};
  if (r.status === 401 && !again) { const s = ls.get('sp'); if (s) ls.set('sp', { ...s, x: 0 }); return get(path, true) }
  if (r.status === 429) { const e = slowDown(r); if (now || e.retryAfterMs > 90000 || again > 2) throw e; return get(path, (+again || 0) + 1) }
  hits = 0;
  if (!r.ok) throw err('upstream_error', r.status === 403 ? 'it does not allow this account or playlist' : r.status === 404 ? 'playlist not found' : 'error ' + r.status, { retryable: r.status >= 500 });
  return r.json();
}
// Play controls act on the Spotify app that is open on your phone or computer. Nothing is mixed or streamed here.
async function send(method, path, body, dev) {
  const u = path + (dev ? (path.includes('?') ? '&' : '?') + 'device_id=' + dev : '');
  const r = await fetch(SP + u, { method, headers: { Authorization: 'Bearer ' + await access(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.ok) return {};
  const why = await r.json().then(j => j.error?.reason || j.error?.message || '').catch(() => '');
  if (r.status === 404 && !dev) { const d = (await get('/me/player/devices')).devices || [], p = d.find(x => x.is_active) || d.find(x => !x.is_restricted); if (p) return send(method, path, body, p.id); throw err('no_device') }
  if (r.status === 404) throw err('no_device');
  if (r.status === 403 && /scope/i.test(why)) throw err('need_controls'); if (r.status === 401) throw err('need_controls');
  if (r.status === 403 && /premium/i.test(why)) throw err('need_premium');
  if (r.status === 429) throw slowDown(r);
  throw err('upstream_error', 'it could not do that right now' + (why ? ' (' + why.toLowerCase().replace(/_/g, ' ') + ')' : ''));
}
const track = t => ({ uri: t.uri, name: t.name, creators: (t.artists || []).map(a => ({ name: a.name, uri: a.uri || '' })), parent: { name: t.album?.name }, playback: { duration_ms: t.duration_ms } });
const tools = {
  async get_collection_items({ uri, cursor = 0 }) {
    const d = await get(`/playlists/${uri.split(':').pop()}/items?limit=50&offset=${cursor}`);
    const e = (d.items || []).map(i => i.item || i.track).filter(t => t?.uri);
    return { status: 'READY', entities: e.map(track), pagination: { next_cursor: d.next ? cursor + 50 : null } };
  },
  async get_entity({ uris }) { const d = await get(`/playlists/${uris[0].split(':').pop()}?fields=name`); return { entities: [{ name: d.name }] } },
  async my_playlists() {
    const me = (await get('/me')).id, out = [], snap = {};
    for (let o = 0; o < 1000; o += 50) { const d = await get('/me/playlists?limit=50&offset=' + o); (d.items || []).forEach(p => { if (p?.snapshot_id) snap['spotify:playlist:' + p.id] = p.snapshot_id }); out.push(...(d.items || []).filter(p => p?.owner?.id === me)); if (!d.next) break }
    return { playlists: out.map(p => ({ uri: 'spotify:playlist:' + p.id, name: p.name })), snap };
  },
  get_currently_playing: () => get('/me/player/currently-playing', 0, 1),
  play: ({ uris }) => send('PUT', '/me/player/play', uris ? { uris } : null), pause: () => send('PUT', '/me/player/pause'), next: () => send('POST', '/me/player/next'), previous: () => send('POST', '/me/player/previous'),
  seek: ({ ms }) => send('PUT', '/me/player/seek?position_ms=' + Math.round(ms)),
  search: async ({ q }) => { const m = /track[/:](\w{22})/.exec(q); return { entities: (m ? [await get('/tracks/' + m[1])] : (await get('/search?type=track&limit=10&q=' + encodeURIComponent(q))).tracks?.items || []).filter(Boolean).map(track) } }
};

// ---- Supabase ----
let sb, ready, signedIn = new Promise(r => ready = r);
const cache = new Map(), subs = []; let loaded = false;
const snap = p => ({ id: p.split('/')[1], exists: cache.has(p), data: () => cache.get(p), metadata: { fromCache: !loaded } });
const fire = () => subs.forEach(f => f());
// Saves go into "out" first, so nothing is lost without a signal. They are sent now if possible, or when the connection returns.
let sess = null, writes = 0, sending = null;
const out = () => ls.get('out') || {}, waiting = () => Object.keys(out()).length;
const keep = rows => { const o = out(); rows.forEach(([k, v]) => o[k] = v); ls.set('out', o) };
const sent = rows => { const o = out(); rows.forEach(([k, v]) => { if (JSON.stringify(o[k]) === JSON.stringify(v)) delete o[k] }); ls.set('out', o); dispatchEvent(new Event('outbox')) };
const offline = e => !navigator.onLine || e?.slow || /fetch|network|load failed|timed? ?out|abort/i.test(e?.message || '');
const slow = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(Object.assign(new Error('slow'), { slow: 1 })), ms))]);
const upsert = async (rows, ms = 9000) => { const { error } = await slow(sb.from('docs').upsert(rows.map(([path, data]) => ({ path, data, updated_at: new Date().toISOString() })), { onConflict: 'user_id,path' }), ms); if (error) throw error };
const flush = () => sending ||= (async () => { try { let l; while (sess && navigator.onLine && (l = Object.entries(out()).slice(0, 300)).length) { await upsert(l, 20000); sent(l) } } catch (e) { console.info('Will retry saving: ' + e.message) } finally { sending = null } })();
async function pull() {
  if (!sess) throw err('signed_out'); await flush(); const all = new Map(), n = writes;
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from('docs').select('path,data').not('path', 'like', 'config/songs-%').order('path').range(i, i + 999);
    if (error) throw error; data.forEach(r => all.set(r.path, r.data)); if (data.length < 1000) break;
  }
  if (!sess || (!all.size && cache.size)) throw err('signed_out'); if (n !== writes) return pull();
  Object.entries(out()).forEach(([k, v]) => all.set(k, v)); cache.clear(); all.forEach((v, k) => cache.set(k, v)); loaded = true; ls.set('docs', [...cache]); fire();
}
const put = async rows => {
  const old = rows.map(([k]) => [k, cache.get(k)]); writes++; keep(rows); rows.forEach(([k, v]) => cache.set(k, v)); ls.set('docs', [...cache]);
  try { if (!sess || !navigator.onLine) throw new Error('network'); await upsert(rows); sent(rows) }
  catch (e) { if (!offline(e)) { sent(rows); old.forEach(([k, v]) => v === undefined ? cache.delete(k) : cache.set(k, v)); ls.set('docs', [...cache]); throw e } dispatchEvent(new Event('outbox')) }
  fire();
};
// The song list itself, so a phone needs no Spotify sign-in: config/shelf says how many parts there are and when they were made.
const shelf = {
  async save(l) { const pl = [...new Set(l.t.flatMap(t => t.p))], ix = new Map(pl.map((u, i) => [u, i])), N = 500, parts = Math.ceil(l.t.length / N); for (let i = 0; i < parts; i++) await upsert([['config/songs-' + i, { at: l.at, r: l.t.slice(i * N, i * N + N).map(t => [t.id, t.n, t.a.map(a => [a.n, a.id]), t.al, t.ms, t.b || 0, t.p.map(u => ix.get(u)), t.fm || 0]) }]], 30000); await put([['config/shelf', { at: l.at, hid: l.hid || 0, parts, pl, sn: l.sn || {} }]]) },
  async load() { const h = cache.get('config/shelf'); if (!h) return null; const t = []; for (let i = 0; i < h.parts; i++) { const { data, error } = await sb.from('docs').select('data').eq('path', 'config/songs-' + i).maybeSingle(); if (error) throw error; if (data?.data.at !== h.at) return null; data.data.r.forEach(r => { const x = { id: r[0], n: r[1], a: r[2].map(a => ({ n: a[0], id: a[1] })), al: r[3], ms: r[4], b: r[5], p: r[6].map(k => h.pl[k]) }; if (r[7]) x.fm = r[7]; t.push(x) }) } return { t, at: h.at, hid: h.hid, sn: h.sn } }
};
const sub = f => { subs.push(f); setTimeout(f, 0) };
const db = {
  shelf, waiting, hasSpotify: () => !!ls.get('sp'), canControl: () => /modify-playback/.test(ls.get('sp')?.s || ''), connect,
  many: async rows => { for (let i = 0; i < rows.length; i += 400) await put(rows.slice(i, i + 400).map(([p, d]) => [p, JSON.parse(JSON.stringify(d))])) },
  doc: p => ({ onSnapshot: f => sub(() => f(snap(p))), set: d => put([[p, JSON.parse(JSON.stringify(d))]]) }),
  collection: c => ({ onSnapshot: f => sub(() => f({ docs: [...cache.keys()].filter(k => k.startsWith(c + '/')).map(snap), metadata: { fromCache: !loaded } })) })
};
window.claude = { use: async n => n === 'mcp' ? { callTool: async (_, t, i) => ({ payload: await tools[t](i) }) } : n === 'db' ? (await signedIn, db) : null };

addEventListener('DOMContentLoaded', async () => {
  const note = m => el('lmsg').textContent = m;
  if (!C.supabaseUrl || !C.supabaseKey || !C.spotifyClientId) { el('login').hidden = false; el('lf').hidden = true; return note('This site is not set up yet: fill in config.js.') }
  const q = new URLSearchParams(location.search), l = ls.get('sp_login');
  if (q.has('state')) {
    history.replaceState(null, '', home); ls.del('sp_login');
    if (l && q.get('state') === l.state && q.has('code')) await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: home, code_verifier: l.v }).catch(() => 0);
  }
  sb = supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { flowType: 'implicit' } });
  const label = () => el('spc').textContent = ls.get('sp') ? 'Reconnect Spotify' : 'Connect Spotify'; label();
  el('spc').onclick = connect;
  el('out').onclick = async () => { if (waiting() && !confirm('Some changes have not been sent yet and would be lost. Sign out anyway?')) return; await sb.auth.signOut(); ['sp', 'docs', 'lib', 'fil', 'sd', 'cs', 'so', 'out', 'pld', 'syev'].forEach(ls.del); location.reload() };
  const say = e => /invalid login/i.test(e.message) ? 'That email and password don’t match. If you haven’t set a password yet, do it on your computer under Sources.' : /rate limit/i.test(e.message) ? 'Too many emails were requested. Use your password instead, or wait an hour.' : /fetch|network|load failed/i.test(e.message) ? 'No connection. Try again when you have a signal.' : e.message;
  el('lf').onsubmit = async e => { e.preventDefault(); const p = el('lpw').value; if (!p) { el('lpw').focus(); return note('Enter your password.') } el('lb').disabled = true; note('Signing you in…'); const { error } = await sb.auth.signInWithPassword({ email: el('lem').value.trim(), password: p }); el('lb').disabled = false; if (!error) el('lpw').value = ''; note(error ? say(error) : '') };
  el('lml').onclick = async () => { if (!el('lem').reportValidity()) return; el('lml').disabled = true; const { error } = await sb.auth.signInWithOtp({ email: el('lem').value.trim(), options: { emailRedirectTo: home, shouldCreateUser: false } }); el('lml').disabled = false; note(error ? say(error) : 'Check your email and open the link on this device.'); el('pf').hidden = !!error };
  for (const [c, i] of [['lsh', 'lpw'], ['pws', 'pwn']]) el(c).onchange = e => el(i).type = e.target.checked ? 'text' : 'password';
  el('pwf').onsubmit = async e => { e.preventDefault(); const p = el('pwn').value; if (p.length < 10) return; el('pwb').disabled = true; const { error } = await sb.auth.updateUser({ password: p }).catch(x => ({ error: x })); el('pwb').disabled = false; if (!error) el('pwn').value = ''; el('pwm').textContent = error ? (/different from/i.test(error.message) ? 'That’s already your password, so you can sign in on your phone with it.' : 'Could not save it: ' + error.message) : 'Saved. Sign in on your phone with your email and this password.' };
  // A home screen app on iPhone does not share sign-ins with Safari, so the emailed link can be pasted here instead.
  el('pf').onsubmit = async e => { e.preventDefault(); let x = el('pli').value.trim(); for (let i = 0; i < 3; i++) try { x = decodeURIComponent(x) } catch { break } const g = k => new RegExp('[?&#]' + k + '=([^&#\\s]+)').exec(x)?.[1]; note('Signing you in…'); let r; try { r = g('access_token') ? await sb.auth.setSession({ access_token: g('access_token'), refresh_token: g('refresh_token') }) : /^\d{6,8}$/.test(x) ? await sb.auth.verifyOtp({ email: el('lem').value.trim(), token: x, type: 'email' }) : g('token_hash') || g('token') ? await sb.auth.verifyOtp({ token_hash: g('token_hash') || g('token'), type: g('type') || 'magiclink' }) : { error: { message: 'that is not the sign-in link. Press and hold the link in the email, then choose Copy Link' } } } catch (z) { r = { error: z } } note(r.error ? 'Could not sign in: ' + r.error.message + '. Links work once, so you may need a new one.' : '') };
  el('bk').onchange = async e => { try { const d = JSON.parse(await e.target.files[0].text()), rows = Object.entries(d); for (let i = 0; i < rows.length; i += 200) await put(rows.slice(i, i + 200)); el('bkm').textContent = 'Backup loaded.'; setTimeout(() => location.reload(), 900) } catch (x) { el('bkm').textContent = 'Could not load that file: ' + x.message } };
  el('ex').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(Object.fromEntries(cache))], { type: 'application/json' })); a.download = 'latin-dj-backup.json'; a.click() };
  let started = false, again2 = () => 0;
  const start = () => { if (started) return; started = true; el('login').hidden = true; (ls.get('docs') || []).forEach(([k, v]) => cache.set(k, v)); ready();
    // Without a signal, the copy saved on this device is good enough to work from.
    const local = () => { if (!loaded && cache.size) { loaded = true; fire() } };
    const go = () => { if (!navigator.onLine) return local(); slow(pull(), 12000).catch(() => { local(); setTimeout(() => !stale() || go(), 15000) }) }; let last = 0; const stale = () => Date.now() - last > 6e4; const again = () => pull().then(() => last = Date.now()).catch(() => 0);
    go(); addEventListener('focus', () => loaded && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName) && again()); addEventListener('online', again); document.addEventListener('visibilitychange', () => document.hidden || !stale() || again()); again2 = again; navigator.storage?.persist?.().catch(() => 0) };
  sb.auth.onAuthStateChange((e, x) => { const had = sess; sess = x; if (x) el('pwe').value = x.user?.email || ''; if (x) setTimeout(() => { start(); if (!had) again2() }, 0); else if (e === 'SIGNED_OUT' && navigator.onLine) el('login').hidden = false });
  // Signed in before on this device: open straight away, even offline, and renew the sign-in in the background.
  if (ls.get('docs') && Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k))) start();
  const { data } = await sb.auth.getSession(); if (data.session) { sess = data.session; start() } else if (!started) el('login').hidden = false;
});
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
  // Move to a new version straight away, unless that would interrupt something being typed or edited.
  navigator.serviceWorker.addEventListener('message', e => { if (e.data !== 'new-version') return; const n = +sessionStorage.getItem('nv') || 0; if (Date.now() - n < 60000) return;
    const typing = [...document.querySelectorAll('#login input:not([type=checkbox]),#pwn,#q,#gq')].some(i => i.value) || document.querySelector('dialog[open]') || /TEXTAREA/.test(document.activeElement?.tagName) || !document.querySelector('#pan').hidden;
    if (typing) { const m = el('msg'); m.textContent = 'A new version is ready. Reopen the app to get it.'; m.className = 'up' } else { sessionStorage.setItem('nv', Date.now()); location.reload() } });
}
})();
