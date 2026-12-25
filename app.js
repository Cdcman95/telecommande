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
const S = { v: 2, dur: 50, trip: 45, task: '', cur: '', lib: [], lists: [], at: {}, notes: [], moments: [], ytVol: 60, queue: [], chans: [], key: '', long: true, no: [], have: 50, rate: { on: 18, off: 11 }, keep: '', kept: [], mode: { focus: 1, trip: 1, rest: 7, meet: 7 } };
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
// La clé YouTube a sa propre case : l'enregistrement d'un autre onglet ne peut pas l'effacer
const YK = 'bulle-youtube', oldKey = S.key;
Object.defineProperty(S, 'key', { enumerable: false, get: () => load(YK) || '', set: v => store(YK, v || null) });
if (oldKey && !S.key) S.key = oldKey;
const save = () => store(KEY, S);

let tt;
function say(m, undo) {
  $('toastTxt').textContent = m; $('undo').textContent = 'Annuler'; $('undo').hidden = !undo; $('undo').onclick = () => { undo(); $('toast').hidden = true; };
  $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, undo ? 8000 : 5000);
  if (pipW && !undo) flash(m);
}
let ft, flashed = '';
const flash = m => { flashed = m; render(); clearTimeout(ft); ft = setTimeout(() => { flashed = ''; render(); }, 5000); };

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
// Autonomie : part d'une estimation, puis apprend la vitesse réelle, avec et sans réduction de bruit
let bb = null;
const ancKey = () => anc === 5 ? 'off' : 'on', minsLeft = () => lowest() / S.rate[ancKey()] * 60;
function learn() {
  const v = lowest(), a = ancKey(), n = Date.now();
  if (!bb || bb.a !== a || v > bb.v) { bb = { t: n, v, a }; return; }
  if (bb.v - v < 5 || n - bb.t < 1200000) return;
  const r = (bb.v - v) / ((n - bb.t) / 3600000);
  if (r > 2 && r < 60) { S.rate[a] = Math.round((S.rate[a + 'Ok'] ? (S.rate[a] + r) / 2 : r) * 10) / 10; S.rate[a + 'Ok'] = 1; save(); }
  bb = { t: n, v, a };
}
const eta = () => `Environ ${human(minsLeft() * 60)} d'écoute, jusque vers ${new Date(Date.now() + minsLeft() * 60000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.${S.rate[ancKey() + 'Ok'] ? '' : ' Première estimation : elle s\'affine pendant que tu écoutes.'}`;
const short = () => ready && minsLeft() < S.trip * 1.15;
function showEars(m) {
  $('earLed').classList.toggle('on', ready); $('earTxt').textContent = ready ? `Écouteurs ${lowest()} %` : port ? 'Connexion…' : 'Connecter les écouteurs';
  $('earOn').hidden = !ready; $('earNo').hidden = ready; if (m) $('earMsg').textContent = m;
  $('batt').textContent = [['Gauche', 2], ['Droite', 3], ['Boîtier', 4]].filter(x => batt[x[1]] != null).map(([n, i]) => `${n} ${batt[i]} %`).join(', ');
  $('eta').textContent = ready ? eta() : '';
  [...$('modes').children].forEach(b => b.classList.toggle('on', +b.dataset.a === (anc === 2 || anc === 3 ? 1 : anc)));
}
function rx(cmd, p) {
  if (cmd === 0x4007 || cmd === 0xE001) {
    let ok = false;
    for (let i = 0; i < p[0] && 2 + 2 * i < p.length; i++) { const id = p[1 + 2 * i]; if (id >= 2 && id <= 4) { ok = true; batt[id] = p[2 + 2 * i] & 127; } }
    if (!ok) return;
    if (!ready) { ready = true; tx(0xC01E); if (S.mode[state] && state !== 'idle') setAnc(S.mode[state]); }
    if (lowest() >= 20) low = false; else if (!low) { low = true; say(`Batterie faible : ${lowest()} %.`); }
    learn(); showEars(); if (state === 'idle') render();
  } else if (cmd === 0x401E && p[0] === 1) { anc = p[1] === 0 ? 5 : p[1] === 0xFE ? 7 : p[1]; showEars(); ancWait?.(); ancWait = null; }
}
async function btClose(m) {
  const p = port; port = null; ready = false; anc = null; batt = {}; bb = null;
  if (p) { try { await p.rd.cancel(); } catch {} try { p.wr.releaseLock(); } catch {} try { await p.s.close(); } catch {} }
  showEars(m);
}
// Une seule tentative à la fois : la reconnexion automatique et le bouton ne doivent jamais ouvrir le port ensemble
let opening = null, choosing = false, nextTry = 0;
function btOpen(s) {
  return opening ??= (async () => {
    showEars('Connexion en cours…'); $('earTxt').textContent = 'Connexion…';
    try { await s.open({ baudRate: 9600, bufferSize: 2048 }); }
    catch (e) { if (e.name !== 'InvalidStateError' || !s.readable || s.readable.locked) throw e; }
    const me = port = { s, wr: s.writable.getWriter(), rd: s.readable.getReader() }, feed = parser(rx); showEars();
    (async () => { try { for (;;) { const { value, done } = await me.rd.read(); if (done) break; feed(value); } } catch {} try { me.rd.releaseLock(); } catch {} if (port === me) btClose('Connexion perdue. Elle reprendra toute seule quand les écouteurs reviendront.'); })();
    // Juste après l'ouverture, les écouteurs peuvent ignorer la première demande : on la répète
    for (let k = 0; k < 8 && port === me && !ready; k++) { await tx(0xC007); await wait(900); }
    if (port === me && !ready) { await btClose(); throw Error('muet'); }
  })().finally(() => { opening = null; showEars(); });
}
const btWhy = e => e.message === 'muet' ? 'Les écouteurs ne répondent pas. Ferme Nothing X sur le téléphone, puis réessaie.'
  : e.name === 'InvalidStateError' ? 'Un autre onglet utilise déjà les écouteurs. Ferme-le, puis réessaie.'
  : 'Connexion impossible. Ferme les autres onglets Bulle, vérifie que les écouteurs sont connectés à Windows, puis réessaie. (' + e.name + ')';
// Reconnexion sans clic dès que les écouteurs déjà autorisés sont là
async function btAuto(now) {
  if (port || opening || choosing || !('serial' in navigator) || (now !== true && Date.now() < nextTry)) return;
  nextTry = Date.now() + 15000;
  // Les écouteurs exposent plusieurs canaux : un seul comprend les commandes
  const l = (await navigator.serial.getPorts()).filter(p => { const g = p.getInfo?.(); return !g || g.bluetoothServiceClassId === UU; });
  let err; for (const p of l) { if (port || opening || choosing) return; try { return await btOpen(p); } catch (e) { err = e; } }
  if (err) showEars(btWhy(err));
}
$('modes').append(...MODES.map(([n, v]) => { const b = mk('button', { textContent: n }); b.dataset.a = v; b.onclick = () => { setAnc(v); if (state in S.mode) { S.mode[state] = v; save(); } }; return b; }));
$('earGo').onclick = async () => {
  if (!('serial' in navigator)) return showEars('Ouvre cette page dans Chrome ou Edge, sur ordinateur.');
  let s; choosing = true;
  try { s = await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [UU], filters: [{ bluetoothServiceClassId: UU }] }); }
  catch (e) { choosing = false; return showEars(e.name === 'NotFoundError' ? 'Aucun appareil choisi.' : btWhy(e)); }
  // Une tentative automatique était peut-être déjà en route : on la laisse finir avant d'ouvrir
  try { await opening?.catch(() => {}); if (!port) await btOpen(s); } catch (e) { showEars(btWhy(e)); }
  choosing = false;
};
$('ears').addEventListener('click', () => btAuto(true));
$('earBye').onclick = () => btClose('Écouteurs déconnectés de la page.');
let arm = 0;
document.querySelectorAll('[data-ring]').forEach(b => b.onclick = () => { const n = +b.dataset.ring; if (arm !== n) { arm = n; say('Retire-le de ton oreille, puis clique encore une fois.'); setTimeout(() => arm = 0, 5000); return; } arm = 0; tx(0xF002, [n, 1]); });
$('ringOff').onclick = async () => { await tx(0xF002, [2, 0]); await tx(0xF002, [3, 0]); };

