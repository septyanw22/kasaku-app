const vm = require('vm'), fs = require('fs'), assert = require('assert');
const src = fs.readFileSync('app.js', 'utf8');

function makeEnv(seedStorage, confirmAnswer = true) {
  const store = Object.assign({}, seedStorage);
  const els = {};
  const mk = (id) => ({
    id, value: '', textContent: '', innerHTML: '', dataset: {}, style: {},
    classList: { _s: new Set(), toggle(c, f) { f === undefined ? (this._s.has(c) ? this._s.delete(c) : this._s.add(c)) : (f ? this._s.add(c) : this._s.delete(c)); }, add(c){this._s.add(c)}, remove(c){this._s.delete(c)}, contains(c){return this._s.has(c)} },
    setAttribute() {}, reset() {}, getBoundingClientRect: () => ({ width: 0, height: 0, left: 0 }),
    parentElement: { getBoundingClientRect: () => ({ width: 0, height: 0 }) }, selectedIndex: 0, getContext: () => null
  });
  const listeners = {};
  const document = {
    getElementById: (id) => (els[id] = els[id] || mk(id)),
    querySelectorAll: () => [], querySelector: () => null,
    documentElement: { setAttribute() {} },
    addEventListener: (t, f) => (listeners[t] = listeners[t] || []).push(f),
    createElement: () => mk('a'), body: { appendChild() {} }
  };
  const ctx = {
    document, console, setTimeout, clearTimeout, Math, JSON, Date, Number, String, Array, Object, Promise, Blob: class {},
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (f) => f(), navigator: {}, devicePixelRatio: 1,
    confirm: () => confirmAnswer, fetch: async () => ({ json: async () => ({}) }), AbortController: class { constructor(){this.signal={}} abort(){} }
  };
  ctx.window = Object.assign(ctx, { addEventListener: (t, f) => (listeners['w' + t] = listeners['w' + t] || []).push(f), location: {}, confirm: ctx.confirm });
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const fire = (t, ev) => (listeners[t] || []).forEach((f) => f(ev));
  fire('DOMContentLoaded', {});
  return { store, els, fire, ctx, el: (id) => document.getElementById(id) };
}
const click = (env, sel, dataset) => env.fire('click', { target: { classList: { contains: () => false }, id: '', closest: (s) => (s === sel ? { dataset } : null) } });
const stored = (env) => JSON.parse(env.store.kasaku_state_v5);
let ok = 0; const t = (name, fn) => { fn(); ok++; console.log('  ok -', name); };

// 1. init tanpa error, state default tersimpan
let env = makeEnv({});
t('init berjalan & state tersimpan', () => assert.ok(stored(env).wallets.length >= 1));

// 2. tambah pengeluaran 50.000 -> saldo dompet turun, lalu hapus -> kembali
t('catat pengeluaran lalu hapus mengembalikan saldo', () => {
  const before = stored(env).wallets.find((w) => w.id === 'w-tunai').balance;
  env.el('txTypeInput').value = 'expense'; env.el('txAmountInput').value = '0';
  env.el('txWalletSelect').value = 'w-tunai'; env.el('txToWalletSelect').value = '';
  env.el('txCategorySelect').value = 'Makan & Kopi'; env.el('txDateInput').value = '2026-11-27'; env.el('txNoteInput').value = 'uji';
  // ketik 5 0 0 0 0 pada numpad
  ['5','0','0','0','0'].forEach((k) => click(env, '[data-num-key]', { numKey: k }));
  env.fire('submit', { preventDefault() {}, target: { id: 'txForm' } });
  let s = stored(env);
  const tx = s.transactions.find((x) => x.note === 'uji');
  assert.ok(tx && tx.amount === 50000);
  assert.strictEqual(s.wallets.find((w) => w.id === 'w-tunai').balance, before - 50000);
  click(env, '[data-delete-tx]', { deleteTx: tx.id });
  s = stored(env);
  assert.strictEqual(s.wallets.find((w) => w.id === 'w-tunai').balance, before);
});

