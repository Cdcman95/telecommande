'use strict';
// Spotify refuse « localhost » comme adresse de retour
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));
{
// Les éléments sont mémorisés : ils restent accessibles une fois déplacés dans la mini-fenêtre.
const E = {}, $ = i => E[i] ??= document.getElementById(i);
const wait = ms => new Promise(r => setTimeout(r, ms));
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- Réglages ---------- */
const KEY = 'telecommande-ear3a', TOK = 'telecommande-spotify';
const S = {
  cid: '', w: 25, b: 5, trip: 45, auto: true, fit: true, duck: true, voice: true, keep: '', kept: [], links: [], lists: [],
  sc: {
    focus: { anc: 1, music: 'resume', vol: '' },
    meet: { anc: 7, music: 'pause', vol: '' },
    rest: { anc: 7, music: 'pause', vol: '' },
    train: { anc: 1, music: 'resume', vol: '' },
  },
};
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
{ const o = load(KEY); if (o) { const sc = { ...S.sc, ...o.sc }; Object.assign(S, o, { sc }); } }
const save = () => store(KEY, S);
let mt;
const say = m => { $('msg').textContent = m; clearTimeout(mt); mt = setTimeout(() => $('msg').textContent = '', 9000); };

/* ---------- Écouteurs (trame 55 60 01, commande, longueur, n°, données, CRC-16) ---------- */
const UU = 'aeac4a03-dff5-498f-843a-34487cf133eb';
const MODES = [['Réduction de bruit', 1], ['Transparence', 7], ['Désactivé', 5], ['Adaptatif', 4]];
const crc = a => { let c = 0xFFFF; for (const b of a) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xA001 : c >> 1; } return c; };
let op = 0;
const frame = (cmd, pl = []) => { op = op % 255 + 1; const a = [0x55, 0x60, 1, cmd & 255, cmd >> 8, pl.length & 255, pl.length >> 8, op, ...pl], c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); };
function parser(cb) {
  let b = [];
  return d => {
    b.push(...d);
    for (;;) {
      const i = b.indexOf(0x55); if (i < 0) { b = []; return; }
      b.splice(0, i); if (b.length < 8) return;
      const n = b[5] | b[6] << 8, cr = b[1] & 0x20 ? 2 : 0, t = 8 + n + cr;
      if (n > 4096) { b.shift(); continue; }
      if (b.length < t) return;
      if (cr && crc(b.slice(0, 8 + n)) !== (b[8 + n] | b[9 + n] << 8)) { b.shift(); continue; }
      cb(b[3] | b[4] << 8, b.slice(8, 8 + n)); b.splice(0, t);
    }
  };
}
$('anc').append(...MODES.map(([n, v]) => { const b = document.createElement('button'); b.textContent = n; b.dataset.a = v; b.disabled = true; return b; }));
const ancB = [...$('anc').children], ringB = [...document.querySelectorAll('[data-ring]')];
let port = null, ready = false, anc = null, ancWait = null, batt = {}, lowSaid = false;
const setReady = on => { ready = on; [...ancB, ...ringB, $('ringOff')].forEach(b => b.disabled = !on); };
const tx = async (c, p) => { try { await port?.wr.write(frame(c, p)); } catch { $('btMsg').textContent = 'Connexion perdue'; } };
const readAnc = () => ready ? new Promise(r => { ancWait = r; tx(0xC01E); setTimeout(r, 350); }) : null;
const setAnc = async v => { if (!ready || !v) return; anc = v; showAnc(); await tx(0xF00F, [1, v, 0]); setTimeout(() => ready && tx(0xC01E), 500); };
const showAnc = () => ancB.forEach(b => b.classList.toggle('on', +b.dataset.a === anc || (+b.dataset.a === 1 && (anc === 2 || anc === 3))));
const lowest = () => Math.min(batt[2] ?? 100, batt[3] ?? 100);
function rx(cmd, p) {
  if (cmd === 0x4007 || cmd === 0xE001) {
    let ok = false;
    for (let i = 0; i < p[0] && 2 + 2 * i < p.length; i++) {
      const id = p[1 + 2 * i], v = p[2 + 2 * i];
      if (id < 2 || id > 4) continue;
      ok = true; batt[id] = v & 127; $('b' + id).textContent = (v & 127) + '%'; $('b' + id).title = v & 128 ? 'En charge' : '';
    }
    if (!ok) return;
    if (!ready) { setReady(true); $('btMsg').textContent = 'Connectés'; tx(0xC01E); }
    if (lowest() >= 20) lowSaid = false;
    else if (!lowSaid) { lowSaid = true; say(`Batterie faible : ${lowest()} %. Pense au boîtier.`); }
  } else if (cmd === 0x401E && p[0] === 1) {
    anc = p[1] === 0 ? 5 : p[1] === 0xFE ? 7 : p[1]; showAnc(); ancWait?.(); ancWait = null;
  }
}
async function btClose(m) {
  const p = port; port = null; setReady(false); anc = null; batt = {}; showAnc();
  [2, 3, 4].forEach(i => $('b' + i).textContent = '--');
  if (p) { try { await p.rd.cancel(); } catch {} try { p.wr.releaseLock(); } catch {} try { await p.s.close(); } catch {} }
  $('bt').textContent = 'Connecter les écouteurs'; $('btMsg').textContent = m;
}
async function btOpen(s) {
  $('btMsg').textContent = 'Connexion…';
  await s.open({ baudRate: 9600, bufferSize: 2048 });
  const me = port = { s, wr: s.writable.getWriter(), rd: s.readable.getReader() }, feed = parser(rx);
  $('bt').textContent = 'Déconnecter';
  (async () => { try { for (;;) { const { value, done } = await me.rd.read(); if (done) break; feed(value); } } catch {} me.rd.releaseLock(); if (port === me) btClose('Connexion perdue'); })();
  await tx(0xC007);
  setTimeout(() => { if (port === me && !ready) $('btMsg').textContent = 'Aucune réponse. Ferme Nothing X sur le téléphone et réessaie.'; }, 5000);
}
$('bt').onclick = async () => {
  if (port) return btClose('Non connectés');
  try { await btOpen(await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [UU], filters: [{ bluetoothServiceClassId: UU }] })); }
  catch (e) { btClose(e.name === 'NotFoundError' ? 'Aucun appareil choisi' : 'Connexion impossible. Vérifie que les écouteurs sont connectés à Windows.'); }
};
$('anc').onclick = e => { const v = +e.target.dataset.a; if (v) { setAnc(v); duck(v).catch(() => {}); } };
let arm = 0;
ringB.forEach(b => b.onclick = () => {
  const n = +b.dataset.ring;
  if (arm !== n) { arm = n; say('Retire l\'écouteur de ton oreille, puis clique encore une fois.'); setTimeout(() => arm = 0, 5000); return; }
  arm = 0; tx(0xF002, [n, 1]);
});
$('ringOff').onclick = async () => { await tx(0xF002, [2, 0]); await tx(0xF002, [3, 0]); };

