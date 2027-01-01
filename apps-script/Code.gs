/**
 * SIAPA CEPAT — game teka-teki multiplayer (Google Apps Script)
 * © 2026 mathsyafiq.com
 *
 * 1. Buka Google Sheet baru > Extensions > Apps Script.
 * 2. Tampal fail ini dalam Code.gs. Tambah fail HTML bernama Index, tampal Index.html.
 * 3. (Pilihan) Run "sediakanSheet" sekali untuk dapat tab "Soalan" yang boleh diedit.
 * 4. Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone.
 */
const TAB = 'Soalan';
const MAX_PEMAIN = 30;
const TTL = 21600;        // sesi disimpan 6 jam
const HIDUP = 12000;      // pemain dikira terputus selepas 12 saat senyap

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Siapa Cepat')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Run sekali: bina tab "Soalan" dalam Sheet dan isi dengan soalan sedia ada. */
function sediakanSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Skrip ini perlu dibuka dari Google Sheet (Extensions > Apps Script).');
  if (ss.getSheetByName(TAB)) throw new Error('Tab "' + TAB + '" sudah ada.');
  const sh = ss.insertSheet(TAB);
  const rows = [['Kategori', 'Soalan', 'Jawapan betul', 'Salah 1', 'Salah 2', 'Salah 3']].concat(BANK);
  sh.getRange(1, 1, rows.length, 6).setNumberFormat('@').setValues(rows);
  sh.getRange(1, 1, 1, 6).setFontWeight('bold');
  sh.setFrozenRows(1); sh.setColumnWidth(2, 520);
  CacheService.getScriptCache().remove('bank');
}

function ambilBank_() {
  const c = CacheService.getScriptCache(), hit = c.get('bank');
  if (hit) return JSON.parse(hit);
  let b = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss && ss.getSheetByName(TAB);
    if (sh && sh.getLastRow() > 1) {
      b = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues()
        .map(r => r.map(x => String(x).trim()))
        .filter(r => r[1] && r[2] && r[3])
        .map(r => { r[0] = r[0] || 'Umum'; return r; });
    }
  } catch (e) { b = []; }
  if (!b.length) b = BANK;
  try { c.put('bank', JSON.stringify(b), 60); } catch (e) { /* bank terlalu besar untuk cache */ }
  return b;
}

function hidup_(c, st, now) {
  const keys = st.pl.map(p => 'h_' + st.code + '_' + p.i), m = c.getAll(keys);
  return st.pl.filter(p => { const t = m['h_' + st.code + '_' + p.i]; return t && now - Number(t) < HIDUP; }).map(p => p.i);
}

/** Satu pintu untuk semua permintaan dari pelayar. */
function api(q) {
  const c = CacheService.getScriptCache(), now = Date.now();
  const id = String(q.id || '').slice(0, 12);
  let code = String(q.code || '').toUpperCase();
  const load = () => { const s = c.get('g_' + code); return s ? JSON.parse(s) : null; };
  const save = st => c.put('g_' + code, JSON.stringify(st), TTL);
  const beat = () => c.put('h_' + code + '_' + id, String(now), 60);
  const out = (st, err) => ({ now: now, err: err || '', g: st ? view(st, now, hidup_(c, st, now), st.ph === 'lobby' ? ambilBank_() : []) : null });

  if (q.a === 'create') {
    do { code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); } while (c.get('g_' + code));
    const st = newGame(code, id, q.d, 2000, MAX_PEMAIN, (Array.isArray(q.u) ? q.u : []).slice(-1500).map(x => String(x).slice(0, 8)));
    beat(); save(st);
    return Object.assign(out(st), { url: ScriptApp.getService().getUrl() });
  }
  let st = load();
  if (!st) return out(null, 'Sesi ' + code + ' tidak dijumpai. Semak kod dengan host.');
  beat();
  // Tinjauan biasa: baca saja, kunci hanya bila keadaan perlu berubah.
  if (q.a === 'poll' && !tick(st, now, hidup_(c, st, now))) return out(st);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return out(load(), q.a === 'poll' ? '' : 'Pelayan sibuk. Cuba sekali lagi.');
  try {
    st = load();
    const live = hidup_(c, st, now), v0 = st.v; let err = '';
    if (q.a === 'join') err = addPlayer(st, id, q.d);
    else if (q.a !== 'poll') err = act(st, id, q.a, q.d, now, live, ambilBank_());
    tick(st, now, live);
    if (st.v !== v0) save(st);
    const r = out(st, err);
    if (q.a === 'join') r.url = ScriptApp.getService().getUrl();
    return r;
  } finally { lock.releaseLock(); }
}

// Kod pendek bagi setiap soalan, untuk ingat soalan mana yang dah keluar.
function qid(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h.toString(36); }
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