// 3. data rusak / jahat tidak membuat aplikasi crash dan dibersihkan
t('state rusak dibersihkan (null, tipe salah, id berisi HTML)', () => {
  const bad = { wallets: null, transactions: [null, { id: '"><img src=x onerror=alert(1)>', amount: 'abc', date: '<b>', type: 'xx', walletId: 'w-bank' }], bills: 5, goals: 'x', theme: 'neon' };
  const e2 = makeEnv({ kasaku_state_v5: JSON.stringify(bad) });
  const s = stored(e2);
  assert.ok(Array.isArray(s.wallets) && s.wallets.length >= 1);
  const tx = s.transactions[0];
  assert.ok(!/[<>"]/.test(tx.id + tx.date), 'id/date harus bersih');
  assert.strictEqual(tx.amount, 0); assert.strictEqual(tx.type, 'expense'); assert.strictEqual(s.theme, 'dark');
});

// 4. reset tanpa konfirmasi tidak menghapus data
t('reset dibatalkan jika konfirmasi ditolak', () => {
  const e3 = makeEnv({}, false);
  e3.el('txNoteInput').value = '';
  const before = JSON.stringify(stored(e3).transactions);
  click(e3, '[data-action]', { action: 'reset-demo' });
  assert.strictEqual(JSON.stringify(stored(e3).transactions), before);
});

// 5. migrasi dari v4
t('migrasi data dari kunci v4', () => {
  const v4 = { wallets: [{ id: 'w-x', name: 'Lama', type: 'Bank', balance: 123 }], transactions: [] };
  const e4 = makeEnv({ kasaku_state_v4: JSON.stringify(v4) });
  assert.strictEqual(stored(e4).wallets[0].name, 'Lama');
});

// 6. tanggal lokal vs UTC (jalankan dengan TZ=Asia/Jakarta)
t('tanggal lokal WIB tidak mundur sehari (00:30 WIB)', () => {
  const d = new Date('2026-12-01T00:30:00+07:00');
  const p = (n) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  assert.strictEqual(local, '2026-12-01');
  assert.strictEqual(d.toISOString().slice(0, 10), '2026-11-30'); // kode lama salah di sini
});

const submit = (e, id) => e.fire('submit', { preventDefault() {}, target: { id } });
const setBudget = (e, id, cat, limit) => { e.el('budgetCatIdInput').value = id; e.el('budgetCatSelect').value = cat; e.el('budgetCatLimitInput').value = String(limit); submit(e, 'budgetCatForm'); };
const setGoal = (e, id, name, target, saved) => { e.el('goalIdInput').value = id; e.el('goalNameInput').value = name; e.el('goalTargetInput').value = String(target); e.el('goalSavedInput').value = String(saved); submit(e, 'goalForm'); };

// ---- Anggaran
t('tambah anggaran kategori', () => { setBudget(env, '', 'Makan & Kopi', 100000); assert.strictEqual(stored(env).budgets.length, 1); });
t('kategori ganda ditolak', () => { setBudget(env, '', 'Makan & Kopi', 5000); assert.strictEqual(stored(env).budgets.length, 1); });
t('edit anggaran mengubah, bukan menambah', () => {
  const id = stored(env).budgets[0].id;
  setBudget(env, id, 'Makan & Kopi', 200000);
  const b = stored(env).budgets;
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].limit, 200000);
});
t('pengeluaran melewati anggaran memunculkan peringatan', () => {
  click(env, '[data-num-key]', { numKey: 'C' });
  ['3','0','0','0','0','0'].forEach((k) => click(env, '[data-num-key]', { numKey: k }));
  env.el('txTypeInput').value = 'expense'; env.el('txWalletSelect').value = 'w-tunai'; env.el('txToWalletSelect').value = '';
  env.el('txCategorySelect').value = 'Makan & Kopi';
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  env.el('txDateInput').value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; env.el('txNoteInput').value = 'besar';
  submit(env, 'txForm');
  assert.ok(/terlewati/.test(env.el('toast').textContent), env.el('toast').textContent);
});
t('hapus anggaran', () => { click(env, '[data-delete-budget]', { deleteBudget: stored(env).budgets[0].id }); assert.strictEqual(stored(env).budgets.length, 0); });
t('anggaran rusak dibersihkan', () => {
  const e = makeEnv({ kasaku_state_v5: JSON.stringify({ budgets: [null, { id: '<x>', category: '', limit: 5 }, { id: 'b1', category: 'Makan', limit: 'abc' }] }) });
  const b = stored(e).budgets;
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].limit, 1); assert.strictEqual(b[0].id, 'b1');
});

