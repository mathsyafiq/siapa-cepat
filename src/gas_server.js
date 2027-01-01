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