/* ---------- Spotify ---------- */
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative playlist-modify-private';
let away = false, spLost = 0, tok = load(TOK), refreshing = null, st = null, stAt = 0, holdUntil = 0;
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
  const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + tok.a, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }).catch(e => { spLost ||= Date.now(); throw e; });
  if (r.status === 401 && !again) { await refresh(); return api(method, path, body, true); }
  if (r.status === 429) { holdUntil = Date.now() + (+r.headers.get('Retry-After') || 30) * 1000; throw Error('trop de demandes, patiente un instant.'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const e = Error(j?.error?.message || 'erreur ' + r.status); e.status = r.status; e.reason = j?.error?.reason; throw e; }
  return j;
}
const spErr = e => say(e?.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium est nécessaire.' : e instanceof TypeError ? 'Pas de connexion à Spotify.' : 'Spotify : ' + e?.message);
async function getState() {
  const was = st, wasOn = !!st?.is_playing; st = await api('GET', '/me/player?additional_types=episode'); stAt = Date.now();
  const cut = spLost && Date.now() - spLost > 8000; spLost = 0;
  // La musique s'est arrêtée à cause du réseau, pas parce qu'on te parle : on la relance
  if (cut && wasOn && st?.item && !st.is_playing && !ytOn() && (state === 'focus' || state === 'trip')) { await spPlay(); say('Le réseau est revenu, la musique reprend.'); return st; }
  if (was && st?.item && !ytOn() && wasOn !== !!st.is_playing) outside(st.is_playing, { k: 'sp', vol: st.device?.volume_percent, pos: st.currently_playing_type === 'episode' ? st.progress_ms : null });
  if (st?.is_playing && !ytOn()) src = 'sp'; render(); return st; }
const pcId = async () => (await api('GET', '/me/player/devices')).devices.filter(x => x.id && !x.is_restricted).sort((a, b) => (b.type === 'Computer') - (a.type === 'Computer'))[0]?.id;
async function spPlay(body, here) {
  ours(4000);
  let q = '';
  // Les écouteurs sont sur ce PC : si Spotify joue sur le téléphone, on le ramène ici
  if (here && ready && !away && st?.device && st.device.type !== 'Computer') { const id = await pcId(); if (id) q = '?device_id=' + encodeURIComponent(id); }
  try { await api('PUT', '/me/player/play' + q, body); }
  catch (e) { if (e.status !== 404) throw e; const id = await pcId(); if (!id) throw Error('ouvre l\'appli Spotify sur ce PC, puis réessaie.'); await api('PUT', '/me/player/play?device_id=' + encodeURIComponent(id), body); }
  if (st) st.is_playing = true;
}
// Passer Spotify sur un autre appareil : direct s'il n'y en a qu'un, sinon on choisit
async function moveTo(x, back) {
  ours(8000); await api('PUT', '/me/player', { device_ids: [x.id], play: !!st?.is_playing }); away = x.type !== 'Computer';
  if ($('devPop').matches(':popover-open')) $('devPop').hidePopover();
  if (back) { say(`Spotify passe sur ${x.name}.`, () => mus(() => moveTo(back))); $('undo').textContent = 'Revenir'; } else say(`Spotify passe sur ${x.name}.`);
  await wait(1200); await getState();
}
$('dev').onclick = () => mus(async () => {
  const l = (await api('GET', '/me/player/devices')).devices.filter(x => x.id && !x.is_restricted), cur = l.find(x => x.is_active), o = l.filter(x => x !== cur);
  if (!o.length) return say('Aucun autre appareil. Ouvre Spotify sur ton téléphone, puis réessaie.');
  if (o.length === 1) return moveTo(o[0], cur);
  $('devList').replaceChildren(...o.map(x => mk('button', { className: 'ghost', textContent: x.name, onclick: () => mus(() => moveTo(x, cur)) }))); $('devPop').showPopover();
});
const spVol = v => api('PUT', '/me/player/volume?volume_percent=' + Math.max(0, Math.min(100, Math.round(v))));
async function lists() {
  try { const out = []; for (let o = 0; o < 200; o += 50) { const j = await api('GET', `/me/playlists?limit=50&offset=${o}`); out.push(...j.items.filter(Boolean).map(p => ({ k: 'sp', id: p.uri, n: p.name, img: p.images?.[0]?.url }))); if (!j.next) break; } S.lists = out; save(); cards(); }
  catch (e) { spErr(e); }
}
const showSp = () => { $('spLed').classList.toggle('on', !!tok); $('spTxt').textContent = tok ? 'Spotify' : 'Connecter Spotify'; $('sp').title = tok ? 'Cliquer pour se déconnecter' : ''; };
$('sp').onclick = () => { if (!tok) return login(); const t = tok; logout(); say('Spotify déconnecté.', () => { tok = t; store(TOK, t); showSp(); lists(); }); };

/* ---------- YouTube ---------- */
let yt = null, ytOk = false, ytState = -1, ytItem = null, ytFadeN = 0, tv = null, ytDone = false, ytFree = null;
// Position fiable : pendant une pub, YouTube peut annoncer celle de la pub. On l'ignore tant que le set n'a pas repris.
let ytSeen = 0, ytWant = 0, ytWantEnd = 0;
const ytOn = () => ytOk && (ytState === 1 || ytState === 3);
const ytT = () => ytSeen, ytD = () => ytItem?.dur || 0;
// Tunnel : le set n'avance plus ET le réseau ne répond plus. Une pub ne coupe pas le réseau, on n'y touche donc jamais.
let ytGo = false, tunT = -1, tunMove = 0, tunNext = 0, tun = null;
const online = async () => { if (!navigator.onLine) return false; try { return (await fetch('sw.js?ping=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(4000) })).ok; } catch { return false; } };
function tunnel(n) {
  if (src !== 'yt' || !ytItem || !ytGo || ['talk', 'meet', 'rest'].includes(state)) { tun = null; tunMove = n; return; }
  let t = tunT; try { t = yt?.getCurrentTime() ?? tunT; } catch {}
  if (t !== tunT) { tunT = t; tunMove = n; if (tun) { tun = null; say('Le réseau est revenu, le set reprend.'); } return; }
  if (n - tunMove > 6000 && n > tunNext) { tunNext = n + 4000; tunCheck(); }
}
async function tunCheck() {
  const it = ytItem, ok = await online(); if (ytItem !== it || !ytGo) return;
  if (!ok) { if (!tun) { tun = { at: ytSeen }; say('Réseau coupé. Le set reprendra tout seul au même endroit.'); } tun.back = 0; return; }
  // Réseau revenu : on laisse d'abord YouTube repartir seul, puis on recharge au même endroit
  if (!tun || !tun.back) { if (tun) tun.back = 1; return; }
  const at = tun.at; tunNext = Date.now() + 20000; ours(12000); ytFrom(at);
  try { await ytFrame(it, at, true); if (ytOk) yt.setVolume(nap?.vol ? nap.vol * (1 - nap.n / 10) : S.ytVol); } catch {}
}
const ytFrom = pos => { ytSeen = ytWant = pos; ytWantEnd = Date.now() + 180000; };
function ytSync() {
  if (!ytOn() || !ytItem) return;
  try { const t = yt.getCurrentTime() || 0, d = yt.getDuration() || 0; if (t < ytWant - 10 && Date.now() < ytWantEnd) return; ytWant = 0; ytSeen = t; if (d) ytItem.dur = d; } catch {}
}
const ytSeek = t => { t = Math.max(0, Math.min(t, ytD() ? ytD() - 2 : t)); ytWant = 0; ytSeen = t; yt.seekTo(t, true); };
async function ytFade(from, to, ms) { const me = ++ytFadeN; for (let i = 0; i <= 12; i++) { if (me !== ytFadeN || !ytOk) return false; yt.setVolume(from + (to - from) * i / 12); await wait(ms / 12); } return true; }
function ytDrop() { tv?.remove(); tv = yt = null; ytOk = false; ytState = -1; ytFadeN++; ytFree?.(); ytFree = null; }
function ytFrame(it, pos, play) {
  ytDrop();
  return new Promise((ok, no) => {
    ytFree = ok; const f = tv = mk('iframe', { src: 'player.html?v=6', title: 'Lecteur YouTube', allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture' });
    const live = g => a => { if (tv === f) g(a); };
    const bad = live(() => { ytDrop(); no(Error('YouTube est injoignable.')); });
    setTimeout(() => { if (!ytOk) bad(); }, 15000);
    f.onload = () => f.contentWindow?.start?.({ id: it.id, at: pos, play }, { ready: live(p => { yt = p; ytOk = true; ok(); }), state: live(ytEvent), error: live(ytError), fail: bad });
    tvHome().append(f);
  });
}
function ytEvent(n) {
  ytState = n; if (n === 1) ytGo = true; else if (n === 2 || n === 0) ytGo = false;
  if (n === 1) {
    src = 'yt'; ytSync(); const d = yt?.getVideoData?.() || {};
    if (ytItem && d.title && d.video_id === ytItem.id && ytItem.n !== d.title) { ytItem.n = d.title; save(); cards(); }
    outside(true);
  }
  if (n === 0 && ytItem && !ytWant) { ytItem.pos = 0; ytSeen = 0; ytDone = true; save(); cards(); if (state === 'focus' && S.dur === 'set') finish(); else if (S.queue.length) nextUp(); }
  // Une avance rapide met aussi en pause un court instant : on vérifie avant de réagir
  if (n === 2 && Date.now() >= mine) setTimeout(() => { if (ytState === 2 && ytD() - ytT() > 3) outside(false, { k: 'yt' }); }, 500);
  render();
}
function ytError(c) {
  const i = ytItem; ytState = -1; if (tun || !navigator.onLine) return; ytGo = false;
  say([101, 150].includes(c) ? 'Ce set ne peut être lu que sur YouTube. Essaie une autre version.' : 'YouTube ne peut pas lire cette vidéo.', i && (() => remove(i, true)));
  $('undo').textContent = 'Retirer';
}
async function ytPlay(it, at) {
  ours(8000); const pos = at ?? (it.dur && it.pos > it.dur - 60 ? 0 : it.pos || 0);
  ytItem = it; src = 'yt'; ytDone = false; ytGo = true; tun = null; tunT = -1; tunMove = Date.now(); ytFrom(pos); ytFadeN++; tracks(it); render();
  if (ytOk) { yt.setVolume(8); yt.loadVideoById({ videoId: it.id, startSeconds: pos }); } else await ytFrame(it, pos, true);
  if (!ytOk || ytItem !== it) return;
  ytFade(8, S.ytVol, 2500); render();
  setTimeout(() => { if (ytItem === it && src === 'yt' && !ytOn() && (ytState === -1 || ytState === 5)) say('Clique une fois sur la vidéo pour la lancer.'); }, 6000);
}
// Changer de fenêtre recharge le lecteur : on note où on en est, puis on reprend au même endroit
function ytCarry() {
  ytSync(); const had = !!tv && !!ytItem, on = ytOn(), at = ytSeen, it = ytItem; ours(9000); ytDrop();
  return () => { if (had) mus(async () => { ytFrom(at); await ytFrame(it, at, on && src === 'yt'); if (ytOk) yt.setVolume(S.ytVol); render(); }); };
}

/* Tracklist : lue dans la description, sinon dans les commentaires les plus utiles */
const TC = /(?:^|[^\d:.])((?:\d{1,2}:)?\d{1,3}:[0-5]\d)(?![\d:])/;
function readTracks(s, dur) {
  const out = [];
  for (const line of (s || '').split(/\r?\n/)) {
    const m = TC.exec(line); if (!m) continue;
    const p = m[1].split(':').map(Number), at = p.length > 2 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    let n = line.replace(new RegExp(TC.source, 'g'), ' ').replace(/[\[(]\s*[\])]/g, ' ').replace(/\s+/g, ' ').trim();
    n = n.replace(/^(?:#?\d{1,3}\s*[.)\]]\s*)/, '').replace(/^[\s\-–—|:•>\])]+|[\s\-–—|:•<\[(]+$/g, '');
    if (!n || n.length > 160 || (dur && at > dur) || (out.length && at <= out.at(-1).t)) continue;
    out.push({ t: at, n });
  }
  return out;
}
const tlMem = new Map(); let tl = [], tlFor = '', tlAt = -2;
async function tracks(it) {
  tlFor = it.id; tl = tlMem.get(it.id) || []; tlDraw(it.id && S.key && !tlMem.has(it.id) ? 'Recherche de la tracklist…' : '');
  if (!S.key || tlMem.has(it.id)) return;
  let l = [], why = '';
  try {
    const v = (await gapi('videos', { part: 'snippet,contentDetails', id: it.id })).items?.[0], dur = isoDur(v?.contentDetails?.duration); l = readTracks(v?.snippet?.description, dur);
    if (l.length < 4) { const c = await gapi('commentThreads', { part: 'snippet', videoId: it.id, order: 'relevance', maxResults: 50, textFormat: 'plainText' }).catch(() => ({})); for (const x of c.items || []) { const m = readTracks(x.snippet?.topLevelComment?.snippet?.textDisplay, dur); if (m.length > l.length) l = m; } }
    if (l.length < 4) l = []; tlMem.set(it.id, l);
  } catch { why = 'La tracklist n\'a pas pu être chargée.'; }
  if (tlFor === it.id) { tl = l; tlDraw(why); render(); }
}
function tlDraw(m) {
  tlAt = -2; $('tlMsg').textContent = m || (tl.length ? '' : S.key ? 'Pas de tracklist publiée pour ce set.' : ''); $('tlMsg').hidden = !$('tlMsg').textContent; $('tlBox').hidden = !tl.length;
  $('tlList').replaceChildren(...tl.map(x => mk('li', {}, mk('button', { onclick: () => jump(x.t) }, mk('span', { textContent: clock(x.t) }), mk('b', { textContent: x.n })))));
}
const jump = s => mus(async () => { if (!ytItem) return; if (!ytOk) return pick(ytItem, s); ytSeek(s); if (!ytOn() && ['idle', 'rest', 'talk', 'meet'].includes(state)) return $('main').click(); if (!ytOn()) yt.playVideo(); paint(); });
const tlNow = () => { let k = -1; const s = ytT(); while (k + 1 < tl.length && tl[k + 1].t <= s + 1) k++; return k; };
function tlPaint() {
  const k = tlNow(); if (k === tlAt || !tl.length) return; tlAt = k;
  const box = $('tlList'); [...box.children].forEach((e, i) => { e.classList.toggle('on', i === k); if (i === k) e.firstChild.setAttribute('aria-current', 'true'); else e.firstChild.removeAttribute('aria-current'); });
  // On suit le morceau dans la liste seulement, sans faire bouger la page
  if (k >= 0 && !box.matches(':hover')) box.scrollTop = box.children[k].offsetTop - 48;
  $('tlNext').disabled = k + 1 >= tl.length; render();
}
$('tlNext').onclick = () => { const x = tl[tlNow() + 1]; if (x) jump(x.t); };

/* Recherche et chaînes : API officielle, avec la clé de l'utilisateur envoyée dans un en-tête */
async function gapi(path, q, key = S.key) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams(q), { headers: { 'X-Goog-Api-Key': key } }), j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const why = j.error?.errors?.[0]?.reason || '', m = j.error?.message || '';
  throw Error(/quota|rateLimit/i.test(why) ? 'Limite YouTube du jour atteinte. Elle repart demain matin.' : /API key not valid/i.test(m) ? 'Cette clé n\'est pas valide.' : /referer|referrer/i.test(m) ? `La clé n'autorise pas ce site. Ajoute ${location.origin}/* dans ses restrictions.` : /disabled|has not been used/i.test(m) ? 'Active « YouTube Data API v3 » dans ton projet Google, puis attends quelques minutes.' : 'YouTube a refusé la demande.');
}
const plain = s => new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent;
const isoDur = s => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
async function videos(ids) {
  const out = [];
  for (let k = 0; k < ids.length; k += 50) out.push(...((await gapi('videos', { part: 'snippet,contentDetails,status', maxResults: 50, id: ids.slice(k, k + 50).join() })).items || []));
  return out.filter(v => v.status?.embeddable !== false).map(v => ({ k: 'yt', id: v.id, n: plain(v.snippet.title), dur: isoDur(v.contentDetails?.duration), ch: { id: v.snippet.channelId, n: plain(v.snippet.channelTitle) }, at: v.snippet.publishedAt }));
}
async function ytSearch(q, max = 12, long = S.long) {
  const j = await gapi('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: max, q, ...(long && { videoDuration: 'long' }) });
  return videos((j.items || []).map(i => i.id?.videoId).filter(Boolean));
}
async function uploads(ch, n) { const j = await gapi('playlistItems', { part: 'contentDetails', maxResults: n, playlistId: 'UU' + ch.slice(2) }); return (j.items || []).map(i => i.contentDetails.videoId); }

/* ---------- Musique, quelle que soit la source ---------- */
let src = null, held = null, spFadeN = 0;
const playing = () => ytOn() || !!st?.is_playing;
const all = () => { const seen = new Set(S.lib.map(i => i.id)); return [...S.lib, ...S.lists.filter(i => !seen.has(i.id))]; };
const find = id => all().find(i => i.id === id);
async function playItem(it, at) {
  held = null; S.cur = it.id; S.at[it.id] = Date.now(); save(); cards(); chans();
  if (it.k === 'yt') { if (tok && st?.is_playing) { api('PUT', '/me/player/pause').catch(() => {}); st.is_playing = false; } await ytPlay(it, at); }
  else {
    if (!tok) return say('Connecte Spotify en haut de la page pour lire cette playlist.');
    if (ytOk) { ours(5000); ytFadeN++; ytSync(); yt.pauseVideo(); } src = 'sp'; ytDone = false;
    await getState();
    if (st?.context?.uri === it.id) await spPlay(undefined, true); else await spPlay(it.id.startsWith('spotify:track:') ? { uris: [it.id] } : { context_uri: it.id }, true);
    setTimeout(() => getState().catch(() => {}), 900);
  }
  render();
}
async function pauseMusic(soft) {
  ours(4000); ytGo = false; if (tun) { tun = null; held = { k: 'yt' }; if (ytOk) yt.pauseVideo(); return; }
  if (ytOn()) { held = { k: 'yt' }; if (await ytFade(yt.getVolume(), 0, soft ? 1500 : 250)) { yt.pauseVideo(); setTimeout(() => { if (!ytOn()) yt.setVolume(S.ytVol); }, 400); } return; }
  if (!tok) return;
  await getState();
  if (st?.is_playing) { spFadeN++; held = { k: 'sp', vol: held?.fade || st.device?.volume_percent, pos: st.currently_playing_type === 'episode' ? st.progress_ms : null }; await api('PUT', '/me/player/pause'); st.is_playing = false; render(); }
}
async function resumeMusic() {
  const h = held; held = null; ours();
  if (h?.k === 'yt' && ytOk) { ytGo = true; tunMove = Date.now(); ytSeek(ytT() - 5); yt.setVolume(5); yt.playVideo(); ytFade(5, S.ytVol, 1800); return; }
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
async function ensureMusic() { if (ytDone && S.queue.length) return playItem(take()); if (tok && !ytOn()) await getState().catch(() => {}); if (!playing()) await resumeMusic(); if (!playing() && !S.cur && !st?.item) say('Colle un lien YouTube ou Spotify pour ajouter ta musique.'); }
const mus = f => Promise.resolve().then(f).catch(e => src === 'yt' ? say(e.message) : spErr(e));
$('play').onclick = () => mus(async () => { if (playing()) await pauseMusic(); else await resumeMusic(); render(); });
$('cover').onclick = () => { if (pipW && tv && src === 'yt' && !tvIn()) ytCarry()(); else $('play').click(); };
const step = (s, path) => mus(async () => { if (src === 'yt') { if (ytOk) ytSeek(ytT() + s); return paint(); } if (!tok) return; await api('POST', '/me/player/' + path); await wait(500); await getState(); });
$('back').onclick = () => step(-30, 'previous');
$('fwd').onclick = () => step(30, 'next');
$('skip').onclick = () => nextUp();
let vt;
$('vol').oninput = e => { const v = +e.target.value; if (src === 'yt') { ytFadeN++; S.ytVol = v; if (ytOk) yt.setVolume(v); save(); } else if (tok) { spFadeN++; if (st?.device) st.device.volume_percent = v; clearTimeout(vt); vt = setTimeout(() => spVol(v).catch(() => say('Cet appareil Spotify ne permet pas de régler le volume.')), 250); } };
let seeking = false;
$('seek').oninput = () => seeking = true;
$('seek').onchange = e => { const r = e.target.value / 1000; seeking = false; mus(async () => { if (src === 'yt') { if (ytOk) ytSeek(ytD() * r); } else if (st?.item) { st.progress_ms = st.item.duration_ms * r; stAt = Date.now(); await api('PUT', '/me/player/seek?position_ms=' + Math.round(st.progress_ms)); } }); };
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
const parse = s => {
  s = s.trim(); let u; try { u = new URL(/^[\w-]+\.[a-z]/i.test(s) ? 'https://' + s : s); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  if (h === 'youtu.be' || h === 'youtube.com') {
    const c = u.pathname.match(/^\/(?:channel\/(UC[\w-]{22})|(@[^/]+))/); if (c && h === 'youtube.com') return { chan: c[1] || decodeURIComponent(c[2]) };
    const id = h === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.match(/^\/(?:live|embed|shorts)\/([\w-]+)/)?.[1];
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    const t = (u.searchParams.get('t') || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    return { k: 'yt', id, n: 'Set YouTube', at: t && t[0] ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) : undefined };
  }
  const m = h === 'open.spotify.com' ? u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(playlist|album|show|artist|track)\/(\w{22})/) : u.protocol === 'spotify:' && u.pathname.match(/^(playlist|album|show|artist|track):(\w{22})$/);
  return m ? { k: 'sp', id: `spotify:${m[1]}:${m[2]}`, n: { playlist: 'Playlist', album: 'Album', show: 'Podcast', artist: 'Artiste', track: 'Titre' }[m[1]] + ' Spotify' } : null;
};
const thumb = i => i?.k === 'yt' ? `https://i.ytimg.com/vi/${i.id}/mqdefault.jpg` : /^https:\/\//.test(i?.img || '') ? i.img : '';
// Une musique lancée entre dans la bibliothèque, pour être retrouvée et reprise
function own(i) { let x = find(i.id); if (!x) { x = { k: i.k, id: i.id, n: i.n, img: i.img, dur: i.dur, ch: i.ch, by: i.by }; S.lib.unshift(x); S.lib.length = Math.min(S.lib.length, 200); save(); } return x; }

function card(i) {
  const src = thumb(i), b = mk('button', { onclick: () => pick(i) }, src ? mk('img', { className: 'art', alt: '', loading: 'lazy', src }) : mk('span', { className: 'art' }), mk('b', { textContent: i.n }));
  if (i.k === 'yt' && i.dur && i.pos > 30) b.append(mk('progress', { max: i.dur, value: i.pos }), mk('small', { textContent: 'Reste ' + human(i.dur - i.pos) }));
  else b.append(mk('small', { textContent: [i.ch?.n || i.by || (i.k === 'yt' ? 'YouTube' : 'Spotify'), i.k === 'yt' && i.dur ? human(i.dur) : ''].filter(Boolean).join(', ') }));
  const acts = mk('div', { className: 'acts' }), act = (t, f, l) => { const x = mk('button', { textContent: t, onclick: f }); x.setAttribute('aria-label', `${l || t} : ${i.n}`); acts.append(x); };
  act('À suivre', () => { S.queue.push({ k: i.k, id: i.id, n: i.n, img: i.img, dur: i.dur, ch: i.ch, by: i.by }); save(); queue(); render(); say('Ajouté à la suite.'); });
  if (i.ch?.id && !S.chans.some(c => c.id === i.ch.id)) act('Suivre la chaîne', () => follow(i.ch));
  if (S.lib.includes(i)) act('Retirer', () => remove(i));
  return mk('div', { className: 'card' + (i.id === S.cur ? ' cur' : '') }, b, ...(isNew(i) ? [mk('span', { className: 'tag', textContent: 'Nouveau' })] : []), acts);
}
// Un set déjà connu garde sa position, avec la date de sortie pour la mention « Nouveau »
const mine2 = i => { const x = find(i.id); if (x && x !== i && i.at) Object.defineProperty(x, 'at', { value: i.at, configurable: true }); return card(x || i); };
let full = false;
function cards() {
  const q = $('omni').value.trim().toLowerCase(), f = parse(q) || found ? '' : q;
  const l = all().filter(i => i.n.toLowerCase().includes(f)).sort((a, b) => (S.at[b.id] || 0) - (S.at[a.id] || 0)), n = full || f ? l.length : 12;
  $('more').hidden = l.length <= n;
  $('cards').replaceChildren(...l.slice(0, n).map(card), ...(l.length ? [] : [mk('p', { className: 'empty', textContent: f ? 'Rien à ce nom chez toi. Appuie sur Entrée pour chercher plus loin.' : 'Cherche un set en haut de la page, ou colle un lien YouTube avec Ctrl+V.' })]));
}
function remove(i, now) {
  const k = S.lib.indexOf(i); if (k < 0) return; S.lib.splice(k, 1); if (S.cur === i.id) S.cur = ''; save(); cards();
  if (!now) { $('undo').textContent = 'Annuler'; say('Retiré.', () => { S.lib.splice(k, 0, i); save(); cards(); }); }
}
const row = (t, f, x, g) => mk('li', {}, mk('button', { textContent: t, onclick: f }), mk('button', { textContent: x, className: 'link', onclick: g }));
function moments() {
  $('mom').hidden = !S.moments.length;
  $('momList').replaceChildren(...S.moments.map(m => row(`${clock(m.t)}  ${m.n}`, () => pick({ k: 'yt', id: m.id, n: m.n }, m.t), 'Retirer', () => { S.moments = S.moments.filter(y => y !== m); save(); moments(); })));
}

/* File d'attente : la suite démarre à la fin du set en cours */
function queue() {
  $('next').hidden = !S.queue.length;
  $('nextList').replaceChildren(...S.queue.map((i, k) => row(i.n + (i.dur ? ', ' + human(i.dur) : ''), () => { S.queue.splice(k, 1); save(); queue(); pick(i); }, 'Retirer', () => { S.queue.splice(k, 1); save(); queue(); render(); })));
}
const take = () => { const i = own(S.queue.shift()); save(); queue(); return i; };
const nextUp = () => { if (S.queue.length) mus(() => playItem(take())); };

/* Recherche : ta bibliothèque pendant que tu tapes, YouTube et Spotify avec Entrée */
let found = null, findN = 0;
function results() {
  $('found').hidden = !found; if (!found) return cards();
  $('foundT').textContent = found.t; $('long').hidden = found.chan || !S.key; $('long').classList.toggle('on', S.long); $('long').setAttribute('aria-pressed', S.long);
  $('foundMsg').textContent = found.msg || ''; $('foundMsg').hidden = !found.msg;
  $('foundAct').replaceChildren(...(found.chan || S.key ? [] : [mk('button', { className: 'solid', textContent: 'Activer la recherche YouTube', onclick: () => $('keyPop').showPopover() }), mk('button', { className: 'ghost', textContent: 'Chercher sur youtube.com', onclick: () => open('https://www.youtube.com/results?search_query=' + encodeURIComponent(found.t), '_blank', 'noopener') })]));
  $('foundYt').replaceChildren(...(found.yt || []).map(mine2));
  $('foundSpT').hidden = !found.sp?.length; $('foundSp').replaceChildren(...(found.sp || []).map(i => card(find(i.id) || i)));
  cards();
}
async function spSearch(q) {
  const j = await api('GET', '/search?' + new URLSearchParams({ q, type: 'track,playlist,album', limit: 5 }));
  const pic = x => x?.find(y => y.width && y.width <= 320)?.url || x?.[0]?.url, by = x => x?.map(a => a.name).join(', ');
  return [...(j.tracks?.items || []).filter(Boolean).map(t => ({ k: 'sp', id: t.uri, n: t.name, by: by(t.artists), img: pic(t.album?.images) })),
    ...(j.playlists?.items || []).filter(Boolean).map(p => ({ k: 'sp', id: p.uri, n: p.name, by: 'Playlist', img: pic(p.images) })),
    ...(j.albums?.items || []).filter(Boolean).map(a => ({ k: 'sp', id: a.uri, n: a.name, by: by(a.artists), img: pic(a.images) }))];
}
async function search(q) {
  const me = ++findN, f = found = { t: q, msg: S.key || tok ? 'Recherche…' : '' }; results(); $('found').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const errs = [], go = async (k, p) => { try { f[k] = await p; } catch (e) { errs.push(e instanceof TypeError ? 'Pas de connexion.' : e.message); } if (me === findN) results(); };
  await Promise.all([S.key && go('yt', ytSearch(q)), tok && go('sp', spSearch(q))]);
  if (me !== findN) return;
  f.msg = errs.join(' ') || (!f.yt?.length && !f.sp?.length && (S.key || tok) ? 'Aucun résultat.' : ''); results();
}
const closeFound = () => { findN++; found = null; $('omni').value = ''; results(); };
$('foundX').onclick = closeFound;
$('long').onclick = () => { S.long = !S.long; save(); search(found.t); };

/* Chaînes suivies */
let feedAt = 0, feedL = [], feedAll = [], feedNext = Date.now() + 600000;
// « Nouveau » : sorti après ta dernière visite de la chaîne, et jamais lancé ici
function isNew(i) { const s = i.at && S.chans.find(c => c.id === i.ch?.id)?.s; return !!s && i.at > s && !S.at[i.id] && okd(i); }
const seen = c => { c.s = new Date().toISOString(); };
function badge() { const n = feedAll.filter(isNew).length; $('news').hidden = !n; $('news').textContent = n > 1 ? `${n} nouveaux sets` : '1 nouveau set'; return n; }
$('news').onclick = () => { findN++; found = { t: 'Nouveaux sets', chan: true, yt: feedAll.filter(isNew) }; results(); $('found').scrollIntoView({ behavior: 'smooth', block: 'start' }); S.chans.forEach(seen); save(); chans(); };
const SUGG = [['UCGBpxWJr9FNOcFYA5GkKrMg', 'Boiler Room'], ['UCPKT_csvP72boVX0XrMtagQ', 'Cercle'], ['UCmfF7JZv26UUKyRedViGIlw', 'HÖR Berlin'], ['UCQdCIrTpkhEH5Z8KPsn7NvQ', 'Mixmag'], ['UCJEKlziKdxoos1qbptjGgLg', 'DJ Mag'], ['UC-smeLB9AnOTeypr1YyjJ3A', 'ARTE Concert'], ['UCsN8M73DMWa8SPp5o_0IAQQ', 'Tomorrowland'], ['UCDHvlud7Hf86FxFsogrBcMg', 'Resident Advisor'], ['UCJOtExbMu0RqIdiE4nMUPxQ', 'The Lot Radio'], ['UCnOxaDXBiBXg9Nn9hKWu6aw', 'Defected']];
let sugAll = false;
function sugg() {
  const l = SUGG.filter(([id]) => !S.chans.some(c => c.id === id)), open = sugAll || S.chans.length < 3;
  $('sug').hidden = !l.length; $('sugT').hidden = !open; $('sugT').textContent = S.chans.length ? 'À suivre aussi' : 'Suis celles que tu aimes : leurs nouveaux sets arrivent ici.';
  $('sugL').replaceChildren(...(open ? l.map(([id, n]) => { const b = mk('button', { className: 'add', textContent: '+ ' + n, onclick: () => follow({ id, n }) }); b.setAttribute('aria-label', 'Suivre ' + n); return b; }) : [mk('button', { className: 'link', textContent: 'Voir d\'autres chaînes', onclick: () => { sugAll = true; sugg(); } })]));
}
function chans() {
  $('chips').replaceChildren(...S.chans.map(c => { const x = mk('button', { textContent: '×', onclick: () => { const k = S.chans.indexOf(c); S.chans.splice(k, 1); feedAt = 0; save(); chans(); feed(); say('Chaîne retirée.', () => { S.chans.splice(k, 0, c); feedAt = 0; save(); chans(); feed(); }); $('undo').textContent = 'Annuler'; } }); x.setAttribute('aria-label', 'Ne plus suivre ' + c.n); return mk('div', { className: 'chip' }, mk('button', { textContent: c.n + (n => n ? ` (${n} nouveau${n > 1 ? 'x' : ''})` : '')(feedAll.filter(i => i.ch.id === c.id && isNew(i)).length), onclick: () => showChan(c) }), x); }));
  $('feed').replaceChildren(...feedL.filter(okd).map(mine2)); badge(); sugg();
}
async function feed() {
  if (!S.chans.length || !S.key || Date.now() - feedAt < 3600000) { if (!S.chans.length) feedL = feedAll = []; $('chanMsg').textContent = S.key || !S.chans.length ? '' : 'Active la recherche YouTube, en bas de page, pour voir leurs derniers sets.'; return chans(); }
  feedAt = Date.now(); S.chans.forEach(c => c.s ??= new Date().toISOString()); save(); $('chanMsg').textContent = feedL.length ? '' : 'Recherche des derniers sets…';
  try {
    const ids = (await Promise.all(S.chans.slice(0, 20).map(c => uploads(c.id, 8).catch(e => { if (/Limite|clé/.test(e.message)) throw e; return []; })))).flat();
    feedAll = (await videos(ids)).filter(v => v.dur >= 1200 && okd(v)).sort((a, b) => b.at.localeCompare(a.at)); feedL = feedAll.slice(0, 10);
    $('chanMsg').textContent = feedL.length ? '' : 'Pas de set de plus de 20 minutes parmi leurs dernières vidéos.';
  } catch (e) { feedAt = 0; $('chanMsg').textContent = e instanceof TypeError ? 'Pas de connexion à YouTube.' : e.message; }
  chans();
}
async function showChan(c) {
  if (!S.key) return $('keyPop').showPopover();
  const me = ++findN, f = found = { t: c.n, chan: true, msg: 'Recherche…' }; results(); $('found').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try { f.yt = await videos(await uploads(c.id, 30)); f.msg = f.yt.length ? '' : 'Aucune vidéo.'; } catch (e) { f.msg = e.message; }
  if (me === findN) { results(); if (f.yt) { seen(c); save(); chans(); } }
}
function follow(c) { if (!S.chans.some(x => x.id === c.id)) S.chans.unshift({ id: c.id, n: c.n, s: new Date().toISOString() }); save(); feedAt = 0; feed(); results(); say(`Tu suis ${c.n}.`); }
async function followLink(c) {
  if (!S.key) { say('Active d\'abord la recherche YouTube pour suivre une chaîne.'); return $('keyPop').showPopover(); }
  try { const x = (await gapi('channels', { part: 'snippet', ...(c[0] === '@' ? { forHandle: c } : { id: c }) })).items?.[0]; if (!x) return say('Chaîne introuvable.'); follow({ id: x.id, n: plain(x.snippet.title) }); } catch (e) { say(e.message); }
}

/* Lancer sans chercher : ambiances, durée, surprise. Les listes sont gardées 7 jours pour économiser les 100 recherches par jour. */
const MOODS = [['Techno', 'techno dj set'], ['Mélodique', 'melodic techno dj set'], ['House', 'house music dj set'], ['Calme', 'downtempo organic house dj set']];
const CK = 'bulle-sets';
async function sets(q, long = true) {
  const c = load(CK) || {}, x = c[q]; if (x && Date.now() - x.at < 604800000) return x.l;
  let l; try { l = (await ytSearch(q, 25, long)).filter(i => i.dur >= (long ? 1500 : 240) && i.dur < 28800); } catch (e) { if (x) return x.l; throw e; }
  const now = load(CK) || {}; for (const k in now) if (Date.now() - now[k].at > 604800000) delete now[k];
  if (l.length) store(CK, { ...now, [q]: { at: Date.now(), l } }); return l;
}
// « Pas pour moi » : le set passe, et ne sera plus jamais proposé
const okd = i => !S.no.includes(i.id);
let lastGo = null;
async function nope() {
  const i = ytItem, at = ytT(), k = S.lib.indexOf(i); if (!i) return;
  S.no.unshift(i.id); S.no.length = Math.min(S.no.length, 1000); if (k >= 0) S.lib.splice(k, 1); if (S.cur === i.id) S.cur = '';
  save(); cards(); chans();
  if (S.queue.length) await playItem(take()); else await (lastGo || surprise)();
  say('Ce set ne te sera plus proposé.', () => { S.no = S.no.filter(x => x !== i.id); if (k >= 0 && !S.lib.includes(i)) S.lib.splice(k, 0, i); save(); cards(); chans(); pick(i, at); });
}
$('nope').onclick = () => go(nope)();
const fresh = l => { const o = l.filter(i => i.id !== ytItem?.id && okd(i)), n = o.filter(i => !S.at[i.id]); return n.length ? n[Math.random() * n.length | 0] : o.sort((a, b) => S.at[a.id] - S.at[b.id])[0]; };
let goBusy = false;
const go = f => async () => { if (goBusy) return; goBusy = true; $('go').setAttribute('aria-busy', true); try { await f(); } catch (e) { say(e instanceof TypeError ? 'Pas de connexion.' : e.message); } goBusy = false; $('go').removeAttribute('aria-busy'); };
async function mood(n, q, why = '') {
  let i, err; if (S.key) try { i = fresh(await sets(q)); } catch (e) { err = e; }
  if (!i && tok) { const l = ((await api('GET', '/search?' + new URLSearchParams({ q: q.replace('dj set', 'mix'), type: 'playlist', limit: 5 }))).playlists?.items || []).filter(Boolean).map(p => ({ k: 'sp', id: p.uri, n: p.name, by: 'Playlist', img: p.images?.[0]?.url })); i = l[Math.random() * l.length | 0]; }
  if (!i) { if (err) throw err; if (!S.key) return $('keyPop').showPopover(); return say('Rien trouvé pour cette ambiance.'); }
  lastGo = () => mood(n, q, why); pick(i); say(why || `${n}. Reclique pour un autre.`);
}
let deep = { k: '', at: 0, l: [] };
async function surprise() {
  if (!S.key || !S.chans.length) { const m = MOODS[Math.random() * MOODS.length | 0]; return mood(m[0], m[1], S.key ? 'Au hasard. Suis des chaînes pour des surprises plus à ton goût.' : 'Au hasard.'); }
  const k = S.chans.map(c => c.id).join();
  if (deep.k !== k || Date.now() - deep.at > 3600000) deep = { k, at: Date.now(), l: (await videos((await Promise.all(S.chans.slice(0, 20).map(c => uploads(c.id, 50).catch(() => [])))).flat())).filter(i => i.dur >= 1200) };
  const i = fresh([...deep.l]); if (!i) { deep.k = ''; return say('Aucun set de plus de 20 minutes chez tes chaînes.'); }
  const old = S.at[i.id]; lastGo = surprise; pick(i); say(old ? `Tu as tout écouté : voici le plus ancien, de ${i.ch.n}.` : `Surprise de ${i.ch.n}. Reclique pour une autre.`);
}
const toMin = s => { const m = /^\s*(\d+)\s*h\s*(\d*)/i.exec(s); return Math.min(480, Math.max(5, m ? m[1] * 60 + (+m[2] || 0) : parseInt(s) || S.have)); };
async function haveTime() {
  const m = toMin($('have').value); $('have').value = m + ' min'; if (state !== 'trip') { S.have = m; save(); }
  if (!S.key) return $('keyPop').showPopover();
  const me = ++findN, f = found = { t: `Des sets d'environ ${human(m * 60)}`, chan: true, msg: 'Recherche…' }; results(); $('found').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const rest = i => (i.dur - (i.pos > 30 ? i.pos : 0)) / 60, gap = i => { const r = rest(i) - m; return r > 0 ? r * 1.5 : -r; };
  const fit = l => [...new Map(l.map(i => [i.id, find(i.id) || i])).values()].filter(i => i.k === 'yt' && i.dur && okd(i) && Math.abs(rest(i) - m) <= Math.max(4, m * .2)).sort((a, b) => gap(a) - gap(b)).slice(0, 12);
  let l = [...S.lib, ...feedAll, ...deep.l, ...Object.values(load(CK) || {}).flatMap(x => x.l)], err;
  try { if (fit(l).length < 12) l.push(...await sets(`dj set ${m} min`, m > 20)); for (const [, q] of MOODS) if (m > 20 && fit(l).length < 6) l.push(...await sets(q)); } catch (e) { err = e; }
  if (me !== findN) return; f.yt = fit(l); f.msg = f.yt.length ? '' : err ? (err instanceof TypeError ? 'Pas de connexion.' : err.message) : 'Aucun set de cette durée. Essaie un peu plus ou un peu moins.'; results();
}
$('moods').append(...MOODS.map(([n, q]) => mk('button', { className: 'ghost', textContent: n, onclick: go(() => mood(n, q)) })), mk('button', { className: 'ghost', textContent: 'Surprends-moi', onclick: go(surprise) }));
$('have').value = S.have + ' min'; $('have').onfocus = e => e.target.select(); $('haveGo').onclick = go(haveTime); $('have').onkeydown = e => { if (e.key === 'Enter') { e.target.blur(); $('haveGo').click(); } };

/* Clé YouTube */
const keyUi = m => { $('keyMsg').textContent = m ?? (S.key ? 'Recherche activée.' : ''); $('keyDel').hidden = !S.key; };
$('site').textContent = location.origin + '/*';
$('keyGo').onclick = async () => {
  const k = $('key').value.trim(); if (!k) return keyUi('Colle d\'abord ta clé.');
  keyUi('Vérification…');
  try { await gapi('videos', { part: 'id', id: 'aqz-KE-bpKQ' }, k); S.key = k; save(); $('key').value = ''; keyUi(); feedAt = 0; feed(); $('keyPop').hidePopover(); say('Recherche YouTube activée.'); if (found) search(found.t); } catch (e) { keyUi(e instanceof TypeError ? 'Pas de connexion à YouTube.' : e.message); }
};
$('key').onkeydown = e => { if (e.key === 'Enter') $('keyGo').click(); };
$('keyDel').onclick = () => { S.key = ''; save(); keyUi('Clé retirée de ce PC.'); results(); };

// Un clic sur une musique suffit : elle démarre, et la session avec
function pick(i, at) {
  i = own(i); if (!okd(i)) { S.no = S.no.filter(x => x !== i.id); save(); }
  if (['idle', 'rest', 'talk', 'meet'].includes(state)) { const back = state === 'talk' || state === 'meet' ? prev : null; run(() => focus({ item: i, at, back })); }
  else { setDur0 = null; mus(() => playItem(i, at)); }
  scrollTo({ top: 0, behavior: 'smooth' });
}
function add(text) {
  const p = parse(text); if (!p) return false;
  $('omni').value = ''; found = null; results();
  if (p.chan) followLink(p.chan); else { const at = p.at; delete p.at; pick(p, at); }
  return true;
}
$('omni').oninput = () => { if (found) { findN++; found = null; results(); } else cards(); };
$('omni').onkeydown = e => { const v = e.target.value.trim(); if (e.key === 'Escape') { closeFound(); e.target.blur(); } else if (e.key === 'Enter' && v && !add(v)) search(v); };
$('more').onclick = () => { full = true; cards(); };
addEventListener('paste', e => { const t = e.clipboardData?.getData('text') || ''; if (/^(task|note|key|have)$/.test(e.target?.id)) return; if (add(t)) e.preventDefault(); else if (e.target?.tagName !== 'INPUT' && t) say('Ce lien n\'est pas un set YouTube ni une musique Spotify.'); });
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
async function trip() { enter('trip'); timer(S.trip); render(); await Promise.all([setAnc(S.mode.trip), mus(ensureMusic)]); if (short()) say(`Tes écouteurs tiendront environ ${human(minsLeft() * 60)}, c'est juste pour ce trajet. Recharge-les un peu avant de partir.`); }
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
const dots = Array.from({ length: 60 }, () => mk('i')); $('dots').append(...dots);
let shown = '';
function render() {
  document.body.dataset.s = state; if (pipW) pipW.document.body.dataset.s = state;
  $('mainTxt').textContent = nap?.wake ? 'Je suis réveillé' : LAB[state]; $('state').textContent = flashed || (state === 'idle' && short() ? `Tes écouteurs tiendront environ ${human(minsLeft() * 60)}. C'est juste pour ton trajet de ${human(S.trip * 60)}.` : TXT[state]); $('talkTxt').textContent = nap?.wake ? 'Réveillé' : { idle: 'Commencer', focus: 'On me parle', trip: 'On me parle', nap: 'Annuler' }[state] || 'Reprendre'; $('talk').setAttribute('aria-label', $('talkTxt').textContent);
  const tripPick = state === 'idle';
  if (shown !== state) {
    shown = state; if (document.activeElement !== $('have')) $('have').value = (state === 'trip' ? Math.max(5, Math.ceil(left() / 60)) : S.have) + ' min'; $('side').replaceChildren(...SIDE[state].map(([n, f]) => mk('button', { className: 'ghost', textContent: n, onclick: f })));
    if (tripPick) { const i = mk('input', { type: 'text', inputMode: 'numeric', value: S.trip + ' min', className: 'ghost mins', onfocus: e => e.target.select(), onchange: e => { S.trip = Math.max(1, Math.min(600, parseInt(e.target.value) || S.trip)); e.target.value = S.trip + ' min'; save(); } }); i.setAttribute('aria-label', 'Durée du trajet'); $('side').append(i); }
  }
  $('durs').hidden = state !== 'idle'; [...$('durs').children].forEach((b, i) => b.classList.toggle('on', DUR[i][1] === S.dur));
  $('note').hidden = !['focus', 'trip'].includes(state);
  $('notes').hidden = !S.notes.length || !['idle', 'rest'].includes(state);
  const y = src === 'yt' && !!ytItem, i = !y && st?.item, last = find(S.cur), art = i ? (i.album?.images || i.images || i.show?.images)?.[0]?.url : thumb(y ? ytItem : last);
  $('dock').dataset.src = y || (!i && last?.k === 'yt') ? 'yt' : 'sp'; if (pipS) pipS.parentNode.dataset.src = $('dock').dataset.src;
  $('here').hidden = !(pipW && y && tv && !tvIn()); $('stage').hidden = !!pipW && !(y && tv && !tvIn());
  if (tv) tv.hidden = !y; $('cover').hidden = y && !!tv && (!pipW || tvIn());
  if (art && $('art').src !== art) $('art').src = art; $('art').hidden = !art; $('hint').hidden = !!art;
  $('tl').hidden = !y; $('title').textContent = (pipW && flashed) || (y ? (pipW && tl[tlNow()]?.n) || ytItem.n : i ? `${i.name}, ${i.artists?.map(a => a.name).join(', ') || i.show?.name || ''}` : last ? 'Reprendre : ' + last.n : '');
  const yy = $('dock').dataset.src === 'yt'; for (const [b, l] of [['back', yy ? 'Reculer de 30 secondes' : 'Titre précédent'], ['fwd', yy ? 'Avancer de 30 secondes' : 'Titre suivant']]) { $(b).title = l; $(b).setAttribute('aria-label', l); }
  $('nope').hidden = !y; $('dev').hidden = !tok || !st?.item || y; $('play').classList.toggle('on', playing()); $('skip').hidden = !S.queue.length;
  if (document.activeElement !== $('vol')) $('vol').value = y || !st?.device ? S.ytVol : st.device.volume_percent ?? 60;
  paint();
}
function paint() {
  if (src === 'yt') tlPaint();
  const l = left(), idle = state === 'idle';
  let t, r;
  if (idle) { t = typeof S.dur === 'number' ? S.dur * 60 : 0; const c = find(S.cur); if (S.dur === 'set') t = c?.k === 'yt' && c.dur ? c.dur - (c.pos || 0) : 0; r = 0; }
  else if (l == null) { t = elapsed(); r = t % 3600 / 3600; }
  else { t = Math.ceil(l); if (state === 'focus' && bySet() && ytD()) { setDur0 ??= l; r = 1 - l / Math.max(setDur0, l); } else r = 1 - l / T.total; }
  const s = idle && !t && S.dur === 'set' ? 'Set' : clock(t);
  $('clock').textContent = s; $('mc').textContent = idle ? '' : s; $('clock').classList.toggle('long', s.length > 5);
  const n = Math.round(r * 60); dots.forEach((d, i) => d.classList.toggle('on', i < n));
  document.title = idle ? ($('news').hidden ? '' : `(${parseInt($('news').textContent)}) `) + 'Bulle' : `${s} ${{ focus: 'Focus', trip: 'Trajet', talk: 'On te parle', meet: 'Réunion', rest: 'Pause', nap: 'Sieste' }[state]}`;
  if (!seeking) { let p = 0; if (src === 'yt') p = ytD() ? ytT() / ytD() : 0; else if (st?.item) p = Math.min(1, (st.progress_ms + (st.is_playing ? Date.now() - stAt : 0)) / st.item.duration_ms); $('seek').value = p * 1000; }
}
$('durs').append(...DUR.map(([n, v]) => mk('button', { textContent: typeof v === 'number' ? n + ' min' : n, onclick: () => { S.dur = v; save(); render(); } })));
let lastPoll = 0, lastBat = 0, lastPos = 0;
function tick() {
  ytSync(); const n = Date.now(), l = left();
  if (T.run && l != null) {
    if (state === 'focus' && l <= 0 && !bySet()) finish();
    else if (state === 'rest' && l <= 0) { chime(); if (S.dur === 'set' && ytDone && !S.queue.length) run(() => { T.run = false; enter('idle'); say('Pause finie. Choisis ton prochain set.'); }); else run(focus); T.run = false; }
    else if (state === 'trip' || state === 'nap') {
      if (!T.said.includes(600) && l <= 600) { T.said.push(600); if (!nap) speak('Arrivée dans 10 minutes'); }
      if (!T.said.includes(300) && l <= 300) { T.said.push(300); setAnc(7); if (!nap) { chime(); speak('Arrivée dans 5 minutes'); say('Arrivée dans 5 minutes. Tu entends autour de toi.'); } }
      if (l <= 0 && !nap) { T.run = false; run(() => { enter('idle'); say('Tu es arrivé.'); }); }
    }
  }
  if (nap) napTick(n);
  tunnel(n);
  if (S.key && S.chans.length && n > feedNext && document.visibilityState === 'visible') { feedNext = n + 600000; feed(); }
  if (ytOn() && ytItem && n - lastPos > 5000) { lastPos = n; if (!ytWant) ytItem.pos = ytT(); save(); }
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
  else if (e.key === '/' && !pipW) { e.preventDefault(); $('omni').focus(); scrollTo({ top: 0 }); } else if (e.key === 'g') $('keep').click(); else if (e.key === 'm') $('pip').click();
}
addEventListener('keydown', keys); $('talk').onclick = main;
// Évite qu'Espace déclenche le bouton une seconde fois au relâchement
const noUp = e => { if (e.code === 'Space' && e.target === $('main')) e.preventDefault(); }; addEventListener('keyup', noUp);

/* ---------- Mini-fenêtre toujours visible ---------- */
let pipW = null, pipS = null;
// Chrome bloque le son d'une mini-fenêtre tant qu'on n'y a pas cliqué : le set continue donc dans l'onglet, et un clic sur l'image amène la vidéo
const tvIn = () => !!pipS && tv?.parentNode === pipS;
const tvHome = () => pipS && pipW.navigator.userActivation?.hasBeenActive ? pipS : $('stage');
if ('documentPictureInPicture' in window) {
  $('pip').hidden = false;
  $('pip').onclick = async () => {
    if (pipW) return pipW.close();
    try {
      const w = pipW = await documentPictureInPicture.requestWindow({ width: 440, height: 360 });
      w.document.documentElement.lang = 'fr'; w.document.title = 'Bulle';
      document.querySelectorAll('link[rel=stylesheet]').forEach(l => w.document.head.append(Object.assign(w.document.createElement('link'), { rel: 'stylesheet', href: l.href })));
      w.document.body.className = 'pip'; pipS = mk('div', { id: 'stage' }, $('cover')); w.document.body.append(mk('div', { id: 'dock' }, pipS, $('info'), $('seek'), $('bar'))); w.addEventListener('keydown', keys); w.addEventListener('keyup', noUp);
      $('pip').textContent = 'Fermer la mini-fenêtre'; $('away').hidden = false; render();
      w.addEventListener('pagehide', () => { const back = tvIn() ? ytCarry() : null; $('stage').prepend($('cover')); $('dock').append($('info'), $('seek'), $('bar')); pipW = pipS = null; back?.(); $('pip').textContent = 'Mini-fenêtre'; $('away').hidden = true; render(); });
    } catch { pipW = null; say('La mini-fenêtre n\'a pas pu s\'ouvrir.'); }
  };
}

/* ---------- Passage d'un PC à l'autre ---------- */
$('share').onclick = async () => {
  const d = { l: S.lib.map(({ k, id, n, pos, dur }) => [k, id, n, Math.round(pos || 0), Math.round(dur || 0)]), m: S.moments.map(m => [m.id, m.n, m.t]), d: S.dur, t: S.trip, c: S.chans.map(c => [c.id, c.n]) };
  try { await navigator.clipboard.writeText(REDIRECT + '#i=' + b64(new TextEncoder().encode(JSON.stringify(d)))); say('Lien copié. Ouvre-le sur ton autre PC pour y retrouver tes sets.'); } catch { say('Copie refusée par le navigateur.'); }
};
function importLink() {
  const h = location.hash; if (!h.startsWith('#i=')) return; history.replaceState(null, '', location.pathname);
  try {
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h.slice(3).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
    const ok = (k, id) => k === 'yt' ? /^[\w-]{11}$/.test(id) : k === 'sp' && /^spotify:(playlist|album|show|artist|track):\w{22}$/.test(id); let c = 0;
    for (const [k, id, n, pos, dur] of d.l || []) { if (!ok(k, id)) continue; const i = S.lib.find(x => x.id === id); if (i) i.pos = +pos || 0; else { S.lib.push({ k, id, n: String(n).slice(0, 200), pos: +pos || 0, dur: +dur || 0 }); c++; } }
    for (const [id, n, t] of d.m || []) if (ok('yt', id) && !S.moments.some(x => x.id === id && x.t === t)) S.moments.push({ id, n: String(n).slice(0, 200), t: +t || 0 });
    for (const [id, n] of d.c || []) if (/^UC[\w-]{22}$/.test(id) && !S.chans.some(x => x.id === id)) S.chans.push({ id, n: String(n).slice(0, 100) });
    if (DUR.some(x => x[1] === d.d)) S.dur = d.d; if (d.t > 0 && d.t <= 600) S.trip = Math.round(d.t);
    save(); say(`${c} musique${c > 1 ? 's' : ''} ajoutée${c > 1 ? 's' : ''} depuis ton autre PC.`);
  } catch { say('Ce lien est incomplet. Copie-le à nouveau.'); }
}

/* ---------- Envoi depuis YouTube ---------- */
// Le favori ouvre un onglet ; si Bulle est déjà ouverte, il lui passe le lien puis se ferme
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('bulle') : null;
$('mark').href = `javascript:(()=>{const v=document.querySelector('video'),u=new URL(location.href);if(v){v.pause();if(v.currentTime>5)u.searchParams.set('t',Math.floor(v.currentTime))}open('${REDIRECT}#v='+encodeURIComponent(u.href))})()`;
$('mark').onclick = e => { e.preventDefault(); say('Glisse ce bouton dans ta barre de favoris, puis clique dessus depuis YouTube.'); };
async function received() {
  if (!location.hash.startsWith('#v=')) return false;
  let v = ''; try { v = decodeURIComponent(location.hash.slice(3)); } catch {} history.replaceState(null, '', location.pathname);
  if (bc) { const got = new Promise(r => { bc.onmessage = e => e.data?.ok && r(true); setTimeout(r, 500, false); }); bc.postMessage({ v }); if (await got) { close(); say('Set envoyé dans ton autre onglet Bulle. Tu peux fermer celui-ci.'); return true; } }
  setTimeout(() => { if (!add(v)) say('Ouvre un set sur YouTube avant de cliquer sur le favori.'); }, 300); return false;
}

// Plusieurs onglets ouverts : chacun reprend ce que l'autre vient d'enregistrer
addEventListener('storage', e => {
  if (e.key === YK) { keyUi(); feedAt = 0; feed(); return results(); }
  if (e.key !== KEY || !e.newValue) return;
  try { const n = JSON.parse(e.newValue); for (const k in S) if (n[k] !== undefined) S[k] = n[k]; } catch { return; }
  if (ytItem) ytItem = find(ytItem.id) || ytItem;
  if (document.activeElement !== $('task')) $('task').value = S.task;
  cards(); queue(); chans(); moments(); notes(); render();
});

/* ---------- Démarrage ---------- */
(async () => {
  importLink(); showEars(); showSp(); cards(); moments(); notes(); queue(); chans(); keyUi(); render();
  if (await received()) return;
  if (bc) bc.onmessage = e => { if (typeof e.data?.v !== 'string') return; bc.postMessage({ ok: 1 }); if (!add(e.data.v)) say('Ce lien n\'est pas un set YouTube.'); };
  feed();
  // Un worker garde le rythme : Chrome ralentit les minuteries des onglets en arrière-plan
  try { const wk = E.wk = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'], { type: 'text/javascript' }))); wk.onmessage = tick; wk.onerror = () => { wk.onerror = null; setInterval(tick, 500); }; } catch { setInterval(tick, 500); }
  await callback(); showSp(); render(); if (tok) lists();
  btAuto(true); addEventListener('focus', btAuto); navigator.serial?.addEventListener?.('connect', btAuto);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