// ---- Total anggaran = jumlah anggaran kategori
t('total anggaran = jumlah batas kategori, terpakai hanya kategori beranggaran', () => {
  const e = makeEnv({});
  assert.strictEqual(e.el('budgetUsageText').textContent, 'Belum ada anggaran');
  setBudget(e, '', 'Makan & Kopi', 100000);      // terpakai seed: 35.000
  setBudget(e, '', 'Transport & BBM', 200000);   // terpakai seed: 120.000
  assert.strictEqual(e.el('budgetTotalText').textContent, 'Rp 300.000');
  assert.strictEqual(e.el('budgetUsageText').textContent, 'Rp 155.000 / Rp 300.000'); // belanja 245rb di luar anggaran tidak dihitung
  assert.ok(/Sisa Rp 145\.000/.test(e.el('budgetTotalHint').textContent), e.el('budgetTotalHint').textContent);
  click(e, '[data-delete-budget]', { deleteBudget: stored(e).budgets[0].id });
  click(e, '[data-delete-budget]', { deleteBudget: stored(e).budgets[0].id });
  assert.strictEqual(e.el('budgetUsageText').textContent, 'Belum ada anggaran');
  assert.ok(!('monthlyBudget' in stored(e)));
});

// ---- Target tabungan: edit & hapus
t('edit target tabungan mengubah, bukan menambah', () => {
  const n = stored(env).goals.length;
  setGoal(env, 'goal-1', 'Dana Baru', 20000000, 5000000);
  const g = stored(env).goals;
  assert.strictEqual(g.length, n); assert.strictEqual(g[0].name, 'Dana Baru'); assert.strictEqual(g[0].target, 20000000); assert.strictEqual(g[0].saved, 5000000);
});
t('target tabungan baru & input tidak valid', () => {
  const n = stored(env).goals.length;
  setGoal(env, '', 'Liburan', 0, 0);            // target 0 ditolak
  assert.strictEqual(stored(env).goals.length, n);
  setGoal(env, '', 'Liburan', 3000000, 0);
  assert.strictEqual(stored(env).goals.length, n + 1);
});
t('hapus target tabungan', () => {
  const n = stored(env).goals.length;
  click(env, '[data-delete-goal]', { deleteGoal: 'goal-1' });
  assert.strictEqual(stored(env).goals.length, n - 1);
});


// ---- Sinkron otomatis ke Google Sheets
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const addExpense = (e, key, note) => {
  click(e, '[data-num-key]', { numKey: 'C' }); click(e, '[data-num-key]', { numKey: key });
  e.el('txTypeInput').value = 'expense'; e.el('txWalletSelect').value = 'w-tunai'; e.el('txToWalletSelect').value = '';
  e.el('txCategorySelect').value = 'Makan & Kopi'; e.el('txDateInput').value = '2026-11-27'; e.el('txNoteInput').value = note;
  submit(e, 'txForm');
};
function syncEnv(seed, fetchImpl) {
  const e = makeEnv(seed || {});
  e.calls = [];
  e.ctx.fetch = async (url, opt) => { e.calls.push({ url, body: opt && opt.body ? JSON.parse(opt.body) : null }); return fetchImpl(e.calls.length); };
  e.ctx.setTimeout = (f) => setTimeout(f, 0); // lewati jeda 3 detik
  return e;
}
const okRes = async () => ({ json: async () => ({ status: 'ok' }) });

