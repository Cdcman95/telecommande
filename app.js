'use strict';
// Spotify refuse « localhost » comme adresse de retour
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));
{
// Les éléments sont mémorisés : ils restent accessibles une fois déplacés dans la mini-fenêtre.
const E = {}, $ = i => E[i] ??= document.getElementById(i);
const wait = ms => new Promise(r => setTimeout(r, ms));
const mk = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
// Identifiant public de l'appli Spotify (pas un secret : la connexion utilise PKCE)
const CID = '32c766d296a5425c8c0430eda26a7cb6';

/* ---------- Mémoire ---------- */
const KEY = 'telecommande-ear3a', TOK = 'telecommande-spotify';
const S = { v: 2, dur: 50, trip: 45, task: '', cur: '', lib: [], lists: [], at: {}, notes: [], moments: [], ytVol: 60, keep: '', kept: [], mode: { focus: 1, trip: 1, rest: 7, meet: 7 } };
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
{
  const o = load(KEY);
  if (o) {
    for (const k in S) if (o[k] !== undefined && k !== 'mode') S[k] = o[k];
    Object.assign(S.mode, o.mode);
    // Reprise des liens ajoutés dans la première version
    if (!o.v) { S.lib = (o.links || []).map(l => ({ k: 'sp', id: l.u, n: l.n })); S.lists = []; }
    S.v = 2;
  }
}
const save = () => store(KEY, S);

let tt;
function say(m, undo) {
  $('toastTxt').textContent = m; $('undo').hidden = !undo; $('undo').onclick = () => { undo(); $('toast').hidden = true; };
  $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, undo ? 8000 : 5000);
  if (pipW && !undo) flash(m);
}
let ft, flashed = '';
const flash = m => { flashed = m; $('state').textContent = m; clearTimeout(ft); ft = setTimeout(() => { flashed = ''; render(); }, 5000); };

/* ---------- Écouteurs (trame 55 60 01, commande, longueur, n°, données, CRC-16) ---------- */
const UU = 'aeac4a03-dff5-498f-843a-34487cf133eb';
const MODES = [['Bulle', 1], ['Normal', 5], ['Ouvert', 7], ['Adaptatif', 4]];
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
let port = null, ready = false, anc = null, ancWait = null, batt = {}, low = false;
const tx = async (c, p) => { try { await port?.wr.write(frame(c, p)); } catch {} };
const readAnc = () => ready ? new Promise(r => { ancWait = r; tx(0xC01E); setTimeout(r, 350); }) : null;
async function setAnc(v) { if (!ready || !v) return; anc = v; showEars(); await tx(0xF00F, [1, v, 0]); setTimeout(() => ready && tx(0xC01E), 500); }
const lowest = () => Math.min(batt[2] ?? 100, batt[3] ?? 100);
function showEars(m) {
  $('earLed').classList.toggle('on', ready); $('earTxt').textContent = ready ? `Écouteurs ${lowest()} %` : port ? 'Connexion…' : 'Connecter les écouteurs';
  $('earOn').hidden = !ready; $('earNo').hidden = ready; if (m) $('earMsg').textContent = m;
  $('batt').textContent = [['Gauche', 2], ['Droite', 3], ['Boîtier', 4]].filter(x => batt[x[1]] != null).map(([n, i]) => `${n} ${batt[i]} %`).join(', ');
  [...$('modes').children].forEach(b => b.classList.toggle('on', +b.dataset.a === (anc === 2 || anc === 3 ? 1 : anc)));
}
function rx(cmd, p) {
  if (cmd === 0x4007 || cmd === 0xE001) {
    let ok = false;
    for (let i = 0; i < p[0] && 2 + 2 * i < p.length; i++) { const id = p[1 + 2 * i]; if (id >= 2 && id <= 4) { ok = true; batt[id] = p[2 + 2 * i] & 127; } }
    if (!ok) return;
    if (!ready) { ready = true; tx(0xC01E); if (S.mode[state] && state !== 'idle') setAnc(S.mode[state]); }
    if (lowest() >= 20) low = false; else if (!low) { low = true; say(`Batterie faible : ${lowest()} %.`); }
    showEars();
  } else if (cmd === 0x401E && p[0] === 1) { anc = p[1] === 0 ? 5 : p[1] === 0xFE ? 7 : p[1]; showEars(); ancWait?.(); ancWait = null; }
}
async function btClose(m) {
  const p = port; port = null; ready = false; anc = null; batt = {};
  if (p) { try { await p.rd.cancel(); } catch {} try { p.wr.releaseLock(); } catch {} try { await p.s.close(); } catch {} }
  showEars(m);
}
async function btOpen(s) {
  await s.open({ baudRate: 9600, bufferSize: 2048 });
  const me = port = { s, wr: s.writable.getWriter(), rd: s.readable.getReader() }, feed = parser(rx); showEars();
  (async () => { try { for (;;) { const { value, done } = await me.rd.read(); if (done) break; feed(value); } } catch {} me.rd.releaseLock(); if (port === me) btClose('Connexion perdue. Elle reprendra toute seule quand les écouteurs reviendront.'); })();
  await tx(0xC007);
  setTimeout(() => { if (port === me && !ready) btClose('Pas de réponse. Ferme Nothing X sur le téléphone, puis réessaie.'); }, 5000);
}
let trying = false;
// Reconnexion sans clic dès que les écouteurs déjà autorisés sont là
async function btAuto() { if (port || trying || !('serial' in navigator)) return; trying = true; try { const [p] = await navigator.serial.getPorts(); if (p) await btOpen(p); } catch { port = null; showEars(); } trying = false; }
$('modes').append(...MODES.map(([n, v]) => { const b = mk('button', { textContent: n }); b.dataset.a = v; b.onclick = () => { setAnc(v); if (state in S.mode) { S.mode[state] = v; save(); } }; return b; }));
$('earGo').onclick = async () => {
  if (!('serial' in navigator)) return showEars('Ouvre cette page dans Chrome ou Edge, sur ordinateur.');
  try { await btOpen(await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [UU], filters: [{ bluetoothServiceClassId: UU }] })); }
  catch (e) { port = null; showEars(e.name === 'NotFoundError' ? 'Aucun appareil choisi.' : 'Connexion impossible. Vérifie qu\'ils sont connectés à Windows et qu\'aucun autre onglet ne les utilise.'); }
};
$('earBye').onclick = () => btClose('Écouteurs déconnectés de la page.');
let arm = 0;
document.querySelectorAll('[data-ring]').forEach(b => b.onclick = () => { const n = +b.dataset.ring; if (arm !== n) { arm = n; say('Retire-le de ton oreille, puis clique encore une fois.'); setTimeout(() => arm = 0, 5000); return; } arm = 0; tx(0xF002, [n, 1]); });
$('ringOff').onclick = async () => { await tx(0xF002, [2, 0]); await tx(0xF002, [3, 0]); };