/* ---------- Spotify : connexion PKCE, sans secret ---------- */
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative playlist-modify-private';
let tok = load(TOK), refreshing = null, st = null, pauseUntil = 0;
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function login() {
  const cid = $('cid').value.trim();
  if (!/^[0-9a-f]{32}$/i.test(cid)) return say('Le Client ID doit contenir 32 caractères (chiffres et lettres de a à f).');
  S.cid = cid; save();
  const v = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('pkce', JSON.stringify({ v, state }));
  const ch = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: cid, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, code_challenge_method: 'S256', code_challenge: ch, state }));
}
async function token(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: S.cid, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = Error(j.error_description || j.error || 'erreur ' + r.status); e.code = j.error; throw e; }
  tok = { a: j.access_token, r: j.refresh_token || tok?.r, x: Date.now() + (j.expires_in - 60) * 1000 }; store(TOK, tok);
}
const refresh = () => refreshing ??= token({ grant_type: 'refresh_token', refresh_token: tok.r })
  .catch(e => { if (e.code === 'invalid_grant') logout('La connexion Spotify a expiré. Reconnecte-toi.'); throw e; })
  .finally(() => refreshing = null);
async function callback() {
  const q = new URLSearchParams(location.search); if (!q.has('code') && !q.has('error')) return;
  history.replaceState(null, '', location.pathname);
  let p = null; try { p = JSON.parse(sessionStorage.getItem('pkce')); sessionStorage.removeItem('pkce'); } catch {}
  if (q.has('error')) return say('Connexion Spotify annulée.');
  if (!p || p.state !== q.get('state')) return say('Connexion Spotify refusée par sécurité. Recommence.');
  try { await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: p.v }); say('Spotify est connecté.'); }
  catch (e) { say('Spotify a refusé la connexion : ' + e.message); }
}
function logout(m) { tok = null; st = null; store(TOK, null); showSp(); say(m); }
async function api(method, path, body, again) {
  if (Date.now() < pauseUntil) throw Error('Spotify demande de patienter un peu.');
  if (Date.now() > tok.x) await refresh();
  const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + tok.a, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !again) { await refresh(); return api(method, path, body, true); }
  if (r.status === 429) { pauseUntil = Date.now() + (+r.headers.get('Retry-After') || 30) * 1000; throw Error('Spotify demande de patienter un peu.'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const e = Error(j?.error?.message || 'erreur ' + r.status); e.status = r.status; e.reason = j?.error?.reason; throw e; }
  return j;
}
const getState = async () => { st = await api('GET', '/me/player?additional_types=episode'); showTrack(); return st; };
async function play(body) {
  try { await api('PUT', '/me/player/play', body); }
  catch (e) {
    if (e.status !== 404) throw e;
    const d = (await api('GET', '/me/player/devices')).devices.filter(x => !x.is_restricted && x.id), pc = d.find(x => x.type === 'Computer') || d[0];
    if (!pc) throw Error('Ouvre Spotify sur ce PC, puis réessaie.');
    await api('PUT', '/me/player/play?device_id=' + encodeURIComponent(pc.id), body);
  }
}
// Volume : montée douce, et baisse temporaire en transparence
let fade = null, ducked = null;
const setVol = v => api('PUT', '/me/player/volume?volume_percent=' + Math.max(0, Math.min(100, Math.round(v))));
function fadeTo(target) {
  const me = fade = { target };
  (async () => { for (const k of [.6, .8, 1]) { await wait(900); if (fade !== me) return; await setVol(target * k); } if (fade === me) fade = null; })()
    .catch(() => { if (fade === me) fade = null; });
}
async function duck(v) {
  if (!tok || !S.duck || talk) return;
  if (v === 7) { if (ducked != null) return; const s = await getState(), x = s?.device?.volume_percent; if (!s?.is_playing || !x) return; ducked = fade ? fade.target : x; fade = null; await setVol(ducked * .6); }
  else if (ducked != null) { const x = ducked; ducked = null; await setVol(x); }
}
// Trajet sur mesure : mélange la playlist et s'approche au plus près de la durée voulue
function fitTrip(items, ms) {
  const p = items.filter(x => x && x.uri && x.duration_ms > 30000 && !x.is_local && x.is_playable !== false);
  for (let i = p.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  const out = []; let left = ms;
  while (p.length && out.length < 100) {
    let i = p.findIndex(x => x.duration_ms <= left); if (i < 0) break;
    // Près de la fin, on prend le titre qui remplit le mieux le temps restant
    if (left < 480000) p.forEach((x, k) => { if (x.duration_ms <= left && x.duration_ms > p[i].duration_ms) i = k; });
    left -= p[i].duration_ms; out.push(p.splice(i, 1)[0]);
  }
  return { uris: out.map(x => x.uri), ms: ms - left };
}
async function tripMusic(c) {
  const id = c.music.match(/^spotify:playlist:(\w+)$/)?.[1];
  if (!tok || !S.fit || !id) return music(c);
  let r; try { const j = await api('GET', `/playlists/${id}/items?limit=100`); r = fitTrip((j.items || []).map(x => x.item || x.track), S.trip * 60000); }
  catch (e) { if (e.status !== 403 && e.status !== 404) throw e; }
  if (!r?.uris.length) { await music(c); return say('Titres de cette playlist non accessibles : je la lance en entier.'); }
  if (c.vol !== '') await setVol(c.vol).catch(() => {});
  await play({ uris: r.uris });
  say(`${r.uris.length} titres pour ${Math.round(r.ms / 60000)} min de trajet.` + (r.ms < S.trip * 60000 * .85 ? ' La playlist est trop courte pour tout couvrir.' : ''));
}
async function toDesk() {
  if (!tok) return;
  const pc = (await api('GET', '/me/player/devices')).devices.find(x => x.type === 'Computer' && x.id && !x.is_restricted);
  if (!pc) return say('Ouvre Spotify sur ce PC pour y transférer la lecture.');
  if (!pc.is_active) { await api('PUT', '/me/player', { device_ids: [pc.id] }); await wait(800); }
}
const KEEP = 'Découvertes Ear 3a';
async function keepTrack() {
  const u = (await getState())?.item?.uri; if (!u || u.startsWith('spotify:local')) return say('Aucun titre à garder.');
  if (S.kept.includes(u)) return say('Ce titre est déjà gardé.');
  if (!S.keep) { await lists(); S.keep = S.lists.find(l => l.n === KEEP)?.u.split(':')[2] || (await api('POST', '/me/playlists', { name: KEEP, public: false })).id; save(); }
  try { await api('POST', `/playlists/${S.keep}/items`, { uris: [u] }); } catch (e) { if (e.status === 404) { S.keep = ''; save(); } throw e; }
  S.kept = [u, ...S.kept].slice(0, 300); save(); say(`Ajouté à « ${KEEP} ».`);
}
async function music(c) {
  if (!tok || (c.music === 'keep' && c.vol === '')) return;
  const s = await getState(), vol = () => c.vol === '' ? null : api('PUT', '/me/player/volume?volume_percent=' + c.vol).catch(() => say('Cet appareil ne permet pas de régler le volume.'));
  if (c.music === 'pause') { if (s?.is_playing) await api('PUT', '/me/player/pause'); if (s?.device) await vol(); return; }
  if (s?.device) await vol();
  if (c.music === 'resume') { if (!s?.is_playing) await play(); }
  // Même playlist déjà chargée : on reprend là où elle en était
  else if (c.music !== 'keep') { if (s?.context?.uri !== c.music) await play({ context_uri: c.music }); else if (!s.is_playing) await play(); }
  if (!s?.device) { await wait(600); await vol(); }
}
const spErr = e => say(e.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium est nécessaire pour cette action.' : e instanceof TypeError ? 'Spotify est injoignable. Vérifie ta connexion Internet.' : 'Spotify : ' + e.message);
function showTrack() {
  const i = st?.item;
  $('track').textContent = !tok ? 'Spotify non connecté' : i ? `${i.name}, ${i.artists?.map(a => a.name).join(', ') || i.show?.name || ''}` : 'Rien en lecture sur Spotify';
  $('play').textContent = st?.is_playing ? 'Pause' : 'Lecture'; $('dev').textContent = st?.device ? 'Connecté, lecture sur ' + st.device.name : 'Connecté';
}
function showSp() { const on = !!tok; $('spOff').hidden = on; $('spOn').hidden = !on; ['prev', 'play', 'next', 'keep'].forEach(i => $(i).disabled = !on); showTrack(); }
async function lists() {
  try { const out = []; for (let o = 0; o < 200; o += 50) { const j = await api('GET', `/me/playlists?limit=50&offset=${o}`); out.push(...j.items.filter(Boolean).map(p => ({ n: p.name, u: p.uri }))); if (!j.next) break; } S.lists = out; save(); showSet(); }
  catch (e) { spErr(e); }
}
const act = f => async () => { try { await f(); await wait(500); await getState(); } catch (e) { spErr(e); } };
$('login').onclick = login; $('logout').onclick = () => logout('Spotify est déconnecté de cette page.'); $('reload').onclick = async () => { await lists(); say(`${S.lists.length} playlists trouvées.`); };
$('prev').onclick = act(() => api('POST', '/me/player/previous')); $('next').onclick = act(() => api('POST', '/me/player/next'));
$('play').onclick = act(async () => { const s = await getState(); s?.is_playing ? await api('PUT', '/me/player/pause') : await play(); });
$('keep').onclick = () => keepTrack().catch(spErr);
$('ruri').textContent = REDIRECT;
$('cpUri').onclick = async () => { try { await navigator.clipboard.writeText(REDIRECT); say('Adresse copiée.'); } catch { say('Copie refusée. Sélectionne l\'adresse à la main.'); } };
$('lkAdd').onclick = () => {
  const v = $('lk').value.trim(), m = v.match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|show|artist)\/([A-Za-z0-9]{22})/) || v.match(/^spotify:(playlist|album|show|artist):([A-Za-z0-9]{22})$/);
  if (!m) return say('Colle un lien Spotify vers une playlist, un album, un artiste ou un podcast.');
  const u = `spotify:${m[1]}:${m[2]}`; S.links = S.links.filter(l => l.u !== u); S.links.push({ u, n: $('lkN').value.trim() || m[1] + ' ajouté' }); save(); showSet(); $('lk').value = $('lkN').value = ''; say('Ajouté. Tu peux le choisir dans une scène.');
};