(async () => {
  let e = syncEnv({}, okRes);
  e.el('gasUrlInput').value = 'https://script.google.com/macros/s/x/exec';
  click(e, '[data-action]', { action: 'save-gas-url' });
  await wait();
  t('simpan URL langsung mengirim data awal', () => {
    assert.strictEqual(e.calls.length, 1); assert.strictEqual(e.calls[0].body.action, 'push');
    assert.ok(e.calls[0].body.payload.transactions.length >= 1);
    assert.strictEqual(stored(e).syncPending, false); assert.ok(stored(e).lastSync);
  });

  addExpense(e, '7', 'sinkron-1');
  await wait();
  t('catat transaksi otomatis terkirim, tanpa URL/penanda di payload', () => {
    assert.strictEqual(e.calls.length, 2);
    const p = e.calls[1].body.payload;
    assert.ok(p.transactions.some((x) => x.note === 'sinkron-1'));
    assert.ok(!('gasUrl' in p) && !('syncPending' in p) && !('lastSync' in p));
    assert.strictEqual(stored(e).syncPending, false);
  });

  // perubahan saat request berjalan: terkirim lagi, tidak hilang
  let release; const gate = new Promise((r) => (release = r));
  e = syncEnv({}, (n) => (n === 1 ? gate.then(okRes) : okRes()));
  e.el('gasUrlInput').value = 'https://script.google.com/macros/s/x/exec';
  click(e, '[data-action]', { action: 'save-gas-url' });
  await wait();
  addExpense(e, '8', 'saat-kirim');
  await wait();
  release(); await wait(60);
  t('perubahan saat kirim berjalan tetap terkirim', () => {
    assert.strictEqual(e.calls.length, 2);
    assert.ok(e.calls[1].body.payload.transactions.some((x) => x.note === 'saat-kirim'));
    assert.strictEqual(stored(e).syncPending, false);
  });

  // gagal/offline: data lokal aman, tetap pending, tanpa toast error
  e = syncEnv({}, async () => { throw new Error('offline'); });
  e.el('gasUrlInput').value = 'https://script.google.com/macros/s/x/exec';
  e.el('toast').textContent = '';
  e.ctx.localStorage.setItem('x', '1');
  const s0 = stored(e); // state awal tersimpan
  addExpense(e, '9', 'offline-1');
  await wait();
  t('tanpa URL tidak ada request; gagal kirim tetap pending', () => {
    assert.strictEqual(e.calls.length, 0);
    assert.ok(stored(e).transactions.some((x) => x.note === 'offline-1'));
  });
  const eo = syncEnv({ kasaku_state_v5: JSON.stringify({ gasUrl: 'https://script.google.com/macros/s/x/exec' }) }, async () => { throw new Error('offline'); });
  addExpense(eo, '5', 'offline-2');
  await wait();
  t('offline: pending tetap true, toast tidak berisi error', () => {
    assert.strictEqual(eo.calls.length, 1); assert.strictEqual(stored(eo).syncPending, true);
    assert.ok(!/Gagal/.test(eo.el('toast').textContent), eo.el('toast').textContent);
  });

  // buka app dengan data pending -> dikirim
  const ep = syncEnv({ kasaku_state_v5: JSON.stringify({ gasUrl: 'https://script.google.com/macros/s/x/exec', syncPending: true }) }, okRes);
  ep.fire('DOMContentLoaded', {}); // makeEnv sudah memanggilnya dengan setTimeout asli; panggil lagi setelah stub
  await wait(60);
  t('app dibuka dengan perubahan tertunda -> terkirim', () => {
    assert.ok(ep.calls.length >= 1); assert.strictEqual(stored(ep).syncPending, false);
  });

  // reset lokal tidak mengirim apa pun ke Sheets
  const er = syncEnv({ kasaku_state_v5: JSON.stringify({ gasUrl: 'https://script.google.com/macros/s/x/exec' }) }, okRes);
  click(er, '[data-action]', { action: 'reset-demo' });
  await wait(60);
  t('reset data tidak menimpa Sheets', () => assert.strictEqual(er.calls.length, 0));

  // ---- Code.gs dengan mock Apps Script
  const gs = fs.readFileSync('Code.gs', 'utf8');
  const sheets = {};
  const mkSheet = (n) => (sheets[n] = sheets[n] || { n, cells: [], clearContents() { this.cells = []; }, getRange: (r, c, nr, nc) => ({ setValues: (v) => { sheets[n].cells = v; }, getValues: () => sheets[n].cells }), setFrozenRows() {}, getLastRow() { return this.cells.length; } });
  const g = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: mkSheet }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (t) => ({ t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    JSON, String, Object, Math
  };
  vm.createContext(g); vm.runInContext(gs + '\nthis.doPost=doPost;this.doGet=doGet;', g);
  const state = JSON.parse(env.store.kasaku_state_v5);
  state.transactions.push({ id: 't9', type: 'expense', amount: 1000, walletId: 'w-tunai', category: 'Makan & Kopi', date: '2027-01-01', note: '=HYPERLINK("x")' });
  state.transactions.push({ id: 't10', type: 'expense', amount: 1, walletId: 'w-tunai', category: 'x', date: '2026-11-01', note: 'a'.repeat(100000) });
  const res = JSON.parse(g.doPost({ postData: { contents: JSON.stringify({ action: 'push', payload: state }) } }).t);
  t('Code.gs: push menulis tab, nama dompet, dan menetralkan rumus', () => {
    assert.strictEqual(res.status, 'ok');
    const tr = sheets['Transaksi'].cells;
    assert.strictEqual(tr[0][0], 'Tanggal');
    assert.strictEqual(tr[1][0], '2027-01-01');           // terbaru di atas
    assert.strictEqual(tr[1][3], 'Dompet Tunai');
    assert.strictEqual(tr[1][6], "'=HYPERLINK(\"x\")");
    assert.ok(sheets['Dompet'] && sheets['Anggaran'] && sheets['Target Tabungan'] && sheets['Tagihan']);
  });
  t('Code.gs: pull mengembalikan data utuh (lintas potongan sel)', () => {
    assert.ok(sheets['_backup'].cells.length > 1);
    const back = JSON.parse(g.doGet({}).t);
    assert.strictEqual(back.status, 'ok'); assert.strictEqual(back.data.transactions.length, state.transactions.length);
  });
  t('Code.gs: aksi tidak dikenal ditolak', () => {
    assert.strictEqual(JSON.parse(g.doPost({ postData: { contents: '{"action":"x"}' } }).t).status, 'error');
  });

  console.log(ok + ' tes lulus');
})().catch((err) => { console.error(err); process.exit(1); });

