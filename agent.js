/**
 * KASAKU AI Agent — BACA-SAJA.
 * - Membaca data dari localStorage 'kasaku_state_v5'; tidak pernah menulisnya (database & sinkron Sheets tidak tersentuh).
 * - Kunci API disimpan di kunci terpisah 'kasaku_ai_key' (bukan di state), jadi tidak ikut ke Google Sheets / backup JSON.
 * - Tanpa kunci: analis lokal (offline). Dengan kunci: pertanyaan bebas dijawab Claude, data ringkas dikirim hanya saat bertanya.
 */
(function () {
  'use strict';
  const KEY = 'kasaku_ai_key';
  const MODEL = 'claude-sonnet-5-5';
  const g = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rp = (n) => (n < 0 ? '-' : '') + 'Rp ' + Math.abs(Math.round(n || 0)).toLocaleString('id-ID');
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const getKey = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const readState = () => { try { return JSON.parse(localStorage.getItem('kasaku_state_v5')) || {}; } catch (e) { return {}; } };

  // ---------- Analisis data ----------
  function range(p) {
    const now = new Date(), today = iso(now), m = today.slice(0, 7);
    if (p === 'today') return { label: 'hari ini', days: 1, test: (d) => d === today };
    if (p === '7d') { const a = new Date(); a.setDate(a.getDate() - 6); const f = iso(a); return { label: '7 hari terakhir', days: 7, test: (d) => d >= f && d <= today }; }
    if (p === 'lastmonth') { const k = iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7); return { label: 'bulan lalu', days: new Date(now.getFullYear(), now.getMonth(), 0).getDate(), test: (d) => d.startsWith(k) }; }
    if (p === 'all') return { label: 'semua waktu', days: 0, test: () => true };
    return { label: 'bulan ini', days: now.getDate(), test: (d) => d.startsWith(m) };
  }

  function agg(s, p) {
    const r = range(p), tx = (s.transactions || []).filter((t) => r.test(t.date || ''));
    let inc = 0, exp = 0; const ce = {}, ci = {};
    tx.forEach((t) => {
      const c = t.category || 'Lainnya';
      if (t.type === 'income') { inc += t.amount; ci[c] = (ci[c] || 0) + t.amount; }
      else if (t.type === 'expense') { exp += t.amount; ce[c] = (ce[c] || 0) + t.amount; }
    });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
    const days = r.days || Math.max(1, new Set(tx.map((t) => t.date)).size);
    return {
      label: r.label, inc, exp, net: inc - exp, rate: inc > 0 ? (inc - exp) / inc : null, n: tx.length, avg: exp / days,
      ce: top(ce), ci: top(ci),
      big: tx.filter((t) => t.type === 'expense').sort((a, b) => b.amount - a.amount).slice(0, 3)
    };
  }

  function budgetRows(s) {
    const spent = agg(s, 'month').ce.reduce((o, [k, v]) => ((o[k] = v), o), {});
    return (s.budgets || []).map((b) => ({ kategori: b.category, batas: b.limit, terpakai: spent[b.category] || 0, persen: pct(spent[b.category] || 0, b.limit) }));
  }

  function billRows(s) {
    const mk = iso(new Date()).slice(0, 7), day = new Date().getDate(), w = {};
    (s.wallets || []).forEach((x) => (w[x.id] = x.name));
    return (s.bills || []).filter((b) => b.paidMonth !== mk).sort((a, b) => a.dueDay - b.dueDay)
      .map((b) => ({ nama: b.name, nominal: b.amount, tgl: b.dueDay, dompet: w[b.walletId] || '-', telat: b.dueDay < day }));
  }

  // ---------- Jawaban lokal ----------
  function tipsList(s) {
    const a = agg(s, 'month'), out = [];
    if (a.exp > a.inc && a.inc > 0) out.push(`Pengeluaran bulan ini melebihi pemasukan (${rp(a.exp - a.inc)}). Tunda pembelian non-esensial dulu.`);
    if (a.ce[0] && pct(a.ce[0][1], a.exp) >= 40) out.push(`${a.ce[0][0]} memakan ${pct(a.ce[0][1], a.exp)}% pengeluaran. Ini titik hemat paling berdampak.`);
    budgetRows(s).filter((b) => b.persen >= 80).forEach((b) => out.push(`Anggaran ${b.kategori} sudah ${b.persen}%${b.persen >= 100 ? ' (lewat batas)' : ''}.`));
    const late = billRows(s).filter((b) => b.telat);
    if (late.length) out.push(`${late.length} tagihan sudah lewat tanggal jatuh tempo: ${late.map((b) => b.nama).join(', ')}.`);
    if (!(s.budgets || []).length) out.push('Belum ada anggaran kategori. Pasang batas untuk 2-3 kategori terbesar agar pengeluaran terpantau.');
    if (a.rate !== null && a.rate >= 0.2) out.push(`Rasio tabungan ${pct(a.net, a.inc)}% sudah sehat (target umum 20%).`);
    return out.length ? out : ['Belum ada hal yang perlu diwaspadai. Pertahankan pencatatan rutin.'];
  }

  function fmtCats(list, total, max) {
    return list.slice(0, max || 5).map(([k, v], i) => `- ${i + 1}. ${k}: ${rp(v)} (${pct(v, total)}%)`).join('\n');
  }

  function summary(s, p) {
    const a = agg(s, p);
    if (!a.n) return `Belum ada transaksi untuk **${a.label}**.`;
    const verdict = a.net < 0 ? 'Defisit: pengeluaran lebih besar dari pemasukan.' : a.rate >= 0.2 ? 'Arus kas sehat, rasio tabungan di atas 20%.' : 'Surplus tipis, rasio tabungan di bawah 20%.';
    return `**Ringkasan ${a.label}**\n- Pemasukan: ${rp(a.inc)}\n- Pengeluaran: ${rp(a.exp)}\n- Selisih: ${rp(a.net)}${a.rate !== null ? ` (rasio tabungan ${pct(a.net, a.inc)}%)` : ''}\n- Rata-rata keluar/hari: ${rp(a.avg)}\n\n**Kategori terbesar**\n${fmtCats(a.ce, a.exp, 3) || '- Belum ada pengeluaran'}\n\n${verdict}`;
  }

  function detail(s, p, kind) {
    const a = agg(s, p), isExp = kind === 'expense', list = isExp ? a.ce : a.ci, total = isExp ? a.exp : a.inc;
    if (!list.length) return `Belum ada ${isExp ? 'pengeluaran' : 'pemasukan'} untuk **${a.label}**.`;
    let t = `**${isExp ? 'Pengeluaran' : 'Pemasukan'} ${a.label}: ${rp(total)}**\n${fmtCats(list, total, 8)}`;
    if (isExp && a.big.length) t += `\n\n**Transaksi terbesar**\n` + a.big.map((x) => `- ${x.date}: ${rp(x.amount)} (${x.note || x.category})`).join('\n');
    return t;
  }

  function answerLocal(text) {
    const s = readState(), q = String(text || '').toLowerCase();
    const p = /hari ini/.test(q) ? 'today' : /(7|tujuh) hari|minggu/.test(q) ? '7d' : /bulan lalu/.test(q) ? 'lastmonth' : /semua|seluruh/.test(q) ? 'all' : 'month';
    if (/anggaran|budget/.test(q)) {
      const r = budgetRows(s);
      return r.length ? '**Status anggaran bulan ini**\n' + r.map((b) => `- ${b.kategori}: ${rp(b.terpakai)} / ${rp(b.batas)} (${b.persen}%${b.persen >= 100 ? ', lewat' : b.persen >= 80 ? ', hampir habis' : ''})`).join('\n') : 'Belum ada anggaran kategori. Tambahkan di menu Anggaran.';
    }
    if (/tagihan|jatuh tempo/.test(q)) {
      const r = billRows(s);
      return r.length ? '**Tagihan belum lunas bulan ini**\n' + r.map((b) => `- ${b.nama}: ${rp(b.nominal)}, tgl ${b.tgl}${b.telat ? ' (lewat)' : ''}, via ${b.dompet}`).join('\n') : 'Semua tagihan rutin bulan ini sudah lunas.';
    }
    if (/saldo|dompet|rekening/.test(q)) {
      const w = s.wallets || [];
      return `**Total saldo: ${rp(w.reduce((n, x) => n + x.balance, 0))}**\n` + w.map((x) => `- ${x.name} (${x.type}): ${rp(x.balance)}`).join('\n');
    }
    if (/target|dana darurat|celengan/.test(q)) {
      const gl = s.goals || [];
      return gl.length ? '**Target tabungan**\n' + gl.map((x) => `- ${x.name}: ${rp(x.saved)} dari ${rp(x.target)} (${pct(x.saved, x.target)}%)`).join('\n') : 'Belum ada target tabungan.';
    }
    if (/saran|tips|hemat|boros|evaluasi|insight/.test(q)) return '**Catatan untuk bulan ini**\n' + tipsList(s).map((x) => '- ' + x).join('\n');
    if (/pengeluaran|keluar|belanja|kategori/.test(q)) return detail(s, p, 'expense');
    if (/pemasukan|pendapatan|gaji|masuk/.test(q)) return detail(s, p, 'income');
    if (/ringkas|rangkum|laporan|rekap|kondisi|keuangan|analisis/.test(q)) return summary(s, p);
    return 'Saya bisa merangkum **pemasukan, pengeluaran, anggaran, tagihan, saldo dompet, target tabungan**, dan memberi **saran hemat**. Tambahkan periode seperti "hari ini", "7 hari", atau "bulan lalu".\n\nUntuk pertanyaan bebas, aktifkan Claude lewat ikon pengaturan di atas.';
  }

  // ---------- Mode Claude (opsional) ----------
  function slim(a) { return { pemasukan: a.inc, pengeluaran: a.exp, selisih: a.net, jumlah_transaksi: a.n, kategori_pengeluaran: a.ce.slice(0, 8).map(([nama, total]) => ({ nama, total })) }; }
  function context(s) {
    const w = {}; (s.wallets || []).forEach((x) => (w[x.id] = x.name));
    return JSON.stringify({
      tanggal_hari_ini: iso(new Date()), mata_uang: 'IDR',
      dompet: (s.wallets || []).map((x) => ({ nama: x.name, jenis: x.type, saldo: x.balance })),
      ringkasan: { bulan_ini: slim(agg(s, 'month')), bulan_lalu: slim(agg(s, 'lastmonth')), tujuh_hari: slim(agg(s, '7d')) },
      anggaran: budgetRows(s), tagihan_belum_lunas: billRows(s),
      target: (s.goals || []).map((x) => ({ nama: x.name, target: x.target, terkumpul: x.saved })),
      transaksi_terbaru: (s.transactions || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40)
        .map((t) => ({ tgl: t.date, tipe: t.type, kategori: t.category, dompet: w[t.walletId] || '', nominal: t.amount, catatan: String(t.note || '').slice(0, 40) }))
    });
  }
  const SYSTEM = 'Kamu asisten keuangan di aplikasi KASAKU. Jawab dalam bahasa Indonesia, ringkas dan konkret (maksimal sekitar 180 kata), pakai angka Rupiah dari data. Gunakan hanya data JSON yang diberikan; jika datanya tidak cukup, katakan terus terang. Kamu hanya membaca data: jangan pernah mengaku sudah mencatat, mengubah, atau menghapus transaksi. Beri saran umum, bukan nasihat keuangan berlisensi. Format teks biasa, boleh **tebal** dan daftar dengan tanda "- ".';

  async function askClaude(text, chat) {
    const msgs = chat.slice(-8);
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    msgs.push({ role: 'user', content: 'DATA_KEUANGAN:\n' + context(readState()) + '\n\nPERTANYAAN: ' + text });
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': getKey(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: MODEL, max_tokens: 1000, system: SYSTEM, messages: msgs })
      });
      if (!res.ok) throw new Error(res.status === 401 ? 'Kunci API ditolak (periksa kuncinya)' : res.status === 429 ? 'Batas pemakaian tercapai, coba lagi nanti' : 'Server AI error ' + res.status);
      const data = await res.json();
      const out = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (!out) throw new Error('Jawaban kosong');
      return out;
    } finally { clearTimeout(timer); }
  }

  // ---------- UI ----------
  const md = (t) => String(t).split('\n').map((l) => {
    const h = esc(l).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return /^- /.test(l) ? `<span class="ai-li">${h.slice(2)}</span>` : `<span class="ai-ln">${h}</span>`;
  }).join('');

  const chat = []; let busy = false, greeted = false;
  function say(role, html) {
    const el = document.createElement('div');
    el.className = 'ai-msg ' + (role === 'user' ? 'me' : 'bot');
    el.innerHTML = html;
    const log = g('aiLog'); log.appendChild(el); log.scrollTop = log.scrollHeight;
    return el;
  }
  function refreshMode() { const k = !!getKey(); g('aiMode').textContent = k ? 'Claude aktif' : 'Mode lokal'; g('aiClearKey').classList.toggle('hidden', !k); }
  function toast(m) { const el = g('toast'); if (!el) return; el.textContent = m; el.classList.add('show'); clearTimeout(el._timer); el._timer = setTimeout(() => el.classList.remove('show'), 2400); }

  async function send(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    busy = true; g('aiSend').disabled = true; g('aiText').value = '';
    say('user', esc(text));
    const typing = say('bot', '<span class="ai-typing"><i></i><i></i><i></i></span>');
    let reply, note = '';
    if (getKey()) {
      try { reply = await askClaude(text, chat); }
      catch (e) { note = '_(' + (e && e.name === 'AbortError' ? 'Koneksi ke AI habis waktu' : e.message || 'AI tidak terjangkau') + '. Memakai analis lokal.)_\n\n'; }
    } else await new Promise((r) => setTimeout(r, 380));
    if (reply === undefined) reply = answerLocal(text);
    else { chat.push({ role: 'user', content: text }, { role: 'assistant', content: reply }); }
    typing.innerHTML = md(note.replace(/_/g, '') + reply);
    g('aiLog').scrollTop = g('aiLog').scrollHeight;
    busy = false; g('aiSend').disabled = false;
  }

  function openAI() {
    g('aiModal').classList.add('active'); refreshMode();
    if (!greeted) { greeted = true; say('bot', md('Halo! Saya asisten KASAKU. Saya membaca data keuanganmu di perangkat ini, tanpa mengubahnya.\n\nCoba salah satu pertanyaan di bawah.')); }
    if (window.matchMedia && matchMedia('(hover:hover)').matches) setTimeout(() => g('aiText').focus(), 300);
  }

  function wire() {
    document.addEventListener('click', (e) => {
      const t = e.target; if (!t || !t.closest) return;
      if (t.closest('[data-ai-open]')) return openAI();
      const chip = t.closest('[data-ai-chip]'); if (chip) return send(chip.dataset.aiChip);
      if (t.closest('[data-ai-send]')) return send(g('aiText').value);
      if (t.closest('[data-ai-cfg]')) return g('aiCfg').classList.toggle('open');
      if (t.closest('[data-ai-savekey]')) {
        const v = g('aiKeyInput').value.trim();
        if (!/^sk-ant-/.test(v)) return toast('Kunci Anthropic berawalan sk-ant-');
        try { localStorage.setItem(KEY, v); } catch (er) { return toast('Gagal menyimpan kunci'); }
        g('aiKeyInput').value = ''; g('aiCfg').classList.remove('open'); refreshMode(); toast('Claude diaktifkan'); return;
      }
      if (t.closest('[data-ai-clearkey]')) { try { localStorage.removeItem(KEY); } catch (er) {} chat.length = 0; refreshMode(); toast('Kunci dihapus, kembali ke mode lokal'); }
    });
    g('aiText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(g('aiText').value); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') g('aiModal').classList.remove('active'); });
  }

  // ---------- Motion: angka saldo menghitung naik ----------
  function countUp(el) {
    let prev = null;
    new MutationObserver(() => {
      const txt = el.textContent;
      if (txt === el._shown) return;
      const m = /^(-?)Rp ([\d.]+)$/.exec(txt);
      if (!m) { prev = null; return; }
      const to = (m[1] ? -1 : 1) * Number(m[2].replace(/\./g, '')), from = prev;
      prev = to; cancelAnimationFrame(el._raf);
      if (from === null || from === to || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      const t0 = performance.now(), D = 600;
      (function step(now) {
        const k = Math.min(1, (now - t0) / D), v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        el._shown = k < 1 ? (v < 0 ? '-' : '') + 'Rp ' + Math.abs(v).toLocaleString('id-ID') : txt;
        el.textContent = el._shown;
        if (k < 1) el._raf = requestAnimationFrame(step);
      })(t0);
    }).observe(el, { childList: true, characterData: true, subtree: true });
    const m0 = /^(-?)Rp ([\d.]+)$/.exec(el.textContent); if (m0) prev = (m0[1] ? -1 : 1) * Number(m0[2].replace(/\./g, ''));
  }

  window.KasakuAgent = { answerLocal, context, agg };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => {
      if (!g('aiModal')) return;
      wire(); refreshMode();
      ['totalBalanceDisplay', 'periodIncomeDisplay', 'periodExpenseDisplay'].forEach((id) => { const el = g(id); if (el && window.MutationObserver) countUp(el); });
    });
  }
})();