/* ---------- Minuteur : focus, pause ou trajet ---------- */
const T = { kind: 'work', left: S.w * 60, end: 0, run: false, said: [] };
const LAB = { work: 'Focus', rest: 'Pause', trip: 'Arrivée' };
const mins = k => 60 * (k === 'work' ? S.w : k === 'rest' ? S.b : S.trip);
function tShow() { const s = Math.max(0, Math.ceil(T.left)); $('clock').textContent = String(s / 60 | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); $('tLab').textContent = LAB[T.kind] + (T.run ? '' : ', arrêté'); }
function tGo(kind, fresh) { if (fresh || T.kind !== kind || T.left <= 0) { T.kind = kind; T.left = mins(kind); T.said = kind === 'trip' ? [600, 300].filter(x => T.left <= x) : []; } T.end = Date.now() + T.left * 1000; T.run = true; tShow(); }
function tStop() { if (T.run) T.left = (T.end - Date.now()) / 1000; T.run = false; tShow(); }
let C;
function speak(t) { if (!S.voice || !('speechSynthesis' in window)) return; const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; speechSynthesis.speak(u); }
function chime(vol = .12) { try { C ??= new AudioContext(); C.resume(); [523, 659, 784].forEach((f, i) => { const o = C.createOscillator(), g = C.createGain(), t = C.currentTime + .05 + i * .22; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.linearRampToValueAtTime(0, t + .4); o.connect(g).connect(C.destination); o.start(t); o.stop(t + .45); }); } catch {} }
let lastPoll = 0, lastBat = 0;
function tick() {
  const n = Date.now();
  if (T.run) {
    T.left = (T.end - n) / 1000;
    if (T.kind === 'trip') {
      if (!T.said.includes(600) && T.left <= 600) { T.said.push(600); if (!nap) speak('Arrivée dans 10 minutes'); }
      if (!T.said.includes(300) && T.left <= 300) { T.said.push(300); if (!nap) { chime(); speak('Arrivée dans 5 minutes'); duck(7).catch(() => {}); } setAnc(7); say('Arrivée dans 5 minutes. Les écouteurs passent en transparence.'); }
      if (T.left <= 0) { T.run = false; T.left = 0; if (!nap) chime(); say('Tu es arrivé.'); }
    } else if (T.left <= 0) { const k = T.kind === 'work' ? 'rest' : 'focus'; T.run = false; chime(); scene(k, true); }
    tShow();
  }
  if (nap) napTick(n);
  if (port && n - lastBat > 60000) { lastBat = n; tx(0xC007); if (ready) tx(0xC01E); }
  if (tok && n - lastPoll > 15000 && n > pauseUntil && (pipW || document.visibilityState === 'visible')) { lastPoll = n; getState().catch(() => {}); }
}

