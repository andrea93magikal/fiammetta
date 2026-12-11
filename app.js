'use strict';
if (!window.supabase) { document.getElementById('app').innerHTML = '<div class="loading">Non riesco a caricare la libreria di collegamento al database (supabase-js). Controlla la connessione e ricarica la pagina.</div>'; throw new Error('supabase-js non caricata'); }
// =====================================================================
// FIAMMETTA · amministrazione e finanza di Magikal srl · v1.1
// Una sola pagina: legge Supabase (copie di sola lettura del gestionale NTS
// + tabelle dell'app) e scrive solo nelle tabelle dell'app (rate, piani,
// saldi banca, mappa conti, parametri, incassi/pagamenti segnati, regole
// di incasso). Mai nel gestionale.
// =====================================================================
const C = window.FIAMMETTA_CONFIG;
const S = { sb: null, email: '', me: null, view: 'oggi', docTab: 'da_fare', bancheTab: 'pos', crMese: null, crN: 12, docFiltro: '', data: null, loadedAt: 0, modal: null, setPwd: false,
  filtroRate: 'piani', annoCE: null, mappa: null, cercaConto: '', soloMov: true, busy: false,
  partite: { tab: 'incassi', filtro: 'tutto', cerca: '', pfFiltro: 'aperte' }, clienti: null, dett: null };
const VISTE = [['oggi', 'Oggi'], ['partite', 'Crediti e debiti'], ['scadenziario', 'Scadenziario'], ['banche', 'Banche e PFN'], ['documenti', 'Documenti'], ['ce', 'Conto economico'], ['andamento', 'Andamento'], ['stato', 'Stato dati'], ['impostazioni', 'Impostazioni']];
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// de-DE: stesso formato italiano (punto per le migliaia, virgola per i decimali) ma raggruppa anche i numeri a 4 cifre
const n0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const n2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = v => (v == null || isNaN(v)) ? '–' : n0.format(Math.round(v) || 0) + ' €';
const eur2 = v => (v == null || isNaN(v)) ? '–' : n2.format(Math.abs(v) < 0.005 ? 0 : v) + ' €';
const pct = (a, b) => (!b || a == null) ? '–' : (100 * a / b).toFixed(1).replace('.', ',') + '%';
const fmtD = d => d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('it-IT') : '–';
const fmtDT = d => d ? new Date(d).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
function isoLocal(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function addDays(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoLocal(d); }
function addMonths(iso, n) { const d = new Date(iso + 'T00:00:00'); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return isoLocal(d); }
const giorni = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
// Importi: un solo separatore (punto o virgola) è il separatore decimale; se ci sono entrambi vale l'ultimo («1.234,56» e «1,234.56»); più punti = migliaia
const num = v => { let t = String(v == null ? '' : v).replace(/[\s€]/g, ''); if (!t) return null;
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) t = t.replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const x = parseFloat(t); return isNaN(x) ? null : x; };
const sum = (arr, f) => arr.reduce((a, r) => a + (Number(f ? f(r) : r) || 0), 0);
let OGGI = isoLocal(); // si riaggiorna a ogni lettura dei dati: dopo la mezzanotte «oggi» cambia anche con la pagina rimasta aperta
let toastT; function toast(msg, ms) { let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); } t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms || 2800); }

// ---------- Lettura dati ----------
async function all(table, build) {
  let out = [], from = 0; const page = 1000;
  for (;;) {
    let q = S.sb.from(table).select('*'); if (build) q = build(q);
    const { data, error } = await q.range(from, from + page - 1);
    if (error) throw error;
    out = out.concat(data || []); if (!data || data.length < page) break; from += page;
  }
  return out;
}
async function loadAll() {
  OGGI = isoLocal();
  const [stato, ce, sp, banche, rate, piani, scad, par, saldi, team, movimenti, regole, proforme, stimaBanca, nuovi, anagBanche, fidi, ccUtil, oneri, uniti, castBanca, castMov, castRiba, castNts, cOrdini, cBolle, cFatture, cIncassi, docF24, antic, dilaz] = await Promise.all([
    S.sb.rpc('stato_dati').then(r => { if (r.error) throw r.error; return r.data; }),
    all('v_ce_mese'), all('v_sp_saldi'), all('v_banche_saldi'),
    all('v_rate', q => q.order('scadenza').order('n')), all('piani', q => q.order('tipo').order('nome')),
    all('v_scadenze_aperte', q => q.order('datsca')), all('parametri'),
    S.sb.from('saldi_banca').select('*').order('data', { ascending: false }).order('banca').limit(80).then(r => { if (r.error) throw r.error; return r.data; }),
    all('team'),
    all('movimenti_app', q => q.eq('stato', 'attesa').order('data', { ascending: false })),
    all('regole_incasso'), all('v_proforme', q => q.order('datdoc', { ascending: false })),
    all('v_banca_stima'), all('v_banca_nuovi', q => q.order('dataoperaz', { ascending: false })),
    all('erp_banche', q => q.order('codice')), all('fidi_banca'), all('v_cc_utilizzo'), all('v_oneri_banca'),
    all('conti_uniti').catch(() => []),
    all('v_castelletti_banca').catch(() => []), all('v_castelletti_mov', q => q.order('dataoperaz', { ascending: false }).order('progr', { ascending: false })).catch(() => []),
    all('v_castelletti_riba').catch(() => []), all('v_castelletti_nts', q => q.order('datreg').order('numreg').order('riga')).catch(() => []),
    all('v_catena_ordini').catch(() => []), all('v_catena_bolle').catch(() => []), all('v_catena_fatture').catch(() => []), all('v_incassi_banca').catch(() => []),
    all('documenti_f24', q => q.order('caricato_il', { ascending: false })).catch(() => []),
    all('anticipi_presentati', q => q.order('data_presentazione', { ascending: false }).order('creato_il', { ascending: false })).catch(() => []),
    all('dilazioni', q => q.order('creato_il', { ascending: false })).catch(() => [])
  ]);
  const P = {}; par.forEach(p => P[p.chiave] = typeof p.valore === 'number' ? p.valore : num(p.valore));
  const R = {}; regole.forEach(r => R[r.conto] = r);
  S.data = { stato, ce, sp, banche, rate, piani, scad, par, P, saldi, team, movimenti, regole, R, proforme, stimaBanca, nuovi, anagBanche, fidi, ccUtil, oneri, uniti,
    cast: { banca: castBanca, mov: castMov, riba: castRiba, nts: castNts },
    catena: { ordini: cOrdini, bolle: cBolle, fatture: cFatture, incassi: cIncassi }, docF24, antic, dilazioni: dilaz };
  S.data.doc = await caricaDoc(true); S._crConf = null;
  collegaCatena();
  await riconcilia();
  arricchisci();
  S.loadedAt = Date.now();
}
async function reloadRate() { S.data.rate = await all('v_rate', q => q.order('scadenza').order('n')); S.data.piani = await all('piani', q => q.order('tipo').order('nome')); arricchisci(); }
async function reloadDocF24() { S.data.docF24 = await all('documenti_f24', q => q.order('caricato_il', { ascending: false })); }
async function reloadAntic() { S.data.antic = await all('anticipi_presentati', q => q.order('data_presentazione', { ascending: false }).order('creato_il', { ascending: false })); }
async function reloadDilazioni() { S.data.dilazioni = await all('dilazioni', q => q.order('creato_il', { ascending: false })); await reloadMovimenti(); }
async function reloadMovimenti() { S.data.movimenti = await all('movimenti_app', q => q.eq('stato', 'attesa').order('data', { ascending: false })); await riconcilia(); arricchisci(); }

// Collega gli incassi segnati in Fiammetta alle partite e chiude quelli che NTS ha ormai registrato
async function riconcilia() {
  const D = S.data, aperte = new Map(D.scad.map(s => [s.chiave, s]));
  const chiudi = [], collega = [];
  for (const m of D.movimenti) {
    if (m.chiave_partita) {
      const s = aperte.get(m.chiave_partita);
      // pagamento di una rata di dilazione: NTS lo ha registrato quando il residuo della partita è sceso almeno dell'importo pagato
      if (!s || (m.rata_n != null && m.residuo_nts != null && Math.abs(Number(s.importo)) <= Number(m.residuo_nts) - Number(m.importo) + 0.5)) chiudi.push(m.id);
      continue;
    }
    if (m.chiave_doc) {
      const pf = D.proforme.find(p => p.chiave === m.chiave_doc);
      if (!pf) continue;
      if (pf.fatture && pf.fatture.length) {
        // la fattura vera e' uscita (collegata dalla catena ordine → bolla → fattura): la sua partita aperta prende l'incasso segnato;
        // se la fattura non ha piu' partite aperte NTS ha gia' registrato l'incasso
        const part = pf.fatture.flatMap(partiteDellaFattura);
        const cand = part.find(s => !D.movimenti.some(x => x.chiave_partita === s.chiave));
        if (cand) { m.chiave_partita = cand.chiave; collega.push(m); }
        else if (!part.length) chiudi.push(m.id);
      }
    }
  }
  try {
    for (const m of collega) await S.sb.from('movimenti_app').update({ chiave_partita: m.chiave_partita }).eq('id', m.id);
    if (chiudi.length) { await S.sb.from('movimenti_app').update({ stato: 'riconciliato', riconciliato_il: new Date().toISOString() }).in('id', chiudi); D.movimenti = D.movimenti.filter(m => !chiudi.includes(m.id)); }
  } catch (e) { console.error('riconciliazione', e); }
}
// ---------- Catena proforma → ordine → bolla → fattura → incasso ----------
// In NTS la proforma non genera nulla: è solo il documento che si manda al cliente per farsi pagare. Il percorso vero è
// ordine cliente (impegno) → bolla (nata dall'ordine) → fattura (anche differita) → incasso. NTS conosce i collegamenti
// ordine → bolla e bolla → fattura (viste v_catena_*); manca proforma → ordine, che si ricostruisce per importo e data.
// Ogni ordine, bolla e fattura serve a una sola proforma e si parte dagli importi più vicini: a 1 centesimo di distanza
// stanno due proforme diverse dello stesso cliente (Grimaldi n. 78 e n. 85), che un confronto «circa uguale» confondeva.
const TOL_ESATTA = () => 0.05, TOL_PICCOLA = t => Math.max(1, t * 0.01), TOL_LARGA = t => Math.max(10, t * 0.06);
function abbina(L, R, cand, tols) {
  const out = new Map(), usati = new Set();
  tols.forEach(tol => {
    const coppie = [];
    L.forEach(l => { if (out.has(l)) return; R.forEach(r => { if (usati.has(r)) return; const x = cand(l, r); if (!x) return; const diff = Math.round(Math.abs(x.a - x.b) * 100) / 100; if (diff <= tol(x.a)) coppie.push({ l, r, diff, dd: x.dd }); }); });
    coppie.sort((u, v) => u.diff - v.diff || u.dd - v.dd);
    coppie.forEach(q => { if (!out.has(q.l) && !usati.has(q.r)) { out.set(q.l, q.r); usati.add(q.r); } });
  });
  return out;
}
const partiteDellaFattura = f => S.data.scad.filter(s => s.tipo_cf === 'C' && s.conto === f.conto && s.numdoc === f.numdoc && (s.alfdoc || '') === (f.serie || '') && String(s.datdoc || '').slice(0, 4) === String(f.anno));
function collegaCatena() {
  const D = S.data, K = D.catena || {}, n_ = x => Number(x) || 0, PF = D.proforme;
  const ordini = (K.ordini || []).map(o => ({ ...o, totdoc: n_(o.totdoc), bolle: [], proforma: null }));
  const bolle = (K.bolle || []).map(b => ({ ...b, totdoc: n_(b.totdoc), ordiniObj: [], fatturaObj: null, direttaA: null }));
  const fatture = (K.fatture || []).map(f => ({ ...f, totdoc: n_(f.totdoc), aperto: n_(f.aperto) }));
  const ordK = new Map(ordini.map(o => [o.chiave, o])), fatK = new Map(fatture.map(f => [f.chiave, f]));
  // collegamenti esatti di NTS: righe della bolla → ordine, bolla → fattura
  bolle.forEach(b => { (b.ordini || []).forEach(k => { const o = ordK.get(k); if (o) { o.bolle.push(b); b.ordiniObj.push(o); } }); if (b.fattura) b.fatturaObj = fatK.get(b.fattura) || null; });
  PF.forEach(p => { p.totdoc = Number(p.totdoc); p.ordine = null; p.bolle = []; p.fatture = []; p.doppia = null; p.via = {}; });
  // 1. proforma → ordine: stesso cliente, ordine entro 300 giorni prima (o 15 dopo), importi più vicini per primi
  abbina(PF, ordini, (p, o) => p.conto === o.conto && o.datord <= addDays(p.datdoc, 15) && o.datord >= addDays(p.datdoc, -300) ? { a: p.totdoc, b: o.totdoc, dd: Math.abs(giorni(o.datord, p.datdoc)) } : null, [TOL_ESATTA, TOL_PICCOLA, TOL_LARGA])
    .forEach((o, p) => { p.ordine = o; o.proforma = p; });
  // 2. ordine → bolla: dove NTS non ha il collegamento (la maggior parte delle bolle) per importo; proforma senza ordine → bolla per importo
  abbina(ordini.filter(o => o.proforma && o.flevas === 'S' && !o.bolle.length), bolle.filter(b => !b.ordiniObj.length),
    (o, b) => o.conto === b.conto && b.datdoc >= addDays(o.datord, -3) && b.datdoc <= addDays(o.datord, 330) ? { a: o.totdoc, b: b.totdoc, dd: Math.abs(giorni(o.datord, b.datdoc)) } : null, [TOL_ESATTA, TOL_PICCOLA])
    .forEach((b, o) => { o.bolle.push(b); b.ordiniObj.push(o); });
  PF.forEach(p => { if (p.ordine) p.bolle = p.ordine.bolle; });
  abbina(PF.filter(p => !p.ordine), bolle.filter(b => b.ordiniObj.every(o => !o.proforma)),
    (p, b) => p.conto === b.conto && b.datdoc >= addDays(p.datdoc, -3) && b.datdoc <= addDays(p.datdoc, 240) ? { a: p.totdoc, b: b.totdoc, dd: Math.abs(giorni(p.datdoc, b.datdoc)) } : null, [TOL_ESATTA, TOL_PICCOLA, TOL_LARGA])
    .forEach((b, p) => { b.direttaA = p; p.bolle = [b]; p.ordine = b.ordiniObj[0] || null; p.via.bolla = true; });
  // proforma rimasta senza collegamenti ma con un candidato già preso da un'altra proforma: è una doppia (proforma rifatta)
  PF.filter(p => !p.ordine && !p.bolle.length).forEach(p => {
    const o = ordini.find(o => o.proforma && o.proforma !== p && o.conto === p.conto && o.datord <= addDays(p.datdoc, 15) && o.datord >= addDays(p.datdoc, -300) && Math.abs(o.totdoc - p.totdoc) <= TOL_LARGA(p.totdoc));
    const b = bolle.find(b => b.direttaA && b.direttaA !== p && b.conto === p.conto && b.datdoc >= addDays(p.datdoc, -3) && b.datdoc <= addDays(p.datdoc, 240) && Math.abs(b.totdoc - p.totdoc) <= TOL_LARGA(p.totdoc));
    p.doppia = o ? o.proforma : b ? b.direttaA : null;
  });
  // 3. bolla → fattura: il collegamento esatto c'è solo per le bolle da maggio 2026; prima, per importo
  const catB = [...new Set(PF.flatMap(p => p.bolle))], usateF = new Set(bolle.map(b => b.fatturaObj).filter(Boolean));
  abbina(catB.filter(b => b.flfatt === 'S' && !b.fatturaObj), fatture.filter(f => !usateF.has(f)),
    (b, f) => b.conto === f.conto && f.datdoc >= b.datdoc && f.datdoc <= addDays(b.datdoc, 150) ? { a: b.totdoc, b: f.totdoc, dd: Math.abs(giorni(b.datdoc, f.datdoc)) } : null, [TOL_ESATTA, TOL_PICCOLA, TOL_LARGA])
    .forEach((f, b) => { b.fatturaObj = f; });
  PF.forEach(p => { p.fatture = [...new Set(p.bolle.map(b => b.fatturaObj).filter(Boolean))]; });
  const usateF2 = new Set([...usateF, ...PF.flatMap(p => p.fatture)]);
  abbina(PF.filter(p => p.ordine && p.ordine.flevas === 'S' && !p.bolle.length), fatture.filter(f => !usateF2.has(f)),
    (p, f) => p.conto === f.conto && f.datdoc >= addDays(p.datdoc, -3) && f.datdoc <= addDays(p.datdoc, 240) ? { a: p.totdoc, b: f.totdoc, dd: Math.abs(giorni(p.datdoc, f.datdoc)) } : null, [TOL_ESATTA, TOL_PICCOLA, TOL_LARGA])
    .forEach((f, p) => { p.fatture = [f]; });
  // tappa raggiunta dalla proforma
  PF.forEach(p => {
    p.spedita_il = p.bolle.length ? p.bolle.map(b => b.datdoc).sort()[0] : null;
    p.fatturata_il = p.fatture.length ? p.fatture.map(f => f.datdoc).sort()[0] : null;
    p.tappa = p.fatture.length ? (sum(p.fatture, f => f.aperto) > 0.005 ? 'fatturata' : 'chiusa')
      : p.bolle.length ? (p.bolle.some(b => b.flfatt === 'S') ? 'fatturata' : 'spedita')
      : p.doppia ? 'doppia' : p.ordine ? (p.ordine.flevas === 'S' ? 'evasa_nd' : 'da_spedire') : 'senza_ordine';
  });
  // abitudine di pagamento per cliente: dall'incasso delle fatture chiuse rispetto alla data della bolla
  const ab = {};
  bolle.forEach(b => { const f = b.fatturaObj; if (!f || f.aperto > 0.005 || !f.incassata_il) return; const x = ab[b.conto] || (ab[b.conto] = { n: 0, dopo: 0, ritardi: [] }); const d = giorni(b.datdoc, f.incassata_il); x.n++; if (d > 2) { x.dopo++; x.ritardi.push(d); } });
  Object.values(ab).forEach(x => { x.ritardi.sort((u, v) => u - v); x.mediana = x.ritardi.length ? x.ritardi[Math.floor(x.ritardi.length / 2)] : 0; x.dopoSolito = x.dopo * 2 >= x.n; });
  D.abitudini = ab;
}
// Incassi delle proforme ancora da incassare: accrediti in banca che NTS non ha ancora registrato (uno a uno, per importo e nome)
// e incassi registrati in NTS ma non abbinati a una fattura. Un accredito già registrato ha chiuso una fattura: non paga una proforma aperta.
function pagamentiProforme() {
  const D = S.data, nuovi = D.nuovi || [];
  const riconosciuti = new Set(nuovi.filter(m => m.abb).map(m => m.codice_banca + '|' + m.progr));
  const txt = m => ' ' + norm((m.descr1 || '') + ' ' + (m.descr2 || '')) + ' ';
  const pool = [
    ...((D.catena && D.catena.incassi) || []).filter(m => !m.registrato && !riconosciuti.has(m.codice_banca + '|' + m.progr) && !/antic|finanz|mutuo|prestito/i.test((m.descr1 || '') + ' ' + (m.descr2 || '')))
      .map(m => ({ m, importo: Number(m.importo), data: m.dataoperaz, testo: txt(m) })),
    ...D.scad.filter(s => s.daAbbinare && s.tipo_cf === 'C' && s.importo < 0 && !s.copertura).map(s => ({ s, conto: s.conto, importo: -s.importo, data: String(s.datdoc || s.datsca).slice(0, 10) }))
  ];
  const daPag = D.proforme.filter(p => !p.copertura && ['da_spedire', 'spedita', 'senza_ordine', 'evasa_nd'].includes(p.tappa));
  abbina(daPag, pool, (p, x) => {
    if (x.data < addDays(p.datdoc, -2) || x.data > OGGI) return null;
    if (x.conto) { if (x.conto !== p.conto) return null; } else if (!nomeIn(p.controparte, x.testo) && Math.abs(p.totdoc - x.importo) > 0.05) return null;
    return { a: p.totdoc, b: x.importo, dd: Math.abs(giorni(p.datdoc, x.data)) };
  }, [TOL_ESATTA, t => Math.max(2, t * 0.006)]).forEach((x, p) => {
    p.pagata = x.data; p.pagata_da = x.m ? 'banca' : 'nts';
    if (x.m) { p.banca_pag = x.m; const n = nuovi.find(y => y.codice_banca === x.m.codice_banca && y.progr === x.m.progr); if (n) n.abb = { tipo: 'proforma', nome: p.controparte, rif: 'proforma ' + p.numdoc }; }
  });
}
// Stato della proforma per l'elenco e per i totali
//  attesa = ordine non ancora spedito e nessun pagamento · da_fatturare = spedita, non ancora fatturata e non pagata (entrambe contano come da incassare)
//  pagata = pagamento visto, merce da spedire o da fatturare · fatturata = il credito è già nelle fatture · chiusa = fattura incassata
//  doppia = proforma rifatta · verifica = nessun collegamento sicuro
function statoProforme() {
  const D = S.data;
  D.proforme.forEach(p => {
    const t = p.tappa, ab = D.abitudini[p.conto];
    p.abitudine = ab ? (ab.dopoSolito ? 'dopo' : 'prima') : null; p.abitudineDati = ab || null;
    // fattura ancora aperta in NTS ma già pagata con un acconto non abbinato: per Andrea la proforma è chiusa
    p.accontata = t === 'fatturata' && p.fatture.length > 0 && p.fatture.every(f => { const part = partiteDellaFattura(f); return part.length > 0 && part.every(x => x.accontoDa); });
    p.stato = p.copertura ? ((p.copertura.stato === 'annullato' || Number(p.copertura.importo) === 0) ? 'annullata' : 'incassata')
      : t === 'chiusa' || p.accontata ? 'chiusa' : t === 'fatturata' ? 'fatturata' : t === 'doppia' ? 'doppia' : p.pagata ? 'pagata'
      : t === 'da_spedire' ? 'attesa' : t === 'spedita' ? 'da_fatturare'
      : t === 'senza_ordine' ? (giorni(p.datdoc, OGGI) > 120 ? 'verifica' : 'attesa') : 'verifica';
    // quando si incassa: chi paga di solito dopo la consegna, dopo la consegna prevista (più i giorni di ritardo abituali); gli altri subito
    p.atteso = OGGI;
    if (p.abitudine === 'dopo' && (p.stato === 'attesa' || p.stato === 'da_fatturare')) {
      const base = p.stato === 'da_fatturare' ? p.spedita_il : (p.ordine && p.ordine.datcons) || OGGI;
      p.atteso = addDays(base > OGGI ? base : OGGI, ab.mediana);
    }
  });
}
// Calcoli derivati su partite e proforme (coperture, date attese, piani di rientro, movimenti bancari riconosciuti)
const norm = s =>(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const PAROLE_VUOTE = ['srl', 'spa', 'snc', 'sas', 'unipersonale', 'societa', 'socio', 'unico', 'store', 'group', 'italia'];
const nomeIn = (nome, testo) => norm(nome).split(' ').filter(w => w.length > 3 && !PAROLE_VUOTE.includes(w)).slice(0, 2).some(w => testo.includes(' ' + w + ' '));
const docRif = s => (s.daAbbinare ? (s.accontoPer ? 'da abbinare a ft ' + s.accontoPer.numdoc : 'da abbinare') : s.apertura ? 'saldo 2025' : (s.numdoc ? 'ft ' + s.numdoc : '')) + (s.tr && s.tr.n ? ` · rata ${s.tr.n}/${s.tr.tot}` : '');
// Dilazioni concordate (tabella dilazioni): la partita si divide nelle rate accordate con la controparte. Il residuo aperto in NTS, meno i pagamenti
// segnati a mano che NTS non ha ancora registrato, si assegna alle rate dall'ultima alla prima: le rate già pagate escono da sole, quelle
// scoperte restano. Quello che nessuna rata copre (rate inserite per meno del residuo) resta con la scadenza originale: nulla sparisce in silenzio.
const r2 = v => Math.round(v * 100) / 100;
const assorbito = (m, R) => m.residuo_nts != null && R <= Number(m.residuo_nts) - Number(m.importo) + 0.5;
function espandiDilazioni(dilMap) {
  const D = S.data; D.scadX = [];
  D.scad.forEach(s => {
    s.dil = null; const d = dilMap[s.chiave];
    if (!d || s.piano || s.daAbbinare || s.accontoDa || s.accontoPer || !Array.isArray(d.rate) || !d.rate.length) { D.scadX.push(s); return; }
    const segno = s.importo < 0 ? -1 : 1, R = Math.abs(s.importo);
    const pend = D.movimenti.filter(m => m.stato === 'attesa' && m.chiave_partita === s.chiave && !assorbito(m, R)), pendTot = r2(sum(pend, m => m.importo)), rest = Math.max(0, r2(R - pendTot));
    const tr = d.rate.slice().sort((a, b) => String(a.data).localeCompare(String(b.data))).map((t, i) => ({ n: i + 1, data: String(t.data).slice(0, 10), importo: Number(t.importo) || 0, aperto: 0 }));
    let r = rest, extra = 0;
    for (let i = tr.length - 1; i >= 0 && r > 0.004; i--) { const q = Math.min(tr[i].importo, r); tr[i].aperto = q; r = r2(r - q); }
    if (r > 0.004) { if (r <= 1) tr[tr.length - 1].aperto = r2(tr[tr.length - 1].aperto + r); else extra = r; }
    for (let i = 0; i < tr.length - 1; i++) if (tr[i].aperto > 0.004 && tr[i].aperto <= 1 && tr[i].aperto < tr[i].importo) { tr[i + 1].aperto = r2(tr[i + 1].aperto + tr[i].aperto); tr[i].aperto = 0; } // briciole di arrotondamento
    const righe = tr.filter(t => t.aperto > 0.004).map(t => ({ ...s, kx: s.chiave + '#' + t.n, importo: segno * t.aperto, datsca: t.data, attesa: t.data, ritardo: giorni(t.data, OGGI), datscaNTS: s.datsca, tr: { n: t.n, tot: tr.length, importoRata: t.importo, data: t.data }, dilazione: d, copertura: null, banca_pag: null }));
    if (extra > 0.004) righe.push({ ...s, kx: s.chiave + '#x', importo: segno * extra, datscaNTS: s.datsca, tr: { n: 0, tot: tr.length, importoRata: extra }, dilazione: d, copertura: null, banca_pag: null });
    s.dil = { d, tr, pend, pendTot, rest, extra, righe, residuoNTS: R };
    righe.forEach(x => D.scadX.push(x));
  });
}
function arricchisci() {
  const D = S.data;
  const dilMap = {}; (D.dilazioni || []).forEach(d => { if (d.stato === 'attiva') dilMap[d.chiave_partita] = d; });
  const copertaPartita = {}, copertaDoc = {};
  // un pagamento segnato su una partita con dilazione è il pagamento di una rata: non copre l'intera partita (la partita si divide in rate, vedi espandiDilazioni)
  D.movimenti.forEach(m => { if (m.chiave_partita && !dilMap[m.chiave_partita]) copertaPartita[m.chiave_partita] = m; if (m.chiave_doc) copertaDoc[m.chiave_doc] = m; });
  const pianiForn = D.piani.filter(p => p.tipo === 'fornitore' && p.stato === 'attivo');
  const inPiano = nome => { const n = norm(nome); if (!n) return null; return pianiForn.find(p => { const c = norm(p.controparte || p.nome); const k = c.split(' ')[0]; return c && ((' ' + n + ' ').includes(' ' + c + ' ') || (n.length > 3 && (' ' + c + ' ').includes(' ' + n + ' ')) || (k.length > 3 && (n === k || n.startsWith(k + ' ')))); }); };
  D.scad.forEach(s => {
    s.importo = Number(s.importo); s.copertura = copertaPartita[s.chiave] || null; s.banca_pag = null; s.accontoDa = null; s.accontoPer = null;
    s.daAbbinare = /\|1900\|/.test(s.chiave); // pagamento o incasso registrato in NTS senza abbinarlo alla fattura
    s.apertura = /\|2025\|\|9999\|/.test(s.chiave) || (s.numdoc === 0 && s.datsca <= '2026-01-01' && !s.daAbbinare);
    const r = D.R[s.conto];
    s.attesa = (s.tipo_cf === 'C' && r) ? addDays(r.base === 'scadenza' ? s.datsca : (s.datdoc || s.datsca), r.giorni) : s.datsca;
    s.ritardo = giorni(s.attesa, OGGI);
    s.piano = s.tipo_cf === 'F' ? inPiano(s.controparte) : null;
  });
  // Acconti e incassi che NTS ha registrato senza abbinarli alla fattura (partite «da abbinare»): se l'importo coincide con una fattura aperta
  // dello stesso cliente, la fattura è già pagata. Si abbinano uno a uno e le due partite si compensano (stessa data attesa, così cadono nello stesso gruppo).
  abbina(D.scad.filter(s => s.tipo_cf === 'C' && s.daAbbinare && s.importo < 0 && !s.copertura),
    D.scad.filter(s => s.tipo_cf === 'C' && !s.daAbbinare && !s.apertura && s.importo > 0 && !s.copertura),
    (c, f) => c.conto === f.conto ? { a: -c.importo, b: f.importo, dd: Math.abs(giorni(c.datdoc || c.datsca, f.datdoc || f.datsca)) } : null, [TOL_ESATTA])
    .forEach((f, c) => { f.accontoDa = c; c.accontoPer = f; c.attesa = f.attesa; c.ritardo = f.ritardo; });
  espandiDilazioni(dilMap);
  D.proforme.forEach(p => { p.totdoc = Number(p.totdoc); p.copertura = copertaDoc[p.chiave] || null; p.banca_pag = null; p.pagata = null; p.pagata_da = null; });
  // Movimenti bancari importati in NTS dopo l'ultima registrazione: li riconosco per importo (e nome, se c'è nella descrizione).
  // Una partita riconosciuta esce da scaduti e scadenze: il movimento è già nella liquidità stimata.
  const usate = new Set(), nuovi = D.nuovi || [];
  nuovi.forEach(m => { m.abb = null; m.manuale = null; m.addebito = Number(m.addebito) || 0; m.accredito = Number(m.accredito) || 0; });
  // Incassi e pagamenti segnati a mano che la banca ha poi importato: stesso verso, stessa banca, importo uguale al centesimo e date vicine
  // (± FINESTRA_MANUALE giorni) sono lo stesso movimento. Si abbinano uno a uno e il segnato a mano NON si somma alla banca (vedi posizione()).
  D.movimenti.forEach(x => { x.inBanca = null; });
  D.movimenti.filter(x => x.stato === 'attesa' && x.banca !== 'Cassa').slice().sort((a, b) => String(a.data).localeCompare(String(b.data))).forEach(x => {
    const k = x.tipo === 'incasso' ? 'accredito' : 'addebito', imp = Number(x.importo) || 0, dd = m => Math.abs(giorni(String(x.data).slice(0, 10), String(m.dataoperaz).slice(0, 10)));
    const c = nuovi.filter(m => !m.manuale && m[k] > 0 && Math.abs(m[k] - imp) < 0.01 && (!x.banca || nomeBanca(m.banca) === x.banca) && dd(m) <= FINESTRA_MANUALE).sort((a, b) => dd(a) - dd(b))[0];
    if (c) { c.manuale = x; x.inBanca = c; c.abb = { tipo: 'segnato a mano', nome: x.controparte || '', rif: 'segnato in Fiammetta il ' + fmtD(x.data) }; }
  });
  const forn = D.scadX.filter(s => s.tipo_cf === 'F' && s.importo < 0 && !s.piano && !s.copertura);
  const cli = D.scadX.filter(s => s.tipo_cf === 'C' && s.importo > 0 && !s.copertura && !s.accontoDa);
  nuovi.filter(m => m.addebito > 0 && !m.manuale).forEach(m => {
    const c = forn.filter(s => !usate.has(s.kx || s.chiave) && Math.abs(-s.importo - m.addebito) < 0.01 && giorni(s.datsca, m.dataoperaz) <= 45 && giorni(s.datsca, m.dataoperaz) >= -10)
      .sort((a, b) => Math.abs(giorni(a.datsca, m.dataoperaz)) - Math.abs(giorni(b.datsca, m.dataoperaz)))[0];
    if (c) { usate.add(c.kx || c.chiave); c.banca_pag = m; m.abb = { tipo: 'fornitore', nome: c.controparte, rif: docRif(c) }; }
  });
  nuovi.filter(m => m.accredito > 0 && !m.manuale).forEach(m => {
    const testo = ' ' + norm((m.descr1 || '') + ' ' + (m.descr2 || '')) + ' ';
    const cand = cli.filter(s => !usate.has(s.kx || s.chiave) && Math.abs(s.importo - m.accredito) < 0.01 && giorni(s.datsca, m.dataoperaz) <= 240 && giorni(s.datsca, m.dataoperaz) >= -90);
    const c = cand.find(s => nomeIn(s.controparte, testo)) || cand[0];
    if (c) { usate.add(c.kx || c.chiave); c.banca_pag = m; m.abb = { tipo: 'cliente', nome: c.controparte, rif: docRif(c) }; }
  });
  pagamentiProforme();
  statoProforme();
}
const scadX = () => S.data.scadX || S.data.scad;
const partiteC = () => scadX().filter(s => s.tipo_cf === 'C' && !s.copertura && !s.banca_pag);
const partiteF = () => scadX().filter(s => s.tipo_cf === 'F' && !s.copertura && !s.banca_pag);
// fornitori: importi lordi, solo le partite in avere (decisione del 06/11: i saldi in dare non si analizzano)
const debitiF = () => partiteF().filter(s => s.importo < 0);
const proformeAttese = () => S.data.proforme.filter(p => p.stato === 'attesa' || p.stato === 'da_fatturare');

// ---------- Calcoli ----------
// Posizione contabile e stimata. La stima si fa CONTO PER CONTO: saldo contabile + movimenti bancari importati in NTS
// dopo l'ultima registrazione di quel conto + incassi/pagamenti segnati in Fiammetta dopo l'ultimo movimento importato.
// Poi: liquidità bancaria = c/c in attivo + accantonamenti; liquidità totale = bancaria + cassa contanti.
// Gli effetti SBF presentati (conti «c/incassi» in dare) non sono liquidità; se il conto è in avere gli effetti
// sono già stati accreditati in anticipo e il saldo è un debito verso la banca, come gli anticipi.
// La «carta di credito» è un conto transitorio e non entra nella liquidità.
// Conti uniti (tabella conti_uniti): per Cassa Padana il saldo del c/c è c/c + conto «c/incassi» (conto unico, indicazione di Andrea 09/11/2026):
// il conto unito entra nella riga del c/c e non conta più come effetti SBF. I movimenti banca contano solo quelli del c/c (rapporto 1 del file CBI).
// Il saldo dichiarato dalla banca nel file CBI (ctrl) serve da controllo: lo scarto = saldo Fiammetta senza segnati a mano − saldo della banca.
// Anticipi (tabella rapporti_banca): per i rapporti del file CBI di Cassa Padana l'utilizzo reale è il saldo dichiarato dalla banca, se il file è recente
// (FRESCO_BANCA giorni): sostituisce il saldo contabile NTS, che si aggiorna solo quando Miriam registra gli anticipi (e spesso sul conto sbagliato).
const FRESCO_BANCA = 10, FERMO_NTS = 30, GIORNI_ANTICIPO = 120, FINESTRA_MANUALE = 10;
function posizione() {
  const D = S.data, sp = D.sp, stima = D.stimaBanca || [];
  const righe = D.banche.map(b => ({ conto: b.conto, descrizione: b.descrizione, categoria: b.categoria, ultima_registrazione: b.ultima_registrazione, contabile: Number(b.saldo) || 0, mov: 0, app: 0, nApp: 0, info: null, uniti: [], ctrl: null }));
  (D.uniti || []).forEach(u => {
    const i = righe.findIndex(y => Number(y.conto) === Number(u.conto_unito)), r = righe.find(y => Number(y.conto) === Number(u.conto_cc));
    if (i < 0 || !r) return;
    const x = righe.splice(i, 1)[0]; r.contabileCC = (r.contabileCC != null ? r.contabileCC : r.contabile); r.contabile += x.contabile;
    r.uniti.push({ conto: x.conto, descrizione: x.descrizione, contabile: x.contabile, ultima_registrazione: x.ultima_registrazione, nota: u.nota });
  });
  stima.forEach(x => {
    const r = righe.find(y => y.conto === x.sottoconto); if (!r) return;
    r.info = x; r.mov = Number(x.accrediti_dopo || 0) - Number(x.addebiti_dopo || 0);
    // il saldo della banca confronta bene solo se il file arriva fino all'ultimo giorno con movimenti
    if (x.saldo_banca != null && x.data_saldo_banca && (!x.ultimo_movimento || x.data_saldo_banca >= x.ultimo_movimento)) r.ctrl = { saldo: Number(x.saldo_banca), data: x.data_saldo_banca, scarto: 0 };
  });
  righe.forEach(r => { if (r.ctrl) r.ctrl.scarto = r.contabile + r.mov - r.ctrl.saldo; });
  ((D.cast && D.cast.banca) || []).forEach(x => {
    const r = righe.find(y => Number(y.conto) === Number(x.conto));
    if (!r || x.saldo_banca == null || !x.data_saldo_banca || giorni(x.data_saldo_banca, OGGI) > FRESCO_BANCA) return;
    r.bancaAnt = { saldo: Number(x.saldo_banca), data: x.data_saldo_banca, codice: x.codice_banca, rapporto: x.rapporto };
    r.mov = r.bancaAnt.saldo - r.contabile;
  });
  const ultimoMov = stima.reduce((m, x) => (x.ultimo_movimento || '') > m ? x.ultimo_movimento : m, '');
  let senzaConto = 0, nIn = 0, nOut = 0; const dateApp = [];
  D.movimenti.filter(m => m.stato === 'attesa').forEach(m => {
    const v = (m.tipo === 'incasso' ? 1 : -1) * Number(m.importo || 0);
    const cc = righe.filter(x => x.categoria === 'cc' && m.banca && nomeBanca(x.descrizione) === m.banca);
    const r = m.banca === 'Cassa' ? righe.find(x => x.categoria === 'cassa') : (cc.find(x => x.info) || cc[0]);
    const ultimo = r && r.info ? r.info.ultimo_movimento : (r ? '' : ultimoMov);
    if (m.inBanca) return; // la banca lo ha gia' importato (abbinato per importo e data in arricchisci()): e' nei movimenti, non si somma due volte
    if (ultimo && m.data <= ultimo) return; // gia' compreso nei movimenti bancari importati
    if (r) { r.app += v; r.nApp++; } else senzaConto += v;
    if (v >= 0) nIn++; else nOut++; dateApp.push(m.data);
  });
  righe.forEach(r => { r.stimato = r.contabile + r.mov + r.app; });
  const quadro = k => {
    const di = c => righe.filter(x => x.categoria === c), tot = rows => sum(rows, x => x[k]);
    const cc = di('cc'), sbf = di('sbf');
    const q = { ccAttivi: tot(cc.filter(x => x[k] > 0)), scoperti: -tot(cc.filter(x => x[k] < 0)), acc: tot(di('accantonamento')), cassa: tot(di('cassa')),
      sbfPresentati: tot(sbf.filter(x => x[k] > 0)), sbfAnticipati: -tot(sbf.filter(x => x[k] < 0)), anticipiConti: -tot(di('anticipi')) };
    q.liqBanca = q.ccAttivi + q.acc; q.liquidita = q.liqBanca + q.cassa; q.anticipi = q.anticipiConti + q.sbfAnticipati;
    return q;
  };
  const c = quadro('contabile'), s = quadro('stimato');
  s.liquidita += senzaConto;
  const fin = -sum(sp.filter(x => x.voce === 'SP.DEB_FINANZIAMENTI'), x => x.saldo);
  const soci = -sum(sp.filter(x => x.voce === 'SP.DEB_SOCI'), x => x.saldo);
  const pfn = fin + c.anticipi + c.scoperti - c.liquidita, pfnStima = fin + s.anticipi + s.scoperti - s.liquidita;
  const dataStima = [ultimoMov, ...dateApp, D.stato.ultima_registrazione].filter(Boolean).sort().pop();
  return { c, s, righe, fin, soci, pfn, pfnStima, pfnTot: pfn + soci, pfnTotStima: pfnStima + soci, ultimoMov, dataStima, nIn, nOut, senzaConto,
    liquidita: c.liquidita, stima: s.liquidita, scoperti: c.scoperti, scopertiStima: s.scoperti, anticipi: s.anticipi,
    diversa: Math.abs(s.liquidita - c.liquidita) > 0.5 || Math.abs(s.scoperti - c.scoperti) > 0.5 || Math.abs(s.anticipi - c.anticipi) > 0.5 };
}
// Controlli sui saldi: conti uniti registrati in ritardo sul c/c e scarti rispetto al saldo dichiarato dalla banca nel file CBI
const SOGLIA_SCARTO = 50;
function controlliBanca(pos) {
  const ritardi = [], scarti = [];
  pos.righe.filter(r => r.categoria === 'cc').forEach(r => {
    const banca = nomeBanca(r.descrizione);
    r.uniti.forEach(u => { if (r.ultima_registrazione && u.ultima_registrazione && giorni(u.ultima_registrazione, r.ultima_registrazione) > 20) ritardi.push({ banca, r, u }); });
    if (r.ctrl && Math.abs(r.ctrl.scarto) > SOGLIA_SCARTO) scarti.push({ banca, r });
  });
  return { ritardi, scarti };
}
const testoControlli = (ctr, conLink) => [
  ...ctr.ritardi.map(x => `<b>${esc(x.banca)}</b>: il conto «${esc(x.u.descrizione)}» è registrato in NTS solo fino al ${fmtD(x.u.ultima_registrazione)} (il c/c fino al ${fmtD(x.r.ultima_registrazione)}): il saldo del c/c, che comprende questo conto, non ha ancora i movimenti successivi.`),
  ...ctr.scarti.map(x => `<b>${esc(x.banca)}</b>: secondo il file della banca il c/c è ${eur(x.r.ctrl.saldo)} al ${fmtD(x.r.ctrl.data)}, Fiammetta ${eur(x.r.contabile + x.r.mov)} (differenza ${eur(Math.abs(x.r.ctrl.scarto))}).`)
].join('<br>') + (conLink ? ` ${link('dettaglio', 'banche', 'scoperti')}` : '');
// Piani AdER dal più urgente: prima quelli con più rate scadute (contatore), poi con più scaduto in euro; i piani non attivi in fondo
const cmpAder = (a, b) => ((b.p.stato || 'attivo') === 'attivo') - ((a.p.stato || 'attivo') === 'attivo') || b.s.contatore - a.s.contatore || b.s.scadutoImporto - a.s.scadutoImporto || b.s.residuo - a.s.residuo;
// Data di erogazione: non è nei dati importati (i piani contengono solo le rate residue), quindi non la si inventa: si usa solo se è stata inserita (colonna piani.data_erogazione)
const erogazione = p => p.data_erogazione ? String(p.data_erogazione).slice(0, 10) : null;
const rateAperte = () => S.data.rate.filter(r => r.stato !== 'pagata' && r.stato !== 'saltata' && r.stato_piano === 'attivo');
// Stato di un piano. Il residuo comprende tutte le rate non pagate (anche le saltate: il debito resta).
// Per l'AdER il contatore della decadenza = rate saltate + rate scadute non ancora confermate (come nel cruscotto storico).
function statoAder(p) {
  const rs = S.data.rate.filter(r => r.piano_id === p.id);
  const saltate = rs.filter(r => r.stato === 'saltata').length, daConf = rs.filter(r => r.stato_effettivo === 'da_confermare').length;
  const nonPagate = rs.filter(r => r.stato !== 'pagata');
  const prossima = rs.find(r => r.stato !== 'pagata' && r.stato !== 'saltata' && r.scadenza >= OGGI);
  const soglia = p.soglia_decadenza || S.data.P.soglia_decadenza_ader || 8;
  const contatore = saltate + daConf;
  const scadute = nonPagate.filter(r => r.scadenza < OGGI), zonaRossa = Math.max(1, soglia - 2); // zona rossa = a 2 rate dalla decadenza (6 su 8)
  return { scadute: scadute.length, scadutoImporto: sum(scadute, r => r.importo), maxGiorni: scadute.length ? giorni(scadute[0].scadenza, OGGI) : 0, zonaRossa, rosso: p.tipo === 'ader' && contatore >= zonaRossa, saltate, daConf, contatore, residue: nonPagate.length, residuo: sum(nonPagate, r => r.importo), pagate: rs.filter(r => r.stato === 'pagata').length, prossima, soglia, margine: soglia - contatore, tot: rs.length, totale: sum(rs, r => r.importo) };
}
function ceAnno(anno) {
  const rows = S.data.ce.filter(r => r.anno === anno);
  const voci = {}; const mesi = new Set();
  rows.forEach(r => { mesi.add(r.mese); const v = voci[r.voce] || (voci[r.voce] = { voce: r.voce, descrizione: r.descrizione, gruppo: r.gruppo, ordine: r.ordine, segno: r.segno, t: [0, 0, 0, 0] }); v.t[Math.floor((r.mese - 1) / 3)] += Number(r.saldo) * r.segno; });
  const mesiTrim = [0, 0, 0, 0]; mesi.forEach(m => mesiTrim[Math.floor((m - 1) / 3)]++);
  const lista = Object.values(voci).sort((a, b) => a.ordine - b.ordine);
  const g = gr => [0, 1, 2, 3].map(i => sum(lista.filter(v => v.gruppo === gr), v => v.t[i]));
  const ric = g('RICAVI'), varc = g('COSTI_VARIABILI'), fis = g('COSTI_FISSI'), fuori = g('FUORI_EBITDA');
  const mdc = ric.map((x, i) => x - varc[i]), ebitda = mdc.map((x, i) => x - fis[i]);
  const ammReg = sum(lista.filter(v => v.voce === 'CE.AMMORTAMENTI'), v => sum(v.t));
  const ammStima = (!ammReg && S.data.P.ammortamenti_annui) ? mesiTrim.map(m => S.data.P.ammortamenti_annui / 12 * m) : null;
  const ris = ebitda.map((x, i) => x - fuori[i] - (ammStima ? ammStima[i] : 0));
  return { anno, lista, mesiTrim, ric, varc, fis, fuori, mdc, ebitda, ris, ammStima, mesi: [...mesi].sort((a, b) => a - b) };
}

// ---------- Componenti ----------
const pillStato = s => ({ pagata: '<span class="pill good">pagata</span>', saltata: '<span class="pill bad">saltata</span>', da_confermare: '<span class="pill warn">da confermare</span>', futura: '<span class="pill plain">futura</span>' }[s] || esc(s));
const tipoPiano = { finanziamento: 'Finanziamenti', simest: 'SIMEST', fornitore: 'Piani di rientro fornitori', ader: 'Rateizzazioni AdER', soci: 'Finanziamento soci', f24: 'F24 da versare', altro: 'Altro' };
const tipoPiano1 = { finanziamento: 'finanziamento', simest: 'SIMEST', fornitore: 'piano fornitore', ader: 'AdER', soci: 'soci', f24: 'F24', altro: 'altro' };
const tipoBanca = { cc: 'conto corrente', sbf: 'incassi / SBF', accantonamento: 'accantonamento', anticipi: 'anticipi', cassa: 'cassa' };
function nomeBanca(d) { d = (d || '').toLowerCase(); if (d.includes('verona')) return 'BPER Verona'; if (d.includes('emilia') || d.startsWith('bper')) return 'BPER'; if (d.includes('padana')) return 'Cassa Padana'; if (d.includes('credem')) return 'Credem'; if (d.includes('sondrio')) return 'Pop. Sondrio'; if (d.includes('valsabbina')) return 'Valsabbina'; if (d.includes('cassa')) return 'Cassa contanti'; return 'Altro'; }
const link = (testo, view, arg) => `<a href="#" class="lnk" onclick="event.stopPropagation();UI.go('${view}'${arg ? ",'" + arg + "'" : ''});return false">${testo}</a>`;

// ---------- Spiegazioni al passaggio del mouse (come in Scintilla) ----------
// Ogni titolo, riquadro, intestazione di colonna, pulsante e valore importante ha una spiegazione di che cosa è e come si calcola.
// Si cerca per testo (minuscolo, spazi singoli): stringa = testo uguale, espressione regolare = testo che corrisponde. I «title» già presenti diventano spiegazioni uguali.
// Le definizioni sono quelle del documento «Indicatori e definizioni»: se cambia una regola di calcolo va cambiata anche qui.
const GL = [
  // Oggi
  ['liquidità', "I soldi disponibili oggi in banca e in cassa, stimati conto per conto: saldo contabile NTS + movimenti bancari importati dopo l'ultima registrazione + incassi e pagamenti segnati in Fiammetta (mai contati due volte). Conta i c/c in attivo, i conti di accantonamento e la cassa contanti. I c/c in rosso vanno negli scoperti; gli effetti SBF presentati non sono liquidità."],
  ['scoperti e anticipi', "Debito verso le banche già utilizzato: scoperti dei c/c in rosso + anticipi (fatture Italia ed estero, SBF anticipati). Per Cassa Padana l'utilizzo degli anticipi è il saldo dichiarato dalla banca nel file CBI, se recente (al massimo 10 giorni)."],
  ['pfn bancaria', "Posizione finanziaria netta = finanziamenti e mutui (debito contabile, senza interessi) + anticipi + scoperti − liquidità. Più è bassa meglio è. Il finanziamento dei soci si somma a parte."],
  ['scaduto', "Fatture aperte oltre la data attesa di incasso (clienti) o oltre la scadenza (fornitori, esclusi i piani di rientro). Una partita con dilazione concordata vale con le date delle rate. Non sono contati i pagamenti già visti in banca o segnati in Fiammetta."],
  [/^clienti \d/, "Scaduto dei clienti: fatture aperte la cui data attesa di incasso è passata. La data attesa è la scadenza NTS, o quella della regola del cliente (es. NordicFire: fattura + 10 giorni), o la rata di una dilazione concordata. Clic per vedere l'elenco."],
  [/^fornitori \d/, "Scaduto dei fornitori: fatture in avere con scadenza passata (importi lordi), fuori dai piani di rientro. Una partita dilazionata vale con le date delle rate. Clic per vedere l'elenco."],
  [/^prossimi 30 giorni/, "Quello che entra e quello che esce da oggi ai prossimi 30 giorni, dalle scadenze note. Non comprende stipendi, spese correnti e F24 non ancora ricevuti."],
  ['uscite', "Quanto si deve pagare nei prossimi 30 giorni: rate di finanziamenti, F24, piani (AdER, fornitori), fatture fornitori in scadenza e rimborsi degli anticipi Credem (a 120 giorni, addebitati sul c/c: capitale più interessi stimati; le tranche già scadute e non registrate restano fuori perché incerte). Clic per l'elenco dei fornitori."],
  ['incassi attesi', "Fatture ai clienti che si prevede di incassare nei prossimi 30 giorni, secondo la data attesa (scadenza NTS, regola del cliente o rata di dilazione). Clic per l'elenco."],
  ['proforme da incassare', "Proforme di ordini non ancora fatturati: il cliente deve ancora pagarle (o ha pagato e la merce non è partita). Quando la merce viene fatturata il credito passa nelle fatture e la proforma smette di contare, così non si somma due volte."],
  ['saldo netto dei conti a fine periodo', "Liquidità − scoperti di c/c, più gli incassi attesi e meno le uscite dei prossimi 30 giorni. Senza proforme, stipendi, F24 non ancora noti e spese correnti: è un minimo, non una previsione completa."],
  ['rateizzazioni ader', "Piani di rateizzazione con l'Agenzia delle Entrate-Riscossione. Il contatore = rate saltate + rate scadute non ancora confermate: all'ottava rata non pagata il piano decade. Da 6 in su è zona rossa: pagare per prime."],
  // Crediti e debiti
  ['fatture oltre la data attesa', "Fatture ai clienti ancora aperte la cui data attesa di incasso è passata. Non comprende gli incassi già visti in banca o segnati in Fiammetta. Clic: elenco filtrato."],
  ['fatture attese entro 30 giorni', "Fatture ai clienti con data attesa di incasso da oggi ai prossimi 30 giorni. Clic: elenco filtrato."],
  ['fatture attese oltre 30 giorni', "Fatture ai clienti con data attesa di incasso oltre i 30 giorni. Clic: elenco filtrato."],
  ['totale da incassare', "Fatture aperte da incassare + proforme ancora da incassare. Le proforme già fatturate non si sommano: il credito è già nelle fatture. Clic: elenco completo."],
  ['scadute', "Fatture fornitori con scadenza passata, fuori dai piani di rientro. Importi lordi, solo partite in avere (i saldi in dare sono a parte). Una partita dilazionata vale con le date delle rate."],
  ['in scadenza entro 30 giorni', "Fatture fornitori con scadenza (o rata di dilazione) da oggi ai prossimi 30 giorni. Clic: elenco filtrato."],
  ['oltre 30 giorni', "Fatture fornitori con scadenza oltre i 30 giorni. Clic: elenco filtrato."],
  ['totale fornitori da pagare', "Tutte le fatture fornitori in avere ancora da pagare, importi lordi, fuori dai piani di rientro."],
  ['piani di rientro', "Debiti verso fornitori con un piano di rate concordato a parte (es. Tecno 3FP, Torneria Alpone): conta il residuo del piano, non le singole fatture, che restano aperte in NTS."],
  ['movimenti da registrare', "Movimenti del c/c che la banca ha mandato nel file CBI, importati in NTS ma non ancora registrati in prima nota. Sono già nella liquidità stimata."],
  ['accrediti', "Somma dei movimenti in entrata importati dalla banca e non ancora registrati in NTS."],
  ['addebiti', "Somma dei movimenti in uscita importati dalla banca e non ancora registrati in NTS."],
  ['riconosciuti', "Movimenti abbinati per importo (e nome) a una fattura, a una proforma o a un incasso/pagamento segnato in Fiammetta: la partita esce da scaduto e scadenze, e il segnato a mano non si somma alla banca."],
  [/^fatture · /, "Fatture clienti ancora da incassare, raggruppate per cliente. «Incassato» le toglie subito dagli importi attesi; «dilaziona» registra rate concordate con il cliente."],
  [/^fatture da pagare/, "Fatture fornitori ancora da pagare, raggruppate per fornitore, importi lordi. «Pagato» le toglie subito; «dilaziona» registra rate concordate con il fornitore."],
  ['scadenza nts', "Scadenza registrata nel gestionale NTS. Se c'è una dilazione concordata, sotto è indicata la data della rata, che è quella che vale."],
  [/^(data )?attesa$/, "Data in cui si prevede di incassare: scadenza NTS, oppure scadenza o data fattura + giorni della regola del cliente, oppure rata di dilazione."],
  ['ritardo', "Giorni trascorsi dalla data attesa (clienti) o dalla scadenza (fornitori). Giallo fino a 60 giorni, rosso oltre. «tra N gg» = non ancora scaduta."],
  ['pagamento e banca', "Modalità di pagamento e banca d'appoggio registrate in NTS sulla partita."],
  ['riconosciuto come', "A che cosa è stato abbinato il movimento di banca: fattura cliente, fattura fornitore, proforma, o incasso/pagamento segnato a mano in Fiammetta."],
  ['ordine, bolla e fattura', "Il percorso della proforma: ordine del cliente → bolla (DDT) → fattura. NTS non collega la proforma: la collega Fiammetta, uno a uno, per cliente, importo e data."],
  ['segnati in fiammetta', "Incassi e pagamenti segnati a mano che NTS non ha ancora registrato: contano subito nella liquidità stimata e spariscono da soli quando NTS li registra."],
  ['rate concordate', "Le rate della dilazione accordata con la controparte. La rata «pagata» è quella che il residuo aperto in NTS non copre più."],
  // Scadenziario
  ['residuo da pagare dei piani attivi', "Per ogni tipo di piano, tutte le rate non ancora pagate (capitale e interessi), comprese le saltate e le scadute da confermare: è quanto resta da versare. Clic su un tipo per andare al suo elenco."],
  [/^totale$/, "Residuo da pagare di tutti i piani attivi."],
  [/^f24 da versare/, "Modelli F24 ricevuti dal commercialista: ogni versamento è una rata con scadenza e importo."],
  [/^(rateizzazioni ader|aderenti)/, "Piani con l'Agenzia delle Entrate-Riscossione, in ordine di urgenza: prima quelli con più rate scadute. Da 6 rate scadute o saltate è zona rossa, all'8ª il piano decade."],
  [/^finanziamenti/, "Finanziamenti e mutui con le banche, raggruppati per banca e, dentro ogni banca, per data di erogazione (quando è stata inserita). Le rate scadute e non pagate sono segnate «in ritardo»."],
  // Banche
  [/^debito contabile/, "Capitale ancora da rimborsare secondo la contabilità NTS. NON comprende gli interessi (futuri né maturati): per quello c'è il «residuo da piano»."],
  [/^residuo da piano/, "Quanto resta da pagare secondo il piano di ammortamento: capitale e interessi delle rate non ancora pagate. È più alto del debito contabile perché comprende gli interessi."],
  ['differenza', "Debito contabile − residuo da piano. Normalmente il residuo del piano è più alto perché comprende gli interessi; una differenza diversa va controllata."],
  ['contabile', "Saldo registrato in prima nota NTS, fino all'ultima registrazione."],
  [/^stimat[oa]$/, "Contabile + movimenti bancari importati dopo l'ultima registrazione + incassi e pagamenti segnati in Fiammetta."],
  ['accordato', "Importo massimo concesso dalla banca su quella linea (fido di cassa o castelletto)."],
  ['utilizzato', "Importo della linea già usato."],
  ['disponibile', "Accordato − utilizzato: quanto si può ancora usare."],
  [/^utilizzo/, "Quota dell'accordato già utilizzata."],
  [/^tasso/, "Tasso annuo applicato dalla banca, in %. Serve per scegliere dove scoprirsi (prima la linea più economica) e stimare il costo."],
  ['scoperti di c/c oggi', "Somma dei c/c in rosso alla stima di oggi."],
  ['anticipi nella pfn', "Anticipi su fatture e SBF anticipati: sono debito verso la banca e entrano nella PFN."],
  ['finanziamento soci (contabile)', "Finanziamento dei soci alla società (conto soci c/finanziamento). Non è nella PFN bancaria ma in quella totale."],
  [/^castelletti accordati/, "Somma degli accordati delle linee di anticipo con accordato inserito. Per Cassa Padana vale una volta sola il plafond comune (100.000 €), che comprende SBF, fatture Italia e fatture estero."],
  [/^documenti anticipati$/, "Promemoria interno: una riga per ogni fattura o RiBa presentata alla banca. NON movimenta niente: non cambia saldi, liquidità, PFN, incassi attesi né scadenziario. Serve a sapere che cosa è stato anticipato e a confrontarlo con l'utilizzo e con i pagamenti dei clienti."],
  [/^credem · quanto serve in conto/, "Credem tiene ogni anticipo aperto 120 giorni tassativi, anche se il cliente paga prima: alla scadenza addebita capitale e interessi sul c/c. Qui si vede, scadenza per scadenza, quanto deve esserci sul conto e quanto manca rispetto al saldo di oggi."],
  [/^da avere in conto/, "Somma cumulata di capitale e interessi stimati delle tranche Credem in scadenza fino a quella data (le già scadute non registrate sono escluse)."],
  [/^manca rispetto a oggi/, "Quanto va portato sul c/c Credem, oltre al saldo di oggi, per avere la somma in conto alla scadenza. Calcolo prudente: non conta gli incassi che arriveranno nel frattempo."],
  ['fidi di cassa accordati', "Somma dei fidi di cassa dei c/c inseriti."],
  [/^documento$/, "Fattura o documento della partita (numero e data). «saldo 2025» = saldo di apertura dell'anno; «da abbinare» = pagamento registrato in NTS ma non abbinato alla fattura."],
  [/^importo$/, "Importo in euro (IVA compresa per le fatture; capitale + interessi per le rate)."],
  [/^scadenza$/, "Data di scadenza della rata. Se è passata e la rata non è pagata, è in ritardo."],
  [/^stato$/, "Per le rate: «da confermare» = scadenza passata senza che nessuno abbia segnato pagata o saltata. Per le proforme: a che punto è il percorso ordine → bolla → fattura → incasso."],
  [/^n\.$/, "Numero della rata sul totale del piano."],
  [/^pagata il$/, "Data in cui la rata è stata pagata e banca usata."],
  [/^segnata da$/, "Chi ha segnato lo stato della rata e quando; l'eventuale PDF collegato."],
  [/^conto$/, "Conto del piano dei conti di NTS."],
  [/^banca$/, "Banca del conto."],
  [/^tipo$/, "Tipo di conto: conto corrente, c/incassi SBF, accantonamento, anticipi o cassa."],
  [/^registrato fino al$/, "Data dell'ultima registrazione in prima nota su quel conto: dopo quella data valgono i movimenti importati dalla banca."],
  [/^saldo$/, "Saldo contabile in prima nota NTS."],
  [/^saldo c\/c$/, "Saldo del c/c letto sul portale della banca e inserito a mano: serve come controllo, non cambia la stima."],
  [/^anticipi$/, "Anticipi utilizzati letti sul portale della banca e inseriti a mano."],
  [/^fido c\/c$/, "Fido di cassa del c/c letto sul portale della banca."],
  [/^conti bancari e cassa/, "Saldi contabili NTS dei conti bancari e della cassa, con l'ultima registrazione di ciascuno."],
  [/^saldi dal portale banca/, "Saldi letti sul portale della banca e inseriti a mano: servono come controllo e non cambiano la stima."],
  [/^simest( ·|$)/, "Finanziamenti agevolati SIMEST (fiere internazionali, esportatrici): rate semestrali."],
  [/^finanziamento soci( ·|$)/, "Finanziamento dei soci alla società: piano di rimborso (da gennaio 2027)."],
  [/^piani di rientro fornitori( ·|$)/, "Piani di rate concordati con fornitori per debiti pregressi: contano il residuo del piano, non le singole fatture."],
  // Andamento
  ['ricavi da inizio anno', "Ricavi (IVA esclusa) registrati in prima nota da gennaio all'ultimo mese caricato. Il confronto è con gli stessi mesi dell'anno prima, presi dai registri vendite (trimestri interi)."],
  ['ricavi ultimi 3 mesi', "Ricavi degli ultimi tre mesi registrati contro i tre mesi precedenti: toglie la stagionalità mese per mese."],
  [/^pfn bancaria a fine/, "Posizione finanziaria netta bancaria a fine mese, ricostruita dai saldi contabili di NTS (finanziamenti + anticipi + scoperti − liquidità). Segue le registrazioni: è più indietro della stima di oggi. Sotto il valore trovi il confronto con gennaio e la stima di oggi."],
  ['pfn con il finanziamento soci', "PFN bancaria + finanziamento dei soci (contabile). È il debito finanziario complessivo, anche verso i soci."],
  ['erario e inps da pagare', "Debiti tributari + previdenziali come registrati in NTS a fine mese (ritenute, IRAP, IVA, INPS, INAIL). Non comprende i piani AdER, che NTS non espone come debito. Più basso è meglio."],
  ['costo del personale al mese', "Media mensile del costo del personale registrato negli ultimi mesi completi (salari, oneri, quiescenza), contro il personale 2025 comparabile (circa 248.400 € l'anno, dal riepilogo consolidato). I mesi con stipendi non ancora registrati sono esclusi."],
  ['giorni di credito ai clienti', "Crediti verso clienti a fine mese ÷ ricavi degli ultimi 3 mesi × 91 giorni. Indicativo: i crediti comprendono IVA e saldi vecchi, i ricavi no. Serve per vedere se i clienti pagano più lentamente o più in fretta."],
  ['margine di contribuzione', "(Ricavi − costi variabili) ÷ ricavi, progressivo da inizio anno. Costi variabili = acquisti di materie e merci, trasporti, lavorazioni e provvigioni come registrati: la variazione delle rimanenze non c'è, quindi il margine di prima nota è più alto del vero. Vale per la direzione, non per il livello."],
  ['debito finanziario e pfn', "Per ogni fine mese: la barra è il debito lordo (finanziamenti, anticipi, scoperti di c/c, finanziamento soci), la linea nera la PFN bancaria (senza soci), la linea verde la liquidità. L'ultima colonna tratteggiata è la stima di oggi."],
  ['ricavi per mese', "Ricavi registrati in ogni mese (IVA esclusa), con la media mobile a 3 mesi e la media mensile dell'anno prima."],
  [/^ricavi per trimestre/, "Ricavi di ogni trimestre contro lo stesso trimestre dell'anno prima (registri vendite). Il trimestre in corso, se incompleto, è tratteggiato e non è confrontabile."],
  ['punto di pareggio (break-even)', "Pareggio vero: il fatturato annuo a cui l'utile prima delle imposte è zero. Costi fissi dell'anno (personale con tredicesima e TFR, servizi fissi, affitti e noleggi, oneri diversi, ammortamenti, oneri finanziari) ÷ margine di contribuzione %. Sotto quel fatturato si perde, sopra si guadagna. Valori da inizio anno portati a 12 mesi; tredicesima e TFR stimati finché non sono registrati; se la variazione delle rimanenze non è registrata il margine è calcolato con rimanenze presunte invariate (lo dice l'avviso sopra il grafico)."],
  ['costi fissi per mese', "Personale, servizi fissi, affitti e noleggi, altri oneri, mese per mese. Gli stipendi non ancora registrati sono aggiunti come stima (tratteggiati)."],
  ['crediti verso clienti', "Fatture e RiBa aperte verso i clienti a fine mese, lorde (IVA compresa, comprese le fatture anticipate). Esclude il conto «Clienti c/fatture da emettere», che è un saldo di apertura mai movimentato."],
  ['erario e inps', "Debiti verso Erario e INPS/INAIL a fine mese, come registrati in NTS."],
  // Andamento · anno su anno
  [/^fatturato (gen|anno intero)/, "Fatture di vendita (tipo A e D, serie 00) meno le note di credito, IVA esclusa, per data fattura, negli stessi mesi dell'anno e dei due anni prima. 2024 e 2025 vengono dal vecchio gestionale, il 2026 da NTS. Nel 2025 il totale coincide con i registri vendite (scarto di 4 €)."],
  [/^senza /, "Fatturato di tutti i clienti tranne il cliente principale (quello che ha fatturato di più nell'ultimo anno intero). Serve a capire se l'andamento dipende da lui o dal resto dei clienti."],
  [/^peso di /, "Quota del fatturato fatta dal cliente principale. Più è bassa, meno si dipende da un solo cliente."],
  ['clienti attivi', "Clienti con un fatturato netto positivo nel periodo (almeno una fattura, al netto delle note di credito)."],
  ['fatture emesse', "Numero di fatture di vendita del periodo (note di credito escluse) e importo medio per fattura, IVA esclusa."],
  ['quota estero', "Parte del fatturato fatta a clienti con paese diverso dall'Italia (paese in anagrafica NTS; se manca, prefisso della partita IVA). Non c'è un verso «migliore»: descrive la composizione."],
  ['acquisti ogni 100 € fatturati', "Acquisti da fornitori (fatture, IVA esclusa) ÷ fatturato × 100, negli stessi mesi. Non è il margine: mancano le rimanenze e ci sono anche i servizi. 2024-2025 fatture di acquisto del vecchio gestionale, 2026 registro IVA acquisti. Più basso è meglio, salvo che il magazzino stia calando."],
  ['pfn bancaria dal 1 gennaio', "PFN bancaria contabile a fine ultimo mese registrato contro il saldo di apertura dell'anno (caricato in NTS dal bilancio dell'anno prima), con lo stesso criterio di Fiammetta. Più bassa è meglio."],
  ['cassa generata dal 1 gennaio', "Denaro che l'attività ha prodotto da gennaio all'ultimo mese registrato, prima di rimborsare i debiti: riduzione della PFN bancaria (contabile) + rate dei piani fornitori pagate (Tecno 3FP, Torneria) + imposte e contributi di anni precedenti saldati (conto «Altre imposte esercizi precedenti») + TFR liquidato − apporti dei soci. Non è l'utile: non comprende rimanenze e ammortamenti. Serve a capire quanto reggono le rate."],
  ['a fine anno, al ritmo attuale', "Cassa generata fin qui riportata a 12 mesi in proporzione ai giorni trascorsi. È un ordine di grandezza: la cassa non è lineare (tredicesima a gennaio, imposte, stagionalità)."],
  ['cassa generata da inizio anno', "Cassa generata mese per mese (barre) e sommata da gennaio (linea arancione); la linea tratteggiata è la stima a fine anno. Un mese negativo significa che l'attività ha assorbito cassa (per esempio la tredicesima a gennaio). Solo l'anno in corso: la contabilità degli anni scorsi non è in NTS."],
  [/^cassa generata · /, "Voce del calcolo della cassa generata, mese per mese: le voci dello stesso mese sommate danno «nel mese»; la «cumulata» le somma da gennaio."],
  ['cassa generata, anni a confronto', "Cassa generata dell'anno in corso (da NTS) accanto a quella degli esercizi precedenti, con lo stesso criterio: riduzione della PFN bancaria + pagamenti di debiti non bancari − apporti dei soci. Gli anni prima del 2026 si confrontano solo se i loro dati vengono inseriti: la loro contabilità non è in NTS. Il dettaglio mese per mese dell'anno in corso è in «Mese per mese»."],
  [/^cassa generata \d{4} · gen/, "Denaro che l'attività ha prodotto da gennaio all'ultimo mese registrato, prima di rimborsare i debiti: riduzione della PFN bancaria (contabile) + rate dei piani fornitori pagate (Tecno 3FP, Torneria) + imposte e contributi di anni precedenti saldati + TFR liquidato − apporti dei soci. Non è l'utile: non comprende rimanenze e ammortamenti."],
  [/^cassa generata \d{4}$/, "Cassa generata dell'esercizio intero, con lo stesso criterio dell'anno in corso. «Da inserire»: non è in Fiammetta, perché la contabilità di quell'anno non è in NTS."],
  [/^\d{4} a fine anno \(stima\)$/, "Cassa generata fin qui riportata a 12 mesi in proporzione ai giorni trascorsi. È un ordine di grandezza: la cassa non è lineare (tredicesima a gennaio, imposte, stagionalità)."],
  ['fatturato da inizio anno, anni a confronto', "Fatturato progressivo mese dopo mese, una linea per anno: se la linea dell'anno in corso sta sopra quella dell'anno prima, si fattura di più a parità di mesi."],
  ['fatturato per trimestre', "Fatturato di ogni trimestre, tre anni a confronto. Il trimestre in corso, se incompleto, è tratteggiato e non è confrontabile."],
  ['da dove arriva il fatturato', "Fatturato del periodo diviso tra cliente principale, altri clienti esteri e clienti italiani, per anno."],
  ['acquisti e fatturato', "Fatturato e acquisti da fornitori negli stessi mesi di ogni anno; la percentuale sopra le barre è il rapporto acquisti/fatturato."],
  ['inizio anno contro oggi', "Debito finanziario, PFN, Erario e INPS e crediti al 1 gennaio (saldo di apertura NTS) contro l'ultimo mese registrato e la stima di oggi."],
  ['anno per anno', "Gli indici principali per anno intero (2024, 2025) e per il periodo dell'anno in corso, con i confronti a parità di mesi."],
  // Pulsanti e funzioni
  ['oggi', "Situazione di oggi: liquidità, scoperti e anticipi, PFN, scaduto, prossimi 30 giorni e rate AdER."],
  ['crediti e debiti', "Fatture da incassare (clienti, proforme), da pagare (fornitori), movimenti già in banca e incassi/pagamenti segnati a mano."],
  ['scadenziario', "Rate di finanziamenti, F24, AdER e piani di rientro con scadenza, stato e conferma dei pagamenti."],
  ['banche e pfn', "Conti, scoperti, fidi, anticipi e castelletti, finanziamenti, PFN."],
  ['conto economico', "Ricavi, costi e margini per trimestre, come registrati in prima nota."],
  ['andamento', "Come stanno cambiando nel tempo i numeri più importanti: debito finanziario e PFN, ricavi, margine, costi fissi, crediti, Erario e INPS. Mese per mese (con il confronto sul 2025 dove c'è) e anno su anno (2024, 2025 e 2026 a parità di mesi)."],
  ['stato dati', "Quando sono arrivati gli ultimi dati dal gestionale e che cosa manca o va controllato."],
  ['impostazioni', "Parametri, regole di incasso per cliente, mappa dei conti e team."],
  ['incassato', "Segna che il cliente ha pagato: l'importo entra subito nella liquidità stimata e la partita esce dai crediti. Resta «in attesa» finché NTS non lo registra, poi si chiude da solo. Se la banca importa lo stesso movimento, non si somma due volte."],
  ['pagato', "Segna che hai pagato il fornitore: l'importo esce subito dalla liquidità stimata e la partita dai debiti. Resta «in attesa» finché NTS non lo registra, poi si chiude da solo. Se la banca importa lo stesso movimento, non si somma due volte."],
  ['incassata', "Segna che il cliente ha pagato la proforma."],
  ['non valida', "Esclude la proforma dai conti (rifatta, annullata o errata)."],
  ['aggiorna', "Rilegge subito i dati dal database. Fiammetta lo fa anche da sola: controlla ogni 2 minuti se il gestionale ha mandato dati nuovi e quando riapri la scheda."],
  ['aggiorna adesso', "Rilegge subito i dati dal database."],
  ['pagata', "Segna la rata come pagata, con data e banca."],
  ['saltata', "Segna la rata come non pagata: nell'AdER conta per la decadenza e il debito resta nel residuo."],
  ['annulla', "Annulla questa registrazione (chi ne ha il permesso, dopo conferma)."],
  ['aggiungi f24', "Inserisce un modello F24 ricevuto dal commercialista: scadenza, importo e ciò che si paga; il PDF si può allegare."],
  ['nuovo piano', "Crea un piano di rate: finanziamento, AdER, piano fornitore o altro."],
  ['aggiungi rata', "Aggiunge una rata a questo piano."]
];
const GL_LAB = new Map(); // cache testo -> spiegazione
function spiega(testo) {
  const k = String(testo || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!k) return null;
  if (GL_LAB.has(k)) return GL_LAB.get(k);
  let r = null; for (const [m, t] of GL) { if (typeof m === 'string' ? m === k : m.test(k)) { r = t; break; } }
  GL_LAB.set(k, r); return r;
}
// Dopo ogni disegno della pagina: i «title» diventano spiegazioni istantanee e i testi del glossario ricevono la loro
function tooltips() {
  const root = document.getElementById('app'); if (!root) return;
  root.querySelectorAll('[title]').forEach(el => { const t = el.getAttribute('title'); if (t) { el.setAttribute('data-tip', t); el.removeAttribute('title'); } });
  root.querySelectorAll('th, h3, .lab, .nav button, .act button, .head button, .btn, .pill, summary .nm').forEach(el => {
    if (el.dataset.tip) return;
    const nodo = el.matches('summary .nm') ? el.firstChild : null;
    const t = spiega(nodo ? nodo.textContent : el.textContent); if (t) { el.setAttribute('data-tip', t); if (el.matches('th, h3, .lab')) el.classList.add('tip'); }
  });
  // il valore di un riquadro ha la spiegazione della sua etichetta (o del titolo della scheda)
  root.querySelectorAll('.kpi').forEach(el => {
    if (el.dataset.tip) return;
    const prev = el.previousElementSibling, lab = prev && prev.matches('.lab') ? prev.textContent : (el.closest('.card') && el.closest('.card').querySelector('h3') ? el.closest('.card').querySelector('h3').textContent : '');
    const t = spiega(el.textContent) || spiega(lab); if (t) el.setAttribute('data-tip', t);
  });
}
(function iniziaTooltip() {
  const box = document.createElement('div'); box.className = 'tooltip'; box.setAttribute('role', 'tooltip'); document.body.appendChild(box);
  let cur = null, timer = null;
  const mostra = (el, x, y) => {
    const t = el.getAttribute('data-tip'); if (!t) return; cur = el; box.textContent = t; box.classList.add('on');
    const w = box.offsetWidth, h = box.offsetHeight; let L = x + 14, T = y + 18;
    if (L + w > window.innerWidth - 8) L = Math.max(8, window.innerWidth - w - 8);
    if (T + h > window.innerHeight - 8) T = Math.max(8, y - h - 12);
    box.style.left = L + 'px'; box.style.top = T + 'px';
  };
  const nascondi = () => { cur = null; clearTimeout(timer); box.classList.remove('on'); };
  document.addEventListener('mouseover', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (!el) return nascondi(); if (el === cur) return; clearTimeout(timer); timer = setTimeout(() => mostra(el, e.clientX, e.clientY), 180); box._xy = [e.clientX, e.clientY]; });
  document.addEventListener('mousemove', e => { box._xy = [e.clientX, e.clientY]; if (cur) { const el = e.target.closest && e.target.closest('[data-tip]'); if (el !== cur) return nascondi(); mostra(cur, e.clientX, e.clientY); } });
  document.addEventListener('mouseout', e => { if (cur && !(e.relatedTarget && cur.contains(e.relatedTarget))) nascondi(); });
  document.addEventListener('scroll', nascondi, true); document.addEventListener('mousedown', nascondi, true); document.addEventListener('keydown', nascondi, true);
  // sul telefono non c'è il passaggio del mouse: un tocco prolungato su un testo con spiegazione la mostra per qualche secondo
  document.addEventListener('contextmenu', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && window.matchMedia('(hover: none)').matches) { e.preventDefault(); const r = el.getBoundingClientRect(); mostra(el, r.left, r.top); clearTimeout(timer); timer = setTimeout(nascondi, 6000); } });
})();

function shell(inner) {
  return `<div class="shell"><aside class="side">
    <div class="brand"><svg class="flame" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2c2 6 9 9 9 17a9 9 0 0 1-18 0c0-4 2-6 3-8 0 3 1 5 3 5 0-5 1-10 3-14z" fill="#d9480f"/><path d="M16 14c1 3 4 4 4 8a4 4 0 0 1-8 0c0-3 2-4 4-8z" fill="#f59f00"/></svg><div><b>Fiammetta</b><small>Magikal · amministrazione</small></div></div>
    <nav class="nav">${VISTE.map(([k, l]) => `<button class="${S.view === k ? 'on' : ''}" onclick="UI.go('${k}')">${l}${k === 'documenti' ? docBadge() : ''}</button>`).join('')}</nav>
    <div class="foot"><div class="info">${esc(S.me ? S.me.nome : S.email)}<br>Gestionale: ${S.data.stato.ultimo_invio ? fmtDT(S.data.stato.ultimo_invio) : 'mai'}<br>Pagina letta alle ${new Date(S.loadedAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}<br>Registrazioni fino al ${fmtD(S.data.stato.ultima_registrazione)}</div><div class="act"><button onclick="UI.reload()">Aggiorna</button><button class="pw" onclick="UI.modal('password')">Password</button><button onclick="UI.logout()">Esci</button></div></div>
  </aside><main class="main">${inner}</main></div>${S.modal ? renderModal() : ''}`;
}
// Sul telefono le tabelle «resp» diventano schede: ogni cella riceve il nome della sua colonna
function etichette() {
  document.querySelectorAll('table.resp').forEach(t => {
    const rows = [...t.rows]; if (!rows.length) return;
    const h = [...rows[0].cells].map(c => c.textContent.trim());
    rows.slice(1).forEach(r => [...r.cells].forEach((c, i) => { c.dataset.label = h[i] || ''; }));
  });
}
function render() {
  if (!S.data) return;
  const page = { oggi: pageOggi, partite: pagePartite, scadenziario: pageScadenziario, ce: pageCE, andamento: pageAndamento, banche: pageBanche, documenti: pageDocumenti, stato: pageStato, impostazioni: pageImpostazioni }[S.view] || pageOggi;
  const sc = window.scrollY; $('#app').innerHTML = shell(page()); etichette(); tooltips(); document.querySelectorAll('.scroll.gr').forEach(e => { e.scrollLeft = e.scrollWidth; }); window.scrollTo(0, S._keepScroll ? sc : 0); S._keepScroll = false;
  if (S._anchor) { const a = document.getElementById(S._anchor); S._anchor = null; if (a) a.scrollIntoView({ block: 'start' }); }
  const first = document.querySelector('.modal input:not([type=hidden]):not([type=checkbox]),.modal select');
  if (S.modal && S.modal.type === 'dilazione') UI.dilTot();
  if (S.modal && S.modal.type === 'doc_cr') { UI.crCalc(); UI.crAuto(); }
  const sicuro = document.querySelector('.modal button[autofocus]');
  if (sicuro && S.modal && !S.modal._f) { sicuro.focus(); S.modal._f = true; }
  else if (first && S.modal && !S.modal._f) { first.focus(); S.modal._f = true; }
}

// ---------- Oggi ----------
const segnato = v => Math.abs(v) < 0.5 ? '–' : (v > 0 ? '+ ' : '− ') + eur(Math.abs(v));
// kpiBox(etichetta, valore, sottotitolo, classe, vai): se «vai» (istruzione JS, es. "UI.go('partite','pagamenti:prossime')") è presente il riquadro è cliccabile
const kpiBox = (label, val, sub, cls, vai) => `<div${vai ? ` class="kclk" role="button" tabindex="0" onclick="${vai}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();${vai}}"` : ''}><div class="small muted lab">${label}</div><div class="kpi sm ${cls || ''}">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
function pianiFornitori() {
  const g = {};
  S.data.piani.filter(p => p.tipo === 'fornitore' && p.stato === 'attivo').forEach(p => { const k = p.controparte || p.nome; const x = g[k] || (g[k] = { nome: k, piani: [], residuo: 0, partite: [] }); x.piani.push(p); x.residuo += statoAder(p).residuo; });
  S.data.scad.filter(s => s.tipo_cf === 'F' && s.piano).forEach(s => { const k = s.piano.controparte || s.piano.nome; if (g[k]) g[k].partite.push(s); });
  return Object.values(g).sort((a, b) => b.residuo - a.residuo);
}
function pageOggi() {
  const D = S.data, P = D.P, pos = posizione(), s = pos.s;
  const pc = partiteC(), df = debitiF();
  const scadC = pc.filter(x => x.attesa < OGGI), scadF = df.filter(x => x.datsca < OGGI && !x.piano);
  const scadutoC = sum(scadC, x => x.importo), scadutoF = -sum(scadF, x => x.importo);
  const aperturaC = sum(scadC.filter(x => x.apertura), x => x.importo);
  const pf = pianiFornitori(), inBanca = (D.nuovi || []).filter(m => m.abb && m.abb.tipo !== 'proforma');
  const fine = addDays(OGGI, 30);
  const rate30 = rateAperte().filter(r => r.scadenza >= OGGI && r.scadenza <= fine);
  const forn30 = df.filter(x => x.datsca >= OGGI && x.datsca <= fine && !x.piano);
  const cli30 = pc.filter(x => x.attesa >= OGGI && x.attesa <= fine);
  const prof = proformeAttese().filter(p => p.atteso <= fine), profTutte = proformeAttese();
  // rimborsi degli anticipi Credem (120 giorni tassativi, addebitati sul c/c): sono uscite vere, che NTS non ha in scadenziario. Lo scaduto non registrato resta fuori: è incerto
  const KA = castelletti(pos), rimb30 = KA.credem ? KA.credem.righe.filter(r => r.gg >= 0 && r.scadenza <= fine) : [], usciteAnt = sum(rimb30, r => r.serve);
  const usciteRate = sum(rate30, r => r.importo), usciteForn = -sum(forn30, x => x.importo), incassi = sum(cli30, x => x.importo), incProf = sum(prof, p => p.totdoc);
  const daConf = D.rate.filter(r => r.stato_effettivo === 'da_confermare' && r.stato_piano === 'attivo');
  const ader = D.piani.filter(p => p.tipo === 'ader' && p.stato === 'attivo').map(p => ({ p, s: statoAder(p) })).sort(cmpAder), aderRosso = ader.filter(x => x.s.rosso);
  const eventi = [...rate30.map(r => ({ d: r.scadenza, t: r.tipo === 'f24' ? 'F24' + (r.nota ? ' · ' + r.nota : '') : r.nome + (r.n_rate ? ` · rata ${r.n}/${r.n_rate}` : ''), v: -r.importo, k: tipoPiano1[r.tipo] || r.tipo })),
    ...forn30.map(x => ({ d: x.datsca, t: (x.controparte || x.conto) + (x.numdoc ? ` · ft ${x.numdoc}` : ''), v: x.importo, k: 'fornitore' })),
    ...rimb30.map(r => ({ d: r.scadenza, t: 'Rimborso anticipo Credem · anticipo del ' + fmtD(r.data), v: -r.serve, k: 'anticipo' })),
    ...cli30.map(x => ({ d: x.attesa, t: (x.controparte || x.conto) + (x.numdoc ? ` · ft ${x.numdoc}` : '') + (x.attesa !== x.datsca ? ' · regola cliente' : ''), v: x.importo, k: 'cliente' }))];
  const perData = {}; eventi.forEach(e => (perData[e.d] = perData[e.d] || []).push(e));
  const ev = e => `<span class="t">${esc(e.t)}</span><span class="k"><span class="pill plain">${esc(e.k)}</span></span><span class="v ${e.v < 0 ? 'bad' : 'good'}">${eur(e.v)}</span>`;
  const elenco = Object.keys(perData).sort().map(d => {
    const es = perData[d].sort((a, b) => a.v - b.v);
    if (es.length === 1) return `<div class="ev"><span class="d">${fmtD(d)}</span>${ev(es[0])}</div>`;
    const tipi = {}; es.forEach(e => tipi[e.k] = (tipi[e.k] || 0) + 1); const tot = sum(es, e => e.v);
    return `<details class="evg"><summary class="ev"><span class="d">${fmtD(d)}</span><span class="t"><b>${es.length} movimenti</b> <span class="small muted">${Object.entries(tipi).map(([k, n]) => n + ' ' + k).join(' · ')}</span></span><span class="k"></span><span class="v ${tot < 0 ? 'bad' : 'good'}"><b>${eur(tot)}</b></span></summary>${es.map(e => `<div class="ev sub"><span class="d"></span>${ev(e)}</div>`).join('')}</details>`;
  }).join('');
  const liqClass = s.liquidita < (P.uscite_fisse_mese || 0) ? 'warn' : 'good';
  const netto = s.liquidita - s.scoperti, nettoFine = netto + incassi - usciteRate - usciteForn - usciteAnt;
  return `<div class="head"><h2>Oggi · ${new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2><span class="small muted">registrazioni fino al ${fmtD(D.stato.ultima_registrazione)} · movimenti banca fino al ${fmtD(pos.ultimoMov)} · ${link('stato dei dati', 'stato')}</span></div>
  ${aderRosso.length ? `<div class="alert bad" style="font-size:15px"><b>AdER in zona rossa: ${aderRosso.map(x => esc(x.p.nome) + ' ' + x.s.contatore + '/' + x.s.soglia + ' rate scadute (' + eur(x.s.scadutoImporto) + ')').join(' · ')}.</b> Alla ${aderRosso[0].s.soglia}ª rata non pagata il piano decade automaticamente: dare priorità a questi pagamenti. ${link('Vai al piano', 'scadenziario', 'piani')}</div>` : ''}
  ${daConf.length ? `<div class="alert"><b>${daConf.length} rate scadute senza esito</b> (${eur(sum(daConf, r => r.importo))}): vanno segnate come pagate o saltate nello ${link('Scadenziario', 'scadenziario', 'conferma')}.</div>` : ''}
  ${docAlertOggi()}
  ${(() => { const c = KA.credem; if (!c || !(c.urgente || c.scadute.length)) return '';
    const u = c.urgente, sc = c.scadute.length ? `Già scaduti in prima nota ${eur(c.totScadute)} (${c.scadute.length === 1 ? 'una tranche' : c.scadute.length + ' tranche'}, rimborso non registrato): da verificare sul portale.` : '';
    return u ? `<div class="alert bad"><b>Credem: entro il ${fmtD(u.scadenza)} servono ${eur(u.cum)} sul c/c per rimborsare gli anticipi.</b> Oggi il c/c è a ${eur(c.saldo)}: mancano ${eur(u.manca)}${c.fido != null ? ` (fido di cassa ${eur(c.fido)})` : ''}. ${sc} ${link('Dettaglio', 'banche', 'anticipi')}</div>` : `<div class="alert"><b>Credem: anticipi scaduti da verificare.</b> ${sc} ${link('Dettaglio', 'banche', 'anticipi')}</div>`; })()}
  ${(() => { const g = KA.gruppi.find(q => q.accordato != null && (q.util > q.accordato + 0.5 || q.perc >= 90)); return g ? `<div class="alert ${g.util > g.accordato + 0.5 ? 'bad' : ''}"><b>${esc(g.banca)} · plafond anticipi ${g.util > g.accordato + 0.5 ? 'sforato' : 'quasi esaurito'}</b>: utilizzati ${eur(g.util)} su ${eur(g.accordato)} (${g.parti.map(p => esc(p.etichetta) + ' ' + eur(p.util)).join(' · ')}). ${link('Dettaglio', 'banche', 'anticipi')}</div>` : ''; })()}
  ${(() => { const t = testoControlli(controlliBanca(pos), true); return t ? `<div class="alert"><b>Controllo con le banche</b><br>${t}</div>` : ''; })()}
  ${D.stato.conti_da_mappare ? `<div class="alert"><b>${D.stato.conti_da_mappare} conti con movimenti non ancora classificati</b>: il conto economico non li include. Si classificano in ${link('Impostazioni → Mappa dei conti', 'impostazioni')}.</div>` : ''}
  <div class="stack"><div class="row4">
    <div class="card kclk2" onclick="UI.go('banche','liquidita')"><h3>${link('Liquidità', 'banche', 'liquidita')}</h3><div class="kpi ${liqClass}">${eur(s.liquidita)}</div>
      <div class="sub">bancaria ${eur(s.liqBanca)} (c/c in attivo ${eur(s.ccAttivi)} + accantonamenti ${eur(s.acc)}) · cassa ${eur(s.cassa)}</div>
      ${s.sbfPresentati > 0.5 ? `<div class="sub">non conteggiati: effetti SBF presentati ${eur(s.sbfPresentati)}</div>` : ''}
      ${pos.diversa ? `<div class="sub">stimata al ${fmtD(pos.dataStima)} · contabile al ${fmtD(D.stato.ultima_registrazione)}: ${eur(pos.c.liquidita)}</div>` : ''}
      ${pos.ultimoMov && giorni(pos.ultimoMov, OGGI) >= 3 ? `<div class="sub warn">movimenti banca fermi al ${fmtD(pos.ultimoMov)} (${giorni(pos.ultimoMov, OGGI)} giorni): incassi e pagamenti più recenti si vedono solo se segnati con «Incassato» / «Pagato»</div>` : ''}
      ${P.uscite_fisse_mese ? `<div class="sub">Uscite fisse di un mese: ${eur(P.uscite_fisse_mese)} ${s.liquidita < P.uscite_fisse_mese ? '<span class="pill warn">sotto soglia</span>' : '<span class="pill good">coperte</span>'}</div>` : ''}</div>
    <div class="card kclk2" onclick="UI.go('banche','scoperti')"><h3>${link('Scoperti e anticipi', 'banche', 'scoperti')}</h3><div class="kpi">${eur(s.scoperti + s.anticipi)}</div><div class="sub">scoperti di c/c ${eur(s.scoperti)}${Math.abs(s.scoperti - pos.c.scoperti) > 0.5 ? ` (contabile ${eur(pos.c.scoperti)})` : ''} · anticipi ${link(eur(s.anticipi), 'banche', 'anticipi')}</div>${(() => { const K = castelletti(pos); return K.accordato ? `<div class="sub">castelletti: utilizzati ${eur(K.utilizzoAcc)} su ${eur(K.accordato)} accordati · disponibili ${eur(K.disponibile)}</div>` : ''; })()}${D.saldi[0] && D.saldi[0].accordato_anticipi ? `<div class="sub">Ultimo saldo dal portale ${esc(D.saldi[0].banca)} ${fmtD(D.saldi[0].data)}: anticipi ${eur(D.saldi[0].anticipi_utilizzati)} su accordato ${eur(D.saldi[0].accordato_anticipi)}</div>` : ''}</div>
    <div class="card kclk2" onclick="UI.go('banche')"><h3>${link('PFN bancaria', 'banche')}</h3><div class="kpi">${eur(pos.pfnStima)}</div><div class="sub">finanziamenti ${eur(pos.fin)} (capitale, senza interessi) + anticipi ${eur(s.anticipi)} + scoperti ${eur(s.scoperti)} − liquidità ${eur(s.liquidita)}${pos.diversa ? ` · contabile ${eur(pos.pfn)}` : ''}</div><div class="sub">con finanziamento soci (${eur(pos.soci)}): <b>${eur(pos.pfnTotStima)}</b></div></div>
    <div class="card"><h3>Scaduto</h3>
      <div class="kclk" onclick="UI.go('partite','incassi:scaduto')"><div class="kpi sm">${link('clienti', 'partite', 'incassi:scaduto')} <span class="${scadutoC > 0 ? 'warn' : ''}">${eur(scadutoC)}</span></div><div class="sub">${scadC.length} partite oltre la data attesa${aperturaC ? ` · di cui saldi 2025 ${eur(aperturaC)}` : ''}</div></div>
      <div class="kclk" style="margin-top:8px" onclick="UI.go('partite','pagamenti:scaduto')"><div class="kpi sm">${link('fornitori', 'partite', 'pagamenti:scaduto')} <span class="${scadutoF > 0 ? 'bad' : ''}">${eur(scadutoF)}</span></div><div class="sub">${scadF.length} partite scadute, fuori dai piani di rientro</div></div>
      ${pf.length ? `<div class="sub">${link('piani di rientro', 'partite', 'pagamenti:piani')}: ${pf.map(x => esc(x.nome) + ' ' + eur(x.residuo)).join(' · ')}</div>` : ''}
      ${inBanca.length ? `<div class="sub">${link(inBanca.length + ' pagamenti e incassi', 'partite', 'banca')} già passati in banca, da registrare in NTS: non contati</div>` : ''}</div>
  </div>
  <div class="card"><h3>Prossimi 30 giorni (fino al ${fmtD(fine)})</h3>
    <div class="row4" style="margin-bottom:12px">${kpiBox('Uscite', '− ' + eur(usciteRate + usciteForn + usciteAnt), `${link('rate, F24 e piani', 'scadenziario', 'prossime')} ${eur(usciteRate)} · ${link('fornitori in scadenza', 'partite', 'pagamenti:prossime')} ${eur(usciteForn)}${usciteAnt > 0.5 ? ` · ${link('anticipi Credem', 'banche', 'anticipi')} ${eur(usciteAnt)}` : ''}`, 'bad', "UI.go('partite','pagamenti:prossime')")}${kpiBox('Incassi attesi', '+ ' + eur(incassi), `${link('fatture ai clienti', 'partite', 'incassi:prossime')} (${cli30.length})`, 'good', "UI.go('partite','incassi:prossime')")}${kpiBox('Proforme da incassare', '+ ' + eur(incProf), `${link(prof.length + ' proforme', 'partite', 'incassi:proforme')}, ordini non ancora fatturati${profTutte.length > prof.length ? ` · altre ${profTutte.length - prof.length} dopo i 30 giorni (clienti che pagano dopo la consegna)` : ''}`, 'good', "UI.go('partite','incassi:proforme')")}${kpiBox('Saldo netto dei conti a fine periodo', eur(nettoFine), `liquidità − scoperti di c/c (oggi ${eur(netto)}), senza proforme, stipendi, F24 e spese correnti`, nettoFine < 0 ? 'warn' : '')}</div>
    ${elenco ? `<div class="evl">${elenco}</div><div class="small muted" style="margin-top:6px">Le date con più movimenti si aprono con un clic.</div>` : '<div class="muted">Nessuna scadenza nei prossimi 30 giorni.</div>'}</div>
  <div class="card"><h3>Rateizzazioni AdER</h3>${ader.length ? `<ul class="list">${ader.map(({ p, s }) => `<li class="${s.rosso ? 'zr' : ''}" style="${s.rosso ? 'padding:10px 12px;border-radius:8px;margin-bottom:6px' : ''}"><div><b style="${s.rosso ? 'font-size:1.15em;color:var(--bad)' : ''}">${esc(p.nome)}</b><div class="d" style="${s.rosso ? 'font-size:14px' : ''}">${s.pagate}/${s.tot} pagate · contatore <b class="${s.rosso ? 'zr-n' : ''}">${s.contatore}/${s.soglia}</b> (${s.saltate} saltate${s.daConf ? ` + <span class="${s.rosso ? 'bad' : 'warn'}">${s.daConf} scadute da confermare</span>` : ''}) · scaduto ${eur(s.scadutoImporto)} · residuo ${eur(s.residuo)} · prossima ${s.prossima ? fmtD(s.prossima.scadenza) + ' ' + eur2(s.prossima.importo) : '–'}</div><div class="bar"><i class="${s.rosso ? 'bad' : s.margine <= 3 ? 'warn' : 'good'}" style="width:${Math.min(100, 100 * s.contatore / s.soglia)}%"></i></div></div><div class="right">${s.rosso ? `<span class="pill bad" title="Da ${s.zonaRossa} rate scadute su ${s.soglia} il piano è in zona rossa: all'ottava il piano decade automaticamente. Pagare con priorità.">ZONA ROSSA${s.margine > 0 ? ' · ' + s.margine + (s.margine === 1 ? ' rata alla decadenza' : ' rate alla decadenza') : ''}</span>` : s.margine <= 3 ? '<span class="pill warn">attenzione</span>' : '<span class="pill good">regolare</span>'}</div></li>`).join('')}</ul>` : '<div class="muted">Nessun piano AdER attivo.</div>'}<div class="small muted" style="margin-top:8px">Contatore = rate saltate + rate scadute non ancora confermate, come nel cruscotto storico: una rata scaduta conta finché non viene segnata pagata. Residuo = tutte le rate non pagate, saltate comprese.</div></div>
  </div>`;
}

// ---------- Crediti e debiti ----------
function gruppiPartite(rows, cli) {
  const D = S.data, q = S.partite.cerca;
  const gruppi = {}; rows.forEach(s => { const g = gruppi[s.conto] || (gruppi[s.conto] = { conto: s.conto, nome: s.controparte || String(s.conto), rows: [], tot: 0 }); g.rows.push(s); g.tot += s.importo; });
  const lista = Object.values(gruppi).sort((a, b) => cli ? b.tot - a.tot : a.tot - b.tot);
  const segno = v => cli ? v : -v;
  return lista.length ? lista.map(g => `<details class="piano" ${lista.length <= 6 || q ? 'open' : ''}><summary><span class="nm">${esc(g.nome)}<div class="small muted">conto ${g.conto}${D.R[g.conto] ? ' · regola: ' + (D.R[g.conto].base === 'scadenza' ? 'scadenza' : 'fattura') + ' + ' + D.R[g.conto].giorni + ' gg' : ''}</div></span><span class="small nowrap">${g.rows.length} partite</span><span class="nowrap right"><b>${eur2(segno(g.tot))}</b></span></summary><div class="body">${tabellaPartite(g.rows, cli)}</div></details>`).join('') : '<div class="card muted">Nessuna partita.</div>';
}
// Proforme: ogni riga mostra la catena ordine → bolla → fattura e a che punto è la proforma
const GRUPPI_PF = [['attesa', 'Da incassare · merce da spedire'], ['da_fatturare', 'Spedite, non ancora fatturate'], ['fatturata', 'Già fatturate · il credito è già nelle fatture da incassare'],
  ['pagata', 'Pagate · merce da spedire o da fatturare'], ['verifica', 'Da verificare · nessun collegamento sicuro'], ['doppia', 'Doppie · proforma rifatta'], ['chiusa', 'Chiuse · fattura incassata'], ['incassata', 'Segnate incassate a mano'], ['annullata', 'Non valide']];
function catenaProforma(p) {
  const r = [], o = p.ordine;
  if (o) r.push(`ordine n. ${o.numord} del ${fmtD(o.datord)}${o.flevas === 'S' ? '' : ' · consegna prevista ' + fmtD(o.datcons)}${Math.abs(o.totdoc - p.totdoc) > 0.5 ? ' · ' + eur2(o.totdoc) : ''}`);
  p.bolle.slice(0, 3).forEach(b => r.push(`bolla n. ${b.numdoc} del ${fmtD(b.datdoc)}`));
  p.fatture.forEach(f => { const ac = partiteDellaFattura(f).map(x => x.accontoDa).find(Boolean);
    r.push(`fattura n. ${f.numdoc} del ${fmtD(f.datdoc)} · ${f.aperto > 0.005 ? (ac ? `<b>già pagata</b> con l'acconto del ${fmtD(ac.datdoc || ac.datsca)} (${eur2(-ac.importo)}), da abbinare in NTS` : '<b>da incassare ' + eur2(f.aperto) + '</b>' + (f.scadenza ? ' entro ' + fmtD(f.scadenza) : '')) : 'incassata' + (f.incassata_il ? ' ' + fmtD(f.incassata_il) : '')}`); });
  if (!r.length) r.push('<span class="muted">nessun ordine né bolla collegati</span>');
  return r.map(x => `<span class="d2">${x}</span>`).join('');
}
function statoProforma(p) {
  const abit = () => { if (!p.abitudine) return ''; const a = p.abitudineDati;
    return `<span class="d2">${p.abitudine === 'dopo' ? `di solito paga dopo la consegna (storico: ${a.dopo} su ${a.n}${a.mediana ? ', circa ' + a.mediana + ' giorni dopo' : ''}): incasso atteso verso il ${fmtD(p.atteso)}` : `di solito paga prima della consegna (storico: ${a.n - a.dopo} su ${a.n})`}</span>`; };
  const s = p.stato;
  if (s === 'attesa') return `<span class="pill warn">da incassare</span><span class="d2">${p.tappa === 'da_spedire' ? 'merce da spedire' : 'nessun ordine collegato'}</span>${abit()}`;
  if (s === 'da_fatturare') return `<span class="pill warn">spedita, da fatturare</span><span class="d2">incasso atteso dopo la fattura</span>${abit()}`;
  if (s === 'pagata') return `<span class="pill good">pagata ${fmtD(p.pagata)}</span><span class="d2">${p.pagata_da === 'banca' ? 'bonifico visto in banca' : 'incasso registrato in NTS'}, ${p.bolle.length ? 'merce spedita, da fatturare' : 'merce da spedire'}</span>`;
  if (s === 'fatturata') {
    const part = p.fatture.flatMap(partiteDellaFattura), visto = part.length && part.every(x => x.copertura || x.banca_pag);
    return `<span class="pill plain">fatturata ${fmtD(p.fatturata_il)}</span><span class="d2">${p.fatture.length ? (visto ? 'incasso già visto in banca o segnato in Fiammetta' : 'già tra le fatture da incassare: non si conta due volte') : 'fattura non collegata'}</span>`;
  }
  if (s === 'chiusa') return `<span class="pill good">chiusa</span><span class="d2">${p.accontata ? 'fattura pagata con un acconto che in NTS non è ancora abbinato alla fattura: va abbinato in prima nota' : 'fattura incassata'}</span>`;
  if (s === 'doppia') return `<span class="pill plain">doppia</span><span class="d2">stesso ordine o bolla della proforma n. ${p.doppia.numdoc}</span>`;
  if (s === 'verifica') return `<span class="pill warn">da verificare</span><span class="d2">${p.tappa === 'evasa_nd' ? 'ordine evaso ma bolla e fattura non trovate' : 'nessun ordine, bolla o pagamento collegati da più di 120 giorni'}</span>`;
  if (s === 'incassata') return `<span class="pill good">incassata ${fmtD(p.copertura.data)}</span>`;
  return '<span class="pill plain">non valida</span>';
}
function tabellaProforme(rows) {
  if (!rows.length) return '<div class="card muted">Nessuna proforma.</div>';
  const presenti = GRUPPI_PF.filter(([k]) => rows.some(p => p.stato === k)), conIntest = presenti.length > 1;
  const riga = p => `<tr><td class="nowrap">n. ${p.numdoc}<span class="d2">${fmtD(p.datdoc)}</span></td><td>${esc(p.controparte || p.conto)}${p.paese && p.paese !== 'IT' ? ' <span class="pill plain">' + esc(p.paese) + '</span>' : ''}${p.pagamento ? `<span class="d2">${esc(p.pagamento)}</span>` : ''}</td><td class="small">${catenaProforma(p)}</td><td class="num">${eur2(p.totdoc)}</td><td>${statoProforma(p)}${p.copertura && p.copertura.nota ? '<span class="d2">' + esc(p.copertura.nota) + '</span>' : ''}</td><td class="right">${['attesa', 'da_fatturare', 'verifica'].includes(p.stato) ? `<button class="btn sm primary" onclick="UI.modal('incasso','pf:${p.chiave}')">Incassata</button> ${puoElim() ? `<button class="btn sm ghost" onclick="UI.chiediAnnullaProforma('${p.chiave}')">non valida</button>` : ''}` : p.copertura && puoElim() ? `<button class="btn sm ghost" onclick="UI.chiediAnnullaMovimento(${p.copertura.id})">annulla</button>` : ''}</td></tr>`;
  const corpo = presenti.map(([k, titolo]) => { const g = rows.filter(p => p.stato === k);
    return (conIntest ? `<tr class="grp"><td colspan="6">${titolo} · ${g.length} · ${eur(sum(g, p => p.totdoc))}</td></tr>` : '') + g.map(riga).join(''); }).join('');
  return `<div class="card"><div class="scroll"><table class="resp"><tr><th>Proforma</th><th>Cliente</th><th>Ordine, bolla e fattura</th><th class="num">Importo</th><th>Stato</th><th></th></tr>${corpo}</table></div></div>`;
}
function pagePartite() {
  const D = S.data, T = S.partite, q = T.cerca.toLowerCase();
  const tabs = [['incassi', 'Da incassare'], ['pagamenti', 'Da pagare'], ['banca', 'In banca, da registrare'], ['attesa', 'Segnati in Fiammetta']];
  if (!tabs.some(t => t[0] === T.tab)) T.tab = 'incassi';
  const fine = addDays(OGGI, 30);
  const cerca = rows => q ? rows.filter(s => (s.controparte || '').toLowerCase().includes(q) || String(s.numdoc || '').includes(q) || String(s.conto).includes(q)) : rows;
  const filtriHtml = filtri => `<div class="tabs">${filtri.map(([k, l]) => `<button class="${T.filtro === k ? 'on' : ''}" onclick="UI.partite(null,'${k}')">${l}</button>`).join('')}</div>`;
  const cercaHtml = ph => `<div class="row" style="margin-bottom:10px"><input class="search" placeholder="${ph}" value="${esc(T.cerca)}" oninput="UI.cercaPartite(this.value)"></div>`;
  let body = '';
  if (T.tab === 'incassi') {
    const filtri = [['tutto', 'Tutto'], ['scaduto', 'Oltre la data attesa'], ['prossime', 'Attesi entro 30 giorni'], ['oltre', 'Attesi oltre 30 giorni'], ['proforme', 'Solo proforme']];
    if (!filtri.some(f => f[0] === T.filtro)) T.filtro = 'tutto';
    const pc = partiteC();
    const scad = pc.filter(s => s.attesa < OGGI), pros = pc.filter(s => s.attesa >= OGGI && s.attesa <= fine), oltre = pc.filter(s => s.attesa > fine);
    const prof = proformeAttese(), perStato = k => D.proforme.filter(p => p.stato === k), verifica = perStato('verifica'), pagate = perStato('pagata'), fatturate = perStato('fatturata'), doppie = perStato('doppia'), daSped = perStato('attesa'), daFatt = perStato('da_fatturare');
    const inBanca = scadX().filter(s => s.tipo_cf === 'C' && s.banca_pag);
    const tot = sum(pc, s => s.importo) + sum(prof, p => p.totdoc), sal25 = sum(scad.filter(s => s.apertura), s => s.importo);
    let rows = T.filtro === 'scaduto' ? scad : T.filtro === 'prossime' ? pros : T.filtro === 'oltre' ? oltre : T.filtro === 'proforme' ? [] : pc;
    rows = cerca(rows);
    const PF_FILTRI = [['aperte', 'Aperte'], ['incassare', 'Da incassare'], ['pagata', 'Pagate, da spedire'], ['verifica', 'Da verificare'], ['chiuse', 'Chiuse e doppie'], ['tutte', 'Tutte']];
    const pff = PF_FILTRI.some(f => f[0] === T.pfFiltro) ? T.pfFiltro : 'aperte';
    const pfStati = { aperte: ['attesa', 'da_fatturare', 'fatturata', 'verifica'], incassare: ['attesa', 'da_fatturare'], pagata: ['pagata'], verifica: ['verifica'], chiuse: ['chiusa', 'doppia', 'incassata', 'annullata'], tutte: null }[pff];
    const pfRows = cerca(D.proforme.filter(p => !pfStati || pfStati.includes(p.stato)));
    body = `<div class="card" style="margin-bottom:12px"><div class="row5">${kpiBox('Fatture oltre la data attesa', eur(sum(scad, s => s.importo)), `${scad.length} partite${sal25 ? ` · di cui saldi 2025 ${eur(sal25)}` : ''}`, 'warn', "UI.partite(null,'scaduto')")}${kpiBox('Fatture attese entro 30 giorni', eur(sum(pros, s => s.importo)), pros.length + ' partite', '', "UI.partite(null,'prossime')")}${kpiBox('Fatture attese oltre 30 giorni', eur(sum(oltre, s => s.importo)), oltre.length + ' partite', '', "UI.partite(null,'oltre')")}${kpiBox('Proforme da incassare', eur(sum(prof, p => p.totdoc)), `${daSped.length} da spedire${daFatt.length ? ' · ' + daFatt.length + ' spedite, da fatturare' : ''}`, '', "UI.partite(null,'proforme')")}${kpiBox('Totale da incassare', eur(tot), 'fatture + proforme', 'good', "UI.partite(null,'tutto')")}</div>
      <div class="small muted" style="margin-top:8px">Non conteggiati: ${inBanca.length} incassi già arrivati in banca e da registrare in NTS (${eur(sum(inBanca, s => s.importo))}, ${link('vedi', 'partite', 'banca')}) · ${fatturate.length} proforme già fatturate (${eur(sum(fatturate, p => p.totdoc))}, il credito è già nelle fatture) · ${pagate.length} pagate e da spedire (${eur(sum(pagate, p => p.totdoc))}) · ${verifica.length} da verificare (${eur(sum(verifica, p => p.totdoc))}) · ${doppie.length} doppie</div></div>
      ${dilazioniCard(true)}${filtriHtml(filtri)}${cercaHtml('cerca cliente o numero')}
      ${T.filtro !== 'proforme' ? `<h3 style="margin:14px 0 8px">Fatture · ${rows.length} partite · ${eur(sum(rows, s => s.importo))}</h3><div class="small muted" style="margin-bottom:8px">La «data attesa» è la scadenza NTS, oppure quella della regola del cliente (es. NordicFire: fattura + 10 giorni). Con «Incassato» la partita esce subito dagli importi da incassare.</div>${gruppiPartite(rows, true)}` : ''}
      ${T.filtro === 'tutto' || T.filtro === 'proforme' ? `<h3 style="margin:18px 0 8px">Proforme · ${pfRows.length}</h3><div class="small muted" style="margin-bottom:8px">In Magikal la proforma non genera nulla in NTS: Fiammetta la collega all'ordine del cliente (stesso cliente, importo e data più vicini) e da lì alla bolla, alla fattura e all'incasso. Conta come «da incassare» finché la merce non è fatturata (da quel momento il credito è nelle fatture qui sopra) e finché non si vede il bonifico, in NTS o in banca.</div><div class="tabs">${PF_FILTRI.map(([k, l]) => `<button class="${pff === k ? 'on' : ''}" onclick="UI.pfFiltro('${k}')">${l}</button>`).join('')}</div>${tabellaProforme(pfRows)}` : ''}`;
  } else if (T.tab === 'pagamenti') {
    const filtri = [['tutto', 'Tutto'], ['scaduto', 'Scadute'], ['prossime', 'In scadenza entro 30 giorni'], ['oltre', 'Oltre 30 giorni'], ['piani', 'Piani di rientro']];
    if (!filtri.some(f => f[0] === T.filtro)) T.filtro = 'tutto';
    const df = debitiF().filter(s => !s.piano);
    const scad = df.filter(s => s.datsca < OGGI), pros = df.filter(s => s.datsca >= OGGI && s.datsca <= fine), oltre = df.filter(s => s.datsca > fine);
    const dare = partiteF().filter(s => s.importo > 0 && !s.piano), inBanca = scadX().filter(s => s.tipo_cf === 'F' && s.banca_pag), pf = pianiFornitori();
    let rows = T.filtro === 'scaduto' ? scad : T.filtro === 'prossime' ? pros : T.filtro === 'oltre' ? oltre : T.filtro === 'piani' ? [] : df;
    rows = cerca(rows);
    const piani = pf.map(x => { const st = x.piani.map(p => ({ p, s: statoAder(p) })); const prossima = st.map(y => y.s.prossima).filter(Boolean).sort((a, b) => a.scadenza.localeCompare(b.scadenza))[0];
      return `<details class="piano" open><summary><span class="nm">${esc(x.nome)}<div class="small muted">${st.map(({ p, s }) => `${esc(p.nome)}: ${s.pagate}/${s.tot} rate pagate`).join(' · ')}</div></span><span class="small nowrap">prossima ${prossima ? fmtD(prossima.scadenza) + ' ' + eur(prossima.importo) : '–'}</span><span class="nowrap right">residuo piano <b>${eur(x.residuo)}</b></span></summary>
        <div class="body"><div class="small muted" style="margin-bottom:6px">Il debito si paga con le rate dello ${link('Scadenziario', 'scadenziario', 'piani')}. In NTS restano aperte ${x.partite.length} partite (saldo ${eur2(-sum(x.partite, s => s.importo))}): non contano nello scaduto.</div>${x.partite.length ? tabellaPartite(x.partite, false) : ''}</div></details>`; }).join('');
    body = `<div class="card" style="margin-bottom:12px"><div class="row5">${kpiBox('Scadute', eur(-sum(scad, s => s.importo)), scad.length + ' partite fuori dai piani', 'bad', "UI.partite(null,'scaduto')")}${kpiBox('In scadenza entro 30 giorni', eur(-sum(pros, s => s.importo)), pros.length + ' partite', '', "UI.partite(null,'prossime')")}${kpiBox('Oltre 30 giorni', eur(-sum(oltre, s => s.importo)), oltre.length + ' partite', '', "UI.partite(null,'oltre')")}${kpiBox('Totale fornitori da pagare', eur(-sum(df, s => s.importo)), 'importi lordi, fuori dai piani', '', "UI.partite(null,'tutto')")}${kpiBox('Piani di rientro', eur(sum(pf, x => x.residuo)), pf.map(x => esc(x.nome)).join(' · ') || 'nessuno', '', "UI.partite(null,'piani')")}</div>
      <div class="small muted" style="margin-top:8px">Non conteggiati: ${inBanca.length} pagamenti già usciti dalla banca e da registrare in NTS (${eur(-sum(inBanca, s => s.importo))}, ${link('vedi', 'partite', 'banca')}) · ${dare.length} partite in dare (acconti, note di credito o scritture da sistemare, ${eur(sum(dare, s => s.importo))}).</div></div>
      ${dilazioniCard(false)}${filtriHtml(filtri)}${T.filtro !== 'piani' ? cercaHtml('cerca fornitore o numero fattura') : ''}
      ${T.filtro !== 'piani' ? `<h3 style="margin:14px 0 8px">Fatture da pagare · ${rows.length} partite · ${eur(-sum(rows, s => s.importo))}</h3>${gruppiPartite(rows, false)}` : ''}
      ${T.filtro === 'tutto' || T.filtro === 'piani' ? `<h3 style="margin:18px 0 8px">Piani di rientro</h3>${piani || '<div class="card muted">Nessun piano di rientro attivo.</div>'}` : ''}
      ${T.filtro === 'tutto' && dare.length ? `<details class="piano" style="margin-top:14px"><summary><span class="nm">Partite in dare (non conteggiate)<div class="small muted">acconti, note di credito, pagamenti da abbinare o scritture da sistemare in NTS</div></span><span class="small nowrap">${dare.length} partite</span><span class="nowrap right"><b>${eur2(sum(dare, s => s.importo))}</b></span></summary><div class="body">${tabellaPartite(cerca(dare), false)}</div></details>` : ''}`;
  } else if (T.tab === 'banca') {
    const filtriB = [['tutto', 'Tutti'], ['accrediti', 'Accrediti'], ['addebiti', 'Addebiti'], ['riconosciuti', 'Riconosciuti'], ['altri', 'Non riconosciuti']];
    if (!filtriB.some(f => f[0] === T.filtro)) T.filtro = 'tutto';
    let rows = (D.nuovi || []).filter(m => T.filtro === 'accrediti' ? m.accredito > 0 : T.filtro === 'addebiti' ? m.addebito > 0 : T.filtro === 'riconosciuti' ? m.abb : T.filtro === 'altri' ? !m.abb : true);
    if (q) rows = rows.filter(m => ((m.descr1 || '') + ' ' + (m.descr2 || '') + ' ' + (m.abb ? m.abb.nome : '')).toLowerCase().includes(q));
    const tutti = D.nuovi || [], abb = tutti.filter(m => m.abb);
    body = `<div class="card" style="margin-bottom:12px"><div class="row4">${kpiBox('Movimenti da registrare', String(tutti.length), 'importati in NTS dopo l\'ultima registrazione di ogni banca', '', "UI.partite(null,'tutto')")}${kpiBox('Accrediti', '+ ' + eur(sum(tutti, m => m.accredito)), tutti.filter(m => m.accredito > 0).length + ' movimenti', 'good', "UI.partite(null,'accrediti')")}${kpiBox('Addebiti', '− ' + eur(sum(tutti, m => m.addebito)), tutti.filter(m => m.addebito > 0).length + ' movimenti', 'bad', "UI.partite(null,'addebiti')")}${kpiBox('Riconosciuti', String(abb.length), 'abbinati a fatture, proforme o incassi segnati per importo', '', "UI.partite(null,'riconosciuti')")}</div>
      <div class="small muted" style="margin-top:8px">Questi movimenti sono già nella liquidità stimata. Quelli riconosciuti chiudono la partita in Fiammetta finché Miriam non li registra in NTS; gli altri (stipendi, F24, commissioni, giroconti…) restano solo nella liquidità.</div></div>
      ${filtriHtml(filtriB)}${cercaHtml('cerca nella descrizione o nel nome')}
      <div class="card"><div class="scroll"><table class="resp"><tr><th>Data</th><th>Banca</th><th class="num">Importo</th><th>Descrizione</th><th>Riconosciuto come</th></tr>${rows.map(m => `<tr><td class="nowrap">${fmtD(m.dataoperaz)}</td><td class="small">${esc(nomeBanca(m.banca))}</td><td class="num ${m.accredito > 0 ? 'good' : 'bad'}">${m.accredito > 0 ? '+ ' + eur2(m.accredito) : '− ' + eur2(m.addebito)}</td><td class="small full">${esc(m.descr1 || '')} <span class="muted">${esc(m.descr2 || '')}</span></td><td class="small">${m.abb ? `<span class="pill good">${esc(m.abb.tipo)}</span> ${esc(m.abb.nome || '')} <span class="muted">${esc(m.abb.rif || '')}</span>` : '<span class="muted">–</span>'}</td></tr>`).join('')}</table></div>${rows.length ? '' : '<div class="muted">Nessun movimento dopo l\'ultima registrazione.</div>'}</div>`;
  } else {
    const rows = D.movimenti.filter(m => m.stato === 'attesa');
    body = `<div class="small muted" style="margin-bottom:8px">Incassi e pagamenti segnati a mano in Fiammetta che NTS non ha ancora registrato. Spariscono da soli quando la partita viene chiusa in prima nota. Se la banca ha già importato lo stesso movimento (stesso importo, banca e date vicine) compare «già in banca»: nella liquidità conta una volta sola.</div>
    <div class="card"><div class="scroll"><table class="resp"><tr><th>Data</th><th>Tipo</th><th>Controparte</th><th>Riferimento</th><th class="num">Importo</th><th>Banca</th><th></th></tr>${rows.map(m => `<tr><td class="nowrap">${fmtD(m.data)}</td><td>${m.tipo === 'incasso' ? '<span class="pill good">incasso</span>' : '<span class="pill bad">pagamento</span>'}</td><td>${esc(m.controparte || m.conto || '')}</td><td class="small muted">${m.inBanca ? `<span class="pill good" title="La banca ha già importato questo movimento (stesso importo, banca e data vicina): è nella liquidità una volta sola, il segnato a mano non si somma">già in banca ${fmtD(m.inBanca.dataoperaz)}</span> ` : ''}${m.chiave_partita ? 'partita ' + esc(m.chiave_partita.split('|').slice(1, 4).join('/')) : m.chiave_doc ? 'proforma ' + esc(m.chiave_doc.split('|').pop()) : ''}${m.nota ? ' · ' + esc(m.nota) : ''}</td><td class="num">${eur2(m.importo)}</td><td class="small">${esc(m.banca || '')}<span class="d2">segnato da ${esc(m.creato_da || '')} il ${fmtD(m.creato_il)}</span></td><td class="right">${puoElim() ? `<button class="btn sm ghost" onclick="UI.chiediAnnullaMovimento(${m.id})">annulla</button>` : ''}</td></tr>`).join('')}</table></div>${rows.length ? '' : '<div class="muted">Niente in attesa.</div>'}</div>`;
  }
  return `<div class="head"><h2>Crediti e debiti</h2><span class="small muted">partite aperte in NTS al ${fmtD(D.stato.ultima_registrazione)} · movimenti banca fino al ${fmtD(posizione().ultimoMov)}</span></div>
  <div class="tabs" style="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="${T.tab === k ? 'on' : ''}" style="${T.tab === k ? '' : 'border-color:#cfc5b8'}" onclick="UI.partite('${k}')">${l}</button>`).join('')}</div>${body}`;
}
// Elenco delle dilazioni concordate con lo stato di ogni rata (la rata «pagata» è quella che il residuo NTS non copre più)
function dilazioniCard(cli) {
  const lista = S.data.scad.filter(s => s.dil && s.tipo_cf === (cli ? 'C' : 'F'));
  if (!lista.length) return '';
  const tot = sum(lista, s => s.dil.righe.reduce((a, r) => a + Math.abs(r.importo), 0));
  const pillRata = (s, t) => { const r = s.dil.righe.find(x => x.tr.n === t.n);
    if (t.aperto <= 0.004) return '<span class="pill good">' + (cli ? 'incassata' : 'pagata') + '</span>';
    if (r && r.banca_pag) return '<span class="pill good" title="Il movimento è già nel file della banca, da registrare in NTS">visto in banca</span>';
    return t.data < OGGI ? `<span class="pill bad">scaduta da ${giorni(t.data, OGGI)} gg</span>` : '<span class="pill plain">' + (cli ? 'da incassare' : 'da pagare') + '</span>'; };
  return `<details class="piano" style="margin-bottom:12px" ${lista.length <= 4 ? 'open' : ''}><summary><span class="nm">Dilazioni concordate<div class="small muted">al posto della scadenza originale valgono le date delle rate</div></span><span class="small nowrap">${lista.length} ${lista.length === 1 ? 'partita' : 'partite'}</span><span class="nowrap right">ancora aperto <b>${eur2(tot)}</b></span></summary><div class="body"><div class="scroll"><table class="resp"><tr><th>${cli ? 'Cliente' : 'Fornitore'}</th><th>Documento</th><th>Rate concordate</th><th class="num">Residuo</th><th></th></tr>
  ${lista.map(s => `<tr><td>${esc(s.controparte || s.conto)}</td><td class="small">${s.apertura ? 'saldo 2025' : 'ft ' + esc(String(s.numdoc || '')) + ' del ' + fmtD(s.datdoc)}<span class="d2">scadenza originale ${fmtD(s.datsca)}</span></td><td class="small">${s.dil.tr.map(t => `<div class="nowrap">${t.n}ª · ${fmtD(t.data)} · ${eur2(t.importo)} ${pillRata(s, t)}</div>`).join('')}${s.dil.extra > 0.004 ? `<div class="warn">quota non pianificata ${eur2(s.dil.extra)}: resta con la scadenza originale</div>` : ''}${s.dil.d.nota ? `<div class="muted">${esc(s.dil.d.nota)}</div>` : ''}</td><td class="num">${eur2(s.dil.righe.reduce((a, r) => a + Math.abs(r.importo), 0))}<span class="d2">in NTS ${eur2(s.dil.residuoNTS)}${s.dil.pendTot > 0.004 ? ' · segnati a mano ' + eur2(s.dil.pendTot) : ''}</span></td><td class="right"><button class="btn sm" onclick="UI.modal('dilazione','${s.chiave}')">modifica</button></td></tr>`).join('')}</table></div></div></details>`;
}
function tabellaPartite(rows, cli) {
  rows = rows.slice().sort((a, b) => (cli ? a.attesa : a.datsca).localeCompare(cli ? b.attesa : b.datsca));
  return `<div class="scroll"><table class="resp"><tr><th>Documento</th><th>Scadenza NTS</th>${cli ? '<th>Attesa</th>' : ''}<th>Ritardo</th><th class="num">Importo</th><th>Pagamento e banca</th><th></th></tr>
  ${rows.map(s => { const rit = cli ? s.ritardo : giorni(s.datsca, OGGI); const d = cli ? s.attesa : s.datsca; return `<tr><td>${s.daAbbinare ? `<span class="pill warn" title="In NTS il ${cli ? 'pagamento del cliente' : 'pagamento al fornitore'} è registrato ma non abbinato alla fattura: va abbinato in prima nota">${cli ? 'incasso' : 'pagamento'} da abbinare</span>` : s.apertura ? '<span class="pill plain">saldo 2025</span>' : (s.numdoc ? '<span class="nowrap">ft ' + esc(String(s.numdoc)) + (s.alfdoc && s.alfdoc !== '00' ? '/' + esc(s.alfdoc) : '') + '</span> <span class="nowrap">del ' + fmtD(s.datdoc) + '</span>' : '–')}${s.insolu === 'S' ? ' <span class="pill bad">insoluto</span>' : ''}${s.flant === 'S' ? ' <span class="pill plain">anticipata</span>' : ''}${s.piano ? ' <span class="pill plain">piano ' + esc(s.piano.nome) + '</span>' : ''}${s.tr ? ` <span class="pill warn" title="Dilazione concordata: al posto della scadenza NTS valgono le date delle rate. Si modifica con il pulsante «dilazione».">${s.tr.n ? 'dilazione · rata ' + s.tr.n + '/' + s.tr.tot : 'dilazione · quota non pianificata'}</span>` : ''}${s.accontoDa ? ` <span class="pill good" title="In NTS c'è un acconto o un incasso dello stesso importo non abbinato alla fattura: la fattura è già pagata, va solo abbinata in prima nota">pagata con acconto del ${fmtD(s.accontoDa.datdoc || s.accontoDa.datsca)}</span>` : ''}${s.accontoPer ? ` <span class="small muted nowrap">per ft ${esc(String(s.accontoPer.numdoc))}</span>` : ''}</td><td class="nowrap">${fmtD(s.datscaNTS || s.datsca)}${s.tr ? `<span class="d2">rata del ${fmtD(s.datsca)}${s.tr.n && Math.abs(s.tr.importoRata - Math.abs(s.importo)) > 0.5 ? ' · di ' + eur2(s.tr.importoRata) : ''}</span>` : ''}</td>${cli ? `<td class="nowrap ${s.attesa !== s.datsca ? 'muted' : ''}">${fmtD(s.attesa)}</td>` : ''}<td class="nowrap ${rit > 0 && d < OGGI ? (rit > 60 ? 'bad' : 'warn') : 'muted'}">${d < OGGI ? rit + ' gg' : 'tra ' + (-rit) + ' gg'}</td><td class="num ${s.importo < 0 ? 'muted' : ''}">${eur2(cli ? s.importo : -s.importo)}</td><td class="small">${esc(s.pagamento || '')}${s.banca ? `<span class="d2">${esc(nomeBanca(s.banca) === 'Altro' ? s.banca : nomeBanca(s.banca))}</span>` : ''}</td><td class="right">${s.accontoDa || s.accontoPer ? '<span class="small muted">compensate</span>' : `<button class="btn sm ${cli ? 'primary' : ''}" onclick="UI.modal('incasso','${s.tr ? 'tr:' + s.tr.n + ':' : 'pt:'}${s.chiave}')">${cli ? 'Incassato' : 'Pagato'}</button>${s.piano || s.daAbbinare ? '' : ` <button class="btn sm ghost" onclick="UI.modal('dilazione','${s.chiave}')" title="${s.tr ? 'Modifica o annulla la dilazione concordata' : 'Registra una dilazione concordata con ' + (cli ? 'il cliente' : 'il fornitore') + ': rate con date e importi diversi dalla scadenza originale'}">${s.tr ? 'dilazione' : 'dilaziona'}</button>`}`}</td></tr>`; }).join('')}</table></div>`;
}

// ---------- Scadenziario ----------
const ORDINE_PIANI = ['f24', 'ader', 'finanziamento', 'simest', 'soci', 'fornitore', 'altro'];
function pageScadenziario() {
  const D = S.data, f = S.filtroRate;
  const tabs = [['piani', 'Per piano'], ['prossime', 'Prossimi 60 giorni'], ['conferma', 'Da confermare'], ['tutte', 'Tutte le rate']];
  const attivi = D.piani.filter(p => (p.stato || 'attivo') === 'attivo').map(p => ({ p, s: statoAder(p) }));
  const resTipo = t => sum(attivi.filter(x => x.p.tipo === t), x => x.s.residuo);
  const tipi = ORDINE_PIANI.filter(t => attivi.some(x => x.p.tipo === t));
  const riepilogo = `<div class="card" style="margin-bottom:12px"><h3>Residuo da pagare dei piani attivi</h3><div class="row6">${tipi.map(t => kpiBox(tipoPiano[t], eur(resTipo(t)), attivi.filter(x => x.p.tipo === t).length + ' piani' + (t === 'ader' && attivi.some(x => x.p.tipo === 'ader' && x.s.rosso) ? ' · <b class="bad">zona rossa</b>' : ''), t === 'ader' && attivi.some(x => x.p.tipo === 'ader' && x.s.rosso) ? 'bad' : '', `UI.goA('scadenziario','piani','sec-${t}')`)).join('')}${kpiBox('Totale', '<b>' + eur(sum(attivi, x => x.s.residuo)) + '</b>', attivi.length + ' piani attivi', '', "UI.go('scadenziario','piani')")}</div>
    <div class="small muted" style="margin-top:8px">Residuo = tutte le rate non ancora pagate (capitale e interessi), comprese le rate saltate e quelle scadute da confermare: è quanto resta da versare.</div></div>`;
  let body = '';
  if (f === 'piani') {
    body = ORDINE_PIANI.map(t => {
      let ps = D.piani.filter(p => p.tipo === t); if (!ps.length) return '';
      const titolo = `<h3 id="sec-${t}" style="margin:18px 0 8px">${tipoPiano[t]} · residuo ${eur(resTipo(t))}</h3>`;
      // AdER: dal più urgente (più rate scadute) come nel vecchio cruscotto; a 6 rate scadute su 8 è zona rossa
      if (t === 'ader') return titolo + ps.map(p => ({ p, s: statoAder(p) })).sort(cmpAder).map(x => cardPiano(x.p)).join('');
      // Finanziamenti e SIMEST: raggruppati per banca e, dentro ogni banca, per data di erogazione; le rate con la scadenza passata e non pagate sono «in ritardo»
      if (t === 'finanziamento' || t === 'simest') {
        const gr = {}; ps.slice().sort((a, b) => String(erogazione(a) || '9999').localeCompare(String(erogazione(b) || '9999')) || String(a.prima_rata || '').localeCompare(String(b.prima_rata || '')) || String(a.nome).localeCompare(String(b.nome))).forEach(p => (gr[p.controparte || p.nome] = gr[p.controparte || p.nome] || []).push(p));
        return titolo + Object.keys(gr).sort((a, b) => a.localeCompare(b)).map(b => { const L = gr[b], st = L.map(p => statoAder(p)), rit = st.filter((x, i) => x.scadute > 0 && (L[i].stato || 'attivo') === 'attivo');
          return `<div class="gh"><b>${esc(b)}</b><span class="small muted">${L.length} ${L.length === 1 ? 'finanziamento' : 'finanziamenti'} · residuo ${eur(sum(st, x => x.residuo))}</span>${rit.length ? `<span class="pill bad" title="Rate con la scadenza passata e non pagate: siamo in ritardo. Vanno segnate pagate (se lo sono) o regolarizzate con la banca.">in ritardo · ${sum(rit, x => x.scadute)} ${sum(rit, x => x.scadute) === 1 ? 'rata' : 'rate'} · ${eur(sum(rit, x => x.scadutoImporto))}</span>` : ''}</div>` + L.map(p => cardPiano(p)).join(''); }).join('');
      }
      return titolo + ps.map(p => cardPiano(p)).join('');
    }).join('');
  } else {
    let rs = D.rate.filter(r => r.stato_piano === 'attivo');
    if (f === 'prossime') rs = rs.filter(r => r.stato !== 'pagata' && r.stato !== 'saltata' && r.scadenza <= addDays(OGGI, 60));
    if (f === 'conferma') rs = rs.filter(r => r.stato_effettivo === 'da_confermare');
    if (f === 'tutte') rs = D.rate;
    body = `<div class="card">${tabellaRate(rs, true)}<div class="small muted" style="margin-top:8px">${rs.length} rate · totale ${eur(sum(rs, r => r.importo))}</div></div>`;
  }
  return `<div class="head"><h2>Scadenziario</h2><span><button class="btn primary" onclick="UI.modal('f24')">Aggiungi F24</button> <button class="btn" onclick="UI.modal('piano')">Nuovo piano</button></span></div>
  ${riepilogo}<div class="tabs">${tabs.map(([k, l]) => `<button class="${f === k ? 'on' : ''}" onclick="UI.filtro('${k}')">${l}</button>`).join('')}</div>${body}`;
}
function pdfInAttesa() {
  const docs = (S.data.docF24 || []).filter(d => d.stato === 'da_inserire');
  if (!docs.length) return '';
  return `<div class="card" style="margin:2px 0 12px;background:#fff7e6;border-color:#f0d9a8"><b>${docs.length === 1 ? '1 PDF caricato, da inserire' : docs.length + ' PDF caricati, da inserire'}</b><div class="small muted" style="margin-bottom:6px">Apri il PDF e copia scadenza e importo con «Inserisci i dati»: il PDF resta collegato al versamento.</div>
    ${docs.map(d => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:4px 0"><span class="small" style="overflow-wrap:anywhere"><b>${esc(d.nome_file)}</b> · caricato da ${esc(d.caricato_da || '')} il ${fmtD(d.caricato_il)}${d.nota ? ' · ' + esc(d.nota) : ''}</span><span style="margin-left:auto"><button class="btn sm" onclick="UI.apriPdf('${d.id}')">Apri PDF</button> <button class="btn sm primary" onclick="UI.modal('f24','${d.id}')">Inserisci i dati</button>${puoElim() ? ` <button class="btn sm danger" onclick="UI.chiediEliminaDoc('${d.id}')">elimina</button>` : ''}</span></div>`).join('')}</div>`;
}
function cardPiano(p) {
  const s = statoAder(p), rs = S.data.rate.filter(r => r.piano_id === p.id);
  const pagato = sum(rs.filter(r => r.stato === 'pagata'), r => r.importo);
  const attivo = (p.stato || 'attivo') === 'attivo', rosso = attivo && s.rosso, inRit = attivo && p.tipo !== 'ader' && s.scadute > 0;
  const stPill = attivo ? '' : `<span class="pill plain">${esc(String(p.stato).replace('_', ' '))}</span>`;
  const stato = p.tipo === 'ader'
    ? `${s.pagate}/${s.tot} pagate · contatore <b class="${rosso ? 'zr-n' : s.margine <= 3 ? 'warn' : ''}">${s.contatore}/${s.soglia}</b> (${s.saltate} saltate${s.daConf ? ` + <span class="warn">${s.daConf} da confermare</span>` : ''})`
    : `${s.pagate}/${s.tot} pagate${s.saltate ? ` · <span class="bad">${s.saltate} non pagate</span>` : ''}${s.daConf ? ` · <span class="warn">${s.daConf} da confermare</span>` : ''}`;
  const ritPill = inRit ? ` <span class="pill bad" title="Ci sono rate con la scadenza passata e non pagate: siamo in ritardo sul piano. Vanno segnate pagate (se lo sono) o regolarizzate con la banca.">in ritardo · ${s.scadute} ${s.scadute === 1 ? 'rata' : 'rate'} · da ${s.maxGiorni} gg</span>` : '';
  const erog = (p.tipo === 'finanziamento' || p.tipo === 'simest') && erogazione(p) ? ` · erogato il ${fmtD(erogazione(p))}` : '';
  const bannerRosso = rosso ? `<div class="alert bad" style="margin-top:0"><b>Zona rossa: ${s.contatore} rate scadute su ${s.soglia}.</b> ${s.margine > 0 ? `Mancano ${s.margine} ${s.margine === 1 ? 'rata' : 'rate'} alla decadenza: alla ${s.soglia}ª rata non pagata il piano decade automaticamente e l'intero debito torna esigibile in un'unica soluzione. <b>Pagare queste rate con priorità</b> (scaduto ${eur2(s.scadutoImporto)}).` : `La soglia di ${s.soglia} rate è raggiunta: il piano può essere già decaduto, da verificare subito con l'Agenzia (scaduto ${eur2(s.scadutoImporto)}).`}</div>` : '';
  return `<details class="piano ${rosso ? 'zr' : ''}" ${S._open === p.id || rosso ? 'open' : ''} ontoggle="UI.toggle('${p.id}',this.open)"><summary><span class="nm">${esc(p.nome)} ${stPill}${rosso ? ' <span class="pill bad">ZONA ROSSA</span>' : ''}${ritPill}<div class="small muted">${esc(p.controparte || '')}${p.descrizione ? ' · ' + esc(p.descrizione) : ''}${erog}</div></span>
    <span class="small nowrap">${stato}</span>
    <span class="small nowrap right">residuo <b>${eur(s.residuo)}</b> su ${eur(s.totale)}<div class="bar" style="width:140px"><i class="good" style="width:${s.totale ? 100 * pagato / s.totale : 0}%"></i></div></span></summary>
    <div class="body">${bannerRosso}${p.tipo === 'f24' ? pdfInAttesa() : ''}${p.tipo === 'ader' ? `<div class="small muted" style="margin-bottom:6px">Prossima rata: ${s.prossima ? fmtD(s.prossima.scadenza) + ' · ' + eur2(s.prossima.importo) : '–'} · decadenza alla ${s.soglia}ª rata non pagata: contatore ${s.contatore}, margine ${s.margine}</div>` : ''}
    ${tabellaRate(rs, false)}
    <div class="row" style="margin-top:10px"><span class="small muted">${p.tipo === 'f24' ? 'Un versamento per ogni modello F24 ricevuto dal commercialista: scadenza, importo e che cosa si paga.' : `Capitale ${eur(p.capitale_iniziale)} · ${p.n_rate || rs.length} rate ${p.cadenza_mesi === 1 ? 'mensili' : p.cadenza_mesi === 6 ? 'semestrali' : 'ogni ' + p.cadenza_mesi + ' mesi'} da ${eur2(p.rata)}${p.rata1 ? ' (prima ' + eur2(p.rata1) + ')' : ''} · dal ${fmtD(p.prima_rata)}`}</span>
    <span style="margin-left:auto">${p.tipo === 'f24' ? '' : `<select class="btn sm" onchange="UI.statoPiano('${p.id}',this.value)">${['attivo', 'in_istruttoria', 'in_istanza', 'chiuso', 'decaduto'].map(x => `<option value="${x}" ${p.stato === x ? 'selected' : ''}>${x.replace('_', ' ')}</option>`).join('')}</select> `}${p.tipo === 'f24' ? `<button class="btn sm" onclick="UI.modal('f24')">Aggiungi F24</button>` : `<button class="btn sm" onclick="UI.modal('rata','${p.id}')">Aggiungi rata</button>`}</span></div></div></details>`;
}
const pdfRata = r => { const d = r.documento_id && (S.data.docF24 || []).find(x => x.id === r.documento_id); return d ? `<div><button class="btn sm ghost" style="max-width:100%;white-space:normal;text-align:left;overflow-wrap:anywhere" onclick="UI.apriPdf('${d.id}')" title="Apre il PDF originale">PDF ${esc(d.nome_file)}</button></div>` : ''; };
function tabellaRate(rs, conPiano) {
  if (!rs.length) return '<div class="muted">Nessuna rata.</div>';
  const rossi = new Set(S.data.piani.filter(p => (p.stato || 'attivo') === 'attivo' && statoAder(p).rosso).map(p => p.id));
  return `<div class="scroll"><table class="resp"><tr>${conPiano ? '<th>Piano</th>' : ''}<th>N.</th><th>Scadenza</th><th class="num">Importo</th><th>Stato</th><th>Pagata il</th><th>Segnata da</th><th></th></tr>
  ${rs.map(r => { const inRit = r.stato !== 'pagata' && r.scadenza < OGGI && r.stato_piano === 'attivo', rosso = inRit && rossi.has(r.piano_id), gg = inRit ? giorni(r.scadenza, OGGI) : 0;
    return `<tr class="${rosso ? 'zrr' : ''}">${conPiano ? `<td>${esc(r.nome)}<div class="small muted">${esc(r.controparte || '')}</div></td>` : ''}<td>${r.n}${r.n_rate ? '/' + r.n_rate : ''}</td><td class="nowrap ${rosso ? 'rit-big' : inRit ? 'bad' : r.stato_effettivo === 'da_confermare' ? 'warn' : ''}">${fmtD(r.scadenza)}${inRit ? `<span class="d2 ${rosso ? 'rit' : ''}">${rosso ? 'SCADUTA da ' + gg + ' gg' : 'in ritardo di ' + gg + ' gg'}</span>` : ''}</td><td class="num">${eur2(r.importo)}</td><td>${pillStato(r.stato_effettivo)}</td><td>${r.data_pagamento ? fmtD(r.data_pagamento) : ''}${r.banca ? '<span class="d2">' + esc(r.banca) + '</span>' : ''}</td><td class="small muted">${r.marcata_da ? esc(r.marcata_da) + ' · ' + fmtD(r.marcata_il) : ''}${r.nota ? '<div>' + esc(r.nota) + '</div>' : ''}${pdfRata(r)}</td>
  <td class="right">${r.stato === 'pagata' ? `<button class="btn sm ghost" onclick="UI.setRata('${r.id}','futura')" title="Torna a non pagata">annulla</button>` : r.stato === 'saltata' ? `<button class="btn sm" onclick="UI.modal('pagata','${r.id}')">pagata</button> <button class="btn sm ghost" onclick="UI.setRata('${r.id}','futura')">annulla</button>` : `<button class="btn sm primary" onclick="UI.modal('pagata','${r.id}')">pagata</button> <button class="btn sm" onclick="UI.setRata('${r.id}','saltata')">saltata</button>`}${r.tipo === 'f24' && puoElim() ? ` <button class="btn sm danger" onclick="UI.chiediEliminaRata('${r.id}')">elimina</button>` : ''}</td></tr>`; }).join('')}</table></div>`;
}

// ---------- Conto economico ----------
function pageCE() {
  const anni = [...new Set(S.data.ce.map(r => r.anno))].sort((a, b) => b - a);
  if (!anni.length) return '<div class="head"><h2>Conto economico</h2></div><div class="card">Nessuna registrazione contabile caricata.</div>';
  if (!S.annoCE || !anni.includes(S.annoCE)) S.annoCE = anni[0];
  const X = ceAnno(S.annoCE), T = ['T1', 'T2', 'T3', 'T4'];
  const riga = (label, arr, cls, extra) => `<tr class="${cls || ''}"><td>${label}</td>${arr.map(v => `<td class="num">${eur(v)}</td>`).join('')}<td class="num">${eur(sum(arr))}</td><td class="num small">${extra || ''}</td></tr>`;
  const vociDi = gr => X.lista.filter(v => v.gruppo === gr).map(v => riga(esc(v.descrizione), v.t, 'sub')).join('');
  const sez = l => `<tr class="sec"><td colspan="7">${l}</td></tr>`;
  const ricTot = sum(X.ric);
  const tab = `<div class="scroll"><table class="ce">
    <tr><th>Voce</th>${T.map((t, i) => `<th class="num">${t}<div class="small" style="font-weight:400">${X.mesiTrim[i] ? X.mesiTrim[i] + (X.mesiTrim[i] === 1 ? ' mese' : ' mesi') : '–'}</div></th>`).join('')}<th class="num">Anno</th><th class="num">% ricavi</th></tr>
    ${sez('Ricavi')}${vociDi('RICAVI')}${riga('<b>Ricavi</b>', X.ric, 'tot', '100%')}
    ${sez('Costi variabili')}${vociDi('COSTI_VARIABILI')}${riga('Costi variabili', X.varc, 'tot', pct(sum(X.varc), ricTot))}
    ${riga('<b>Margine di contribuzione</b>', X.mdc, 'tot', pct(sum(X.mdc), ricTot))}
    ${sez('Costi fissi')}${vociDi('COSTI_FISSI')}${riga('Costi fissi', X.fis, 'tot', pct(sum(X.fis), ricTot))}
    ${riga('<b>EBITDA</b>', X.ebitda, 'tot', pct(sum(X.ebitda), ricTot))}
    ${sez('Sotto l\'EBITDA')}${vociDi('FUORI_EBITDA')}${X.ammStima ? riga('Ammortamenti · stima (quota annua ' + eur(S.data.P.ammortamenti_annui) + ' ÷ 12 × mesi registrati)', X.ammStima, 'stima') : ''}
    ${riga('<b>Risultato' + (X.ammStima ? ' (con ammortamenti stimati)' : '') + '</b>', X.ris, 'tot', pct(sum(X.ris), ricTot))}
  </table></div>`;
  const conf = anni.length > 1 ? `<div class="card" style="margin-top:14px"><h3>Confronto per anno</h3><div class="scroll"><table class="ce"><tr><th>Anno</th><th class="num">Mesi</th><th class="num">Ricavi</th><th class="num">Costi variabili</th><th class="num">Margine</th><th class="num">Costi fissi</th><th class="num">EBITDA</th><th class="num">EBITDA %</th><th class="num">Risultato</th></tr>${anni.slice(0, 3).map(a => { const Y = ceAnno(a); return `<tr><td><b>${a}</b></td><td class="num">${Y.mesi.length}</td><td class="num">${eur(sum(Y.ric))}</td><td class="num">${eur(sum(Y.varc))}</td><td class="num">${eur(sum(Y.mdc))}</td><td class="num">${eur(sum(Y.fis))}</td><td class="num">${eur(sum(Y.ebitda))}</td><td class="num">${pct(sum(Y.ebitda), sum(Y.ric))}</td><td class="num">${eur(sum(Y.ris))}</td></tr>`; }).join('')}</table></div></div>` : `<div class="small muted" style="margin-top:10px">Il confronto con gli anni precedenti compare quando saranno caricati: la contabilità 2024 e 2025 è nel vecchio gestionale (Team System) e non in NTS.</div>`;
  return `<div class="head"><h2>Conto economico trimestrale</h2><span><select class="btn" onchange="UI.anno(this.value)">${anni.map(a => `<option value="${a}" ${a === S.annoCE ? 'selected' : ''}>${a}</option>`).join('')}</select></span></div>
  <div class="alert">Valori <b>come registrati in prima nota</b> (ricavi e costi di competenza, IVA esclusa), registrazioni fino al ${fmtD(S.data.stato.ultima_registrazione)}. Non includono ancora: stipendi e contributi del mese in corso (≈ ${eur(S.data.P.costo_personale_mese)} al mese), accantonamento TFR, variazione delle rimanenze (inventario di fine luglio e fine dicembre), ratei di fine anno. I consumi reali si leggono solo dopo l'inventario: storicamente valgono circa ${S.data.P.consumi_pct_storica || 43}% dei ricavi.</div>
  <div class="card">${tab}</div>${conf}`;
}

// ---------- Andamento ----------
// Serie mensili dell'anno corrente. Conto economico: v_ce_mese. Stato patrimoniale: si cumula v_saldi_conti (dare − avere dall'inizio dei dati fino a fine mese), con le stesse regole di
// posizione(): conti uniti, scoperti = c/c in rosso, anticipi = conti anticipi + SBF anticipati, liquidità = c/c attivi + accantonamenti + cassa.
// Sono valori CONTABILI: seguono le registrazioni di NTS (che si fanno una volta al mese). L'ultimo punto «oggi» è la stima di Fiammetta (movimenti banca, saldi dichiarati dalla banca).
// Riferimenti dell'anno prima (non sono in prima nota): bilancio depositato e registri vendite, dal «Riepilogo consolidato» del 06/11/2026.
const RIF25 = { ricaviTrim: [348967, 127177, 225023, 304582], ricavi: 1005749, personaleComparabile: 248400, pfn: 346000 };
const MESI3 = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MESI_NOME = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const kk = v => v == null || isNaN(v) ? '' : Math.abs(v) >= 1000 ? (v / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(v));
const n1 = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
// variazione tra due valori: cls = good / bad / plain (stabile entro la soglia), buonoSeSu = true se l'aumento è un miglioramento
function variaz(ora, prima, buonoSeSu, soglia) {
  if (ora == null || prima == null || isNaN(ora) || isNaN(prima)) return null;
  const d = ora - prima, p = prima ? 100 * d / Math.abs(prima) : 0, st = Math.abs(p) < (soglia == null ? 1 : soglia);
  return { d, p, cls: st ? 'plain' : ((d > 0) === buonoSeSu ? 'good' : 'bad'), freccia: st ? '▬' : d > 0 ? '▲' : '▼', testo: (p > 0 ? '+' : p < 0 ? '−' : '') + n1(Math.abs(p)).replace(/^0,0$/, '0') + '%' };
}
const chipV = (x, dopo) => x ? `<span class="pill ${x.cls}">${x.freccia} ${x.testo}</span> ${dopo || ''}` : (dopo || '');
// debito finanziario, liquidità e PFN da due funzioni di saldo (per conto e per voce): regole di posizione() — conti uniti, scoperti = c/c in rosso, anticipi = conti anticipi + SBF anticipati, liquidità = c/c attivi + accantonamenti + cassa
function pfDa(saldoConto, saldoVoce) {
  const D = S.data, cat = Object.fromEntries(D.banche.map(b => [Number(b.conto), b.categoria])), uniti = (D.uniti || []).map(u => [Number(u.conto_unito), Number(u.conto_cc)]);
  const righe = Object.keys(cat).map(c => ({ conto: Number(c), cat: cat[c], v: saldoConto(Number(c)) }));
  uniti.forEach(([u, cc]) => { const i = righe.findIndex(x => x.conto === u), r = righe.find(x => x.conto === cc); if (i < 0 || !r) return; r.v += righe.splice(i, 1)[0].v; });
  const di = c => righe.filter(x => x.cat === c), tot = a => sum(a, x => x.v), cc = di('cc'), sbf = di('sbf');
  const scop = -tot(cc.filter(x => x.v < 0)), liq = tot(cc.filter(x => x.v > 0)) + tot(di('accantonamento')) + tot(di('cassa')), ant = -tot(di('anticipi')) - tot(sbf.filter(x => x.v < 0));
  const fin = -saldoVoce('SP.DEB_FINANZIAMENTI'), soci = -saldoVoce('SP.DEB_SOCI');
  return { fin, ant, scop, liq, soci, pfn: fin + ant + scop - liq };
}
function serieAndamento() {
  const D = S.data, rows = D.saldiMese || [], A = Math.max(0, ...D.ce.map(r => r.anno));
  let nM = Math.max(0, ...rows.filter(r => r.anno === A).map(r => r.mese), ...D.ce.filter(r => r.anno === A).map(r => r.mese)), parziale = null;
  // il mese in corso di registrazione (registrazioni ferme prima della fine del mese) non entra nelle serie: darebbe ricavi e costi a metà e confronti sbagliati
  const fineReg = String(D.stato.ultima_registrazione || '').slice(0, 10);
  if (nM && fineReg && Number(fineReg.slice(0, 4)) === A && Number(fineReg.slice(5, 7)) === nM && Number(fineReg.slice(8, 10)) < new Date(A, nM, 0).getDate() - 4) { parziale = { mese: nM, fino: fineReg }; nM -= 1; }
  if (!nM) return parziale ? { A, nM: 0, parziale } : null;
  const M = Array.from({ length: nM }, (_, i) => i + 1);
  const ce = f => M.map(m => sum(D.ce.filter(r => r.anno === A && r.mese === m && f(r)), r => Number(r.saldo) * r.segno));
  const ric = ce(r => r.gruppo === 'RICAVI'), varc = ce(r => r.gruppo === 'COSTI_VARIABILI'), fis = ce(r => r.gruppo === 'COSTI_FISSI');
  const pers = ce(r => r.voce === 'CE.PERSONALE'), serv = ce(r => r.voce === 'CE.SERVIZI_FISSI'), god = ce(r => r.voce === 'CE.GODIMENTO'), altri = fis.map((x, i) => x - pers[i] - serv[i] - god[i]);
  // un mese con il personale registrato per meno della metà del solito ha gli stipendi non ancora registrati (NTS li registra dopo il prospetto dello studio): si stima con il costo mensile dei parametri
  const ord = pers.filter(x => x > 0).sort((a, b) => a - b), med = ord.length ? ord[Math.floor(ord.length / 2)] : 0, costoMese = Number(D.P.costo_personale_mese) || med;
  const persMancante = pers.map(x => med > 0 && x < 0.5 * med ? Math.max(0, costoMese - x) : 0);
  const mdc = ric.map((x, i) => x - varc[i]), fisAdj = fis.map((x, i) => x + persMancante[i]);
  const cumul = a => { let c = 0; return a.map(x => c += x); };
  const ricC = cumul(ric), mdcC = cumul(mdc), fisC = cumul(fisAdj), margC = ricC.map((x, i) => x ? 100 * mdcC[i] / x : null);
  // stato patrimoniale a fine mese
  const perConto = {}, perVoce = {};
  rows.forEach(r => { const k = r.anno * 100 + r.mese, c = Number(r.conto), v = r.voce === 'SP.CREDITI_CLIENTI' && /da emettere/i.test(r.descrizione || '') ? 'SP.CLIENTI_DA_EMETTERE' : (r.voce || ''); const a = (perConto[c] = perConto[c] || {}), b = (perVoce[v] = perVoce[v] || {}); a[k] = (a[k] || 0) + Number(r.saldo); b[k] = (b[k] || 0) + Number(r.saldo); });
  const finoA = (t, m) => { let s = 0; if (t) for (const k in t) if (Number(k) <= A * 100 + m) s += t[k]; return s; };
  const saldoConto = (c, m) => finoA(perConto[c], m), saldoVoce = (v, m) => finoA(perVoce[v], m);
  const pf = M.map(m => pfDa(c => saldoConto(c, m), v => saldoVoce(v, m)));
  // «Clienti c/fatture da emettere» è un saldo di apertura mai movimentato: non sono fatture emesse e aperte, quindi non entra nei crediti verso i clienti (si mostra a parte)
  const crediti = M.map(m => saldoVoce('SP.CREDITI_CLIENTI', m)), daEmettere = M.map(m => saldoVoce('SP.CLIENTI_DA_EMETTERE', m)), trib = M.map(m => -saldoVoce('SP.DEB_TRIBUTARI', m)), prev = M.map(m => -saldoVoce('SP.DEB_PREVIDENZIALI', m));
  const ric3 = M.map((m, i) => i >= 2 ? ric[i] + ric[i - 1] + ric[i - 2] : null), gg = M.map((m, i) => ric3[i] > 0 ? crediti[i] / ric3[i] * (365 / 4) : null);
  const trim = [0, 1, 2, 3].map(q => ({ v: sum(ric.slice(3 * q, 3 * q + 3)), mesi: ric.slice(3 * q, 3 * q + 3).length })).filter(t => t.mesi > 0);
  return { A, nM, M, ric, varc, fis, fisAdj, pers, serv, god, altri, persMancante, mdc, ricC, mdcC, fisC, margC, pf, crediti, daEmettere, trib, prev, ric3, gg, trim, costoMese, parziale };
}
// Grafico a barre (impilate o affiancate) e linee in SVG, senza librerie. o: { lab, bar:[{n,c,v,ghost:[indici]}], stack, line:[{n,c,v,dash}], ref:[{v,t,c}], etic:i=>testo, h }
// Le colonne «ghost» (stima o dato incompleto) sono tratteggiate. Sul telefono il grafico scorre dentro la scheda, non la pagina.
function svgGrafico(o) {
  const W = 640, H = o.h || 250, L = 46, R = 12, T = 18, B = 28, n = o.lab.length, bars = o.bar || [], lines = o.line || [], stack = o.stack !== false;
  const pos = i => stack ? sum(bars, b => Math.max(0, b.v[i] || 0)) : Math.max(0, ...bars.map(b => b.v[i] || 0)), neg = i => stack ? sum(bars, b => Math.min(0, b.v[i] || 0)) : Math.min(0, ...bars.map(b => b.v[i] || 0));
  let hi = 0, lo = 0;
  for (let i = 0; i < n; i++) { hi = Math.max(hi, pos(i)); lo = Math.min(lo, neg(i)); }
  lines.forEach(l => l.v.forEach(x => { if (x != null) { hi = Math.max(hi, x); lo = Math.min(lo, x); } }));
  (o.ref || []).forEach(r => { hi = Math.max(hi, r.v); lo = Math.min(lo, r.v); });
  const nice = x => { const e = Math.pow(10, Math.floor(Math.log10(x || 1))), f = x / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };
  const step = nice((hi - lo) / 4 || 1), top = Math.ceil(hi / step - 1e-9) * step, bot = Math.floor(lo / step + 1e-9) * step || 0, y = v => T + (H - T - B) * (1 - (v - bot) / ((top - bot) || 1));
  const sx = (W - L - R) / n, cx = i => L + sx * (i + 0.5), bw = Math.min(46, sx * 0.66) / (stack ? 1 : Math.max(1, bars.length));
  let g = '';
  for (let t = bot; t <= top + step / 2; t += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="${Math.abs(t) < 1e-9 ? '#9b8d7e' : '#e6dfd5'}" stroke-width="1"/><text x="${L - 6}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="#6f655a">${kk(t)}</text>`;
  bars.forEach((b, bi) => b.v.forEach((val, i) => {
    if (!val) return; const ghost = (b.ghost || []).includes(i);
    let y0, y1;
    if (stack) { const sotto = sum(bars.slice(0, bi), q => val >= 0 ? Math.max(0, q.v[i] || 0) : Math.min(0, q.v[i] || 0)); y0 = y(sotto); y1 = y(sotto + val); }
    else { y0 = y(0); y1 = y(val); }
    const x = stack ? cx(i) - bw / 2 : cx(i) - bw * bars.length / 2 + bw * bi;
    g += `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${(bw - (stack ? 0 : 1)).toFixed(1)}" height="${Math.max(0.5, Math.abs(y0 - y1)).toFixed(1)}" fill="${b.c}" ${ghost ? 'fill-opacity=".45" stroke="#5b4f44" stroke-dasharray="3 2" stroke-width="1"' : (stack && bi ? 'stroke="#fff" stroke-width=".6"' : '')}/>`;
  }));
  (o.ref || []).forEach(r => { g += `<line x1="${L}" x2="${W - R}" y1="${y(r.v).toFixed(1)}" y2="${y(r.v).toFixed(1)}" stroke="${r.c || '#7d6f61'}" stroke-width="1.3" stroke-dasharray="6 4"/>`; });
  lines.forEach(l => {
    let d = '', up = false; l.v.forEach((x, i) => { if (x == null) { up = false; return; } d += `${up ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(x).toFixed(1)} `; up = true; });
    g += `<path d="${d}" fill="none" stroke="${l.c}" stroke-width="2.2" ${l.dash ? 'stroke-dasharray="5 3"' : ''} stroke-linejoin="round"/>`;
    l.v.forEach((x, i) => { if (x != null) g += `<circle cx="${cx(i).toFixed(1)}" cy="${y(x).toFixed(1)}" r="3" fill="#fff" stroke="${l.c}" stroke-width="1.8"/>`; });
  });
  for (let i = 0; i < n; i++) {
    g += `<text x="${cx(i).toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="11" fill="#6f655a">${esc(o.lab[i])}</text>`;
    const e = o.etic ? o.etic(i) : null; if (e) g += `<text x="${cx(i).toFixed(1)}" y="${(y(Math.max(pos(i), 0)) - 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#3d342b">${esc(e)}</text>`;
    const tip = [o.lab[i], ...bars.map(b => b.v[i] ? `${b.n}: ${eur(b.v[i])}` : null), ...lines.map(l => l.v[i] != null ? `${l.n}: ${eur(l.v[i])}` : null)].filter(Boolean).join('\n');
    g += `<rect x="${(cx(i) - sx / 2).toFixed(1)}" y="${T}" width="${sx.toFixed(1)}" height="${H - T - B}" fill="transparent"><title>${esc(tip)}</title></rect>`;
  }
  const leg = [...bars.map(b => `<span><i class="sq" style="background:${b.c}"></i>${esc(b.n)}</span>`), ...lines.map(l => `<span><i class="ln" style="border-color:${l.c};${l.dash ? 'border-top-style:dashed' : ''}"></i>${esc(l.n)}</span>`), ...(o.ref || []).map(r => `<span><i class="ln" style="border-color:${r.c || '#7d6f61'};border-top-style:dashed"></i>${esc(r.t)}</span>`)].join('');
  return `<div class="leg small">${leg}</div><div class="scroll gr"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.titolo || 'grafico')}" style="width:100%;min-width:520px;height:auto;display:block">${g}</svg></div><div class="small muted hint-scroll">scorri il grafico di lato per vedere tutti i mesi</div>`;
}
// Grafico del punto di pareggio (break-even) in SVG. o: { F: costi fissi annui, m: margine di contribuzione (0-1), R: fatturato annuo stimato, anno }
// Asse orizzontale = fatturato annuo; rette: ricavi (y = x), costi totali (F + (1 − m)·x), costi fissi (F). Il pareggio è dove ricavi e costi totali si incontrano.
function svgPareggio(o) {
  const F = o.F, m = o.m, R = o.R, be = m > 0 ? F / m : null;
  if (!(F > 0) || !(m > 0) || !(m < 1)) return '<div class="muted small">Servono almeno un mese di ricavi e un margine di contribuzione positivo per calcolare il pareggio.</div>';
  const W = 640, H = 270, L = 50, Rm = 14, T = 16, B = 34;
  const nice = x => { const e = Math.pow(10, Math.floor(Math.log10(x || 1))), f = x / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };
  const sxStep = nice(Math.max(be, R || 0) * 1.25 / 5), xmax = Math.ceil(Math.max(be, R || 0) * 1.25 / sxStep) * sxStep;
  const ct = x => F + (1 - m) * x, ymax0 = Math.max(xmax, ct(xmax)), syStep = nice(ymax0 / 4), ytop = Math.ceil(ymax0 / syStep - 1e-9) * syStep;
  const x = v => L + (W - L - Rm) * v / xmax, y = v => T + (H - T - B) * (1 - v / ytop), p = (a, b) => `${x(a).toFixed(1)},${y(b).toFixed(1)}`;
  let g = '';
  for (let t = 0; t <= ytop + syStep / 2; t += syStep) g += `<line x1="${L}" x2="${W - Rm}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="${t ? '#e6dfd5' : '#9b8d7e'}" stroke-width="1"/><text x="${L - 6}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="#6f655a">${kk(t)}</text>`;
  for (let t = 0; t <= xmax + sxStep / 2; t += sxStep) g += `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${y(0).toFixed(1)}" y2="${(y(0) + 4).toFixed(1)}" stroke="#9b8d7e"/><text x="${x(t).toFixed(1)}" y="${H - 18}" text-anchor="middle" font-size="11" fill="#6f655a">${kk(t)}</text>`;
  g += `<text x="${((L + W - Rm) / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="11" fill="#6f655a">fatturato annuo</text>`;
  // zona di perdita (prima del pareggio) e di utile (dopo)
  g += `<polygon points="${p(0, 0)} ${p(be, be)} ${p(0, F)}" fill="#c92a2a" fill-opacity=".09"/><polygon points="${p(be, be)} ${p(xmax, xmax)} ${p(xmax, ct(xmax))}" fill="#2b8a3e" fill-opacity=".11"/>`;
  const xp = be * 0.3; g += `<text x="${x(xp).toFixed(1)}" y="${(y((xp + ct(xp)) / 2) + 4).toFixed(1)}" font-size="11" fill="#c92a2a" text-anchor="middle">perdita</text>`;
  const xu = (be + xmax) / 2; g += `<text x="${x(xu).toFixed(1)}" y="${(y((xu + ct(xu)) / 2) + 4).toFixed(1)}" font-size="11" fill="#2b8a3e" text-anchor="middle">utile</text>`;
  // rette
  g += `<line x1="${x(0)}" y1="${y(F).toFixed(1)}" x2="${x(xmax).toFixed(1)}" y2="${y(F).toFixed(1)}" stroke="#8d7f70" stroke-width="1.6" stroke-dasharray="6 4"/>`;
  g += `<line x1="${x(0)}" y1="${y(F).toFixed(1)}" x2="${x(xmax).toFixed(1)}" y2="${y(ct(xmax)).toFixed(1)}" stroke="#c92a2a" stroke-width="2.2"/>`;
  g += `<line x1="${x(0)}" y1="${y(0).toFixed(1)}" x2="${x(xmax).toFixed(1)}" y2="${y(xmax).toFixed(1)}" stroke="#2b8a3e" stroke-width="2.2"/>`;
  // fatturato dell'anno (stima)
  if (R > 0) {
    const xr = x(R), anc = xr > W - 150 ? 'end' : 'start', dx = anc === 'end' ? -5 : 5;
    g += `<line x1="${xr.toFixed(1)}" x2="${xr.toFixed(1)}" y1="${T}" y2="${y(0).toFixed(1)}" stroke="#5b7fa6" stroke-width="1.6" stroke-dasharray="5 3"><title>${esc(`Fatturato ${o.anno} stimato: ${eur(R)}`)}</title></line>`;
    g += `<circle cx="${xr.toFixed(1)}" cy="${y(R).toFixed(1)}" r="3.5" fill="#fff" stroke="#2b8a3e" stroke-width="1.8"/><circle cx="${xr.toFixed(1)}" cy="${y(ct(R)).toFixed(1)}" r="3.5" fill="#fff" stroke="#c92a2a" stroke-width="1.8"/>`;
    g += `<text x="${(xr + dx).toFixed(1)}" y="${T + 10}" text-anchor="${anc}" font-size="11" fill="#5b7fa6">fatturato ${o.anno} stimato ${kk(R)}</text>`;
  }
  // punto di pareggio
  const xb = x(be), ab = xb > W - 140 ? 'end' : 'start';
  g += `<line x1="${xb.toFixed(1)}" x2="${xb.toFixed(1)}" y1="${y(be).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#1f1b16" stroke-width="1" stroke-dasharray="3 3"/>`;
  g += `<circle cx="${xb.toFixed(1)}" cy="${y(be).toFixed(1)}" r="5" fill="#1f1b16"><title>${esc(`Punto di pareggio: ${eur(be)} di fatturato annuo`)}</title></circle>`;
  g += `<text x="${(xb + (ab === 'end' ? -8 : 8)).toFixed(1)}" y="${(y(be) + 16).toFixed(1)}" text-anchor="${ab}" font-size="11.5" font-weight="700" fill="#1f1b16">pareggio ${kk(be)}</text>`;
  if (o.nota) g += `<text x="${L + 6}" y="${T + 10}" font-size="11" font-weight="700" fill="#8a5a00">${esc(o.nota)}</text>`;
  const leg = [['#2b8a3e', 'Ricavi', ''], ['#c92a2a', 'Costi totali (fissi + variabili)', ''], ['#8d7f70', o.etFissi || 'Costi fissi', 'border-top-style:dashed'], ['#5b7fa6', 'Fatturato dell\'anno, stima', 'border-top-style:dashed']].map(([c, t, s]) => `<span><i class="ln" style="border-color:${c};${s}"></i>${esc(t)}</span>`).join('');
  return `<div class="leg small">${leg}</div><div class="scroll gr"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Punto di pareggio" style="width:100%;min-width:520px;height:auto;display:block">${g}</svg></div><div class="small muted hint-scroll">scorri il grafico di lato per vederlo tutto</div>`;
}
// Pareggio vero (utile prima delle imposte = 0), dai dati da inizio anno portati a 12 mesi.
// Costi fissi = costi fissi registrati (con il personale non ancora registrato, stimato) + tredicesima (stima, finché dicembre non è registrato) + TFR (stima, se l'accantonamento non è registrato:
// salari ÷ 13,5, con la quota dei salari sul personale letta dai conti) + ammortamenti (registrati, altrimenti la quota annua dei parametri) + oneri finanziari.
// Margine: ricavi − costi variabili; la variazione delle rimanenze entra solo se registrata, altrimenti rimanenze presunte invariate (avviso).
function pareggioVero(X, D) {
  const A = X.A, nM = X.nM, k = 12 / nM, uM = X.M[nM - 1], ceA = D.ce.filter(r => r.anno === A && r.mese <= uM);
  const tot = f => sum(ceA.filter(f), r => Number(r.saldo) * r.segno);
  const rimRows = ceA.filter(r => /RIMANENZ/i.test(r.voce || '')), rimReg = rimRows.some(r => Math.abs(Number(r.saldo)) > 0.5);
  const rimFuori = sum(rimRows.filter(r => r.gruppo !== 'COSTI_VARIABILI'), r => Number(r.saldo) * r.segno);
  const ric = X.ricC[nM - 1], m = ric > 0 ? (X.mdcC[nM - 1] - rimFuori) / ric : 0;
  const persAnno = (sum(X.pers) + sum(X.persMancante)) * k, tredicesima = uM < 12 ? persAnno / 12 : 0;
  const sm = (D.saldiMese || []).filter(r => r.anno === A && r.voce === 'CE.PERSONALE' && r.mese <= uM), ds = r => String(r.descrizione || '');
  const persReg = sum(sm, r => Number(r.saldo)), salari = sum(sm.filter(r => /salari|stipendi/i.test(ds(r))), r => Number(r.saldo));
  const tfrReg = sm.some(r => /accanton|t\.?\s?f\.?\s?r|fine rapporto/i.test(ds(r)) && !/prev\.?\s*integr/i.test(ds(r)) && Math.abs(Number(r.saldo)) > 0.5);
  const quotaSal = persReg > 0 && salari > 0 ? salari / persReg : 0.72, tfr = tfrReg ? 0 : (persAnno + tredicesima) * quotaSal / 13.5;
  const ammReg = tot(r => r.voce === 'CE.AMMORTAMENTI'), amm = ammReg > 0.5 ? ammReg : (Number(D.P.ammortamenti_annui) || 0);
  const oneri = tot(r => r.voce === 'CE.ONERI_FIN') * k, fisBase = X.fisC[nM - 1] * k, F = fisBase + tredicesima + tfr + amm + oneri;
  return { m, R: ric * k, F, fisBase, tredicesima, tfr, tfrReg, quotaSal, amm, ammReg: ammReg > 0.5, oneri, rimReg, be: m > 0 ? F / m : null };
}
// storico mensile dei conti: si legge una volta sola per ogni invio dal gestionale (non a ogni aggiornamento della pagina). Restituisce il testo da mostrare finché non è pronto (null = pronto)
function assicuraSaldiMese(testa) {
  const D = S.data, chiave = String(D.stato.ultimo_invio || '') + '|' + String(D.stato.ultima_registrazione || '');
  if (S._andErr && S._andErr.k === chiave) return testa + `<div class="alert bad">Non sono riuscita a leggere lo storico mensile dei conti: ${esc(S._andErr.msg)}.<br><button onclick="UI.andRiprova()">Riprova</button></div>`;
  if (!S._saldiMese || S._saldiMese.k !== chiave) {
    if (!S._andCarica) {
      S._andCarica = true;
      all('v_saldi_conti', q => q.order('anno').order('mese').order('conto')).then(r => { S._saldiMese = { k: chiave, rows: r }; S._andErr = null; })
        .catch(e => { console.warn('storico andamento', e); S._andErr = { k: chiave, msg: e.message || String(e) }; })
        .finally(() => { S._andCarica = false; if (S.view === 'andamento') { S._keepScroll = true; render(); } });
    }
    return testa + '<div class="card">Leggo lo storico mensile dei conti…</div>';
  }
  D.saldiMese = S._saldiMese.rows; return null;
}
function pageAndamentoMese() {
  const D = S.data, head = `<div class="head"><h2>Andamento</h2></div>${andTabs()}`;
  const att = assicuraSaldiMese(head); if (att) return att;
  const X = serieAndamento(); if (!X || !X.nM) return head + `<div class="card">${X && X.parziale ? `Il primo mese dell'anno è ancora in corso di registrazione (registrazioni fino al ${fmtD(X.parziale.fino)}): lo storico comparirà a mese completo.` : 'Nessuna registrazione contabile caricata: non c\'è ancora uno storico da mostrare.'}</div>`;
  const { A, nM, M, pf } = X, pos = posizione(), last = nM - 1, lab = M.map(m => MESI3[m - 1]), nome = i => MESI_NOME[M[i] - 1], aMese = i => (/^a/.test(nome(i)) ? 'ad ' : 'a ') + nome(i), cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const fine = D.stato.ultima_registrazione, fineISO = String(fine || '').slice(0, 10);
  const lag = D.banche.filter(b => ['cc', 'anticipi', 'sbf'].includes(b.categoria) && Math.abs(Number(b.saldo)) > 0.5 && b.ultima_registrazione && fineISO && giorni(String(b.ultima_registrazione).slice(0, 10), fineISO) > 15).sort((a, b) => String(a.ultima_registrazione).localeCompare(String(b.ultima_registrazione)));
  const pfnT = pf.map(x => x.pfn + x.soci), ultimaPers = X.persMancante.map((x, i) => x > 0 ? i : -1).filter(i => i >= 0);
  // ---- riquadri di lettura rapida
  const nq = Math.floor(nM / 3), r3 = nM >= 6 ? variaz(sum(X.ric.slice(-3)), sum(X.ric.slice(-6, -3)), true, 2) : null;
  const rYTD = nq >= 1 ? variaz(sum(X.ric.slice(0, 3 * nq)), sum(RIF25.ricaviTrim.slice(0, nq)), true, 2) : null;
  const vPfn = variaz(pf[last].pfn, pf[0].pfn, false, 1), vTot = variaz(pfnT[last], pfnT[0], false, 1), vErar = variaz(X.trib[last] + X.prev[last], X.trib[0] + X.prev[0], false, 3);
  const persOk = X.pers.map((x, i) => X.persMancante[i] ? null : x).filter(x => x != null), pers3 = persOk.length ? sum(persOk.slice(-3)) / Math.min(3, persOk.length) : null, vPers = variaz(pers3, RIF25.personaleComparabile / 12, false, 3);
  const g0 = X.gg[last], g1 = last >= 5 ? X.gg[last - 3] : null, vGg = variaz(g0, g1, false, 3), vMarg = last >= 4 ? variaz(X.margC[last], X.margC[Math.max(2, last - 4)], true, 2) : null;
  const punti = v => v ? `<span class="pill plain">${v.freccia} ${(v.d > 0 ? '+' : v.d < 0 ? '−' : '')}${n1(Math.abs(v.d))} punti</span>` : '';
  const kpi = `<div class="card" style="margin-bottom:14px"><div class="row4">
    ${kpiBox('Ricavi da inizio anno', eur(sum(X.ric)), nq >= 1 ? chipV(rYTD, `primi ${3 * nq} mesi: ${eur(sum(X.ric.slice(0, 3 * nq)))} contro ${eur(sum(RIF25.ricaviTrim.slice(0, nq)))} del ${A - 1}`) : `${nM} ${nM === 1 ? 'mese' : 'mesi'} registrati`)}
    ${kpiBox('Ricavi ultimi 3 mesi', r3 ? eur(sum(X.ric.slice(-3))) : '–', r3 ? chipV(r3, `${MESI3[M[last] - 3]}–${MESI3[M[last] - 1]} contro i 3 mesi prima (${eur(sum(X.ric.slice(-6, -3)))})`) : 'servono almeno 6 mesi')}
    ${kpiBox('PFN bancaria a fine ' + nome(last), eur(pf[last].pfn), chipV(vPfn, `contro ${eur(pf[0].pfn)} a fine gennaio (contabile) · oggi, stima: ${eur(pos.pfnStima)}`))}
    ${kpiBox('PFN con il finanziamento soci', eur(pfnT[last]), chipV(vTot, `fine ${nome(last)}, contabile; soci ${eur(pf[last].soci)} contro ${eur(pf[0].soci)} a gennaio · oggi, stima: ${eur(pos.pfnTotStima)}`))}
    ${kpiBox('Erario e INPS da pagare', eur(X.trib[last] + X.prev[last]), chipV(vErar, `fine ${nome(last)} contro ${eur(X.trib[0] + X.prev[0])} a gennaio (come registrato)`))}
    ${kpiBox('Costo del personale al mese', pers3 == null ? '–' : eur(pers3), chipV(vPers, `media ultimi mesi completi contro ${eur(RIF25.personaleComparabile / 12)} nel ${A - 1} (comparabile)`))}
    ${kpiBox('Giorni di credito ai clienti', g0 == null ? '–' : Math.round(g0) + ' giorni', g0 == null ? 'servono almeno 3 mesi' : chipV(vGg, `crediti ${eur(X.crediti[last])} ÷ ricavi ultimi 3 mesi · indicativo`))}
    ${kpiBox('Margine di contribuzione', X.margC[last] == null ? '–' : n1(X.margC[last]) + '%', (vMarg ? punti(vMarg) + ` rispetto a fine ${nome(Math.max(2, last - 4))} · ` : '') + 'progressivo da inizio anno, prima della variazione delle rimanenze: indicativo')}
  </div></div>`;
  // ---- grafico del debito finanziario
  const dMax = pf.reduce((m, x, i) => x.pfn > pf[m].pfn ? i : m, 0);
  const lab3 = [...lab, 'oggi*'], gh = [nM], oggiP = { fin: pos.fin, ant: pos.s.anticipi, scop: pos.s.scoperti, liq: pos.s.liquidita, soci: pos.soci, pfn: pos.pfnStima };
  const ser = c => [...pf.map(x => x[c]), oggiP[c]];
  const cDebito = svgGrafico({ titolo: 'Debito finanziario e PFN mese per mese', lab: lab3, h: 280,
    bar: [{ n: 'Finanziamenti e mutui', c: '#8d7f70', v: ser('fin'), ghost: gh }, { n: 'Anticipi', c: '#d9480f', v: ser('ant'), ghost: gh }, { n: 'Scoperti di c/c', c: '#c92a2a', v: ser('scop'), ghost: gh }, { n: 'Finanziamento soci', c: '#5b7fa6', v: ser('soci'), ghost: gh }],
    line: [{ n: 'PFN bancaria (debito bancario − liquidità)', c: '#1f1b16', v: ser('pfn') }, { n: 'Liquidità', c: '#2b8a3e', v: ser('liq') }],
    ref: [{ v: RIF25.pfn, t: `PFN bancaria al 31/12/${A - 1}: circa ${kk(RIF25.pfn)} (riepilogo consolidato)`, c: '#7d6f61' }],
    etic: i => kk([...pf.map(x => x.fin + x.ant + x.scop + x.soci), oggiP.fin + oggiP.ant + oggiP.scop + oggiP.soci][i]) });
  const letDebito = `A fine ${nome(last)} la PFN bancaria contabile è <b>${eur(pf[last].pfn)}</b>: ${vPfn.d <= 0 ? '' : '+'}${eur(vPfn.d)} rispetto a fine gennaio (${eur(pf[0].pfn)}). Il punto più alto è stato ${aMese(dMax)} (${eur(pf[dMax].pfn)}). Oggi la stima è ${eur(pos.pfnStima)} (movimenti della banca e saldi dichiarati da Cassa Padana: più recente del contabile). Il finanziamento soci (${eur(pf[last].soci)}, a gennaio ${eur(pf[0].soci)}) non è nella PFN bancaria: con i soci il debito finanziario è ${eur(pfnT[last])} (a gennaio ${eur(pfnT[0])}). La barra è il debito lordo, la linea nera il debito al netto della liquidità.`;
  // ---- ricavi
  const cRic = svgGrafico({ titolo: 'Ricavi per mese', lab, bar: [{ n: 'Ricavi del mese', c: '#d9480f', v: X.ric }], line: [{ n: 'Media dei 3 mesi (per mese)', c: '#1f1b16', v: X.ric3.map(x => x == null ? null : x / 3) }], ref: [{ v: RIF25.ricavi / 12, t: `media mensile ${A - 1}: ${kk(RIF25.ricavi / 12)}` }], etic: i => kk(X.ric[i]) });
  const mBest = X.ric.indexOf(Math.max(...X.ric));
  const letRic = `Da inizio anno ${eur(sum(X.ric))}. Ultimi tre mesi ${eur(sum(X.ric.slice(-3)))}${r3 ? ` (${r3.testo} sui tre mesi prima)` : ''}. Mese migliore: ${nome(mBest)} (${eur(X.ric[mBest])}). I ricavi sono IVA esclusa, di competenza del mese di registrazione.`;
  const dT = X.trim.map((t, q) => variaz(t.v, RIF25.ricaviTrim[q], true, 2));
  const cTrim = svgGrafico({ titolo: 'Ricavi per trimestre contro l\'anno prima', lab: ['T1', 'T2', 'T3', 'T4'], stack: false, bar: [{ n: String(A - 1), c: '#c9b9a6', v: RIF25.ricaviTrim }, { n: String(A), c: '#d9480f', v: [0, 1, 2, 3].map(q => X.trim[q] ? X.trim[q].v : 0), ghost: X.trim.map((t, q) => t.mesi < 3 ? q : -1).filter(q => q >= 0) }], etic: i => kk(RIF25.ricaviTrim[i]) });
  const letTrim = X.trim.map((t, q) => `T${q + 1}: ${eur(t.v)} contro ${eur(RIF25.ricaviTrim[q])} (${dT[q].testo})${t.mesi < 3 ? ` — solo ${t.mesi} ${t.mesi === 1 ? 'mese' : 'mesi'}, non confrontabile` : ''}`).join(' · ') + `. ${A - 1}: registri vendite.`;
  // ---- margine e costi fissi
  const PV = pareggioVero(X, D), bep = PV.be, avvRim = PV.rimReg ? '' : `<div class="alert"><b>Attenzione: grafico fatto con rimanenze presunte invariate.</b> La variazione del magazzino ${A} non è ancora registrata (l'inventario è a fine luglio e fine dicembre): il margine è calcolato come se il magazzino fosse rimasto uguale a inizio anno. Se è calato, il margine vero è più basso e il pareggio più alto; se è cresciuto, il contrario.</div>`;
  const cMarg = avvRim + svgPareggio({ F: PV.F, m: PV.m, R: PV.R, anno: A, etFissi: 'Costi fissi (con tredicesima, TFR, ammortamenti, oneri finanziari)', nota: PV.rimReg ? '' : 'rimanenze presunte invariate' });
  const letMarg = bep == null ? 'Il margine di contribuzione non è positivo: il pareggio non si può calcolare.' : `Pareggio vero: il fatturato a cui l'utile prima delle imposte è zero. Da gennaio a ${nome(last)}, portati a 12 mesi: margine di contribuzione ${n1(100 * PV.m)}% dei ricavi${PV.rimReg ? '' : ' (rimanenze presunte invariate)'}; costi fissi <b>${eur(PV.F)}</b> l'anno = costi fissi registrati ${eur(PV.fisBase)}${ultimaPers.length ? ` (compreso il personale di ${ultimaPers.map(nome).join(', ')} non ancora registrato, stimato)` : ''}${PV.tredicesima ? ` + tredicesima ${eur(PV.tredicesima)} (stima: un mese di personale)` : ''}${PV.tfr ? ` + TFR ${eur(PV.tfr)} (stima: salari ÷ 13,5)` : ''} + ammortamenti ${eur(PV.amm)} (${PV.ammReg ? 'registrati' : 'quota annua dei parametri'}) + oneri finanziari ${eur(PV.oneri)}. Il <b>punto di pareggio</b> è a <b>${eur(bep)}</b> di fatturato annuo. Al ritmo attuale il fatturato ${A} arriva a circa ${eur(PV.R)}: ${PV.R >= bep ? `${eur(PV.R - bep)} sopra il pareggio (margine di sicurezza ${n1(100 * (PV.R - bep) / PV.R)}%)` : `${eur(bep - PV.R)} sotto il pareggio`}. Le imposte non sono comprese.`;
  // ---- costi fissi
  const ghP = ultimaPers;
  const cFissi = svgGrafico({ titolo: 'Costi fissi per mese', lab, bar: [{ n: 'Personale', c: '#d9480f', v: X.pers }, { n: 'Personale non ancora registrato (stima)', c: '#d9480f', v: X.persMancante, ghost: ghP }, { n: 'Servizi fissi', c: '#f59f00', v: X.serv }, { n: 'Affitti e noleggi', c: '#8d7f70', v: X.god }, { n: 'Altri oneri', c: '#c9b9a6', v: X.altri }], etic: i => kk(X.fisAdj[i]) });
  const letFissi = `Costi fissi medi ${eur(sum(X.fisAdj) / nM)} al mese. Il personale registrato è ${pers3 == null ? '–' : eur(pers3)} al mese negli ultimi mesi completi, contro ${eur(RIF25.personaleComparabile / 12)} nel ${A - 1} (comparabile): ${vPers ? vPers.testo : ''}${ultimaPers.length ? `. ${cap(ultimaPers.map(nome).join(', '))}: stipendi non ancora registrati in NTS, aggiunta una stima di ${eur(X.costoMese)} (parametro «costo del personale al mese»)` : ''}.`;
  // ---- crediti ai clienti
  const cCred = svgGrafico({ titolo: 'Crediti verso clienti a fine mese', lab, bar: [{ n: 'Crediti verso clienti (fatture e RiBa aperte, lordi di IVA)', c: '#5b7fa6', v: X.crediti }], etic: i => kk(X.crediti[i]) });
  const letCred = `Crediti lordi a fine ${nome(last)}: ${eur(X.crediti[last])} (a gennaio ${eur(X.crediti[0])}). ${g0 != null ? `Equivalgono a ${Math.round(g0)} giorni di ricavi degli ultimi 3 mesi${g1 != null ? ` (tre mesi prima ${Math.round(g1)})` : ''}: stima prudente, perché i crediti comprendono l'IVA e i ricavi no.` : ''} Comprendono le fatture anticipate (non sono nette dagli anticipi) e i saldi vecchi non ancora incassati.${Math.abs(X.daEmettere[last]) > 0.5 ? ` <b>Esclusi ${eur(X.daEmettere[last])}</b> del conto «Clienti c/fatture da emettere»: è un saldo di apertura del ${A} mai movimentato e non sono fatture aperte; da chiarire con Miriam a che cosa corrisponde.` : ''}`;
  // ---- erario e INPS
  const cErar = svgGrafico({ titolo: 'Debiti verso Erario e INPS a fine mese', lab, bar: [{ n: 'Debiti tributari', c: '#c92a2a', v: X.trib }, { n: 'Debiti previdenziali (INPS, INAIL)', c: '#e67700', v: X.prev }], etic: i => kk(X.trib[i] + X.prev[i]) });
  const ader = sum(D.piani.filter(p => p.tipo === 'ader' && (p.stato || 'attivo') === 'attivo'), p => statoAder(p).residuo);
  const letErar = `A fine ${nome(last)} ${eur(X.trib[last] + X.prev[last])} (a gennaio ${eur(X.trib[0] + X.prev[0])}): tributari ${eur(X.trib[last])}, previdenziali ${eur(X.prev[last])}. Sono i debiti come registrati in NTS: i versamenti F24 si registrano dopo l'estratto conto, quindi l'ultimo mese può essere più alto del reale.${ader > 0.5 ? ` A questi si aggiungono le rateizzazioni AdER (residuo di oggi ${eur(ader)}): NTS non le espone come debito perché le rate si registrano a costo quando si pagano.` : ''}`;
  const card = (t, graf, lett, extra) => `<div class="card"><h3>${t}</h3>${graf}<div class="small" style="margin-top:8px">${lett}</div>${extra || ''}</div>`;
  // ---- cassa generata da inizio anno (solo anno in corso)
  const apD = aperturaAnno(X), CG = Array.isArray(apD) && apD.length ? calcCassaGenerata(X, fotoApertura(apD)) : null, sl = a => a.slice(0, nM);
  const cardCG = CG ? card('Cassa generata da inizio anno',
    `<div class="row4" style="margin-bottom:10px">${kpiBox('Cassa generata dal 1 gennaio', eur(CG.cum), `a fine ${nome(last)} (contabile) · prima di rimborsare i debiti`)}${CG.stima != null ? kpiBox('A fine anno, al ritmo attuale', eur(CG.stima), 'stima proporzionale ai giorni trascorsi: un ordine di grandezza') : ''}</div>`
      + svgGrafico({ titolo: 'Cassa generata da inizio anno', lab, h: 240, stack: false, bar: [{ n: 'Cassa generata nel mese', c: '#c9b9a6', v: sl(CG.mens) }], line: [{ n: 'Cumulata da inizio anno', c: '#d9480f', v: sl(CG.cumul) }], ref: CG.stima != null ? [{ v: CG.stima, t: 'stima a fine anno', c: '#5b7fa6' }] : [] }),
    `Da gennaio a ${nome(last)} l'attività ha generato <b>${eur(CG.cum)}</b> di cassa prima di rimborsare i debiti: riduzione della PFN bancaria ${eur(CG.tot.pfn)} (contabile) + rate dei piani fornitori pagate ${eur(CG.tot.forn)} (Tecno 3FP, Torneria) + imposte e contributi di anni precedenti saldati ${eur(CG.tot.imp)} + TFR liquidato ${eur(CG.tot.tfr)} − apporti dei soci ${eur(CG.tot.soci)}. Non è l'utile: mancano rimanenze e ammortamenti, e crediti e fornitori contano solo per quanto passa dalla PFN. Un mese negativo significa che l'attività ha assorbito cassa (per esempio la tredicesima a gennaio). ${CG.stima != null ? `Riportata a 12 mesi in proporzione ai giorni trascorsi sarebbe circa ${eur(CG.stima)} a fine anno: la cassa non è lineare (tredicesima a gennaio, imposte, stagionalità), quindi è un ordine di grandezza. ` : ''}La PFN è quella contabile: quando si registrano i movimenti bancari ancora mancanti la cifra cambia. Il confronto con gli esercizi precedenti è nella scheda «Anno su anno».`)
    : card('Cassa generata da inizio anno', '', apD === undefined ? `Leggo i saldi di apertura dell'anno…` : `Servono i saldi di apertura dell'anno in prima nota per calcolarla.`);
  // ---- tabella dei numeri
  const riga = (t, arr, ogg, cls) => `<tr class="${cls || ''}"><td>${t}</td>${arr.map(v => `<td class="num">${v == null ? '–' : eur(v)}</td>`).join('')}<td class="num">${ogg == null ? '' : eur(ogg)}</td></tr>`;
  const righeCG = CG ? riga('Cassa generata · riduzione PFN bancaria', sl(CG.dP)) + riga('Cassa generata · rate piani fornitori pagate', sl(CG.forn)) + riga('Cassa generata · imposte e contributi anni precedenti', sl(CG.imp)) + riga('Cassa generata · TFR liquidato', sl(CG.tfr)) + riga('Cassa generata · apporti dei soci (−)', sl(CG.dS).map(v => v ? -v : 0)) + riga('<b>Cassa generata · nel mese</b>', sl(CG.mens), null, 'tot') + riga('Cassa generata · cumulata', sl(CG.cumul)) : '';
  const tab = `<details class="piano" style="margin-top:14px"><summary><span class="nm">I numeri di tutti i grafici, mese per mese</span><span class="small muted">per le verifiche</span></summary><div class="body"><div class="scroll"><table class="ce"><tr><th>Voce</th>${lab.map(l => `<th class="num">${l}</th>`).join('')}<th class="num">oggi (stima)</th></tr>
    ${riga('Ricavi del mese', X.ric)}${riga('Costi variabili', X.varc)}${riga('<b>Margine di contribuzione</b>', X.mdc, null, 'tot')}${riga('Costi fissi registrati', X.fis)}${riga('Personale non registrato (stima)', X.persMancante)}${riga('<b>Risultato operativo di prima nota</b>', X.mdc.map((x, i) => x - X.fisAdj[i]), null, 'tot')}
    ${riga('Finanziamenti e mutui', pf.map(x => x.fin), oggiP.fin)}${riga('Anticipi', pf.map(x => x.ant), oggiP.ant)}${riga('Scoperti di c/c', pf.map(x => x.scop), oggiP.scop)}${riga('Liquidità', pf.map(x => x.liq), oggiP.liq)}${riga('<b>PFN bancaria</b>', pf.map(x => x.pfn), oggiP.pfn, 'tot')}${riga('Finanziamento soci', pf.map(x => x.soci), oggiP.soci)}${riga('<b>PFN con i soci</b>', pfnT, oggiP.pfn + oggiP.soci, 'tot')}
    ${riga('Crediti verso clienti (fatture e RiBa aperte)', X.crediti)}${riga('Clienti c/fatture da emettere (esclusi dai crediti)', X.daEmettere)}<tr><td>Giorni di credito (indicativo)</td>${X.gg.map(v => `<td class="num">${v == null ? '–' : Math.round(v)}</td>`).join('')}<td></td></tr>${riga('Debiti tributari', X.trib)}${riga('Debiti previdenziali', X.prev)}${righeCG}
  </table></div></div></details>`;
  return `<div class="head"><h2>Andamento ${A}</h2><span class="small muted">mese per mese, da gennaio a ${nome(last)}</span></div>${andTabs()}
  <div class="alert"><b>Come leggere queste pagine.</b> Sono valori <b>contabili</b>: seguono le registrazioni di NTS (registrazioni fino al ${fmtD(fine)}), che Miriam fa una volta al mese dopo l'estratto conto. Il punto «oggi*» (tratteggiato) è la stima di Fiammetta e può discostarsi dall'ultimo mese contabile. L'anno prima non è in prima nota: i riferimenti ${A - 1} vengono dal bilancio depositato e dai registri vendite. Nei riquadri la freccia è verde se l'indice migliora, rossa se peggiora, grigia se è praticamente fermo.${X.parziale ? `<br><b>${cap(MESI_NOME[X.parziale.mese - 1])} è ancora in registrazione</b> (fino al ${fmtD(X.parziale.fino)}): entra nei grafici a mese completo; il punto «oggi*» lo comprende già.` : ''}${lag.length ? `<br><b>Conti con l'ultima registrazione più indietro del resto della contabilità</b> (se mancano movimenti, i saldi dei mesi recenti non li comprendono): ${lag.map(b => `${esc(b.descrizione)} al ${fmtD(b.ultima_registrazione)}`).join(' · ')}.` : ''}</div>
  ${kpi}
  <div class="stack">
  ${card('Debito finanziario e PFN', cDebito, letDebito)}
  ${cardCG}
  <div class="rowg">${card('Ricavi per mese', cRic, letRic)}${card('Ricavi per trimestre contro ' + (A - 1), cTrim, letTrim)}</div>
  <div class="rowg">${card('Punto di pareggio (break-even)', cMarg, letMarg)}${card('Costi fissi per mese', cFissi, letFissi)}</div>
  <div class="rowg">${card('Crediti verso clienti', cCred, letCred)}${card('Erario e INPS', cErar, letErar)}</div>
  </div>${tab}`;
}

// ---------- Anno su anno ----------
// Confronto tra anni: «l'andamento di anno in anno è migliorato?». Si confrontano gli STESSI mesi (gen–ultimo mese completo), così la stagionalità non falsa il confronto.
// Fonti:
//  · fatturato = fatture di vendita (tipo A e D, serie 00) meno note di credito (N): erp_documenti — 2024 e 2025 dal vecchio gestionale (OLDMAGIKAL), dal 2026 da NTS. Nel 2025 coincide con i registri vendite.
//  · acquisti = fatture dei fornitori, imponibile: 2024 e 2025 tipo L del vecchio gestionale; dal 2026 il registro IVA acquisti (erp_moviva), perché in NTS la fattura di acquisto si registra in prima nota senza documento.
//  · paese dei clienti: erp_conti. Inizio anno: saldi di apertura in prima nota (erp_prinot, causali 4999 «prima apertura» e 4063 «riapertura dei conti»).
//  · la contabilità 2024-2025 NON è in NTS (parte dal 1° gennaio 2026): per quegli anni si usano solo i numeri del bilancio depositato qui sotto. Dal 2027 il conto economico si confronta direttamente dalla prima nota.
const STORICO = { 2024: { utile: 23098 }, 2025: { ricavi: 1006028, personale: 285362, ebitda: 61975, utile: 8194 } };
const COL_ANNO = ['#c9b9a6', '#8d7f70', '#d9480f']; // anno − 2, anno − 1, anno in corso
const annoRif = () => { const o = new Date(), m = o.getMonth(); return m < 1 ? { A: o.getFullYear() - 1, nM: 12 } : { A: o.getFullYear(), nM: m }; };
const nomeCli = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s.(])([a-zà-ù])/g, (m, p, c) => p + c.toUpperCase());
const andTabs = () => `<div class="tabs" style="margin:0 0 12px">${[['mese', 'Mese per mese'], ['anno', 'Anno su anno']].map(([k, l]) => `<button class="${(S.andTab || 'mese') === k ? 'on' : ''}" onclick="UI.andTab('${k}')">${l}</button>`).join('')}</div>`;
async function allCols(table, cols, build) {
  let out = [], from = 0; const page = 1000;
  for (;;) {
    let q = S.sb.from(table).select(cols); if (build) q = build(q);
    const { data, error } = await q.range(from, from + page - 1);
    if (error) throw error;
    out = out.concat(data || []); if (!data || data.length < page) break; from += page;
  }
  return out;
}
async function caricaAnno(chiave) {
  const { A } = annoRif(), da = (new Date().getFullYear() - 3) + '-01-01';
  const [docs, cli, iva, ap] = await Promise.all([
    allCols('erp_documenti', 'chiave,tipork,serie,datdoc,conto,tipo_cf,imponibile', q => q.in('tipork', ['A', 'D', 'N', 'L']).gte('datdoc', da).order('chiave')),
    allCols('erp_conti', 'conto,descrizione,paese,piva', q => q.eq('tipo', 'C').order('conto')),
    allCols('erp_moviva', 'chiave,datreg,imponib', q => q.eq('tregiva', 'A').order('chiave')),
    allCols('erp_prinot', 'conto,dare,avere', q => q.eq('datreg', A + '-01-01').in('causale', [4999, 4063]).order('numreg').order('riga'))
  ]);
  S._annoDati = { k: chiave, docs, cli, iva, ap };
}
// restituisce il testo da mostrare finché i dati non sono pronti (null = pronti)
function assicuraAnno(testa) {
  const D = S.data, k = String(D.stato.ultimo_invio || '') + '|' + String(D.stato.ultima_registrazione || '');
  if (S._annoErr && S._annoErr.k === k) return testa + `<div class="alert bad">Non sono riuscita a leggere le fatture degli anni scorsi: ${esc(S._annoErr.msg)}.<br><button onclick="UI.annoRiprova()">Riprova</button></div>`;
  if (!S._annoDati || S._annoDati.k !== k) {
    if (!S._annoCarica) {
      S._annoCarica = true;
      caricaAnno(k).then(() => { S._annoErr = null; }).catch(e => { console.warn('anno su anno', e); S._annoErr = { k, msg: e.message || String(e) }; })
        .finally(() => { S._annoCarica = false; if (S.view === 'andamento') { S._keepScroll = true; render(); } });
    }
    return testa + '<div class="card">Leggo le fatture degli ultimi anni…</div>';
  }
  return null;
}
function calcAnno() {
  const R = S._annoDati; if (!R) return null;
  const { A, nM } = annoRif(), anni = [A - 2, A - 1, A], cli = new Map(R.cli.map(c => [Number(c.conto), c]));
  // estero = paese diverso da Italia (sigle I / IT o vuoto); se manca il paese, si guarda il prefisso della partita IVA
  const estero = c => { const x = cli.get(Number(c)); if (!x) return false; const p = String(x.paese || '').trim().toUpperCase(); if (p) return p !== 'I' && p !== 'IT'; const v = String(x.piva || '').trim().toUpperCase(); return /^[A-Z]{2}/.test(v) && !v.startsWith('IT'); };
  const Z = () => Array(12).fill(0), fat = {}, lor = {}, nf = {}, aDoc = {}, aIva = {}, cl = {};
  anni.forEach(y => { fat[y] = Z(); lor[y] = Z(); nf[y] = Z(); aDoc[y] = Z(); aIva[y] = Z(); cl[y] = {}; });
  R.docs.forEach(d => {
    const y = Number(String(d.datdoc).slice(0, 4)), m = Number(String(d.datdoc).slice(5, 7)) - 1; if (!fat[y] || !(m >= 0)) return;
    const imp = Number(d.imponibile) || 0, ven = (d.tipork === 'A' || d.tipork === 'D') && String(d.serie).trim() === '00', nc = d.tipork === 'N' && d.tipo_cf === 'C';
    if (ven || nc) { const v = nc ? -imp : imp; fat[y][m] += v; if (ven) { nf[y][m]++; lor[y][m] += imp; } const c = Number(d.conto); (cl[y][c] = cl[y][c] || Z())[m] += v; }
    else if (d.tipork === 'L') aDoc[y][m] += imp;
  });
  const conIva = new Set();
  R.iva.forEach(r => { const y = Number(String(r.datreg).slice(0, 4)), m = Number(String(r.datreg).slice(5, 7)) - 1; if (!aIva[y] || !(m >= 0)) return; aIva[y][m] += Number(r.imponib) || 0; conIva.add(y); });
  const acq = {}, fonte = {};
  anni.forEach(y => { if (conIva.has(y)) { acq[y] = aIva[y]; fonte[y] = 'iva'; } else if (sum(aDoc[y]) > 0) { acq[y] = aDoc[y]; fonte[y] = 'doc'; } else acq[y] = null; });
  const ytd = a => a ? sum(a.slice(0, nM)) : null;
  // il cliente principale è quello che ha fatturato di più nell'ultimo anno intero disponibile
  const base = [A - 1, A - 2, A].find(y => sum(fat[y]) > 0), tot1 = Object.entries(cl[base] || {}).map(([c, a]) => [Number(c), sum(a)]).sort((p, q) => q[1] - p[1]), pc = tot1.length ? tot1[0][0] : null;
  const nomeDi = c => nomeCli((cli.get(Number(c)) || {}).descrizione || String(c));
  const R1 = {};
  anni.forEach(y => {
    const f = ytd(fat[y]), per = Object.entries(cl[y]).map(([c, a]) => [Number(c), sum(a.slice(0, nM))]).filter(([, v]) => Math.abs(v) > 0.005).sort((p, q) => q[1] - p[1]);
    const ven = sum(nf[y].slice(0, nM)), pcv = (per.find(p => p[0] === pc) || [0, 0])[1], a = acq[y], ay = ytd(a);
    R1[y] = { ha: sum(fat[y]) !== 0, f, fAnno: sum(fat[y]), ven, medio: ven ? sum(lor[y].slice(0, nM)) / ven : null, nCli: per.filter(p => p[1] > 0).length,
      est: f > 0 ? 100 * sum(per.filter(p => estero(p[0])), p => p[1]) / f : null, estAltri: sum(per.filter(p => p[0] !== pc && estero(p[0])), p => p[1]), itAltri: sum(per.filter(p => p[0] !== pc && !estero(p[0])), p => p[1]), pcv, quota: f > 0 ? 100 * pcv / f : null, senza: f - pcv, top5: f > 0 ? 100 * sum(per.slice(0, 5), p => p[1]) / f : null, top: per.slice(0, 5),
      acq: ay, acqAnno: a ? sum(a) : null, rapp: ay != null && f > 0 ? 100 * ay / f : null, rappAnno: a && sum(fat[y]) > 0 ? 100 * sum(a) / sum(fat[y]) : null };
  });
  return { A, nM, anni, fat, nf, acq, fonte, R1, pc, pcNome: pc ? nomeDi(pc) : null, nomeDi };
}
// saldi di apertura dell'anno (prima nota, causali di apertura): stesse regole di serieAndamento per debito, liquidità, Erario e crediti
function fotoApertura(ap) {
  const D = S.data, info = {}; (D.saldiMese || []).forEach(r => { if (!info[r.conto]) info[r.conto] = r; });
  const perConto = {}, perVoce = {};
  ap.forEach(r => { const c = Number(r.conto), s = Number(r.dare) - Number(r.avere), i = info[c] || {}, v = i.voce === 'SP.CREDITI_CLIENTI' && /da emettere/i.test(i.descrizione || '') ? 'SP.CLIENTI_DA_EMETTERE' : (i.voce || ''); perConto[c] = (perConto[c] || 0) + s; perVoce[v] = (perVoce[v] || 0) + s; });
  const p = pfDa(c => perConto[c] || 0, v => perVoce[v] || 0);
  return { ...p, trib: -(perVoce['SP.DEB_TRIBUTARI'] || 0), prev: -(perVoce['SP.DEB_PREVIDENZIALI'] || 0), crediti: perVoce['SP.CREDITI_CLIENTI'] || 0, daEmettere: perVoce['SP.CLIENTI_DA_EMETTERE'] || 0 };
}
// Cassa generata dall'attività da inizio anno (definizione della nota «Sostenibilità 2027», 25/11/2026): è il denaro che l'attività ha prodotto prima di rimborsare i debiti.
//   cassa generata = riduzione della PFN bancaria + pagamenti di debiti non bancari − apporti dei soci
//  · riduzione PFN bancaria: PFN contabile del mese prima (o di apertura) meno quella a fine mese (stessa PFN del resto della pagina)
//  · pagamenti non bancari: rate dei piani fornitori segnate pagate (Tecno 3FP, Torneria), «Altre imposte esercizi precedenti» (voce CE.STRAORD_IMPOSTE_PREC: carichi AdER/INPS di anni prima saldati) e TFR liquidato (movimenti in dare del fondo TFR)
//  · apporti dei soci: aumento del finanziamento soci (denaro entrato dai soci, non prodotto dall'attività)
// Non è l'utile (niente rimanenze, ammortamenti, crediti e fornitori fuori dalla PFN): è una misura di cassa. Solo l'anno in corso, perché la contabilità degli anni scorsi non è in NTS.
function calcCassaGenerata(X, ap) {
  const D = S.data, A = X.A, nM = X.nM; if (!ap || !nM) return null;
  const Z = () => Array(12).fill(0), imp = Z(), tfr = Z(), forn = Z();
  (D.saldiMese || []).forEach(r => { if (Number(r.anno) !== A) return; const m = Number(r.mese) - 1; if (r.voce === 'CE.STRAORD_IMPOSTE_PREC') imp[m] += Number(r.dare) - Number(r.avere); else if (r.voce === 'SP.TFR') tfr[m] += Number(r.dare); });
  (D.rate || []).forEach(r => { if (r.tipo !== 'fornitore' || r.stato !== 'pagata') return; const d = String(r.data_pagamento || r.scadenza || ''); if (Number(d.slice(0, 4)) !== A) return; forn[Number(d.slice(5, 7)) - 1] += Number(r.importo) || 0; });
  const nul = () => Array(12).fill(null), dP = nul(), dS = nul(), mens = nul(), cumul = nul(), fo = nul(), im = nul(), tf = nul();
  let prevP = ap.pfn, prevS = ap.soci, cum = 0;
  for (let i = 0; i < nM; i++) {
    const p = X.pf[i]; dP[i] = prevP - p.pfn; dS[i] = p.soci - prevS; fo[i] = forn[i]; im[i] = imp[i]; tf[i] = tfr[i];
    mens[i] = dP[i] + fo[i] + im[i] + tf[i] - dS[i]; cum += mens[i]; cumul[i] = cum; prevP = p.pfn; prevS = p.soci;
  }
  const giorniAnno = (new Date(A + 1, 0, 1) - new Date(A, 0, 1)) / 864e5, trascorsi = Math.round((new Date(A, nM, 1) - new Date(A, 0, 1)) / 864e5);
  return { nM, dP, forn: fo, imp: im, tfr: tf, dS, mens, cumul, cum, stima: nM < 12 ? cum * giorniAnno / trascorsi : null,
    tot: { pfn: sum(dP.slice(0, nM)), forn: sum(fo.slice(0, nM)), imp: sum(im.slice(0, nM)), tfr: sum(tf.slice(0, nM)), soci: sum(dS.slice(0, nM)) } };
}
// Saldi di apertura dell'anno (prima nota, causali 4999 e 4063 al 1 gennaio): la «Mese per mese» li legge da sola, senza le fatture degli anni scorsi.
// Restituisce: l'elenco (pronto) · undefined (in lettura: la pagina si ridisegna da sola) · null (non leggibili)
async function caricaApertura(chiave, A) {
  const ap = await allCols('erp_prinot', 'conto,dare,avere', q => q.eq('datreg', A + '-01-01').in('causale', [4999, 4063]).order('numreg').order('riga'));
  S._apDati = { k: chiave, A, ap };
}
function aperturaAnno(X) {
  const D = S.data, k = String(D.stato.ultimo_invio || '') + '|' + String(D.stato.ultima_registrazione || '');
  if (S._annoDati && S._annoDati.k === k && X.A === annoRif().A) return S._annoDati.ap;
  const a = S._apDati; if (a && a.k === k && a.A === X.A) return a.ap;
  if (!S._apCarica) {
    S._apCarica = true;
    caricaApertura(k, X.A).catch(e => { console.warn('apertura', e); S._apDati = { k, A: X.A, ap: null }; })
      .finally(() => { S._apCarica = false; if (S.view === 'andamento') { S._keepScroll = true; render(); } });
  }
  return undefined;
}
function pageAnnoSuAnno() {
  const D = S.data, testa = `<div class="head"><h2>Andamento · anno su anno</h2></div>${andTabs()}`;
  const att1 = assicuraAnno(testa), att2 = assicuraSaldiMese(testa), att = att1 || att2; if (att) return att;
  const C = calcAnno(), { A, nM, anni, R1 } = C, a0 = A - 2, a1 = A - 1, y = R1[A], p = R1[a1], q = R1[a0], pc = C.pcNome;
  if (!anni.some(a => R1[a].ha)) return testa + '<div class="card">Non ci sono ancora fatture da confrontare.</div>';
  const mese = MESI_NOME[nM - 1], lab = nM >= 12 ? 'anno intero' : nM === 1 ? 'gennaio' : 'gen–' + MESI3[nM - 1];
  const hasP = p.ha, hasQ = q.ha;
  const punti = (ora, prima, buonoSeSu, neutro) => { const v = variaz(ora, prima, buonoSeSu, 1); return v ? `<span class="pill ${neutro ? 'plain' : v.cls}">${v.freccia} ${(v.d > 0 ? '+' : v.d < 0 ? '−' : '')}${n1(Math.abs(v.d))} punti</span> ` : ''; };
  const n0p = v => v == null ? '–' : n1(v) + '%';
  // ---- bilancio: apertura, fine ultimo mese contabile, oggi
  const X = serieAndamento(), pos = posizione(), ap = D.saldiMese && S._annoDati.ap.length && X && X.nM && X.A === A ? fotoApertura(S._annoDati.ap) : null, last = X && X.nM ? X.nM - 1 : null, cn = ap && last != null ? X.pf[last] : null;
  const nomeX = X && X.nM ? MESI_NOME[X.nM - 1] : '';
  // ---- riquadri
  const vF = variaz(y.f, p.f, true, 2), vS = variaz(y.senza, p.senza, true, 2), vN = variaz(y.nCli, p.nCli, true, 2), vV = variaz(y.ven, p.ven, true, 2), vM = variaz(y.medio, p.medio, true, 2);
  const kpi = `<div class="card" style="margin-bottom:14px"><div class="row4">
    ${kpiBox('Fatturato ' + lab, eur(y.f), chipV(hasP ? vF : null, `contro ${hasP ? eur(p.f) : '–'} nel ${a1}${hasQ ? ` e ${eur(q.f)} nel ${a0}` : ''} · fatture meno note di credito, IVA esclusa`))}
    ${pc ? kpiBox('Senza ' + pc, eur(y.senza), chipV(hasP ? vS : null, `contro ${hasP ? eur(p.senza) : '–'} nel ${a1}${hasQ ? ` e ${eur(q.senza)} nel ${a0}` : ''} · tutti gli altri clienti insieme`)) : ''}
    ${pc ? kpiBox('Peso di ' + pc, n0p(y.quota), (hasP ? punti(y.quota, p.quota, false) : '') + `rispetto al ${a1} (${n0p(p.quota)})${hasQ ? `; ${a0}: ${n0p(q.quota)}` : ''} · quota del fatturato, meno è meglio`) : ''}
    ${kpiBox('Clienti attivi', String(y.nCli), chipV(hasP ? vN : null, `che hanno comprato ${lab}, contro ${hasP ? p.nCli : '–'} nel ${a1}${hasQ ? ` e ${q.nCli} nel ${a0}` : ''}`))}
    ${kpiBox('Fatture emesse', String(y.ven), chipV(hasP ? vV : null, `importo medio ${eur(y.medio)} contro ${hasP ? eur(p.medio) : '–'} nel ${a1}${hasP && vM ? ` (${vM.testo})` : ''}`))}
    ${kpiBox('Quota estero', n0p(y.est), (hasP ? punti(y.est, p.est, true, true) : '') + `rispetto al ${a1} (${n0p(p.est)})${hasQ ? `; ${a0}: ${n0p(q.est)}` : ''} · quota del fatturato`)}
    ${kpiBox('Acquisti ogni 100 € fatturati', y.rapp == null ? '–' : n1(y.rapp) + ' €', (hasP && p.rapp != null && y.rapp != null ? punti(y.rapp, p.rapp, false) : '') + `rispetto al ${a1} (${p.rapp != null ? n1(p.rapp) + ' €' : '–'})${hasQ && q.rapp != null ? `; ${a0}: ${n1(q.rapp)} €` : ''} · ${lab}, non è il margine`)}
    ${cn ? kpiBox('PFN bancaria dal 1 gennaio', eur(cn.pfn), chipV(variaz(cn.pfn, ap.pfn, false, 1), `a fine ${nomeX} (contabile) contro ${eur(ap.pfn)} al 1 gennaio, stesso criterio · oggi, stima: ${eur(pos.pfnStima)}`)) : kpiBox('PFN bancaria dal 1 gennaio', '–', 'servono i saldi di apertura e almeno un mese registrato')}
  </div></div>`;
  // ---- sintesi
  const fr = (a, b) => { const v = variaz(a, b, true, 0); return v ? v.testo : ''; };
  const sint = [];
  if (hasP) sint.push(`Fatturato ${lab} ${A}: <b>${eur(y.f)}</b>, ${fr(y.f, p.f)} sul ${a1} (${eur(p.f)})${hasQ ? ` e ${fr(y.f, q.f)} sul ${a0} (${eur(q.f)})` : ''}.`);
  if (hasP && pc) sint.push(`${pc} pesava il ${n0p(p.quota)} nel ${a1} e pesa il ${n0p(y.quota)} nel ${A}; senza di lui il fatturato è ${eur(y.senza)} contro ${eur(p.senza)} (${fr(y.senza, p.senza)}).`);
  if (hasP && p.rapp != null && y.rapp != null) sint.push(`Gli acquisti ${lab} sono ${eur(y.acq)} contro ${eur(p.acq)} (${fr(y.acq, p.acq)}): ${n1(y.rapp)} € ogni 100 € fatturati contro ${n1(p.rapp)}.`);
  if (cn) sint.push(`La PFN bancaria contabile è ${eur(cn.pfn)} a fine ${nomeX} contro ${eur(ap.pfn)} al 1 gennaio (${fr(cn.pfn, ap.pfn)}).`);
  const giud = hasP ? [['fatturato', vF], ['fatturato senza ' + pc, pc ? vS : null], ['peso del cliente principale', pc ? variaz(y.quota, p.quota, false, 1) : null], ['clienti attivi', vN], ['fatture emesse', vV], ['acquisti ogni 100 € fatturati', p.rapp != null && y.rapp != null ? variaz(y.rapp, p.rapp, false, 1) : null], ['PFN bancaria', cn ? variaz(cn.pfn, ap.pfn, false, 1) : null]].filter(([, v]) => v) : [];
  const nmG = c => giud.filter(([, v]) => v.cls === c).map(([n]) => n);
  if (giud.length) sint.unshift(`Su ${giud.length} indici valutabili: <b>${nmG('good').length} ${nmG('good').length === 1 ? 'migliora' : 'migliorano'}</b>${nmG('good').length ? ' (' + nmG('good').join(', ') + ')' : ''}, <b>${nmG('bad').length} ${nmG('bad').length === 1 ? 'peggiora' : 'peggiorano'}</b>${nmG('bad').length ? ' (' + nmG('bad').join(', ') + ')' : ''}${nmG('plain').length ? `, ${nmG('plain').length} ${nmG('plain').length === 1 ? 'stabile' : 'stabili'} (${nmG('plain').join(', ')})` : ''}. Confronto a parità di mesi con il ${a1}; la PFN contro il 1 gennaio.`);
  const card = (t, graf, lett, extra) => `<div class="card"><h3>${t}</h3>${graf}<div class="small" style="margin-top:8px">${lett}</div>${extra || ''}</div>`;
  // ---- fatturato cumulato
  const cum = a => { let c = 0; return C.fat[a].map((v, m) => (a === A && m >= nM) ? null : (c += v)); };
  const lineeC = anni.map((a, i) => R1[a].ha ? { n: String(a), c: COL_ANNO[i], v: cum(a) } : null).filter(Boolean);
  const cCum = svgGrafico({ titolo: 'Fatturato da inizio anno, cumulato, anni a confronto', lab: MESI3, h: 240, line: lineeC });
  const rimane = hasP && nM < 12 ? p.fAnno - y.f : null;
  const letCum = `A fine ${mese}: ${eur(y.f)} nel ${A}${hasP ? `, ${eur(p.f)} nel ${a1}` : ''}${hasQ ? `, ${eur(q.f)} nel ${a0}` : ''}. ${hasP ? `Il ${a1} è chiuso a ${eur(p.fAnno)}` : ''}${hasQ ? `, il ${a0} a ${eur(q.fAnno)}${hasP ? ` (${fr(p.fAnno, q.fAnno)})` : ''}` : ''}.${rimane != null && rimane > 0 ? ` Per eguagliare il ${a1} intero servirebbero ${eur(rimane)} nei mesi che restano; negli stessi mesi del ${a1} sono stati fatturati ${eur(p.fAnno - p.f)}.` : ''} Fatture meno note di credito, IVA esclusa, per data fattura.`;
  // ---- cassa generata: anni a confronto. L'anno in corso viene da NTS; gli esercizi prima solo se inseriti in STORICO (cassaGenerata), perché la loro contabilità non è in NTS. Il dettaglio mensile è nella «Mese per mese»
  const CG = ap && X && X.nM ? calcCassaGenerata(X, ap) : null;
  const cgA = a => STORICO[a] && STORICO[a].cassaGenerata != null ? STORICO[a].cassaGenerata : null;
  const vCG = CG ? (CG.stima != null ? CG.stima : CG.cum) : null, mancanti = [a0, a1].filter(a => cgA(a) == null);
  const cardCG = CG ? card('Cassa generata, anni a confronto',
    `<div class="row4" style="margin-bottom:10px">`
      + [a0, a1].map(a => kpiBox('Cassa generata ' + a, cgA(a) == null ? '<span class="muted">da inserire</span>' : eur(cgA(a)), cgA(a) == null ? 'non è in Fiammetta: la contabilità non è in NTS' : 'anno intero')).join('')
      + kpiBox(`Cassa generata ${A} · gen–${MESI3[X.nM - 1]}`, eur(CG.cum), 'contabile, prima di rimborsare i debiti')
      + (CG.stima != null ? kpiBox(`${A} a fine anno (stima)`, eur(CG.stima), cgA(a1) != null && cgA(a1) > 0 ? chipV(variaz(CG.stima, cgA(a1), true, 2), `contro ${eur(cgA(a1))} nel ${a1}`) : 'al ritmo attuale: un ordine di grandezza') : '')
      + `</div>`
      + (mancanti.length < 2 ? svgGrafico({ titolo: 'Cassa generata, anni a confronto', lab: [a0, a1, A].map(String), h: 220, stack: false, bar: [{ n: `Cassa generata, anno intero (${A}: ${CG.stima != null ? 'stima' : 'consuntivo'})`, c: '#d9480f', v: [cgA(a0), cgA(a1), vCG], ghost: CG.stima != null ? [2] : [] }], etic: i => kk([cgA(a0), cgA(a1), vCG][i]) }) : ''),
    `${A}: <b>${eur(CG.cum)}</b> da gennaio a ${nomeX} (contabile, prima di rimborsare i debiti)${CG.stima != null ? `, circa <b>${eur(CG.stima)}</b> a fine anno al ritmo attuale: un ordine di grandezza, perché la cassa non è lineare (tredicesima a gennaio, imposte, stagionalità)` : ''}. ${mancanti.length ? `<b>${mancanti.join(' e ')}</b>: non si ricavano da Fiammetta, perché la contabilità precedente al ${A} non è in NTS e il bilancio depositato espone gli anticipi compensati con i crediti. Per confrontarli servono, con lo stesso criterio, la PFN bancaria compresi gli anticipi a fine anno, gli apporti dei soci, il TFR liquidato e i pagamenti di debiti pregressi (arretrati AdER e INPS, piani fornitori). ` : `Confronto tra anni interi: la barra tratteggiata del ${A} è la stima. `}Il dettaglio mese per mese del ${A} è nella scheda «Mese per mese».`)
    : card('Cassa generata, anni a confronto', '', `Servono i saldi di apertura dell'anno e almeno un mese registrato in prima nota.`);
  // ---- trimestri
  const trim = a => [0, 1, 2, 3].map(t => sum(C.fat[a].slice(3 * t, 3 * t + 3).filter((v, i) => a !== A || 3 * t + i < nM)));
  const inc = [0, 1, 2, 3].filter(t => 3 * t + 3 > nM);
  const cTrim = svgGrafico({ titolo: 'Fatturato per trimestre, anni a confronto', lab: ['T1', 'T2', 'T3', 'T4'], stack: false, bar: anni.map((a, i) => R1[a].ha ? { n: String(a), c: COL_ANNO[i], v: trim(a), ghost: a === A ? inc : [] } : null).filter(Boolean) });
  const tA = trim(A), tP = trim(a1);
  const txtT = t => inc.includes(t) ? (tA[t] ? `T${t + 1}: ${eur(tA[t])} contro ${eur(tP[t])} (solo ${nM - 3 * t} ${nM - 3 * t === 1 ? 'mese' : 'mesi'}: non confrontabile)` : null) : `T${t + 1}: ${eur(tA[t])} contro ${eur(tP[t])} (${fr(tA[t], tP[t])})`;
  const letTrim = hasP ? [0, 1, 2, 3].map(txtT).filter(Boolean).join(' · ') + `. Il trimestre in corso, se incompleto, è tratteggiato.` : '';
  // ---- da dove arriva il fatturato
  const aa = anni.filter(a => R1[a].ha);
  const cMix = svgGrafico({ titolo: 'Da dove arriva il fatturato, anni a confronto', lab: aa.map(String), h: 260, bar: [{ n: pc || 'Cliente principale', c: '#d9480f', v: aa.map(a => R1[a].pcv) }, { n: 'Altri clienti esteri', c: '#5b7fa6', v: aa.map(a => R1[a].estAltri) }, { n: 'Clienti italiani', c: '#8d7f70', v: aa.map(a => R1[a].itAltri) }], etic: i => kk(R1[aa[i]].f) });
  const letMix = (pc ? `${pc} pesa ${aa.map(a => `${n0p(R1[a].quota)} nel ${a}`).join(', ')}. Senza di lui il fatturato è ${aa.map(a => eur(R1[a].senza)).join(' → ')}. ` : '') + `Clienti italiani: ${aa.map(a => `${n0p(100 - (R1[a].est || 0))} nel ${a}`).join(', ')}; i primi 5 clienti pesano ${aa.map(a => `${n0p(R1[a].top5)} nel ${a}`).join(', ')}. Periodo: ${lab}. «Estero» = clienti con paese diverso da Italia; i clienti senza paese indicato sono contati in Italia.`;
  // ---- acquisti e fatturato
  const ac = anni.filter(a => R1[a].ha && R1[a].acq != null);
  const cAcq = svgGrafico({ titolo: 'Fatturato e acquisti da fornitori, stessi mesi', lab: ac.map(String), stack: false, h: 260, bar: [{ n: 'Fatturato', c: '#d9480f', v: ac.map(a => R1[a].f) }, { n: 'Acquisti da fornitori (imponibile)', c: '#8d7f70', v: ac.map(a => R1[a].acq) }], etic: i => n1(R1[ac[i]].rapp) + '%' });
  const fonteTxt = a => C.fonte[a] === 'iva' ? 'registro IVA acquisti' : 'fatture di acquisto del vecchio gestionale';
  const fontiUniche = [...new Set(ac.map(fonteTxt))];
  const letAcq = `La percentuale sopra le barre sono gli acquisti ogni 100 € fatturati (${lab}): ${ac.map(a => `${n1(R1[a].rapp)} nel ${a}`).join(', ')}. Anno intero: ${anni.filter(a => R1[a].rappAnno != null && a < A).map(a => `${n1(R1[a].rappAnno)} nel ${a}`).join(', ')}. Non è il margine: sono tutti gli acquisti fatturati dai fornitori (materie, merci, servizi), senza la variazione delle rimanenze: se il magazzino cresce gli acquisti superano i consumi, se cala sono inferiori.${fontiUniche.length > 1 ? ` Fonti diverse: ${ac.map(a => `${a} ${fonteTxt(a)}`).join('; ')} (stesso concetto: fatture registrate, imponibile).` : ''}`;
  // ---- inizio anno contro oggi
  const chipN = (a, b, buonoSeSu, neutro) => { const v = variaz(a, b, buonoSeSu, 1); return v ? `<span class="pill ${neutro ? 'plain' : v.cls}">${v.freccia} ${v.testo}</span>` : ''; };
  const rb = (t, a, c, o, buono, cls) => `<tr class="${cls || ''}"><td>${t}</td><td class="num">${eur(a)}</td><td class="num">${eur(c)}</td><td class="num">${o == null ? '' : eur(o)}</td><td>${chipN(c, a, buono === null ? true : buono, buono === null)}</td></tr>`;
  const tabB = ap && cn ? `<div class="scroll"><table class="ce"><tr><th>Voce</th><th class="num">1 gen ${A}</th><th class="num">Fine ${MESI3[X.nM - 1]}</th><th class="num">Oggi*</th><th>Variaz.</th></tr>
    ${rb('Finanziamenti', ap.fin, cn.fin, pos.fin, false)}${rb('Anticipi', ap.ant, cn.ant, pos.s.anticipi, false)}${rb('Scoperti c/c', ap.scop, cn.scop, pos.s.scoperti, false)}${rb('Liquidità', ap.liq, cn.liq, pos.s.liquidita, true)}${rb('<b>PFN bancaria</b>', ap.pfn, cn.pfn, pos.pfnStima, false, 'tot')}
    ${rb('Fin. soci', ap.soci, cn.soci, pos.soci, false)}${rb('<b>PFN con i soci</b>', ap.pfn + ap.soci, cn.pfn + cn.soci, pos.pfnTotStima, false, 'tot')}${rb('Erario e INPS', ap.trib + ap.prev, X.trib[last] + X.prev[last], null, false)}${rb('Crediti verso clienti', ap.crediti, X.crediti[last], null, null)}
  </table></div>` : '';
  const letB = ap && cn ? `Il 1 gennaio è il saldo di apertura caricato in NTS (bilancio ${a1}); «fine ${nomeX}» è l'ultimo mese registrato (contabile), con lo stesso criterio, quindi il confronto è omogeneo. *«Oggi» è la stima di Fiammetta (movimenti della banca) e non entra nella variazione. Il riepilogo consolidato indica una PFN «reale» al 31/12/${a1} di circa ${eur(RIF25.pfn)}: usa criteri di riclassificazione diversi (per esempio gli anticipi SBF Italia su Cassa Padana, senza conto dedicato), per questo qui l'apertura è più bassa. Erario e INPS non comprendono i piani AdER. I saldi sono «come registrati»: i versamenti si registrano dopo l'estratto conto.` : `Servono i saldi di apertura dell'anno e almeno un mese registrato in prima nota.`;
  // ---- anno per anno
  const e25 = a1 === 2025, pm = X && X.nM ? (sum(X.pers) + sum(X.persMancante)) / X.nM : null, pmP = e25 ? RIF25.personaleComparabile / 12 : null;
  const persPct = X && X.nM && sum(X.ric) > 0 ? 100 * (sum(X.pers) + sum(X.persMancante)) / sum(X.ric) : null, persPctP = e25 && p.fAnno > 0 ? 100 * RIF25.personaleComparabile / p.fAnno : null;
  const cel = v => `<td class="num">${v}</td>`, nd = '<span class="muted">n.d.</span>';
  const rA = (t, f, fmt, ch1, ch2, cls) => { const c = a => cel(f(a) == null ? nd : fmt(f(a))); return `<tr class="${cls || ''}"><td>${t}</td>${c(a0)}${c(a1)}<td>${ch1 || ''}</td>${c(A)}<td>${ch2 || ''}</td></tr>`; };
  const tabA = `<div class="scroll"><table class="ce"><tr><th>Voce</th><th class="num">${a0}, anno</th><th class="num">${a1}, anno</th><th>${a1} su ${a0}</th><th class="num">${A}, ${lab}</th><th>${A} su ${a1}, ${lab}</th></tr>
    ${rA('Fatturato', a => a === A ? R1[a].f : R1[a].ha ? R1[a].fAnno : null, eur, hasQ && hasP ? chipN(p.fAnno, q.fAnno, true) : '', hasP ? chipN(y.f, p.f, true) : '')}
    ${rA('Acquisti da fornitori', a => a === A ? R1[a].acq : R1[a].acqAnno, eur, hasQ && hasP && q.acqAnno && p.acqAnno ? chipN(p.acqAnno, q.acqAnno, false, true) : '', hasP && p.acq != null && y.acq != null ? chipN(y.acq, p.acq, false, true) : '')}
    ${rA('Acquisti ogni 100 € fatturati', a => a === A ? R1[a].rapp : R1[a].rappAnno, v => n1(v) + ' €', hasQ && hasP && q.rappAnno != null && p.rappAnno != null ? punti(p.rappAnno, q.rappAnno, false) : '', hasP && p.rapp != null && y.rapp != null ? punti(y.rapp, p.rapp, false) : '')}
    ${rA('Personale al mese', a => a === a1 ? pmP : a === A ? pm : null, eur, '', pm != null && pmP != null ? chipN(pm, pmP, false) : '')}
    ${rA('Personale su fatturato', a => a === a1 ? persPctP : a === A ? persPct : null, n0p, '', persPct != null && persPctP != null ? punti(persPct, persPctP, false) : '')}
    ${rA('EBITDA (bilancio)', a => STORICO[a] && STORICO[a].ebitda != null && a < A ? STORICO[a].ebitda : null, eur, '', '')}
    ${rA('Utile (bilancio)', a => STORICO[a] && a < A ? STORICO[a].utile : null, eur, hasQ && STORICO[a0] && STORICO[a1] ? chipN(STORICO[a1].utile, STORICO[a0].utile, true) : '', '')}
  </table></div>`;
  const letA = `Fatturato e acquisti sono sempre fatture: ${a0} e ${a1} dal vecchio gestionale, ${A} da NTS (acquisti: registro IVA). I confronti a destra sono a parità di mesi (${lab}); le colonne ${a0} e ${a1} sono anni interi.${e25 ? ` Personale: il «comparabile» ${a1} di ${eur(RIF25.personaleComparabile)} toglie dicembre ${a1 - 1} e la tredicesima registrati a gennaio (il bilancio dice ${eur(STORICO[2025].personale)}); nel ${A} sono i costi registrati in prima nota${X && X.nM && sum(X.persMancante) > 0 ? ` più una stima per i mesi non ancora registrati (${eur(sum(X.persMancante))})` : ''}${X && X.nM ? `, da gennaio a ${nomeX}` : ''}. Gli oneri finanziari ${a1} (7.699 €) avevano le commissioni SBF tra i servizi, quelli ${A} no: non si confrontano.` : ''} <b>EBITDA e utile ${A}</b> non sono confrontabili finché non ci sono rimanenze, ammortamenti e TFR (bilancio ${A}); fino ad allora il risultato di prima nota (pagina «Mese per mese») serve solo per la direzione.`;
  // ---- numeri e controlli
  const riga = (t, arr, tot) => `<tr><td class="nowrap">${t}</td>${arr.map((v, i) => `<td class="num">${v == null ? '–' : eur(v)}</td>`).join('')}<td class="num">${tot == null ? '' : eur(tot)}</td></tr>`;
  const righeN = anni.filter(a => R1[a].ha).map(a => riga(`Fatturato ${a}`, C.fat[a].map((v, m) => a === A && m >= nM ? null : v), a === A ? R1[a].f : R1[a].fAnno) + (C.acq[a] ? riga(`Acquisti ${a}`, C.acq[a].map((v, m) => a === A && m >= nM ? null : v), a === A ? R1[a].acq : R1[a].acqAnno) : '')).join('');
  const topT = anni.filter(a => R1[a].ha).map(a => `<tr><td>${a}</td><td>${R1[a].top.map(([c, v]) => `${esc(C.nomeDi(c))} ${eur(v)}`).join(' · ')}</td></tr>`).join('');
  const controlli = [];
  if (STORICO[a1] && STORICO[a1].ricavi && p.ha) controlli.push(`${a1}: fatture ${eur(p.fAnno)}${a1 === 2025 ? ` contro registri vendite ${eur(RIF25.ricavi)} (${p.fAnno - RIF25.ricavi >= 0 ? '+' : '−'}${eur(Math.abs(p.fAnno - RIF25.ricavi))})` : ''} e ricavi di bilancio ${eur(STORICO[a1].ricavi)}.`);
  if (X && X.nM) { const fPn = sum(C.fat[A].slice(0, X.nM)); controlli.push(`${A}, gennaio–${nomeX}: fatture ${eur(fPn)} contro ricavi in prima nota ${eur(sum(X.ric))} (${fPn - sum(X.ric) >= 0 ? '+' : '−'}${eur(Math.abs(fPn - sum(X.ric)))}: altri ricavi e sfasamenti di registrazione).`); }
  const tab = `<details class="piano" style="margin-top:14px"><summary><span class="nm">I numeri di tutti i grafici, mese per mese</span><span class="small muted">per le verifiche</span></summary><div class="body"><div class="scroll"><table class="ce"><tr><th>Voce</th>${MESI3.map(l => `<th class="num">${l}</th>`).join('')}<th class="num">${nM >= 12 ? 'anno' : 'periodo'}</th></tr>${righeN}</table></div>
    <div class="small" style="margin-top:10px"><b>Primi 5 clienti (${lab})</b></div><div class="scroll"><table class="ce">${topT}</table></div>
    <div class="small" style="margin-top:10px">Acquisti: ${anni.filter(a => C.acq[a]).map(a => `${a} ${fonteTxt(a)}`).join('; ')}.<br>${controlli.map(esc).join('<br>')}</div></div></details>`;
  return `<div class="head"><h2>Andamento · anno su anno</h2><span class="small muted">${a0}, ${a1} e ${A} a parità di mesi (${lab})</span></div>${andTabs()}
  <div class="alert"><b>Come leggere questa pagina.</b> Si confrontano gli stessi mesi di anni diversi (${lab}), così la stagionalità non falsa il confronto. <b>Fatturato</b> = fatture di vendita IVA esclusa meno note di credito, per data fattura: nel ${a1} coincide con i registri vendite. <b>Acquisti</b> = fatture dei fornitori IVA esclusa: non sono il costo del venduto, perché manca la variazione delle rimanenze. La <b>contabilità</b> ${a0}-${a1} non è in NTS (parte dal 1° gennaio ${A}): il conto economico completo si confronterà direttamente dalla prima nota dal ${A + 1}; per ora si usano i numeri del bilancio depositato. La freccia è verde se l'indice migliora, rossa se peggiora, grigia se è praticamente fermo o se non c'è un verso «migliore».</div>
  ${kpi}
  ${sint.length ? `<div class="card" style="margin-bottom:14px"><h3>In sintesi</h3><div class="small">${sint.join(' ')}</div></div>` : ''}
  <div class="stack">
  ${card('Fatturato da inizio anno, anni a confronto', cCum, letCum)}
  ${cardCG}
  <div class="rowg">${card('Fatturato per trimestre', cTrim, letTrim)}${card('Da dove arriva il fatturato', cMix, letMix)}</div>
  <div class="rowg">${card('Acquisti e fatturato', cAcq, letAcq)}${card('Inizio anno contro oggi', tabB, letB)}</div>
  ${card('Anno per anno', tabA, letA)}
  </div>${tab}`;
}
function pageAndamento() { return (S.andTab === 'anno' ? pageAnnoSuAnno : pageAndamentoMese)(); }

// ---------- Banche e PFN ----------
const fidoDi = (banca, linea) => (S.data.fidi || []).find(f => f.banca === banca && f.linea === linea) || {};
const inFido = (banca, linea, campo, val, w) => `<input class="search" style="width:${w || 88}px;text-align:right;padding-left:6px;padding-right:6px" inputmode="decimal" data-dec="${campo === 'tasso' ? 3 : 2}" value="${val == null || val === '' ? '' : String(Number(val)).replace('.', ',')}" placeholder="–" title="${campo === 'tasso' ? 'Tasso annuo in %, es. 6,5' : 'Importo accordato in euro'}" onchange="UI.fido('${banca}','${linea}','${campo}',this.value)">`;
const barra = pct => pct == null ? '' : `<div class="bar" style="width:80px"><i class="${pct > 100 ? 'bad' : pct > 85 ? 'warn' : 'good'}" style="width:${Math.min(100, pct)}%"></i></div>`;
const pc1 = (a, b) => b ? Math.round(100 * a / b) : null;
// riga di controllo: saldo dichiarato dalla banca nel file CBI, in arancione se Fiammetta se ne discosta
const ctrlBanca = r => r.ctrl ? `<span class="d2 ${Math.abs(r.ctrl.scarto) > SOGLIA_SCARTO ? 'warn' : ''}">in banca ${eur(r.ctrl.saldo)} al ${fmtD(r.ctrl.data)}${Math.abs(r.ctrl.scarto) > SOGLIA_SCARTO ? ' · differenza ' + eur(Math.abs(r.ctrl.scarto)) : ' · torna'}</span>` : '';
function bancheCC(pos) {
  // conti correnti raggruppati per banca, con fido, tasso e statistiche dell'anno
  const D = S.data, g = {};
  pos.righe.filter(r => r.categoria === 'cc').forEach(r => {
    const b = nomeBanca(r.descrizione); const x = g[b] || (g[b] = { banca: b, conti: [], saldo: 0, contabile: 0, giorni: 0, giorniRosso: 0, medio: 0, picco: 0, numeri: 0, al: null, oneri: 0, oneriVoci: {}, ctrl: null });
    x.conti.push(r); x.saldo += r.stimato; x.contabile += r.contabile; if (r.ctrl) x.ctrl = r.ctrl;
    const u = (D.ccUtil || []).find(y => y.conto === r.conto);
    if (u) { x.giorni = Math.max(x.giorni, Number(u.giorni)); x.giorniRosso = Math.max(x.giorniRosso, Number(u.giorni_scoperto)); x.medio += Number(u.scoperto_medio); x.picco = Math.max(x.picco, Number(u.picco)); x.numeri += Number(u.numeri_debitori); x.al = u.al; }
  });
  (D.oneri || []).forEach(o => { const x = g[nomeBanca(o.banca_conto)]; if (!x || o.categoria !== 'cc' || /mutu/i.test(o.voce_conto)) return; x.oneri += Number(o.importo); x.oneriVoci[o.voce_conto] = (x.oneriVoci[o.voce_conto] || 0) + Number(o.importo); });
  return Object.values(g).map(x => { const f = fidoDi(x.banca, 'cassa'); x.fido = f.accordato != null ? Number(f.accordato) : null; x.tasso = f.tasso != null ? Number(f.tasso) : null; x.note = f.note; x.scoperto = Math.max(0, -x.saldo); return x; })
    .filter(x => Math.abs(x.saldo) > 0.5 || x.fido || x.giorniRosso || x.oneri);
}
function dettLiquidita(pos) {
  const regData = S.data.stato.ultima_registrazione, cc = pos.righe.filter(r => r.categoria !== 'anticipi').sort((a, b) => (a.categoria + nomeBanca(a.descrizione)).localeCompare(b.categoria + nomeBanca(b.descrizione)));
  const tipo = { cc: 'conto corrente', accantonamento: 'accantonamento', cassa: 'cassa contanti', sbf: 'effetti SBF (non è liquidità)' };
  return `<p class="small muted" style="margin-top:0">Stima conto per conto: saldo contabile (registrazioni fino alla data indicata) + movimenti bancari importati in NTS dopo quella data + incassi e pagamenti segnati in Fiammetta. Un c/c in rosso va negli scoperti, non toglie liquidità. I conti c/incassi (SBF) contengono effetti presentati e non ancora accreditati: diventano liquidità solo all'accredito o se anticipati. Fa eccezione Cassa Padana, dove il c/incassi è sommato al c/c (conto unico).</p>
  <div class="scroll"><table class="resp"><tr><th>Conto</th><th class="num">Contabile</th><th class="num">Movimenti banca dopo</th><th class="num">Segnati in Fiammetta</th><th class="num">Stimato</th></tr>
  ${cc.filter(r => Math.abs(r.contabile) > 0.5 || r.mov || r.app || r.info).map(r => { const i = r.info, vecchio = i && i.ultimo_movimento && giorni(i.ultimo_movimento, OGGI) > 3;
    return `<tr><td>${esc(r.descrizione)}<span class="d2">${tipo[r.categoria] || r.categoria} · registrazioni al ${fmtD(r.ultima_registrazione || regData)}${i ? ` · <span class="${vecchio ? 'warn' : ''}">movimenti al ${fmtD(i.ultimo_movimento)}</span>` : ''}</span>${r.uniti.map(u => `<span class="d2">comprende ${esc(u.descrizione)} ${eur(u.contabile)} · <span class="${r.ultima_registrazione && u.ultima_registrazione && giorni(u.ultima_registrazione, r.ultima_registrazione) > 20 ? 'warn' : ''}">registrato al ${fmtD(u.ultima_registrazione)}</span></span>`).join('')}</td><td class="num">${eur(r.contabile)}</td><td class="num">${segnato(r.mov)}</td><td class="num">${segnato(r.app)}</td><td class="num"><b class="${r.stimato < -0.5 ? 'bad' : ''}">${eur(r.stimato)}</b>${r.categoria === 'cc' && r.stimato < -0.5 ? '<span class="d2">scoperto</span>' : ''}${ctrlBanca(r)}</td></tr>`; }).join('')}</table></div>`;
}
function dettScoperti(pos) {
  const bb = bancheCC(pos), al = bb.map(x => x.al).filter(Boolean).sort().pop();
  const ordine = bb.filter(x => x.tasso != null && x.fido && x.fido - x.scoperto > 0.5).sort((a, b) => a.tasso - b.tasso);
  const sconf = bb.filter(x => x.scoperto > (x.fido || 0) + 0.5);
  const totFido = sum(bb, x => x.fido || 0), totSco = sum(bb, x => x.scoperto);
  return `<div class="row4" style="margin-bottom:12px">${kpiBox('Scoperti di c/c oggi', eur(totSco), 'stima al ' + fmtD(pos.dataStima), totSco > totFido ? 'bad' : '')}${kpiBox('Fidi di cassa accordati', eur(totFido), bb.filter(x => x.fido == null).length ? bb.filter(x => x.fido == null).map(x => x.banca).join(', ') + ': fido da inserire' : 'da Fiammetta (modificabili qui sotto)')}${kpiBox('Utilizzo complessivo', totFido ? pc1(totSco, totFido) + '%' : '–', totSco > totFido ? 'oltre i fidi: sconfinamento' : 'margine ' + eur(totFido - totSco), totSco > totFido ? 'bad' : '')}${kpiBox('Oneri sui c/c nel ' + OGGI.slice(0, 4), eur(sum(bb, x => x.oneri)), 'interessi e commissioni registrati in NTS')}</div>
  ${(() => { const t = testoControlli(controlliBanca(pos)); return t ? `<div class="alert"><b>Controllo con la banca</b><br>${t}<br><span class="small">La differenza è dovuta a registrazioni NTS mancanti o non ancora importate: finché non sono registrate, il saldo reale è quello della banca.</span></div>` : ''; })()}
  ${sconf.length ? `<div class="alert bad"><b>Sconfinamento</b>: ${sconf.map(x => `${esc(x.banca)} ${eur(x.scoperto - (x.fido || 0))} oltre il fido`).join(' · ')}. Lo sconfinamento costa più del fido: va rientrato per primo.</div>` : ''}
  <div class="alert ${ordine.length ? 'good' : ''}">${ordine.length ? `<b>Ordine consigliato per usare il fido di cassa</b> (dal tasso più basso): ${ordine.map((x, i) => `${i + 1}. ${esc(x.banca)} ${String(x.tasso).replace('.', ',')}% · disponibili ${eur(x.fido - x.scoperto)}`).join(' — ')}` : 'Inserisci fidi e tassi nella tabella qui sotto: Fiammetta indicherà da quale banca conviene usare il fido di cassa.'}</div>
  <h3 style="margin:14px 0 6px">Situazione oggi</h3>
  <div class="scroll"><table class="resp"><tr><th>Banca</th><th class="num">Saldo c/c</th><th class="num">Fido di cassa</th><th class="num">Disponibile</th><th>Utilizzo</th><th class="num">Tasso fido %</th></tr>
  ${bb.map(x => { const disp = x.fido != null ? x.fido - x.scoperto : null, u = x.fido ? pc1(x.scoperto, x.fido) : (x.scoperto > 0.5 ? null : 0);
    return `<tr><td>${esc(x.banca)}<span class="d2">${x.conti.filter(r => Math.abs(r.stimato) > 0.5 || r.info).map(r => esc(r.descrizione) + r.uniti.map(u => ' + ' + esc(u.descrizione)).join('')).join(' · ')}${x.note ? ' · ' + esc(x.note) : ''}</span></td><td class="num ${x.saldo < -0.5 ? 'bad' : ''}">${eur(x.saldo)}${x.conti.map(ctrlBanca).join('')}</td><td class="num">${inFido(x.banca, 'cassa', 'accordato', x.fido)}</td><td class="num ${disp != null && disp < -0.5 ? 'bad' : ''}">${disp == null ? '–' : eur(disp)}</td><td>${u == null ? (x.scoperto > 0.5 ? '<span class="pill bad">senza fido</span>' : '') : u + '%' + barra(u)}</td><td class="num">${inFido(x.banca, 'cassa', 'tasso', x.tasso, 62)}</td></tr>`; }).join('')}</table></div>
  <h3 style="margin:18px 0 6px">Utilizzo dall'inizio dell'anno ${al ? '(fino al ' + fmtD(al) + ')' : ''}</h3>
  <div class="scroll"><table class="resp"><tr><th>Banca</th><th class="num">Giorni in rosso</th><th class="num">Scoperto medio</th><th class="num">Utilizzo medio</th><th class="num">Costo stimato</th><th class="num">Oneri registrati</th></tr>
  ${bb.map(x => `<tr><td>${esc(x.banca)}</td><td class="num">${x.giorniRosso} su ${x.giorni}</td><td class="num">${eur(x.medio)}<span class="d2">picco ${eur(x.picco)}</span></td><td class="num">${x.fido ? pc1(x.medio, x.fido) + '%' : '–'}</td><td class="num">${x.tasso != null ? eur(x.numeri * x.tasso / 36500) : '<span class="muted">manca il tasso</span>'}</td><td class="num">${eur(x.oneri)}${Object.keys(x.oneriVoci).length ? `<span class="d2">${Object.entries(x.oneriVoci).map(([k, v]) => esc(k.toLowerCase()) + ' ' + eur(v)).join(' · ')}</span>` : ''}</td></tr>`).join('')}</table></div>
  <div class="small muted" style="margin-top:6px">Saldi giornalieri ricostruiti dalla prima nota per data di registrazione (non per valuta): sono indicativi. Scoperto medio = media su tutti i giorni dell'anno; costo stimato = numeri debitori × tasso ÷ 36.500. Oneri registrati = interessi passivi e oneri bancari addebitati sul c/c (esclusi gli interessi dei mutui).</div>`;
}
// ---------- Castelletti ----------
// Una riga per ogni linea di credito su anticipi: Cassa Padana (SBF, fatture Italia, fatture estero), Credem (anticipo export), BPER (in chiusura).
// Utilizzato: saldo dichiarato dalla banca nel file CBI se il rapporto è mappato (tabella rapporti_banca) e il file è recente; per Credem, che non è
// nel file, il capitale delle tranche aperte ricostruite dalla prima nota (anticipo + 120 giorni); altrimenti il saldo contabile NTS.
const nomeLineaAnt = { anticipi_italia: 'Anticipo fatture Italia', anticipi_estero: 'Anticipo fatture estero', sbf: 'SBF · RiBa' };
// Tranche aperte di un conto anticipi dalla prima nota: gli anticipi sono le registrazioni in avere (più il saldo di apertura), i rimborsi quelle in dare.
// Il rimborso comprende gli interessi (fino al 3% in più): chiude l'anticipo di pari importo che ha più o meno 120 giorni (mai prima di 90).
// I rimborsi senza anticipo corrispondente (anticipi dell'anno scorso, saldo di apertura) scalano dai più vecchi; l'eccedenza sono interessi.
function trancheAnticipi(righe, giorniScad) {
  const dt = m => String(m.datreg).slice(0, 10), ord = (a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0;
  const A = righe.filter(m => Number(m.importo) < -0.005).map(m => ({ data: dt(m), originale: -Number(m.importo), residuo: -Number(m.importo), apertura: Number(m.causale) === 4999 })).sort(ord);
  const R = righe.filter(m => Number(m.importo) > 0.005).map(m => ({ data: dt(m), importo: Number(m.importo) })).sort(ord);
  R.forEach(d => {
    const c = A.filter(a => a.residuo > 0.5 && !a.apertura && giorni(a.data, d.data) >= 90 && d.importo >= a.residuo - 0.01 && d.importo <= a.residuo * 1.03);
    if (!c.length) return;
    c.sort((x, y) => Math.abs(giorni(x.data, d.data) - giorniScad) - Math.abs(giorni(y.data, d.data) - giorniScad));
    c[0].residuo = 0; d.abbinato = true;
  });
  R.filter(d => !d.abbinato).forEach(d => {
    let resto = d.importo, usato = 0;
    for (const a of A) {
      if (resto <= 0.5) break;
      if (a.residuo <= 0.5 || a.data > d.data) continue;
      const x = Math.min(a.residuo, resto); a.residuo -= x; resto -= x; usato += x;
      if (resto <= 0.03 * usato) break;
    }
  });
  const aperte = A.filter(a => a.residuo > 0.5).map(a => ({ data: a.data, importo: a.residuo, originale: a.originale, apertura: a.apertura, scadenza: a.apertura ? null : addDays(a.data, giorniScad) }));
  return { aperte, capitale: sum(aperte, a => a.importo) };
}
// Movimento di un rapporto anticipi del file CBI: anticipo (causale 30) o scarico alla scadenza (causale 53), con distinta, fattura e debitore.
function leggiMovAnticipo(m) {
  const d = String(m.descr2 || '').replace(/\s+/g, ' ').trim(), c = String(m.causale);
  if (c === '53') {
    const f = d.match(/FATT\. N\. (\S+) (\d\d)\.(\d\d)\.(\d{4})(?: DEB\. (.+?))?(?: N\.? ?FATT\..*)?$/i);
    return { tipo: 'scarico', testo: f ? `incasso fattura ${f[1]} del ${f[2]}/${f[3]}/${f[4]}${f[5] ? ' · ' + f[5] : ''}` : d };
  }
  if (c === '30') { const f = d.match(/DIST(?:INTA|\.)\s*N\.?(?:RO)?\s*(?:\d{4}\s+)?(\d+)/i); return { tipo: 'anticipo', testo: f ? 'anticipo, distinta ' + f[1] : d }; }
  return { tipo: 'altro', testo: d };
}
const etichettaLinea = (banca, linea) => banca === 'Credem' && linea === 'anticipi_estero' ? 'Anticipo export' : nomeLineaAnt[linea];
// Documenti presentati alla banca (tabella anticipi_presentati): la banca non dice quali fatture o RiBa compongono un anticipo, quindi si inseriscono a mano,
// una riga per documento, con il valore del documento e l'importo davvero anticipato (può essere inferiore: spazio libero nel castelletto, concentrazione sul debitore).
const LINEE_BASE = [['Cassa Padana', 'sbf'], ['Cassa Padana', 'anticipi_italia'], ['Cassa Padana', 'anticipi_estero'], ['Credem', 'anticipi_estero']];
const normNum = v => { const t = String(v == null ? '' : v).trim(); return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t.toLowerCase(); };
// Scarichi alla scadenza (causale 53) dal file della banca: «SCARICO … FATT. N. 123 15.10.2026 DEB. cliente». Servono a riconoscere i documenti presentati già incassati.
function scarichiBanca() {
  return ((S.data.cast || {}).mov || []).filter(m => String(m.causale) === '53').map(m => {
    const d = String(m.descr2 || '').replace(/\s+/g, ' '), f = d.match(/FATT\. N\. (\S+) (\d\d)\.(\d\d)\.(\d{4})/i);
    return f ? { num: normNum(f[1]), data: `${f[4]}-${f[3]}-${f[2]}`, dataop: m.dataoperaz, importo: Math.abs(Number(m.importo)) } : null;
  }).filter(Boolean);
}
// Elenco delle linee tra cui scegliere nel modulo «Registra anticipo»: quelle base più le altre che risultano dai conti o dai documenti già inseriti
function lineeAnticipi() {
  const mappa = new Map(LINEE_BASE.map(([b, l]) => [b + '|' + l, `${b} · ${etichettaLinea(b, l)}`]));
  try { castelletti(posizione()).lista.forEach(x => { if (!mappa.has(x.banca + '|' + x.linea)) mappa.set(x.banca + '|' + x.linea, `${x.banca} · ${x.etichetta}`); }); } catch (e) { console.warn(e); }
  (S.data.antic || []).forEach(a => { if (!mappa.has(a.banca + '|' + a.linea)) mappa.set(a.banca + '|' + a.linea, `${a.banca} · ${etichettaLinea(a.banca, a.linea)}`); });
  return [...mappa.entries()].map(([k, t]) => ({ k, t }));
}
// Documenti tra cui scegliere (facoltativo): fatture di clienti ancora aperte in NTS e proforme in attesa. Scegliendone una il modulo si compila da solo.
function opzioniAnticipo() {
  const usate = new Set((S.data.antic || []).filter(a => a.stato === 'aperto').flatMap(a => [a.chiave_partita, a.chiave_doc]).filter(Boolean)), out = [];
  S.data.scad.filter(s => s.tipo_cf === 'C' && !s.copertura && !s.banca_pag && s.importo > 0 && !s.apertura && !s.daAbbinare).forEach(s => out.push({ k: 'pt', chiave: s.chiave, ord: String(s.datdoc || ''), cliente: s.controparte || '', documento: `ft ${s.numdoc} del ${fmtD(s.datdoc)}`, numero: String(s.numdoc || ''), datdoc: s.datdoc ? String(s.datdoc).slice(0, 10) : '', scadenza: s.datsca ? String(s.datsca).slice(0, 10) : '', importo: s.importo }));
  proformeAttese().forEach(p => out.push({ k: 'pf', chiave: p.chiave, ord: String(p.datdoc || ''), cliente: p.controparte || '', documento: `proforma ${p.numdoc} del ${fmtD(p.datdoc)}`, numero: '', datdoc: '', scadenza: '', importo: p.totdoc }));
  out.sort((a, b) => a.ord < b.ord ? 1 : a.ord > b.ord ? -1 : 0);
  out.forEach(o => { o.label = `${o.cliente} · ${o.documento} · ${eur2(o.importo)}${usate.has(o.chiave) ? ' · già presentato' : ''}`; });
  return out.slice(0, 500);
}
// ---- Anticipi v2.1 ----
// Cassa Padana ha UN solo affidamento per gli anticipi (100.000 €), diviso a scelta nostra tra SBF/RiBa, fatture Italia e fatture estero: nella tabella fidi_banca
// la linea «promiscuo» ne tiene l'importo e le tre linee di dettaglio non hanno un accordato proprio. Quando il cliente paga l'anticipo si scarica da solo.
const GRUPPI_FIDO = { 'Cassa Padana': { linea: 'promiscuo', etichetta: 'Anticipo promiscuo', membri: ['sbf', 'anticipi_italia', 'anticipi_estero'] } };
const gruppoDi = (banca, linea) => { const g = GRUPPI_FIDO[banca]; return g && g.membri.includes(linea) ? g : null; };
// stesso cliente anche se scritto in modo diverso («SIVAC SAS», «Sivac S.A.S.»): si confrontano solo lettere e cifre, uguali o una all'inizio dell'altra
const stessoCliente = (a, b) => { const x = String(a || '').toLowerCase().replace(/[^a-z0-9]/g, ''), y = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return !!x && !!y && (x === y || (x.length > 4 && y.length > 4 && (x.startsWith(y) || y.startsWith(x)))); };
// Il cliente ha pagato il documento? Si risale alla fattura in NTS (se il documento è collegato) oppure ai bonifici importati dalla banca, uno a uno per importo e nome.
// Serve a sapere quando un anticipo è da chiudere (Cassa Padana: il pagamento del cliente lo scarica) e se il bonifico è arrivato sulla banca giusta (Credem).
// È solo una lettura: non cambia nessun saldo e nessun incasso atteso.
function pagamentoCliente(a) {
  const D = S.data, imp = Number(a.importo_documento) || 0;
  if (a.chiave_partita && D.scad && D.scad.length) {
    const s = D.scad.find(x => x.chiave === a.chiave_partita);
    if (!s) return { pagata: true, fonte: 'NTS', banca: null, data: null, testo: 'fattura incassata e chiusa in NTS' };
    if (s.banca_pag) { const b = nomeBanca(s.banca_pag.banca); return { pagata: true, fonte: 'banca', banca: b, data: s.banca_pag.dataoperaz, testo: `bonifico del ${fmtD(s.banca_pag.dataoperaz)} su ${b}, da registrare in NTS` }; }
    if (s.copertura) return { pagata: true, fonte: 'segnato', banca: s.copertura.banca || null, data: s.copertura.data, testo: `incasso segnato in Fiammetta il ${fmtD(s.copertura.data)}${s.copertura.banca ? ' su ' + s.copertura.banca : ''}` };
    const att = String(s.attesa || s.datsca || '').slice(0, 10) || null;
    return { pagata: false, scaduta: !!att && att < OGGI, attesa: att, testo: att ? (att < OGGI ? `fattura scaduta il ${fmtD(att)}: il cliente non ha ancora pagato` : `il cliente deve pagare entro il ${fmtD(att)}`) : 'in attesa del pagamento del cliente' };
  }
  const m = imp > 0 ? (D.nuovi || []).find(x => x.accredito > 0 && Math.abs(x.accredito - imp) < 0.01 && nomeIn(a.cliente, ' ' + norm((x.descr1 || '') + ' ' + (x.descr2 || '')) + ' ')) : null;
  if (m) { const b = nomeBanca(m.banca); return { pagata: true, fonte: 'banca', banca: b, data: m.dataoperaz, testo: `bonifico del ${fmtD(m.dataoperaz)} su ${b}, da registrare in NTS` }; }
  return { pagata: null, testo: 'documento non collegato a una fattura NTS: il pagamento del cliente non si può verificare' };
}
// Legge il modulo «Registra anticipo» senza dare errori: serve sia al salvataggio sia ai controlli in tempo reale
function anticDaForm(f) {
  const [banca, linea] = String(f.linea.value || '').split('|'), [k, ...r] = String(f.chiave.value || '').split(':'), ch = r.join(':');
  return { banca: banca || '', linea: linea || '', cliente: f.cliente.value.trim(), documento: f.documento.value.trim() || null,
    chiave_partita: k === 'pt' && ch ? ch : null, chiave_doc: k === 'pf' && ch ? ch : null, numero_doc: f.numero_doc.value.trim() || null, data_doc: f.data_doc.value || null,
    data_presentazione: f.data_presentazione.value || null, scadenza: f.scadenza.value || null, importo_documento: num(f.importo_documento.value), importo_anticipato: num(f.importo_anticipato.value), nota: f.nota.value.trim() || null };
}
// Controlli su un documento che si sta registrando o modificando. err = non si salva; av = si può salvare dopo averli letti («Salva comunque»).
// Il DB ha la stessa regola per i doppioni (indici unici sui documenti aperti), qui si spiega meglio.
function controllaAnticipo(r, id) {
  const D = S.data, err = [], av = [];
  if (!r.banca || !r.linea) return { err, av };
  const aperti = (D.antic || []).filter(a => a.stato === 'aperto' && String(a.id) !== String(id || '')), imp = r.importo_documento, ant = r.importo_anticipato;
  const dsc = a => `${a.banca} · ${etichettaLinea(a.banca, a.linea)}, ${a.cliente}${a.documento ? ' · ' + a.documento : ''}, anticipato ${eur2(a.importo_anticipato)}`;
  if (imp != null && imp <= 0) err.push('il valore del documento deve essere maggiore di zero');
  if (ant != null && ant < 0) err.push("l'importo anticipato non può essere negativo");
  if (imp > 0 && ant != null && ant > imp + 0.005) err.push("l'importo anticipato non può superare il valore del documento");
  if (r.scadenza && r.data_presentazione && r.scadenza < r.data_presentazione) err.push('la scadenza non può essere prima della presentazione');
  const stesso = aperti.find(a => (r.chiave_partita && a.chiave_partita === r.chiave_partita) || (r.chiave_doc && a.chiave_doc === r.chiave_doc)
    || (r.numero_doc && r.data_doc && a.numero_doc && a.data_doc && normNum(a.numero_doc) === normNum(r.numero_doc) && String(a.data_doc).slice(0, 10) === r.data_doc && stessoCliente(a.cliente, r.cliente)));
  if (stesso) err.push(`questo documento è già presentato e aperto (${dsc(stesso)}). Per correggerlo modifica quello; se è un nuovo anticipo chiudi prima il precedente`);
  else {
    const uguale = aperti.find(a => a.banca === r.banca && a.linea === r.linea && stessoCliente(a.cliente, r.cliente) && String(a.data_presentazione).slice(0, 10) === r.data_presentazione && imp != null && ant != null && Math.abs(Number(a.importo_documento) - imp) < 0.005 && Math.abs(Number(a.importo_anticipato) - ant) < 0.005);
    if (uguale) err.push(`esiste già un documento aperto identico (${dsc(uguale)}, presentato lo stesso giorno): probabile doppia registrazione`);
  }
  const gg = Number((D.P || {}).giorni_anticipo_export) || GIORNI_ANTICIPO;
  if (ant > 0) {
    let K = null; try { K = castelletti(posizione()); } catch (e) { console.warn(e); }
    const g = K && K.gruppi.find(x => x.banca === r.banca && x.accordato != null && x.parti.some(p => p.linea === r.linea)), riga = K && K.lista.find(l => l.banca === r.banca && l.linea === r.linea);
    if (g && g.util + ant > g.accordato + 0.5) av.push(`${g.banca} · plafond comune: oggi utilizzati ${eur2(g.util)} su ${eur2(g.accordato)} (liberi ${eur2(Math.max(0, g.disp))}). Con questi ${eur2(ant)}, se la banca non li ha già registrati, si arriva a ${eur2(g.util + ant)}: ${eur2(g.util + ant - g.accordato)} oltre il plafond`);
    else if (!g && riga && riga.accordato != null && riga.util + ant > riga.accordato + 0.5) av.push(`castelletto ${riga.banca} · ${riga.etichetta}: oggi utilizzati ${eur2(riga.util)} su ${eur2(riga.accordato)}. Con questi ${eur2(ant)}, se la banca non li ha già registrati, si arriva a ${eur2(riga.util + ant)}: ${eur2(riga.util + ant - riga.accordato)} oltre l'accordato`);
  }
  if (r.banca === 'Credem' && r.data_presentazione) {
    const att = addDays(r.data_presentazione, gg);
    if (r.scadenza && r.scadenza !== att) av.push(`Credem tiene ogni anticipo ${gg} giorni tassativi: dalla presentazione la scadenza è il ${fmtD(att)}, non il ${fmtD(r.scadenza)}`);
    else if (att < OGGI) av.push(`i ${gg} giorni di Credem sono già passati (scadenza ${fmtD(att)}): la banca avrà già addebitato il rimborso sul c/c`);
  }
  if (r.data_presentazione && r.data_presentazione > OGGI) av.push('la data di presentazione è nel futuro');
  else if (r.data_presentazione && giorni(r.data_presentazione, OGGI) > 365) av.push("la data di presentazione è di più di un anno fa: controlla l'anno");
  if (r.data_doc && r.data_presentazione && r.data_doc > r.data_presentazione) av.push('la fattura è datata dopo la presentazione');
  if (r.chiave_partita && D.scad && D.scad.length) {
    const s = D.scad.find(x => x.chiave === r.chiave_partita);
    if (s && imp > 0 && Math.abs(Math.abs(s.importo) - imp) > 0.5) av.push(`il valore inserito (${eur2(imp)}) è diverso dalla fattura aperta in NTS (${eur2(Math.abs(s.importo))}): controlla se è un anticipo parziale o un importo sbagliato`);
    const p = pagamentoCliente({ ...r, importo_documento: imp });
    if (p.pagata) av.push(`il cliente risulta aver già pagato (${p.testo}): ${r.banca === 'Credem' ? 'Credem tiene comunque l\'anticipo aperto fino ai ' + gg + ' giorni' : "su Cassa Padana il pagamento del cliente scarica l'anticipo, quindi forse è già chiuso"}`);
  }
  return { err, av };
}
// Credem tiene ogni anticipo aperto 120 giorni tassativi, anche se il cliente paga prima: alla scadenza addebita sul c/c capitale + interessi, e sul c/c deve esserci
// la somma. Quanto serve in conto, scadenza per scadenza, si ricava dalle tranche aperte (prima nota NTS), non dai documenti inseriti a mano: il promemoria non muove niente.
function credemCopertura(pos, lista, giorniScad) {
  const x = lista.find(l => l.banca === 'Credem' && l.tranche); if (!x) return null;
  const cc = bancheCC(pos).find(b => b.banca === 'Credem'), saldo = cc ? cc.saldo : 0, fido = cc && cc.fido != null ? cc.fido : null, tasso = x.tasso;
  const senzaData = x.tranche.aperte.filter(a => !a.scadenza);
  const conData = x.tranche.aperte.filter(a => a.scadenza).slice().sort((a, b) => a.scadenza.localeCompare(b.scadenza)).map(a => {
    const interessi = tasso != null ? r2(a.importo * tasso / 100 * giorniScad / 360) : 0;
    return { ...a, interessi, serve: r2(a.importo + interessi), gg: giorni(OGGI, a.scadenza) };
  });
  // le tranche già scadute in prima nota ma senza rimborso registrato sono incerte (forse già rimborsate e non ancora registrate): restano a parte, non nel cumulato
  const scadute = conData.filter(r => r.gg < 0), totScadute = sum(scadute, r => r.serve); let cum = 0;
  const righe = conData.map(r => { if (r.gg < 0) return { ...r, cum: null, manca: null, mancaFido: null, mancaConScadute: null };
    cum = r2(cum + r.serve);
    return { ...r, cum, manca: Math.max(0, r2(cum - saldo)), mancaFido: fido == null ? null : Math.max(0, r2(cum - saldo - fido)), mancaConScadute: Math.max(0, r2(cum + totScadute - saldo)) }; });
  const future = righe.filter(r => r.gg >= 0), prossime = future.filter(r => r.gg <= 30), urgente = future.find(r => r.gg <= 15 && r.manca > 0.5) || null, r30 = prossime.length ? prossime[prossime.length - 1] : null;
  return { x, saldo, fido, tasso, righe, scadute, prossime, urgente, r30, manca30: r30 ? r30.manca : 0, senzaData, totScadute, tot30: sum(prossime, r => r.serve), totSenzaData: sum(senzaData, a => a.importo) };
}
function castelletti(pos) {
  const D = S.data, C = D.cast || { banca: [], mov: [], riba: [], nts: [] }, g = {};
  const giorniScad = Number((D.P || {}).giorni_anticipo_export) || GIORNI_ANTICIPO;
  const ordLinea = { sbf: 0, anticipi_italia: 1, anticipi_estero: 2 }, ordBanca = { 'Cassa Padana': 0, 'Credem': 1 };
  const gruppo = (banca, linea) => g[banca + '|' + linea] || (g[banca + '|' + linea] = { banca, linea, etichetta: etichettaLinea(banca, linea),
    conti: [], codici: [], contiNum: [], usato: 0, presentati: 0, nts: 0, bancaRighe: 0, righe: 0, dataBanca: null, ultimaReg: null, tranche: null, mov: [], avvisi: [], unico: false, riba: [] });
  pos.righe.filter(r => r.categoria === 'anticipi' || r.categoria === 'sbf').forEach(r => {
    const banca = nomeBanca(r.descrizione), linea = r.categoria === 'sbf' ? 'sbf' : (/ester|export/i.test(r.descrizione) ? 'anticipi_estero' : 'anticipi_italia');
    const x = gruppo(banca, linea); x.conti.push(r.descrizione); x.contiNum.push(Number(r.conto)); x.righe++;
    if (linea === 'sbf') { if (r.stimato < 0) x.usato += -r.stimato; else x.presentati += r.stimato; } else { x.usato += -r.stimato; x.nts += -r.contabile; }
    if (r.bancaAnt) { x.bancaRighe++; x.dataBanca = r.bancaAnt.data; }
    if (r.ultima_registrazione && Math.abs(r.contabile) > 0.5 && (!x.ultimaReg || r.ultima_registrazione > x.ultimaReg)) x.ultimaReg = r.ultima_registrazione;
  });
  // c/incassi uniti al c/c (Cassa Padana, conto unico): effetti RiBa presentati; gli anticipi RiBa accreditati dalla banca dopo l'ultima registrazione sono da registrare
  pos.righe.filter(r => r.categoria === 'cc').forEach(r => r.uniti.filter(u => /incassi|sbf/i.test(u.descrizione)).forEach(u => {
    const x = gruppo(nomeBanca(r.descrizione), 'sbf'); x.unico = true; x.conti.push(u.descrizione + ' (sommato al c/c)');
    if (u.contabile > 0) x.presentati += u.contabile; else x.usato += -u.contabile;
    if (u.ultima_registrazione && (!x.ultimaReg || u.ultima_registrazione > x.ultimaReg)) x.ultimaReg = u.ultima_registrazione;
    const sm = (D.stimaBanca || []).find(s => Number(s.sottoconto) === Number(r.conto));
    if (sm) x.riba = C.riba.filter(m => Number(m.codice_banca) === Number(sm.codice) && (!u.ultima_registrazione || m.dataoperaz > u.ultima_registrazione) && Number(m.importo) > 0);
  }));
  // documenti presentati inseriti a mano: importi numerici, scarico già visto nel file della banca (Cassa Padana), giorni di ritardo sulla scadenza
  const scar = scarichiBanca();
  const antic = (D.antic || []).map(a => ({ ...a, imp: Number(a.importo_documento), ant: Number(a.importo_anticipato),
    scar: a.stato === 'aperto' && a.banca === 'Cassa Padana' && a.numero_doc && a.data_doc ? scar.find(s => s.num === normNum(a.numero_doc) && s.data === String(a.data_doc).slice(0, 10)) || null : null,
    pag: a.stato === 'aperto' ? pagamentoCliente(a) : null, nts: a.stato === 'aperto' && a.chiave_partita && D.scad ? D.scad.find(s => s.chiave === a.chiave_partita) || null : null,
    ritardo: a.stato === 'aperto' && a.scadenza ? giorni(String(a.scadenza).slice(0, 10), OGGI) : null }));
  antic.filter(a => a.stato === 'aperto').forEach(a => gruppo(a.banca, a.linea));
  // stesso documento inserito due volte e ancora aperto (il modulo e il DB lo impediscono, ma può essere arrivato da prima o da un «riapri»)
  const aperteTutte = antic.filter(a => a.stato === 'aperto'), doppi = new Set();
  aperteTutte.forEach((a, i) => aperteTutte.slice(i + 1).forEach(b => {
    if ((a.chiave_partita && a.chiave_partita === b.chiave_partita) || (a.chiave_doc && a.chiave_doc === b.chiave_doc)
      || (a.numero_doc && a.data_doc && b.numero_doc && b.data_doc && normNum(a.numero_doc) === normNum(b.numero_doc) && String(a.data_doc).slice(0, 10) === String(b.data_doc).slice(0, 10) && stessoCliente(a.cliente, b.cliente))) { doppi.add(a.id); doppi.add(b.id); }
  }));
  const lista = Object.values(g).map(x => {
    const f = fidoDi(x.banca, x.linea);
    x.accordato = f.accordato != null ? Number(f.accordato) : null; x.tasso = f.tasso != null ? Number(f.tasso) : null;
    // linea dentro un plafond comune (Cassa Padana): l'accordato è del gruppo, non della linea
    const gd = gruppoDi(x.banca, x.linea); x.gruppo = gd && fidoDi(x.banca, gd.linea).accordato != null ? gd : null; if (x.gruppo) x.accordato = null;
    x.util = x.linea === 'sbf' ? x.usato + x.presentati : x.usato; x.fonte = x.bancaRighe && x.bancaRighe === x.righe ? 'banca' : 'nts';
    // tranche (anticipi che non sono nel file della banca): ricostruite dalla prima nota
    if (x.linea !== 'sbf' && x.fonte === 'nts' && x.banca === 'Credem') {
      const righe = C.nts.filter(m => x.contiNum.includes(Number(m.conto)));
      if (righe.length) { x.tranche = trancheAnticipi(righe, giorniScad); x.nts = -sum(righe, m => m.importo); x.util = x.tranche.capitale; x.fonte = 'tranche'; }
    }
    // movimenti recenti dei rapporti mappati (anticipi e scarichi)
    const rap = (C.banca || []).filter(b => x.contiNum.includes(Number(b.conto)));
    x.mov = C.mov.filter(m => rap.some(b => Number(b.codice_banca) === Number(m.codice_banca) && Number(b.rapporto) === Number(m.rapporto)) && (String(m.causale) === '30' || String(m.causale) === '53')).slice(0, 14);
    x.disp = x.accordato != null ? x.accordato - x.util : null; x.perc = x.accordato ? pc1(x.util, x.accordato) : null; x.diff = x.fonte === 'banca' || x.fonte === 'tranche' ? x.util - x.nts : null;
    x.det = antic.filter(a => a.banca === x.banca && a.linea === x.linea); x.detAperti = x.det.filter(a => a.stato === 'aperto');
    // Cassa Padana: quando il cliente paga, l'anticipo si scarica (lo dice il file della banca o il pagamento visto in NTS/banca): questi documenti sono «da chiudere»
    // e non contano più nel confronto con l'utilizzo. Credem no: l'anticipo resta in piedi 120 giorni anche se il cliente ha già pagato.
    x.detDaChiudere = x.banca === 'Cassa Padana' ? x.detAperti.filter(a => a.scar || (a.pag && a.pag.pagata)) : [];
    x.detEff = x.detAperti.filter(a => !x.detDaChiudere.includes(a));
    x.detDoc = sum(x.detEff, a => a.imp); x.detAnt = sum(x.detEff, a => a.ant);
    x.detDiff = x.detEff.length && (x.righe || x.unico) ? x.util - x.detAnt : null; // confronto col dettaglio inserito, solo se la linea ha un utilizzo di riferimento
    // avvisi: ciò che Miriam o Andrea devono guardare
    const av = x.avvisi, scad = x.tranche ? x.tranche.aperte.filter(a => a.scadenza && a.scadenza < OGGI) : [];
    rap.filter(b => b.saldo_banca != null && b.data_saldo_banca && giorni(b.data_saldo_banca, OGGI) > FRESCO_BANCA).forEach(b => av.push(`il file della banca arriva solo al ${fmtD(b.data_saldo_banca)}: finché non si importa quello nuovo il saldo mostrato è quello di NTS.`));
    if (x.fonte === 'banca' && Math.abs(x.diff) > SOGLIA_SCARTO) av.push(`in NTS il conto risulta ${eur2(x.nts)}${x.ultimaReg ? ' (registrato fino al ' + fmtD(x.ultimaReg) + ')' : ''}, ${eur2(Math.abs(x.diff))} ${x.diff > 0 ? 'in meno' : 'in più'} della banca. Fa fede la banca: la differenza viene da anticipi o incassi non ancora registrati in NTS, oppure registrati sull'altro conto anticipi.`);
    if (scad.length) av.push(`${scad.length === 1 ? 'una tranche di ' + eur2(scad[0].importo) + ' ha' : scad.length + ' tranche per ' + eur2(sum(scad, a => a.importo)) + ' hanno'} superato i ${giorniScad} giorni (${scad.map(a => fmtD(a.scadenza)).join(', ')}) e il rimborso non risulta registrato in NTS (conto registrato fino al ${fmtD(x.ultimaReg)}). Controlla sul portale: se è già stata rimborsata l'utilizzo è più basso, e il debito nella PFN più alto del vero.`);
    if (x.tranche && x.diff > SOGLIA_SCARTO && x.diff < 0.05 * x.util) av.push(`il capitale delle tranche è ${eur2(x.util)}, il saldo NTS ${eur2(x.nts)}: la differenza di ${eur2(x.diff)} sembrano gli interessi già pagati, registrati in riduzione del debito anziché a costo (oneri finanziari).`);
    if (x.fonte === 'nts' && x.linea !== 'sbf' && x.ultimaReg && x.usato > 0.5 && giorni(x.ultimaReg, OGGI) > FERMO_NTS) av.push(`saldo fermo alla registrazione del ${fmtD(x.ultimaReg)} (${giorni(x.ultimaReg, OGGI)} giorni fa)${x.banca === 'BPER' ? ': il conto BPER è in chiusura' : ''}. Se l'anticipo è già stato rimborsato va chiuso in NTS, altrimenti il debito della PFN è sovrastimato di ${eur2(x.usato)}.`);
    if (x.unico && x.riba.length) av.push(`dopo l'ultima registrazione del c/incassi (${fmtD(x.ultimaReg)}) la banca ha accreditato ${eur2(sum(x.riba, m => m.importo))} di anticipi RiBa (${x.riba.length === 1 ? '1 accredito' : x.riba.length + ' accrediti'}, l'ultimo il ${fmtD(x.riba.map(m => m.dataoperaz).sort().pop())}) non ancora registrati in NTS: l'utilizzo SBF mostrato è quello contabile e può essere in ritardo.`);
    // documenti presentati inseriti a mano: già scaricati dalla banca o scaduti ma ancora aperti; dettaglio che non torna con l'utilizzo
    // promemoria dei documenti presentati: scaricati dalla banca, già pagati dal cliente, scaduti, doppioni, valori che non tornano con NTS
    const sc = x.detAperti.filter(a => a.scar), pg = x.detDaChiudere.filter(a => !a.scar), ri = x.detEff.filter(a => a.ritardo != null && a.ritardo > 0);
    const elenco = L => L.slice(0, 3).map(a => esc(a.cliente)).join(', ') + (L.length > 3 ? '…' : ''), uno = L => L.length === 1, crd = x.banca === 'Credem';
    if (sc.length) av.push(`${sc.length} ${uno(sc) ? 'documento presentato risulta scaricato' : 'documenti presentati risultano scaricati'} dalla banca (${elenco(sc)}) ma ${uno(sc) ? 'è ancora aperto' : 'sono ancora aperti'} nel dettaglio: ${uno(sc) ? 'chiudilo' : 'chiudili'} in «Documenti anticipati».`);
    if (pg.length) av.push(`${pg.length} ${uno(pg) ? 'cliente ha già pagato' : 'clienti hanno già pagato'} (${elenco(pg)}): su Cassa Padana il pagamento scarica l'anticipo, quindi ${uno(pg) ? 'il documento è da chiudere' : 'i documenti sono da chiudere'} in «Documenti anticipati». Non contano più nel confronto con l'utilizzo.`);
    if (ri.length) av.push(`${ri.length} ${uno(ri) ? 'documento presentato ha' : 'documenti presentati hanno'} la scadenza passata (${elenco(ri)}; ${eur2(sum(ri, a => a.ant))} anticipati) e ${uno(ri) ? 'risulta ancora aperto' : 'risultano ancora aperti'}: ${crd ? `Credem addebita il rimborso dopo ${giorniScad} giorni, se è già avvenuto segna ${uno(ri) ? 'il documento' : 'i documenti'} «Rimborsato»` : `se ${uno(ri) ? 'è stato incassato chiudilo' : 'sono stati incassati chiudili'}`} in «Documenti anticipati».`);
    const altraBanca = crd ? x.detAperti.filter(a => a.pag && a.pag.pagata && a.pag.banca && a.pag.banca !== 'Credem') : [];
    if (altraBanca.length) av.push(`${altraBanca.length === 1 ? 'il cliente ' : 'i clienti '}${elenco(altraBanca)} ${altraBanca.length === 1 ? 'ha pagato' : 'hanno pagato'} su ${[...new Set(altraBanca.map(a => a.pag.banca))].join(' / ')} e non su Credem: Credem controlla che i bonifici dei clienti anticipati arrivino sul suo conto, e può chiedere conto della differenza.`);
    const dp = x.detAperti.filter(a => doppi.has(a.id)); if (dp.length) av.push(`${dp.length} ${uno(dp) ? 'documento risulta' : 'documenti risultano'} inserit${uno(dp) ? 'o' : 'i'} due volte e aperti (${elenco(dp)}): chiudi o elimina il doppione, altrimenti l'anticipato è contato due volte nel promemoria.`);
    const vd = x.detAperti.filter(a => a.nts && Math.abs(Math.abs(Number(a.nts.importo)) - a.imp) > 0.5);
    if (vd.length) av.push(`il valore inserito ${uno(vd) ? 'per' : 'per i documenti di'} ${elenco(vd)} è diverso dalla fattura aperta in NTS (${vd.slice(0, 2).map(a => `${eur2(a.imp)} contro ${eur2(Math.abs(Number(a.nts.importo)))}`).join('; ')}): anticipo parziale o importo sbagliato?`);
    const dd = x.detAperti.filter(a => a.data_doc && a.data_presentazione && String(a.data_doc).slice(0, 10) > String(a.data_presentazione).slice(0, 10)); if (dd.length) av.push(`${uno(dd) ? 'un documento ha' : dd.length + ' documenti hanno'} la data fattura dopo la data di presentazione (${elenco(dd)}): una delle due date è sbagliata.`);
    if (x.detDiff != null && Math.abs(x.detDiff) > SOGLIA_SCARTO) av.push(`il dettaglio dei documenti anticipati somma ${eur2(x.detAnt)}, l'utilizzo è ${eur2(x.util)}: ${x.detDiff > 0 ? `mancano documenti per ${eur2(x.detDiff)} (anticipi non ancora inseriti)` : `il dettaglio supera l'utilizzo di ${eur2(-x.detDiff)} (documenti già incassati ancora aperti, oppure anticipi non ancora registrati in NTS)`}.`);
    return x;
  }).filter(x => x.util > 0.5 || x.presentati > 0.5 || x.accordato || x.bancaRighe || x.detAperti.length)
    .sort((a, b) => (ordBanca[a.banca] ?? 5) - (ordBanca[b.banca] ?? 5) || a.banca.localeCompare(b.banca) || ordLinea[a.linea] - ordLinea[b.linea]);
  // plafond comune (Cassa Padana): l'utilizzo è la somma di SBF, fatture Italia e fatture estero; l'SBF conta nel plafond anche se, come effetti presentati, non è un debito della PFN
  const gruppi = Object.entries(GRUPPI_FIDO).map(([banca, def]) => {
    const righe = def.membri.map(l => lista.find(x => x.banca === banca && x.linea === l) || null);
    if (!righe.some(Boolean)) return null;
    const f = fidoDi(banca, def.linea), accordato = f.accordato != null ? Number(f.accordato) : null;
    const parti = def.membri.map((l, i) => ({ linea: l, etichetta: etichettaLinea(banca, l), util: righe[i] ? righe[i].util : 0, det: righe[i] ? righe[i].detAnt : 0, daChiudere: righe[i] ? righe[i].detDaChiudere.length : 0 }));
    const util = sum(parti, p => p.util), det = sum(parti, p => p.det), gr = { banca, linea: def.linea, etichetta: def.etichetta, parti, util, det, accordato, tasso: null, avvisi: [] };
    gr.disp = accordato != null ? accordato - util : null; gr.perc = accordato ? pc1(util, accordato) : null;
    if (accordato != null) {
      if (util > accordato + 0.5) gr.avvisi.push(`utilizzo ${eur2(util)} oltre il plafond di ${eur2(accordato)}: sforato di ${eur2(util - accordato)}. La banca può bloccare nuove presentazioni: serve liberare spazio incassando o rimborsando.`);
      else if (gr.perc >= 90) gr.avvisi.push(`plafond quasi esaurito: utilizzati ${eur2(util)} su ${eur2(accordato)}, liberi ${eur2(gr.disp)}. Prima di presentare altro conviene verificare lo spazio.`);
      if (det > accordato + 0.5) gr.avvisi.push(`il promemoria dei documenti anticipati somma ${eur2(det)}, più del plafond di ${eur2(accordato)}: controlla che non ci siano documenti già incassati ancora aperti.`);
    }
    return gr;
  }).filter(Boolean);
  // Credem: quanto serve in conto e quando (120 giorni tassativi, rimborso addebitato sul c/c)
  const credem = credemCopertura(pos, lista, giorniScad);
  if (credem) {
    const x = credem.x, u = credem.urgente;
    if (u) x.avvisi.push(`entro il ${fmtD(u.scadenza)} servono ${eur2(u.cum)} sul c/c Credem per il rimborso degli anticipi (capitale${credem.tasso != null ? ' + interessi stimati' : ''}); oggi il c/c è a ${eur2(credem.saldo)}: mancano ${eur2(u.manca)}${credem.fido != null ? (u.mancaFido > 0.5 ? `, e anche usando il fido di ${eur(credem.fido)} ne mancherebbero ${eur2(u.mancaFido)}` : `, che si coprirebbero solo usando il fido di ${eur(credem.fido)}`) : ''}.${credem.scadute.length ? ` Esclusi ${eur2(credem.totScadute)} già scaduti in prima nota (da verificare sul portale): se non fossero ancora stati addebitati ne servirebbero altrettanti.` : ''}`);
    if (credem.senzaData.length) x.avvisi.push(`il saldo di apertura di ${eur2(credem.totSenzaData)} non ha data di scadenza: non si sa quando Credem lo addebita. Verifica sul portale e non conta nelle scadenze qui sotto.`);
  }
  // totali: l'utilizzo di debito (PFN) sono i soli anticipi (l'SBF presentato non è un debito); accordato e disponibile contano un plafond comune una volta sola, con dentro anche l'SBF
  const ant = lista.filter(x => x.linea !== 'sbf'), unita = [...gruppi.filter(g => g.accordato != null).map(g => ({ acc: g.accordato, util: g.util })), ...ant.filter(x => !x.gruppo && x.accordato != null).map(x => ({ acc: x.accordato, util: x.util }))];
  const accordato = sum(unita, u => u.acc), utilizzoAcc = sum(unita, u => u.util);
  return { lista, gruppi, credem, utilizzo: sum(ant, x => x.util), utilizzoAcc, accordato, disponibile: accordato - utilizzoAcc, nAvvisi: sum(lista, x => x.avvisi.length) + sum(gruppi, g => g.avvisi.length), nDet: sum(lista, x => x.detAperti.length), giorniScad };
}
function dettAnticipi(pos) {
  const D = S.data, K = castelletti(pos), L = K.lista, tr = L.filter(x => x.tranche);
  const segn2 = v => Math.abs(v) < 0.005 ? '–' : (v > 0 ? '+ ' : '− ') + eur2(Math.abs(v));
  const fonte = x => x.fonte === 'banca' ? `<span class="d2">dalla banca al ${fmtD(x.dataBanca)}${x.diff != null && Math.abs(x.diff) > SOGLIA_SCARTO ? ` · <span class="warn">in NTS ${eur(x.nts)}</span>` : ' · torna con NTS'}</span>`
    : x.fonte === 'tranche' ? `<span class="d2">${x.tranche.aperte.length} tranche aperte (da NTS fino al ${fmtD(x.ultimaReg)})${x.diff != null && Math.abs(x.diff) > SOGLIA_SCARTO ? ` · saldo NTS ${eur(x.nts)}` : ''}</span>`
    : `<span class="d2 ${x.ultimaReg && giorni(x.ultimaReg, OGGI) > FERMO_NTS ? 'warn' : ''}">da NTS${x.ultimaReg ? ', registrato fino al ' + fmtD(x.ultimaReg) : ''}</span>`;
  const detSint = x => {
    const n = x.detEff.length, dc = x.detDaChiudere.length;
    if (!n && !dc) return x.util > 0.5 ? '<span class="d2 muted">dettaglio dei documenti non inserito</span>' : '';
    return `<span class="d2">${n ? `${n} ${n === 1 ? 'documento presentato' : 'documenti presentati'}: valore ${eur(x.detDoc)} · anticipato <b>${eur(x.detAnt)}</b>${x.detDiff == null ? '' : Math.abs(x.detDiff) > SOGLIA_SCARTO ? ` · <span class="warn">${x.detDiff > 0 ? 'da inserire ' + eur(x.detDiff) : 'in più ' + eur(-x.detDiff)}</span>` : ' · torna con l\'utilizzo'}` : 'nessun documento ancora da incassare'}${dc ? ` · <span class="warn">${dc} da chiudere (già incassat${dc === 1 ? 'o' : 'i'})</span>` : ''}</span>`;
  };
  const detHtml = x => {
    const ap = x.detEff, dc = x.detDaChiudere, ch = x.det.filter(a => a.stato === 'chiuso'), crd = x.banca === 'Credem', chiudi = crd ? 'Rimborsato' : 'Incassato';
    const riga = (a, daChiudere) => { const ri = a.stato === 'aperto' && !daChiudere && a.ritardo != null && a.ritardo > 0, pa = a.imp > 0 ? Math.round(100 * a.ant / a.imp) : 0, p = a.stato === 'aperto' ? a.pag : null;
      // sotto il cliente: perché è da chiudere, oppure (Credem) se il cliente ha pagato e dove, oppure (altre banche) se il cliente è in ritardo
      const stato = !p ? '' : daChiudere ? `<span class="d2 good">${a.scar ? 'scaricato dalla banca il ' + fmtD(a.scar.dataop) : esc(p.testo)}</span>`
        : crd ? `<span class="d2 ${p.pagata ? (p.banca && p.banca !== 'Credem' ? 'warn' : 'good') : p.scaduta ? 'warn' : 'muted'}">${esc(p.testo)}</span>` : p.scaduta ? `<span class="d2 warn">${esc(p.testo)}</span>` : '';
      return `<tr><td>${esc(a.cliente)}<span class="d2">${esc(a.documento || '')}${a.nota ? (a.documento ? ' · ' : '') + esc(a.nota) : ''}</span>${stato}</td>
        <td class="nowrap">${fmtD(a.data_presentazione)}</td><td class="nowrap ${ri ? 'bad' : ''}">${a.scadenza ? fmtD(a.scadenza) : '–'}${ri ? `<span class="d2 bad">scaduto da ${a.ritardo} giorni</span>` : ''}</td>
        <td class="num">${eur2(a.imp)}</td><td class="num"><b>${eur2(a.ant)}</b>${pa < 100 ? `<span class="d2">${pa}% del documento</span>` : ''}</td>
        <td class="right nowrap">${a.stato === 'aperto' ? `<button class="btn sm" onclick="UI.chiudiAnticipo('${a.id}')">${chiudi}</button>` : `<span class="small muted">chiuso il ${fmtD(a.chiuso_il)}</span> <button class="btn sm ghost" onclick="UI.riapriAnticipo('${a.id}')">riapri</button>`} <button class="btn sm ghost" onclick="UI.modal('anticipo','${a.id}')">modifica</button>${puoElim() ? ` <button class="btn sm ghost" onclick="UI.chiediEliminaAnticipo('${a.id}')">elimina</button>` : ''}</td></tr>`; };
    const th = '<tr><th>Cliente e documento</th><th>Presentato il</th><th>Scadenza</th><th class="num">Valore documento</th><th class="num">Anticipato</th><th></th></tr>';
    const perCli = {}; ap.forEach(a => { const k = norm(a.cliente) || a.cliente; (perCli[k] = perCli[k] || { n: a.cliente, v: 0 }).v += a.ant; });
    const top = Object.values(perCli).sort((p, q) => q.v - p.v).slice(0, 4);
    const base = x.righe || x.unico, nAp = ap.length + dc.length;
    const ric = !ap.length ? (dc.length ? 'Gli altri documenti sono già incassati: chiudili per allineare il promemoria.' : x.util > 0.5 ? `L'utilizzo è ${eur2(x.util)} ma non ci sono documenti inseriti: usa «Registra anticipo».` : 'Nessun documento aperto.')
      : !base ? 'Questa linea non ha un conto collegato in contabilità: il confronto con l\'utilizzo non è possibile.'
      : Math.abs(x.detDiff) <= SOGLIA_SCARTO ? `<span class="good">Il dettaglio torna con l'utilizzo (${eur2(x.util)}).</span>`
      : `<span class="warn">Utilizzo ${eur2(x.util)}, dettaglio ${eur2(x.detAnt)}: ${x.detDiff > 0 ? 'mancano documenti per ' + eur2(x.detDiff) : 'il dettaglio supera l\'utilizzo di ' + eur2(-x.detDiff)}.</span>`;
    return `<details class="piano" ${nAp || S._open === 'ant-' + x.banca + x.linea ? 'open' : ''} ontoggle="UI.toggle('ant-${x.banca}${x.linea}',this.open)"><summary><span class="nm">${esc(x.banca)} · ${esc(x.etichetta)}: documenti presentati</span>${nAp ? `<span class="small nowrap">${ap.length} ${ap.length === 1 ? 'aperto' : 'aperti'}${dc.length ? ` · <span class="warn">${dc.length} da chiudere</span>` : ''}</span><span class="nowrap right"><b>${eur2(x.detAnt)}</b> anticipati</span>` : `<span class="small muted nowrap">${ch.length ? 'nessun documento aperto' : 'nessun documento inserito'}</span>`}</summary><div class="body">
      ${dc.length ? `<div class="alert" style="margin:0 0 10px"><b>${dc.length} ${dc.length === 1 ? 'documento già incassato' : 'documenti già incassati'}, da chiudere</b>: il cliente ha pagato e su ${esc(x.banca)} il pagamento scarica l'anticipo. Non contano più nel confronto con l'utilizzo.
        <div class="scroll"><table class="resp">${th}${dc.map(a => riga(a, true)).join('')}</table></div>
        <div style="margin-top:8px"><button class="btn sm primary" onclick="UI.chiediChiudiTutti('${x.banca}','${x.linea}')">Chiudi ${dc.length === 1 ? 'questo documento' : 'questi ' + dc.length + ' documenti'}</button></div></div>` : ''}
      ${ap.length ? `<div class="scroll"><table class="resp">${th}${ap.map(a => riga(a, false)).join('')}<tr class="tot"><td>Totale aperti<span class="d2">${ap.length} ${ap.length === 1 ? 'documento' : 'documenti'}</span></td><td></td><td></td><td class="num">${eur2(x.detDoc)}</td><td class="num">${eur2(x.detAnt)}<span class="d2">${pct(x.detAnt, x.detDoc)} del valore</span></td><td></td></tr></table></div>` : ''}
      <div class="small" style="margin:8px 0">${ric}${ap.length && x.accordato != null ? ` · accordato ${eur(x.accordato)}, ${x.accordato - x.detAnt >= 0 ? 'resta ' + eur(x.accordato - x.detAnt) : 'sforato di ' + eur(x.detAnt - x.accordato)} sul dettaglio` : ''}</div>
      ${ap.length > 1 && x.detAnt > 0.5 ? `<div class="small muted" style="margin-bottom:8px">Concentrazione sui debitori: ${top.map(t => `${esc(t.n)} ${pct(t.v, x.detAnt)} (${eur(t.v)})`).join(' · ')}</div>` : ''}
      <button class="btn sm" onclick="UI.nuovoAnticipo('${x.banca}','${x.linea}')">+ Registra anticipo su questa linea</button>
      ${ch.length ? `<details style="margin-top:10px"><summary class="small muted" style="cursor:pointer">Chiusi (${ch.length})</summary><div class="scroll"><table class="resp">${th}${ch.slice(0, 50).map(a => riga(a, false)).join('')}</table></div>${ch.length > 50 ? '<div class="small muted">Mostrati gli ultimi 50.</div>' : ''}</details>` : ''}</div></details>`;
  };
  const rigaLinea = x => `<tr><td>${esc(x.banca)} · <b>${esc(x.etichetta)}</b>${fonte(x)}<span class="d2">${x.conti.map(esc).join(' · ')}${x.linea === 'sbf' && x.presentati > 0.5 ? ' · effetti presentati ' + eur(x.presentati) : ''}</span>${detSint(x)}</td>
    <td class="num"><b>${eur(x.util)}</b></td><td class="num">${x.gruppo ? '<span class="d2">nel plafond comune</span>' : inFido(x.banca, x.linea, 'accordato', x.accordato)}</td><td class="num ${x.disp != null && x.disp < -0.5 ? 'bad' : ''}">${x.disp != null ? eur(x.disp) : '–'}</td><td>${x.perc == null ? '' : x.perc + '%' + barra(x.perc)}</td><td class="num">${inFido(x.banca, x.linea, 'tasso', x.tasso, 62)}</td></tr>`;
  const rigaGruppo = g => { const ok = g.accordato != null, tot = ok ? g.accordato : Math.max(g.util, 1);
    const seg = g.parti.map((p, i) => p.util > 0.5 ? `<i class="s${i}" style="width:${Math.min(100, 100 * p.util / tot).toFixed(1)}%" title="${esc(p.etichetta)} ${eur(p.util)}"></i>` : '').join('');
    return `<tr class="grp"><td>${esc(g.banca)} · <b>${esc(g.etichetta)}</b><span class="d2">un solo affidamento per ${g.parti.map(p => esc(p.etichetta)).join(', ')}: si ripartisce come serve</span><div class="rip">${seg}</div><span class="d2">${g.parti.map((p, i) => `<span class="sq s${i}"></span>${esc(p.etichetta)} ${eur(p.util)}`).join(' · ')}${ok ? ` · <span class="sq s3"></span>libero ${eur(Math.max(0, g.disp))}` : ''}</span></td>
      <td class="num"><b>${eur(g.util)}</b></td><td class="num">${inFido(g.banca, g.linea, 'accordato', g.accordato)}</td><td class="num ${g.disp != null && g.disp < -0.5 ? 'bad' : ''}">${g.disp != null ? eur(g.disp) : '–'}</td><td>${g.perc == null ? '<span class="d2">inserisci il plafond</span>' : g.perc + '%' + barra(g.perc)}</td><td></td></tr>`; };
  const righeTab = L.map((x, i) => { const g = K.gruppi.find(q => q.banca === x.banca && q.parti.some(p => p.linea === x.linea)), nx = L[i + 1], ultimo = g && !(nx && nx.banca === x.banca && g.parti.some(p => p.linea === nx.linea)); return rigaLinea(x) + (ultimo ? rigaGruppo(g) : ''); }).join('');
  const tab = `<div class="scroll"><table class="resp"><tr><th>Linea</th><th class="num">Utilizzato</th><th class="num">Accordato</th><th class="num">Disponibile</th><th>Utilizzo</th><th class="num">Tasso %</th></tr>
  ${righeTab}
  <tr class="tot"><td>Totale anticipi <span class="d2">l'SBF presentato non è un debito: non è nell'utilizzato, ma occupa il plafond di Cassa Padana</span></td><td class="num">${eur(K.utilizzo)}</td><td class="num">${K.accordato ? eur(K.accordato) : '–'}</td><td class="num">${K.accordato ? eur(K.disponibile) : '–'}</td><td></td><td></td></tr></table></div>`;
  const cpBanca = L.filter(x => x.fonte === 'banca' && x.banca === 'Cassa Padana'), cpU = sum(cpBanca, x => x.util), cpN = sum(cpBanca, x => x.nts);
  const avvisi = K.gruppi.flatMap(g => g.avvisi.map(a => `<li><b>${esc(g.banca)} · ${esc(g.etichetta)}</b>: ${a}</li>`)).join('') + L.flatMap(x => x.avvisi.map(a => `<li><b>${esc(x.banca)} · ${esc(x.etichetta)}</b>: ${a}</li>`)).join('')
    + (cpBanca.length > 1 && Math.abs(cpU - cpN) > SOGLIA_SCARTO ? `<li><b>Cassa Padana · Italia ed estero insieme</b>: banca ${eur2(cpU)}, NTS ${eur2(cpN)}, differenza ${eur2(Math.abs(cpU - cpN))}: ${cpU > cpN ? 'il debito vero verso la banca è più alto di quello in contabilità' : 'in contabilità il debito è più alto di quello vero'}.</li>` : '');
  const movHtml = x => !x.mov.length ? '' : `<details class="piano"><summary><span class="nm">${esc(x.banca)} · ${esc(x.etichetta)}: ultimi movimenti dalla banca</span><span class="small nowrap">${x.mov.length}</span></summary><div class="body"><div class="scroll"><table class="resp"><tr><th>Data</th><th>Che cosa</th><th class="num">Utilizzo</th></tr>
    ${x.mov.map(m => { const l = leggiMovAnticipo(m); return `<tr><td class="nowrap">${fmtD(m.dataoperaz)}</td><td>${esc(l.testo)}</td><td class="num ${l.tipo === 'scarico' ? 'good' : ''}">${segn2(-Number(m.importo))}</td></tr>`; }).join('')}</table></div></div></details>`;
  const trHtml = x => `<details class="piano" ${x.tranche.aperte.some(a => a.scadenza && a.scadenza < OGGI) ? 'open' : ''}><summary><span class="nm">${esc(x.banca)} · ${esc(x.etichetta)}: tranche aperte, rimborso a ${K.giorniScad} giorni</span><span class="small nowrap">${x.tranche.aperte.length} tranche</span><span class="nowrap right"><b>${eur2(x.tranche.capitale)}</b></span></summary><div class="body"><div class="scroll"><table class="resp"><tr><th>Anticipo del</th><th class="num">Importo</th><th>Da rimborsare il</th><th>Stato</th></tr>
    ${x.tranche.aperte.map(a => { const gg = a.scadenza ? giorni(OGGI, a.scadenza) : null; return `<tr><td class="nowrap">${a.apertura ? 'saldo di apertura 2026' : fmtD(a.data)}</td><td class="num">${eur2(a.importo)}</td><td class="nowrap">${a.scadenza ? fmtD(a.scadenza) : '–'}</td><td>${gg == null ? '<span class="pill plain">da verificare</span>' : gg < 0 ? `<span class="pill bad">scaduta da ${-gg} giorni</span>` : gg <= 30 ? `<span class="pill warn">tra ${gg} giorni</span>` : `<span class="pill plain">tra ${gg} giorni</span>`}</td></tr>`; }).join('')}</table></div>
    <div class="small muted" style="margin-top:6px">Ricostruite dalla prima nota: ogni anticipo è chiuso dal rimborso di pari importo (più gli interessi) registrato dopo circa ${K.giorniScad} giorni. La data di rimborso è anticipo + ${K.giorniScad} giorni: conferma sul portale Credem.</div></div></details>`;
  // Credem: quanto serve in conto e quando (120 giorni tassativi) + riscontro tra clienti anticipati e bonifici ricevuti
  const credemHtml = () => {
    const cp = K.credem; if (!cp) return '';
    const x = cp.x, ap = x.detAperti, gg = K.giorniScad, manca30 = cp.manca30;
    const pill = r => r.gg < 0 ? `<span class="pill bad">scaduta da ${-r.gg} giorni</span>` : r.gg <= 15 ? `<span class="pill warn">tra ${r.gg} giorni</span>` : `<span class="pill plain">tra ${r.gg} giorni</span>`;
    const righe = cp.righe.map(r => `<tr><td class="nowrap">${fmtD(r.scadenza)}<span class="d2">anticipo del ${fmtD(r.data)}</span><span class="d2">${pill(r)}</span></td><td class="num">${eur2(r.importo)}</td><td class="num">${cp.tasso != null ? eur2(r.interessi) : '–'}</td>${r.cum == null ? '<td class="num muted" colspan="2">già scaduta: da verificare sul portale</td>' : `<td class="num"><b>${eur2(r.cum)}</b></td><td class="num ${r.manca > 0.5 ? 'bad' : 'good'}"><b>${r.manca > 0.5 ? eur2(r.manca) : 'coperto'}</b></td>`}</tr>`).join('');
    const ordine = ap.slice().sort((a, b) => String(a.scadenza || '9999').localeCompare(String(b.scadenza || '9999')));
    const pa = ap.filter(a => a.pag && a.pag.pagata), altra = pa.filter(a => a.pag.banca && a.pag.banca !== 'Credem'), att = ap.filter(a => a.pag && a.pag.pagata === false), nd = ap.filter(a => !a.pag || a.pag.pagata == null);
    const ris = ordine.map(a => { const p = a.pag || {}, cls = p.pagata ? (p.banca && p.banca !== 'Credem' ? 'warn' : 'good') : p.scaduta ? 'warn' : 'muted';
      return `<tr><td>${esc(a.cliente)}<span class="d2">${esc(a.documento || '')}</span></td><td class="num">${eur2(a.ant)}</td><td class="nowrap">${a.scadenza ? fmtD(a.scadenza) : '–'}</td><td><span class="${cls}">${esc(p.testo || '')}</span>${p.pagata && p.banca && p.banca !== 'Credem' ? '<span class="d2 warn">non è arrivato su Credem</span>' : ''}</td></tr>`; }).join('');
    return `<details class="piano" ${cp.urgente || cp.scadute.length ? 'open' : ''}><summary><span class="nm">Credem · quanto serve in conto, a ${gg} giorni</span><span class="small nowrap">${cp.righe.length} scadenze</span><span class="nowrap right">${manca30 > 0.5 ? `<b class="bad">mancano ${eur2(manca30)}</b>` : '<b class="good">coperto</b>'} <span class="small muted">entro 30 giorni</span></span></summary><div class="body">
      <div class="small muted" style="margin-bottom:10px">Credem tiene ogni anticipo aperto per ${gg} giorni tassativi, anche se il cliente paga prima: alla scadenza addebita sul c/c capitale e interessi, e sul conto deve esserci la somma. Per questo il bonifico del cliente non basta a «chiudere» l'anticipo.</div>
      <div class="row4" style="margin-bottom:10px">${kpiBox('C/c Credem oggi', eur(cp.saldo), cp.fido != null ? 'fido di cassa ' + eur(cp.fido) : 'fido non inserito', cp.saldo < -0.5 ? 'bad' : '')}${kpiBox('Da rimborsare entro 30 giorni', eur(cp.tot30), cp.prossime.length + (cp.prossime.length === 1 ? ' scadenza' : ' scadenze') + ' · capitale' + (cp.tasso != null ? ' + interessi stimati' : ''))}${kpiBox('Già scaduto in prima nota', eur(cp.totScadute), cp.scadute.length ? 'rimborso non registrato: verifica sul portale (non è nel calcolo qui sotto)' : 'nessuna scadenza superata', cp.scadute.length ? 'bad' : 'good')}${kpiBox('Da portare in conto', manca30 > 0.5 ? eur(manca30) : 'nulla', manca30 > 0.5 ? 'per coprire quanto scade entro 30 giorni' + (cp.scadute.length ? ` · con lo scaduto ${eur(cp.r30.mancaConScadute)}` : '') : 'il saldo di oggi copre i prossimi 30 giorni', manca30 > 0.5 ? 'bad' : 'good')}</div>
      ${cp.righe.length ? `<div class="scroll"><table class="resp"><tr><th>Rimborso il</th><th class="num">Capitale</th><th class="num">Interessi stimati</th><th class="num">Da avere in conto (cumulato)</th><th class="num">Manca rispetto a oggi</th></tr>${righe}</table></div>` : '<div class="small muted">Nessuna tranche con data di scadenza.</div>'}
      <div class="small muted" style="margin:6px 0 10px">Calcolo prudente: confronta con il saldo di oggi e non conta gli incassi che arriveranno prima della scadenza. Le scadenze si ricavano dalle tranche in prima nota (anticipo + ${gg} giorni), non dai documenti inseriti. ${cp.tasso != null ? `Interessi stimati: capitale × ${String(cp.tasso).replace('.', ',')}% × ${gg}/360.` : 'Interessi non stimati: manca il tasso della riga Credem nella tabella.'}${cp.senzaData.length ? ` Non comprende il saldo di apertura di ${eur2(cp.totSenzaData)}, senza data di scadenza.` : ''}</div>
      ${ap.length ? `<details style="margin-top:6px"><summary class="small" style="cursor:pointer"><b>Riscontro con i bonifici dei clienti</b> · ${ap.length} ${ap.length === 1 ? 'cliente anticipato' : 'clienti anticipati'}: ${pa.length} già ${pa.length === 1 ? 'pagato' : 'pagati'}${altra.length ? ` (<span class="warn">${altra.length} su un'altra banca</span>)` : ''}, ${att.length} in attesa${nd.length ? `, ${nd.length} non verificabil${nd.length === 1 ? 'e' : 'i'}` : ''}</summary>
        <div class="small muted" style="margin:6px 0">Ogni tanto Credem controlla che i bonifici ricevuti corrispondano ai clienti anticipati. Qui si vede, per ogni documento presentato, se il cliente ha già pagato e su quale banca. Il bonifico di un cliente anticipato deve arrivare sul conto Credem.</div>
        <div class="scroll"><table class="resp"><tr><th>Cliente e documento</th><th class="num">Anticipato</th><th>Scade il</th><th>Pagamento del cliente</th></tr>${ris}</table></div></details>` : '<div class="small muted">Nessun documento presentato inserito: il riscontro con i bonifici si fa sui documenti del promemoria («Registra anticipo»).</div>'}
    </div></details>`;
  };
  // incassi attesi già anticipati a Cassa Padana: solo un'informazione, nessun numero cambia
  const cpAnt30 = (() => { const fine = addDays(OGGI, 30), pc = partiteC(); let t = 0, n = 0;
    L.filter(x => x.banca === 'Cassa Padana').flatMap(x => x.detEff).filter(a => a.chiave_partita).forEach(a => { if (pc.some(q => q.chiave === a.chiave_partita && q.attesa >= OGGI && q.attesa <= fine)) { t += a.ant; n++; } });
    return { t, n }; })();
  return `<div class="row4" style="margin-bottom:12px">${kpiBox('Anticipi nella PFN', eur(pos.s.anticipi), pos.diversa && Math.abs(pos.s.anticipi - pos.c.anticipi) > 0.5 ? 'contabile NTS ' + eur(pos.c.anticipi) : 'saldi contabili al ' + fmtD(D.stato.ultima_registrazione))}${kpiBox('Castelletti accordati', K.accordato ? eur(K.accordato) : '–', K.accordato ? 'inseriti in Fiammetta' : 'da inserire nella tabella')}${kpiBox('Disponibile', K.accordato ? eur(K.disponibile) : '–', K.accordato ? pc1(K.utilizzoAcc, K.accordato) + '% utilizzato' : 'serve l\'accordato di ogni linea')}${kpiBox('Da verificare', K.nAvvisi ? K.nAvvisi + (K.nAvvisi === 1 ? ' punto' : ' punti') : 'nulla', K.nAvvisi ? 'vedi sotto la tabella' : 'saldi e tranche coerenti', K.nAvvisi ? 'warn' : 'good')}</div>
  ${tab}
  ${avvisi ? `<div class="alert"><b>Da controllare</b><ul style="margin:6px 0 0 18px;padding:0">${avvisi}</ul></div>` : ''}
  ${K.gruppi.some(g => g.banca === 'Cassa Padana') ? `<div class="small muted" style="margin:8px 0">Cassa Padana ha un solo affidamento per gli anticipi, ripartibile a scelta tra SBF/RiBa, fatture Italia e fatture estero: quando il cliente paga l'anticipo si scarica. «Libero» è quanto si può ancora presentare, su qualsiasi delle tre linee.${cpAnt30.t > 0.5 ? ` Tra gli incassi attesi nei prossimi 30 giorni ci sono ${eur(cpAnt30.t)} di fatture già anticipate (${cpAnt30.n}): quando il cliente paga l'incasso scarica l'anticipo e non porta liquidità nuova, ma gli «incassi attesi» di Oggi li contano per intero.` : ''}</div>` : ''}
  ${credemHtml()}
  <div class="head" style="margin:18px 0 6px"><h3 style="margin:0">Documenti anticipati</h3><button class="btn sm primary" onclick="UI.nuovoAnticipo()">+ Registra anticipo</button></div>
  <div class="memo"><b>Promemoria interno.</b> I documenti inseriti qui non movimentano niente: non cambiano saldi, liquidità, PFN, incassi attesi né scadenziario. Servono solo a sapere che cosa è stato anticipato e a confrontarlo con la banca.</div>
  <div class="small muted" style="margin-bottom:8px">La banca non dice quali fatture o RiBa compongono l'utilizzo: si inseriscono qui, una riga per documento, con il valore del documento e l'importo davvero anticipato (può essere inferiore al documento, secondo lo spazio libero nel castelletto o la concentrazione sul debitore). Il totale si confronta con l'utilizzo. Il pagamento del cliente si controlla da solo: su Cassa Padana, quando il cliente paga, il documento va chiuso; su Credem resta aperto fino ai 120 giorni.</div>
  ${L.map(detHtml).join('')}
  <h3 style="margin:18px 0 6px">Dettaglio</h3>
  ${tr.map(trHtml).join('')}${L.map(movHtml).join('')}${!tr.length && !L.some(x => x.mov.length) ? '<div class="muted small">Nessun dettaglio disponibile.</div>' : ''}
  <div class="small muted" style="margin-top:8px">Cassa Padana: il saldo degli anticipi Italia ed estero è quello dichiarato dalla banca nel file CBI (si aggiorna da solo a ogni importazione) e sostituisce il saldo NTS nella PFN «stimata»; i movimenti si registrano in NTS e quando arrivano il saldo NTS si allinea. Credem non è nel file della banca: l'utilizzato è il capitale delle tranche, ricostruito dalla prima nota (la PFN usa il saldo NTS). SBF: il saldo è quello contabile del c/incassi; gli anticipi RiBa accreditati dalla banca e non ancora registrati sono segnalati qui sopra. L'accordato di ogni linea non è in NTS: si inserisce qui (o dal portale della banca). Documenti anticipati: inseriti a mano (la banca non li comunica); il totale degli aperti si confronta con l'utilizzo e le righe scadute, o già scaricate dalla banca (Cassa Padana, dalla fattura), sono segnalate qui sopra. Cassa Padana ha un solo plafond per gli anticipi (SBF, Italia, estero insieme): la riga «Anticipo promiscuo» somma le tre linee. Credem: i rimborsi a 120 giorni si ricavano dalle tranche in prima nota e mostrano quanto deve esserci sul c/c a ogni scadenza.</div>`;
}
function dettFinanziamenti() {
  const D = S.data;
  const chiave = t => { t = (t || '').toLowerCase(); return ['simest', 'padana', 'credem', 'sondrio', 'valsabbina', 'verona', 'emilia', 'bper', 'intesa', 'unicredit', 'bpm'].find(k => t.includes(k)) || null; };
  const gruppi = [], perChiave = {};
  const metti = (k, campo, v) => { const g = (k && perChiave[k]) || { conti: [], piani: [] }; if (k) perChiave[k] = g; if (!gruppi.includes(g)) gruppi.push(g); g[campo].push(v); };
  D.sp.filter(x => x.voce === 'SP.DEB_FINANZIAMENTI' && Math.abs(x.saldo) > 0.5).forEach(x => metti(chiave(x.descrizione), 'conti', x));
  D.piani.filter(p => (p.tipo === 'finanziamento' || p.tipo === 'simest') && p.stato === 'attivo').forEach(p => metti(chiave((p.controparte || '') + ' ' + p.nome), 'piani', { p, s: statoAder(p) }));
  const totDeb = sum(gruppi, g => -sum(g.conti, x => x.saldo)), totRes = sum(gruppi, g => sum(g.piani, x => x.s.residuo));
  return `<div class="scroll"><table class="resp"><tr><th>Finanziamento e piano</th><th class="num">Debito contabile<div class="small" style="font-weight:400;text-transform:none;letter-spacing:0">senza interessi</div></th><th class="num">Residuo da piano<div class="small" style="font-weight:400;text-transform:none;letter-spacing:0">con interessi</div></th><th class="num">Differenza</th></tr>
    ${gruppi.map(g => { const deb = -sum(g.conti, x => x.saldo), res = sum(g.piani, x => x.s.residuo);
      return `<tr><td>${g.conti.length ? g.conti.map(x => esc(x.descrizione)).join('<br>') : '<span class="muted">nessun conto contabile collegato</span>'}${g.piani.length ? `<span class="d2">${g.piani.map(({ p, s }) => `${esc(p.nome)} · ${s.pagate}/${s.tot} rate pagate · prossima ${s.prossima ? fmtD(s.prossima.scadenza) : '–'}`).join('<br>')}</span>` : '<span class="d2 warn">nessun piano di rimborso nello Scadenziario</span>'}</td>
      <td class="num">${g.conti.length ? eur(deb) : '–'}</td><td class="num">${g.piani.length ? eur(res) : '–'}</td><td class="num muted">${g.conti.length && g.piani.length ? segnato(res - deb) : ''}</td></tr>`; }).join('')}
    <tr class="tot"><td>Totale</td><td class="num">${eur(totDeb)}</td><td class="num">${eur(totRes)}</td><td class="num">${segnato(totRes - totDeb)}</td></tr></table></div>
    <div class="alert" style="margin-top:10px"><b>Il debito contabile non comprende gli interessi</b>: è il solo capitale ancora da rimborsare secondo NTS (gli interessi si registrano in contabilità quando vengono addebitati). Perciò anche la PFN, che usa il debito contabile, è al netto degli interessi futuri e maturati. Il residuo da piano comprende invece capitale e interessi di tutte le rate non pagate.</div>
    <div class="small muted" style="margin-top:6px">Una differenza (residuo da piano − debito contabile) positiva di qualche punto è normale, perché sono gli interessi; differenze grandi o negative vanno chieste a Michela. Le rate si segnano nello ${link('Scadenziario', 'scadenziario', 'piani')}.</div>`;
}
function dettSoci(pos) {
  const ps = S.data.piani.filter(p => p.tipo === 'soci');
  return `<div class="row4" style="margin-bottom:12px">${kpiBox('Finanziamento soci (contabile)', eur(pos.soci), 'conto soci c/finanziamento')}${ps.length ? kpiBox('Residuo da piano', eur(sum(ps, p => statoAder(p).residuo)), ps.length + ' piani') : ''}</div>
  ${ps.length ? ps.map(p => cardPiano(p)).join('') : `<div class="card"><p style="margin-top:0">Il piano di rientro del finanziamento soci non è ancora inserito (rimborso previsto da gennaio 2027). Quando è pronto si crea qui: le rate compariranno anche nello Scadenziario e nei prossimi 30 giorni.</p><button class="btn primary" onclick="UI.modal('piano','soci')">Crea il piano di rientro soci</button></div>`}`;
}
function pageBancheBase() {
  const D = S.data, pos = posizione(), c = pos.c, s = pos.s, P = D.P;
  const regData = D.stato.ultima_registrazione;
  const conti = [...D.banche].sort((a, b) => nomeBanca(a.descrizione).localeCompare(nomeBanca(b.descrizione)) || a.categoria.localeCompare(b.categoria));
  const banche = [...new Set(conti.map(x => nomeBanca(x.descrizione)))].filter(b => b !== 'Cassa contanti' && b !== 'Altro');
  const d = S.dett;
  const riga = (l, a, b, k, cls) => `<tr class="${cls || ''}${k ? ' clic' + (d === k ? ' on' : '') : ''}" ${k ? `onclick="UI.dett('${k}')" title="mostra il dettaglio"` : ''}><td>${l}${k ? ` <span class="frec">${d === k ? '▾' : '▸'}</span>` : ''}</td><td class="num">${eur(a)}</td>${pos.diversa ? `<td class="num">${eur(b)}</td>` : ''}</tr>`;
  const titoli = { fin: 'Finanziamenti e mutui', anticipi: 'Castelletti e anticipi (fatture, ordini, SBF)', scoperti: 'Scoperti di conto corrente e fidi di cassa', liquidita: 'Liquidità conto per conto', soci: 'Finanziamento soci' };
  const corpo = d === 'fin' ? dettFinanziamenti() : d === 'anticipi' ? dettAnticipi(pos) : d === 'scoperti' ? dettScoperti(pos) : d === 'liquidita' ? dettLiquidita(pos) : d === 'soci' ? dettSoci(pos) : '';
  return `<div class="head"><h2>Banche e posizione finanziaria</h2><span class="small muted">saldi contabili al ${fmtD(regData)} · stima al ${fmtD(pos.dataStima)}</span></div>
  <div class="stack">
    <div class="row2">
      <div class="card"><h3>Liquidità</h3><div class="kpi ${s.liquidita < (P.uscite_fisse_mese || 0) ? 'warn' : 'good'}">${eur(s.liquidita)}</div><div class="sub" style="margin-bottom:8px">${pos.diversa ? `stimata al ${fmtD(pos.dataStima)} · contabile al ${fmtD(regData)}: ${eur(c.liquidita)}` : 'saldi contabili al ' + fmtD(regData)}</div>
        <table>
          <tr class="clic${d === 'liquidita' ? ' on' : ''}" onclick="UI.dett('liquidita')" title="mostra il dettaglio conto per conto"><td>Saldo dei c/c in attivo <span class="frec">${d === 'liquidita' ? '▾' : '▸'}</span></td><td class="num">${eur(s.ccAttivi)}</td></tr>
          <tr><td>Accantonamenti</td><td class="num">${eur(s.acc)}</td></tr>
          <tr class="tot"><td>Liquidità bancaria</td><td class="num">${eur(s.liqBanca)}</td></tr>
          <tr><td>Cassa contanti</td><td class="num">${eur(s.cassa)}</td></tr>
          ${Math.abs(pos.senzaConto) > 0.5 ? `<tr><td>Incassi segnati in Fiammetta senza banca</td><td class="num">${segnato(pos.senzaConto)}</td></tr>` : ''}
          <tr class="tot"><td>Liquidità totale</td><td class="num">${eur(s.liquidita)}</td></tr>
          <tr class="memo"><td>Non conteggiati: effetti SBF presentati, in attesa di accredito</td><td class="num">${eur(s.sbfPresentati)}</td></tr>
        </table>
        <div class="small muted" style="margin-top:6px">Gli effetti SBF diventano liquidità solo quando la banca li accredita o se vengono anticipati. La carta di credito aziendale è un conto di passaggio e non è liquidità. Per Cassa Padana il conto c/incassi è sommato al c/c (conto unico).</div></div>
      <div class="card"><h3>PFN bancaria</h3><div class="kpi">${eur(pos.pfnStima)}</div><div class="sub" style="margin-bottom:8px">clicca una voce per vederne il dettaglio</div>
        <table><tr><th></th><th class="num">${pos.diversa ? 'Contabile' : ''}</th>${pos.diversa ? '<th class="num">Stimata</th>' : ''}</tr>
          ${riga('Finanziamenti e mutui <span class="small muted">(debito contabile, senza interessi)</span>', pos.fin, pos.fin, 'fin')}${riga('Anticipi (castelletto e SBF anticipati)', c.anticipi, s.anticipi, 'anticipi')}${riga('Scoperti di conto corrente', c.scoperti, s.scoperti, 'scoperti')}${riga('− Liquidità totale', -c.liquidita, -s.liquidita, 'liquidita')}
          ${riga('PFN bancaria', pos.pfn, pos.pfnStima, null, 'tot')}${riga('Finanziamento soci', pos.soci, pos.soci, 'soci')}${riga('PFN totale', pos.pfnTot, pos.pfnTotStima, null, 'tot')}</table></div>
    </div>
    ${d ? `<div class="card dett" id="dett"><div class="head" style="margin-bottom:8px"><h3 style="margin:0">${titoli[d]}</h3><button class="btn sm" onclick="UI.dett(null)">chiudi ✕</button></div>${corpo}</div>` : ''}
    <div class="card"><h3>Conti bancari e cassa · saldi contabili</h3><div class="scroll"><table class="resp"><tr><th>Conto</th><th>Banca</th><th>Tipo</th><th>Registrato fino al</th><th class="num">Saldo</th></tr>${conti.map(x => { const un = (D.uniti || []).find(u => Number(u.conto_unito) === Number(x.conto)), cc = un && D.banche.find(b => Number(b.conto) === Number(un.conto_cc)); return `<tr><td>${esc(x.descrizione)}${cc ? `<span class="d2">sommato al c/c «${esc(cc.descrizione)}»</span>` : ''}</td><td>${esc(nomeBanca(x.descrizione))}</td><td><span class="pill plain">${tipoBanca[x.categoria] || x.categoria}</span></td><td class="nowrap ${x.ultima_registrazione && giorni(x.ultima_registrazione, regData) > 20 ? 'warn' : ''}">${fmtD(x.ultima_registrazione)}</td><td class="num ${x.saldo < -0.5 ? 'bad' : x.saldo > 0.5 ? 'good' : 'muted'}">${eur2(x.saldo)}</td></tr>`; }).join('')}</table></div><div class="small muted" style="margin-top:6px">Ogni saldo è aggiornato fino all'ultima registrazione in prima nota di quel conto (colonna «Registrato fino al»; in arancione se resta indietro di oltre 20 giorni rispetto alla contabilità). Segno contabile: positivo = disponibilità, negativo = debito verso la banca.</div></div>
    <div class="card"><h3>Saldi dal portale banca (inserimento manuale)</h3>
      <form class="row" onsubmit="event.preventDefault();UI.salvaSaldo(this)">
        <div class="field"><label>Data</label><input name="data" type="date" value="${OGGI}" required></div>
        <div class="field"><label>Banca</label><select name="banca">${banche.map(b => `<option>${esc(b)}</option>`).join('')}<option>Altra</option></select></div>
        <div class="field"><label>Saldo c/c</label><input name="saldo_cc" inputmode="decimal" placeholder="es. -12500,00"></div>
        <div class="field"><label>Anticipi utilizzati</label><input name="anticipi_utilizzati" inputmode="decimal"></div>
        <div class="field"><label>Accordato anticipi</label><input name="accordato_anticipi" inputmode="decimal"></div>
        <div class="field"><label>Fido c/c</label><input name="fido_cc" inputmode="decimal"></div>
        <div class="field" style="flex:2 1 200px"><label>Note</label><input name="note"></div>
        <div class="field" style="flex:0 0 auto"><button class="btn primary">Salva</button></div></form>
      ${D.saldi.length ? `<div class="scroll"><table class="resp"><tr><th>Data</th><th>Banca</th><th class="num">Saldo c/c</th><th class="num">Anticipi</th><th class="num">Accordato</th><th class="num">Fido c/c</th><th>Note</th><th></th></tr>${D.saldi.map(x => `<tr><td class="nowrap">${fmtD(x.data)}</td><td>${esc(x.banca)}</td><td class="num">${eur2(x.saldo_cc)}</td><td class="num">${eur(x.anticipi_utilizzati)}</td><td class="num">${eur(x.accordato_anticipi)}</td><td class="num">${eur(x.fido_cc)}</td><td class="small">${esc(x.note || '')}<span class="d2">${esc(x.inserito_da || '')}</span></td><td class="right">${puoElim() ? `<button class="btn sm ghost" onclick="UI.chiediEliminaSaldo(${x.id})">elimina</button>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="muted small">Nessun saldo inserito. I saldi del portale servono per confrontare la contabilità con la banca.</div>'}</div>
  </div>`;
}

// ---------- Stato dei dati ----------
function pageStato() {
  const D = S.data, pos = posizione(), nuovi = D.nuovi || [];
  const daConf = D.rate.filter(r => r.stato_effettivo === 'da_confermare' && r.stato_piano === 'attivo');
  const vecchie = D.proforme.filter(p => p.stato === 'verifica'), daAbb = D.scad.filter(s => s.daAbbinare);
  const bb = bancheCC(pos), senzaFido = bb.filter(x => x.fido == null), senzaTasso = bb.filter(x => x.tasso == null && (x.fido || x.scoperto > 0.5));
  const ctr = controlliBanca(pos), cast = castelletti(pos), DA = DOC().ok ? docAvvisi() : null;
  const voce = (ok, testo, n, dove) => `<li><span>${ok ? '<span class="pill good">ok</span>' : '<span class="pill warn">da fare</span>'} ${testo}</span><b>${n}${dove ? ' · ' + dove : ''}</b></li>`;
  return `<div class="head"><h2>Stato dei dati</h2><button class="btn" onclick="UI.reload()">Aggiorna adesso</button></div>
  <div class="stack"><div class="row2">
    <div class="card"><h3>Dal gestionale NTS</h3><ul class="list">
      <li><span>Ultimo invio notturno</span><b>${fmtDT(D.stato.ultimo_invio)}</b></li>
      <li><span>Questa pagina ha letto i dati</span><b>${fmtDT(new Date(S.loadedAt).toISOString())} · si aggiorna da sola (ogni 2 minuti e al ritorno sulla scheda)</b></li>
      <li><span>Ultima registrazione in prima nota</span><b>${fmtD(D.stato.ultima_registrazione)}</b></li>
      <li><span>Righe di prima nota copiate</span><b>${n0.format(D.stato.righe_prinot || 0)}</b></li>
      <li><span>Ultimo movimento bancario importato</span><b>${fmtD(pos.ultimoMov)}</b></li>
      <li><span>Dati letti in Fiammetta</span><b>${fmtDT(new Date(S.loadedAt).toISOString())}</b></li></ul>
      <div class="small muted" style="margin-top:8px">Il gestionale invia i dati ogni notte alle 3. «Aggiorna» rilegge i dati già arrivati, non interroga NTS.</div></div>
    <div class="card"><h3>Da sistemare</h3><ul class="list">
      ${voce(!daConf.length, 'Rate scadute senza esito', daConf.length, link('Scadenziario', 'scadenziario', 'conferma'))}
      ${voce(!nuovi.length, 'Movimenti in banca da registrare in NTS', nuovi.length + (nuovi.length ? ` (${nuovi.filter(m => m.abb).length} riconosciuti)` : ''), link('vedi', 'partite', 'banca'))}
      ${voce(!daAbb.length, 'Pagamenti e incassi da abbinare alle fatture in NTS', daAbb.length + (daAbb.some(x => x.accontoPer) ? ` (${daAbb.filter(x => x.accontoPer).length} hanno già la fattura dello stesso importo: ${daAbb.filter(x => x.accontoPer).map(x => (x.controparte || x.conto) + ' ft ' + x.accontoPer.numdoc).join(', ')})` : ''), link('vedi', 'partite', 'pagamenti:tutto'))}
      ${voce(!vecchie.length, 'Proforme senza collegamento sicuro, da verificare', vecchie.length, link('vedi', 'partite', 'incassi:proforme'))}
      ${voce(!D.movimenti.length, 'Segnati in Fiammetta in attesa di NTS', D.movimenti.length, link('vedi', 'partite', 'attesa'))}
      ${voce(!(D.docF24 || []).some(d => d.stato === 'da_inserire'), 'F24 caricati in PDF, di cui inserire scadenza e importo', (D.docF24 || []).filter(d => d.stato === 'da_inserire').length, link('Scadenziario', 'scadenziario', 'piani'))}
      ${voce(!cast.nAvvisi, 'Castelletti: saldi, tranche e documenti anticipati da verificare', cast.nAvvisi, link('vedi', 'banche', 'anticipi'))}
      ${DA ? voce(!DA.rit.length && !DA.presto.length, 'Documenti di controllo da caricare' + (DA.rit.length ? ` (${DA.rit.length} in ritardo)` : ''), DA.rit.length + DA.presto.length, link('Documenti', 'documenti')) : ''}
      ${DA ? voce(!DA.dati.length, 'Documenti caricati con dati da inserire (Centrale Rischi)', DA.dati.length, link('Documenti', 'documenti')) : ''}
      ${voce(!senzaFido.length && !senzaTasso.length, 'Fidi e tassi da inserire', [senzaFido.length ? senzaFido.map(x => x.banca).join(', ') + ' (fido)' : '', senzaTasso.length ? senzaTasso.map(x => x.banca).join(', ') + ' (tasso)' : ''].filter(Boolean).join(' · ') || '0', link('Banche', 'banche', 'scoperti'))}
      ${voce(!ctr.ritardi.length, 'Conti uniti al c/c registrati in ritardo', ctr.ritardi.map(x => `${esc(x.u.descrizione)} fermo al ${fmtD(x.u.ultima_registrazione)}`).join(' · ') || '0', link('Banche', 'banche', 'liquidita'))}
      ${voce(!ctr.scarti.length, 'Saldo c/c diverso da quello della banca', ctr.scarti.map(x => `${esc(x.banca)} ${eur(Math.abs(x.r.ctrl.scarto))}`).join(' · ') || '0', link('Banche', 'banche', 'scoperti'))}
      ${voce(!D.stato.conti_da_mappare, 'Conti da classificare nella mappa', D.stato.conti_da_mappare || 0, link('Impostazioni', 'impostazioni'))}</ul></div>
  </div>
  <div class="card"><h3>Banche: fin dove arrivano i dati</h3><div class="scroll"><table class="resp"><tr><th>Banca</th><th>Registrazioni fino al</th><th>Movimenti fino al</th><th class="num">Movimenti da registrare</th><th class="num">Riconosciuti</th></tr>
    ${(D.stimaBanca || []).map(b => { const m = nuovi.filter(x => x.codice_banca === b.codice), vecchio = b.ultimo_movimento && giorni(b.ultimo_movimento, OGGI) > 3;
      const sb = b.saldo_banca != null ? `<span class="d2">c/c in banca ${eur(b.saldo_banca)} al ${fmtD(b.data_saldo_banca)}</span>` : '';
      return `<tr><td>${esc(nomeBanca(b.banca))}<span class="d2">${esc(b.sottoconto_descr || '')}</span>${sb}</td><td class="nowrap">${fmtD(b.ultima_registrazione)}</td><td class="nowrap ${vecchio ? 'warn' : 'good'}">${fmtD(b.ultimo_movimento)}${vecchio ? ' · ' + giorni(b.ultimo_movimento, OGGI) + ' giorni fa' : ''}</td><td class="num">${m.length}</td><td class="num">${m.filter(x => x.abb).length}</td></tr>`; }).join('')}</table></div>
    <div class="small muted" style="margin-top:6px">Per avere Fiammetta aggiornata ogni giorno basta importare in NTS i movimenti bancari (file CBI) di tutte le banche: non serve registrarli in prima nota. In arancione le banche con l'ultimo movimento più vecchio di 3 giorni.</div></div>
  </div>`;
}

// ---------- Impostazioni ----------
function pageImpostazioni() {
  const D = S.data;
  const par = D.par.map(p => `<tr><td style="overflow-wrap:anywhere"><b>${esc(p.chiave)}</b><div class="small muted">${esc(p.descrizione || '')}</div></td><td class="num" style="width:104px"><input class="search" style="width:96px;text-align:right" value="${esc(String(p.valore))}" onchange="UI.parametro('${esc(p.chiave)}',this.value)"></td></tr>`).join('');
  const nomeCliente = conto => { const s = D.scad.find(x => x.conto === conto); return s ? s.controparte : (S.clienti && (S.clienti.find(c => c.conto === conto) || {}).descrizione) || ('conto ' + conto); };
  const regole = D.regole.map(r => `<tr><td>${esc(nomeCliente(r.conto))}<span class="d2">conto ${r.conto}${r.note ? ' · ' + esc(r.note) : ''}</span></td><td><span style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap"><select class="btn sm" onchange="UI.regola(${r.conto},'base',this.value)"><option value="documento" ${r.base === 'documento' ? 'selected' : ''}>data fattura</option><option value="scadenza" ${r.base === 'scadenza' ? 'selected' : ''}>scadenza NTS</option></select> + <input class="search" style="width:70px;text-align:right" value="${r.giorni}" onchange="UI.regola(${r.conto},'giorni',this.value)"> gg</span></td><td class="right"><button class="btn sm ghost" onclick="UI.eliminaRegola(${r.conto})">elimina</button></td></tr>`).join('');
  let mappa = '<div class="muted small">Carico la mappa…</div>';
  if (S.mappa) {
    const q = S.cercaConto.toLowerCase();
    let rows = S.mappa.conti.filter(c => (!S.soloMov || S.mappa.mov.has(c.conto)) && (!q || String(c.conto).includes(q) || (c.descrizione || '').toLowerCase().includes(q) || (S.mappa.m[c.conto] || '').toLowerCase().includes(q)));
    const nonMappati = rows.filter(c => !S.mappa.m[c.conto]); rows = [...nonMappati, ...rows.filter(c => S.mappa.m[c.conto])].slice(0, 400);
    const opts = v => `<option value="">— non classificato —</option>` + S.mappa.voci.map(x => `<option value="${x.codice}" ${v === x.codice ? 'selected' : ''}>${x.codice} · ${esc(x.descrizione)}</option>`).join('');
    mappa = `<div class="row" style="margin-bottom:8px"><input class="search" placeholder="cerca conto o descrizione" value="${esc(S.cercaConto)}" oninput="UI.cerca(this.value)"><label class="small"><input type="checkbox" ${S.soloMov ? 'checked' : ''} onchange="UI.soloMov(this.checked)"> solo conti con movimenti</label><span class="small muted">${nonMappati.length ? `<b class="warn">${nonMappati.length} da classificare</b> · ` : ''}${rows.length} conti mostrati</span></div>
    <div class="scroll" style="max-height:60vh"><table class="resp"><tr><th>Conto</th><th>Descrizione</th><th class="num">Saldo</th><th>Voce di riclassificazione</th><th>Aggiornato</th></tr>${rows.map(c => `<tr><td class="nowrap">${c.conto}</td><td>${esc(c.descrizione)}<div class="small muted">mastro ${c.mastro || ''}</div></td><td class="num">${S.mappa.saldo[c.conto] != null ? eur(S.mappa.saldo[c.conto]) : ''}</td><td><select class="search" onchange="UI.mappaConto(${c.conto},this.value)">${opts(S.mappa.m[c.conto])}</select></td><td class="small muted">${esc(S.mappa.da[c.conto] || '')}</td></tr>`).join('')}</table></div>`;
  } else if (!S._mappaLoading) { S._mappaLoading = true; loadMappa().then(() => { S._mappaLoading = false; S._keepScroll = true; render(); }).catch(e => { S._mappaLoading = false; toast('Mappa non caricata: ' + e.message, 5000); }); }
  const clientiOpts = (S.clienti || []).map(c => `<option value="${c.conto}">${esc(c.descrizione)}</option>`).join('');
  return `<div class="head"><h2>Impostazioni</h2></div><div class="stack"><div class="row3">
    <div class="card"><h3>Parametri</h3><table>${par}</table><div class="small muted" style="margin-top:6px">Numeri senza separatore delle migliaia (es. 25000). Il cambio è immediato.</div></div>
    <div class="card"><h3>Team</h3><table>${D.team.map(t => `<tr><td>${esc(t.nome)}<div class="small muted">${esc(t.email)}</div></td><td><span class="pill plain">${esc(t.ruolo)}</span> ${t.attivo ? '' : '<span class="pill bad">disattivo</span>'}</td></tr>`).join('')}</table><div class="small muted" style="margin-top:6px">Gli utenti si aggiungono in Supabase (tabella team + invito via Authentication). Versione app ${esc(C.versione || '')}.</div><button class="btn" style="margin-top:8px" onclick="UI.modal('password')">Cambia la mia password</button></div>
    <div class="card full-md"><h3>Regole di incasso per cliente</h3><div class="small muted" style="margin-bottom:6px">Quando un cliente paga con un ritmo suo (es. NordicFire: circa 7 giorni dal ricevimento della merce), la data attesa dell'incasso si calcola da qui invece che dalla scadenza NTS.</div>${regole ? `<table class="resp"><tr><th>Cliente</th><th>Data attesa</th><th></th></tr>${regole}</table>` : '<div class="muted small">Nessuna regola.</div>'}
      <form class="row" style="margin-top:10px" onsubmit="event.preventDefault();UI.nuovaRegola(this)"><div class="field" style="flex:2 1 220px"><label>Cliente</label><input list="lista-clienti" name="cliente" placeholder="scrivi il nome e scegli" onfocus="UI.caricaClienti()"><datalist id="lista-clienti">${clientiOpts}</datalist></div><div class="field"><label>Base</label><select name="base"><option value="documento">data fattura</option><option value="scadenza">scadenza NTS</option></select></div><div class="field"><label>Giorni</label><input name="giorni" type="number" value="10" required></div><div class="field" style="flex:0 0 auto"><button class="btn">Aggiungi</button></div></form></div>
    </div>
    <div class="card"><h3>Mappa dei conti → voci del conto economico e dello stato patrimoniale</h3><div class="small muted" style="margin-bottom:8px">Bozza preparata il 06/11/2026 sul piano dei conti NTS, da validare (Miriam). Cambiando la voce il conto economico si aggiorna subito; i clienti e i fornitori sono classificati automaticamente.</div>${mappa}</div>
  </div>`;
}
async function loadMappa() {
  const [voci, mappa, conti, saldi] = await Promise.all([all('voci', q => q.order('sezione').order('ordine')), all('mappa_conti'), all('erp_conti', q => q.eq('tipo', 'S').order('conto')), all('v_saldi_conti')]);
  const m = {}, da = {}; mappa.forEach(x => { m[x.conto] = x.voce; da[x.conto] = (x.aggiornato_da || '') + ' ' + fmtD(x.aggiornato_il); });
  const mov = new Set(), saldo = {}; saldi.forEach(s => { mov.add(s.conto); saldo[s.conto] = (saldo[s.conto] || 0) + Number(s.saldo); });
  S.mappa = { voci, m, da, conti, mov, saldo };
}

// Dilazioni: rate uguali (l'ultima assorbe gli arrotondamenti) e riga del modulo
function generaRate(tot, n, primaData) {
  n = Math.max(1, Math.min(36, Math.round(n) || 1)); const base = Math.floor(tot / n * 100) / 100, out = [];
  for (let i = 0; i < n; i++) out.push({ data: addMonths(primaData, i), importo: i === n - 1 ? Math.round((tot - base * (n - 1)) * 100) / 100 : base });
  return out;
}
const rigaDil = (data, importo) => `<div class="dil-r" style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto;gap:6px;align-items:center;margin-bottom:6px"><input type="date" name="d" value="${esc(data || '')}" required style="min-width:0;border:1px solid #cfc5b8;border-radius:8px;padding:7px 8px;background:#fff"><input name="i" inputmode="decimal" data-dec="2" data-nohint="1" value="${importo == null || importo === '' ? '' : String(importo).replace('.', ',')}" placeholder="importo" required style="min-width:0;text-align:right;border:1px solid #cfc5b8;border-radius:8px;padding:7px 8px;background:#fff"><button type="button" class="btn sm ghost" title="Togli questa rata" onclick="this.parentNode.remove();UI.dilTot()">×</button></div>`;
// ---------- Modali ----------
// id di una partita: «pt:chiave» (intera), «tr:N:chiave» (rata N di una dilazione), «pf:chiave» (proforma)
function parseId(id) { const p = String(id).split(':'), kind = p.shift(); let n = null; if (kind === 'tr') n = Number(p.shift()); return { kind, n, chiave: p.join(':') }; }
function renderModal() {
  const M = S.modal; let h = '';
  const bancheOpts = sel => `<option value="">—</option>` + [...new Set((S.data.anagBanche || []).map(b => nomeBanca(b.descrizione)).filter(b => b !== 'Altro' && b !== 'Cassa contanti'))].map(b => `<option ${b === sel ? 'selected' : ''}>${esc(b)}</option>`).join('') + `<option>Cassa</option>`;
  if (M.type === 'incasso') {
    const { kind, n, chiave } = parseId(M.id);
    const pt = (kind === 'pt' || kind === 'tr') ? S.data.scad.find(s => s.chiave === chiave) : null, pf = kind === 'pf' ? S.data.proforme.find(p => p.chiave === chiave) : null;
    const rata = kind === 'tr' && pt ? scadX().find(x => x.chiave === chiave && x.tr && x.tr.n === n) : null;
    const cli = pf || (pt && pt.tipo_cf === 'C'); const imp = r2(pf ? pf.totdoc : rata ? Math.abs(rata.importo) : Math.abs(pt.importo));
    const ref = pf ? `proforma ${pf.numdoc} del ${fmtD(pf.datdoc)} · ${esc(pf.controparte || '')}` : `${pt.apertura ? 'saldo 2025' : 'ft ' + (pt.numdoc || '') + ' del ' + fmtD(pt.datdoc)} · ${esc(pt.controparte || '')} · ${rata ? (rata.tr.n ? `<b>rata ${rata.tr.n}/${rata.tr.tot} della dilazione</b> del ${fmtD(rata.datsca)} (scadenza originale ${fmtD(pt.datsca)})` : '<b>quota non pianificata</b> della dilazione') : 'scadenza ' + fmtD(pt.datsca)}`;
    h = `<h2>${cli ? 'Incasso ricevuto' : 'Pagamento fatto'}</h2><p class="small muted">${ref}</p>
    <form onsubmit="event.preventDefault();UI.confermaIncasso(this,'${M.id}')"><div class="row"><div class="field"><label>Data</label><input name="data" type="date" value="${OGGI}" required></div><div class="field"><label>Importo</label><input name="importo" inputmode="decimal" value="${String(imp).replace('.', ',')}" required></div></div><div class="field"><label>Banca</label><select name="banca">${bancheOpts(pt && pt.banca ? nomeBanca(pt.banca) : '')}</select></div><div class="field"><label>Nota (facoltativo)</label><input name="nota" placeholder="es. bonifico visto sul portale"></div>
    <div class="small muted" style="margin-bottom:10px">Resta segnato in Fiammetta finché NTS non registra ${cli ? "l'incasso" : 'il pagamento'}; poi si chiude da solo.</div>
    <div class="row"><button class="btn primary">Conferma</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  } else if (M.type === 'dilazione') {
    const sp = S.data.scad.find(x => x.chiave === M.id);
    if (!sp) h = '<h2>Dilazione</h2><p class="small muted">La partita non è più aperta in NTS.</p><div class="row"><button class="btn" onclick="UI.closeModal()">Chiudi</button></div>';
    else {
      const cli = sp.tipo_cf === 'C', d = sp.dil ? sp.dil.d : null, R = Math.abs(sp.importo), rest = sp.dil ? sp.dil.rest : R;
      let rate = d ? d.rate.slice().sort((a, b) => String(a.data).localeCompare(String(b.data))).map(t => ({ data: String(t.data).slice(0, 10), importo: Number(t.importo) })) : generaRate(rest, 3, addMonths(OGGI, 1));
      h = `<h2>Dilazione concordata</h2><p class="small muted"><b>${esc(sp.controparte || sp.conto)}</b> · ${sp.apertura ? 'saldo 2025' : 'ft ' + esc(String(sp.numdoc || '')) + ' del ' + fmtD(sp.datdoc)} · scadenza originale ${fmtD(sp.datsca)}<br>Aperto in NTS <b>${eur2(R)}</b>${sp.dil && sp.dil.pendTot > 0.004 ? ` · già segnato a mano ${eur2(sp.dil.pendTot)} (ancora da registrare in NTS) · da ${cli ? 'incassare' : 'pagare'} <b>${eur2(rest)}</b>` : ''}</p>
      <form id="fdil" data-res="${rest.toFixed(2)}" data-scad="${esc(sp.datsca)}" oninput="UI.dilTot()" onsubmit="event.preventDefault();UI.salvaDilazione(this,'${esc(sp.chiave)}')">
        <div class="small muted" style="margin-bottom:6px">Scrivi le rate come le avete concordate. Se alcune sono già ${cli ? 'incassate' : 'pagate'} puoi inserirle comunque: Fiammetta assegna il residuo aperto in NTS partendo dall'ultima rata, quindi quelle già saldate escono da sole.</div>
        <div class="row" style="align-items:flex-end;margin-bottom:8px"><div class="field" style="flex:0 0 90px"><label>Genera</label><input name="g_n" type="number" min="1" max="36" value="3" title="Numero di rate"></div><div class="field" style="flex:0 0 150px"><label>rate mensili dal</label><input name="g_data" type="date" value="${addMonths(OGGI, 1)}"></div><div class="field" style="flex:0 0 auto"><button type="button" class="btn sm" onclick="UI.dilGenera(this.form)" title="Divide il residuo in rate uguali: poi correggi gli importi come serve">Dividi il residuo</button></div></div>
        <div id="dil-righe">${rate.map(t => rigaDil(t.data, t.importo)).join('')}</div>
        <div style="margin:4px 0 8px"><button type="button" class="btn sm ghost" onclick="UI.dilRiga()">+ aggiungi rata</button></div>
        <div id="dil-tot" class="small" style="margin-bottom:8px"></div>
        <div class="field"><label>Nota (facoltativo)</label><input name="nota" value="${esc(d ? d.nota || '' : '')}" placeholder="es. accordo del ${fmtD(OGGI)} con il fornitore, via mail"></div>
        <div class="row"><button class="btn primary">${d ? 'Salva le modifiche' : 'Salva la dilazione'}</button>${d ? `<button type="button" class="btn danger" onclick="UI.annullaDilazione(${d.id})" title="Torna alla scadenza originale">Annulla la dilazione</button>` : ''}<button type="button" class="btn" onclick="UI.closeModal()">Chiudi</button></div>
      </form>`;
    }
  } else if (M.type === 'pagata') {
    const r = S.data.rate.find(x => x.id === M.id);
    h = `<h2>Rata pagata</h2><p class="small muted">${esc(r.nome)} · rata ${r.n}${r.n_rate ? '/' + r.n_rate : ''} · scadenza ${fmtD(r.scadenza)} · ${eur2(r.importo)}</p>
    <form onsubmit="event.preventDefault();UI.confermaPagata(this,'${r.id}')"><div class="field"><label>Pagata il</label><input name="data" type="date" value="${r.scadenza <= OGGI ? r.scadenza : OGGI}" required></div><div class="field"><label>Banca (facoltativo)</label><input name="banca" value="${esc(r.banca || '')}" placeholder="es. Cassa Padana"></div><div class="field"><label>Nota (facoltativo)</label><input name="nota" value="${esc(r.nota || '')}"></div><div class="row"><button class="btn primary">Conferma</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  } else if (M.type === 'rata') {
    const p = S.data.piani.find(x => x.id === M.id), rs = S.data.rate.filter(r => r.piano_id === p.id);
    const last = rs[rs.length - 1];
    h = `<h2>Aggiungi rata · ${esc(p.nome)}</h2><form onsubmit="event.preventDefault();UI.aggiungiRata(this,'${p.id}')"><div class="row"><div class="field"><label>Numero</label><input name="n" type="number" value="${(last ? last.n : 0) + 1}" required></div><div class="field"><label>Scadenza</label><input name="scadenza" type="date" value="${last ? addMonths(last.scadenza, p.cadenza_mesi || 1) : OGGI}" required></div><div class="field"><label>Importo</label><input name="importo" inputmode="decimal" value="${p.rata ? String(p.rata).replace('.', ',') : ''}" required></div></div><div class="row"><button class="btn primary">Aggiungi</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  } else if (M.type === 'f24') {
    const doc = M.id && (S.data.docF24 || []).find(d => d.id === M.id);
    h = `<h2>${doc ? "Inserisci i dati dell'F24" : 'Aggiungi un F24 da versare'}</h2><p class="small muted" style="margin-top:0">${doc ? `PDF caricato: <b>${esc(doc.nome_file)}</b> <button type="button" class="btn sm ghost" onclick="UI.apriPdf('${doc.id}')">Apri PDF</button><br>Copia dal modello la scadenza e l'importo da versare.` : "Scrivi la scadenza e l'importo da versare, come sono sul modello F24 ricevuto dal commercialista. Se vuoi, allega il PDF: resta collegato al versamento e si riapre quando serve."}</p>
    <form onsubmit="event.preventDefault();UI.aggiungiF24(this,'${doc ? doc.id : ''}')"><div class="row"><div class="field"><label>Scadenza del versamento</label><input name="scadenza" type="date" required></div><div class="field"><label>Importo da versare (€)</label><input name="importo" inputmode="decimal" placeholder="es. 1234,56" required></div></div>
    <div class="field"><label>Che cosa si paga</label><input name="nota" required placeholder="es. IVA ottobre 2026 + ritenute + INPS"></div>
    ${doc ? '' : `<div class="field"><label>PDF dell'F24 (facoltativo)</label><input name="pdf" type="file" accept="application/pdf,.pdf"></div>`}
    <div class="row"><button class="btn primary">Aggiungi allo scadenziario</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>
    ${doc ? '' : `<details style="margin-top:14px"><summary class="small muted" style="cursor:pointer">Hai solo il PDF e inserisci i dati più tardi?</summary>
    <form onsubmit="event.preventDefault();UI.caricaF24(this)" style="margin-top:10px"><div class="field"><label>PDF dell'F24</label><input name="pdf" type="file" accept="application/pdf,.pdf" required></div>
    <div class="field"><label>Nota (facoltativo)</label><input name="nota" placeholder="es. F24 di novembre: IVA e ritenute"></div>
    <div class="row"><button class="btn">Carica solo il PDF</button></div></form></details>`}`;
  } else if (M.type === 'anticipo') {
    const a = M.id && (S.data.antic || []).find(x => String(x.id) === String(M.id));
    const linee = lineeAnticipi(), lsel = a ? a.banca + '|' + a.linea : (M.linea || ''), opz = a ? [] : opzioniAnticipo();
    S._anticPick = Object.fromEntries(opz.map(o => [o.label, o]));
    const dec = v => v == null ? '' : String(v).replace('.', ',');
    h = `<h2>${a ? 'Modifica documento anticipato' : 'Registra un anticipo'}</h2><p class="small muted" style="margin-top:0">Un documento per volta: il valore del documento e l'importo che la banca ha davvero anticipato (può essere inferiore al valore).</p>
    <div class="memo" style="margin-bottom:10px"><b>Promemoria interno.</b> Non movimenta niente: non cambia saldi, liquidità, PFN né incassi attesi.</div>
    <form data-id="${a ? a.id : ''}" oninput="UI.checkAntic(this)" onchange="UI.checkAntic(this)" onsubmit="event.preventDefault();UI.salvaAnticipo(this,'${a ? a.id : ''}')">
    <div class="field"><label>Linea</label><select name="linea" required>${lsel ? '' : '<option value="">— scegli la linea —</option>'}${linee.map(l => `<option value="${esc(l.k)}" ${l.k === lsel ? 'selected' : ''}>${esc(l.t)}</option>`).join('')}</select></div>
    ${a ? '' : `<div class="field"><label>Cerca il documento (facoltativo)</label><input name="pick" list="dl-antic" autocomplete="off" placeholder="scrivi il cliente o il numero fattura" oninput="UI.pescaAnticipo(this)"><datalist id="dl-antic">${opz.map(o => `<option value="${esc(o.label)}"></option>`).join('')}</datalist></div>`}
    <div class="field"><label>Cliente (debitore)</label><input name="cliente" required value="${esc(a ? a.cliente : '')}"></div>
    <div class="field"><label>Documento</label><input name="documento" placeholder="es. ft 123 del 15/10/2026, proforma 45" value="${esc(a ? a.documento || '' : '')}"></div>
    <div class="row"><div class="field"><label>Fattura n. (facoltativo)</label><input name="numero_doc" value="${esc(a ? a.numero_doc || '' : '')}"></div><div class="field"><label>Data fattura (facoltativo)</label><input name="data_doc" type="date" value="${a && a.data_doc ? String(a.data_doc).slice(0, 10) : ''}"></div></div>
    <div class="row"><div class="field"><label>Presentato il</label><input name="data_presentazione" type="date" value="${a ? String(a.data_presentazione).slice(0, 10) : OGGI}" required></div><div class="field"><label>Scadenza</label><input name="scadenza" type="date" value="${a && a.scadenza ? String(a.scadenza).slice(0, 10) : ''}"></div></div>
    <div class="row"><div class="field"><label>Valore del documento (€)</label><input name="importo_documento" inputmode="decimal" required placeholder="es. 12500,00" value="${dec(a && a.importo_documento)}" oninput="UI.percAntic(this.form)"></div><div class="field"><label>Importo anticipato (€)</label><input name="importo_anticipato" inputmode="decimal" required placeholder="es. 10000,00" value="${dec(a && a.importo_anticipato)}" oninput="UI.percAntic(this.form)"></div></div>
    <div class="perc small muted" style="margin:-2px 0 10px"></div>
    <div class="field"><label>Nota (facoltativo)</label><input name="nota" value="${esc(a ? a.nota || '' : '')}" placeholder="es. distinta n. 123"></div>
    <input type="hidden" name="chiave" value="${a ? (a.chiave_partita ? 'pt:' + esc(a.chiave_partita) : a.chiave_doc ? 'pf:' + esc(a.chiave_doc) : '') : ''}">
    <div class="small muted" style="margin-bottom:10px">Scadenza vuota: per Credem (anticipo export) si calcola presentazione + ${Number((S.data.P || {}).giorni_anticipo_export) || GIORNI_ANTICIPO} giorni; per Cassa Padana resta senza scadenza. Il documento esce dai «aperti» quando lo segni come incassato.</div>
    <div class="chk" aria-live="polite"></div>
    <div class="row"><button class="btn primary" data-lab="${a ? 'Salva le modifiche' : 'Registra'}">${a ? 'Salva le modifiche' : 'Registra'}</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  } else if (M.type === 'conferma') {
    h = `<h2>${esc(M.titolo)}</h2><div class="card" style="margin:10px 0;background:#fbf9f6">${M.dettaglio}</div><p class="small muted" style="margin:0 0 12px">${esc(M.avviso || "L'operazione non si può annullare.")}</p>
    <div class="row"><button type="button" class="btn" autofocus onclick="UI.closeModal()">Annulla</button><button type="button" class="btn danger" onclick="UI.esegui()">${esc(M.bottone || 'Elimina')}</button></div>`;
  } else if (M.type === 'piano') {
    h = `<h2>Nuovo piano di pagamento</h2><form onsubmit="event.preventDefault();UI.nuovoPiano(this)">
    <div class="row"><div class="field"><label>Tipo</label><select name="tipo">${Object.entries(tipoPiano).map(([k, l]) => `<option value="${k}" ${M.id === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="field" style="flex:2"><label>Nome</label><input name="nome" required placeholder="es. Mutuo Credem auto / AR123456789"></div></div>
    <div class="field"><label>Controparte</label><input name="controparte" placeholder="banca, fornitore, Agenzia delle Entrate-Riscossione"></div>
    <div class="field"><label>Descrizione</label><input name="descrizione"></div>
    <div class="row"><div class="field"><label>Capitale / totale</label><input name="capitale_iniziale" inputmode="decimal"></div><div class="field"><label>Numero rate</label><input name="n_rate" type="number" min="1" required></div><div class="field"><label>Ogni (mesi)</label><input name="cadenza_mesi" type="number" min="1" value="1" required></div></div>
    <div class="row"><div class="field"><label>Prima rata il</label><input name="prima_rata" type="date" required></div><div class="field"><label>Importo rata</label><input name="rata" inputmode="decimal" required></div><div class="field"><label>Prima rata diversa</label><input name="rata1" inputmode="decimal" placeholder="se diversa"></div></div>
    <div class="row"><div class="field"><label>Soglia di decadenza (AdER)</label><input name="soglia_decadenza" type="number" placeholder="8"></div><div class="field"><label>Erogato il (finanziamenti)</label><input name="data_erogazione" type="date"></div><div class="field"><label>Note</label><input name="note"></div></div>
    <div class="small muted" style="margin-bottom:10px">Le rate vengono generate automaticamente; l'id del piano si ricava dal nome. Le rate già pagate si segnano dopo, dalla tabella.</div>
    <div class="row"><button class="btn primary">Crea il piano</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  } else if (M.type && /^doc_/.test(M.type)) {
    h = modalDoc(M);
  } else if (M.type === 'password') {
    h = `<h2>Cambia password</h2><form onsubmit="event.preventDefault();UI.password(this)"><div class="field"><label>Nuova password (almeno 10 caratteri)</label><input name="p1" type="password" autocomplete="new-password" minlength="10" required></div><div class="field"><label>Ripeti</label><input name="p2" type="password" autocomplete="new-password" required></div><div class="row"><button class="btn primary">Salva</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  return `<div class="modal-bg" onclick="if(event.target===this)UI.closeModal()"><div class="modal${M.wide ? ' wide' : ''}">${h}</div></div>`;
}

// ---------- Azioni ----------
async function guard(fn, okMsg) {
  if (S.busy) return; S.busy = true;
  try { await fn(); if (okMsg) toast(okMsg); } catch (e) { console.error(e); toast('Errore: ' + (/anticipi_presentati_unico/.test(e && e.message || '') ? 'questo documento anticipato risulta già inserito e aperto (stessa fattura o stessi importi): non si può registrare due volte' : (e.message || e)), 6000); } finally { S.busy = false; }
}
const chi = () => (S.me && S.me.nome) || S.email;
const puoElim = () => !!(S.me && S.me.puo_eliminare);
const UI = {
  go(v, arg) {
    S.view = v; S.dett = null;
    if (v === 'scadenziario' && arg) S.filtroRate = arg;
    if (v === 'banche' && arg) { if (arg === 'cr') S.bancheTab = 'cr'; else { S.bancheTab = 'pos'; S.dett = arg; } }
    if (v === 'documenti' && arg) S.docTab = arg;
    if (v === 'partite' && arg) { const [tab, filtro] = arg.split(':'); S.partite.tab = tab; S.partite.filtro = filtro || 'tutto'; S.partite.cerca = ''; }
    try { localStorage.setItem('fiammetta-view', v); } catch (e) {} render();
  },
  goA(v, arg, anchor) { S._anchor = anchor; UI.go(v, arg); },
  partite(tab, filtro) { if (tab) { S.partite.tab = tab; S.partite.filtro = 'tutto'; S.partite.cerca = ''; } if (filtro) S.partite.filtro = filtro; render(); },
  andRiprova() { S._andErr = null; S._keepScroll = true; render(); },
  andTab(t) { S.andTab = t; S._keepScroll = false; render(); },
  annoRiprova() { S._annoErr = null; S._keepScroll = true; render(); },
  pfFiltro(k) { S.partite.pfFiltro = k; S._keepScroll = true; render(); },
  dett(k) { S.dett = (k && S.dett !== k) ? k : null; S._keepScroll = true; render(); const el = document.getElementById('dett'); if (el && S.dett) { const r = el.getBoundingClientRect(); if (r.top > window.innerHeight * 0.75) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
  async fido(banca, linea, campo, valore) {
    await guard(async () => {
      const t = String(valore).trim().replace('%', '').replace(/\s/g, '');
      let v = t === '' ? null : campo === 'tasso' ? parseFloat(t.replace(',', '.')) : num(t.replace(/€/g, ''));
      if (t !== '' && (v == null || isNaN(v))) throw new Error('valore non numerico');
      if (v != null && campo === 'tasso' && (v < 0 || v > 30)) throw new Error('il tasso va indicato in % annuo (es. 6,5)');
      if (v != null && campo === 'accordato' && v < 0) throw new Error("l'importo accordato non può essere negativo");
      const row = { banca, linea, [campo]: v, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() };
      const { error } = await S.sb.from('fidi_banca').upsert(row, { onConflict: 'banca,linea' }); if (error) throw error;
      S.data.fidi = await all('fidi_banca'); S._keepScroll = true; render();
    }, campo === 'tasso' ? 'Tasso salvato' : 'Importo accordato salvato');
  },
  cercaPartite(v) { S.partite.cerca = v; S._keepScroll = true; render(); const i = document.querySelector('.search[placeholder]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } },
  filtro(f) { S.filtroRate = f; render(); },
  anno(a) { S.annoCE = Number(a); render(); },
  toggle(id, open) { if (open) S._open = id; else if (S._open === id) S._open = null; },
  cerca(v) { S.cercaConto = v; S._keepScroll = true; render(); const i = document.querySelector('.search[placeholder]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } },
  soloMov(v) { S.soloMov = v; S._keepScroll = true; render(); },
  modal(type, id) { S.modal = { type, id }; render(); if (type === 'anticipo') setTimeout(() => { const f = document.querySelector('.modal form[data-id]'); if (f) UI.checkAntic(f); }, 0); },
  closeModal() { S.modal = null; render(); },
  async reload() { await guard(async () => { await loadAll(); S.mappa = null; render(); }, 'Dati aggiornati'); },
  async logout() { await S.sb.auth.signOut(); location.reload(); },
  dilRiga() { const c = document.getElementById('dil-righe'); if (!c) return; const ult = [...c.querySelectorAll('.dil-r')].pop(); const dv = ult && ult.querySelector('[name=d]').value; c.insertAdjacentHTML('beforeend', rigaDil(dv ? addMonths(dv, 1) : OGGI, '')); UI.dilTot(); },
  dilGenera(f) { const n = Number(f.g_n.value) || 1, d0 = f.g_data.value || OGGI, res = Number(f.dataset.res) || 0; document.getElementById('dil-righe').innerHTML = generaRate(res, n, d0).map(t => rigaDil(t.data, t.importo)).join(''); UI.dilTot(); },
  dilRate() { return [...document.querySelectorAll('#dil-righe .dil-r')].map(r => ({ data: r.querySelector('[name=d]').value, importo: num(r.querySelector('[name=i]').value) })); },
  dilTot() {
    const f = document.getElementById('fdil'), el = document.getElementById('dil-tot'); if (!f || !el) return;
    const rate = UI.dilRate().filter(t => t.importo), tot = sum(rate, t => t.importo), res = Number(f.dataset.res) || 0, diff = Math.round((tot - res) * 100) / 100;
    el.className = 'small ' + (Math.abs(diff) <= 0.5 ? 'good' : diff > 0 ? 'warn' : 'bad');
    el.innerHTML = `Rate: <b>${rate.length}</b> · totale <b>${eur2(tot)}</b> · residuo ${eur2(res)}<br>` + (Math.abs(diff) <= 0.5 ? 'Le rate coprono esattamente il residuo.' : diff > 0 ? `Le rate superano il residuo di ${eur2(diff)}: va bene se le prime sono già saldate (il residuo viene assegnato partendo dall'ultima rata).` : `Mancano ${eur2(-diff)} rispetto al residuo: restano con la scadenza originale (${fmtD(f.dataset.scad)}) come «quota non pianificata».`);
  },
  async salvaDilazione(form, chiave) {
    await guard(async () => {
      const sp = S.data.scad.find(x => x.chiave === chiave); if (!sp) throw new Error('la partita non è più aperta in NTS');
      const rate = UI.dilRate(); if (!rate.length) throw new Error('inserisci almeno una rata');
      rate.forEach(t => { if (!/^\d{4}-\d{2}-\d{2}$/.test(t.data || '')) throw new Error('ogni rata vuole una data'); if (!t.importo || t.importo <= 0) throw new Error('ogni rata vuole un importo maggiore di zero'); });
      rate.sort((a, b) => a.data.localeCompare(b.data)); const json = rate.map((t, i) => ({ n: i + 1, data: t.data, importo: Math.round(t.importo * 100) / 100 }));
      const nota = form.nota.value.trim() || null, d = sp.dil ? sp.dil.d : null, ora = new Date().toISOString();
      if (d) { const { error } = await S.sb.from('dilazioni').update({ rate: json, nota, aggiornato_da: chi(), aggiornato_il: ora }).eq('id', d.id); if (error) throw error; }
      else { const row = { tipo_cf: sp.tipo_cf, chiave_partita: sp.chiave, conto: sp.conto, controparte: sp.controparte, documento: sp.apertura ? 'saldo 2025' : 'ft ' + (sp.numdoc || '') + ' del ' + fmtD(sp.datdoc), importo_nts: Math.abs(sp.importo), rate: json, stato: 'attiva', nota, creato_da: chi() }; const { error } = await S.sb.from('dilazioni').insert(row); if (error) throw error; }
      S.modal = null; await reloadDilazioni(); S._keepScroll = true; render();
    }, 'Dilazione salvata: al posto della scadenza originale valgono le date delle rate');
  },
  async annullaDilazione(id) {
    await guard(async () => { const { error } = await S.sb.from('dilazioni').update({ stato: 'annullata', aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }).eq('id', id); if (error) throw error; S.modal = null; await reloadDilazioni(); S._keepScroll = true; render(); }, 'Dilazione annullata: torna la scadenza originale');
  },
  async confermaIncasso(form, id) {
    await guard(async () => {
      const { kind, n, chiave } = parseId(id);
      const pt = (kind === 'pt' || kind === 'tr') ? S.data.scad.find(s => s.chiave === chiave) : null, pf = kind === 'pf' ? S.data.proforme.find(p => p.chiave === chiave) : null;
      const importo = num(form.importo.value); if (!importo) throw new Error('importo non valido');
      const row = { tipo: (pf || pt.tipo_cf === 'C') ? 'incasso' : 'pagamento', chiave_partita: pt ? pt.chiave : null, chiave_doc: pf ? pf.chiave : null, conto: pf ? pf.conto : pt.conto, controparte: pf ? pf.controparte : pt.controparte, data: form.data.value, importo, banca: form.banca.value || null, nota: form.nota.value.trim() || null, creato_da: chi() };
      if (kind === 'tr') {
        // pagamento di una rata: ricordo il residuo NTS di adesso, così quando NTS lo registra (il residuo cala) il segnato a mano si chiude da solo
        const rest = pt.dil ? pt.dil.rest : Math.abs(pt.importo);
        if (importo > rest + 0.5) throw new Error('importo superiore al residuo della partita (' + eur2(rest) + ')');
        row.rata_n = n; row.residuo_nts = Math.round(rest * 100) / 100; row.nota = ['rata ' + (n || 'extra') + '/' + (pt.dil ? pt.dil.tr.length : '?'), row.nota].filter(Boolean).join(' · ');
      }
      const { error } = await S.sb.from('movimenti_app').insert(row); if (error) throw error;
      S.modal = null; await reloadMovimenti(); S._keepScroll = true; render();
    }, 'Segnato: resta in attesa della registrazione in NTS');
  },
  chiediAnnullaMovimento(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const m = (S.data.movimenti || []).find(x => x.id === id) || (S.data.proforme.map(p => p.copertura).find(c => c && c.id === id));
    UI.chiedi({ titolo: 'Annullare questa registrazione?', bottone: 'Sì, annulla', azione: 'annullaMovimento', arg: id,
      dettaglio: m ? `<b>${m.tipo === 'incasso' ? 'Incasso' : 'Pagamento'}</b> del ${fmtD(m.data)} · <b>${eur2(m.importo)}</b><div class="small muted">${esc(m.controparte || m.conto || '')}${m.nota ? ' · ' + esc(m.nota) : ''}</div>` : 'Registrazione segnata in Fiammetta' });
  },
  async annullaMovimento(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => { const { error } = await S.sb.from('movimenti_app').update({ stato: 'annullato' }).eq('id', id); if (error) throw error; await reloadMovimenti(); S._keepScroll = true; render(); }, 'Annullato');
  },
  chiediAnnullaProforma(chiave) {
    if (!puoElim()) return UI.nonAutorizzato();
    const p = S.data.proforme.find(x => x.chiave === chiave); if (!p) return;
    UI.chiedi({ titolo: 'Segnare la proforma come non valida?', bottone: 'Sì, non valida', azione: 'annullaProforma', arg: chiave, avviso: 'La proforma esce da tutti gli elenchi e dai totali (annullata o sostituita).',
      dettaglio: `<b>Proforma n. ${p.numdoc}</b> del ${fmtD(p.datdoc)} · <b>${eur2(p.totdoc)}</b><div class="small muted">${esc(p.controparte || p.conto)}</div>` });
  },
  async annullaProforma(chiave) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => { const pf = S.data.proforme.find(p => p.chiave === chiave); const { error } = await S.sb.from('movimenti_app').insert({ tipo: 'incasso', chiave_doc: chiave, conto: pf.conto, controparte: pf.controparte, data: OGGI, importo: 0, stato: 'annullato', nota: 'proforma non valida', creato_da: chi() }); if (error) throw error; await reloadMovimenti(); S.data.proforme = S.data.proforme.filter(p => p.chiave !== chiave); S._keepScroll = true; render(); }, 'Proforma esclusa');
  },
  async setRata(id, stato) {
    await guard(async () => {
      const patch = { stato, marcata_da: chi(), marcata_il: new Date().toISOString() }; if (stato === 'futura') { patch.data_pagamento = null; patch.marcata_da = null; patch.marcata_il = null; }
      const { error } = await S.sb.from('rate').update(patch).eq('id', id); if (error) throw error;
      await reloadRate(); S._keepScroll = true; render();
    }, stato === 'saltata' ? 'Rata segnata come saltata' : 'Rata riportata a non pagata');
  },
  async confermaPagata(form, id) {
    await guard(async () => {
      const patch = { stato: 'pagata', data_pagamento: form.data.value, banca: form.banca.value.trim() || null, nota: form.nota.value.trim() || null, marcata_da: chi(), marcata_il: new Date().toISOString() };
      const { error } = await S.sb.from('rate').update(patch).eq('id', id); if (error) throw error;
      S.modal = null; await reloadRate(); S._keepScroll = true; render();
    }, 'Rata segnata come pagata');
  },
  async aggiungiRata(form, pid) {
    await guard(async () => {
      const n = Number(form.n.value), importo = num(form.importo.value); if (!importo) throw new Error('importo non valido');
      const { error } = await S.sb.from('rate').insert({ id: pid + '-' + n, piano_id: pid, n, scadenza: form.scadenza.value, importo, stato: 'futura' }); if (error) throw error;
      S.modal = null; await reloadRate(); S._keepScroll = true; render();
    }, 'Rata aggiunta');
  },
  async aggiungiF24(form, docId) {
    await guard(async () => {
      const importo = num(form.importo.value), nota = form.nota.value.trim(); if (!importo || importo <= 0) throw new Error('importo non valido'); if (!form.scadenza.value) throw new Error('manca la scadenza'); if (!nota) throw new Error('scrivi che cosa si paga');
      const f = form.pdf && form.pdf.files[0];
      if (f) { if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw new Error('il file deve essere un PDF'); if (f.size > 10 * 1024 * 1024) throw new Error('il PDF supera i 10 MB'); }
      if (!S.data.piani.some(p => p.id === 'f24')) { const r = await S.sb.from('piani').insert({ id: 'f24', tipo: 'f24', nome: 'F24 da versare', controparte: 'Agenzia delle Entrate (F24 del commercialista)', descrizione: 'Un versamento per ogni modello F24 ricevuto dal commercialista', stato: 'attivo', creato_da: chi() }); if (r.error) throw r.error; }
      const n = Math.max(0, ...S.data.rate.filter(r => r.piano_id === 'f24').map(r => r.n)) + 1;
      let doc = docId || null, percorso = null;
      if (f) {
        const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        percorso = 'f24/' + stamp + '-' + f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
        const up = await S.sb.storage.from('documenti').upload(percorso, f, { contentType: 'application/pdf', upsert: false }); if (up.error) throw up.error;
        const ins = await S.sb.from('documenti_f24').insert({ nome_file: f.name, percorso, nota, caricato_da: chi(), stato: 'inserito' }).select('id').single();
        if (ins.error) { await S.sb.storage.from('documenti').remove([percorso]); throw ins.error; }
        doc = ins.data.id;
      }
      const rec = { id: 'f24-' + n, piano_id: 'f24', n, scadenza: form.scadenza.value, importo, stato: 'futura', nota }; if (doc) rec.documento_id = doc;
      const { error } = await S.sb.from('rate').insert(rec);
      if (error) { if (f && doc) { try { await S.sb.from('documenti_f24').delete().eq('id', doc); await S.sb.storage.from('documenti').remove([percorso]); } catch (e) { console.warn(e); } } throw error; }
      if (docId) { const u = await S.sb.from('documenti_f24').update({ stato: 'inserito' }).eq('id', docId); if (u.error) console.warn(u.error); }
      S.modal = null; await reloadRate(); if (doc) await reloadDocF24(); S.filtroRate = 'piani'; S._open = 'f24'; render();
    }, 'F24 aggiunto allo scadenziario');
  },
  async caricaF24(form) {
    await guard(async () => {
      const f = form.pdf.files[0]; if (!f) throw new Error('scegli il PDF');
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw new Error('il file deve essere un PDF');
      if (f.size > 10 * 1024 * 1024) throw new Error('il PDF supera i 10 MB');
      const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const percorso = 'f24/' + stamp + '-' + f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
      const up = await S.sb.storage.from('documenti').upload(percorso, f, { contentType: 'application/pdf', upsert: false }); if (up.error) throw up.error;
      const ins = await S.sb.from('documenti_f24').insert({ nome_file: f.name, percorso, nota: form.nota.value.trim() || null, caricato_da: chi() });
      if (ins.error) { await S.sb.storage.from('documenti').remove([percorso]); throw ins.error; }
      S.modal = null; await reloadDocF24(); S.filtroRate = 'piani'; S._open = 'f24'; render();
    }, 'PDF caricato: resta da inserire scadenza e importo');
  },
  async apriPdf(id) {
    const d = (S.data.docF24 || []).find(x => x.id === id); if (!d) return toast('PDF non trovato');
    const w = window.open('', '_blank');
    try { const r = await S.sb.storage.from('documenti').createSignedUrl(d.percorso, 300); if (r.error) throw r.error; if (w) w.location = r.data.signedUrl; else location.href = r.data.signedUrl; }
    catch (e) { if (w) w.close(); console.error(e); toast('Non riesco ad aprire il PDF: ' + (e.message || e), 6000); }
  },
  nuovoAnticipo(banca, linea) { S.modal = { type: 'anticipo', id: null, linea: banca && linea ? banca + '|' + linea : '' }; render(); },
  pescaAnticipo(el) {
    const o = (S._anticPick || {})[el.value]; if (!o) return;
    const f = el.form, set = (n, v) => { f[n].value = v == null ? '' : v; f[n].dispatchEvent(new Event('input', { bubbles: true })); }, imp = String(Math.round(o.importo * 100) / 100).replace('.', ',');
    set('cliente', o.cliente); set('documento', o.documento); set('numero_doc', o.numero); set('data_doc', o.datdoc); set('importo_documento', imp); set('importo_anticipato', imp);
    if (o.scadenza) set('scadenza', o.scadenza);
    f.chiave.value = o.k + ':' + o.chiave; UI.percAntic(f);
  },
  percAntic(f) {
    const d = num(f.importo_documento.value), a = num(f.importo_anticipato.value), el = f.querySelector('.perc'); if (!el) return;
    if (!d || a == null) { el.className = 'perc small muted'; el.textContent = ''; return; }
    if (a > d + 0.005) { el.className = 'perc small bad'; el.textContent = "L'importo anticipato non può superare il valore del documento."; return; }
    el.className = 'perc small muted'; el.textContent = `Anticipato il ${(100 * a / d).toFixed(1).replace('.', ',')}% del documento` + (d - a > 0.005 ? ` · restano ${eur2(d - a)} non anticipati` : '') + '.';
  },
  // Controlli in tempo reale sul modulo: errori (non si salva) e segnalazioni (si salva con «Salva comunque»)
  checkAntic(f) {
    const box = f.querySelector('.chk'); if (!box) return;
    let c; try { c = controllaAnticipo(anticDaForm(f), f.dataset.id || ''); } catch (e) { console.error(e); c = { err: [], av: [] }; }
    const lista = L => `<ul>${L.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, btn = f.querySelector('button.primary');
    f.dataset.visti = c.av.join('|');
    box.innerHTML = (c.err.length ? `<div class="chk-e"><b>Da correggere</b>${lista(c.err)}</div>` : '') + (c.av.length ? `<div class="chk-w"><b>Controlla prima di salvare</b>${lista(c.av)}</div>` : '');
    if (btn) { btn.disabled = c.err.length > 0; btn.textContent = !c.err.length && c.av.length ? 'Salva comunque' : btn.dataset.lab; }
  },
  async salvaAnticipo(form, id) {
    let c; try { c = controllaAnticipo(anticDaForm(form), id); } catch (e) { console.error(e); c = { err: [], av: [] }; }
    // le segnalazioni vanno lette prima di salvare: se il modulo non le ha ancora mostrate si mostrano ora e si aspetta un secondo clic
    if (!c.err.length && c.av.length && form.dataset.visti !== c.av.join('|')) { UI.checkAntic(form); toast('Ci sono segnalazioni da leggere: controlla e premi «Salva comunque»', 5000); return; }
    await guard(async () => {
      const r = anticDaForm(form), r2 = v => Math.round(v * 100) / 100;
      if (!r.banca || !r.linea) throw new Error('scegli la linea');
      if (!r.cliente) throw new Error('scrivi il cliente');
      if (!r.importo_documento || r.importo_documento <= 0) throw new Error('il valore del documento non è valido');
      if (r.importo_anticipato == null || r.importo_anticipato < 0) throw new Error("l'importo anticipato non è valido");
      if (!r.data_presentazione) throw new Error('manca la data di presentazione');
      if (c.err.length) throw new Error(c.err.join(' · '));
      if (!r.scadenza && r.banca === 'Credem' && r.linea === 'anticipi_estero') r.scadenza = addDays(r.data_presentazione, Number((S.data.P || {}).giorni_anticipo_export) || GIORNI_ANTICIPO);
      const row = { ...r, importo_documento: r2(r.importo_documento), importo_anticipato: r2(r.importo_anticipato) };
      if (id) { const { error } = await S.sb.from('anticipi_presentati').update({ ...row, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }).eq('id', id); if (error) throw error; }
      else { const { error } = await S.sb.from('anticipi_presentati').insert({ ...row, stato: 'aperto', creato_da: chi() }); if (error) throw error; }
      S.modal = null; await reloadAntic(); S.view = 'banche'; S.dett = 'anticipi'; S._keepScroll = true; render();
    }, id ? 'Documento aggiornato' : 'Anticipo registrato');
  },
  async chiudiAnticipo(id) {
    await guard(async () => { const { error } = await S.sb.from('anticipi_presentati').update({ stato: 'chiuso', chiuso_il: OGGI, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }).eq('id', id); if (error) throw error; await reloadAntic(); S._keepScroll = true; render(); }, 'Documento chiuso: non conta più tra gli aperti');
  },
  async riapriAnticipo(id) {
    await guard(async () => {
      const a = (S.data.antic || []).find(x => String(x.id) === String(id));
      // riaprire non deve creare un doppione: se lo stesso documento è già aperto altrove, si ferma qui
      if (a) { const c = controllaAnticipo({ banca: a.banca, linea: a.linea, cliente: a.cliente, chiave_partita: a.chiave_partita, chiave_doc: a.chiave_doc, numero_doc: a.numero_doc, data_doc: a.data_doc ? String(a.data_doc).slice(0, 10) : null,
        data_presentazione: String(a.data_presentazione).slice(0, 10), scadenza: a.scadenza ? String(a.scadenza).slice(0, 10) : null, importo_documento: Number(a.importo_documento), importo_anticipato: Number(a.importo_anticipato) }, id); if (c.err.length) throw new Error(c.err[0]); }
      const { error } = await S.sb.from('anticipi_presentati').update({ stato: 'aperto', chiuso_il: null, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }).eq('id', id); if (error) throw error; await reloadAntic(); S._keepScroll = true; render();
    }, 'Documento riaperto');
  },
  // chiude in blocco i documenti già incassati (Cassa Padana: scaricati dalla banca o pagati dal cliente), con la data in cui è avvenuto
  chiediChiudiTutti(banca, linea) {
    const x = castelletti(posizione()).lista.find(l => l.banca === banca && l.linea === linea); if (!x || !x.detDaChiudere.length) return;
    UI.chiedi({ titolo: x.detDaChiudere.length === 1 ? 'Chiudere questo documento già incassato?' : `Chiudere ${x.detDaChiudere.length} documenti già incassati?`, bottone: 'Sì, chiudi', azione: 'chiudiTutti', arg: banca + '|' + linea,
      dettaglio: x.detDaChiudere.map(a => `<div><b>${esc(a.cliente)}</b>${a.documento ? ' · ' + esc(a.documento) : ''} <span class="small muted">anticipato ${eur2(a.ant)} · ${a.scar ? 'scaricato dalla banca il ' + fmtD(a.scar.dataop) : esc(a.pag.testo)}</span></div>`).join(''),
      avviso: 'I documenti restano nello storico («Chiusi») e si possono riaprire. Non cambia nessun saldo.' });
  },
  async chiudiTutti(arg) {
    const [banca, linea] = String(arg).split('|');
    await guard(async () => {
      const x = castelletti(posizione()).lista.find(l => l.banca === banca && l.linea === linea); if (!x) return;
      for (const a of x.detDaChiudere) {
        const d = a.scar ? String(a.scar.dataop).slice(0, 10) : a.pag && a.pag.data ? String(a.pag.data).slice(0, 10) : OGGI;
        const { error } = await S.sb.from('anticipi_presentati').update({ stato: 'chiuso', chiuso_il: d > OGGI ? OGGI : d, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }).eq('id', a.id); if (error) throw error;
      }
      await reloadAntic(); S._keepScroll = true; render();
    }, 'Documenti chiusi');
  },
  chiediEliminaAnticipo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const a = (S.data.antic || []).find(x => String(x.id) === String(id)); if (!a) return;
    UI.chiedi({ titolo: 'Eliminare questo documento anticipato?', bottone: 'Sì, elimina', azione: 'eliminaAnticipo', arg: id,
      dettaglio: `<b>${esc(a.cliente)}</b>${a.documento ? ' · ' + esc(a.documento) : ''}<div class="small muted">${esc(a.banca)} · ${esc(etichettaLinea(a.banca, a.linea))} · presentato il ${fmtD(a.data_presentazione)} · valore ${eur2(a.importo_documento)} · anticipato <b>${eur2(a.importo_anticipato)}</b></div>`,
      avviso: "Se il documento è stato solo incassato basta chiuderlo (resta nello storico): eliminalo solo se l'hai inserito per errore." });
  },
  async eliminaAnticipo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => { const { error } = await S.sb.from('anticipi_presentati').delete().eq('id', id); if (error) throw error; await reloadAntic(); S._keepScroll = true; render(); }, 'Documento eliminato');
  },
  chiedi(o) { S.modal = { type: 'conferma', ...o }; render(); },
  esegui() { const m = S.modal; S.modal = null; render(); if (m && m.azione && UI[m.azione]) UI[m.azione](m.arg); },
  nonAutorizzato() { toast('Solo chi ha il permesso di eliminare (oggi Andrea e Miriam) può farlo', 5000); },
  chiediEliminaRata(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const r = S.data.rate.find(x => x.id === id); if (!r) return;
    UI.chiedi({ titolo: 'Eliminare questa registrazione?', bottone: 'Sì, elimina', azione: 'eliminaRata', arg: id,
      dettaglio: `<b>${esc(r.nome)}</b> · scadenza <b>${fmtD(r.scadenza)}</b> · <b>${eur2(r.importo)}</b>${r.nota ? '<div class="small muted">' + esc(r.nota) + '</div>' : ''}${r.stato === 'pagata' ? '<div class="small warn">Attenzione: è segnata come già pagata.</div>' : ''}` });
  },
  async eliminaRata(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => {
      const { data, error } = await S.sb.from('rate').delete().eq('id', id).select(); if (error) throw error;
      if (!data || !data.length) throw new Error('non eliminata: non hai il permesso, oppure non esiste più');
      await reloadRate(); S._keepScroll = true; render();
    }, 'Registrazione eliminata');
  },
  chiediEliminaDoc(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const d = (S.data.docF24 || []).find(x => x.id === id); if (!d) return;
    const legate = S.data.rate.filter(r => r.documento_id === id).length;
    UI.chiedi({ titolo: 'Eliminare questo PDF?', bottone: 'Sì, elimina', azione: 'eliminaDoc', arg: id, avviso: legate ? `Le ${legate} rate già inserite restano, ma perdono il collegamento al PDF. L'operazione non si può annullare.` : undefined,
      dettaglio: `<b>${esc(d.nome_file)}</b><div class="small muted">caricato da ${esc(d.caricato_da || '')} il ${fmtD(d.caricato_il)}</div>` });
  },
  async eliminaDoc(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => {
      const d = (S.data.docF24 || []).find(x => x.id === id); if (!d) return;
      const { data, error } = await S.sb.from('documenti_f24').delete().eq('id', id).select(); if (error) throw error;
      if (!data || !data.length) throw new Error('non eliminato: non hai il permesso, oppure non esiste più');
      await S.sb.storage.from('documenti').remove([d.percorso]);
      await reloadDocF24(); await reloadRate(); S._keepScroll = true; render();
    }, 'PDF eliminato');
  },
  async statoPiano(id, stato) {
    await guard(async () => { const { error } = await S.sb.from('piani').update({ stato, aggiornato_il: new Date().toISOString() }).eq('id', id); if (error) throw error; await reloadRate(); S._keepScroll = true; render(); }, 'Stato del piano aggiornato');
  },
  async nuovoPiano(form) {
    await guard(async () => {
      const f = new FormData(form); const g = k => (f.get(k) || '').toString().trim();
      const nome = g('nome'); let id = nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      if (!id) throw new Error('nome non valido'); if (S.data.piani.some(p => p.id === id)) id += '-' + Date.now().toString(36);
      const n = Number(g('n_rate')), cad = Number(g('cadenza_mesi')) || 1, rata = num(g('rata')), rata1 = num(g('rata1')), prima = g('prima_rata');
      if (!n || !rata || !prima) throw new Error('compila numero rate, importo e prima rata');
      const piano = { id, tipo: g('tipo'), nome, controparte: g('controparte') || null, descrizione: g('descrizione') || null, capitale_iniziale: num(g('capitale_iniziale')), n_rate: n, cadenza_mesi: cad, prima_rata: prima, rata, rata1, soglia_decadenza: g('soglia_decadenza') ? Number(g('soglia_decadenza')) : (g('tipo') === 'ader' ? (S.data.P.soglia_decadenza_ader || 8) : null), note: g('note') || null, stato: 'attivo', creato_da: chi() };
      if (g('data_erogazione')) piano.data_erogazione = g('data_erogazione');
      let r = await S.sb.from('piani').insert(piano); if (r.error) throw r.error;
      const rate = []; for (let i = 0; i < n; i++) rate.push({ id: id + '-' + (i + 1), piano_id: id, n: i + 1, scadenza: addMonths(prima, i * cad), importo: (i === 0 && rata1) ? rata1 : rata, stato: 'futura' });
      r = await S.sb.from('rate').insert(rate); if (r.error) throw r.error;
      S.modal = null; await reloadRate(); S.filtroRate = 'piani'; S._open = id; render();
    }, 'Piano creato');
  },
  async salvaSaldo(form) {
    await guard(async () => {
      const f = new FormData(form); const g = k => (f.get(k) || '').toString().trim();
      const row = { data: g('data'), banca: g('banca'), saldo_cc: num(g('saldo_cc')), anticipi_utilizzati: num(g('anticipi_utilizzati')), accordato_anticipi: num(g('accordato_anticipi')), fido_cc: num(g('fido_cc')), note: g('note') || null, inserito_da: chi() };
      const { error } = await S.sb.from('saldi_banca').upsert(row, { onConflict: 'data,banca' }); if (error) throw error;
      const r = await S.sb.from('saldi_banca').select('*').order('data', { ascending: false }).order('banca').limit(80); if (r.error) throw r.error; S.data.saldi = r.data; S._keepScroll = true; render();
    }, 'Saldo salvato');
  },
  chiediEliminaSaldo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const x = S.data.saldi.find(y => y.id === id); if (!x) return;
    UI.chiedi({ titolo: 'Eliminare questo saldo?', bottone: 'Sì, elimina', azione: 'eliminaSaldo', arg: id, dettaglio: `<b>${esc(x.banca)}</b> del ${fmtD(x.data)} · saldo c/c <b>${eur2(x.saldo_cc)}</b>` });
  },
  async eliminaSaldo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => { const { error } = await S.sb.from('saldi_banca').delete().eq('id', id); if (error) throw error; S.data.saldi = S.data.saldi.filter(s => s.id !== id); S._keepScroll = true; render(); }, 'Saldo eliminato');
  },
  async parametro(chiave, valore) {
    await guard(async () => { const v = num(valore); if (v == null) throw new Error('valore non numerico'); const { error } = await S.sb.from('parametri').update({ valore: v }).eq('chiave', chiave); if (error) throw error; S.data.P[chiave] = v; S.data.par.find(p => p.chiave === chiave).valore = v; }, 'Parametro salvato');
  },
  async caricaClienti() { if (S.clienti || S._clientiLoading) return; S._clientiLoading = true; try { S.clienti = await all('erp_conti', q => q.eq('tipo', 'C').order('descrizione')); S._keepScroll = true; render(); const i = document.querySelector('input[name=cliente]'); if (i) i.focus(); } catch (e) { toast('Clienti non caricati: ' + e.message); } S._clientiLoading = false; },
  async nuovaRegola(form) {
    await guard(async () => {
      const nome = form.cliente.value.trim(); const c = (S.clienti || []).find(x => x.descrizione === nome) || (S.clienti || []).find(x => x.descrizione.toLowerCase().startsWith(nome.toLowerCase()));
      if (!c) throw new Error('scegli un cliente dalla lista');
      const row = { conto: c.conto, giorni: Number(form.giorni.value) || 0, base: form.base.value, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() };
      const { error } = await S.sb.from('regole_incasso').upsert(row); if (error) throw error;
      S.data.regole = await all('regole_incasso'); S.data.R = {}; S.data.regole.forEach(r => S.data.R[r.conto] = r); arricchisci(); S._keepScroll = true; render();
    }, 'Regola salvata');
  },
  async regola(conto, campo, valore) {
    await guard(async () => { const patch = { aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }; patch[campo] = campo === 'giorni' ? (Number(valore) || 0) : valore; const { error } = await S.sb.from('regole_incasso').update(patch).eq('conto', conto); if (error) throw error; Object.assign(S.data.R[conto], patch); arricchisci(); }, 'Regola aggiornata');
  },
  async eliminaRegola(conto) {
    await guard(async () => { const { error } = await S.sb.from('regole_incasso').delete().eq('conto', conto); if (error) throw error; S.data.regole = S.data.regole.filter(r => r.conto !== conto); delete S.data.R[conto]; arricchisci(); S._keepScroll = true; render(); }, 'Regola eliminata');
  },
  async mappaConto(conto, voce) {
    await guard(async () => {
      if (!voce) { const { error } = await S.sb.from('mappa_conti').delete().eq('conto', conto); if (error) throw error; delete S.mappa.m[conto]; delete S.mappa.da[conto]; }
      else { const c = S.mappa.conti.find(x => x.conto === conto); const { error } = await S.sb.from('mappa_conti').upsert({ conto, voce, note: c ? c.descrizione : null, aggiornato_da: chi(), aggiornato_il: new Date().toISOString() }); if (error) throw error; S.mappa.m[conto] = voce; S.mappa.da[conto] = chi() + ' ' + fmtD(OGGI); }
      S.data.ce = await all('v_ce_mese'); S.data.sp = await all('v_sp_saldi'); S.data.stato = (await S.sb.rpc('stato_dati')).data || S.data.stato; S._keepScroll = true; render();
    }, 'Conto classificato');
  },
  async password(form) {
    const p1 = form.p1.value, p2 = form.p2.value;
    if (p1.length < 10) return toast('La password deve avere almeno 10 caratteri');
    if (p1 !== p2) return toast('Le due password non coincidono');
    await guard(async () => { const { error } = await S.sb.auth.updateUser({ password: p1 }); if (error) throw error; S.modal = null; S.setPwd = false; if (!S.data) start(); else render(); }, 'Password salvata');
  }
};

// ---------- Documenti di controllo e Centrale Rischi (v2.5) ----------
// Elenco dei documenti esterni da scaricare e caricare a date fisse (Centrale Rischi, visure, estratti conto, AdER, DURC...) e, per la Centrale Rischi,
// i dati del mese inseriti a mano. Sono DATI DI CONTROLLO: non cambiano saldi, liquidità, PFN né scadenziario. Tabelle doc_*, cr_* (script 14).
const MESI_IT = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const meseLabel = ms => ms ? MESI_IT[Number(String(ms).slice(5, 7)) - 1] + ' ' + String(ms).slice(0, 4) : '';
const ultimoGiornoMese = ms => isoLocal(new Date(Number(String(ms).slice(0, 4)), Number(String(ms).slice(5, 7)), 0));
const decStr = v => v == null || v === '' ? '' : String(v).replace('.', ',');
const nuovoId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const DOC_CAT = { cr: 'Centrale Rischi e visure', fisco: 'Fisco e contributi', banca: 'Banche', contabilita: 'Contabilità', altro: 'Altro' };
const DOC_FREQ = { mensile: 'mensile', trimestrale: 'trimestrale', quadrimestrale: 'ogni 4 mesi', semestrale: 'semestrale', annuale: 'annuale', una_tantum: 'una volta sola', evento: 'a evento' };
const DOC_STEP = { mensile: 1, trimestrale: 3, quadrimestrale: 4, semestrale: 6, annuale: 12 };
const DOC_REF = { mese: 'mese', trimestre: 'trimestre', quadrimestre: 'quadrimestre', semestre: 'semestre', anno: 'anno', scadenza: 'mese della scadenza' };
const DOC_EXT = /\.(pdf|png|jpe?g|docx?|xlsx?|csv|txt|eml|zip|p7m)$/i, DOC_ACCEPT = '.pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv,.txt,.eml,.zip,.p7m';
const DOC_PREAVVISO = 7; // giorni: da quanti giorni prima della scadenza il documento compare in «Oggi»
const CR_STATI = [['regolare', 'In regola'], ['sc_fino_90', 'Scaduto o sconfinante fino a 90 giorni'], ['sc_90_180', 'Scaduto o sconfinante da oltre 90 e fino a 180 giorni'], ['sc_oltre_180', 'Scaduto o sconfinante da oltre 180 giorni'], ['inad_prob', 'Inadempienza probabile'], ['sofferenza', 'Sofferenza']];
const CR_STATO_BREVE = { regolare: 'in regola', sc_fino_90: 'scaduto fino a 90 gg', sc_90_180: 'scaduto 90–180 gg', sc_oltre_180: 'scaduto oltre 180 gg', inad_prob: 'inadempienza probabile', sofferenza: 'sofferenza' };
const CR_GRAVITA = { regolare: 0, sc_fino_90: 1, sc_90_180: 2, sc_oltre_180: 3, inad_prob: 4, sofferenza: 5 };
const CR_CAT = { autoliquidante: 'Autoliquidante', scadenza: 'A scadenza', revoca: 'A revoca' };
const CR_TIPO = { export: 'Export', altro: 'Altro' };
const CR_GRUPPI = { anticipi: 'Anticipi', cassa: 'Fidi di cassa', finanziamenti: 'Finanziamenti a medio-lungo' };
const SOGLIA_CONF_CR = 500, SOGLIA_UTILIZZO_CR = 85; // € di differenza tra CR e Fiammetta; % di utilizzo oltre la quale il semaforo è arancione
const DOC_VUOTO = { ok: false, tipi: [], scad: [], cr: [], righe: [], gar: [], sca: [], ric: [] };
const DOC = () => (S.data && S.data.doc) || DOC_VUOTO;
async function caricaDoc(genera) {
  try {
    if (genera) { const g = await S.sb.rpc('doc_genera', { orizzonte: 90 }); if (g.error) console.warn('doc_genera', g.error.message); }
    const [tipi, scad, cr, righe, gar, sca, ric] = await Promise.all([
      all('doc_tipi', q => q.order('ordine').order('nome')), all('doc_scadenze', q => q.order('scadenza', { nullsFirst: false }).order('creato_il')),
      all('cr_mesi', q => q.order('mese', { ascending: false })), all('cr_righe', q => q.order('mese').order('ordine')), all('cr_garanzie', q => q.order('mese').order('ordine')),
      all('cr_scaduti', q => q.order('mese').order('ordine')), all('cr_richieste', q => q.order('mese').order('ordine'))]);
    return { ok: true, tipi, scad, cr, righe, gar, sca, ric };
  } catch (e) { console.warn('documenti di controllo non disponibili (script 14 non installato?)', e); return DOC_VUOTO; }
}
async function reloadDoc() { S.data.doc = await caricaDoc(false); S._crConf = null; }
const d10 = v => v ? String(v).slice(0, 10) : null;
const quandoDoc = gg => gg == null ? '' : gg < 0 ? `in ritardo di ${-gg} ${-gg === 1 ? 'giorno' : 'giorni'}` : gg === 0 ? 'scade oggi' : gg === 1 ? 'scade domani' : `tra ${gg} giorni`;
// Scadenze con il loro documento: k = da_caricare | ritardo | caricato | dati (caricato, dati da inserire) | saltato; aperta = ancora da caricare e documento non sospeso
function docElenco() {
  const D = DOC(), T = new Map(D.tipi.map(t => [t.id, t]));
  return D.scad.map(s => { const t = T.get(s.tipo_id) || { id: s.tipo_id, nome: s.tipo_id, natura: 'ricorrente', attivo: true, responsabile: '' }, scad = d10(s.scadenza);
    const k = s.stato === 'saltato' ? 'saltato' : s.stato === 'caricato' ? (s.dati === 'da_inserire' ? 'dati' : 'caricato') : (scad && scad < OGGI ? 'ritardo' : 'da_caricare');
    return { ...s, t, k, scad, gg: scad ? giorni(OGGI, scad) : null, aperta: s.stato === 'da_caricare' && t.attivo !== false && t.natura !== 'evento' }; });
}
const docNome = s => s.t.natura === 'evento' ? (s.titolo || s.t.nome) : s.t.nome + (s.periodo_etichetta ? ' · ' + s.periodo_etichetta : '');
// Termini di risposta dei documenti evento (PEC, lettere): compaiono in «Oggi» finché non sono segnati come fatti
const docTermini = () => docElenco().filter(s => s.t.natura === 'evento' && s.termine && !s.termine_fatto_il && s.t.attivo !== false).map(s => ({ ...s, ggT: giorni(OGGI, d10(s.termine)) })).sort((a, b) => a.ggT - b.ggT);
function docAvvisi() {
  const el = docElenco(), aperte = el.filter(s => s.aperta), term = docTermini();
  const rit = aperte.filter(s => s.k === 'ritardo'), presto = aperte.filter(s => s.k === 'da_caricare' && s.gg <= DOC_PREAVVISO);
  const termUrg = term.filter(s => s.ggT <= DOC_PREAVVISO), dati = el.filter(s => s.k === 'dati' && s.t.attivo !== false);
  return { aperte, rit, presto, term, termUrg, dati, n: rit.length + presto.length + termUrg.length };
}
const docBadge = () => { try { const a = DOC().ok ? docAvvisi() : null; return a && a.n ? ` <span class="nb" title="Documenti in ritardo o in scadenza nei prossimi ${DOC_PREAVVISO} giorni">${a.n}</span>` : ''; } catch (e) { return ''; } };
// Avviso in «Oggi» (per Andrea e per Miriam): documenti in ritardo o in scadenza entro 7 giorni e termini di risposta alle banche
function docAlertOggi() {
  const D = DOC(); if (!D.ok) return '';
  const a = docAvvisi(); if (!a.n) return '';
  const righe = [
    ...a.rit.map(s => ({ o: s.gg, h: `<b>${esc(docNome(s))}</b> · entro il ${fmtD(s.scad)}, <span class="bad">${quandoDoc(s.gg)}</span>${s.t.responsabile ? ` <span class="muted">(${esc(s.t.responsabile)})</span>` : ''}` })),
    ...a.presto.map(s => ({ o: s.gg, h: `<b>${esc(docNome(s))}</b> · entro il ${fmtD(s.scad)} (${quandoDoc(s.gg)})${s.t.responsabile ? ` <span class="muted">(${esc(s.t.responsabile)})</span>` : ''}` })),
    ...a.termUrg.map(s => ({ o: s.ggT, h: `<b>Rispondere entro il ${fmtD(d10(s.termine))}</b> · ${esc(docNome(s))}${s.banca ? ' · ' + esc(s.banca) : ''}, ${s.ggT < 0 ? `<span class="bad">${quandoDoc(s.ggT)}</span>` : quandoDoc(s.ggT)}` }))
  ].sort((x, y) => x.o - y.o);
  const grave = a.rit.length || a.termUrg.some(s => s.ggT < 0);
  return `<div class="alert ${grave ? 'bad' : ''}"><b>Documenti di controllo: ${a.n === 1 ? '1 da caricare o da rispettare' : a.n + ' da caricare o da rispettare'}</b> (${a.rit.length ? a.rit.length + ' in ritardo · ' : ''}scadenza entro ${DOC_PREAVVISO} giorni). ${link('Vai ai documenti', 'documenti')}
    <ul class="dl">${righe.slice(0, 6).map(r => `<li>${r.h}</li>`).join('')}${righe.length > 6 ? `<li class="muted">… e altri ${righe.length - 6}</li>` : ''}</ul></div>`;
}
// Regola di scadenza di un documento, a parole
function docRegola(t) {
  if (t.natura === 'evento') return t.giorni_preavviso ? `a evento · con la data di revisione, promemoria ${t.giorni_preavviso} giorni prima` : 'a evento: si aggiunge quando arriva';
  if (t.frequenza === 'una_tantum') return 'una volta sola';
  const g = t.ancora ? Number(String(t.ancora).slice(8, 10)) : t.giorno, passo = DOC_STEP[t.frequenza] || 1, mesiL = [];
  const m0 = t.ancora ? Number(String(t.ancora).slice(5, 7)) : t.mese_rif;
  if (passo > 1 && m0) for (let m = m0; m < m0 + 12; m += passo) mesiL.push(MESI_IT[(m - 1) % 12]);
  const entro = g == null ? '' : g >= 31 ? 'entro fine mese' : 'entro il ' + g;
  const dopo = t.periodo_ref === 'scadenza' || !t.mesi_dopo ? '' : t.mesi_dopo === 1 ? ` del mese successivo al ${DOC_REF[t.periodo_ref]}` : ` del ${t.mesi_dopo}° mese successivo al ${DOC_REF[t.periodo_ref]}`;
  if (!t.ancora && (t.mese_rif == null || t.giorno == null)) return `${DOC_FREQ[t.frequenza]} · <b class="warn">data da impostare</b>`;
  return `${DOC_FREQ[t.frequenza]}${mesiL.length ? ' (' + mesiL.join(', ') + ')' : ''} · ${entro}${dopo}`;
}
// Spiegazioni al passaggio del mouse
GL.push(
  ['documenti di controllo', "Elenco dei documenti esterni da scaricare e caricare a date fisse (Centrale Rischi, visure, estratti conto, AdER, DURC...), per tenere sotto controllo che cosa vedono le banche di Magikal. Sono dati di controllo: non cambiano saldi, liquidità, PFN né scadenziario."],
  ['da caricare', "Scadenza aperta: il documento va scaricato e caricato qui entro la data indicata."],
  ['in ritardo', "La data di scadenza è passata e il documento non è stato caricato (né saltato con un motivo)."],
  ['caricato', "File caricato: la scadenza è chiusa. Non serve nessuna conferma separata."],
  ['caricato · dati da inserire', "Il file è caricato (scadenza chiusa) ma i dati del mese vanno ancora inseriti nel modulo. È un promemoria, non un ritardo."],
  ['saltato', "Scadenza non rispettata di proposito: resta scritto il motivo."],
  ['carica file', "Carica il documento sulla scadenza: la scadenza risulta fatta."],
  ['salta', "Segna la scadenza come saltata, scrivendo il motivo."],
  ['inserisci i dati', "Apre il modulo con i dati della Centrale Rischi del mese, già compilato con le righe del mese precedente."],
  ['accordato', "Importo massimo che la banca ha concesso su quella linea, come risulta dalla Centrale Rischi."],
  ['accordato operativo', "Parte dell'accordato che la banca consente davvero di usare. Se l'utilizzato lo supera c'è uno sconfino."],
  ['utilizzato', "Importo realmente usato su quella linea, come risulta dalla Centrale Rischi a fine mese."],
  ['sconfino', "Quanto l'utilizzato supera l'accordato operativo: massimo tra zero e (utilizzato − accordato operativo), calcolato da Fiammetta riga per riga."],
  ['sconfinamenti', "Somma degli sconfini delle righe del mese: per ogni rapporto, quanto l'utilizzato supera l'accordato operativo."],
  ['saldo medio', "Saldo medio del mese del rapporto (solo per i rapporti a revoca, come i fidi di cassa)."],
  ['importo garantito', "Parte dell'esposizione coperta da una garanzia (per esempio la fideiussione dei soci)."],
  ['stato del rapporto', "Classificazione della banca in Centrale Rischi: in regola, scaduto o sconfinante da meno di 90 giorni, da 90 a 180, oltre 180, inadempienza probabile, sofferenza."],
  ['stato peggiore', "Lo stato peggiore tra i rapporti. Da «scaduto o sconfinante da oltre 90 giorni» in su il semaforo è rosso."],
  [/^utilizzo( %)?$/, "Utilizzato diviso accordato. Sopra l'85% in totale il semaforo diventa arancione."],
  ['mesi puliti', "Mesi consecutivi, fino all'ultimo, senza sconfinamenti, senza stati diversi da «in regola» e senza crediti scaduti impagati."],
  ['semaforo', "Rosso: rapporto scaduto o sconfinante da oltre 90 giorni (o peggio). Arancione: c'è uno sconfino, un credito scaduto impagato, un rapporto scaduto da meno di 90 giorni oppure l'utilizzo totale supera l'85%. Verde: nessuna di queste."],
  ['come ci vedono le banche', "Quello che risulta alle banche, dalla Centrale Rischi di Banca d'Italia: accordato, utilizzato, sconfini e stato dei rapporti, mese per mese, con il confronto con la contabilità di Fiammetta."],
  [/^confronto con fiammetta/, "Utilizzato della Centrale Rischi a fine mese confrontato con il saldo contabile di Fiammetta alla stessa data, e accordato della CR con i fidi inseriti in Fiammetta. Oltre 500 € di differenza il confronto va verificato."],
  ['prima informazione', "Richiesta di una banca alla Centrale Rischi su Magikal, di solito quando valuta un nuovo affidamento."]
);
// ---- Pagina «Documenti» ----
const pillDoc = s => ({ da_caricare: '<span class="pill plain">da caricare</span>', ritardo: '<span class="pill bad">in ritardo</span>', caricato: '<span class="pill good">caricato</span>', dati: '<span class="pill warn">caricato · dati da inserire</span>', saltato: '<span class="pill plain">saltato</span>' }[s.k]);
const btnFile = s => s.file_percorso ? `<button class="btn sm" onclick="UI.docApri('${s.id}')">Apri file</button>` : '';
function pageDocumenti() {
  const D = DOC();
  if (!D.ok) return `<div class="head"><h2>Documenti di controllo</h2></div><div class="alert bad"><b>L'archivio dei documenti non è ancora installato nel database.</b> Va lanciato una volta lo script 14 (fiammetta-14-documenti-controllo.sql) dall'editor SQL di Supabase; poi questa pagina si attiva da sola.</div>`;
  const tab = S.docTab || 'da_fare', A = docAvvisi(), el = docElenco();
  const tabs = [['da_fare', 'Da fare' + (A.aperte.length + A.dati.length + A.term.length ? ` (${A.aperte.length + A.dati.length + A.term.length})` : '')], ['archivio', 'Archivio'], ['eventi', 'Comunicazioni e documenti evento'], ['elenco', 'Elenco dei documenti']];
  const riga = s => `<tr class="${s.k === 'ritardo' ? 'zrr' : ''}"><td>${esc(docNome(s))}${s.t.dove_si_scarica ? `<span class="d2">${esc(s.t.dove_si_scarica)}</span>` : ''}${s.nota ? `<span class="d2">${esc(s.nota)}</span>` : ''}</td>
    <td class="nowrap ${s.k === 'ritardo' ? 'bad' : ''}">${fmtD(s.scad)}<span class="d2 ${s.k === 'ritardo' ? 'rit' : ''}">${quandoDoc(s.gg)}</span></td><td>${esc(s.t.responsabile || '')}</td><td>${pillDoc(s)}</td>
    <td class="right"><button class="btn sm primary" onclick="UI.docCarica('${s.id}')">Carica file</button> <button class="btn sm" onclick="UI.docSalta('${s.id}')">Salta</button></td></tr>`;
  let corpo = '';
  if (tab === 'da_fare') {
    const kp = [kpiBox('In ritardo', String(A.rit.length), 'scadenza passata, file non caricato', A.rit.length ? 'bad' : 'good'), kpiBox('Da caricare entro ' + DOC_PREAVVISO + ' giorni', String(A.presto.length), 'compaiono anche in «Oggi»', A.presto.length ? 'warn' : ''), kpiBox('Da caricare in tutto', String(A.aperte.length), 'scadenze aperte dei prossimi 90 giorni'), kpiBox('Dati da inserire', String(A.dati.length), 'file caricato, modulo da compilare', A.dati.length ? 'warn' : '')];
    const aperte = A.aperte.slice().sort((a, b) => a.scad.localeCompare(b.scad));
    corpo = `<div class="card" style="margin-bottom:12px"><div class="row4">${kp.join('')}</div></div>
    <div class="card"><h3>Da caricare</h3>${aperte.length ? `<div class="scroll"><table class="resp"><tr><th>Documento</th><th>Entro</th><th>Chi</th><th>Stato</th><th></th></tr>${aperte.map(riga).join('')}</table></div>` : '<div class="muted">Niente da caricare: tutto in regola.</div>'}
      <div class="small muted" style="margin-top:8px">Caricando il file la scadenza risulta fatta: non serve nessuna conferma. «Salta» chiede il motivo e lascia traccia.</div></div>
    ${A.dati.length ? `<div class="card" style="margin-top:12px"><h3>Caricati, con dati da inserire</h3><div class="scroll"><table class="resp"><tr><th>Documento</th><th>Caricato</th><th>Stato</th><th></th></tr>${A.dati.map(s => `<tr><td>${esc(docNome(s))}</td><td class="nowrap">${fmtD(s.caricato_il)}<span class="d2">${esc(s.caricato_da || '')}</span></td><td>${pillDoc(s)}</td><td class="right">${btnFile(s)} <button class="btn sm primary" onclick="UI.crApri('${s.periodo}-01','${s.id}')">Inserisci i dati</button></td></tr>`).join('')}</table></div><div class="small muted" style="margin-top:8px">È un promemoria, non un ritardo: la scadenza è già chiusa.</div></div>` : ''}
    ${A.term.length ? `<div class="card" style="margin-top:12px"><h3>Termini di risposta alle banche</h3><div class="scroll"><table class="resp"><tr><th>Documento</th><th>Entro</th><th>Banca</th><th></th></tr>${A.term.map(s => `<tr class="${s.ggT < 0 ? 'zrr' : ''}"><td>${esc(docNome(s))}${s.data_revisione ? `<span class="d2">revisione del ${fmtD(d10(s.data_revisione))}</span>` : ''}${s.nota ? `<span class="d2">${esc(s.nota)}</span>` : ''}</td><td class="nowrap ${s.ggT < 0 ? 'bad' : ''}">${fmtD(d10(s.termine))}<span class="d2 ${s.ggT < 0 ? 'rit' : ''}">${quandoDoc(s.ggT)}</span></td><td>${esc(s.banca || '')}</td><td class="right">${btnFile(s)} <button class="btn sm primary" onclick="UI.docTermineFatto('${s.id}')">Fatto</button></td></tr>`).join('')}</table></div></div>` : ''}`;
  } else if (tab === 'archivio') {
    const f = S.docFiltro || '', tipi = D.tipi.filter(t => t.natura === 'ricorrente');
    const arch = el.filter(s => s.t.natura === 'ricorrente' && s.stato !== 'da_caricare' && (!f || s.tipo_id === f)).sort((a, b) => String(b.scad || '').localeCompare(String(a.scad || '')));
    corpo = `<div class="card"><div class="row" style="margin-bottom:10px"><div class="field" style="max-width:420px"><label>Documento</label><select onchange="UI.docFiltro(this.value)"><option value="">Tutti</option>${tipi.map(t => `<option value="${esc(t.id)}" ${f === t.id ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></div></div>
      ${arch.length ? `<div class="scroll"><table class="resp"><tr><th>Documento</th><th>Scadenza</th><th>Stato</th><th>Caricato</th><th></th></tr>${arch.map(s => `<tr><td>${esc(docNome(s))}${s.nota ? `<span class="d2">${esc(s.nota)}</span>` : ''}${s.motivo ? `<span class="d2">motivo: ${esc(s.motivo)}</span>` : ''}</td><td class="nowrap">${fmtD(s.scad)}</td><td>${pillDoc(s)}${s.stato === 'caricato' && !s.file_percorso ? '<span class="d2">senza file</span>' : ''}</td><td class="nowrap">${s.caricato_il ? fmtD(s.caricato_il) + `<span class="d2">${esc(s.caricato_da || '')}${s.file_nome ? ' · ' + esc(s.file_nome) : ''}</span>` : ''}</td>
        <td class="right">${btnFile(s)} ${s.stato === 'caricato' ? `<button class="btn sm" onclick="UI.docCarica('${s.id}')">${s.file_percorso ? 'Sostituisci file' : 'Carica file'}</button>` : ''} ${s.t.modulo === 'cr' && s.stato === 'caricato' ? `<button class="btn sm ${s.dati === 'da_inserire' ? 'primary' : ''}" onclick="UI.crApri('${s.periodo}-01','${s.id}')">${s.dati === 'da_inserire' ? 'Inserisci i dati' : 'Dati CR'}</button>` : ''} ${s.stato === 'saltato' ? `<button class="btn sm" onclick="UI.docRiapri('${s.id}')">Riapri</button>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="muted">Nessun documento caricato o saltato finora.</div>'}</div>`;
  } else if (tab === 'eventi') {
    const ev = el.filter(s => s.t.natura === 'evento').sort((a, b) => String(d10(b.data_documento) || d10(b.creato_il)).localeCompare(String(d10(a.data_documento) || d10(a.creato_il))));
    corpo = `<div class="card"><div class="head" style="margin-bottom:8px"><h3 style="margin:0">PEC, lettere e delibere delle banche</h3><button class="btn primary" onclick="UI.docEvento()">Aggiungi documento</button></div>
      ${ev.length ? `<div class="scroll"><table class="resp"><tr><th>Data</th><th>Documento</th><th>Banca</th><th>Termine</th><th></th></tr>${ev.map(s => { const aperto = s.termine && !s.termine_fatto_il, gg = s.termine ? giorni(OGGI, d10(s.termine)) : null;
        return `<tr><td class="nowrap">${fmtD(d10(s.data_documento))}</td><td>${esc(docNome(s))}<span class="d2">${esc(s.t.nome)}${s.data_revisione ? ' · revisione del ' + fmtD(d10(s.data_revisione)) : ''}</span>${s.nota ? `<span class="d2">${esc(s.nota)}</span>` : ''}${s.file_percorso ? '' : '<span class="d2">senza file</span>'}</td><td>${esc(s.banca || '')}</td>
        <td class="nowrap ${aperto && gg < 0 ? 'bad' : ''}">${s.termine ? fmtD(d10(s.termine)) + (aperto ? `<span class="d2 ${gg < 0 ? 'rit' : ''}">${quandoDoc(gg)}</span>` : `<span class="d2">fatto il ${fmtD(s.termine_fatto_il)}${s.termine_fatto_da ? ' · ' + esc(s.termine_fatto_da) : ''}</span>`) : '<span class="muted">–</span>'}</td>
        <td class="right">${btnFile(s)} ${s.file_percorso ? '' : `<button class="btn sm" onclick="UI.docCarica('${s.id}')">Allega file</button>`} ${aperto ? `<button class="btn sm primary" onclick="UI.docTermineFatto('${s.id}')">Fatto</button>` : s.termine ? `<button class="btn sm ghost" onclick="UI.docTermineRiapri('${s.id}')">riapri</button>` : ''} <button class="btn sm" onclick="UI.docEvento('${s.id}')">Modifica</button>${puoElim() ? ` <button class="btn sm danger" onclick="UI.chiediEliminaEvento('${s.id}')">elimina</button>` : ''}</td></tr>`; }).join('')}</table></div>` : '<div class="muted">Nessun documento registrato. Quando arriva una PEC o una lettera dalla banca, aggiungila qui con la data e, se c\'è, il termine entro cui rispondere: comparirà in «Oggi».</div>'}</div>`;
  } else {
    const prossima = t => { const s = el.filter(x => x.tipo_id === t.id && x.aperta).sort((a, b) => a.scad.localeCompare(b.scad))[0]; return s ? `${fmtD(s.scad)}<span class="d2">${esc(s.periodo_etichetta || '')}</span>` : '<span class="muted">–</span>'; };
    const gruppo = cat => { const L = D.tipi.filter(t => t.categoria === cat); return L.length ? `<tr class="grp"><td colspan="6">${DOC_CAT[cat]}</td></tr>` + L.map(t => `<tr class="${t.attivo ? '' : 'muted'}"><td>${esc(t.nome)}${t.attivo ? '' : ' <span class="pill plain">sospeso</span>'}${t.nota ? `<span class="d2">${esc(t.nota)}</span>` : ''}</td><td>${docRegola(t)}</td><td>${esc(t.responsabile || '')}</td><td class="small">${esc(t.dove_si_scarica || '')}</td><td class="nowrap">${t.natura === 'evento' ? '<span class="muted">a evento</span>' : prossima(t)}</td>
      <td class="right"><button class="btn sm" onclick="UI.docTipo('${esc(t.id)}')">Modifica</button> <button class="btn sm ghost" onclick="UI.docTipoToggle('${esc(t.id)}')">${t.attivo ? 'Sospendi' : 'Riattiva'}</button>${puoElim() ? ` <button class="btn sm danger" onclick="UI.chiediEliminaTipo('${esc(t.id)}')">elimina</button>` : ''}</td></tr>`).join('') : ''; };
    corpo = `<div class="card"><div class="head" style="margin-bottom:8px"><h3 style="margin:0">Documenti da tenere sotto controllo</h3><button class="btn primary" onclick="UI.docTipo()">Nuovo documento</button></div>
      <div class="scroll"><table class="resp"><tr><th>Documento</th><th>Quando</th><th>Chi</th><th>Dove si scarica</th><th>Prossima scadenza</th><th></th></tr>${Object.keys(DOC_CAT).map(gruppo).join('')}</table></div>
      <div class="small muted" style="margin-top:8px">Le scadenze si creano da sole, una per periodo (fino a 90 giorni in avanti). «Sospendi» ferma le nuove scadenze e gli avvisi di quel documento. Se cambi la regola, le scadenze future non ancora toccate vengono ricalcolate.</div></div>`;
  }
  return `<div class="head"><h2>Documenti di controllo</h2><span class="small muted">per tenere sotto controllo che cosa vedono le banche di Magikal · ${link('come ci vedono le banche', 'banche', 'cr')}</span></div>
  <div class="memo"><b>Promemoria interno.</b> Questi documenti e i dati della Centrale Rischi non cambiano saldi, liquidità, PFN né scadenziario.</div>
  <div class="tabs">${tabs.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" onclick="UI.docTab('${k}')">${l}</button>`).join('')}</div>${corpo}`;
}

// ---- Finestre (modali) dei documenti ----
const docBanche = () => [...new Set([...(S.data.anagBanche || []).map(b => nomeBanca(b.descrizione)).filter(b => b !== 'Altro' && b !== 'Cassa contanti'), ...DOC().righe.map(r => r.banca), ...DOC().ric.map(r => r.intermediario), 'Banca Veneto Centrale'])].sort();
const campoNum = (n, v, ph, extra) => `<input name="${n}" inputmode="decimal" data-dec="2" value="${esc(decStr(v))}" ${ph ? `placeholder="${esc(ph)}"` : ''} ${extra || ''}>`;
function modalDoc(M) {
  const D = DOC();
  if (M.type === 'doc_up') {
    const s = docElenco().find(x => x.id === M.id); if (!s) return '<h2>Scadenza non trovata</h2>';
    const sost = !!s.file_percorso;
    return `<h2>${sost ? 'Sostituisci il file' : s.t.natura === 'evento' ? 'Allega il file' : 'Carica il documento'}</h2>
    <p class="small muted" style="margin-top:0"><b>${esc(docNome(s))}</b>${s.scad ? ' · entro il ' + fmtD(s.scad) : ''}${s.t.dove_si_scarica ? '<br>Dove si scarica: ' + esc(s.t.dove_si_scarica) : ''}</p>
    ${s.t.natura === 'evento' ? '' : `<div class="memo" style="margin-bottom:10px">Il file resta collegato alla scadenza e si riapre quando serve. <b>Caricandolo la scadenza risulta fatta</b>: non serve nessun altro passaggio.${s.t.modulo === 'cr' && s.dati !== 'completo' ? ' Subito dopo si inseriscono i dati del mese.' : ''}</div>`}
    <form onsubmit="event.preventDefault();UI.docSalvaFile(this,'${s.id}')"><div class="field"><label>File (PDF, immagine, Word, Excel, CSV, PEC .eml, ZIP · massimo 10 MB)</label><input name="file" type="file" accept="${DOC_ACCEPT}" required></div>
    <div class="field"><label>Nota (facoltativo)</label><input name="nota" value="${esc(s.nota || '')}" placeholder="es. richiesto il 24/11 sul portale"></div>
    <div class="row"><button class="btn primary">${sost ? 'Sostituisci' : 'Carica'}</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  if (M.type === 'doc_salta') {
    const s = docElenco().find(x => x.id === M.id); if (!s) return '<h2>Scadenza non trovata</h2>';
    return `<h2>Salta questa scadenza</h2><p class="small muted" style="margin-top:0"><b>${esc(docNome(s))}</b> · entro il ${fmtD(s.scad)}</p>
    <form onsubmit="event.preventDefault();UI.docSaltaSalva(this,'${s.id}')"><div class="field"><label>Perché si salta? (resta scritto)</label><input name="motivo" required placeholder="es. richiesta unica per il periodo, già caricata"></div>
    <div class="row"><button class="btn primary">Segna come saltato</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  if (M.type === 'doc_evento') {
    const s = M.id ? docElenco().find(x => x.id === M.id) : null, tipiEv = D.tipi.filter(t => t.natura === 'evento' && (t.attivo || (s && s.tipo_id === t.id)));
    const tsel = s ? s.tipo_id : (tipiEv[0] && tipiEv[0].id), tt = tipiEv.find(t => t.id === tsel) || {};
    return `<h2>${s ? 'Modifica il documento' : 'Aggiungi un documento'}</h2><p class="small muted" style="margin-top:0">PEC, lettere, delibere o contratti di affidamento. Con il termine per rispondere il documento compare in «Oggi» finché non lo segni come fatto.</p>
    <form onsubmit="event.preventDefault();UI.docSalvaEvento(this,'${s ? s.id : ''}')">
    <div class="field"><label>Tipo</label><select name="tipo" onchange="UI.docEventoTipo(this)">${tipiEv.map(t => `<option value="${esc(t.id)}" data-prev="${t.giorni_preavviso || ''}" ${t.id === tsel ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></div>
    <div class="field"><label>Oggetto</label><input name="titolo" required value="${esc(s ? s.titolo || '' : '')}" placeholder="es. PEC BPER: sospensione degli affidamenti e richiesta di rientro"></div>
    <div class="row"><div class="field"><label>Data del documento</label><input name="data_documento" type="date" value="${s ? d10(s.data_documento) || '' : OGGI}" required></div><div class="field"><label>Banca</label><input name="banca" list="dl-doc-banche" value="${esc(s ? s.banca || '' : '')}" autocomplete="off"><datalist id="dl-doc-banche">${docBanche().map(b => `<option value="${esc(b)}"></option>`).join('')}</datalist></div></div>
    <div class="row"><div class="field"><label>Termine per rispondere (facoltativo)</label><input name="termine" type="date" value="${s ? d10(s.termine) || '' : ''}"></div>
    <div class="field rev" style="${tt.giorni_preavviso ? '' : 'display:none'}"><label>Data di revisione (promemoria <span class="prev">${tt.giorni_preavviso || ''}</span> giorni prima)</label><input name="revisione" type="date" value="${s ? d10(s.data_revisione) || '' : ''}"></div></div>
    <div class="field"><label>Nota (facoltativo)</label><input name="nota" value="${esc(s ? s.nota || '' : '')}"></div>
    <div class="field"><label>${s && s.file_percorso ? 'Sostituisci il file (facoltativo)' : 'File (facoltativo, massimo 10 MB)'}</label><input name="file" type="file" accept="${DOC_ACCEPT}"></div>
    <div class="row"><button class="btn primary">${s ? 'Salva le modifiche' : 'Aggiungi'}</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  if (M.type === 'doc_tipo') {
    const t = M.id ? D.tipi.find(x => x.id === M.id) : null, ev = t ? t.natura === 'evento' : false, v = (k, d) => t && t[k] != null ? t[k] : d;
    const sel = (opts, cur) => Object.entries(opts).map(([k, l]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const persone = ['Andrea', 'Miriam', 'Commercialista', ...new Set(D.tipi.map(x => x.responsabile).filter(Boolean))].filter((x, i, a) => a.indexOf(x) === i);
    return `<h2>${t ? 'Modifica il documento' : 'Nuovo documento da tenere sotto controllo'}</h2>
    <form onsubmit="event.preventDefault();UI.docTipoSalva(this,'${t ? esc(t.id) : ''}')">
    <div class="row"><div class="field" style="flex:2 1 260px"><label>Nome</label><input name="nome" required value="${esc(v('nome', ''))}" placeholder="es. Visura camerale"></div><div class="field"><label>Gruppo</label><select name="categoria">${sel(DOC_CAT, v('categoria', 'altro'))}</select></div></div>
    <div class="row"><div class="field"><label>Natura</label><select name="natura" ${t ? 'disabled' : ''} onchange="UI.docTipoNatura(this.form)"><option value="ricorrente" ${!ev ? 'selected' : ''}>Ricorrente (a date fisse)</option><option value="evento" ${ev ? 'selected' : ''}>A evento (si aggiunge quando arriva)</option></select></div>
      <div class="field"><label>Responsabile</label><input name="responsabile" list="dl-doc-resp" value="${esc(v('responsabile', 'Andrea'))}"><datalist id="dl-doc-resp">${persone.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist></div></div>
    <div class="field"><label>Dove si scarica</label><input name="dove_si_scarica" value="${esc(v('dove_si_scarica', ''))}" placeholder="es. home banking, portale, commercialista"></div>
    <div class="ric" style="${ev ? 'display:none' : ''}"><div class="memo" style="margin-bottom:8px"><b>Quando.</b> Una scadenza per periodo. Esempi: Centrale Rischi = mensile, giorno 10, 2 mesi dopo il mese; estratto conto = trimestrale, giorno 20, 1 mese dopo il trimestre.</div>
    <div class="row"><div class="field"><label>Frequenza</label><select name="frequenza" onchange="UI.docTipoNatura(this.form)">${sel({ mensile: 'Mensile', trimestrale: 'Trimestrale', quadrimestrale: 'Ogni 4 mesi', semestrale: 'Semestrale', annuale: 'Annuale', una_tantum: 'Una volta sola' }, v('frequenza', 'mensile'))}</select></div>
      <div class="field"><label>Entro il giorno (31 = fine mese)</label><input name="giorno" type="number" min="1" max="31" value="${esc(v('giorno', ''))}"></div>
      <div class="field fm"><label>Primo mese dell'anno</label><select name="mese_rif"><option value="">—</option>${MESI_IT.map((m, i) => `<option value="${i + 1}" ${Number(v('mese_rif', 0)) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label>Mesi dopo la fine del periodo</label><input name="mesi_dopo" type="number" min="0" max="12" value="${esc(v('mesi_dopo', 0))}"></div>
      <div class="field"><label>Il documento si riferisce a</label><select name="periodo_ref">${sel(DOC_REF, v('periodo_ref', 'mese'))}</select></div></div>
    <div class="row"><div class="field"><label>Data nota di una scadenza (facoltativo)</label><input name="ancora" type="date" value="${d10(v('ancora', '')) || ''}"></div>
      <div class="field"><label>Genera le scadenze dal</label><input name="genera_dal" type="date" value="${d10(v('genera_dal', OGGI)) || OGGI}"></div></div>
    <div class="small muted" style="margin:-4px 0 10px">Con una data nota (es. scadenza del DURC in corso) le altre seguono la frequenza e «primo mese» e «giorno» non servono. Le scadenze prima di «genera dal» non vengono create.</div></div>
    <div class="evt" style="${ev ? '' : 'display:none'}"><div class="field"><label>Promemoria prima della data di revisione (giorni, facoltativo)</label><input name="giorni_preavviso" type="number" min="1" max="365" value="${esc(v('giorni_preavviso', ''))}" placeholder="es. 60"></div></div>
    <div class="field"><label>Nota</label><input name="nota" value="${esc(v('nota', ''))}"></div>
    <div class="row"><button class="btn primary">${t ? 'Salva le modifiche' : 'Aggiungi'}</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  if (M.type === 'doc_crmese') {
    const mesi = D.cr.map(m => d10(m.mese)); const def = (() => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() - 2); return isoLocal(t).slice(0, 7); })();
    return `<h2>Inserisci i dati di un mese</h2><p class="small muted" style="margin-top:0">Per ricostruire lo storico (fino a 36 mesi) o inserire un mese senza scadenza. Il modulo si apre già compilato con le righe del mese più vicino già inserito.</p>
    <form onsubmit="event.preventDefault();UI.crNuovoMeseVai(this)"><div class="field"><label>Mese della Centrale Rischi</label><input name="mese" type="month" value="${def}" max="${OGGI.slice(0, 7)}" required></div>
    ${mesi.length ? `<div class="small muted" style="margin-bottom:8px">Già inseriti: ${mesi.map(m => meseLabel(m)).join(', ')}.</div>` : ''}
    <div class="row"><button class="btn primary">Apri il modulo</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
  }
  if (M.type === 'doc_cr') return modalCR(M);
  return '';
}
// ---- Centrale Rischi: modulo di inserimento ----
const optS = (opts, cur) => opts.map(([k, l]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
const crRigaH = r => `<tr class="cr-r" data-id="${esc(r.id || '')}"><td><input name="banca" list="dl-cr-banche" value="${esc(r.banca || '')}" autocomplete="off"></td><td><input name="descrizione" value="${esc(r.descrizione || '')}" placeholder="es. Anticipi export"></td>
  <td><select name="categoria" onchange="UI.crCalc()">${optS(Object.entries(CR_CAT), r.categoria || 'autoliquidante')}</select></td><td><select name="tipo">${optS(Object.entries(CR_TIPO), r.tipo || 'altro')}</select></td>
  <td><select name="stato_rapporto">${optS(CR_STATI.map(([k]) => [k, CR_STATO_BREVE[k]]), r.stato_rapporto || 'regolare')}</select></td>
  <td>${campoNum('accordato', r.accordato, '', 'oninput="UI.crCalc()"')}</td><td>${campoNum('accordato_operativo', r.accordato_operativo, 'uguale', 'oninput="UI.crCalc()"')}</td><td>${campoNum('utilizzato', r.utilizzato, '', 'oninput="UI.crCalc()"')}</td>
  <td>${campoNum('saldo_medio', r.saldo_medio, 'solo a revoca', 'disabled')}</td><td>${campoNum('importo_garantito', r.importo_garantito)}</td><td class="num cr-sc"></td><td><button type="button" class="btn sm ghost" onclick="UI.crDel(this)" title="Toglie la riga">✕</button></td></tr>`;
const crGarH = g => `<tr class="cr-g" data-id="${esc(g.id || '')}"><td><input name="banca" list="dl-cr-banche" value="${esc(g.banca || '')}" autocomplete="off"></td><td><input name="garanti" value="${esc(g.garanti || '')}" placeholder="es. Vittorio Farina, Pia Miriam Muraro"></td><td>${campoNum('valore', g.valore)}</td><td>${campoNum('importo_garantito', g.importo_garantito)}</td><td><button type="button" class="btn sm ghost" onclick="UI.crDel(this)" title="Toglie la riga">✕</button></td></tr>`;
const crScaH = s => `<tr class="cr-s" data-id="${esc(s.id || '')}"><td><input name="banca" list="dl-cr-banche" value="${esc(s.banca || '')}" autocomplete="off"></td><td>${campoNum('importo', s.importo)}</td><td><select name="stato">${optS([['pagato', 'Pagato'], ['impagato', 'Impagato']], s.stato || 'pagato')}</select></td><td><input name="nota" value="${esc(s.nota || '')}"></td><td><button type="button" class="btn sm ghost" onclick="UI.crDel(this)" title="Toglie la riga">✕</button></td></tr>`;
const crRicH = r => `<tr class="cr-q" data-id="${esc(r.id || '')}"><td><input name="data" type="date" value="${esc(d10(r.data) || '')}"></td><td><input name="intermediario" list="dl-cr-banche" value="${esc(r.intermediario || '')}" autocomplete="off"></td><td><input name="causale" value="${esc(r.causale || '')}" placeholder="es. richiesta di nuovo affidamento"></td><td><button type="button" class="btn sm ghost" onclick="UI.crDel(this)" title="Toglie la riga">✕</button></td></tr>`;
// Il modulo parte dalle righe del mese precedente (banca, rapporto, categoria, tipo, accordato): restano da aggiornare utilizzato, stato e saldo medio
function crPrecompila(ms) {
  const D = DOC(), esist = D.cr.find(m => d10(m.mese) === ms), del = L => L.filter(x => d10(x.mese) === ms);
  if (esist) return { esist, righe: del(D.righe), gar: del(D.gar), sca: del(D.sca), ric: del(D.ric), da: null };
  const mesi = D.cr.map(m => d10(m.mese)).sort(), da = mesi.filter(m => m < ms).pop() || mesi.find(m => m > ms) || null, dal = L => L.filter(x => d10(x.mese) === da);
  return { esist: null, da, sca: [], ric: [],
    righe: da ? dal(D.righe).map(r => ({ banca: r.banca, descrizione: r.descrizione, categoria: r.categoria, tipo: r.tipo, accordato: r.accordato, accordato_operativo: r.accordato_operativo, stato_rapporto: 'regolare' })) : [],
    gar: da ? dal(D.gar).map(g => ({ banca: g.banca, garanti: g.garanti, valore: g.valore, importo_garantito: g.importo_garantito })) : [] };
}
// ---- Centrale Rischi: lettura del PDF della Banca d'Italia (v2.11) ----
// Il prospetto è un PDF con testo vero (non una scansione): si leggono le parole con la loro posizione sul foglio e si ricostruiscono le tabelle.
// Il modulo si compila da solo, ma resta sempre da controllare e salvare: nulla viene registrato senza il tasto «Salva i dati».
const CR_MESI_IT = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const CR_PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const crVic = (a, b, d) => Math.abs(a - b) <= d, crNUM = /^\d{1,3}(?:\.\d{3})*$/, crV = s => Number(s.replace(/\./g, ''));
const crTitolo = t => t.toLowerCase().replace(/(^|[\s,'’(-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
function crPdfLib() {
  if (window.pdfjsLib) return Promise.resolve();
  return new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = CR_PDFJS + 'pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = CR_PDFJS + 'pdf.worker.min.js'; ok(); };
    s.onerror = () => ko(new Error('non riesco a caricare il lettore di PDF (serve la connessione a internet)')); document.head.appendChild(s);
  });
}
// Pagine del prospetto che interessano (rilevazione mensile, richieste di informazione, servicer); dalla prima pagina di guida in poi si smette di leggere
async function crPdfPagine(percorso) {
  await crPdfLib();
  const su = await S.sb.storage.from('documenti').createSignedUrl(percorso, 300); if (su.error) throw su.error;
  const buf = await (await fetch(su.data.signedUrl)).arrayBuffer(), doc = await window.pdfjsLib.getDocument({ data: buf }).promise, pag = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const its = tc.items.map(i => ({ s: i.str.trim(), x: Math.round(i.transform[4]), y: Math.round(i.transform[5]) })).filter(i => i.s), tx = its.map(i => i.s).join(' ');
    const tipo = /DATA DI RIFERIMENTO/.test(tx) ? 'dati' : /RICHIESTE DI INFORMAZIONE/.test(tx) ? 'ric' : /LISTA DEI SERVICER/.test(tx) ? 'serv' : null;
    if (!tipo && p > 1) break;
    if (tipo) pag.push({ tipo, its });
  }
  return pag;
}
function crBancaCR(nome) {
  const u = nome.toUpperCase();
  if (/BPER/.test(u)) return 'BPER'; if (/CASSA PADANA/.test(u)) return 'Cassa Padana'; if (/CENTRO DELLE ALPI/.test(u)) return 'Centro delle Alpi SME';
  if (/CREDITO EMILIANO|CREDEM/.test(u)) return 'Credem'; if (/MEDIOCREDITO CENTRALE/.test(u)) return 'Mediocredito Centrale (Fondo PMI)'; if (/VENETO CENTRALE/.test(u)) return 'Banca Veneto Centrale';
  return crTitolo(nome.replace(/\s*\(cfr\.[^)]*\)/i, '').trim());
}
// Stato del rapporto come lo descrive la Banca d'Italia → stato di Fiammetta; il secondo valore è un avviso se il testo non è tra quelli noti
function crStatoPdf(t) {
  const u = t.toUpperCase().replace(/\s+/g, ' ');
  if (/DIVERSI DA SCADUTI/.test(u)) return ['regolare', ''];
  if (/90 GG E NON OLTRE 180/.test(u)) return ['sc_90_180', ''];
  if (/(PI[UÙ]['’]? DI|OLTRE) 180/.test(u)) return ['sc_oltre_180', ''];
  if (/INADEMPIENZ/.test(u)) return ['inad_prob', ''];
  if (/SOFFERENZ/.test(u)) return ['sofferenza', ''];
  if (/SCADUTI|SCONF/.test(u)) return ['sc_fino_90', 'controlla lo stato: «' + t + '»'];
  return ['regolare', 'stato non riconosciuto: «' + t + '»'];
}
// Una pagina «rilevazione mensile»: rapporti per cassa, crediti scaduti della sezione informativa, garanti
function crPdfDati(its) {
  const MONEY = ['acc', 'op', 'ut', 'sm', 'gar'], av = [], out = { righe: [], gar: [], sca: [], av };
  const mk = its.filter(i => i.s === 'Intermediario:').map(m => ({ x: m.x, nome: its.filter(i => i !== m && crVic(i.x, m.x, 2)).sort((a, b) => a.y - b.y).map(i => i.s).join(' ') })).sort((a, b) => a.x - b.x);
  const banca = x => { let b = null; mk.forEach(m => { if (m.x <= x + 2) b = m; }); return b ? crBancaCR(b.nome) : ''; };
  const sez = its.filter(i => i.s === 'Sezione informativa' || i.s === 'INFORMAZIONI SUI GARANTI').map(i => i.x);
  const hs = its.filter(i => i.s === 'Utilizzato').sort((a, b) => a.x - b.x), limiti = [...mk.map(m => m.x), ...sez, ...hs.map(h => h.x)];
  hs.forEach(h => {
    const hx = h.x, fine = Math.min(Infinity, ...limiti.filter(b => b > hx + 9)), lab = its.filter(i => crVic(i.x, hx, 9)), cols = [];
    lab.forEach(i => {
      let k = null;
      if (i.s === 'Accordato') k = lab.some(o => o.s === 'Operativo' && crVic(o.y, i.y, 3)) ? 'op' : 'acc';
      else if (i.s === 'Utilizzato') k = 'ut'; else if (i.s === 'Saldo Medio') k = 'sm'; else if (i.s === 'Importo' || i.s === 'Garantito') k = 'gar';
      else if (i.s === 'Categoria') k = 'cat'; else if (i.s === 'Stato Rapporto') k = 'sta'; else if (/^(Import|Export|Import Export)$/.test(i.s)) k = 'ie';
      else if (/^(Localizzazione|Divisa|Tipo Attività|Tipo|Garanzia|Ruolo|Affidato|Durata|Residua|Originaria)$/.test(i.s)) k = 'altro';
      if (k) cols.push({ k, y: i.y });
    });
    if (!cols.some(c => c.k === 'acc') || !cols.some(c => c.k === 'op')) { av.push('una tabella del PDF non è stata riconosciuta'); return; }
    const col = i => cols.reduce((b, c) => Math.abs(c.y - i.y) < Math.abs(b.y - i.y) ? c : b).k;
    const dentro = its.filter(i => i.x > hx + 9 && i.x < fine), num = dentro.filter(i => crNUM.test(i.s) && MONEY.includes(col(i))), anc = [];
    num.forEach(i => { let a = anc.find(a => crVic(a.x, i.x, 3)); if (!a) anc.push(a = { x: i.x }); a[col(i)] = crV(i.s); });
    anc.sort((a, b) => a.x - b.x);
    const testo = (a, k) => dentro.filter(i => !num.includes(i) && col(i) === k && anc.reduce((b, c) => Math.abs(c.x - i.x) < Math.abs(b.x - i.x) ? c : b) === a).sort((p, q) => p.x - q.x || p.y - q.y).map(i => i.s).join(' ');
    anc.forEach(a => {
      const bn = banca(a.x);
      if (a.acc == null || a.op == null || a.ut == null) { av.push(bn + ': una riga del PDF non ha accordato o utilizzato, controlla a mano'); return; }
      const cat = testo(a, 'cat'), ie = testo(a, 'ie'), [stato, nota] = crStatoPdf(testo(a, 'sta'));
      const categoria = /AUTOLIQUIDANTI/.test(cat) ? 'autoliquidante' : /SCADENZA/.test(cat) ? 'scadenza' : /REVOCA/.test(cat) ? 'revoca' : null;
      if (!categoria) { av.push(bn + ': categoria non riconosciuta («' + cat + '»), riga saltata'); return; }
      if (nota) av.push(bn + ' (' + CR_CAT[categoria] + ', accordato ' + eur(a.acc) + '): ' + nota);
      out.righe.push({ banca: bn, categoria, tipo: /OPERAZIONI DIVERSE/.test(ie) ? 'altro' : /EXPORT/.test(ie) ? 'export' : 'altro', stato_rapporto: stato, accordato: a.acc, accordato_operativo: a.op, utilizzato: a.ut, saldo_medio: categoria === 'revoca' && a.sm != null ? a.sm : null, importo_garantito: a.gar == null ? 0 : a.gar });
    });
  });
  its.filter(i => /^CREDITI (PAGATI|IMPAGATI)$/.test(i.s)).forEach(s => {
    const imp = its.find(i => crNUM.test(i.s) && crVic(i.x, s.x, 3) && i.y > 700), cat = its.find(i => crVic(i.x, s.x, 3) && /^RISCHI .*CREDITI SCADUTI/.test(i.s)), deb = its.find(i => crVic(i.x, s.x, 3) && /^Debitore/i.test(i.s));
    if (!imp) return;
    const c0 = cat ? cat.s.split(' - ')[0].toLowerCase() : '';
    out.sca.push({ banca: banca(s.x), importo: crV(imp.s), stato: /IMPAGATI/.test(s.s) ? 'impagato' : 'pagato', nota: [c0 && c0.charAt(0).toUpperCase() + c0.slice(1), deb && deb.s.replace(/^Debitore residente nel /i, 'debitore ')].filter(Boolean).join(', ') });
  });
  its.filter(i => i.s === 'INFORMAZIONI SUI GARANTI').forEach(g => {
    const fine = Math.min(Infinity, ...limiti.filter(b => b > g.x + 9)), area = its.filter(i => i.x > g.x + 9 && i.x < fine);
    const hv = area.find(i => i.s === 'Valore Garanzia'), hg = area.find(i => i.s === 'Importo Garantito'); if (!hv || !hg) return;
    const anc = [];
    area.filter(i => crNUM.test(i.s) && i.y > 600).forEach(i => { let a = anc.find(a => crVic(a.x, i.x, 3)); if (!a) anc.push(a = { x: i.x }); if (Math.abs(i.y - hv.y) < Math.abs(i.y - hg.y)) a.valore = crV(i.s); else a.garantito = crV(i.s); });
    anc.sort((a, b) => a.x - b.x);
    anc.forEach(a => {
      const nome = area.filter(i => i.y < 340 && crVic(i.x, a.x, 6) && !/^(\(?codice censito|pagina \d)/i.test(i.s)).sort((p, q) => p.x - q.x || p.y - q.y).map(i => i.s).join(' ').replace(/\s*\(codice censito.*$/i, '').replace(/\s*pagina \d+ di \d+.*$/i, '');
      const pulito = nome.replace(/^Cointestazione formata da\s*/i, ''), coint = pulito !== nome;
      out.gar.push({ banca: banca(g.x), garanti: pulito.split(/\s*,\s*/).map(crTitolo).join(', ') + (coint ? ' (cointestazione)' : ''), valore: a.valore == null ? null : a.valore, importo_garantito: a.garantito == null ? null : a.garantito });
    });
  });
  return out;
}
// Pagina «richieste di informazione»: il nome dell'intermediario è stampato sopra la sua tabella
function crPdfRichieste(its) {
  const nomi = its.filter(i => i.y <= 30 && i.x > 100 && /[A-Z]{4}/.test(i.s)).sort((a, b) => a.x - b.x);
  return its.filter(i => /^\d{2}\/\d{2}\/\d{4}$/.test(i.s) && i.y >= 45 && i.y <= 70).sort((a, b) => a.x - b.x).map(d => {
    const nome = nomi.filter(n => n.x < d.x).pop(), riga = its.filter(i => crVic(i.x, d.x, 12)), [g, m, a] = d.s.split('/');
    const tipo = riga.filter(i => i.y >= 290 && i.y <= 340).map(i => i.s).join(' '), desc = riga.filter(i => i.y >= 480 && i.y <= 610).sort((p, q) => p.x - q.x).map(i => i.s).join(' ');
    return { data: a + '-' + m + '-' + g, intermediario: nome ? crBancaCR(nome.s) : '', causale: [tipo, desc].filter(Boolean).join(' · ').toLowerCase() };
  }).sort((p, q) => (p.data + p.intermediario).localeCompare(q.data + q.intermediario));
}
async function crLeggiPdfDati(percorso, ms) {
  const pag = await crPdfPagine(percorso), R = { righe: [], gar: [], sca: [], ric: [], avvisi: [], mesi: [] };
  const meseDi = its => { const t = its.find(i => /^[a-zà-ù]+ \d{4}$/i.test(i.s) && CR_MESI_IT.includes(i.s.split(' ')[0].toLowerCase())); return t ? t.s.split(' ')[1] + '-' + String(CR_MESI_IT.indexOf(t.s.split(' ')[0].toLowerCase()) + 1).padStart(2, '0') : null; };
  pag.forEach(p => {
    if (p.tipo === 'dati') {
      const m = meseDi(p.its); if (m && !R.mesi.includes(m)) R.mesi.push(m); if (m !== ms.slice(0, 7)) return;
      const d = crPdfDati(p.its); R.righe.push(...d.righe); R.gar.push(...d.gar); R.sca.push(...d.sca); R.avvisi.push(...d.av);
    } else if (p.tipo === 'ric') R.ric.push(...crPdfRichieste(p.its));
  });
  return R;
}
// Descrizione e tipo dei rapporti: il PDF non li dice, si riprendono dal mese precedente (stessa banca e categoria, prima lo stesso stato, poi lo stesso tipo, poi l'accordato più vicino)
function crAbbina(righe, prec) {
  const cand = [], usate = new Set(), fatte = new Set();
  righe.forEach((r, i) => prec.forEach((p, j) => { if (bancaCR(p.banca) === r.banca && p.categoria === r.categoria) cand.push({ i, j, s: (p.stato_rapporto === r.stato_rapporto ? 0 : 1e9) + (p.tipo === r.tipo ? 0 : 1e6) + Math.abs(Number(p.accordato) - r.accordato) }); }));
  cand.sort((a, b) => a.s - b.s);
  cand.forEach(c => { if (fatte.has(c.i) || usate.has(c.j)) return; fatte.add(c.i); usate.add(c.j); righe[c.i].descrizione = prec[c.j].descrizione; righe[c.i].tipo = prec[c.j].tipo; });
  const nuovi = righe.filter((r, i) => !fatte.has(i));
  nuovi.forEach(r => { r.descrizione = r.categoria === 'revoca' ? 'Fido di cassa' : r.categoria === 'scadenza' ? 'Finanziamento' : r.tipo === 'export' ? 'Anticipi export' : 'Anticipi Italia'; });
  return { nuovi, persi: prec.filter((p, j) => !usate.has(j)) };
}
// I garanti nel PDF sono scritti «COGNOME NOME»: se sono le stesse persone del mese precedente si tiene la scrittura già usata in Fiammetta («Nome Cognome»), con il tipo di garanzia indicato dal PDF
function crAbbinaGar(gar, prec) {
  const senza = t => String(t || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim(), chiave = t => senza(t).toLowerCase().split(/[\s,]+/).filter(Boolean).sort().join(' ');
  gar.forEach(g => { const p = prec.find(p => bancaCR(p.banca) === g.banca && chiave(p.garanti) === chiave(g.garanti)); if (p) g.garanti = senza(p.garanti) + (/\(cointestazione\)\s*$/.test(g.garanti) ? ' (cointestazione)' : ''); });
}

function modalCR(M) {
  const ms = M.mese, D = DOC(), P = crPrecompila(ms), E = P.esist;
  const scad = M.id ? D.scad.find(s => s.id === M.id) : D.scad.find(s => s.tipo_id === 'cr-bankit' && s.periodo === ms.slice(0, 7));
  const th = (t, c) => `<th class="${c || ''}">${t}</th>`;
  return `<h2>Centrale Rischi · ${meseLabel(ms)}</h2>
  <p class="small muted" style="margin-top:0">${scad && scad.file_percorso ? `PDF caricato: <b>${esc(scad.file_nome || 'file')}</b> <button type="button" class="btn sm ghost" onclick="UI.docApri('${scad.id}')">Apri PDF</button><br>` : ''}Copia dal prospetto i dati del mese. ${E ? (E.completo ? 'Dati già inseriti: stai modificando.' : 'Bozza salvata: completa i dati e salva.') : (scad && scad.file_percorso) ? 'Il modulo si compila da solo leggendo il PDF caricato: controlla i dati e salva. Se qualcosa non torna, correggi a mano.' : P.da ? `Il modulo è compilato con le righe di ${meseLabel(P.da)}: aggiorna <b>utilizzato</b>, <b>stato</b> e <b>saldo medio</b>, e correggi ciò che è cambiato.` : 'Aggiungi i rapporti uno per uno.'}</p>
  <div class="memo" style="margin-bottom:10px"><b>Promemoria interno.</b> Non cambia saldi, liquidità, PFN né scadenziario. Lo sconfino lo calcola Fiammetta: utilizzato − accordato operativo, se positivo.</div>
  ${scad && scad.file_percorso ? `<div class="row" style="margin-bottom:6px"><button type="button" class="btn sm" onclick="UI.crLeggiPdf()" title="Rilegge il PDF caricato e ricompila le tabelle">Compila dal PDF</button></div><div id="cr-pdf-msg" class="small" style="margin-bottom:10px"></div>` : ''}
  <form id="fcr" data-mese="${ms}" data-scad="${scad ? scad.id : ''}" data-pdf="${scad && scad.file_percorso ? esc(scad.file_percorso) : ''}" data-auto="${scad && scad.file_percorso && !E ? 1 : 0}" onsubmit="event.preventDefault();UI.crSalva(this,true)">
  <datalist id="dl-cr-banche">${docBanche().map(b => `<option value="${esc(b)}"></option>`).join('')}</datalist>
  <h3 style="margin:6px 0">Rapporti</h3>
  <div class="scroll"><table class="cr-t cr-w"><thead><tr>${th('Banca')}${th('Rapporto')}${th('Categoria')}${th('Tipo')}${th('Stato del rapporto')}${th('Accordato', 'num')}${th('Accordato operativo', 'num')}${th('Utilizzato', 'num')}${th('Saldo medio', 'num')}${th('Importo garantito', 'num')}${th('Sconfino', 'num')}<th></th></tr></thead><tbody id="cr-righe">${P.righe.map(crRigaH).join('')}</tbody></table></div>
  <div class="row" style="margin:6px 0"><button type="button" class="btn sm" onclick="UI.crAdd('r')">+ Aggiungi rapporto</button></div>
  <div class="cr-tot small" id="cr-tot"></div>
  <div class="row"><div class="field"><label>Totale accordato del prospetto (facoltativo, per controllo)</label>${campoNum('tot_accordato', E && E.tot_accordato_prospetto, '', 'oninput="UI.crCalc()"')}</div><div class="field"><label>Totale utilizzato del prospetto (facoltativo)</label>${campoNum('tot_utilizzato', E && E.tot_utilizzato_prospetto, '', 'oninput="UI.crCalc()"')}</div></div>
  <h3 style="margin:10px 0 6px">Garanzie ricevute</h3>
  <div class="scroll"><table class="cr-t" style="min-width:640px"><thead><tr>${th('Banca')}${th('Garanti')}${th('Valore', 'num')}${th('Importo garantito', 'num')}<th></th></tr></thead><tbody id="cr-gar">${P.gar.map(crGarH).join('')}</tbody></table></div>
  <div class="row" style="margin:6px 0"><button type="button" class="btn sm" onclick="UI.crAdd('g')">+ Aggiungi garanzia</button></div>
  <h3 style="margin:10px 0 6px">Crediti scaduti · sezione informativa</h3>
  <div class="scroll"><table class="cr-t" style="min-width:640px"><thead><tr>${th('Banca')}${th('Importo', 'num')}${th('Stato')}${th('Nota')}<th></th></tr></thead><tbody id="cr-sca">${P.sca.map(crScaH).join('')}</tbody></table></div>
  <div class="row" style="margin:6px 0"><button type="button" class="btn sm" onclick="UI.crAdd('s')">+ Aggiungi credito scaduto</button><span class="small muted">Se non ce ne sono, lascia vuoto.</span></div>
  <h3 style="margin:10px 0 6px">Richieste di prima informazione</h3>
  <div class="scroll"><table class="cr-t" style="min-width:640px"><thead><tr>${th('Data')}${th('Intermediario')}${th('Causale')}<th></th></tr></thead><tbody id="cr-ric">${P.ric.map(crRicH).join('')}</tbody></table></div>
  <div class="row" style="margin:6px 0"><button type="button" class="btn sm" onclick="UI.crAdd('q')">+ Aggiungi richiesta</button></div>
  <div class="field"><label>Nota sul mese (facoltativo)</label><input name="nota" value="${esc(E ? E.nota || '' : '')}"></div>
  <div class="row"><button class="btn primary">Salva i dati</button><button type="button" class="btn" onclick="UI.crSalva(this.form,false)" title="Salva senza completare: i dati restano da inserire">Salva come bozza</button><button type="button" class="btn" onclick="UI.closeModal()">Annulla</button></div></form>`;
}

// ---- Centrale Rischi: calcoli ----
// Gruppo di linee: i fidi di cassa sono i rapporti a revoca; gli anticipi sono gli autoliquidanti e l'export (anche «a scadenza», come Credem); il resto sono finanziamenti a medio-lungo
const crGruppo = r => r.categoria === 'revoca' ? 'cassa' : (r.categoria === 'autoliquidante' || r.tipo === 'export') ? 'anticipi' : 'finanziamenti';
const bancaCR = b => b === 'BPER Verona' ? 'BPER' : b; // la CR censisce BPER (ex Sondrio compresa) come un solo intermediario
// Semaforo: rosso se scaduto/sconfinante oltre 90 giorni o peggio; arancione se c'è uno sconfino, un impagato, uno scaduto fino a 90 giorni o l'utilizzo supera la soglia (per una banca si guardano solo le linee rotative: un finanziamento è sempre utilizzato al 100%)
const semCR = (o, impagati, perc) => o.grav >= 2 ? 'rosso' : (o.sconfino > 0.005 || (perc != null && perc > SOGLIA_UTILIZZO_CR) || o.grav === 1 || impagati) ? 'arancione' : 'verde';
const semH = s => `<span class="sem ${s}"><i></i>${s}</span>`;
function crMeseCalc(ms) {
  const D = DOC(), n = v => Number(v) || 0, del = L => L.filter(x => d10(x.mese) === ms);
  const righe = del(D.righe).map(r => { const acc = n(r.accordato), op = r.accordato_operativo != null ? n(r.accordato_operativo) : acc, ut = n(r.utilizzato); return { ...r, acc, op, ut, grav: CR_GRAVITA[r.stato_rapporto] || 0, gruppo: crGruppo(r), sconfino: Math.max(0, ut - op) }; });
  const imp = del(D.sca).filter(x => x.stato === 'impagato');
  const aggr = L => { const o = { acc: sum(L, r => r.acc), ut: sum(L, r => r.ut), sconfino: sum(L, r => r.sconfino), grav: L.reduce((m, r) => Math.max(m, r.grav), 0) }; o.perc = o.acc ? 100 * o.ut / o.acc : null; const R = L.filter(r => r.gruppo !== 'finanziamenti'), ar = sum(R, r => r.acc); o.percRev = ar ? 100 * sum(R, r => r.ut) / ar : null; return o; };
  const bm = new Map(); righe.forEach(r => { if (!bm.has(r.banca)) bm.set(r.banca, []); bm.get(r.banca).push(r); });
  const banche = [...bm.entries()].map(([banca, L]) => { const o = aggr(L); o.banca = banca; o.righe = L; o.imp = imp.filter(x => x.banca === banca); o.sem = semCR(o, o.imp.length > 0, o.percRev); return o; }).sort((a, b) => b.ut - a.ut);
  const tot = aggr(righe); tot.mese = ms; tot.righe = righe; tot.banche = banche; tot.imp = imp; tot.sem = semCR(tot, imp.length > 0, tot.perc); tot.pulito = tot.sconfino <= 0.005 && tot.grav === 0 && !imp.length;
  tot.gruppi = Object.keys(CR_GRUPPI).map(g => { const L = righe.filter(r => r.gruppo === g), o = aggr(L); o.g = g; o.n = L.length; return o; });
  tot.gar = del(D.gar); tot.ric = del(D.ric); tot.sca = del(D.sca); tot.cr = D.cr.find(m => d10(m.mese) === ms);
  return tot;
}
const crSerie = () => DOC().cr.filter(m => m.completo).map(m => d10(m.mese)).sort().map(crMeseCalc);
// Mesi consecutivi, fino all'ultimo, senza sconfini né scaduti; il conteggio si ferma al primo mese mancante
function crPuliti(serie) {
  let n = 0, prev = null, lacuna = false;
  for (let i = serie.length - 1; i >= 0; i--) { const m = serie[i]; if (prev && addMonths(m.mese, 1) !== prev) { lacuna = true; break; } if (!m.pulito) break; n++; prev = m.mese; }
  return { n, lacuna };
}
// Confronto con la contabilità a fine mese: utilizzato della CR contro il saldo contabile NTS (prima nota) alla stessa data, e accordato della CR contro i fidi inseriti in Fiammetta
async function crCaricaConfronto(ms) {
  S._crConf = S._crConf || {}; if (S._crConf[ms] || S._crBusy === ms) return; S._crBusy = ms;
  try { const { data, error } = await S.sb.rpc('saldi_banche_al', { d: ultimoGiornoMese(ms) }); if (error) throw error; S._crConf[ms] = { righe: data || [] }; }
  catch (e) { console.error(e); S._crConf[ms] = { errore: e.message || String(e) }; }
  finally { S._crBusy = null; if (S.view === 'banche' && S.bancheTab === 'cr' && !S.modal) { S._keepScroll = true; render(); } }
}
function crConfrontoCalc(M, cached) {
  const D = S.data, unito = new Map((D.uniti || []).map(u => [Number(u.conto_unito), Number(u.conto_cc)]));
  const rows = cached.righe.map(r => ({ conto: Number(r.conto), descrizione: r.descrizione || '', categoria: r.categoria, saldo: Number(r.saldo) || 0 }));
  const F = {}, gf = b => F[b] || (F[b] = { cassaSaldo: 0, estero: 0, italia: 0, sbf: 0 });
  rows.forEach(r => {
    const cc = unito.get(r.conto); // conto unito al c/c (Cassa Padana, c/incassi): si somma al c/c e conta come SBF
    if (cc != null) { const rc = rows.find(x => x.conto === cc), b = bancaCR(nomeBanca(rc ? rc.descrizione : r.descrizione)); if (b === 'Altro' || b === 'Cassa contanti') return; const f = gf(b); f.cassaSaldo += r.saldo; if (/incassi|sbf/i.test(r.descrizione)) f.sbf += Math.abs(r.saldo); return; }
    const b = bancaCR(nomeBanca(r.descrizione)); if (b === 'Altro' || b === 'Cassa contanti') return;
    const f = gf(b);
    if (r.categoria === 'cc') f.cassaSaldo += r.saldo;
    else if (r.categoria === 'anticipi') { if (/ester|export/i.test(r.descrizione)) f.estero += -r.saldo; else f.italia += -r.saldo; }
    else if (r.categoria === 'sbf') f.sbf += Math.abs(r.saldo);
  });
  const C = {}, gc = b => C[b] || (C[b] = { cassa: 0, estero: 0, italia: 0, accCassa: 0, accAntic: 0, haCassa: false, haAntic: false });
  M.righe.forEach(r => { const c = gc(bancaCR(r.banca)); if (r.gruppo === 'cassa') { c.cassa += r.ut; c.accCassa += r.acc; c.haCassa = true; } else if (r.gruppo === 'anticipi') { if (r.tipo === 'export') c.estero += r.ut; else c.italia += r.ut; c.accAntic += r.acc; c.haAntic = true; } });
  const banche = [...new Set([...Object.keys(F), ...Object.keys(C)])].sort(), linee = [], fido = [];
  banche.forEach(b => {
    const f = F[b] || { cassaSaldo: 0, estero: 0, italia: 0, sbf: 0 }, c = C[b] || { cassa: 0, estero: 0, italia: 0, accCassa: 0, accAntic: 0 };
    [['Fido di cassa · scoperto del c/c', c.cassa, Math.max(0, -f.cassaSaldo)], ['Anticipi export', c.estero, f.estero], ['Anticipi Italia e SBF', c.italia, f.italia + f.sbf]].forEach(([linea, cr, fi]) => {
      if (Math.abs(cr) < 0.5 && Math.abs(fi) < 0.5) return; linee.push({ banca: b, linea, cr, fi, diff: fi - cr, verifica: Math.abs(fi - cr) > SOGLIA_CONF_CR }); });
    const fidiB = l => { const v = (b === 'BPER' ? ['BPER', 'BPER Verona'] : [b]).map(x => fidoDi(x, l).accordato).filter(a => a != null).map(Number); return v.length ? sum(v) : null; };
    const gd = GRUPPI_FIDO[b], fAnt = (gd && fidiB(gd.linea) != null) ? fidiB(gd.linea) : (() => { const v = ['anticipi_italia', 'anticipi_estero', 'sbf'].map(fidiB).filter(a => a != null); return v.length ? sum(v) : null; })();
    if (c.haCassa) fido.push({ banca: b, linea: 'Fido di cassa', cr: c.accCassa, fi: fidiB('cassa'), cassa: true });
    if (c.haAntic) fido.push({ banca: b, linea: 'Anticipi (tutte le linee)', cr: c.accAntic, fi: fAnt });
  });
  return { linee, fido };
}
const confrontoH = M => {
  const k = S._crConf && S._crConf[M.mese];
  if (!k) { crCaricaConfronto(M.mese); return '<div class="muted small">Calcolo il confronto con la contabilità…</div>'; }
  if (k.errore) return `<div class="alert bad"><b>Non riesco a leggere i saldi contabili.</b> ${esc(k.errore)}${/saldi_banche_al/.test(k.errore) ? ' Manca la funzione dello script 14 nel database.' : ''}</div>`;
  const { linee, fido } = crConfrontoCalc(M, k), nv = linee.filter(x => x.verifica).length, nf = fido.filter(x => x.fi == null || Math.abs(x.cr - x.fi) > 0.5).length, fine = ultimoGiornoMese(M.mese);
  return `<h3 style="margin:0 0 6px">Utilizzato: Centrale Rischi e contabilità al ${fmtD(fine)}</h3>
  ${linee.length ? `<div class="scroll"><table class="resp"><tr><th>Banca</th><th>Linea</th><th class="num">Centrale Rischi</th><th class="num">Fiammetta (contabile)</th><th class="num">Differenza</th><th>Esito</th></tr>${linee.map(x => `<tr><td>${esc(x.banca)}</td><td>${esc(x.linea)}</td><td class="num">${eur(x.cr)}</td><td class="num">${eur(x.fi)}</td><td class="num ${x.verifica ? 'bad' : 'muted'}">${segnato(x.diff)}</td><td>${x.verifica ? '<span class="pill warn">da verificare</span>' : '<span class="pill good">torna</span>'}</td></tr>`).join('')}</table></div>` : '<div class="muted small">Nessun utilizzo da confrontare.</div>'}
  <div class="small muted" style="margin:6px 0 14px">Fiammetta = saldo contabile NTS al ${fmtD(fine)} (prima nota, registrazioni fino a oggi con data entro il mese). Oltre ${eur(SOGLIA_CONF_CR)} di differenza il confronto va verificato: può mancare una registrazione in NTS, oppure la data valuta o gli interessi differiscono.${nv ? ` <b>${nv} ${nv === 1 ? 'linea da verificare' : 'linee da verificare'}.</b>` : ''}</div>
  <h3 style="margin:0 0 6px">Accordato: Centrale Rischi e fidi inseriti in Fiammetta</h3>
  ${fido.length ? `<div class="scroll"><table class="resp"><tr><th>Banca</th><th>Linea</th><th class="num">Centrale Rischi</th><th class="num">Fiammetta</th><th>Esito</th><th></th></tr>${fido.map(x => { const uguale = x.fi != null && Math.abs(x.cr - x.fi) <= 0.5;
    return `<tr><td>${esc(x.banca)}</td><td>${esc(x.linea)}</td><td class="num">${eur(x.cr)}</td><td class="num">${x.fi == null ? '–' : eur(x.fi)}</td><td>${uguale ? '<span class="pill good">uguale</span>' : x.fi == null ? '<span class="pill warn">non inserito</span>' : '<span class="pill warn">diverso</span>'}</td><td class="right">${!uguale && x.cassa ? `<button class="btn sm" onclick="UI.crAllineaFido('${esc(x.banca)}',${x.cr})" title="Scrive ${eur(x.cr)} come fido di cassa di ${esc(x.banca)} in Fiammetta (Banche e PFN → Scoperti)">Imposta ${eur(x.cr)} in Fiammetta</button>` : ''}</td></tr>`; }).join('')}</table></div><div class="small muted" style="margin-top:6px">L'accordato è quello della Centrale Rischi di ${meseLabel(M.mese)}. ${nf ? `<b>${nf} da allineare.</b> ` : ''}Per gli anticipi il fido di Fiammetta è la somma delle linee (per Cassa Padana il plafond comune).</div>` : '<div class="muted small">Nessun fido da confrontare.</div>'}`;
};

// ---- Scheda «Come ci vedono le banche» (Banche e PFN) ----
function pageBancheCR() {
  const D = DOC(), serie = crSerie(), bozze = D.cr.filter(m => !m.completo);
  const testa = `<div class="head"><h2>Banche e posizione finanziaria</h2><span class="small muted">dalla Centrale Rischi di Banca d'Italia · dati inseriti a mano · ${link('documenti di controllo', 'documenti')}</span></div>`;
  const bt = bancheTabsH();
  const azioni = `<button class="btn" onclick="UI.crNuovoMese()">Inserisci un mese passato</button>`;
  if (!serie.length) return testa + bt + `<div class="card"><h3>Come ci vedono le banche</h3><div class="muted">Nessun mese della Centrale Rischi ancora inserito. Carica il prospetto dalla pagina ${link('Documenti', 'documenti')} e compila il modulo, oppure ${azioni}.</div>${bozze.length ? `<div class="small muted" style="margin-top:8px">Bozze da completare: ${bozze.map(m => `<a href="#" class="lnk" onclick="UI.crApri('${d10(m.mese)}');return false">${meseLabel(d10(m.mese))}</a>`).join(', ')}.</div>` : ''}</div>`;
  const ms = S.crMese && serie.some(m => m.mese === S.crMese) ? S.crMese : serie[serie.length - 1].mese, i = serie.findIndex(m => m.mese === ms), M = serie[i], prec = i > 0 ? serie[i - 1] : null, PU = crPuliti(serie.slice(0, i + 1));
  const scad = D.scad.find(s => s.tipo_id === 'cr-bankit' && s.periodo === ms.slice(0, 7));
  const vs = (a, b, buono) => prec ? chipV(variaz(a, b, buono, 0.5), `<span class="small muted">vs ${meseLabel(prec.mese)}</span>`) : '';
  const stPeggio = CR_STATI.map(([k]) => k).find(k => CR_GRAVITA[k] === M.grav), clsGrav = g => g >= 2 ? 'bad' : g === 1 ? 'warn' : 'good';
  const motivi = [
    ...M.righe.filter(r => r.grav >= 1).sort((a, b) => b.grav - a.grav).map(r => ({ c: r.grav >= 2 ? 'bad' : 'warn', t: `<b>${esc(r.banca)}</b> · ${esc(r.descrizione || CR_CAT[r.categoria])}: ${CR_STATO_BREVE[r.stato_rapporto]} (utilizzato ${eur(r.ut)})` })),
    ...(M.sconfino > 0.005 ? [{ c: 'warn', t: `Sconfinamenti per <b>${eur(M.sconfino)}</b>: ${M.banche.filter(b => b.sconfino > 0.005).map(b => esc(b.banca) + ' ' + eur(b.sconfino)).join(', ')}` }] : []),
    ...(M.perc != null && M.perc > SOGLIA_UTILIZZO_CR ? [{ c: 'warn', t: `Utilizzo totale <b>${pct(M.ut, M.acc)}</b>, oltre la soglia (${SOGLIA_UTILIZZO_CR}%): restano ${eur(M.acc - M.ut)} di margine` }] : []),
    ...M.imp.map(x => ({ c: 'bad', t: `Credito scaduto impagato in sezione informativa: <b>${esc(x.banca)}</b>${x.importo != null ? ' ' + eur(x.importo) : ''}` }))];
  const banca = b => `<tr><td>${esc(b.banca)}${b.righe.map(r => `<span class="d2">${esc(r.descrizione || CR_CAT[r.categoria])}${r.tipo === 'export' ? ' (export)' : ''} · ${eur(r.ut)} su ${eur(r.acc)}${r.grav ? ` · <span class="${r.grav >= 2 ? 'bad' : 'warn'}">${CR_STATO_BREVE[r.stato_rapporto]}</span>` : ''}</span>`).join('')}</td><td class="num">${eur(b.acc)}</td><td class="num">${eur(b.ut)}</td>
    <td class="num ${b.percRev > SOGLIA_UTILIZZO_CR ? 'warn' : ''}">${pct(b.ut, b.acc)}</td><td class="num ${b.sconfino > 0.005 ? 'bad' : 'muted'}">${b.sconfino > 0.005 ? eur(b.sconfino) : '–'}</td><td><span class="pill nowrap ${clsGrav(b.grav)}">${CR_STATO_BREVE[CR_STATI.map(([k]) => k).find(k => CR_GRAVITA[k] === b.grav)]}</span></td>
    <td class="num">${prec && prec.banche.find(x => x.banca === b.banca) ? segnato(b.ut - prec.banche.find(x => x.banca === b.banca).ut) : '<span class="muted">–</span>'}</td><td>${semH(b.sem)}</td></tr>`;
  const N = S.crN || 12, ultimi = serie.slice(-N).reverse(), storia = {};
  serie.slice(-N).forEach(m => m.banche.forEach(b => { const x = storia[b.banca] || (storia[b.banca] = { banca: b.banca, mesi: 0, sconf: 0, max: 0, maxMese: null, scaduto: 0 }); x.mesi++; if (b.sconfino > 0.005) x.sconf++; if (b.sconfino > x.max) { x.max = b.sconfino; x.maxMese = m.mese; } if (b.grav >= 2) x.scaduto++; }));
  const lacune = (() => { let n = 0; for (let k = 1; k < serie.length; k++) if (addMonths(serie[k - 1].mese, 1) !== serie[k].mese) n++; return n; })();
  return testa + bt + `<div class="stack">
  <div class="card"><div class="row" style="align-items:flex-end;gap:10px"><div class="field" style="max-width:260px;margin:0"><label>Mese della Centrale Rischi</label><select onchange="UI.crMese(this.value)">${serie.slice().reverse().map(m => `<option value="${m.mese}" ${m.mese === ms ? 'selected' : ''}>${meseLabel(m.mese)}</option>`).join('')}</select></div>
    <div style="padding-bottom:2px">${semH(M.sem)}</div><span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">${scad && scad.file_percorso ? `<button class="btn" onclick="UI.docApri('${scad.id}')">Apri il PDF</button>` : scad ? `<button class="btn" onclick="UI.docCarica('${scad.id}')">Carica il PDF</button>` : ''}<button class="btn" onclick="UI.crApri('${ms}')">Modifica i dati del mese</button>${azioni}</span></div>
    ${motivi.length ? `<div class="alert ${M.sem === 'rosso' ? 'bad' : ''}" style="margin-top:10px"><b>${M.sem === 'rosso' ? 'Rosso' : M.sem === 'arancione' ? 'Arancione' : 'Verde'} · perché</b><ul class="dl">${motivi.map(m => `<li class="${m.c}">${m.t}</li>`).join('')}</ul></div>` : `<div class="alert good" style="margin-top:10px"><b>Verde.</b> Nessuno sconfino, nessun rapporto scaduto, utilizzo totale entro il ${SOGLIA_UTILIZZO_CR}%.</div>`}
    ${bozze.length ? `<div class="small muted" style="margin-top:6px">Bozze da completare: ${bozze.map(m => `<a href="#" class="lnk" onclick="UI.crApri('${d10(m.mese)}');return false">${meseLabel(d10(m.mese))}</a>`).join(', ')}.</div>` : ''}
    <div class="row6" style="margin-top:12px">${kpiBox('Accordato', eur(M.acc), vs(M.acc, prec && prec.acc, true))}${kpiBox('Utilizzato', eur(M.ut), vs(M.ut, prec && prec.ut, false))}${kpiBox('Utilizzo', pct(M.ut, M.acc), prec ? vs(M.perc, prec.perc, false) : '', M.perc > SOGLIA_UTILIZZO_CR ? 'warn' : '')}${kpiBox('Sconfinamenti', eur(M.sconfino), vs(M.sconfino, prec && prec.sconfino, false), M.sconfino > 0.005 ? 'bad' : 'good')}${kpiBox('Stato peggiore', CR_STATO_BREVE[stPeggio], '', clsGrav(M.grav))}${kpiBox('Mesi puliti', String(PU.n), PU.n ? `consecutivi, fino a ${meseLabel(ms)}${PU.lacuna ? ' · si conta fino al primo mese mancante' : ''}` : (M.pulito ? '' : 'nel mese ci sono sconfini, scaduti o stati non regolari'), PU.n >= 3 ? 'good' : '')}</div></div>
  <div class="card"><h3>Per banca · ${meseLabel(ms)}</h3><div class="scroll"><table class="resp"><tr><th>Banca</th><th class="num">Accordato</th><th class="num">Utilizzato</th><th class="num">Utilizzo</th><th class="num">Sconfino</th><th>Stato peggiore</th><th class="num">Utilizzato vs mese prec.</th><th>Semaforo</th></tr>${M.banche.map(banca).join('')}
    <tr class="tot"><td>Totale</td><td class="num">${eur(M.acc)}</td><td class="num">${eur(M.ut)}</td><td class="num">${pct(M.ut, M.acc)}</td><td class="num">${M.sconfino > 0.005 ? eur(M.sconfino) : '–'}</td><td><span class="pill nowrap ${clsGrav(M.grav)}">${CR_STATO_BREVE[stPeggio]}</span></td><td class="num">${prec ? segnato(M.ut - prec.ut) : '–'}</td><td>${semH(M.sem)}</td></tr></table></div>
    <div class="small muted" style="margin-top:6px">Sconfino = utilizzato − accordato operativo, se positivo, riga per riga. Utilizzo = utilizzato ÷ accordato. Il semaforo di una banca guarda l'utilizzo delle sole linee rotative (anticipi e fidi di cassa), quello del totale tutte le linee.${M.cr && M.cr.tot_accordato_prospetto != null && Math.abs(Number(M.cr.tot_accordato_prospetto) - M.acc) > 0.5 ? ` <b class="warn">Il totale accordato del prospetto (${eur2(M.cr.tot_accordato_prospetto)}) differisce dalla somma delle righe (${eur2(M.acc)}) di ${eur2(Number(M.cr.tot_accordato_prospetto) - M.acc)}: manca una riga di poco conto o c'è un'imprecisione. Verifica nel modulo.</b>` : ''}${M.cr && M.cr.tot_utilizzato_prospetto != null && Math.abs(Number(M.cr.tot_utilizzato_prospetto) - M.ut) > 0.5 ? ` <b class="warn">Il totale utilizzato del prospetto (${eur2(M.cr.tot_utilizzato_prospetto)}) differisce dalla somma delle righe (${eur2(M.ut)}).</b>` : ''}</div></div>
  <div class="row2">
    <div class="card"><h3>Per tipo di linea</h3><table class="resp"><tr><th>Linea</th><th class="num">Accordato</th><th class="num">Utilizzato</th><th class="num">Utilizzo</th></tr>${M.gruppi.filter(g => g.n).map(g => `<tr><td>${CR_GRUPPI[g.g]}<span class="d2">${g.n} ${g.n === 1 ? 'rapporto' : 'rapporti'}</span></td><td class="num">${eur(g.acc)}</td><td class="num">${eur(g.ut)}</td><td class="num">${g.g === 'finanziamenti' ? '–' : pct(g.ut, g.acc)}</td></tr>`).join('')}</table>
      <div class="small muted" style="margin-top:6px">Anticipi = autoliquidanti ed export (anche «a scadenza»). Fidi di cassa = rapporti a revoca.</div></div>
    <div class="card"><h3>Garanzie e richieste</h3>${M.gar.length ? `<table class="resp"><tr><th>Banca</th><th>Garanti</th><th class="num">Valore</th><th class="num">Importo garantito</th></tr>${M.gar.map(g => `<tr><td>${esc(g.banca)}</td><td class="small">${esc(g.garanti || '')}</td><td class="num">${g.valore != null ? eur(g.valore) : '–'}</td><td class="num">${g.importo_garantito != null ? eur(g.importo_garantito) : '–'}</td></tr>`).join('')}<tr class="tot"><td colspan="2">Fideiussioni e garanzie ricevute</td><td class="num">${eur(sum(M.gar, g => g.valore))}</td><td class="num">${M.gar.some(g => g.importo_garantito != null) ? eur(sum(M.gar, g => g.importo_garantito)) : '–'}</td></tr></table>` : '<div class="muted small">Nessuna garanzia inserita.</div>'}
      <h4 style="margin:12px 0 4px;font-size:13px">Richieste di prima informazione</h4>${M.ric.length ? `<ul class="list">${M.ric.map(r => `<li><span>${esc(r.intermediario)}${r.causale ? ` <span class="small muted">· ${esc(r.causale)}</span>` : ''}</span><b>${fmtD(d10(r.data))}</b></li>`).join('')}</ul>` : '<div class="muted small">Nessuna richiesta.</div>'}
      <h4 style="margin:12px 0 4px;font-size:13px">Crediti scaduti · sezione informativa</h4>${M.sca.length ? `<ul class="list">${M.sca.map(x => `<li><span>${esc(x.banca)}${x.nota ? ` <span class="small muted">· ${esc(x.nota)}</span>` : ''}</span><b class="${x.stato === 'impagato' ? 'bad' : ''}">${x.importo != null ? eur(x.importo) + ' · ' : ''}${x.stato}</b></li>`).join('')}</ul>` : '<div class="muted small">Nessuno indicato.</div>'}${M.cr && M.cr.nota ? `<div class="small muted" style="margin-top:8px">${esc(M.cr.nota)}</div>` : ''}</div></div>
  <div class="card"><h3>Confronto con Fiammetta a fine mese</h3>${confrontoH(M)}</div>
  <div class="card"><div class="head" style="margin-bottom:8px"><h3 style="margin:0">Storico</h3><select class="btn sm" onchange="UI.crN(this.value)">${[12, 24, 36].map(n => `<option value="${n}" ${N === n ? 'selected' : ''}>ultimi ${n} mesi</option>`).join('')}</select></div>
    <div class="small muted" style="margin-bottom:8px">Mesi inseriti: <b>${serie.length}</b> (da ${meseLabel(serie[0].mese)} a ${meseLabel(serie[serie.length - 1].mese)})${lacune ? ` · <span class="warn">ci sono ${lacune} ${lacune === 1 ? 'salto' : 'salti'} tra i mesi</span>` : ''}. ${serie.length < N ? `Lo storico si completa con «Inserisci un mese passato» (richiedi la CR a 36 mesi).` : ''}</div>
    <div class="scroll"><table class="resp"><tr><th>Mese</th><th class="num">Accordato</th><th class="num">Utilizzato</th><th class="num">Utilizzo</th><th class="num">Sconfino</th><th>Stato peggiore</th><th>Semaforo</th></tr>${ultimi.map(m => `<tr class="clic${m.mese === ms ? ' on' : ''}" onclick="UI.crMese('${m.mese}')"><td>${meseLabel(m.mese)}</td><td class="num">${eur(m.acc)}</td><td class="num">${eur(m.ut)}</td><td class="num">${pct(m.ut, m.acc)}</td><td class="num ${m.sconfino > 0.005 ? 'bad' : 'muted'}">${m.sconfino > 0.005 ? eur(m.sconfino) : '–'}</td><td><span class="pill nowrap ${clsGrav(m.grav)}">${CR_STATO_BREVE[CR_STATI.map(([k]) => k).find(k => CR_GRAVITA[k] === m.grav)]}</span></td><td>${semH(m.sem)}</td></tr>`).join('')}</table></div>
    <h4 style="margin:14px 0 4px;font-size:13px">Per banca, negli ultimi ${Math.min(N, serie.length)} mesi inseriti</h4>
    <div class="scroll"><table class="resp"><tr><th>Banca</th><th class="num">Mesi con sconfino</th><th class="num">Sconfino massimo</th><th class="num">Mesi con scaduto oltre 90 giorni</th></tr>${Object.values(storia).sort((a, b) => b.sconf - a.sconf || a.banca.localeCompare(b.banca)).map(x => `<tr><td>${esc(x.banca)}</td><td class="num ${x.sconf ? 'warn' : ''}">${x.sconf} su ${x.mesi}</td><td class="num">${x.max > 0.005 ? eur(x.max) + `<span class="d2">${meseLabel(x.maxMese)}</span>` : '–'}</td><td class="num ${x.scaduto ? 'bad' : ''}">${x.scaduto} su ${x.mesi}</td></tr>`).join('')}</table></div></div>
  </div>`;
}
const bancheTabsH = () => `<div class="tabs"><button class="${S.bancheTab === 'cr' ? '' : 'on'}" onclick="UI.bancheTab('pos')">Posizione finanziaria</button><button class="${S.bancheTab === 'cr' ? 'on' : ''}" onclick="UI.bancheTab('cr')">Come ci vedono le banche</button></div>`;
function pageBanche() {
  if (!DOC().ok) return pageBancheBase();
  if (S.bancheTab === 'cr') return pageBancheCR();
  return pageBancheBase().replace('<div class="stack">', bancheTabsH() + '<div class="stack">');
}
// ---- Azioni dei documenti di controllo ----
function docControllaFile(f) {
  if (!DOC_EXT.test(f.name)) throw new Error('formato non ammesso: usa PDF, immagine, Word, Excel, CSV, PEC (.eml) o ZIP');
  if (f.size > 10 * 1024 * 1024) throw new Error('il file supera i 10 MB');
}
const docPercorso = (s, f) => 'controllo/' + s.tipo_id + '/' + s.periodo + '/' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '-' + f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
const ora = () => new Date().toISOString();
async function docCaricaFile(f, s) {
  docControllaFile(f); const percorso = docPercorso(s, f);
  const up = await S.sb.storage.from('documenti').upload(percorso, f, { contentType: f.type || 'application/octet-stream', upsert: false }); if (up.error) throw up.error;
  return { file_nome: f.name, file_percorso: percorso, file_tipo: f.type || null, file_dimensione: f.size, caricato_da: chi(), caricato_il: ora() };
}
const togliFile = async p => { if (p) { try { await S.sb.storage.from('documenti').remove([p]); } catch (e) { console.warn(e); } } };
Object.assign(UI, {
  bancheTab(t) { S.bancheTab = t === 'cr' ? 'cr' : 'pos'; S.dett = null; S._keepScroll = false; render(); },
  crMese(m) { S.crMese = m; S._keepScroll = true; render(); },
  crN(n) { S.crN = Number(n) || 12; S._keepScroll = true; render(); },
  docTab(t) { S.docTab = t; S._keepScroll = false; render(); },
  docFiltro(v) { S.docFiltro = v; S._keepScroll = true; render(); },
  docCarica(id) { S.modal = { type: 'doc_up', id }; render(); },
  docSalta(id) { S.modal = { type: 'doc_salta', id }; render(); },
  async docApri(id) {
    const s = DOC().scad.find(x => x.id === id); if (!s || !s.file_percorso) return toast('Nessun file collegato');
    const w = window.open('', '_blank');
    try { const r = await S.sb.storage.from('documenti').createSignedUrl(s.file_percorso, 300); if (r.error) throw r.error; if (w) w.location = r.data.signedUrl; else location.href = r.data.signedUrl; }
    catch (e) { if (w) w.close(); console.error(e); toast('Non riesco ad aprire il file: ' + (e.message || e), 6000); }
  },
  // Il caricamento chiude la scadenza: nessun pulsante di conferma. Per la Centrale Rischi restano da inserire i dati del mese (promemoria, non ritardo).
  async docSalvaFile(form, id) {
    await guard(async () => {
      const s = docElenco().find(x => x.id === id); if (!s) throw new Error('scadenza non trovata');
      const f = form.file.files[0]; if (!f) throw new Error('scegli il file');
      const campi = await docCaricaFile(f, s), cr = s.t.modulo === 'cr', ms = /^\d{4}-\d{2}$/.test(s.periodo) ? s.periodo + '-01' : null;
      const completo = cr && (s.dati === 'completo' || (ms && DOC().cr.some(m => d10(m.mese) === ms && m.completo)));
      const upd = { ...campi, aggiornato_da: chi(), aggiornato_il: ora() }, nota = form.nota.value.trim();
      if (s.t.natura !== 'evento') { upd.stato = 'caricato'; upd.motivo = null; upd.dati = cr ? (completo ? 'completo' : 'da_inserire') : 'nessuno'; }
      if (nota || s.nota) upd.nota = nota || null;
      const { error } = await S.sb.from('doc_scadenze').update(upd).eq('id', id);
      if (error) { await togliFile(campi.file_percorso); throw error; }
      if (s.file_percorso && s.file_percorso !== campi.file_percorso) await togliFile(s.file_percorso);
      await reloadDoc(); S._keepScroll = true;
      S.modal = cr && ms && !completo ? { type: 'doc_cr', id, mese: ms, wide: true } : null;
      render();
    }, 'File caricato: la scadenza è chiusa');
  },
  async docSaltaSalva(form, id) {
    await guard(async () => {
      const motivo = form.motivo.value.trim(); if (!motivo) throw new Error('scrivi il motivo');
      const { error } = await S.sb.from('doc_scadenze').update({ stato: 'saltato', motivo, aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', id); if (error) throw error;
      S.modal = null; await reloadDoc(); S._keepScroll = true; render();
    }, 'Scadenza saltata, con il motivo');
  },
  async docRiapri(id) {
    await guard(async () => { const { error } = await S.sb.from('doc_scadenze').update({ stato: 'da_caricare', motivo: null, aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', id); if (error) throw error; await reloadDoc(); S._keepScroll = true; render(); }, 'Scadenza riaperta');
  },
  // documenti evento (PEC, lettere, delibere)
  docEvento(id) { S.modal = { type: 'doc_evento', id: id || null }; render(); },
  docEventoTipo(sel) {
    const o = sel.options[sel.selectedIndex], p = o && o.dataset.prev, f = sel.form, r = f.querySelector('.rev');
    if (r) { r.style.display = p ? '' : 'none'; const s = r.querySelector('.prev'); if (s) s.textContent = p || ''; }
  },
  async docSalvaEvento(form, id) {
    await guard(async () => {
      const D = DOC(), tipo = D.tipi.find(t => t.id === form.tipo.value); if (!tipo) throw new Error('scegli il tipo');
      const titolo = form.titolo.value.trim(); if (!titolo) throw new Error("scrivi l'oggetto del documento");
      const dd = form.data_documento.value; if (!dd) throw new Error('manca la data del documento');
      const rev = form.revisione && form.revisione.value || null; let termine = form.termine.value || null;
      if (rev && tipo.giorni_preavviso && !termine) termine = addDays(rev, -tipo.giorni_preavviso);
      const rec = { tipo_id: tipo.id, titolo, banca: form.banca.value.trim() || null, data_documento: dd, data_revisione: rev, termine, nota: form.nota.value.trim() || null, aggiornato_da: chi(), aggiornato_il: ora() };
      const f = form.file.files[0], vecchio = id ? D.scad.find(x => x.id === id) : null, base = { tipo_id: tipo.id, periodo: vecchio ? vecchio.periodo : 'ev-' + nuovoId() };
      let campi = null; if (f) campi = await docCaricaFile(f, base);
      try {
        if (id) {
          if (vecchio && d10(vecchio.termine) !== termine) { rec.termine_fatto_il = null; rec.termine_fatto_da = null; }
          const { error } = await S.sb.from('doc_scadenze').update({ ...rec, ...(campi || {}) }).eq('id', id); if (error) throw error;
          if (campi && vecchio && vecchio.file_percorso) await togliFile(vecchio.file_percorso);
        } else {
          const { error } = await S.sb.from('doc_scadenze').insert({ ...rec, ...(campi || {}), periodo: base.periodo, stato: 'caricato', dati: 'nessuno', creato_da: chi() }); if (error) throw error;
        }
      } catch (e) { if (campi) await togliFile(campi.file_percorso); throw e; }
      S.docTab = 'eventi'; S.modal = null; await reloadDoc(); S._keepScroll = false; render();
    }, id ? 'Documento aggiornato' : 'Documento aggiunto' + ' · se ha un termine compare in «Oggi»');
  },
  async docTermineFatto(id) {
    await guard(async () => { const { error } = await S.sb.from('doc_scadenze').update({ termine_fatto_il: ora(), termine_fatto_da: chi(), aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', id); if (error) throw error; await reloadDoc(); S._keepScroll = true; render(); }, 'Termine segnato come rispettato');
  },
  async docTermineRiapri(id) {
    await guard(async () => { const { error } = await S.sb.from('doc_scadenze').update({ termine_fatto_il: null, termine_fatto_da: null, aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', id); if (error) throw error; await reloadDoc(); S._keepScroll = true; render(); }, 'Termine riaperto');
  },
  chiediEliminaEvento(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const s = docElenco().find(x => x.id === id); if (!s) return;
    UI.chiedi({ titolo: 'Eliminare questo documento?', bottone: 'Sì, elimina', azione: 'eliminaEvento', arg: id, avviso: s.file_percorso ? "Si elimina anche il file collegato. L'operazione non si può annullare." : undefined,
      dettaglio: `<b>${esc(docNome(s))}</b><div class="small muted">${esc(s.t.nome)}${s.banca ? ' · ' + esc(s.banca) : ''} · del ${fmtD(d10(s.data_documento))}${s.termine ? ' · termine ' + fmtD(d10(s.termine)) : ''}</div>` });
  },
  async eliminaEvento(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => {
      const s = DOC().scad.find(x => x.id === id); if (!s) return;
      const { data, error } = await S.sb.from('doc_scadenze').delete().eq('id', id).select(); if (error) throw error;
      if (!data || !data.length) throw new Error('non eliminato: non hai il permesso, oppure non esiste più');
      await togliFile(s.file_percorso); await reloadDoc(); S._keepScroll = true; render();
    }, 'Documento eliminato');
  },
  // elenco dei documenti (tipi)
  docTipo(id) { S.modal = { type: 'doc_tipo', id: id || null }; render(); },
  docTipoNatura(f) {
    const ev = f.natura.value === 'evento', una = f.frequenza && f.frequenza.value === 'una_tantum', set = (c, on) => { const e = f.querySelector(c); if (e) e.style.display = on ? '' : 'none'; };
    set('.ric', !ev); set('.evt', ev); set('.fm', !ev && f.frequenza.value !== 'mensile' && !una);
  },
  async docTipoSalva(form, id) {
    await guard(async () => {
      const D = DOC(), vecchio = id ? D.tipi.find(t => t.id === id) : null, ev = vecchio ? vecchio.natura === 'evento' : form.natura.value === 'evento';
      const nome = form.nome.value.trim(); if (!nome) throw new Error('scrivi il nome del documento');
      const iv = k => { const t = form[k] && form[k].value.trim(); return t === '' || t == null ? null : Number(t); };
      const rec = { nome, categoria: form.categoria.value, responsabile: form.responsabile.value.trim() || 'Andrea', dove_si_scarica: form.dove_si_scarica.value.trim() || null, nota: form.nota.value.trim() || null, aggiornato_da: chi(), aggiornato_il: ora() };
      if (ev) { rec.giorni_preavviso = iv('giorni_preavviso'); if (rec.giorni_preavviso != null && (rec.giorni_preavviso < 1 || rec.giorni_preavviso > 365)) throw new Error('il preavviso va da 1 a 365 giorni'); }
      else {
        rec.frequenza = form.frequenza.value; rec.giorno = iv('giorno'); rec.mese_rif = iv('mese_rif'); rec.mesi_dopo = iv('mesi_dopo') || 0; rec.periodo_ref = form.periodo_ref.value; rec.ancora = form.ancora.value || null; rec.genera_dal = form.genera_dal.value || OGGI;
        if (rec.giorno != null && (rec.giorno < 1 || rec.giorno > 31)) throw new Error('il giorno va da 1 a 31');
        if (rec.frequenza === 'mensile') rec.mese_rif = rec.mese_rif || 1;
        if (rec.frequenza !== 'una_tantum' && !rec.ancora && (rec.giorno == null || rec.mese_rif == null)) throw new Error('indica il giorno e il primo mese, oppure una data nota di scadenza');
      }
      let tid = id;
      if (!id) {
        const base = nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'documento'; tid = (ev ? 'ev-' : '') + base;
        for (let n = 2; D.tipi.some(t => t.id === tid); n++) tid = (ev ? 'ev-' : '') + base + '-' + n;
        const r = { ...rec, id: tid, natura: ev ? 'evento' : 'ricorrente', creato_da: chi(), ordine: 90 + D.tipi.length }; if (ev) r.frequenza = 'evento';
        const { error } = await S.sb.from('doc_tipi').insert(r); if (error) throw error;
      } else {
        // regola cambiata: le scadenze future non ancora toccate si ricalcolano
        const cambiata = vecchio && !ev && ['frequenza', 'giorno', 'mese_rif', 'mesi_dopo', 'periodo_ref', 'ancora', 'genera_dal'].some(k => String(d10(vecchio[k]) ?? vecchio[k] ?? '') !== String(rec[k] ?? ''));
        const { error } = await S.sb.from('doc_tipi').update(rec).eq('id', id); if (error) throw error;
        if (cambiata) { const r = await S.sb.from('doc_scadenze').delete().eq('tipo_id', id).eq('stato', 'da_caricare').is('file_percorso', null).is('nota', null).gte('scadenza', OGGI).select(); if (r.error) toast('Le scadenze già create non si sono ricalcolate: ' + r.error.message, 6000); }
      }
      if (!ev) { const g = await S.sb.rpc('doc_genera', { orizzonte: 90 }); if (g.error) throw g.error; }
      S.modal = null; await reloadDoc(); S._keepScroll = true; render();
    }, id ? 'Documento aggiornato' : 'Documento aggiunto all\'elenco');
  },
  async docTipoToggle(id) {
    await guard(async () => {
      const t = DOC().tipi.find(x => x.id === id); if (!t) return;
      const { error } = await S.sb.from('doc_tipi').update({ attivo: !t.attivo, aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', id); if (error) throw error;
      if (!t.attivo && t.natura === 'ricorrente') await S.sb.rpc('doc_genera', { orizzonte: 90 });
      await reloadDoc(); S._keepScroll = true; render();
    }, 'Fatto');
  },
  chiediEliminaTipo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    const t = DOC().tipi.find(x => x.id === id); if (!t) return; const n = DOC().scad.filter(s => s.tipo_id === id).length;
    UI.chiedi({ titolo: 'Eliminare questo documento dall\'elenco?', bottone: 'Sì, elimina', azione: 'eliminaTipo', arg: id,
      avviso: n ? `Ha ${n} ${n === 1 ? 'scadenza' : 'scadenze'} registrate: non si può eliminare. Usa «Sospendi» per fermare le nuove scadenze.` : "L'operazione non si può annullare.",
      dettaglio: `<b>${esc(t.nome)}</b><div class="small muted">${docRegola(t)}</div>` });
  },
  async eliminaTipo(id) {
    if (!puoElim()) return UI.nonAutorizzato();
    await guard(async () => {
      if (DOC().scad.some(s => s.tipo_id === id)) throw new Error('ha scadenze registrate: usa «Sospendi»');
      const { data, error } = await S.sb.from('doc_tipi').delete().eq('id', id).select(); if (error) throw error;
      if (!data || !data.length) throw new Error('non eliminato: non hai il permesso, oppure non esiste più');
      await reloadDoc(); S._keepScroll = true; render();
    }, 'Documento tolto dall\'elenco');
  },
  // Centrale Rischi
  crApri(ms, scadId) { S.modal = { type: 'doc_cr', id: scadId || null, mese: ms, wide: true }; render(); },
  crNuovoMese() { S.modal = { type: 'doc_crmese' }; render(); },
  crNuovoMeseVai(f) { const m = f.mese.value; if (!/^\d{4}-\d{2}$/.test(m)) return toast('Scegli il mese'); UI.crApri(m + '-01'); },
  crAdd(k) {
    const m = { r: ['cr-righe', crRigaH], g: ['cr-gar', crGarH], s: ['cr-sca', crScaH], q: ['cr-ric', crRicH] }[k], t = document.getElementById(m[0]); if (!t) return;
    const ult = k === 'r' ? [...t.querySelectorAll('.cr-r')].pop() : null, base = ult ? { banca: ult.querySelector('[name=banca]').value } : {};
    t.insertAdjacentHTML('beforeend', m[1](base)); const r = t.lastElementChild; const i = r && r.querySelector('input'); if (i) i.focus(); UI.crCalc();
  },
  crDel(b) { const tr = b.closest('tr'); if (tr) tr.remove(); UI.crCalc(); },
  crAuto() { const f = document.getElementById('fcr'); if (f && f.dataset.auto === '1' && S.modal && !S.modal._pdf) { S.modal._pdf = true; UI.crLeggiPdf(); } },
  async crLeggiPdf() {
    const f = document.getElementById('fcr'), msg = document.getElementById('cr-pdf-msg'); if (!f || !f.dataset.pdf) return;
    const set = t => { if (msg) msg.innerHTML = t; }, ms = f.dataset.mese; set('Leggo il PDF della Centrale Rischi…');
    try {
      const R = await crLeggiPdfDati(f.dataset.pdf, ms); if (document.getElementById('fcr') !== f) return;
      if (!R.righe.length) { set(`Nel PDF non trovo i rapporti di ${meseLabel(ms)}${R.mesi.length ? ' (contiene: ' + R.mesi.map(m => meseLabel(m + '-01')).join(', ') + ')' : ''}. Compila a mano.`); return; }
      const D = DOC(), ex = L => L.filter(x => d10(x.mese) === ms), mesi = D.cr.map(m => d10(m.mese)).sort(), da = mesi.filter(m => m < ms).pop() || mesi.find(m => m > ms) || null;
      // descrizione e tipo si riprendono dai dati già salvati di questo mese, se ci sono, altrimenti dal mese vicino
      const rif = ex(D.righe).length ? ms : da, dal = L => rif ? L.filter(x => d10(x.mese) === rif) : [], dove = rif === ms ? 'nei dati già salvati' : 'a ' + meseLabel(rif);
      const ab = crAbbina(R.righe, dal(D.righe)); crAbbinaGar(R.gar, dal(D.gar));
      const put = (id, arr, h, esist) => { document.getElementById(id).innerHTML = arr.map((x, i) => h({ ...x, id: esist[i] ? esist[i].id : '' })).join(''); };
      put('cr-righe', R.righe, crRigaH, ex(D.righe)); put('cr-gar', R.gar, crGarH, ex(D.gar)); put('cr-sca', R.sca, crScaH, ex(D.sca)); put('cr-ric', R.ric, crRicH, ex(D.ric)); UI.crCalc();
      const av = [...R.righe.filter(r => r.stato_rapporto !== 'regolare').map(r => `${r.banca} · ${r.descrizione} (accordato ${eur(r.accordato)}): ${CR_STATO_BREVE[r.stato_rapporto]}`), ...R.avvisi,
        ...R.sca.filter(s => s.stato === 'impagato').map(s => `${s.banca}: credito scaduto impagato di ${eur(s.importo)}`),
        ...(rif ? ab.nuovi.map(r => `${r.banca} · ${r.descrizione} (accordato ${eur(r.accordato)}): non c'era ${dove}, controlla descrizione e tipo`).concat(ab.persi.map(p => `${p.banca} · ${p.descrizione}: c'era ${dove}, nel PDF non c'è più`)) : [])];
      set(`<b>Letti dal PDF:</b> ${R.righe.length} rapporti, ${R.gar.length} garanzie, ${R.sca.length} crediti scaduti, ${R.ric.length} richieste. Controlla le righe e poi salva.` + (av.length ? `<ul style="margin:4px 0 0 18px">${av.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''));
    } catch (e) { console.error(e); set('Non sono riuscito a leggere il PDF (' + esc(e.message || e) + '). Compila a mano.'); }
  },
  crCalc() {
    const f = document.getElementById('fcr'), el = document.getElementById('cr-tot'); if (!f || !el) return;
    let acc = 0, ut = 0, sc = 0, n = 0;
    f.querySelectorAll('#cr-righe .cr-r').forEach(tr => {
      const g = k => num(tr.querySelector(`[name=${k}]`).value), a = g('accordato') || 0, op = g('accordato_operativo'), u = g('utilizzato'), s = u == null ? 0 : Math.max(0, u - (op == null ? a : op));
      const sm = tr.querySelector('[name=saldo_medio]'), rev = tr.querySelector('[name=categoria]').value === 'revoca'; if (sm.disabled === rev) { sm.disabled = !rev; sm.placeholder = rev ? '' : 'solo a revoca'; }
      acc += a; ut += u || 0; sc += s; n++; const c = tr.querySelector('.cr-sc'); c.textContent = u == null ? '' : s > 0.005 ? eur(s) : '–'; c.className = 'num cr-sc ' + (s > 0.005 ? 'bad' : 'muted');
    });
    const ta = num(f.tot_accordato.value), tu = num(f.tot_utilizzato.value), av = [];
    if (ta != null && Math.abs(ta - acc) > 0.5) av.push(`La somma degli accordati (${eur2(acc)}) differisce dal totale del prospetto (${eur2(ta)}) di ${eur2(ta - acc)}: manca una riga o c'è un errore.`);
    if (tu != null && Math.abs(tu - ut) > 0.5) av.push(`La somma degli utilizzati (${eur2(ut)}) differisce dal totale del prospetto (${eur2(tu)}) di ${eur2(tu - ut)}.`);
    el.innerHTML = `Rapporti: <b>${n}</b> · accordato <b>${eur(acc)}</b> · utilizzato <b>${eur(ut)}</b> (${pct(ut, acc)}) · sconfinamenti <b class="${sc > 0.005 ? 'bad' : ''}">${eur(sc)}</b>` + (av.length ? `<div class="chk-w" style="margin-top:6px">${av.map(esc).join('<br>')}</div>` : '');
  },
  async crSalva(form, completo) {
    await guard(async () => {
      const ms = form.dataset.mese, D = DOC(), E = D.cr.find(m => d10(m.mese) === ms), esiste = L => L.filter(x => d10(x.mese) === ms);
      const scad = form.dataset.scad ? D.scad.find(s => s.id === form.dataset.scad) : D.scad.find(s => s.tipo_id === 'cr-bankit' && s.periodo === ms.slice(0, 7));
      const val = (tr, k) => { const e = tr.querySelector(`[name=${k}]`); return e ? e.value.trim() : ''; };
      const nm = (tr, k) => { const t = val(tr, k); if (t === '') return null; const x = num(t); if (x == null) throw new Error('valore non numerico: «' + t + '»'); return x; };
      const righe = [...form.querySelectorAll('#cr-righe .cr-r')].map((tr, i) => ({ id: tr.dataset.id || null, rec: { ordine: i + 1, banca: val(tr, 'banca'), descrizione: val(tr, 'descrizione') || null, categoria: val(tr, 'categoria'), tipo: val(tr, 'tipo'), stato_rapporto: val(tr, 'stato_rapporto'), accordato: nm(tr, 'accordato'), accordato_operativo: nm(tr, 'accordato_operativo'), utilizzato: nm(tr, 'utilizzato'), saldo_medio: val(tr, 'categoria') === 'revoca' ? nm(tr, 'saldo_medio') : null, importo_garantito: nm(tr, 'importo_garantito') } }));
      if (completo && !righe.length) throw new Error('inserisci almeno un rapporto');
      righe.forEach((r, i) => { const x = r.rec, c = `riga ${i + 1}${x.banca ? ' (' + x.banca + ')' : ''}`;
        if (!x.banca) throw new Error(`${c}: scrivi la banca`); if (x.accordato == null || x.accordato < 0) throw new Error(`${c}: manca l'accordato`);
        if (x.accordato_operativo != null && x.accordato_operativo > x.accordato + 0.005) throw new Error(`${c}: l'accordato operativo non può superare l'accordato`);
        if (x.utilizzato != null && x.utilizzato < 0) throw new Error(`${c}: l'utilizzato non può essere negativo`); if (completo && x.utilizzato == null) throw new Error(`${c}: manca l'utilizzato`); });
      const pieno = (tr, ks) => ks.some(k => val(tr, k) !== '');
      const gar = [...form.querySelectorAll('#cr-gar .cr-g')].filter(tr => pieno(tr, ['banca', 'garanti', 'valore', 'importo_garantito'])).map((tr, i) => { const rec = { ordine: i + 1, banca: val(tr, 'banca'), garanti: val(tr, 'garanti') || null, valore: nm(tr, 'valore'), importo_garantito: nm(tr, 'importo_garantito') }; if (!rec.banca) throw new Error('garanzie: scrivi la banca'); return { id: tr.dataset.id || null, rec }; });
      const sca = [...form.querySelectorAll('#cr-sca .cr-s')].filter(tr => pieno(tr, ['banca', 'importo', 'nota'])).map((tr, i) => { const rec = { ordine: i + 1, banca: val(tr, 'banca'), importo: nm(tr, 'importo'), stato: val(tr, 'stato'), nota: val(tr, 'nota') || null }; if (!rec.banca) throw new Error('crediti scaduti: scrivi la banca'); return { id: tr.dataset.id || null, rec }; });
      const ric = [...form.querySelectorAll('#cr-ric .cr-q')].filter(tr => pieno(tr, ['data', 'intermediario', 'causale'])).map((tr, i) => { const rec = { ordine: i + 1, data: val(tr, 'data') || null, intermediario: val(tr, 'intermediario'), causale: val(tr, 'causale') || null }; if (!rec.intermediario) throw new Error('richieste di prima informazione: scrivi l\'intermediario'); return { id: tr.dataset.id || null, rec }; });
      const rm = { mese: ms, scadenza_id: scad ? scad.id : null, completo, tot_accordato_prospetto: num(form.tot_accordato.value), tot_utilizzato_prospetto: num(form.tot_utilizzato.value), nota: form.nota.value.trim() || null };
      if (!E) rm.creato_da = chi(); if (completo) { rm.compilato_da = chi(); rm.compilato_il = ora(); }
      const u = await S.sb.from('cr_mesi').upsert(rm, { onConflict: 'mese' }); if (u.error) throw u.error;
      const sync = async (tab, items, esist) => {
        const tenuti = new Set(items.filter(x => x.id).map(x => x.id)), via = esist.filter(x => !tenuti.has(x.id)).map(x => x.id);
        if (via.length) { if (!puoElim()) throw new Error('togliere righe già salvate richiede il permesso di eliminare'); const r = await S.sb.from(tab).delete().in('id', via); if (r.error) throw r.error; }
        for (const it of items.filter(x => x.id)) { const r = await S.sb.from(tab).update(it.rec).eq('id', it.id); if (r.error) throw r.error; }
        const nuovi = items.filter(x => !x.id).map(x => ({ ...x.rec, mese: ms })); if (nuovi.length) { const r = await S.sb.from(tab).insert(nuovi); if (r.error) throw r.error; }
      };
      await sync('cr_righe', righe, esiste(D.righe)); await sync('cr_garanzie', gar, esiste(D.gar)); await sync('cr_scaduti', sca, esiste(D.sca)); await sync('cr_richieste', ric, esiste(D.ric));
      if (scad && scad.stato === 'caricato') { const r = await S.sb.from('doc_scadenze').update({ dati: completo ? 'completo' : 'da_inserire', aggiornato_da: chi(), aggiornato_il: ora() }).eq('id', scad.id); if (r.error) throw r.error; }
      S.modal = null; await reloadDoc(); if (completo) S.crMese = ms; S._keepScroll = true; render();
    }, completo ? 'Dati della Centrale Rischi salvati' : 'Bozza salvata: i dati restano da inserire');
  },
  crAllineaFido(banca, valore) { return UI.fido(banca, 'cassa', 'accordato', String(valore).replace('.', ',')); }
});

// ---------- Accesso e avvio ----------
function renderLogin(msg) {
  $('#app').innerHTML = `<div class="login"><form class="login-card" onsubmit="event.preventDefault();doLogin(this)"><h1>Fiam<em>metta</em></h1><p class="small muted" style="margin:0 0 14px">Amministrazione e finanza · accesso riservato</p><div class="field"><label for="le">Email</label><input id="le" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="lp">Password</label><input id="lp" name="password" type="password" autocomplete="current-password" required></div><div class="err" id="lerr">${esc(msg || '')}</div><button class="btn primary" style="justify-content:center;width:100%;padding:10px">Entra</button><div class="small muted" style="margin-top:12px;text-align:center"><a href="#" onclick="recupera();return false">Password dimenticata?</a></div></form></div>`;
}
function renderSetPassword(msg) {
  $('#app').innerHTML = `<div class="login"><form class="login-card" onsubmit="event.preventDefault();UI.password(this)"><h1>Fiam<em>metta</em></h1><p class="small muted">Benvenuto${S.email ? ', ' + esc(S.email) : ''}. Scegli la password con cui entrerai in Fiammetta.</p><div class="field"><label>Nuova password (almeno 10 caratteri)</label><input name="p1" type="password" autocomplete="new-password" minlength="10" required></div><div class="field"><label>Ripeti la password</label><input name="p2" type="password" autocomplete="new-password" required></div><div class="err">${esc(msg || '')}</div><button class="btn primary" style="justify-content:center;width:100%;padding:10px">Salva ed entra</button></form></div>`;
}
async function recupera() {
  const email = ($('#le').value || '').trim(); if (!email) { $('#lerr').textContent = 'Scrivi la tua email, poi premi «Password dimenticata?».'; return; }
  const { error } = await S.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $('#lerr').textContent = error ? 'Non riesco a inviare il messaggio: ' + error.message : 'Se l\'indirizzo è abilitato riceverai un messaggio con il collegamento per scegliere una nuova password.';
}
async function doLogin(form) {
  const btn = form.querySelector('button'); btn.disabled = true; $('#lerr').textContent = '';
  const { error } = await S.sb.auth.signInWithPassword({ email: form.email.value.trim(), password: form.password.value });
  btn.disabled = false;
  if (error) { $('#lerr').textContent = /invalid/i.test(error.message) ? 'Email o password non corretti.' : 'Accesso non riuscito: ' + error.message; return; }
  start();
}
async function start() {
  $('#app').innerHTML = '<div class="loading">Carico i dati…</div>';
  const { data: { session } } = await S.sb.auth.getSession();
  if (!session) return renderLogin();
  S.email = (session.user.email || '').toLowerCase();
  if (S.setPwd) return renderSetPassword();
  try { await loadAll(); } catch (e) { console.error(e); $('#app').innerHTML = `<div class="loading">Non riesco a leggere i dati (${esc(e.message)}).<br><br><button class="btn" onclick="location.reload()">Riprova</button> <button class="btn" onclick="UI.logout()">Esci</button></div>`; return; }
  S.me = S.data.team.find(t => t.email.toLowerCase() === S.email && t.attivo);
  if (!S.me) { await S.sb.auth.signOut(); S.data = null; return renderLogin('Questo utente non è abilitato a Fiammetta. Chiedi ad Andrea di aggiungerlo al team.'); }
  try { const v = localStorage.getItem('fiammetta-view'); if (v && VISTE.some(x => x[0] === v)) S.view = v; } catch (e) {}
  render();
}
// Aggiornamento automatico: ogni 2 minuti, e appena la scheda torna in primo piano, Fiammetta chiede al database «quando è arrivato l'ultimo invio del gestionale?»
// (stato_dati). Se è cambiato (invio delle 3 di notte), se è passata la mezzanotte o se i dati hanno più di 10 minuti, rilegge tutto da sola, senza F5.
// Non tocca nulla mentre c'è una finestra aperta o si sta scrivendo in un campo.
async function controllaDati() {
  if (!S.data || !S.loadedAt || S.busy || S.modal || document.hidden || S._ctrl) return;
  const ae = document.activeElement; if (ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) return;
  S._ctrl = true;
  try {
    const { data, error } = await S.sb.rpc('stato_dati'); if (error) throw error;
    const nuovoInvio = data && data.ultimo_invio && data.ultimo_invio !== S.data.stato.ultimo_invio, giornoNuovo = isoLocal() !== OGGI, vecchi = Date.now() - S.loadedAt > 10 * 60000;
    if (nuovoInvio || giornoNuovo || vecchi) {
      await loadAll(); S._keepScroll = true; render();
      toast(nuovoInvio ? 'Dati nuovi dal gestionale (invio del ' + fmtDT(data.ultimo_invio) + '): pagina aggiornata' : giornoNuovo ? 'Nuovo giorno: dati aggiornati' : 'Dati aggiornati');
    }
  } catch (e) { console.error('controllo aggiornamenti', e); } finally { S._ctrl = false; }
}
setInterval(controllaDati, 120000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) controllaDati(); });
window.addEventListener('focus', controllaDati);

// ---------- Importi: sia il punto sia la virgola sono la virgola decimale ----------
// Durante la digitazione il campo accetta solo cifre e un separatore decimale (il punto diventa virgola), con massimo 2 decimali (3 per i tassi):
// nessun separatore delle migliaia. Sotto il campo si legge quanto verrà salvato.
function pulisciImporto(el) {
  const dec = Number(el.dataset.dec || 2), raw = el.value, pos = el.selectionStart == null ? raw.length : el.selectionStart;
  let out = '', sep = false, extra = false, troppi = false, nuova = null;
  for (let i = 0; i < raw.length; i++) {
    if (i === pos) nuova = out.length;
    const ch = raw[i];
    if (/\d/.test(ch)) { if (sep && out.split(',')[1].length >= dec) { troppi = true; continue; } out += ch; }
    else if (ch === ',' || ch === '.') { if (sep) { extra = true; continue; } sep = true; out += out === '' || out === '-' ? '0,' : ','; }
    else if (ch === '-' && out === '') out = '-';
  }
  if (nuova == null) nuova = out.length;
  if (out !== raw) { el.value = out; try { el.setSelectionRange(nuova, nuova); } catch (e) {} }
  if (el.closest('td') || el.dataset.nohint) return;
  let h = el.nextElementSibling; if (!h || !h.classList.contains('hint')) { h = document.createElement('div'); h.className = 'hint'; el.insertAdjacentElement('afterend', h); }
  const v = num(out);
  if (extra || troppi) { h.className = 'hint bad'; h.textContent = (extra ? 'Un solo separatore decimale (. oppure ,). ' : '') + (troppi ? `Massimo ${dec} decimali. ` : '') + 'Scrivi 1234,56, senza punto delle migliaia.' + (v == null ? '' : ' Ora vale ' + (dec > 2 ? String(v).replace('.', ',') + ' %' : eur2(v)) + '.'); }
  else { h.className = 'hint'; h.textContent = v == null || out === '-' ? '' : '= ' + (dec > 2 ? String(v).replace('.', ',') + ' %' : eur2(v)); }
}
document.addEventListener('input', e => { const el = e.target; if (el && el.matches && el.matches('input[inputmode=decimal]')) pulisciImporto(el); });
// «1.234,56» incollato (formato italiano con il punto delle migliaia) viene letto come 1234,56
document.addEventListener('paste', e => {
  const el = e.target; if (!el || !el.matches || !el.matches('input[inputmode=decimal]')) return;
  const t = ((e.clipboardData || window.clipboardData).getData('text') || '').trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) { e.preventDefault(); el.value = t.replace(/\./g, ''); pulisciImporto(el); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.modal) UI.closeModal(); });
(function init() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (/^(invite|recovery|magiclink|signup)$/.test(h.get('type') || '')) S.setPwd = true;
  const errDesc = h.get('error_description');
  S.sb = supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  S.sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') { S.setPwd = true; if (!S.data) start(); } });
  if (errDesc) { history.replaceState(null, '', location.pathname); renderLogin('Il collegamento non è valido o è scaduto (' + errDesc.replace(/\+/g, ' ') + '). Chiedi un nuovo invito oppure usa «Password dimenticata?».'); return; }
  // supabase-js legge la sessione dall'URL e poi lo ripulisce: aspettiamo un attimo prima di partire
  setTimeout(start, S.setPwd || location.hash.includes('access_token') ? 600 : 0);
})();
