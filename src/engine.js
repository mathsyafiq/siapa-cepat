// ---------- Enjin permainan (sama untuk semua versi) ----------
const LEAD = 4000;   // kiraan 3-2-1 sebelum soalan keluar (ms)
const SHOW = 7000;   // lama jawapan dipaparkan sebelum soalan seterusnya (ms)

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
// used = kod soalan yang dah keluar, paling lama dulu.
function newGame(code, host, name, grace, max, used) {
  const st = { code: code, h: host, ph: 'lobby', gm: 1, v: 1, r: 0, n: 10, secs: 20, cat: 'Campur', grace: grace, max: max, pl: [], used: used || [], kick: [], qs: [], an: {} };
  addPlayer(st, host, name);
  return st;
}
function addPlayer(st, id, name) {
  if (st.kick.indexOf(id) >= 0) return 'Host telah keluarkan anda daripada sesi ini.';
  if (st.pl.some(p => p.i === id)) return '';
  if (st.pl.length >= st.max) return 'Sesi ini sudah penuh (' + st.max + ' pemain).';
  const base = String(name || 'Pemain').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Pemain';
  let n = base, k = 2;
  while (st.pl.some(p => p.n.toLowerCase() === n.toLowerCase())) n = base.slice(0, 12) + ' ' + k++;
  st.kn = (st.kn || 0) + 1;
  st.pl.push({ i: id, n: n, k: (st.kn - 1) % 6, r: 0, s: 0, c: 0, t: 0 });
  st.v++;
  return '';
}
function pool(st, bank) { return bank.filter(b => st.cat === 'Campur' || b[0] === st.cat); }
// Pilih n soalan: yang belum pernah keluar dulu, kemudian yang paling lama tak keluar.
function pickQs(st, bank, n) {
  const at = {}; st.used.forEach((x, i) => { at[x] = i + 1; });
  const c = pool(st, bank), a = b => at[qid(b[1])] || 0;
  let p = shuffle(c.filter(b => !a(b))).slice(0, n); const need = n - p.length;
  if (need > 0) p = shuffle(p.concat(shuffle(c.filter(a).sort((x, y) => a(x) - a(y)).slice(0, need * 2)).slice(0, need)));
  return p.map(b => { const o = shuffle(b.slice(2, 6).filter(x => x !== '')); return [b[1], o, o.indexOf(b[2])]; });
}
function ask(st, r, now) {
  if (r >= st.qs.length) { st.ph = 'end'; }
  else { st.ph = 'ask'; st.r = r; st.z = (st.z || 0) + 1; st.an = {}; st.win = null; st.at = now + LEAD; const id = qid(st.qs[r][0]); st.used = st.used.filter(x => x !== id).concat(id); }
  st.v++;
}
function reveal(st, now) {
  const k = st.qs[st.r][2]; let win = null;
  st.pl.forEach(p => {
    const a = st.an[p.i];
    if (!a || a.c !== k) return;
    p.c++; p.t += a.ms;
    if (!win || a.ms < st.an[win.i].ms) win = p;
  });
  if (win) win.s++;
  st.win = win ? win.i : null;
  st.ph = 'show'; st.until = now + SHOW; st.v++;
}
// Gerakkan permainan ikut masa. live = senarai id pemain yang masih bersambung.
function tick(st, now, live) {
  if (st.ph === 'ask') {
    const k = st.qs[st.r][2]; let first = Infinity;
    Object.keys(st.an).forEach(i => { if (st.an[i].c === k) first = Math.min(first, st.an[i].at); });
    const on = st.pl.filter(p => live.indexOf(p.i) >= 0);
    const all = on.length > 0 && on.every(p => st.an[p.i]);
    if (all || now >= first + st.grace || now >= st.at + st.secs * 1000 + st.grace) { reveal(st, now); return true; }
  } else if (st.ph === 'show' && now >= st.until) { ask(st, st.r + 1, now); return true; }
  return false;
}
function act(st, id, a, d, now, live, bank) {
  const me = st.pl.find(p => p.i === id), host = id === st.h;
  if (a === 'claim' && me && live.indexOf(st.h) < 0) { st.h = id; st.v++; return ''; }
  if (!me) return '';
  if (a === 'ready' && st.ph === 'lobby') { me.r = d ? 1 : 0; st.v++; }
  else if (a === 'ans' && st.ph === 'ask' && d.r === st.r && !st.an[id] && now >= st.at - 1500) {
    const el = Math.max(0, now - st.at);
    const ms = Math.round(Math.max(150, el - (st.slk || 5000), Math.min(el || 150, Number(d.ms) || el)));
    if (ms <= st.secs * 1000 + 300) { st.an[id] = { c: d.c | 0, ms: ms, at: now }; st.v++; }
  }
  else if (a === 'leave') {
    st.pl = st.pl.filter(p => p.i !== id); delete st.an[id];
    if (host && st.pl.length) st.h = (st.pl.find(p => live.indexOf(p.i) >= 0) || st.pl[0]).i;
    st.v++;
  }
  else if (!host) return '';
  else if (a === 'set' && st.ph === 'lobby') {
    if (d.cat) st.cat = String(d.cat);
    if (d.secs) st.secs = Math.min(60, Math.max(5, d.secs | 0));
    if (d.n) st.n = d.n | 0;
    st.n = Math.min(Math.max(1, st.n), 50, Math.max(1, pool(st, bank).length)); st.v++;
  }
  else if (a === 'start' && st.ph === 'lobby') {
    if (st.pl.some(p => p.i !== st.h && !p.r && live.indexOf(p.i) >= 0)) return 'Masih ada pemain yang belum sedia.';
    const c = pool(st, bank);
    if (!c.length) return 'Tiada soalan dalam kategori ini.';
    st.n = Math.min(st.n, c.length); st.qs = pickQs(st, bank, st.n);
    st.pl.forEach(p => { p.s = p.c = p.t = 0; });
    ask(st, 0, now);
  }
  else if (a === 'next' && st.ph === 'show') ask(st, st.r + 1, now);
  else if (a === 'again') { st.ph = 'lobby'; st.gm++; st.pl.forEach(p => { p.r = 0; }); st.v++; }
  else if (a === 'kick' && d !== st.h) { st.pl = st.pl.filter(p => p.i !== d); st.kick.push(d); st.v++; }
  return '';
}
// Apa yang pemain nampak. Jawapan betul hanya dihantar bila ph = 'show'.
function view(st, now, live, bank) {
  const v = { code: st.code, h: st.h, ph: st.ph, gm: st.gm, v: st.v, z: st.z || 0, r: st.r, n: st.n, secs: st.secs, cat: st.cat };
  v.pl = st.pl.map(p => {
    const o = { i: p.i, n: p.n, k: p.k, on: live.indexOf(p.i) >= 0 ? 1 : 0 }, a = st.an[p.i];
    if (st.ph === 'lobby') o.r = p.i === st.h ? 1 : p.r; else { o.s = p.s; o.c = p.c; o.t = p.t; }
    if (a && st.ph === 'ask') o.a = 1;
    if (a && st.ph === 'show') o.a = [a.c, a.ms];
    return o;
  });
  if (st.kick.length) v.kick = st.kick;
  if (st.ph === 'lobby') { // [kategori, jumlah, belum pernah keluar]
    const m = {}, u = {}; st.used.forEach(x => { u[x] = 1; });
    bank.forEach(b => { const c = m[b[0]] = m[b[0]] || [b[0], 0, 0]; c[1]++; if (!u[qid(b[1])]) c[2]++; }); v.cats = Object.keys(m).map(c => m[c]);
  }
  if (st.ph === 'ask' || st.ph === 'show') { const q = st.qs[st.r]; v.q = q[0]; v.o = q[1]; }
  if (st.ph === 'ask') v.in = st.at - now;
  if (st.ph === 'show') { v.k = st.qs[st.r][2]; v.win = st.win; v.left = st.until - now; }
  return v;
}