/* ---------- Sieste : baisse sur 10 min, coupure, puis réveil progressif ---------- */
let nap = null, lock = null;
function napTick(n) {
  const m = nap;
  if (!m.wake && n >= m.at) { m.wake = n; m.rings = 0; $('napTxt').textContent = 'Clique pour arrêter le réveil'; setAnc(7); }
  if (m.wake) { if (n - m.last >= 3000) { m.last = n; chime(Math.min(.6, .08 + m.rings++ * .05)); if (m.rings > 60) napEnd(); } return; }
  const step = Math.floor((n - m.start) / m.pas);
  if (step > m.step && !m.off) {
    m.step = step;
    if (step >= 10) { m.off = true; if (m.vol != null) api('PUT', '/me/player/pause').then(() => setVol(m.vol)).catch(() => {}); }
    else if (m.vol) setVol(m.vol * (1 - step / 10)).catch(() => {});
  }
}
function napEnd() {
  const m = nap; nap = null; lock?.release().catch(() => {}); lock = null; $('napTxt').textContent = 'Réveil avant l\'arrivée';
  if (m && !m.off && m.vol != null && m.step) setVol(m.vol).catch(() => {});
}
async function doNap() {
  if (nap) { const awake = nap.wake; napEnd(); cur = 'train'; return say(awake ? 'Bon réveil.' : 'Sieste annulée.'); }
  talk = null; cur = 'nap';
  if (T.kind === 'trip' && T.left > 0) tGo('trip'); else tGo('trip', true);
  const now = Date.now(), len = T.left * 1000, before = len > 600000 ? 300000 : len / 4;
  nap = { start: now, at: now + len - before, pas: Math.min(60000, (len - before) / 12), step: 0, last: 0, vol: null };
  const me = nap; chime(.05);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  say(`Réveil dans ${Math.round((len - before) / 60000)} min. Laisse le PC ouvert.`);
  await setAnc(1);
  if (tok) { const s = await getState(); if (s?.is_playing) me.vol = ducked ?? s.device?.volume_percent ?? null; ducked = null; }
}

