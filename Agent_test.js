// Uji AI Agent: baca-saja, jawaban lokal benar, kunci API terpisah dari state.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const pad = (n) => String(n).padStart(2, '0'), d = new Date();
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const state = {
  wallets: [{ id: 'w1', name: 'BCA', type: 'Bank', balance: 1000000 }],
  transactions: [
    { id: 'a', type: 'income', amount: 5000000, walletId: 'w1', category: 'Gaji', date: today, note: 'gaji' },
    { id: 'b', type: 'expense', amount: 300000, walletId: 'w1', category: 'Makan', date: today, note: 'warteg' },
    { id: 'c', type: 'expense', amount: 700000, walletId: 'w1', category: 'Belanja', date: today, note: 'pasar' },
    { id: 'd', type: 'transfer', amount: 999999, walletId: 'w1', category: '', date: today, note: '' }],
  budgets: [{ id: 'x', category: 'Makan', limit: 350000 }], bills: [{ id: 'y', name: 'Wifi', amount: 320000, dueDay: 1, walletId: 'w1', category: '', paidMonth: '' }],
  goals: [{ id: 'g', name: 'Darurat', target: 1000, saved: 500 }]
};
const raw = JSON.stringify(state), store = { kasaku_state_v5: raw }, writes = [];
const ctx = { console, Date, Math, JSON, Number, String, Object, Array, Set, Promise, setTimeout, clearTimeout,
  localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { writes.push(k); store[k] = v; }, removeItem() {} },
  document: { addEventListener() {}, getElementById: () => null } };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync('agent.js', 'utf8'), ctx);
const A = ctx.KasakuAgent; let n = 0; const t = (x, f) => { f(); n++; console.log('  ok -', x); };
t('ringkasan: transfer tidak dihitung, angka benar', () => {
  const r = A.answerLocal('rangkum bulan ini'); assert.match(r, /Pemasukan: Rp 5\.000\.000/); assert.match(r, /Pengeluaran: Rp 1\.000\.000/); assert.match(r, /Selisih: Rp 4\.000\.000/); });
t('anggaran Makan 300rb/350rb = 86% hampir habis', () => assert.match(A.answerLocal('cek anggaran'), /86%, hampir habis/));
t('tagihan belum lunas & lewat jatuh tempo', () => assert.match(A.answerLocal('tagihan'), /Wifi/));
t('saldo, target, saran', () => { assert.match(A.answerLocal('saldo dompet'), /Rp 1\.000\.000/); assert.match(A.answerLocal('target'), /50%/); assert.match(A.answerLocal('saran hemat'), /Belanja/); });
t('pertanyaan tak dikenal -> bantuan', () => assert.match(A.answerLocal('halo'), /Claude/));
t('konteks LLM memuat data tapi tanpa kunci API', () => { const c = A.context(state); assert.ok(c.includes('warteg')); assert.ok(!/sk-ant/.test(c)); });
t('agen tidak pernah menulis ke localStorage', () => assert.strictEqual(writes.length, 0));
t('state tidak berubah sama sekali', () => assert.strictEqual(store.kasaku_state_v5, raw));
console.log(n + ' uji agen lulus');
