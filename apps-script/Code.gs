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
  const out = (st, err) => ({ now: now, err: err || '', g: st ? view(st, now, hidup_(c, st, now), ambilBank_()) : null });

  if (q.a === 'create') {
    do { code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); } while (c.get('g_' + code));
    const st = newGame(code, id, q.d, 2000, MAX_PEMAIN);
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

// ---------- Enjin permainan (sama untuk semua versi) ----------
const LEAD = 4000;   // kiraan 3-2-1 sebelum soalan keluar (ms)
const SHOW = 7000;   // lama jawapan dipaparkan sebelum soalan seterusnya (ms)

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function newGame(code, host, name, grace, max) {
  const st = { code: code, h: host, ph: 'lobby', gm: 1, v: 1, r: 0, n: 10, secs: 20, cat: 'Campur', grace: grace, max: max, pl: [], used: [], kick: [], qs: [], an: {} };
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
function ask(st, r, now) {
  if (r >= st.qs.length) { st.ph = 'end'; }
  else { st.ph = 'ask'; st.r = r; st.z = (st.z || 0) + 1; st.an = {}; st.win = null; st.at = now + LEAD; }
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
    let c = pool(st, bank), f = c.filter(b => st.used.indexOf(b[1]) < 0);
    if (!c.length) return 'Tiada soalan dalam kategori ini.';
    st.n = Math.min(st.n, c.length);
    if (f.length < st.n) { st.used = []; f = c; }
    st.qs = shuffle(f).slice(0, st.n).map(b => { const o = shuffle(b.slice(2, 6).filter(x => x !== '')); return [b[1], o, o.indexOf(b[2])]; });
    st.used = st.used.concat(st.qs.map(q => q[0]));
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
  if (st.ph === 'lobby') { const m = {}; bank.forEach(b => { m[b[0]] = (m[b[0]] || 0) + 1; }); v.cats = Object.keys(m).map(c => [c, m[c]]); }
  if (st.ph === 'ask' || st.ph === 'show') { const q = st.qs[st.r]; v.q = q[0]; v.o = q[1]; }
  if (st.ph === 'ask') v.in = st.at - now;
  if (st.ph === 'show') { v.k = st.qs[st.r][2]; v.win = st.win; v.left = st.until - now; }
  return v;
}

// ---------- Bank soalan sedia ada (dipakai jika tiada tab "Soalan") ----------
// Setiap soalan: [kategori, soalan, jawapan betul, salah 1, salah 2, salah 3]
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
];