/* ---------- Spotify ---------- */
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative playlist-modify-private';
let tok = load(TOK), refreshing = null, st = null, stAt = 0, holdUntil = 0;
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function login() {
  const v = b64(crypto.getRandomValues(new Uint8Array(48))), s = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('pkce', JSON.stringify({ v, state: s }));
  const ch = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: CID, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, code_challenge_method: 'S256', code_challenge: ch, state: s }));
}
async function token(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: CID, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = Error(j.error_description || j.error || 'erreur ' + r.status); e.code = j.error; throw e; }
  tok = { a: j.access_token, r: j.refresh_token || tok?.r, x: Date.now() + (j.expires_in - 60) * 1000 }; store(TOK, tok);
}
const refresh = () => refreshing ??= token({ grant_type: 'refresh_token', refresh_token: tok.r })
  .catch(e => { if (e.code === 'invalid_grant') { logout(); say('Spotify demande de te reconnecter.'); } throw e; }).finally(() => refreshing = null);
async function callback() {
  const q = new URLSearchParams(location.search); if (!q.has('code') && !q.has('error')) return;
  history.replaceState(null, '', location.pathname);
  let p = null; try { p = JSON.parse(sessionStorage.getItem('pkce')); sessionStorage.removeItem('pkce'); } catch {}
  if (q.has('error')) return say('Connexion Spotify annulée.');
  if (!p || p.state !== q.get('state')) return say('Connexion Spotify refusée par sécurité. Recommence.');
  try { await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: p.v }); } catch (e) { say('Spotify a refusé la connexion : ' + e.message); }
}
function logout() { tok = null; st = null; store(TOK, null); S.lists = []; save(); showSp(); cards(); render(); }
async function api(method, path, body, again) {
  if (Date.now() < holdUntil) throw Error('trop de demandes, patiente un instant.');
  if (Date.now() > tok.x) await refresh();
  const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + tok.a, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !again) { await refresh(); return api(method, path, body, true); }
  if (r.status === 429) { holdUntil = Date.now() + (+r.headers.get('Retry-After') || 30) * 1000; throw Error('trop de demandes, patiente un instant.'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const e = Error(j?.error?.message || 'erreur ' + r.status); e.status = r.status; e.reason = j?.error?.reason; throw e; }
  return j;
}
const spErr = e => say(e?.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium est nécessaire.' : e instanceof TypeError ? 'Pas de connexion à Spotify.' : 'Spotify : ' + e?.message);
async function getState() {
  const was = st, wasOn = !!st?.is_playing; st = await api('GET', '/me/player?additional_types=episode'); stAt = Date.now();
  if (was && st?.item && !ytOn() && wasOn !== !!st.is_playing) outside(st.is_playing, { k: 'sp', vol: st.device?.volume_percent, pos: st.currently_playing_type === 'episode' ? st.progress_ms : null });
  if (st?.is_playing && !ytOn()) src = 'sp'; render(); return st; }
const pcId = async () => (await api('GET', '/me/player/devices')).devices.filter(x => x.id && !x.is_restricted).sort((a, b) => (b.type === 'Computer') - (a.type === 'Computer'))[0]?.id;
async function spPlay(body, here) {
  ours(4000);
  let q = '';
  // Les écouteurs sont sur ce PC : si Spotify joue sur le téléphone, on le ramène ici
  if (here && ready && st?.device && st.device.type !== 'Computer') { const id = await pcId(); if (id) q = '?device_id=' + encodeURIComponent(id); }
  try { await api('PUT', '/me/player/play' + q, body); }
  catch (e) { if (e.status !== 404) throw e; const id = await pcId(); if (!id) throw Error('ouvre l\'appli Spotify sur ce PC, puis réessaie.'); await api('PUT', '/me/player/play?device_id=' + encodeURIComponent(id), body); }
  if (st) st.is_playing = true;
}
const spVol = v => api('PUT', '/me/player/volume?volume_percent=' + Math.max(0, Math.min(100, Math.round(v))));
async function lists() {
  try { const out = []; for (let o = 0; o < 200; o += 50) { const j = await api('GET', `/me/playlists?limit=50&offset=${o}`); out.push(...j.items.filter(Boolean).map(p => ({ k: 'sp', id: p.uri, n: p.name, img: p.images?.[0]?.url }))); if (!j.next) break; } S.lists = out; save(); cards(); }
  catch (e) { spErr(e); }
}
const showSp = () => { $('spLed').classList.toggle('on', !!tok); $('spTxt').textContent = tok ? 'Spotify' : 'Connecter Spotify'; $('sp').title = tok ? 'Cliquer pour se déconnecter' : ''; };
$('sp').onclick = () => { if (!tok) return login(); const t = tok; logout(); say('Spotify déconnecté.', () => { tok = t; store(TOK, t); showSp(); lists(); }); };

/* ---------- YouTube ---------- */
let yt = null, ytOk = false, ytState = -1, ytItem = null, ytFadeN = 0, apiP = null;
const ytOn = () => ytOk && (ytState === 1 || ytState === 3);
const ytT = () => ytOk ? yt.getCurrentTime() || 0 : 0, ytD = () => ytOk ? yt.getDuration() || 0 : 0;
const ytApi = () => apiP ??= new Promise((ok, no) => { window.onYouTubeIframeAPIReady = ok; document.head.append(mk('script', { src: 'https://www.youtube.com/iframe_api', onerror: () => { apiP = null; no(Error('YouTube est injoignable.')); } })); });
async function ytFade(from, to, ms) { const me = ++ytFadeN; for (let i = 0; i <= 12; i++) { if (me !== ytFadeN || !ytOk) return false; yt.setVolume(from + (to - from) * i / 12); await wait(ms / 12); } return true; }
function ytEvent(e) {
  ytState = e.data;
  if (ytState === 1) {
    src = 'yt'; const d = yt.getVideoData?.() || {};
    if (ytItem) { if (d.title && d.video_id === ytItem.id && ytItem.n !== d.title) { ytItem.n = d.title; cards(); } ytItem.dur = ytD(); }
  }
  if (ytState === 0 && ytItem) { ytItem.pos = 0; save(); cards(); if (state === 'focus' && S.dur === 'set') finish(); }
  // Une avance rapide met aussi en pause un court instant : on vérifie avant de réagir
  if (ytState === 1) outside(true);
  if (ytState === 2 && Date.now() >= mine) setTimeout(() => { if (ytState === 2 && ytD() - ytT() > 3) outside(false, { k: 'yt' }); }, 500);
  render();
}
async function ytPlay(it, at) {
  ours(6000); const pos = at ?? (it.dur && it.pos > it.dur - 60 ? 0 : it.pos || 0);
  await ytApi(); $('ytBox').hidden = false; ytItem = it; src = 'yt'; ytFadeN++;
  const go = () => { yt.setVolume(8); yt.loadVideoById({ videoId: it.id, startSeconds: pos }); ytFade(8, S.ytVol, 2500); setTimeout(() => { if (ytItem === it && !ytOn() && ytState !== 2 && ytState !== 0) say('Clique une fois sur la vidéo pour la lancer.'); }, 6000); };
  if (ytOk) return go();
  if (yt) return;
  yt = new YT.Player('yt', { width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events: {
    onReady: () => { ytOk = true; const i = ytItem; i === it ? go() : ytPlay(i); }, onStateChange: ytEvent,
    onError: e => { const i = ytItem; ytState = -1; say([101, 150].includes(e.data) ? 'Ce set ne peut être lu que sur YouTube. Essaie une autre version.' : 'YouTube ne peut pas lire cette vidéo.', i && (() => remove(i, true))); $('undo').textContent = 'Retirer'; } } });
}
const parse = s => {
  s = s.trim(); let u; try { u = new URL(/^[\w-]+\.[a-z]/i.test(s) ? 'https://' + s : s); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  if (h === 'youtu.be' || h === 'youtube.com') {
    const id = h === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.match(/^\/(?:live|embed|shorts)\/([\w-]+)/)?.[1];
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    const t = (u.searchParams.get('t') || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    return { k: 'yt', id, n: 'Set YouTube', at: t && t[0] ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) : undefined };
  }
  const m = h === 'open.spotify.com' ? u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(playlist|album|show|artist)\/(\w{22})/) : u.protocol === 'spotify:' && u.pathname.match(/^(playlist|album|show|artist):(\w{22})$/);
  return m ? { k: 'sp', id: `spotify:${m[1]}:${m[2]}`, n: { playlist: 'Playlist', album: 'Album', show: 'Podcast', artist: 'Artiste' }[m[1]] + ' Spotify' } : null;
};

/* ---------- Musique, quelle que soit la source ---------- */
let src = null, held = null, spFadeN = 0;
const playing = () => ytOn() || !!st?.is_playing;
const all = () => { const seen = new Set(S.lib.map(i => i.id)); return [...S.lib, ...S.lists.filter(i => !seen.has(i.id))]; };
const find = id => all().find(i => i.id === id);
async function playItem(it, at) {
  held = null; S.cur = it.id; S.at[it.id] = Date.now(); save(); cards();
  if (it.k === 'yt') { if (tok && st?.is_playing) { api('PUT', '/me/player/pause').catch(() => {}); st.is_playing = false; } await ytPlay(it, at); }
  else {
    if (!tok) return say('Connecte Spotify en haut de la page pour lire cette playlist.');
    if (ytOk) { ytFadeN++; yt.pauseVideo(); } src = 'sp'; $('ytBox').hidden = true;
    await getState();
    if (st?.context?.uri === it.id) await spPlay(undefined, true); else await spPlay({ context_uri: it.id }, true);
    setTimeout(() => getState().catch(() => {}), 900);
  }
  render();
}
async function pauseMusic(soft) {
  ours(4000);
  if (ytOn()) { held = { k: 'yt' }; if (await ytFade(yt.getVolume(), 0, soft ? 1500 : 250)) { yt.pauseVideo(); setTimeout(() => { if (!ytOn()) yt.setVolume(S.ytVol); }, 400); } return; }
  if (!tok) return;
  await getState();
  if (st?.is_playing) { spFadeN++; held = { k: 'sp', vol: held?.fade || st.device?.volume_percent, pos: st.currently_playing_type === 'episode' ? st.progress_ms : null }; await api('PUT', '/me/player/pause'); st.is_playing = false; render(); }
}
async function resumeMusic() {
  const h = held; held = null; ours();
  if (h?.k === 'yt' && ytOk) { yt.seekTo(Math.max(0, ytT() - 5), true); yt.setVolume(5); yt.playVideo(); ytFade(5, S.ytVol, 1800); return; }
  if (h?.k === 'sp' && tok) {
    if (h.vol) await spVol(h.vol * .35).catch(() => { h.vol = 0; });
    if (h.pos != null) await api('PUT', '/me/player/seek?position_ms=' + Math.max(0, h.pos - 15000)).catch(() => {});
    await spPlay(); render();
    if (h.vol) { const me = ++spFadeN; held = { fade: h.vol }; (async () => { for (const k of [.6, .8, 1]) { await wait(800); if (me !== spFadeN) return; await spVol(h.vol * k); } held = null; })().catch(() => {}); }
    return;
  }
  const c = find(S.cur); if (c) return playItem(c);
  if (tok && st?.item) return spPlay(undefined, true);
}
// Au démarrage : ce qui joue déjà continue, sinon on reprend la dernière musique
async function ensureMusic() { if (tok && !ytOn()) await getState().catch(() => {}); if (!playing()) await resumeMusic(); if (!playing() && !S.cur && !st?.item) say('Colle un lien YouTube ou Spotify pour ajouter ta musique.'); }
const mus = f => Promise.resolve().then(f).catch(e => src === 'yt' ? say(e.message) : spErr(e));
$('play').onclick = () => mus(async () => { if (playing()) await pauseMusic(); else await resumeMusic(); render(); });
$('next').onclick = () => mus(async () => { if (src === 'yt') { yt.seekTo(ytT() + 300, true); return; } await api('POST', '/me/player/next'); await wait(500); await getState(); });
let vt;
$('vol').oninput = e => { const v = +e.target.value; if (src === 'yt') { ytFadeN++; S.ytVol = v; if (ytOk) yt.setVolume(v); save(); } else if (tok) { spFadeN++; if (st?.device) st.device.volume_percent = v; clearTimeout(vt); vt = setTimeout(() => spVol(v).catch(() => say('Cet appareil Spotify ne permet pas de régler le volume.')), 250); } };
let seeking = false;
$('seek').oninput = () => seeking = true;
$('seek').onchange = e => { const r = e.target.value / 1000; seeking = false; mus(async () => { if (src === 'yt') yt.seekTo(ytD() * r, true); else if (st?.item) { st.progress_ms = st.item.duration_ms * r; stAt = Date.now(); await api('PUT', '/me/player/seek?position_ms=' + Math.round(st.progress_ms)); } }); };
const KEEP = 'Découvertes Ear 3a';
async function keep() {
  if (src === 'yt' && ytItem) { const m = { id: ytItem.id, n: ytItem.n, t: Math.max(0, Math.floor(ytT()) - 15) }; S.moments.unshift(m); S.moments.length = Math.min(100, S.moments.length); save(); moments(); return say(`Moment gardé à ${clock(m.t)}.`); }
  const u = (await getState())?.item?.uri; if (!u || u.startsWith('spotify:local')) return say('Rien à garder pour l\'instant.');
  if (S.kept.includes(u)) return say('Déjà gardé.');
  if (!S.keep) { await lists(); S.keep = S.lists.find(l => l.n === KEEP)?.id.split(':')[2] || (await api('POST', '/me/playlists', { name: KEEP, public: false })).id; save(); }
  try { await api('POST', `/playlists/${S.keep}/items`, { uris: [u] }); } catch (e) { if (e.status === 404) { S.keep = ''; save(); } throw e; }
  S.kept = [u, ...S.kept].slice(0, 300); save(); say(`Ajouté à ta playlist « ${KEEP} ».`);
}
$('keep').onclick = () => mus(keep);

/* ---------- Geste sur les écouteurs ---------- */
// La tige agit sur la musique, pas sur cette page : on réagit donc à une pause ou une lecture que l'appli n'a pas demandée
let mine = 0;
const ours = (ms = 3000) => mine = Math.max(mine, Date.now() + ms);
function outside(on, h) {
  if (Date.now() < mine) return;
  if (!on && (state === 'focus' || state === 'trip')) run(() => { if (state !== 'focus' && state !== 'trip') return; held = h; return aside('talk'); });
  else if (on && (state === 'talk' || state === 'meet')) run(() => { if (!prev) return; held = null; prev.held = false; return focus({ back: prev }); });
}

/* ---------- Bibliothèque ---------- */
const clock = s => { s = Math.max(0, Math.round(s)); const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, p = n => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`; };
const human = s => s >= 3600 ? `${s / 3600 | 0} h ${String((s % 3600) / 60 | 0).padStart(2, '0')}` : `${Math.max(1, Math.round(s / 60))} min`;
let full = false;
function cards() {
  const q = $('omni').value.trim().toLowerCase(), f = parse(q) ? '' : q;
  const l = all().filter(i => i.n.toLowerCase().includes(f)).sort((a, b) => (S.at[b.id] || 0) - (S.at[a.id] || 0)), n = full || f ? l.length : 12;
  $('ytFind').textContent = f ? `Chercher « ${f} » sur YouTube` : 'Trouver un set sur YouTube';
  $('ytFind').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(f ? f + ' dj set' : 'dj set');
  $('more').hidden = l.length <= n;
  $('cards').replaceChildren(...l.slice(0, n).map(i => {
    const src = i.k === 'yt' ? `https://i.ytimg.com/vi/${i.id}/mqdefault.jpg` : /^https:\/\//.test(i.img || '') ? i.img : '';
    const b = mk('button', { onclick: () => pick(i) }, src ? mk('img', { className: 'art', alt: '', loading: 'lazy', src }) : mk('span', { className: 'art' }), mk('b', { textContent: i.n }));
    if (i.k === 'yt' && i.dur && i.pos > 30) b.append(mk('progress', { max: i.dur, value: i.pos }), mk('small', { textContent: 'Reste ' + human(i.dur - i.pos) }));
    else b.append(mk('small', { textContent: i.k === 'yt' ? 'YouTube' + (i.dur ? ', ' + human(i.dur) : '') : 'Spotify' }));
    const d = mk('div', { className: 'card' + (i.id === S.cur ? ' cur' : '') }, b);
    if (S.lib.includes(i)) { const x = mk('button', { className: 'x', textContent: '×', onclick: () => remove(i) }); x.setAttribute('aria-label', 'Retirer ' + i.n); d.append(x); }
    return d;
  }), ...(l.length ? [] : [mk('p', { className: 'empty', textContent: f ? 'Rien à ce nom dans tes musiques.' : 'Copie le lien d\'un set YouTube, reviens ici et fais Ctrl+V. Il se lance tout de suite.' })]));
}
function remove(i, now) {
  const k = S.lib.indexOf(i); if (k < 0) return; S.lib.splice(k, 1); if (S.cur === i.id) S.cur = ''; save(); cards();
  if (!now) { $('undo').textContent = 'Annuler'; say('Retiré.', () => { S.lib.splice(k, 0, i); save(); cards(); }); }
}
function moments() {
  $('mom').hidden = !S.moments.length;
  $('momList').replaceChildren(...S.moments.map(m => { const x = mk('button', { textContent: 'Retirer', className: 'link', onclick: () => { S.moments = S.moments.filter(y => y !== m); save(); moments(); } }); return mk('li', {}, mk('button', { textContent: `${clock(m.t)}  ${m.n}`, onclick: () => { let i = find(m.id); if (!i) { i = { k: 'yt', id: m.id, n: m.n }; S.lib.unshift(i); } mus(() => playItem(i, m.t)); } }), x); }));
}
// Un clic sur une musique suffit : elle démarre, et la session avec
function pick(i, at) {
  if (['idle', 'rest', 'talk', 'meet'].includes(state)) { const back = state === 'talk' || state === 'meet' ? prev : null; run(() => focus({ item: i, at, back })); }
  else { setDur0 = null; mus(() => playItem(i, at)); }
  scrollTo({ top: 0, behavior: 'smooth' });
}
function add(text) {
  const p = parse(text); if (!p) return false;
  const at = p.at; delete p.at; let i = find(p.id); if (!i) { i = p; S.lib.unshift(i); save(); }
  $('omni').value = ''; cards(); pick(i, at); return true;
}
$('omni').oninput = cards;
$('omni').onkeydown = e => { if (e.key !== 'Enter') return; if (!add(e.target.value)) $('cards').querySelector('.card button')?.click(); };
$('more').onclick = () => { full = true; cards(); };
addEventListener('paste', e => { const t = e.clipboardData?.getData('text') || ''; if (/^(task|note)$/.test(e.target?.id)) return; if (add(t)) e.preventDefault(); else if (e.target?.tagName !== 'INPUT' && t) say('Ce lien n\'est pas un set YouTube ni une musique Spotify.'); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); add(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text')); });

/* ---------- Session ---------- */
let state = 'idle', prev = null, T = { left: 0, total: 0, end: 0, run: false, up: 0, said: [] }, nap = null, lock = null, setDur0 = null;
const ON = ['focus', 'trip', 'nap'];
const bySet = () => state !== 'trip' && S.dur === 'set' && ytItem && src === 'yt';
const DUR = [['25', 25], ['50', 50], ['90', 90], ['Fin du set', 'set'], ['Libre', 'free']];
const restMin = () => typeof S.dur === 'number' ? Math.max(5, Math.min(15, Math.round(S.dur / 5))) : 10;
function timer(min) { T = { left: min * 60, total: min * 60, end: Date.now() + min * 60000, run: true, up: 0, from: Date.now(), said: min <= 5 ? [600, 300] : min <= 10 ? [600] : [] }; setDur0 = null; }
const hold = () => { if (!T.run) return; T.left = (T.end - Date.now()) / 1000; T.up += Date.now() - T.from; T.run = false; };
const unhold = () => { T.end = Date.now() + T.left * 1000; T.from = Date.now(); T.run = true; };
const elapsed = () => (T.up + (T.run ? Date.now() - T.from : 0)) / 1000;
function left() {
  if (state === 'focus' && S.dur === 'free') return null;
  if (state === 'focus' && bySet() && ytD()) return Math.max(0, ytD() - ytT());
  return T.run ? Math.max(0, (T.end - Date.now()) / 1000) : T.left;
}
let chain = Promise.resolve();
// Les actions passent l'une après l'autre ; l'écran, lui, réagit tout de suite
const run = f => chain = chain.then(() => f()).catch(e => { console.warn(e); }).finally(render);
const enter = s => { state = s; flashed = ''; render(); };

async function focus({ item, at, back } = {}) {
  const s = back?.state || 'focus'; prev = null; enter(s);
  if (back) unhold(); else timer(typeof S.dur === 'number' ? S.dur : S.dur === 'set' ? 60 : 24 * 60);
  render();
  await Promise.all([setAnc(back ? back.anc || S.mode[s] : S.mode[s]), mus(() => item ? playItem(item, at) : back ? (back.held ? resumeMusic() : null) : ensureMusic())]);
}
async function aside(s) {
  prev = { state, anc: null, held: false }; hold(); enter(s); const p = prev;
  await Promise.all([(async () => { await readAnc(); p.anc = anc; await setAnc(s === 'talk' ? 7 : S.mode.meet); })(), mus(async () => { const was = playing(); await pauseMusic(); p.held = was || !!held?.k; })]);
}
async function rest() { enter('rest'); timer(restMin()); render(); await Promise.all([setAnc(S.mode.rest), mus(() => pauseMusic(true))]); }
function finish() { if (state !== 'focus' || !T.run) return; hold(); chime(); run(rest); }
async function trip() { enter('trip'); timer(S.trip); render(); await Promise.all([setAnc(S.mode.trip), mus(ensureMusic)]); if (ready && lowest() < 30) say(`Écouteurs à ${lowest()} % : recharge-les un peu avant de partir.`); }
async function stop() { napEnd(); T.run = false; prev = null; enter('idle'); await Promise.all([setAnc(7), mus(() => pauseMusic(true))]); }

/* Sieste : le son s'éteint en 10 min, puis réveil progressif avant l'arrivée */
async function sleep() {
  const len = (left() ?? 0) * 1000, before = len > 600000 ? 300000 : len / 4, now = Date.now();
  nap = { start: now, at: now + len - before, step: Math.min(60000, (len - before) / 12), n: 0, last: 0, vol: null, k: src }; enter('nap'); chime(.05);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  nap.vol = src === 'yt' ? S.ytVol : playing() ? st?.device?.volume_percent ?? null : null;
}
function napTick(n) {
  const m = nap;
  if (!m.wake && n >= m.at) { m.wake = n; m.r = 0; setAnc(7); render(); }
  if (m.wake) { if (n - m.last >= 3000) { m.last = n; chime(Math.min(.6, .08 + m.r++ * .05)); if (m.r > 60) run(wake); } return; }
  const k = Math.floor((n - m.start) / m.step); if (k <= m.n || m.off) return; m.n = k;
  const v = m.vol * (1 - k / 10);
  if (k >= 10) { m.off = true; mus(async () => { await pauseMusic(); if (m.k === 'yt') { if (ytOk) yt.setVolume(S.ytVol); } else if (m.vol) { if (held) held.vol = m.vol; await spVol(m.vol); } }); }
  else if (m.vol) { if (m.k === 'yt') { ytFadeN++; yt.setVolume(v); } else spVol(v).catch(() => {}); }
}
function napEnd() { const m = nap; nap = null; lock?.release().catch(() => {}); lock = null; if (m && !m.off && m.vol && m.n) { if (m.k === 'yt') yt.setVolume(m.vol); else spVol(m.vol).catch(() => {}); } }
async function wake() { napEnd(); enter('trip'); }

const main = () => run(() => ({ idle: focus, rest: focus, focus: () => aside('talk'), trip: () => aside('talk'), talk: () => focus({ back: prev }), meet: () => focus({ back: prev }), nap: wake })[state]());
$('main').onclick = main;

let C;
function chime(vol = .12) { try { C ??= new AudioContext(); C.resume(); [523, 659, 784].forEach((f, i) => { const o = C.createOscillator(), g = C.createGain(), t = C.currentTime + .05 + i * .22; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.linearRampToValueAtTime(0, t + .4); o.connect(g).connect(C.destination); o.start(t); o.stop(t + .45); }); } catch {} }
const speak = t => { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; speechSynthesis.speak(u); } };

/* ---------- Affichage ---------- */
const LAB = { idle: 'Commencer', focus: 'On me parle', trip: 'On me parle', talk: 'Reprendre', meet: 'Reprendre', rest: 'Reprendre le travail', nap: 'Annuler la sieste' };
const TXT = { idle: 'Choisis une musique, ou commence avec la dernière.', focus: 'Dans ta bulle. Une pause sur l\'écouteur suffit si on te parle.', trip: 'Transparence 5 minutes avant l\'arrivée.', talk: 'Musique en pause, tu entends autour de toi.', meet: 'En réunion, le chrono attend.', rest: 'Pause. Lève les yeux, bouge un peu.', nap: 'Le son s\'éteint doucement. Garde aussi une alarme sur ton téléphone.' };
const SIDE = {
  idle: [['Je prends le train', () => run(trip)]], focus: [['Pause', () => run(rest)], ['Réunion', () => run(() => aside('meet'))], ['Terminer', () => run(stop)]],
  trip: [['Sieste', () => run(sleep)], ['Terminer', () => run(stop)]], talk: [['Terminer', () => run(stop)]], meet: [['Terminer', () => run(stop)]], rest: [['Terminer', () => run(stop)]], nap: [],
};
const dots = Array.from({ length: 120 }, () => mk('i')); $('dots').append(...dots);
let shown = '';
function render() {
  document.body.dataset.s = $('dock').dataset.s = state; if (pipW) pipW.document.body.dataset.s = state;
  $('mainTxt').textContent = nap?.wake ? 'Je suis réveillé' : LAB[state]; if (!flashed) $('state').textContent = TXT[state];
  const tripPick = state === 'idle';
  if (shown !== state) {
    shown = state; $('side').replaceChildren(...SIDE[state].map(([n, f]) => mk('button', { className: 'ghost', textContent: n, onclick: f })));
    if (tripPick) { const i = mk('input', { type: 'text', inputMode: 'numeric', value: S.trip + ' min', className: 'ghost mins', onfocus: e => e.target.select(), onchange: e => { S.trip = Math.max(1, Math.min(600, parseInt(e.target.value) || S.trip)); e.target.value = S.trip + ' min'; save(); } }); i.setAttribute('aria-label', 'Durée du trajet'); $('side').append(i); }
  }
  $('durs').hidden = state !== 'idle'; [...$('durs').children].forEach((b, i) => b.classList.toggle('on', DUR[i][1] === S.dur));
  $('note').hidden = !['focus', 'trip'].includes(state);
  $('notes').hidden = !S.notes.length || !['idle', 'rest'].includes(state);
  const has = src === 'yt' ? !!ytItem : !!st?.item; $('now').hidden = !has;
  if (has) {
    const i = st?.item; $('title').textContent = src === 'yt' ? ytItem.n : `${i.name}, ${i.artists?.map(a => a.name).join(', ') || i.show?.name || ''}`;
    $('play').classList.toggle('on', playing()); $('next').textContent = src === 'yt' ? '+5 min' : 'Suivant';
    if (document.activeElement !== $('vol') && pipW?.document.activeElement !== $('vol')) $('vol').value = src === 'yt' ? S.ytVol : st?.device?.volume_percent ?? 60;
  }
  paint();
}
function paint() {
  const l = left(), idle = state === 'idle';
  let t, r;
  if (idle) { t = typeof S.dur === 'number' ? S.dur * 60 : 0; const c = find(S.cur); if (S.dur === 'set') t = c?.k === 'yt' && c.dur ? c.dur - (c.pos || 0) : 0; r = 0; }
  else if (l == null) { t = elapsed(); r = t % 3600 / 3600; }
  else { t = Math.ceil(l); if (state === 'focus' && bySet() && ytD()) { setDur0 ??= l; r = 1 - l / Math.max(setDur0, l); } else r = 1 - l / T.total; }
  const s = idle && !t && S.dur === 'set' ? 'Set' : clock(t);
  $('clock').textContent = s; $('clock').classList.toggle('long', s.length > 5);
  const n = Math.round(r * 120); dots.forEach((d, i) => d.classList.toggle('on', i < n));
  document.title = idle ? 'Bulle' : `${s} ${{ focus: 'Focus', trip: 'Trajet', talk: 'On te parle', meet: 'Réunion', rest: 'Pause', nap: 'Sieste' }[state]}`;
  if (!seeking) { let p = 0; if (src === 'yt' && ytD()) p = ytT() / ytD(); else if (st?.item) p = Math.min(1, (st.progress_ms + (st.is_playing ? Date.now() - stAt : 0)) / st.item.duration_ms); $('seek').value = p * 1000; }
}
$('durs').append(...DUR.map(([n, v]) => mk('button', { textContent: typeof v === 'number' ? n + ' min' : n, onclick: () => { S.dur = v; save(); render(); } })));
let lastPoll = 0, lastBat = 0, lastPos = 0;
function tick() {
  const n = Date.now(), l = left();
  if (T.run && l != null) {
    if (state === 'focus' && l <= 0 && !(bySet() && !ytD())) finish();
    else if (state === 'rest' && l <= 0) { chime(); if (S.dur === 'set' && ytItem && !ytItem.pos) run(() => { T.run = false; enter('idle'); say('Pause finie. Choisis ton prochain set.'); }); else run(focus); T.run = false; }
    else if (state === 'trip' || state === 'nap') {
      if (!T.said.includes(600) && l <= 600) { T.said.push(600); if (!nap) speak('Arrivée dans 10 minutes'); }
      if (!T.said.includes(300) && l <= 300) { T.said.push(300); setAnc(7); if (!nap) { chime(); speak('Arrivée dans 5 minutes'); say('Arrivée dans 5 minutes. Tu entends autour de toi.'); } }
      if (l <= 0 && !nap) { T.run = false; run(() => { enter('idle'); say('Tu es arrivé.'); }); }
    }
  }
  if (nap) napTick(n);
  if (ytOn() && ytItem && n - lastPos > 5000) { lastPos = n; ytItem.pos = ytT(); ytItem.dur = ytD(); save(); }
  if (port && n - lastBat > 60000) { lastBat = n; tx(0xC007); if (ready) tx(0xC01E); }
  if (tok && !ytOn() && n - lastPoll > (['focus', 'trip', 'talk'].includes(state) && src === 'sp' ? 5000 : 15000) && n > holdUntil && (pipW || document.visibilityState === 'visible')) { lastPoll = n; getState().catch(() => {}); }
  paint();
}

/* ---------- Tâche, notes, clavier ---------- */
$('task').value = S.task; $('task').oninput = e => { S.task = e.target.value; save(); };
$('task').onkeydown = e => { if (e.key === 'Enter') { e.target.blur(); if (state === 'idle') main(); } };
const notes = () => $('noteList').replaceChildren(...S.notes.map(t => mk('li', {}, mk('button', { textContent: t, title: 'En faire ma tâche', onclick: () => { S.task = $('task').value = t; drop(t); } }), mk('button', { textContent: 'Fait', className: 'link', onclick: () => drop(t) }))));
const drop = t => { S.notes.splice(S.notes.indexOf(t), 1); save(); notes(); render(); };
$('note').onkeydown = e => { const v = e.target.value.trim(); if (e.key === 'Escape') return e.target.blur(); if (e.key !== 'Enter' || !v) return; S.notes.push(v); save(); notes(); e.target.value = ''; e.target.blur(); flash('Noté. Tu la retrouveras à la pause.'); };
function keys(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const tag = e.target?.tagName, typing = tag === 'INPUT' && e.target.type !== 'range';
  if (typing) return;
  if (e.code === 'Space') { if (tag === 'BUTTON' && e.target !== $('main')) return; e.preventDefault(); main(); }
  else if (e.key === 'n' && !$('note').hidden) { e.preventDefault(); $('note').focus(); }
  else if (e.key === 'g') $('keep').click(); else if (e.key === 'm') $('pip').click();
}
addEventListener('keydown', keys);
// Évite qu'Espace déclenche le bouton une seconde fois au relâchement
const noUp = e => { if (e.code === 'Space' && e.target === $('main')) e.preventDefault(); }; addEventListener('keyup', noUp);

/* ---------- Mini-fenêtre toujours visible ---------- */
let pipW = null;
if ('documentPictureInPicture' in window) {
  $('pip').hidden = false;
  $('pip').onclick = async () => {
    if (pipW) return pipW.close();
    try {
      const w = pipW = await documentPictureInPicture.requestWindow({ width: 400, height: 440 });
      w.document.documentElement.lang = 'fr'; w.document.title = 'Bulle';
      document.querySelectorAll('link[rel=stylesheet]').forEach(l => w.document.head.append(Object.assign(w.document.createElement('link'), { rel: 'stylesheet', href: l.href })));
      w.document.body.className = 'pip'; w.document.body.append($('dock')); w.addEventListener('keydown', keys); w.addEventListener('keyup', noUp);
      $('pip').textContent = 'Fermer la mini-fenêtre'; $('away').hidden = false; render();
      w.addEventListener('pagehide', () => { $('home').append($('dock')); pipW = null; $('pip').textContent = 'Mini-fenêtre'; $('away').hidden = true; render(); });
    } catch { pipW = null; say('La mini-fenêtre n\'a pas pu s\'ouvrir.'); }
  };
}

/* ---------- Passage d'un PC à l'autre ---------- */
$('share').onclick = async () => {
  const d = { l: S.lib.map(({ k, id, n, pos, dur }) => [k, id, n, Math.round(pos || 0), Math.round(dur || 0)]), m: S.moments.map(m => [m.id, m.n, m.t]), d: S.dur, t: S.trip };
  try { await navigator.clipboard.writeText(REDIRECT + '#i=' + b64(new TextEncoder().encode(JSON.stringify(d)))); say('Lien copié. Ouvre-le sur ton autre PC pour y retrouver tes sets.'); } catch { say('Copie refusée par le navigateur.'); }
};
function importLink() {
  const h = location.hash; if (!h.startsWith('#i=')) return; history.replaceState(null, '', location.pathname);
  try {
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h.slice(3).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
    const ok = (k, id) => k === 'yt' ? /^[\w-]{11}$/.test(id) : k === 'sp' && /^spotify:(playlist|album|show|artist):\w{22}$/.test(id); let c = 0;
    for (const [k, id, n, pos, dur] of d.l || []) { if (!ok(k, id)) continue; const i = S.lib.find(x => x.id === id); if (i) i.pos = +pos || 0; else { S.lib.push({ k, id, n: String(n).slice(0, 200), pos: +pos || 0, dur: +dur || 0 }); c++; } }
    for (const [id, n, t] of d.m || []) if (ok('yt', id) && !S.moments.some(x => x.id === id && x.t === t)) S.moments.push({ id, n: String(n).slice(0, 200), t: +t || 0 });
    if (DUR.some(x => x[1] === d.d)) S.dur = d.d; if (d.t > 0 && d.t <= 600) S.trip = Math.round(d.t);
    save(); say(`${c} musique${c > 1 ? 's' : ''} ajoutée${c > 1 ? 's' : ''} depuis ton autre PC.`);
  } catch { say('Ce lien est incomplet. Copie-le à nouveau.'); }
}

/* ---------- Démarrage ---------- */
(async () => {
  importLink(); showEars(); showSp(); cards(); moments(); notes(); render();
  // Un worker garde le rythme : Chrome ralentit les minuteries des onglets en arrière-plan
  try { const wk = E.wk = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'], { type: 'text/javascript' }))); wk.onmessage = tick; wk.onerror = () => { wk.onerror = null; setInterval(tick, 500); }; } catch { setInterval(tick, 500); }
  await callback(); showSp(); render(); if (tok) lists();
  btAuto(); addEventListener('focus', btAuto); navigator.serial?.addEventListener?.('connect', btAuto);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