/* ---------- Scènes ---------- */
const sceneB = [...$('scenes').children];
let cur = '', talk = null, chain = Promise.resolve();
const showScene = () => { sceneB.forEach(b => b.classList.toggle('on', b.dataset.s === (talk ? 'talk' : cur))); $('talkTxt').textContent = talk ? 'Clique pour tout remettre comme avant' : 'Pause et transparence'; };
// Les scènes passent l'une après l'autre : un double clic ne mélange pas les commandes
const scene = (k, byTimer) => chain = chain.then(() => k === 'talk' ? doTalk() : k === 'nap' ? doNap() : k === 'desk' ? toDesk().then(() => doScene('focus')) : doScene(k, byTimer)).catch(e => { spErr(e); }).finally(showScene);
async function doTalk() {
  if (talk) {
    const t = talk; talk = null; showScene();
    if (t.run) tGo(T.kind);
    await Promise.all([setAnc(t.anc), t.playing && (async () => {
      if (t.vol) await setVol(t.vol * .35).catch(() => { t.vol = null; });
      if (t.pos != null) await api('PUT', '/me/player/seek?position_ms=' + Math.max(0, t.pos - 15000)).catch(() => {});
      await play(); if (t.vol) fadeTo(t.vol);
      if (st) st.is_playing = true; showTrack();
    })()]);
    return;
  }
  const t = talk = { anc: null, run: T.run, playing: false }; showScene(); tStop();
  await Promise.all([
    (async () => { await readAnc(); t.anc = anc; await setAnc(7); })(),
    (async () => { if (!tok) return; const f = fade; fade = null; const s = await getState(); if (s?.is_playing) { await api('PUT', '/me/player/pause'); t.playing = true; t.vol = f ? f.target : s.device?.volume_percent; if (s.currently_playing_type === 'episode') t.pos = s.progress_ms; s.is_playing = false; showTrack(); } })(),
  ]);
}
async function doScene(k, byTimer) {
  if (nap) napEnd();
  const back = talk?.vol || fade?.target; talk = null; fade = null; cur = k; showScene(); let c = S.sc[k];
  // Rend le volume d'origine si une interruption ou la transparence l'avait baissé
  const keepV = ducked ?? back; ducked = null; if (tok && keepV && c.vol === '') c = { ...c, vol: keepV };
  if (k === 'focus') S.auto ? tGo('work', byTimer) : tStop();
  if (k === 'rest') S.auto ? tGo('rest', true) : tStop();
  if (k === 'meet') tStop();
  if (k === 'train') tGo('trip', true);
  if (byTimer) say(k === 'rest' ? 'C\'est l\'heure de la pause.' : 'On reprend le travail.');
  if (k === 'train' && ready && lowest() < 30) say(`Batterie à ${lowest()} % : remets les écouteurs dans le boîtier avant de partir.`);
  await Promise.all([setAnc(c.anc), k === 'train' ? tripMusic(c) : music(c)]);
  if (tok) { await wait(500); await getState(); }
}
$('scenes').onclick = e => { const b = e.target.closest('button'); if (b) scene(b.dataset.s); };
const keys = e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName)) return;
  const k = ['talk', 'focus', 'meet', 'rest', 'train', 'desk', 'nap'][+e.key - 1]; if (k) scene(k);
};
addEventListener('keydown', keys);