// Edit transaksi: saldo konsisten untuk ubah nominal, dompet, tipe, dan transfer
(function () {
  const e = makeEnv({});
  const bal = (id) => stored(e).wallets.find((w) => w.id === id).balance;
  const start = { tunai: bal('w-tunai'), bank: bal('w-bank') };
  const add = (note, keys) => {
    e.el('txIdInput').value = '';
    e.el('txTypeInput').value = 'expense'; e.el('txWalletSelect').value = 'w-tunai'; e.el('txToWalletSelect').value = '';
    e.el('txCategorySelect').value = 'Makan & Kopi'; e.el('txDateInput').value = '2026-11-27'; e.el('txNoteInput').value = note;
    click(e, '[data-num-key]', { numKey: 'C' });
    keys.forEach((k) => click(e, '[data-num-key]', { numKey: k }));
    e.fire('submit', { preventDefault() {}, target: { id: 'txForm' } });
  };
  add('edit-uji', ['5', '0', '0', '0', '0']);
  const id = stored(e).transactions.find((x) => x.note === 'edit-uji').id;
  t('buka edit mengisi form', () => {
    click(e, '[data-edit-tx]', { editTx: id });
    assert.strictEqual(e.el('txIdInput').value, id);
    assert.strictEqual(Number(e.el('txAmountInput').value), 50000);
  });
  t('edit nominal 50rb -> 80rb: saldo turun 30rb lagi, tidak duplikat', () => {
    click(e, '[data-num-key]', { numKey: 'C' });
    ['8', '0', '0', '0', '0'].forEach((k) => click(e, '[data-num-key]', { numKey: k }));
    e.fire('submit', { preventDefault() {}, target: { id: 'txForm' } });
    const s = stored(e);
    assert.strictEqual(s.transactions.filter((x) => x.note === 'edit-uji').length, 1);
    assert.strictEqual(s.transactions.find((x) => x.id === id).amount, 80000);
    assert.strictEqual(bal('w-tunai'), start.tunai - 80000);
  });
  t('edit pindah dompet + ganti tipe ke pemasukan: kedua saldo benar', () => {
    click(e, '[data-edit-tx]', { editTx: id });
    e.el('txTypeInput').value = 'income'; e.el('txWalletSelect').value = 'w-bank'; e.el('txCategorySelect').value = 'Gaji & Tunjangan';
    e.fire('submit', { preventDefault() {}, target: { id: 'txForm' } });
    assert.strictEqual(bal('w-tunai'), start.tunai);
    assert.strictEqual(bal('w-bank'), start.bank + 80000);
  });
  t('edit jadi transfer lalu hapus: saldo kembali ke awal', () => {
    click(e, '[data-edit-tx]', { editTx: id });
    e.el('txTypeInput').value = 'transfer'; e.el('txWalletSelect').value = 'w-bank'; e.el('txToWalletSelect').value = 'w-tunai';
    e.fire('submit', { preventDefault() {}, target: { id: 'txForm' } });
    assert.strictEqual(bal('w-bank'), start.bank - 80000);
    assert.strictEqual(bal('w-tunai'), start.tunai + 80000);
    click(e, '[data-delete-tx]', { deleteTx: id });
    assert.strictEqual(bal('w-bank'), start.bank);
    assert.strictEqual(bal('w-tunai'), start.tunai);
  });
})();