// ---------- Bank soalan sedia ada (dipakai jika tiada tab "Soalan") ----------
// Setiap soalan: [kategori, soalan, jawapan betul, salah 1, salah 2, salah 3]
// Teka emoji: emoji di baris pertama, kemudian \n, kemudian jenisnya.
const BANK = [
['Teka-teki','Makin banyak diambil, makin besar jadinya. Apakah ia?','Lubang','Gunung','Belon','Tabung duit'],
['Teka-teki','Ada gigi, tapi tak pernah menggigit.','Sikat','Sudu','Bantal','Cermin'],
['Teka-teki','Makin kering badan kamu, makin basah dia.','Tuala','Payung','Sabun','Baldi'],
['Teka-teki','Ada leher, tapi tiada kepala.','Botol','Kerusi','Pintu','Bantal'],
['Teka-teki','Ada empat kaki, tapi tak pernah berjalan.','Meja','Kucing','Kura-kura','Kambing'],
['Teka-teki','Ada jarum, tapi tak boleh menjahit.','Jam dinding','Butang','Gunting','Benang'],
['Teka-teki','Dia cuma bersuara bila kamu bersuara dulu.','Gema','Radio','Angin','Bayang-bayang'],
['Teka-teki','Ikut kamu ke mana saja, tapi hilang bila gelap.','Bayang-bayang','Kasut','Telefon','Nama'],
['Teka-teki','Milik kamu, tapi orang lain lebih kerap menggunakannya.','Nama','Telefon','Kasut','Berus gigi'],
['Teka-teki','Boleh keliling dunia, tapi duduk di satu penjuru saja.','Setem','Kapal terbang','Satelit','Bulan'],
['Teka-teki','Badannya penuh lubang, tapi masih boleh simpan air.','Span','Jala','Penapis','Raga'],
['Teka-teki','Sentiasa naik, tak pernah turun.','Umur','Lif','Suhu','Harga minyak'],
['Teka-teki','Kena pecahkan dulu, baru boleh guna.','Telur','Pinggan','Gelas','Cermin'],
['Teka-teki','Ada sungai tapi tiada air, ada bandar tapi tiada rumah.','Peta','Gurun','Bulan','Padang'],
['Teka-teki','Bila disebut namanya, terus dia hilang.','Senyap','Kaca','Belon','Angin'],
['Teka-teki','Buah apa yang paling banyak mata?','Nanas','Durian','Betik','Rambutan'],
['Teka-teki','Masa kecil berbaju, bila besar tak berbaju.','Buluh','Padi','Cendawan','Keladi'],
['Teka-teki','Baling ke atas hijau, jatuh ke bawah merah.','Tembikai','Kelapa','Timun','Betik'],
['Teka-teki','Ada kepala, ada ekor, tapi tiada badan.','Duit syiling','Ular','Cicak','Berudu'],
['Teka-teki','Ibu apa yang tak pernah ada anak?','Ibu jari','Ibu mertua','Ibu kandung','Ibu ayam'],
['Teka-teki','Kapal apa yang tak pandai belayar di laut?','Kapal terbang','Kapal layar','Kapal selam','Kapal dagang'],
['Teka-teki','Kuda apa yang tak makan rumput?','Kuda laut','Kuda padi','Kuda belang','Kuda liar'],
['Teka-teki','Batu apa yang hilang bila dijemur?','Batu ais','Batu kapur','Batu bata','Batu sungai'],
['Teka-teki','Makin banyak dia, makin sikit kamu nampak.','Kegelapan','Cahaya','Tingkap','Cermin mata'],
['Teka-teki','Makan tak pernah kenyang, minum air terus mati.','Api','Ikan','Unta','Pokok'],
['Teka-teki','Banyak kekunci, tapi satu pintu pun tak boleh dibuka.','Piano','Gitar','Mangga pintu','Peti besi'],
['Teka-teki','Boleh bercerita, tapi tak bermulut. Berhelai-helai, tapi bukan daun.','Buku','Radio','Televisyen','Burung kakak tua'],
['Teka-teki','Apa yang naik bila hujan turun?','Payung','Layang-layang','Matahari','Debu'],
['Teka-teki','Kita beli untuk makan, tapi kita tak pernah makan dia.','Pinggan','Nasi','Roti','Gula'],
['Teka-teki','Sentiasa akan datang, tapi tak pernah sampai.','Esok','Semalam','Hujan','Posmen'],
['Teka-teki','Makin diasah, makin pendek.','Pensel','Pisau','Parang','Gunting'],
['Teka-teki','Boleh penuhkan satu bilik, tapi langsung tak makan ruang.','Cahaya','Air','Pasir','Perabot'],
['Teka-teki','Bertopi tapi tiada kepala, berkaki satu tapi tak berkasut.','Cendawan','Tiang','Kerusi','Botol'],
['Teka-teki','Tiada sayap tapi terbang, tiada mata tapi menangis.','Awan','Burung','Layang-layang','Kapal terbang'],
['Teka-teki','Apa yang ada di hujung LANGIT dan di hujung LAUT?','Huruf T','Awan','Matahari','Burung'],
['Teka-teki','Perkataan apa yang sentiasa dieja SALAH?','Salah','Kamus','Betul','Ejaan'],
['Teka-teki','Ayam jantan bertelur atas bumbung. Telurnya bergolek ke mana?','Ayam jantan tak bertelur','Ke kiri','Ke kanan','Terus ke bawah'],
['Teka-teki','Dua beradik, seorang di kiri, seorang di kanan. Tak pernah nampak satu sama lain.','Telinga','Kasut','Tangan','Kaki'],
['Teka-teki','Hitam masa dibeli, merah masa diguna, kelabu masa dibuang.','Arang','Lilin','Dakwat','Mancis'],
['Teka-teki','Makin banyak mencuci, makin kotor dia.','Air','Baju','Pinggan','Kereta'],
['Teka-teki','Tak berkaki tapi sampai ke mana-mana, tak bermulut tapi bawa berita.','Surat','Burung','Posmen','Kereta'],
['Teka-teki','Bila kamu kongsi dia dengan orang, terus dia tiada.','Rahsia','Duit','Gambar','Lagu'],
['Teka-teki','Apa yang boleh patah walaupun tak pernah disentuh?','Hati','Ranting','Pensel','Kerusi'],
['Teka-teki','Duduk diam di dinding, tapi tahu semua tarikh.','Kalendar','Cermin','Gambar','Cicak'],
['Teka-teki','Sebesar gajah, tapi langsung tak berat.','Bayang-bayang gajah','Anak gajah','Belalai gajah','Patung gajah'],
['Teka-teki','Bulan apa yang tak boleh dilihat di langit?','Bulan Januari','Bulan sabit','Bulan purnama','Bulan separuh'],
['Teka-teki','Pokok apa yang tiada akar dan tiada daun?','Pokok soalan','Pokok kelapa','Pokok pisang','Pokok kaktus'],
['Teka-teki','Mata apa yang tak boleh melihat?','Mata pelajaran','Mata helang','Mata kucing','Mata burung'],
['Teka-teki','Kaki apa yang tak pernah berjalan?','Kaki bukit','Kaki katak','Kaki kuda','Kaki itik'],
['Teka-teki','Anak apa yang tiada ibu dan tiada bapa?','Anak tangga','Anak kucing','Anak ayam','Anak itik'],
['Teka-teki','Kepala apa yang tiada otak?','Kepala paip','Kepala ikan','Kepala ayam','Kepala kambing'],
['Teka-teki','Lidah apa yang tak boleh merasa?','Lidah buaya','Lidah kucing','Lidah lembu','Lidah cicak'],
['Logik','Berapa bulan dalam setahun yang ada 28 hari?','Semua 12 bulan','1 bulan','2 bulan','4 bulan'],
['Logik','Bapa Ali ada tiga anak: Along, Angah dan…?','Ali','Ucu','Alang','Adik'],
['Logik','Mana lebih berat: 1 kg kapas atau 1 kg besi?','Sama berat','Besi','Kapas','Ikut saiz'],
['Logik','Dalam perlumbaan, kamu potong orang nombor 2. Sekarang kamu nombor berapa?','Nombor 2','Nombor 1','Nombor 3','Nombor 4'],
['Logik','Berapa kali kamu boleh tolak 5 daripada 25?','Sekali saja, lepas itu jadi 20','5 kali','4 kali','25 kali'],
['Logik','Ada 5 biji epal, kamu ambil 3. Berapa epal kamu ada?','3','2','5','8'],
['Logik','5 mesin siapkan 5 baju dalam 5 minit. 100 mesin siapkan 100 baju dalam…?','5 minit','100 minit','20 minit','1 minit'],
['Logik','Raket dan bola berharga RM11. Raket lebih mahal RM10 daripada bola. Berapa harga bola?','RM0.50','RM1.00','RM1.50','RM10.00'],
['Logik','Perigi 10 m. Siput naik 3 m waktu siang, gelongsor 2 m waktu malam. Sampai atas pada hari ke…?','8','10','9','7'],
['Logik','Teratai di kolam berganda dua setiap hari dan penuh pada hari ke-30. Bila kolam separuh penuh?','Hari ke-29','Hari ke-15','Hari ke-28','Hari ke-20'],
['Logik','Nombor seterusnya: 1, 1, 2, 3, 5, 8, …','13','11','12','10'],
['Logik','Grid 2 × 2 ada berapa segi empat sama semuanya?','5','4','6','8'],
['Logik','Dari 1 hingga 100, berapa kali digit 9 ditulis?','20','10','11','19'],
['Logik','Puan Siti ada 4 anak lelaki. Setiap seorang ada seorang adik perempuan yang sama. Berapa jumlah anaknya?','5','8','4','6'],
['Logik','Kalau lusa hari Jumaat, hari ini hari apa?','Rabu','Khamis','Selasa','Isnin'],
['Logik','Doktor beri 3 biji ubat, makan sebiji setiap setengah jam. Berapa lama dari ubat pertama hingga terakhir?','1 jam','1 jam 30 minit','2 jam','3 jam'],
['Logik','Bilik gelap: ada lilin, pelita dan dapur gas, tapi mancis cuma sebatang. Mana dinyalakan dulu?','Mancis','Lilin','Pelita','Dapur gas'],
['Logik','30 dibahagi dengan setengah, kemudian tambah 10. Berapa?','70','25','40','50'],
['Logik','Pukul 3:30, berapa darjah antara jarum jam dengan jarum minit?','75°','90°','60°','105°'],
['Logik','Tiga potongan lurus pada sebiji piza rata. Paling banyak dapat berapa keping?','7','6','8','5'],
['Logik','6 orang bersalaman, setiap pasangan sekali saja. Berapa jumlah salam?','15','30','36','12'],
['Logik','“Saya anak tunggal. Bapa lelaki dalam gambar ini ialah anak kepada bapa saya.” Siapa dalam gambar?','Anak lelakinya','Dirinya sendiri','Bapanya','Sepupunya'],
['Logik','Di mana 11 + 2 = 1?','Pada muka jam','Pada kalendar','Pada kalkulator','Pada pembaris'],
['Logik','Dua bapa dan dua anak lelaki dapat 3 ekor ikan, tapi setiap orang dapat seekor. Macam mana?','Mereka datuk, bapa dan anak','Seekor terlepas','Seorang tak memancing','Seekor dikongsi dua'],
['Logik','Kereta api elektrik menuju utara, angin bertiup ke selatan. Asapnya ke mana?','Tiada asap','Utara','Selatan','Ke atas'],
['Logik','Berapa banyak tanah dalam lubang berukuran 2 m × 2 m × 2 m?','Tiada langsung','8 m³','4 m³','6 m³'],
['Logik','Berapa bulan dalam setahun yang ada 31 hari?','7','6','5','8'],
['Logik','Nombor seterusnya: 2, 6, 12, 20, 30, …','42','40','36','44'],
['Logik','Huruf seterusnya: I, S, R, K, J, S, …','A','I','M','R'],
['Logik','Huruf seterusnya: J, F, M, A, M, J, J, …','O','A','S','D'],
['Logik','Ali lebih tinggi daripada Abu. Abu lebih tinggi daripada Chong. Siapa paling rendah?','Chong','Ali','Abu','Tak dapat ditentukan'],
['Logik','Dalam laci ada stoking merah dan biru bercampur. Dalam gelap, paling sedikit berapa perlu diambil supaya pasti dapat sepasang sewarna?','3','2','4','6'],
['Logik','Loceng berbunyi 3 kali dalam masa 4 saat. Kalau 6 kali, berapa saat?','10 saat','8 saat','12 saat','6 saat'],
['Logik','Kayu 5 meter dipotong kepada 5 bahagian sama panjang. Berapa kali perlu potong?','4 kali','5 kali','6 kali','3 kali'],
['Logik','Umur Ali 6 tahun, adiknya separuh umur dia. Bila Ali 30 tahun, umur adiknya?','27 tahun','15 tahun','24 tahun','33 tahun'],
['Logik','Hari ini Ahad. Semalam kepada esok ialah hari apa?','Ahad','Sabtu','Isnin','Jumaat'],
['Logik','Ada 10 ekor burung atas pokok. Mercun meletup di bawahnya. Berapa ekor tinggal atas pokok?','Tiada, semua terbang lari','10','9','5'],
['Logik','Bas kosong. Naik 7 orang, turun 3, naik 4, turun 2. Berapa penumpang sekarang?','6','8','5','7'],
['Matematik','7 × 8 = ?','56','54','58','63'],
['Matematik','12 × 12 = ?','144','124','142','132'],
['Matematik','15% daripada 200 ialah?','30','15','25','35'],
['Matematik','Punca kuasa dua bagi 169?','13','12','14','17'],
['Matematik','2 + 3 × 4 = ?','14','20','24','11'],
['Matematik','Satu perempat daripada 60?','15','12','20','30'],
['Matematik','Berapa sisi ada pada heksagon?','6','5','7','8'],
['Matematik','Jumlah sudut dalam sebuah segi tiga?','180°','90°','270°','360°'],
['Matematik','2¹⁰ = ?','1024','512','1000','2048'],
['Matematik','0.25 sama dengan pecahan mana?','1/4','1/2','2/5','1/5'],
['Matematik','Antara ini, mana satu nombor perdana?','29','21','27','33'],
['Matematik','Nombor perdana yang paling kecil?','2','1','3','0'],
['Matematik','−7 + 12 = ?','5','−5','19','−19'],
['Matematik','(−3) × (−6) = ?','18','−18','9','−9'],
['Matematik','Kalau 3x = 27, x ialah?','9','24','30','81'],
['Matematik','Kalau 2x + 5 = 17, x ialah?','6','11','7','12'],
['Matematik','1/2 + 1/4 = ?','3/4','2/6','1/6','1/8'],
['Matematik','Luas segi empat tepat 8 cm × 5 cm?','40 cm²','26 cm²','13 cm²','45 cm²'],
['Matematik','Perimeter segi empat sama dengan sisi 9 cm?','36 cm','81 cm','18 cm','27 cm'],
['Matematik','Baju RM80 dapat diskaun 25%. Berapa harga baru?','RM60','RM55','RM20','RM65'],
['Matematik','1 jam 45 minit sama dengan berapa minit?','105','145','95','115'],
['Matematik','Faktor sepunya terbesar bagi 12 dan 18?','6','3','2','36'],
['Matematik','Gandaan sepunya terkecil bagi 4 dan 6?','12','24','2','10'],
['Matematik','Purata bagi 4, 8 dan 12?','8','6','24','10'],
['Matematik','5! (5 faktorial) = ?','120','25','20','60'],
['Matematik','Nilai π betul kepada dua tempat perpuluhan?','3.14','3.12','3.41','3.16'],
['Matematik','1 + 2 + 3 + … + 10 = ?','55','45','50','60'],
['Matematik','1000 − 387 = ?','613','623','713','617'],
['Matematik','99 × 5 = ?','495','485','500','455'],
['Matematik','Segi tiga tegak dengan dua sisi tegak 3 cm dan 4 cm. Berapa hipotenusnya?','5 cm','6 cm','7 cm','12 cm'],
['Matematik','Berapa bucu ada pada sebuah kubus?','8','6','12','4'],
['Matematik','Baling sebiji dadu adil. Kebarangkalian dapat nombor genap?','1/2','1/3','1/6','2/3'],
['Matematik','10⁰ = ?','1','0','10','100'],
['Matematik','XIV dalam nombor biasa ialah?','14','16','9','15'],
['Matematik','Kereta bergerak 80 km/j selama 2.5 jam. Berapa jauh?','200 km','160 km','180 km','250 km'],
['Pengetahuan am','Ibu negara Australia?','Canberra','Sydney','Melbourne','Perth'],
['Pengetahuan am','Ibu negara Turki?','Ankara','Istanbul','Izmir','Antalya'],
['Pengetahuan am','Ibu negara Kanada?','Ottawa','Toronto','Vancouver','Montreal'],
['Pengetahuan am','Ibu negara Brazil?','Brasilia','Rio de Janeiro','São Paulo','Salvador'],
['Pengetahuan am','Ibu negara New Zealand?','Wellington','Auckland','Christchurch','Queenstown'],
['Pengetahuan am','Ibu negara Vietnam?','Hanoi','Ho Chi Minh City','Da Nang','Hue'],
['Pengetahuan am','Negara paling luas di dunia?','Rusia','China','Kanada','Amerika Syarikat'],
['Pengetahuan am','Negara paling kecil di dunia?','Vatican City','Monaco','Singapura','Maldives'],
['Pengetahuan am','Lautan paling besar di dunia?','Lautan Pasifik','Lautan Atlantik','Lautan Hindi','Lautan Artik'],
['Pengetahuan am','Gunung paling tinggi di dunia dari aras laut?','Everest','K2','Kilimanjaro','Fuji'],
['Pengetahuan am','Gurun panas paling besar di dunia?','Sahara','Gobi','Kalahari','Gurun Arab'],
['Pengetahuan am','Piramid Giza terletak di negara mana?','Mesir','Mexico','Sudan','Iraq'],
['Pengetahuan am','Taj Mahal terletak di negara mana?','India','Pakistan','Iran','Bangladesh'],
['Pengetahuan am','Machu Picchu terletak di negara mana?','Peru','Mexico','Chile','Brazil'],
['Pengetahuan am','Menara Condong Pisa terletak di negara mana?','Itali','Sepanyol','Perancis','Greece'],
['Pengetahuan am','Negara mana yang bentuknya macam kasut but?','Itali','Jepun','Norway','Chile'],
['Pengetahuan am','Bendera negara mana ada daun maple?','Kanada','Switzerland','Lubnan','Austria'],
['Pengetahuan am','Patung Liberty terletak di bandar mana?','New York','Washington','Los Angeles','Boston'],
['Pengetahuan am','Sungai Thames mengalir melalui bandar mana?','London','Paris','Berlin','Rom'],
['Pengetahuan am','Kanggaru berasal dari negara mana?','Australia','Afrika Selatan','India','Brazil'],
['Pengetahuan am','Siapa melukis Mona Lisa?','Leonardo da Vinci','Michelangelo','Vincent van Gogh','Pablo Picasso'],
['Pengetahuan am','Orang pertama menjejakkan kaki di Bulan?','Neil Armstrong','Buzz Aldrin','Yuri Gagarin','Michael Collins'],
['Pengetahuan am','Manusia pertama ke angkasa lepas?','Yuri Gagarin','Neil Armstrong','Alan Shepard','John Glenn'],
['Pengetahuan am','Siapa mencipta World Wide Web?','Tim Berners-Lee','Bill Gates','Steve Jobs','Mark Zuckerberg'],
['Pengetahuan am','Mata wang Jepun?','Yen','Yuan','Won','Baht'],
['Pengetahuan am','Mata wang Korea Selatan?','Won','Yen','Dong','Yuan'],
['Pengetahuan am','Mata wang Thailand?','Baht','Dong','Kyat','Kip'],
['Pengetahuan am','Bahasa rasmi Brazil?','Portugis','Sepanyol','Inggeris','Perancis'],
['Pengetahuan am','Berapa gelang ada pada lambang Olimpik?','5','4','6','7'],
['Pengetahuan am','Berapa pemain satu pasukan bola sepak di atas padang?','11','10','12','9'],
['Pengetahuan am','Berapa pemain satu pasukan bola jaring dalam gelanggang?','7','6','5','8'],
['Pengetahuan am','Perlawanan bola sepak biasa berapa minit, tak kira masa tambahan?','90 minit','80 minit','100 minit','60 minit'],
['Pengetahuan am','Berapa buah catur setiap pemain pada permulaan permainan?','16','8','12','32'],
['Pengetahuan am','Berapa petak ada pada papan catur?','64','32','81','100'],
['Pengetahuan am','Piano biasa ada berapa kekunci?','88','78','96','100'],
['Pengetahuan am','Gitar biasa ada berapa tali?','6','4','5','8'],
['Pengetahuan am','Pelangi biasanya dikira ada berapa warna?','7','5','6','8'],
['Pengetahuan am','Campur cat kuning dengan cat biru jadi warna apa?','Hijau','Ungu','Oren','Coklat'],
['Pengetahuan am','Campur cat merah dengan cat biru jadi warna apa?','Ungu','Hijau','Oren','Kelabu'],
['Pengetahuan am','Berapa hari dalam tahun lompat?','366','365','364','367'],
['Pengetahuan am','QR dalam “kod QR” singkatan bagi apa?','Quick Response','Quality Record','Quick Read','Quiz Reader'],
['Pengetahuan am','Kimchi makanan tradisional negara mana?','Korea','Jepun','Vietnam','Thailand'],
['Pengetahuan am','Huruf pertama dalam abjad Yunani?','Alfa','Beta','Gamma','Omega'],
['Pengetahuan am','Kapal Titanic tenggelam pada tahun berapa?','1912','1905','1920','1931'],
['Malaysia','Gunung paling tinggi di Malaysia?','Gunung Kinabalu','Gunung Tahan','Gunung Ledang','Gunung Mulu'],
['Malaysia','Negeri paling luas di Malaysia?','Sarawak','Sabah','Pahang','Johor'],
['Malaysia','Negeri paling kecil di Malaysia?','Perlis','Melaka','Pulau Pinang','Selangor'],
['Malaysia','Sungai paling panjang di Malaysia?','Sungai Rajang','Sungai Pahang','Sungai Perak','Sungai Kinabatangan'],
['Malaysia','Sungai paling panjang di Semenanjung Malaysia?','Sungai Pahang','Sungai Perak','Sungai Kelantan','Sungai Muar'],
['Malaysia','Bunga kebangsaan Malaysia?','Bunga raya','Bunga melur','Bunga orkid','Bunga teratai'],
['Malaysia','Tarikh kemerdekaan Tanah Melayu?','31 Ogos 1957','16 September 1963','31 Ogos 1963','1 Februari 1948'],
['Malaysia','Hari Malaysia disambut pada tarikh apa?','16 September','31 Ogos','1 Mei','1 Februari'],
['Malaysia','Perdana Menteri Malaysia yang pertama?','Tunku Abdul Rahman','Tun Abdul Razak','Tun Hussein Onn','Tun Dr Mahathir'],
['Malaysia','Malaysia ada berapa negeri?','13','14','11','16'],
['Malaysia','Jalur Gemilang ada berapa jalur?','14','13','11','16'],
['Malaysia','Berapa prinsip dalam Rukun Negara?','5','4','6','7'],
['Malaysia','Ibu negeri Sabah?','Kota Kinabalu','Sandakan','Tawau','Kuching'],
['Malaysia','Ibu negeri Pahang?','Kuantan','Temerloh','Pekan','Bentong'],
['Malaysia','Ibu negeri Perak?','Ipoh','Taiping','Lumut','Teluk Intan'],
['Malaysia','Ibu negeri Kedah?','Alor Setar','Sungai Petani','Kulim','Kuah'],
['Malaysia','Ibu negeri Negeri Sembilan?','Seremban','Port Dickson','Nilai','Kuala Pilah'],
['Malaysia','Ibu negeri Johor?','Johor Bahru','Muar','Batu Pahat','Kluang'],
['Malaysia','Ibu negeri Terengganu?','Kuala Terengganu','Dungun','Kemaman','Kota Bharu'],
['Malaysia','Ibu negeri Perlis?','Kangar','Arau','Padang Besar','Alor Setar'],
['Malaysia','Negeri mana digelar “Jelapang Padi”?','Kedah','Selangor','Perak','Kelantan'],
['Malaysia','Negeri mana digelar “Negeri Cik Siti Wan Kembang”?','Kelantan','Terengganu','Pahang','Perlis'],
['Malaysia','Negeri mana digelar “Bumi Kenyalang”?','Sarawak','Sabah','Johor','Kelantan'],
['Malaysia','Negeri mana digelar “Negeri di Bawah Bayu”?','Sabah','Sarawak','Terengganu','Melaka'],
['Malaysia','Lagenda Mahsuri berasal dari pulau mana?','Pulau Langkawi','Pulau Tioman','Pulau Pangkor','Pulau Redang'],
['Malaysia','Bangunan paling tinggi di Malaysia?','Merdeka 118','Menara Berkembar Petronas','The Exchange 106','Menara Kuala Lumpur'],
['Malaysia','Menara Berkembar Petronas ada berapa tingkat?','88','99','77','118'],
['Malaysia','Pusat pentadbiran Kerajaan Persekutuan?','Putrajaya','Cyberjaya','Shah Alam','Petaling Jaya'],
['Malaysia','Siapa membina kota A Famosa di Melaka?','Portugis','Belanda','British','Jepun'],
['Malaysia','Kereta nasional Malaysia yang pertama?','Proton Saga','Perodua Kancil','Proton Wira','Perodua Kelisa'],
['Malaysia','Gua Niah terletak di negeri mana?','Sarawak','Sabah','Kelantan','Perak'],
['Malaysia','Angkasawan Malaysia yang pertama?','Dr Sheikh Muszaphar Shukor','Datuk Azhar Mansor','Datuk Malik Mydin','Datuk Lee Chong Wei'],
['Sains','Planet paling dekat dengan Matahari?','Utarid','Zuhrah','Marikh','Bumi'],
['Sains','Planet paling besar dalam Sistem Suria?','Musytari','Zuhal','Uranus','Neptun'],
['Sains','Planet mana digelar Planet Merah?','Marikh','Zuhrah','Utarid','Musytari'],
['Sains','Berapa planet ada dalam Sistem Suria?','8','7','9','10'],
['Sains','Bintang paling dekat dengan Bumi?','Matahari','Bulan','Zuhrah','Sirius'],
['Sains','Gas yang tumbuhan serap untuk fotosintesis?','Karbon dioksida','Oksigen','Nitrogen','Hidrogen'],
['Sains','Gas paling banyak dalam udara?','Nitrogen','Oksigen','Karbon dioksida','Argon'],
['Sains','Simbol kimia bagi emas?','Au','Ag','Em','Fe'],
['Sains','Simbol kimia bagi natrium?','Na','N','Nt','S'],
['Sains','Takat didih air pada aras laut?','100 °C','90 °C','120 °C','80 °C'],
['Sains','Bahan semula jadi yang terkenal paling keras?','Berlian','Besi','Emas','Granit'],
['Sains','Logam mana cecair pada suhu bilik?','Raksa','Plumbum','Timah','Aluminium'],
['Sains','Organ paling besar pada tubuh manusia?','Kulit','Hati','Paru-paru','Otak'],
['Sains','Tubuh orang dewasa biasanya ada berapa tulang?','206','106','260','300'],
['Sains','Jantung manusia ada berapa ruang?','4','2','3','6'],
['Sains','Haiwan paling besar di dunia?','Paus biru','Gajah Afrika','Jerung paus','Zirafah'],
['Sains','Haiwan darat paling pantas?','Citah','Singa','Kuda','Rusa'],
['Sains','Satu-satunya mamalia yang betul-betul boleh terbang?','Kelawar','Tupai terbang','Burung hantu','Kubung'],
['Sains','Labah-labah ada berapa kaki?','8','6','10','12'],
['Sains','Serangga ada berapa kaki?','6','8','4','10'],
['Sains','Sotong kurita ada berapa jantung?','3','1','2','8'],
['Sains','Burung paling besar di dunia?','Burung unta','Helang','Kasuari','Merak'],
['Sains','Kulit kita hasilkan vitamin apa bila kena cahaya matahari?','Vitamin D','Vitamin A','Vitamin B12','Vitamin C'],
['Sains','Alat untuk mengukur suhu?','Termometer','Barometer','Altimeter','Speedometer'],
['Sains','Alat untuk mengesan gempa bumi?','Seismometer','Barometer','Altimeter','Termometer'],
['Sains','Unit bagi daya?','Newton','Joule','Watt','Volt'],
['Sains','Unit bagi arus elektrik?','Ampere','Volt','Ohm','Watt'],
['Sains','Cahaya Matahari ambil masa berapa lama untuk sampai ke Bumi?','Kira-kira 8 minit','Kira-kira 8 saat','Kira-kira 8 jam','Kira-kira 8 hari'],
['Sains','Siapa terkenal dengan hukum graviti dan kisah epal jatuh?','Isaac Newton','Albert Einstein','Galileo Galilei','Nikola Tesla'],
['Sains','Bunyi tak boleh bergerak melalui apa?','Vakum','Air','Besi','Udara'],
['Sains','Proses air bertukar menjadi wap?','Penyejatan','Kondensasi','Pembekuan','Peleburan'],
['Sains','Bahagian sel tumbuhan tempat fotosintesis berlaku?','Kloroplas','Nukleus','Mitokondria','Vakuol'],
['Sains','Apa yang menyebabkan air laut pasang dan surut?','Tarikan graviti Bulan','Tiupan angin','Gempa bumi','Hujan lebat'],
['Teka emoji','🚗 🔥\nTeka kenderaan','Kereta api','Kereta sorong','Kereta lembu','Motosikal'],
['Teka emoji','🚢 🕊️\nTeka kenderaan','Kapal terbang','Kapal layar','Kapal selam','Helikopter'],
['Teka emoji','🌞 🌸\nTeka bunga','Bunga matahari','Bunga raya','Bunga ros','Bunga melur'],
['Teka emoji','⚽ 🦵\nTeka sukan','Bola sepak','Bola tampar','Bola jaring','Bola baling'],
['Teka emoji','⚽ 🧺\nTeka sukan','Bola keranjang','Bola sepak','Bola tampar','Bola lisut'],
['Teka emoji','👆 🍬\nTeka anggota badan','Jari manis','Jari telunjuk','Jari hantu','Jari kelengkeng'],
['Teka emoji','👩 👆\nTeka anggota badan','Ibu jari','Jari manis','Ibu kaki','Buku lali'],
['Teka emoji','🐴 🌊\nTeka haiwan','Kuda laut','Kuda belang','Anjing laut','Ikan paus'],
['Teka emoji','🐶 🌊\nTeka haiwan','Anjing laut','Singa laut','Kuda laut','Ikan lumba-lumba'],
['Teka emoji','🦁 🌊\nTeka haiwan','Singa laut','Anjing laut','Kuda laut','Gajah laut'],
['Teka emoji','🥛 ☕\nTeka minuman','Kopi susu','Kopi O','Milo ais','Sirap bandung'],
['Teka emoji','🧊 🍵\nTeka minuman','Teh ais','Teh tarik','Teh halia','Air kelapa'],
['Teka emoji','🍚 🥥 🥜 🌶️ 🥚\nTeka makanan','Nasi lemak','Nasi ayam','Nasi kerabu','Nasi goreng'],
['Teka emoji','🍚 🐔\nTeka makanan','Nasi ayam','Nasi lemak','Nasi dagang','Nasi himpit'],
['Teka emoji','🐟 🔥\nTeka makanan','Ikan bakar','Ikan masin','Ikan bilis','Asam pedas'],
['Teka emoji','🍌 🍳\nTeka makanan','Pisang goreng','Lempeng pisang','Pengat pisang','Kerepek ubi'],
['Teka emoji','🍞 🥚\nTeka makanan','Roti telur','Roti canai','Roti jala','Murtabak'],
['Teka emoji','📖 🐛\nTeka simpulan bahasa','Ulat buku','Kaki bangku','Kaki ayam','Buku lali'],
['Teka emoji','🐊 😭\nTeka simpulan bahasa','Air mata buaya','Mulut murai','Lidah bercabang','Mandi kerbau'],
['Teka emoji','🐃 🛁\nTeka simpulan bahasa','Mandi kerbau','Lembu kenyang','Air mata buaya','Tidur ayam'],
['Teka emoji','🐔 😴\nTeka simpulan bahasa','Tidur ayam','Kaki ayam','Cakar ayam','Mati kutu'],
['Teka emoji','🍬 🐜\nTeka peribahasa','Ada gula, ada semut','Ada ubi, ada batas','Bagai semut dengan gula-gula','Sikit-sikit jadi bukit'],
['Teka emoji','🐸 🥥\nTeka peribahasa','Katak di bawah tempurung','Melepaskan batuk di tangga','Seperti cacing kepanasan','Bagai kacang lupakan kulit'],
['Teka emoji','🦆 ⚡\nTeka peribahasa','Bagai itik mendengar guntur','Seperti ayam dengan itik','Bagai itik pulang petang','Seperti cacing kepanasan'],
['Teka emoji','🦉 🌕\nTeka peribahasa','Bagai pungguk rindukan bulan','Bagai bulan dipagar bintang','Seperti burung dalam sangkar','Seperti katak di bawah tempurung'],
['Teka emoji','🐱 🏙️\nTeka bandar di Malaysia','Kuching','Kuantan','Kangar','Klang'],
['Teka emoji','🌉 🏝️\nTeka negeri','Pulau Pinang','Melaka','Perlis','Selangor'],
['Teka emoji','🍓 🍵 ⛰️\nTeka tempat','Cameron Highlands','Port Dickson','Putrajaya','Pulau Langkawi'],
['Teka emoji','🦅 🏝️\nTeka pulau','Pulau Langkawi','Pulau Tioman','Pulau Pangkor','Pulau Kapas'],
['Teka emoji','🥖 🧀 🗼\nTeka negara','Perancis','Mexico','Jerman','Turki'],
['Teka emoji','🦘 🐨\nTeka negara','Australia','Afrika Selatan','Argentina','Kanada'],
['Teka emoji','🍣 🗻\nTeka negara','Jepun','Korea Selatan','China','Nepal'],
['Teka emoji','🍕 🍝\nTeka negara','Itali','Sepanyol','Greece','Belanda'],
['Teka emoji','🐼 🥟 🐉\nTeka negara','China','India','Jepun','Thailand'],
['Teka emoji','✊ ✋ ✌️\nTeka permainan','Batu, kertas, gunting','Congkak','Batu seremban','Teng-teng'],
['Teka emoji','🧧 🍊 🐉\nTeka perayaan','Tahun Baru Cina','Hari Krismas','Hari Raya','Deepavali'],
['Teka emoji','🪔 🎆 ✨\nTeka perayaan','Deepavali','Tahun Baru Cina','Hari Krismas','Pesta Kaamatan'],
['Teka emoji','🎄 🎅 🎁\nTeka perayaan','Hari Krismas','Hari Raya','Deepavali','Pesta Tanglung'],
['Teka emoji','🌙 🕌 🍪\nTeka perayaan','Hari Raya Aidilfitri','Tahun Baru Cina','Hari Krismas','Thaipusam'],
['Teka emoji','🌕 🏮 🥮\nTeka perayaan','Pesta Tanglung','Deepavali','Hari Gawai','Hari Raya Aidilfitri'],
['Teka emoji','🦁 👑\nTeka filem','The Lion King','Madagascar','The Jungle Book','Tarzan'],
['Teka emoji','🐠 🔍\nTeka filem','Finding Nemo','Moana','Jaws','The Little Mermaid'],
['Teka emoji','🕷️ 👨\nTeka filem','Spider-Man','Batman','Ant-Man','Iron Man'],
['Teka emoji','❄️ 👸 ⛄\nTeka filem','Frozen','Cinderella','Moana','Mulan'],
['Teka emoji','🤖 🚗\nTeka filem','Transformers','Cars','Wall-E','Robocop'],
['Teka emoji','👨 🚀\nTeka pekerjaan','Angkasawan','Juruterbang','Nelayan','Polis'],
['Teka emoji','🚒 🔥 🧯\nTeka pekerjaan','Ahli bomba','Tukang masak','Doktor','Pemandu lori'],
['Teka emoji','💇 ✂️\nTeka pekerjaan','Tukang gunting rambut','Tukang jahit','Doktor gigi','Tukang kebun'],
['Teka emoji','🦷 👨‍⚕️\nTeka pekerjaan','Doktor gigi','Tukang kasut','Jururawat','Ahli farmasi'],
['Teka emoji','🎣 🚤 🐟\nTeka pekerjaan','Nelayan','Petani','Kelasi','Penyelamat'],
['Peribahasa','Lengkapkan: Bagai aur dengan …','tebing','sungai','buluh','batu'],
['Peribahasa','Lengkapkan: Sedikit-sedikit, lama-lama jadi …','bukit','batu','hutan','sungai'],
['Peribahasa','Lengkapkan: Air dicincang tidak akan …','putus','habis','kering','pecah'],
['Peribahasa','Lengkapkan: Di mana ada kemahuan, di situ ada …','jalan','duit','kawan','usaha'],
['Peribahasa','Lengkapkan: Berat sama dipikul, ringan sama …','dijinjing','ditolak','dikira','dijunjung'],
['Peribahasa','Lengkapkan: Kalau tiada angin, masakan pokok …','bergoyang','tumbang','berbuah','patah'],
['Peribahasa','Lengkapkan: Ikut resmi padi, makin berisi makin …','tunduk','tinggi','kuning','berat'],
['Peribahasa','Lengkapkan: Harapkan pagar, pagar makan …','padi','orang','rumput','tuan'],
['Peribahasa','Lengkapkan: Sudah jatuh ditimpa …','tangga','pokok','batu','atap'],
['Peribahasa','Lengkapkan: Masuk kandang kambing mengembek, masuk kandang kerbau …','menguak','mengaum','meringkik','menyalak'],
['Peribahasa','Lengkapkan: Bagai kacang lupakan …','kulit','tanah','pokok','biji'],
['Peribahasa','Lengkapkan: Bulat air kerana pembetung, bulat manusia kerana …','muafakat','makanan','kawan','pemimpin'],
['Peribahasa','Lengkapkan: Nasi sudah menjadi …','bubur','kerak','basi','lemang'],
['Peribahasa','Lengkapkan: Seperti cacing …','kepanasan','kelaparan','ketakutan','kesejukan'],
['Peribahasa','Lengkapkan: Bagai mencurah air ke daun …','keladi','pisang','pandan','sirih'],
['Peribahasa','Lengkapkan: Melentur buluh biarlah dari …','rebungnya','akarnya','daunnya','hujungnya'],
['Peribahasa','Lengkapkan: Genggam bara api biar sampai jadi …','arang','debu','asap','batu'],
['Peribahasa','Lengkapkan: Tak kenal maka tak …','cinta','rindu','tahu','jumpa'],
['Peribahasa','Maksud “buah tangan”?','Hadiah','Jari','Buah segar','Cincin'],
['Peribahasa','Maksud “kaki bangku”?','Tak pandai main bola','Suka duduk saja','Tukang kayu','Kaki yang patah'],
['Peribahasa','Maksud “besar kepala”?','Degil dan sombong','Sangat pandai','Sakit kepala','Ketua kumpulan'],
['Peribahasa','Maksud “mata duitan”?','Terlalu pentingkan wang','Pandai berniaga','Kaya sejak lahir','Suka berjimat'],
['Peribahasa','Maksud “ringan tulang”?','Rajin bekerja','Badan kurus','Mudah jatuh sakit','Suka tidur'],
['Peribahasa','Maksud “panjang tangan”?','Suka mencuri','Suka menolong','Pandai memasak','Badan tinggi'],
['Peribahasa','Maksud “cakar ayam”?','Tulisan yang buruk','Luka yang kecil','Lukisan yang cantik','Jalan yang bengkok'],
['Peribahasa','Maksud “hidung tinggi”?','Sombong','Kacak','Pandai','Tajam deria bau'],
['Peribahasa','Maksud “langkah kanan”?','Bernasib baik','Berjalan laju','Tersalah jalan','Kaki kanan sakit'],
['Peribahasa','Maksud “anak emas”?','Orang yang paling disayangi','Anak orang kaya','Anak yang sulung','Tukang barang kemas'],
['Peribahasa','Maksud “makan angin”?','Bersiar-siar','Lapar sangat','Masuk angin','Makan di luar rumah'],
['Peribahasa','Maksud “ayam tambatan”?','Orang harapan pasukan','Ayam peliharaan','Orang yang malas','Lauk kegemaran'],
['Bahasa','Lawan kata “rajin”?','Malas','Cerdik','Lambat','Lemah'],
['Bahasa','Lawan kata “murah hati”?','Kedekut','Mahal','Miskin','Garang'],
['Bahasa','Perkataan mana sama maksud dengan “pantas”?','Laju','Kuat','Tinggi','Perlahan'],
['Bahasa','Perkataan mana sama maksud dengan “gembira”?','Riang','Marah','Letih','Risau'],
['Bahasa','Penjodoh bilangan: dua … payung','kaki','batang','helai','bilah'],
['Bahasa','Penjodoh bilangan: tiga … pisau','bilah','batang','pucuk','keping'],
['Bahasa','Penjodoh bilangan: sebentuk ialah untuk apa?','Cincin','Baju','Surat','Telur'],
['Bahasa','Penjodoh bilangan: sepucuk ialah untuk apa?','Surat','Buku','Kereta','Kasut'],
['Bahasa','Penjodoh bilangan: lima … baju','helai','keping','buah','biji'],
['Bahasa','Penjodoh bilangan: sekuntum ialah untuk apa?','Bunga','Pokok','Daun','Buah'],
['Bahasa','Ejaan mana yang betul?','Restoran','Restauran','Restoren','Resturan'],
['Bahasa','Ejaan bahasa Melayu mana yang betul?','Jadual','Jadwual','Jaduel','Jadul'],
['Bahasa','“Butterfly” dalam bahasa Melayu?','Rama-rama','Kelip-kelip','Pepatung','Lebah'],
['Bahasa','“Spoon” dalam bahasa Melayu?','Sudu','Garpu','Pinggan','Senduk'],
['Bahasa','“Jambatan” dalam bahasa Inggeris?','Bridge','Ladder','Tunnel','Road'],
['Bahasa','“Jiran” dalam bahasa Inggeris?','Neighbour','Cousin','Stranger','Guest'],
['Bahasa','Susun huruf: N I G U K C','Kucing','Kancil','Kambing','Cacing'],
['Bahasa','Susun huruf: N A I R U D','Durian','Rambutan','Dukung','Ramadan'],
['Bahasa','Susun huruf: H A L O K E S','Sekolah','Seluar','Selasih','Kelapa'],
['Bahasa','Susun huruf: G N A P U Y','Payung','Panjang','Pulang','Kampung'],
['Bahasa','Susun huruf: S A Y L A A I M','Malaysia','Melayu','Indonesia','Selamat'],
['Bahasa','Susun huruf: M U A R A H I','Harimau','Kerbau','Hijau','Mahir'],
['Bahasa','Susun huruf: N O F T E L E','Telefon','Televisyen','Telinga','Teropong'],
['Bahasa','Susun huruf: L A K S A B I','Basikal','Bakul','Bantal','Sikat'],
['Bahasa','Susun huruf: L E S P E N','Pensel','Pemadam','Seluar','Penyu'],
['Bahasa','Susun huruf: P A L E K A','Kelapa','Kepala batu','Kapal','Pelita'],
['Bahasa','Susun huruf: T A N J A M B A','Jambatan','Jabatan','Jamban','Tambang'],
['Bahasa','Susun huruf: T E R M U P O K','Komputer','Kompas','Kereta','Pelita'],
['Bahasa','Susun huruf: T A L H O S I P','Hospital','Hotel','Kapal','Pasar'],
['Bahasa','Susun huruf: R U G U','Guru','Garu','Gula','Baru'],
];