const NAMES = { focus: 'Focus', meet: 'Réunion', rest: 'Pause', train: 'Train' };
function showSet() {
  $('set').replaceChildren(...Object.entries(NAMES).map(([k, n]) => {
    const c = S.sc[k], d = document.createElement('div'), h = document.createElement('h3'); h.textContent = n; d.append(h);
    const field = (label, el, id) => { const l = document.createElement('label'); l.textContent = label; el.id = id; l.append(el); d.append(l); };
    const sel = (opts, val, on) => { const s = document.createElement('select'); s.append(...opts.map(([t, v]) => new Option(t, v))); s.value = val; s.onchange = () => { on(s.value); save(); }; return s; };
    field('Écouteurs', sel([['Ne rien changer', 0], ...MODES], c.anc, v => c.anc = +v), k + '-anc');
    const o = [['Ne rien changer', 'keep'], ['Mettre en pause', 'pause'], ['Reprendre la lecture', 'resume'], ...S.links.map(l => [l.n, l.u]), ...S.lists.map(l => [l.n, l.u])];
    if (!o.some(x => x[1] === c.music)) o.push(['Playlist choisie avant', c.music]);
    field('Musique', sel(o, c.music, v => c.music = v), k + '-music');
    field('Volume Spotify', sel([['Ne rien changer', ''], ...[20, 30, 40, 50, 60, 70, 80].map(v => [v + ' %', v])], c.vol, v => c.vol = v), k + '-vol');
    return d;
  }));
}
for (const [i, M] of [['w', 180], ['b', 60], ['trip', 600]]) { $(i).value = S[i]; $(i).onchange = () => { S[i] = Math.max(1, Math.min(M, Math.round(+$(i).value) || 1)); $(i).value = S[i]; save(); if (!T.run) { T.left = mins(T.kind); tShow(); } }; }
for (const k of ['auto', 'fit', 'duck', 'voice']) { $(k).checked = S[k]; $(k).onchange = () => { S[k] = $(k).checked; save(); }; }

/* ---------- Mini-fenêtre toujours visible ---------- */
let pipW = null;
if ('documentPictureInPicture' in window) {
  $('pip').hidden = false;
  $('pip').onclick = async () => {
    if (pipW) return pipW.close();
    try {
      const w = await documentPictureInPicture.requestWindow({ width: 400, height: 460 });
      pipW = w; w.document.documentElement.lang = 'fr'; w.document.title = 'Télécommande';
      document.querySelectorAll('link[rel=stylesheet]').forEach(l => { const n = w.document.createElement('link'); n.rel = 'stylesheet'; n.href = l.href; w.document.head.append(n); });
      w.document.body.className = 'pip'; w.document.body.append($('dock')); w.addEventListener('keydown', keys);
      $('pip').textContent = 'Fermer la mini-fenêtre'; $('pipNote').hidden = false;
      w.addEventListener('pagehide', () => { $('home').append($('dock')); pipW = null; $('pip').textContent = 'Mini-fenêtre'; $('pipNote').hidden = true; });
    } catch { say('La mini-fenêtre n\'a pas pu s\'ouvrir.'); }
  };
}

/* ---------- Démarrage ---------- */
(async () => {
  $('cid').value = S.cid; showSet(); tShow();
  // Un worker garde le rythme : Chrome ralentit les minuteries des onglets en arrière-plan
  try { const wk = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'], { type: 'text/javascript' }))); wk.onmessage = tick; wk.onerror = () => { wk.onerror = null; setInterval(tick, 500); }; E.wk = wk; } catch { setInterval(tick, 500); }
  await callback(); showSp(); if (tok && !S.lists.length) lists();
  if (!('serial' in navigator)) { $('btNo').hidden = false; $('btYes').hidden = true; }
  else try { const [p] = await navigator.serial.getPorts(); if (p && !port) await btOpen(p); } catch { btClose('Clique pour reconnecter les écouteurs'); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
