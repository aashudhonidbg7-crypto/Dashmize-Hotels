const G2B_TOL = 1; // ₹1 tolerance on amount comparisons
const G2B_GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const G2B_ALIASES = {
  gstin:   ['vendor gstin','supplier gstin','gstin of supplier','gstin','ctin','supplier gstin/uin'],
  name:    ['vendor name','vendor','supplier name','trade/legal name','trade name','trdnm','legal name'],
  inv:     ['invoice number','invoice no.','invoice no','inv no','inum','invoice/note number','document number'],
  date:    ['invoice date','date','dt','invoice/note date','document date'],
  taxable: ['taxable value','taxable amount','taxable','txval','taxable value (₹)'],
  cgst:    ['cgst','central tax','central tax(₹)','cgst amount'],
  sgst:    ['sgst','state/ut tax','sgst/utgst','sgst amount','state tax','state/ut tax(₹)'],
  igst:    ['igst','integrated tax','integrated tax(₹)','igst amount'],
  cess:    ['cess','cess amount'],
  total:   ['total invoice value','grand total','invoice value','invoice value(₹)','total value','total','val']
};
const G2B_STATUS = {
  matched:   { label:'Matched',                      cls:'recon-matched' },
  mismatch:  { label:'Mismatch',                     cls:'recon-mismatch' },
  missing2b: { label:'Missing in GSTR-2B',           cls:'recon-missing2b' },
  missingpr: { label:'Missing in Purchase Register', cls:'recon-missingpr' }
};
const G2B_ORDER = { mismatch:0, missing2b:1, missingpr:2, matched:3 };

let g2bPR = null, g2bGB = null, g2bPRMeta = null, g2bGBMeta = null;
let g2bResult = null, g2bTab = 'all', g2bPage = 1, g2bPageSize = 25, g2bRunning = false, g2bGenericHidden = false;

/* ---------- small helpers ---------- */
function g2bToast(m, e) { if (typeof showToast === 'function') showToast(m, !!e); else alert(m); }
function g2bCan(a) { return typeof can === 'function' ? can('gstReconciliation', a) : true; }
function g2bEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function g2bR2(n) { return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100; }
function g2bFmt(n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits:2, maximumFractionDigits:2 }); }
function g2bFmtSigned(n) { n = g2bR2(n); if (n === 0) return g2bFmt(0); return (n < 0 ? '−' : '+') + g2bFmt(Math.abs(n)); }
function g2bPad(n) { return String(n).padStart(2, '0'); }
function g2bNum(v) { if (v === null || v === undefined || v === '') return 0; const n = parseFloat(String(v).replace(/[₹,\s]/g, '')); return isNaN(n) ? 0 : n; }
function g2bNorm(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }
function g2bLoose(s) { return g2bNorm(s).replace(/[^A-Z0-9]/g, ''); }
function g2bKey(r) { return r.vendorGSTIN + '|' + g2bNorm(r.invoiceNumber); }
function g2bTax(r) { return (r.cgst || 0) + (r.sgst || 0) + (r.igst || 0) + (r.cess || 0); }
function g2bPersist() { try { saveDB(DB); return true; } catch (e) { return false; } }
function g2bFmtSize(b) { return b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB'; }

function g2bParseDate(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.getUTCFullYear() + '-' + g2bPad(v.getUTCMonth() + 1) + '-' + g2bPad(v.getUTCDate());
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + g2bPad(m[2]) + '-' + g2bPad(m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/))) return m[3] + '-' + g2bPad(m[2]) + '-' + g2bPad(m[1]); // dd-mm-yyyy (Indian)
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Math.round((parseFloat(s) - 25569) * 86400000)); if (!isNaN(d.getTime())) return d.getUTCFullYear() + '-' + g2bPad(d.getUTCMonth() + 1) + '-' + g2bPad(d.getUTCDate()); }
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.getFullYear() + '-' + g2bPad(d.getMonth() + 1) + '-' + g2bPad(d.getDate());
  return s;
}

/* ---------- file parsing ---------- */
function g2bParseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}
function g2bCellVal(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.result !== undefined) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (v.text !== undefined) return v.text;
    return '';
  }
  return v;
}
function g2bRowsToRecords(rows) {
  const out = { records: [], missing: [] };
  if (!rows.length) return out;
  const norm = h => String(h == null ? '' : h).toLowerCase().replace(/\s+/g, ' ').trim();
  // find header row within the first 15 rows (handles title lines above the table)
  let hdrIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const hs = rows[i].map(norm);
    if (hs.some(h => G2B_ALIASES.gstin.includes(h)) && hs.some(h => G2B_ALIASES.inv.includes(h))) { hdrIdx = i; break; }
  }
  const headers = rows[hdrIdx].map(norm);
  const idx = {}; Object.keys(G2B_ALIASES).forEach(f => { idx[f] = headers.findIndex(h => G2B_ALIASES[f].includes(h)); });
  if (idx.gstin < 0) out.missing.push('Vendor GSTIN');
  if (idx.inv < 0) out.missing.push('Invoice Number');
  if (idx.date < 0) out.missing.push('Invoice Date');
  if (idx.taxable < 0) out.missing.push('Taxable Value');
  if (out.missing.length) return out;
  for (let i = hdrIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every(c => c === '' || c == null)) continue;
    const g = k => (idx[k] >= 0 ? r[idx[k]] : '');
    const rec = {
      row: i + 1,
      vendorGSTIN: String(g('gstin') == null ? '' : g('gstin')).trim().toUpperCase(),
      vendorName: String(g('name') == null ? '' : g('name')).trim(),
      invoiceNumber: String(g('inv') == null ? '' : g('inv')).trim(),
      rawDate: String(g('date') == null ? '' : g('date')),
      invoiceDate: g2bParseDate(g('date')),
      taxable: g2bNum(g('taxable')), cgst: g2bNum(g('cgst')), sgst: g2bNum(g('sgst')), igst: g2bNum(g('igst')), cess: g2bNum(g('cess'))
    };
    rec.total = (idx.total >= 0 && g('total') !== '' && g('total') != null) ? g2bNum(g('total')) : g2bR2(rec.taxable + rec.cgst + rec.sgst + rec.igst + rec.cess);
    out.records.push(rec);
  }
  return out;
}
// Best-effort reader for the GST portal's GSTR-2B JSON (B2B invoices only). Verify against your own download.
function g2bPortalToRecords(p) {
  const d = p && (p.data || p);
  const b2b = d && d.docdata && d.docdata.b2b;
  if (!Array.isArray(b2b)) return null;
  const recs = []; let n = 0;
  b2b.forEach(s => (s.inv || []).forEach(inv => {
    n++;
    let tx = inv.txval, cg = inv.cgst, sg = inv.sgst, ig = inv.igst, ce = inv.cess;
    if (tx === undefined && Array.isArray(inv.items)) {
      const sm = k => inv.items.reduce((a, it) => a + g2bNum(it[k]), 0);
      tx = sm('txval'); cg = sm('cgst'); sg = sm('sgst'); ig = sm('igst'); ce = sm('cess');
    }
    const rec = { row: n, vendorGSTIN: String(s.ctin || '').toUpperCase(), vendorName: s.trdnm || '', invoiceNumber: String(inv.inum || ''),
      rawDate: String(inv.dt || ''), invoiceDate: g2bParseDate(inv.dt),
      taxable: g2bNum(tx), cgst: g2bNum(cg), sgst: g2bNum(sg), igst: g2bNum(ig), cess: g2bNum(ce) };
    rec.total = inv.val !== undefined ? g2bNum(inv.val) : g2bR2(rec.taxable + rec.cgst + rec.sgst + rec.igst + rec.cess);
    recs.push(rec);
  }));
  return { records: recs, missing: [], rtnprd: d.rtnprd || '', gstin: d.gstin || '' };
}
async function g2bReadFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'csv') return g2bRowsToRecords(g2bParseCSV(await file.text()));
  if (ext === 'json') {
    let p; try { p = JSON.parse(await file.text()); } catch (e) { throw new Error('The file is not valid JSON.'); }
    const portal = g2bPortalToRecords(p);
    if (portal) return portal;
    const arr = Array.isArray(p) ? p : (p && Array.isArray(p.records) ? p.records : null);
    if (!arr) throw new Error('Unrecognised JSON structure. Use an array of invoice records, or the GST portal GSTR-2B JSON.');
    if (!arr.length) return { records: [], missing: [] };
    const keys = Array.from(new Set(arr.flatMap(o => Object.keys(o || {}))));
    return g2bRowsToRecords([keys].concat(arr.map(o => keys.map(k => (o && o[k] !== undefined ? o[k] : '')))));
  }
  if (ext === 'xlsx') {
    if (typeof ExcelJS === 'undefined') throw new Error('Excel reader (ExcelJS) is not loaded. Check Step 1.');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0]; if (!ws) throw new Error('The workbook has no sheets.');
    const rows = [];
    ws.eachRow({ includeEmpty: false }, row => { const vals = []; for (let c = 1; c <= row.cellCount; c++) vals.push(g2bCellVal(row.getCell(c).value)); rows.push(vals); });
    return g2bRowsToRecords(rows);
  }
  throw new Error('Unsupported format. Use .csv, .xlsx or .json.');
}
function g2bValidate(parsed) {
  const errors = [], warnings = [];
  if (parsed.missing && parsed.missing.length) { errors.push('Missing required column(s): ' + parsed.missing.join(', ') + '.'); return { errors, warnings }; }
  if (!parsed.records.length) { errors.push('The file has no data rows.'); return { errors, warnings }; }
  const seen = new Map(); let badG = 0;
  parsed.records.forEach(r => {
    if (!r.vendorGSTIN) errors.push('Row ' + r.row + ': Vendor GSTIN is missing.');
    else if (!G2B_GSTIN_RE.test(r.vendorGSTIN)) badG++;
    if (!r.invoiceNumber) errors.push('Row ' + r.row + ': Invoice Number is missing.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.invoiceDate)) errors.push('Row ' + r.row + ': Invoice Date "' + r.rawDate + '" is not a valid date.');
    const k = g2bKey(r);
    if (r.vendorGSTIN && r.invoiceNumber) { if (seen.has(k)) errors.push('Duplicate invoice: GSTIN ' + r.vendorGSTIN + ', Invoice ' + r.invoiceNumber + ' (rows ' + seen.get(k) + ' and ' + r.row + ').'); else seen.set(k, r.row); }
  });
  if (badG) warnings.push(badG + ' record(s) have a GSTIN that does not look like a valid 15-character GSTIN.');
  return { errors, warnings };
}

/* ---------- upload UI ---------- */
function g2bPickFile(which) { document.getElementById(which === 'pr' ? 'g2b_pr_file' : 'g2b_2b_file').click(); }
async function g2bUpload(file, which) {
  if (!file) return;
  if (!g2bCan('upload')) { g2bToast('You do not have permission to upload files for reconciliation.', true); return; }
  const meta = { name: file.name, size: file.size, count: 0, errors: [], warnings: [], rtnprd: '', gstin: '' };
  let records = null;
  try {
    if (file.size === 0) throw new Error('The file is empty.');
    if (file.size > 10 * 1048576) throw new Error('File is larger than 10 MB.');
    const parsed = await g2bReadFile(file);
    const v = g2bValidate(parsed);
    meta.errors = v.errors; meta.warnings = v.warnings; meta.count = parsed.records.length;
    meta.rtnprd = parsed.rtnprd || ''; meta.gstin = parsed.gstin || '';
    if (!v.errors.length) records = parsed.records;
  } catch (e) { meta.errors = [e.message]; }
  if (which === 'pr') { g2bPR = records; g2bPRMeta = meta; } else { g2bGB = records; g2bGBMeta = meta; }
  if (records && which === 'gb') {
    const gi = document.getElementById('g2b_gstin');
    if (meta.gstin && !gi.value.trim()) gi.value = meta.gstin;
    if (meta.rtnprd && /^\d{6}$/.test(meta.rtnprd)) { const pi = document.getElementById('g2b_period'); if (!pi.value) pi.value = meta.rtnprd.slice(2) + '-' + meta.rtnprd.slice(0, 2); }
  }
  document.getElementById(which === 'pr' ? 'g2b_pr_file' : 'g2b_2b_file').value = '';
  g2bRenderUpload('pr'); g2bRenderUpload('gb'); g2bSyncRunButton();
}
function g2bRenderUpload(which) {
  const meta = which === 'pr' ? g2bPRMeta : g2bGBMeta;
  const card = document.getElementById(which === 'pr' ? 'g2b_pr_card' : 'g2b_2b_card');
  const el = document.getElementById(which === 'pr' ? 'g2b_pr_info' : 'g2b_2b_info');
  card.classList.remove('has-file', 'has-error');
  if (!meta) { el.innerHTML = ''; return; }
  const btns = '<div class="mt-2"><button class="btn btn-sm btn-outline-primary me-1" onclick="g2bPickFile(\'' + which + '\')">Replace</button><button class="btn btn-sm btn-outline-danger" onclick="g2bClearUpload(\'' + which + '\')">Remove</button></div>';
  if (meta.errors.length) {
    card.classList.add('has-error');
    el.innerHTML = '<div class="fw-semibold small">' + g2bEsc(meta.name) + ' (' + g2bFmtSize(meta.size) + ')</div><div class="text-danger small mt-1 text-start">' +
      meta.errors.slice(0, 5).map(g2bEsc).join('<br>') + (meta.errors.length > 5 ? '<br>+' + (meta.errors.length - 5) + ' more issue(s).' : '') + '</div>' + btns;
  } else {
    card.classList.add('has-file');
    el.innerHTML = '<div class="text-success small fw-semibold"><i class="bi bi-check-circle"></i> ' + g2bEsc(meta.name) + ' (' + g2bFmtSize(meta.size) + ')</div><div class="small">' + meta.count + ' invoice record(s) validated</div>' +
      meta.warnings.map(w => '<div class="small text-warning">⚠ ' + g2bEsc(w) + '</div>').join('') + btns;
  }
}
function g2bClearUpload(which) {
  if (which === 'pr') { g2bPR = null; g2bPRMeta = null; } else { g2bGB = null; g2bGBMeta = null; }
  g2bRenderUpload(which); g2bSyncRunButton();
}
function g2bSyncRunButton() {
  const b = document.getElementById('g2b_run_btn'); if (!b) return;
  b.disabled = g2bRunning || !(g2bPR && g2bGB);
  document.getElementById('g2b_run_hint').textContent = (g2bPR && g2bGB) ? '' : 'Upload both valid files to enable.';
}

/* ---------- matching engine ---------- */
function g2bCompare(pr, gb) {
  const fields = [], labels = [], shorts = [];
  const chk = (key, label, a, b) => { if (Math.abs((a || 0) - (b || 0)) > G2B_TOL) { fields.push(key); shorts.push(label); labels.push(label + ' Mismatch (PR ' + g2bFmt(a) + ' vs 2B ' + g2bFmt(b) + ')'); } };
  chk('taxable', 'Taxable Value', pr.taxable, gb.taxable);
  chk('cgst', 'CGST', pr.cgst, gb.cgst); chk('sgst', 'SGST', pr.sgst, gb.sgst);
  chk('igst', 'IGST', pr.igst, gb.igst); chk('cess', 'Cess', pr.cess, gb.cess);
  chk('total', 'Total Invoice Value', pr.total, gb.total);
  if (pr.invoiceDate && gb.invoiceDate && pr.invoiceDate !== gb.invoiceDate) { fields.push('date'); shorts.push('Invoice Date'); labels.push('Invoice Date Mismatch (PR ' + pr.invoiceDate + ' vs 2B ' + gb.invoiceDate + ')'); }
  return { fields, labels, shorts };
}
function g2bMakeRow(status, pr, gb, c) {
  let reason = 'All compared fields match';
  if (status === 'mismatch') reason = c.labels.length === 1 ? c.labels[0] : 'Multiple field mismatch: ' + c.shorts.join(', ');
  return { status, pr, gb, fields: c.fields.slice(), reasonText: reason };
}
function g2bReconcile(prList, gbList) {
  const rows = [];
  const gbByKey = new Map(); gbList.forEach(r => gbByKey.set(g2bKey(r), r));
  const usedGb = new Set(), leftPR = [];
  // Pass 1: exact match on GSTIN + normalised invoice number (case / spaces ignored)
  prList.forEach(pr => {
    const k = g2bKey(pr), gb = gbByKey.get(k);
    if (gb) { usedGb.add(k); const c = g2bCompare(pr, gb); rows.push(g2bMakeRow(c.fields.length ? 'mismatch' : 'matched', pr, gb, c)); }
    else leftPR.push(pr);
  });
  const leftGB = gbList.filter(r => !usedGb.has(g2bKey(r)));
  // Pass 2: same GSTIN, invoice numbers equal only after stripping separators -> never auto-matched, always flagged as Mismatch
  const lk = r => r.vendorGSTIN + '|' + g2bLoose(r.invoiceNumber);
  const prL = new Map(), gbL = new Map();
  leftPR.forEach(r => { const k = lk(r); prL.set(k, (prL.get(k) || []).concat(r)); });
  leftGB.forEach(r => { const k = lk(r); gbL.set(k, (gbL.get(k) || []).concat(r)); });
  const pairedPR = new Set(), pairedGB = new Set();
  prL.forEach((pa, k) => {
    const ga = gbL.get(k);
    if (ga && pa.length === 1 && ga.length === 1) {
      const pr = pa[0], gb = ga[0], c = g2bCompare(pr, gb);
      c.fields.unshift('inv'); c.shorts.unshift('Invoice Number');
      c.labels.unshift('Invoice Number Mismatch (PR "' + pr.invoiceNumber + '" vs 2B "' + gb.invoiceNumber + '")');
      rows.push(g2bMakeRow('mismatch', pr, gb, c)); pairedPR.add(pr); pairedGB.add(gb);
    }
  });
  leftPR.forEach(pr => { if (!pairedPR.has(pr)) rows.push({ status:'missing2b', pr, gb:null, fields:[], reasonText:'Not found in GSTR-2B (no invoice with this GSTIN and invoice number)' }); });
  leftGB.forEach(gb => { if (!pairedGB.has(gb)) rows.push({ status:'missingpr', pr:null, gb, fields:[], reasonText:'Not found in Purchase Register (no invoice with this GSTIN and invoice number)' }); });
  rows.sort((a, b) => (G2B_ORDER[a.status] - G2B_ORDER[b.status]) || String((a.pr || a.gb).vendorName).localeCompare(String((b.pr || b.gb).vendorName)) || String((a.pr || a.gb).invoiceNumber).localeCompare(String((b.pr || b.gb).invoiceNumber)));
  return rows;
}
function g2bTotals(list) {
  const s = k => g2bR2(list.reduce((a, r) => a + (r[k] || 0), 0));
  return { taxable: s('taxable'), cgst: s('cgst'), sgst: s('sgst'), igst: s('igst'), cess: s('cess'), total: s('total') };
}
function g2bBuild(prList, gbList, ctx) {
  const rows = g2bReconcile(prList, gbList);
  const counts = { matched:0, mismatch:0, missing2b:0, missingpr:0 }, amounts = { matched:0, mismatch:0, missing2b:0, missingpr:0 };
  rows.forEach(r => { counts[r.status]++; amounts[r.status] += (r.pr ? r.pr.taxable : r.gb.taxable); });
  Object.keys(amounts).forEach(k => amounts[k] = g2bR2(amounts[k]));
  return {
    id: Date.now(), ts: new Date().toISOString(), date: new Date().toLocaleString('en-IN'),
    org: ctx.org, gstin: ctx.gstin, period: ctx.period, user: ctx.user, prFile: ctx.prFile, gbFile: ctx.gbFile,
    prCount: prList.length, gbCount: gbList.length, counts, amounts,
    totals: { pr: g2bTotals(prList), gb: g2bTotals(gbList) },
    integrityOk: (counts.matched + counts.mismatch + counts.missing2b === prList.length) && (counts.matched + counts.mismatch + counts.missingpr === gbList.length),
    rows
  };
}

/* ---------- run ---------- */
async function g2bRun() {
  if (g2bRunning) return;
  if (!g2bCan('run')) { g2bToast('You do not have permission to run reconciliation.', true); return; }
  const gstin = document.getElementById('g2b_gstin').value.trim().toUpperCase();
  const period = document.getElementById('g2b_period').value;
  if (!G2B_GSTIN_RE.test(gstin)) { g2bToast('Enter a valid 15-character GSTIN in Step 1.', true); return; }
  if (!period) { g2bToast('Select the return period in Step 1.', true); return; }
  if (!g2bPR || !g2bGB) { g2bToast('Upload both valid files first.', true); return; }
  if (g2bGBMeta && g2bGBMeta.rtnprd && g2bGBMeta.rtnprd !== period.slice(5) + period.slice(0, 4) &&
      !(await dmReviewConfirm('The GSTR-2B file says its return period is ' + g2bGBMeta.rtnprd.slice(0, 2) + '/' + g2bGBMeta.rtnprd.slice(2) + ', but you selected ' + period.slice(5) + '/' + period.slice(0, 4) + '. Continue anyway?'))) return;
  if (g2bGBMeta && g2bGBMeta.gstin && g2bGBMeta.gstin.toUpperCase() !== gstin &&
      !(await dmReviewConfirm('The GSTR-2B file belongs to GSTIN ' + g2bGBMeta.gstin + ', but you entered ' + gstin + '. Continue anyway?'))) return;
  if (!g2bPR.some(r => r.invoiceDate.slice(0, 7) === period) &&
      !(await dmReviewConfirm('None of the Purchase Register invoice dates fall in ' + period + '. Continue anyway?'))) return;

  g2bRunning = true;
  const btn = document.getElementById('g2b_run_btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Running reconciliation…';
  document.getElementById('g2b_run_status').textContent = '';
  setTimeout(() => {
    try {
      const org = getOrg();
      const res = g2bBuild(g2bPR, g2bGB, { org: DB.settings.legalName || 'Your Hotel', gstin, period, user: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : 'User', prFile: g2bPRMeta.name, gbFile: g2bGBMeta.name });
      if (!org.gstr2bHistory) org.gstr2bHistory = [];
      org.gstr2bHistory.unshift(res);
      org.gstr2bHistory = org.gstr2bHistory.slice(0, 25);
      org.gstr2bGstin = gstin;
      if (!g2bPersist()) {
        org.gstr2bHistory[0] = Object.assign({}, res, { rows: null, rowsDropped: true });
        g2bPersist();
        g2bToast('Result is too large for browser storage. Counts were saved to history, but detailed rows were not retained.', true);
      }
      g2bResult = res; g2bTab = 'all'; g2bPage = 1;
      g2bShowResult(true);
      g2bToast('Reconciliation completed successfully.');
    } catch (e) {
      g2bToast('Reconciliation failed: ' + e.message, true);
    } finally {
      g2bRunning = false;
      btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Run Reconciliation';
      g2bSyncRunButton();
    }
  }, 60);
}

/* ---------- results ---------- */
function g2bShowResult(justRan) {
  const r = g2bResult; if (!r || !r.rows) return;
  document.getElementById('g2b_results_section').style.display = 'block';
  document.getElementById('g2b_result_banner').innerHTML =
    (justRan ? '<div class="alert alert-success py-2 mb-2">Reconciliation completed successfully.</div>' : '') +
    '<div class="small text-muted mb-1">' + g2bEsc(r.org) + ' · GSTIN ' + g2bEsc(r.gstin) + ' · Period ' + g2bEsc(r.period) + ' · Run by ' + g2bEsc(r.user) + ' on ' + g2bEsc(r.date) + '</div>' +
    '<div class="small text-muted mb-2">Files: ' + g2bEsc(r.prFile) + ' (Purchase Register) · ' + g2bEsc(r.gbFile) + ' (GSTR-2B)</div>' +
    (r.integrityOk ? '<div class="small text-success mb-2"><i class="bi bi-shield-check"></i> Every uploaded record is accounted for in exactly one category (' + r.prCount + ' purchase register + ' + r.gbCount + ' GSTR-2B records).</div>'
                   : '<div class="small text-danger mb-2">Record count check failed — please re-run.</div>');
  const base = r.rows.length || 1, pct = n => (n / base * 100).toFixed(1) + '%';
  const cards = [
    { l:'Total in Purchase Register', v:r.prCount, s:g2bFmt(r.totals.pr.taxable) + ' taxable', c:'blue' },
    { l:'Total in GSTR-2B', v:r.gbCount, s:g2bFmt(r.totals.gb.taxable) + ' taxable', c:'teal' },
    { l:'Fully Matched', v:r.counts.matched, s:pct(r.counts.matched) + ' · ' + g2bFmt(r.amounts.matched), c:'green' },
    { l:'Mismatch', v:r.counts.mismatch, s:pct(r.counts.mismatch) + ' · ' + g2bFmt(r.amounts.mismatch), c:'red' },
    { l:'Missing in GSTR-2B', v:r.counts.missing2b, s:pct(r.counts.missing2b) + ' · ' + g2bFmt(r.amounts.missing2b), c:'coral' },
    { l:'Missing in Purchase Register', v:r.counts.missingpr, s:pct(r.counts.missingpr) + ' · ' + g2bFmt(r.amounts.missingpr), c:'purple' }
  ];
  document.getElementById('g2b_summary_kpis').innerHTML = cards.map(c => '<div class="kpi-card k-' + c.c + '"><div class="label">' + c.l + '</div><div class="value">' + c.v + '</div><div class="g2b-kpi-sub">' + c.s + '</div></div>').join('');
  g2bPopulateFilters(); g2bSyncTabs(); g2bRenderTable();
  if (justRan) document.getElementById('g2b_results_section').scrollIntoView({ behavior:'smooth', block:'start' });
}
function g2bPopulateFilters() {
  const rows = g2bResult.rows;
  const vendors = Array.from(new Set(rows.map(r => (r.pr || r.gb).vendorName).filter(Boolean))).sort();
  const gstins = Array.from(new Set(rows.map(r => (r.pr || r.gb).vendorGSTIN))).sort();
  document.getElementById('g2b_f_vendor').innerHTML = '<option value="">All Vendors</option>' + vendors.map(v => '<option value="' + g2bEsc(v) + '">' + g2bEsc(v) + '</option>').join('');
  document.getElementById('g2b_f_gstin').innerHTML = '<option value="">All GSTINs</option>' + gstins.map(v => '<option value="' + g2bEsc(v) + '">' + g2bEsc(v) + '</option>').join('');
  ['g2b_f_search', 'g2b_f_from', 'g2b_f_to'].forEach(id => document.getElementById(id).value = '');
}
function g2bSetTab(t) { g2bTab = t; g2bPage = 1; g2bSyncTabs(); g2bRenderTable(); }
function g2bSyncTabs() {
  document.querySelectorAll('#g2b_tabs button').forEach(b => b.classList.toggle('active', b.dataset.t === g2bTab));
  document.getElementById('g2b_f_status').value = g2bTab === 'all' ? '' : g2bTab;
}
function g2bStatusSelect(v) { g2bTab = v || 'all'; g2bPage = 1; g2bSyncTabs(); g2bRenderTable(); }
function g2bFilterChanged() { g2bPage = 1; g2bRenderTable(); }
function g2bResetFilters() {
  ['g2b_f_search', 'g2b_f_from', 'g2b_f_to', 'g2b_f_vendor', 'g2b_f_gstin'].forEach(id => document.getElementById(id).value = '');
  g2bTab = 'all'; g2bPage = 1; g2bSyncTabs(); g2bRenderTable();
}
function g2bFiltered() {
  const q = document.getElementById('g2b_f_search').value.trim().toLowerCase();
  const vendor = document.getElementById('g2b_f_vendor').value, gst = document.getElementById('g2b_f_gstin').value;
  const from = document.getElementById('g2b_f_from').value, to = document.getElementById('g2b_f_to').value;
  return g2bResult.rows.filter(r => {
    const s = r.pr || r.gb;
    if (g2bTab !== 'all' && r.status !== g2bTab) return false;
    if (vendor && s.vendorName !== vendor) return false;
    if (gst && s.vendorGSTIN !== gst) return false;
    if (q && !((s.vendorGSTIN + ' ' + s.vendorName + ' ' + s.invoiceNumber).toLowerCase().includes(q))) return false;
    if (from || to) {
      const ds = [r.pr && r.pr.invoiceDate, r.gb && r.gb.invoiceDate].filter(Boolean);
      if (!ds.some(d => (!from || d >= from) && (!to || d <= to))) return false;
    }
    return true;
  });
}
function g2bRowHtml(r) {
  const pr = r.pr, gb = r.gb, f = new Set(r.fields || []);
  const bad = (k, extra) => (r.status === 'mismatch' && (f.has(k) || (extra && f.has(extra)))) ? ' class="g2b-bad"' : '';
  const m = v => (v === undefined || v === null) ? '—' : g2bFmt(v);
  const prTax = pr ? g2bTax(pr) : 0, gbTax = gb ? g2bTax(gb) : 0;
  const taxDiff = (pr ? prTax : 0) - (gb ? gbTax : 0), valDiff = (pr ? pr.total : 0) - (gb ? gb.total : 0);
  const s = pr || gb, st = G2B_STATUS[r.status];
  const badTax = r.status === 'mismatch' && (f.has('cgst') || f.has('sgst') || f.has('igst') || f.has('cess'));
  return '<tr><td><span class="recon-badge ' + st.cls + '">' + st.label + '</span></td>' +
    '<td>' + g2bEsc(s.vendorGSTIN) + '</td><td>' + g2bEsc(s.vendorName || '—') + '</td>' +
    '<td' + bad('inv') + '>' + g2bEsc(s.invoiceNumber) + (pr && gb && pr.invoiceNumber !== gb.invoiceNumber ? ' <span class="text-muted small">/ ' + g2bEsc(gb.invoiceNumber) + '</span>' : '') + '</td>' +
    '<td' + bad('date') + '>' + (pr ? g2bEsc(pr.invoiceDate) : '—') + '</td><td' + bad('date') + '>' + (gb ? g2bEsc(gb.invoiceDate) : '—') + '</td>' +
    '<td' + bad('taxable') + '>' + m(pr && pr.taxable) + '</td><td' + bad('taxable') + '>' + m(gb && gb.taxable) + '</td>' +
    '<td' + bad('cgst') + '>' + m(pr && pr.cgst) + '</td><td' + bad('cgst') + '>' + m(gb && gb.cgst) + '</td>' +
    '<td' + bad('sgst') + '>' + m(pr && pr.sgst) + '</td><td' + bad('sgst') + '>' + m(gb && gb.sgst) + '</td>' +
    '<td' + bad('igst') + '>' + m(pr && pr.igst) + '</td><td' + bad('igst') + '>' + m(gb && gb.igst) + '</td>' +
    '<td' + (badTax ? ' class="g2b-bad"' : '') + '>' + g2bFmtSigned(taxDiff) + '</td><td' + bad('total') + '>' + g2bFmtSigned(valDiff) + '</td>' +
    '<td>' + g2bEsc(r.reasonText) + '</td></tr>';
}
function g2bRenderTable() {
  if (!g2bResult || !g2bResult.rows) return;
  const list = g2bFiltered();
  const pages = Math.max(1, Math.ceil(list.length / g2bPageSize)); if (g2bPage > pages) g2bPage = pages;
  const slice = list.slice((g2bPage - 1) * g2bPageSize, g2bPage * g2bPageSize);
  document.getElementById('g2b_thead').innerHTML = '<tr><th>Status</th><th>Vendor GSTIN</th><th>Vendor Name</th><th>Invoice Number</th><th>Date (PR)</th><th>Date (2B)</th><th>Taxable (PR)</th><th>Taxable (2B)</th><th>CGST (PR)</th><th>CGST (2B)</th><th>SGST (PR)</th><th>SGST (2B)</th><th>IGST (PR)</th><th>IGST (2B)</th><th>Total Tax Diff (PR − 2B)</th><th>Invoice Value Diff (PR − 2B)</th><th>Reason</th></tr>';
  document.getElementById('g2b_tbody').innerHTML = slice.length ? slice.map(g2bRowHtml).join('') : '<tr><td colspan="17" class="text-center text-muted py-4">No records match the current filters.</td></tr>';
  // pagination: Previous | 1 | 2 | 3 | ... | Next
  const tokens = [];
  if (pages <= 7) { for (let i = 1; i <= pages; i++) tokens.push(i); }
  else { tokens.push(1); if (g2bPage > 3) tokens.push('…'); for (let i = Math.max(2, g2bPage - 1); i <= Math.min(pages - 1, g2bPage + 1); i++) tokens.push(i); if (g2bPage < pages - 2) tokens.push('…'); tokens.push(pages); }
  document.getElementById('g2b_pager').innerHTML =
    '<select class="form-select form-select-sm" style="width:auto;" onchange="g2bSetPageSize(this.value)">' + [10, 25, 50, 100].map(n => '<option value="' + n + '"' + (n === g2bPageSize ? ' selected' : '') + '>' + n + ' / page</option>').join('') + '</select>' +
    '<button ' + (g2bPage <= 1 ? 'disabled' : '') + ' onclick="g2bGoPage(' + (g2bPage - 1) + ')">Previous</button>' +
    tokens.map(t => t === '…' ? '<span class="text-muted px-1">…</span>' : '<button class="' + (t === g2bPage ? 'active' : '') + '" onclick="g2bGoPage(' + t + ')">' + t + '</button>').join('') +
    '<button ' + (g2bPage >= pages ? 'disabled' : '') + ' onclick="g2bGoPage(' + (g2bPage + 1) + ')">Next</button>' +
    '<span class="text-muted small ms-2">' + list.length + ' record(s)</span>';
}
function g2bGoPage(n) { g2bPage = n; g2bRenderTable(); }
function g2bSetPageSize(v) { g2bPageSize = parseInt(v) || 25; g2bPage = 1; g2bRenderTable(); }

/* ---------- Excel export (real multi-sheet workbook) ---------- */
function g2bColLetter(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
async function g2bExportExcel(result) {
  const r = result || g2bResult;
  if (!g2bCan('export')) { g2bToast('You do not have permission to export.', true); return; }
  if (!r || !r.rows) { g2bToast('Run a reconciliation (or open one from history) first.', true); return; }
  if (typeof ExcelJS === 'undefined') { g2bToast('ExcelJS is not loaded. Check Step 1 (the script tag in <head>).', true); return; }
  const wb = new ExcelJS.Workbook(); wb.creator = 'Dashmize'; wb.created = new Date();
  const FILL = { matched:'FFDCFCE7', mismatch:'FFFEE2E2', missing2b:'FFFFEDD5', missingpr:'FFEDE9FE' };
  const FONT = { matched:'FF16A34A', mismatch:'FFDC2626', missing2b:'FFC2410C', missingpr:'FF7C3AED' };
  const money = '#,##0.00';

  // ----- Sheet 1: Summary -----
  const ws = wb.addWorksheet('Summary'); ws.columns = [{ width:44 }, { width:26 }, { width:26 }, { width:26 }];
  const t = ws.addRow(['GSTR-2B Reconciliation Summary']); t.font = { bold:true, size:14, color:{ argb:'FF1A2B4A' } };
  ws.addRow([]);
  [['Organization', r.org], ['GSTIN', r.gstin], ['Return Period', r.period], ['Reconciliation Date', r.date], ['Run By', r.user], ['Purchase Register File', r.prFile], ['GSTR-2B File', r.gbFile]].forEach(x => { const row = ws.addRow(x); row.getCell(1).font = { bold:true }; });
  ws.addRow([]);
  const h1 = ws.addRow(['Reconciliation Result', 'Count', '% of compared invoices', 'Taxable Value']);
  const base = r.rows.length || 1;
  const stat = (label, n, key) => { const row = ws.addRow([label, n, n / base, key ? r.amounts[key] : '']); row.getCell(3).numFmt = '0.0%'; row.getCell(4).numFmt = money; if (key) { row.eachCell(c => { c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:FILL[key] } }; c.font = { bold:true, color:{ argb:FONT[key] } }; }); } };
  const a = ws.addRow(['Total Purchase Register Records', r.prCount]); const b = ws.addRow(['Total GSTR-2B Records', r.gbCount]);
  stat('Fully Matched Count', r.counts.matched, 'matched'); stat('Mismatch Count', r.counts.mismatch, 'mismatch');
  stat('Missing in GSTR-2B Count', r.counts.missing2b, 'missing2b'); stat('Missing in Purchase Register Count', r.counts.missingpr, 'missingpr');
  ws.addRow([]);
  const h2 = ws.addRow(['Totals Comparison', 'Purchase Register', 'GSTR-2B', 'Difference (PR − 2B)']);
  const pt = r.totals.pr, gt = r.totals.gb;
  const tx = o => g2bR2(o.cgst + o.sgst + o.igst + o.cess);
  [['Taxable Value', pt.taxable, gt.taxable], ['CGST', pt.cgst, gt.cgst], ['SGST', pt.sgst, gt.sgst], ['IGST', pt.igst, gt.igst], ['Cess', pt.cess, gt.cess], ['Total Tax', tx(pt), tx(gt)], ['Total Invoice Value', pt.total, gt.total]].forEach(x => {
    const row = ws.addRow([x[0], x[1], x[2], g2bR2(x[1] - x[2])]); [2, 3, 4].forEach(i => row.getCell(i).numFmt = money); if (Math.abs(x[1] - x[2]) > G2B_TOL) row.getCell(4).font = { bold:true, color:{ argb:'FFDC2626' } };
  });
  ws.addRow([]);
  [['Method', 'Invoices are paired on Vendor GSTIN + invoice number (case and spaces ignored).'],
   ['Tolerance', 'Amount fields may differ by up to ₹' + G2B_TOL.toFixed(2) + ' before being flagged.'],
   ['Invoice numbers', 'Numbers that differ only by separators (e.g. XY/77 vs XY77) are never auto-matched; they are reported as Mismatch.']].forEach(x => { const row = ws.addRow(x); row.getCell(1).font = { bold:true }; });
  [h1, h2].forEach(h => h.eachCell(c => { c.font = { bold:true, color:{ argb:'FFFFFFFF' } }; c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF2563EB' } }; }));

  // ----- Detail sheets -----
  const cols = [['Status', 20], ['Vendor GSTIN', 18], ['Vendor Name', 26], ['Invoice Number', 18], ['Invoice Date (PR)', 16], ['Invoice Date (2B)', 16],
    ['Taxable (PR)', 15], ['Taxable (2B)', 15], ['CGST (PR)', 13], ['CGST (2B)', 13], ['SGST (PR)', 13], ['SGST (2B)', 13], ['IGST (PR)', 13], ['IGST (2B)', 13],
    ['Cess (PR)', 12], ['Cess (2B)', 12], ['Invoice Value (PR)', 17], ['Invoice Value (2B)', 17], ['Total Tax Difference (PR − 2B)', 20], ['Invoice Value Difference (PR − 2B)', 22], ['Reason', 60]];
  const RED = { inv:[4], date:[5, 6], taxable:[7, 8], cgst:[9, 10, 19], sgst:[11, 12, 19], igst:[13, 14, 19], cess:[15, 16, 19], total:[17, 18, 20] };
  const moneyCols = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const addSheet = (name, status) => {
    const sh = wb.addWorksheet(name, { views:[{ state:'frozen', ySplit:1 }] });
    sh.columns = cols.map(c => ({ header:c[0], width:c[1] }));
    const hr = sh.getRow(1); hr.height = 32;
    hr.eachCell(c => { c.font = { bold:true, color:{ argb:'FFFFFFFF' } }; c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF2563EB' } }; c.alignment = { vertical:'middle', horizontal:'center', wrapText:true }; });
    r.rows.filter(x => x.status === status).forEach(x => {
      const p = x.pr, g = x.gb, s = p || g;
      const row = sh.addRow([G2B_STATUS[x.status].label, s.vendorGSTIN, s.vendorName, s.invoiceNumber + (p && g && p.invoiceNumber !== g.invoiceNumber ? ' / ' + g.invoiceNumber : ''),
        p ? p.invoiceDate : '', g ? g.invoiceDate : '', p ? p.taxable : '', g ? g.taxable : '', p ? p.cgst : '', g ? g.cgst : '', p ? p.sgst : '', g ? g.sgst : '',
        p ? p.igst : '', g ? g.igst : '', p ? p.cess : '', g ? g.cess : '', p ? p.total : '', g ? g.total : '',
        g2bR2((p ? g2bTax(p) : 0) - (g ? g2bTax(g) : 0)), g2bR2((p ? p.total : 0) - (g ? g.total : 0)), x.reasonText]);
      moneyCols.forEach(i => row.getCell(i).numFmt = money);
      const sc = row.getCell(1); sc.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:FILL[x.status] } }; sc.font = { bold:true, color:{ argb:FONT[x.status] } };
      (x.fields || []).forEach(f => (RED[f] || []).forEach(ci => { const c = row.getCell(ci); c.font = { bold:true, color:{ argb:'FFDC2626' } }; c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FFFEE2E2' } }; }));
    });
    sh.autoFilter = 'A1:' + g2bColLetter(cols.length) + '1';
  };
  addSheet('Fully Matched', 'matched'); addSheet('Mismatch', 'mismatch'); addSheet('Missing in GSTR-2B', 'missing2b'); addSheet('Missing in Purchase Register', 'missingpr');

  const buf = await wb.xlsx.writeBuffer();
  g2bDownloadBlob(new Blob([buf], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'GSTR2B_Reconciliation_' + r.period + '_' + r.gstin + '.xlsx');
  g2bToast('Excel report exported.');
}
function g2bDownloadBlob(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
function g2bDownloadCsv(name, head, rows) {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  g2bDownloadBlob(new Blob(['\uFEFF' + [head].concat(rows).map(r => r.map(q).join(',')).join('\n')], { type:'text/csv;charset=utf-8;' }), name);
}
function g2bDownloadPR() {
  const period = document.getElementById('g2b_period').value;
  if (!period) { g2bToast('Select a return period in Step 1 first.', true); return; }
  if (typeof can === 'function' && !can('purchase', 'export') && !g2bCan('export')) { g2bToast('You do not have permission to export.', true); return; }
  const org = getOrg();
  const inPeriod = (org.purchaseInvoices || []).filter(i => i.invoiceDate && i.invoiceDate.slice(0, 7) === period && !['Draft', 'Cancelled'].includes(i.paymentStatus));
  const list = inPeriod.filter(i => G2B_GSTIN_RE.test(String(i.vendorGSTIN || '').toUpperCase()));
  if (!list.length) { g2bToast('No purchase invoices from GST-registered vendors found in Dashmize for ' + period + '.', true); return; }
  g2bDownloadCsv('Purchase_Register_' + period + '.csv', ['Vendor GSTIN', 'Vendor Name', 'Invoice Number', 'Invoice Date', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Total Invoice Value', 'Place of Supply'],
    list.map(i => [i.vendorGSTIN, i.vendorName, i.invoiceNumber, i.invoiceDate, i.taxableTotal, i.cgstTotal, i.sgstTotal, i.igstTotal, i.cessTotal, i.grandTotal, i.placeOfSupply]));
  const skipped = inPeriod.length - list.length;
  g2bToast('Purchase Register downloaded (' + list.length + ' invoices)' + (skipped ? '; ' + skipped + ' from unregistered vendors excluded because they do not appear in GSTR-2B.' : '.'));
}
function g2bDownloadTemplate() {
  g2bDownloadCsv('GSTR2B_Import_Template.csv', ['Vendor GSTIN', 'Vendor Name', 'Invoice Number', 'Invoice Date', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Total Invoice Value'], []);
}

/* ---------- history ---------- */
function g2bOpenHistory() {
  if (!g2bCan('viewhistory')) { g2bToast('You do not have permission to view reconciliation history.', true); return; }
  const org = getOrg(); const list = org.gstr2bHistory || [];
  document.getElementById('g2bHistoryBody').innerHTML = list.map(h => {
    const c = h.counts || { matched:h.matchedCount || 0, mismatch:h.mismatchCount || 0, missing2b:h.missing2BCount || 0, missingpr:h.missingPRCount || 0 };
    const has = !!h.rows;
    return '<tr><td>' + g2bEsc(h.period) + '</td><td>' + g2bEsc(h.gstin) + '</td><td>' + g2bEsc(h.date) + '</td><td>' + g2bEsc(h.user) + '</td><td>' + (h.prCount || 0) + '</td><td>' + (h.gbCount != null ? h.gbCount : (h.gstr2bCount || 0)) + '</td>' +
      '<td><span class="recon-badge recon-matched">' + c.matched + '</span></td><td><span class="recon-badge recon-mismatch">' + c.mismatch + '</span></td><td><span class="recon-badge recon-missing2b">' + c.missing2b + '</span></td><td><span class="recon-badge recon-missingpr">' + c.missingpr + '</span></td>' +
      '<td class="text-nowrap">' + (has ? '<button class="btn btn-sm btn-outline-primary me-1" onclick="g2bViewRun(' + h.id + ')">View Results</button><button class="btn btn-sm btn-outline-secondary" onclick="g2bExportRun(' + h.id + ')">Export Again</button>' : '<span class="text-muted small">Details not retained</span>') + '</td></tr>';
  }).join('') || '<tr><td colspan="11" class="text-center text-muted py-3">No reconciliation runs yet.</td></tr>';
  new bootstrap.Modal(document.getElementById('g2bHistoryModal')).show();
}
function g2bFindRun(id) { return (getOrg().gstr2bHistory || []).find(x => x.id === id); }
function g2bViewRun(id) {
  const h = g2bFindRun(id); if (!h || !h.rows) { g2bToast('Detailed rows for this run were not retained.', true); return; }
  g2bResult = h; g2bTab = 'all'; g2bPage = 1;
  document.getElementById('g2b_gstin').value = h.gstin; document.getElementById('g2b_period').value = h.period;
  const m = bootstrap.Modal.getInstance(document.getElementById('g2bHistoryModal')); if (m) m.hide();
  g2bShowResult(false);
}
function g2bExportRun(id) { const h = g2bFindRun(id); if (h) g2bExportExcel(h); }

/* ---------- panel / modal markup (injected on load) ---------- */
const G2B_PANEL_HTML = `
<div id="gstr2bPanel" style="display:none;">
  <div class="g2b-crumb">Reports → GST Reports → GSTR-2B Reconciliation</div>
  <div class="d-flex justify-content-between align-items-center mb-3">
    <h5 class="fw-bold mb-0">GSTR-2B Reconciliation</h5>
    <button class="btn btn-outline-secondary btn-sm" onclick="g2bOpenHistory()"><i class="bi bi-clock-history"></i> View History</button>
  </div>
  <div class="panel">
    <div class="g2b-step">Step 1</div>
    <h6 class="fw-bold mb-3">Organization, GSTIN &amp; Return Period</h6>
    <div class="row g-2">
      <div class="col-md-4"><label class="form-label">Organization</label><input class="form-control" id="g2b_org" readonly></div>
      <div class="col-md-4"><label class="form-label">GSTIN <span class="req-star">*</span></label><input class="form-control" id="g2b_gstin" maxlength="15" placeholder="e.g. 29ABCDE1234F1Z5" style="text-transform:uppercase;"></div>
      <div class="col-md-4"><label class="form-label">Return Period <span class="req-star">*</span></label><input type="month" class="form-control" id="g2b_period"></div>
    </div>
    <div class="alert alert-info py-2 mt-3 mb-0 small">Ensure the selected return period matches the GSTR-2B period for accurate reconciliation.</div>
  </div>
  <div class="row">
    <div class="col-lg-6"><div class="panel">
      <div class="g2b-step">Step 2</div>
      <h6 class="fw-bold">Purchase Register</h6>
      <div class="text-muted small mb-2">Upload your Purchase Register / Purchase Report (.xlsx, .csv or .json).</div>
      <div class="g2b-upload" id="g2b_pr_card">
        <i class="bi bi-cloud-upload" style="font-size:28px;color:#9aa3af;"></i>
        <div class="mt-2"><button class="btn btn-sm btn-outline-primary" onclick="g2bPickFile('pr')">Choose Purchase Register</button></div>
        <input type="file" id="g2b_pr_file" accept=".csv,.xlsx,.json" style="display:none;" onchange="g2bUpload(this.files[0],'pr')">
        <div id="g2b_pr_info" class="mt-2"></div>
      </div>
      <div class="small mt-2"><a href="#" onclick="g2bDownloadPR(); return false;"><i class="bi bi-download"></i> Download Purchase Register from Dashmize for the selected period</a></div>
    </div></div>
    <div class="col-lg-6"><div class="panel">
      <div class="g2b-step">Step 3</div>
      <h6 class="fw-bold">GSTR-2B</h6>
      <div class="text-muted small mb-2">Upload GSTR-2B downloaded from the GST Portal (.xlsx, .csv or .json). Needs columns: Vendor GSTIN, Invoice Number, Invoice Date, Taxable Value, CGST, SGST, IGST. The portal's raw JSON is read on a best-effort basis (B2B invoices only).</div>
      <div class="g2b-upload" id="g2b_2b_card">
        <i class="bi bi-cloud-upload" style="font-size:28px;color:#9aa3af;"></i>
        <div class="mt-2"><button class="btn btn-sm btn-outline-primary" onclick="g2bPickFile('gb')">Choose GSTR-2B</button></div>
        <input type="file" id="g2b_2b_file" accept=".csv,.xlsx,.json" style="display:none;" onchange="g2bUpload(this.files[0],'gb')">
        <div id="g2b_2b_info" class="mt-2"></div>
      </div>
      <div class="small mt-2"><a href="#" onclick="g2bDownloadTemplate(); return false;"><i class="bi bi-download"></i> Download import template (CSV)</a></div>
    </div></div>
  </div>
  <div class="panel">
    <div class="g2b-step">Step 4</div>
    <div class="d-flex align-items-center flex-wrap gap-2">
      <button class="btn-brand" id="g2b_run_btn" onclick="g2bRun()" disabled><i class="bi bi-arrow-repeat"></i> Run Reconciliation</button>
      <span class="text-muted small" id="g2b_run_hint"></span><span class="small" id="g2b_run_status"></span>
    </div>
    <details class="mt-3 small text-muted"><summary style="cursor:pointer;">How matching works</summary>
      <ul class="mb-0 mt-2">
        <li>Invoices are paired on <b>Vendor GSTIN + Invoice Number</b> (upper/lower case and spaces ignored).</li>
        <li>Paired invoices are compared on taxable value, CGST, SGST, IGST, cess, total value and invoice date. Amounts may differ by up to ₹1.00.</li>
        <li>Invoice numbers that differ only by separators (e.g. <i>XY/77</i> vs <i>XY77</i>) are <b>not</b> treated as the same: they are reported as a Mismatch with the reason shown.</li>
        <li>Anything left over is reported as Missing in GSTR-2B or Missing in Purchase Register. No record is dropped.</li>
      </ul></details>
  </div>
  <div id="g2b_results_section" style="display:none;">
    <div class="g2b-step">Step 5 · Review results</div>
    <div id="g2b_result_banner"></div>
    <div class="kpi-grid" id="g2b_summary_kpis"></div>
    <div class="g2b-tabs" id="g2b_tabs">
      <button class="active" data-t="all" onclick="g2bSetTab('all')">All Records</button>
      <button data-t="matched" onclick="g2bSetTab('matched')">Fully Matched</button>
      <button data-t="mismatch" onclick="g2bSetTab('mismatch')">Mismatch</button>
      <button data-t="missing2b" onclick="g2bSetTab('missing2b')">Missing in GSTR-2B</button>
      <button data-t="missingpr" onclick="g2bSetTab('missingpr')">Missing in Purchase Register</button>
    </div>
    <div class="filter-bar">
      <div class="fld" style="min-width:200px;"><label>Search</label><input class="form-control form-control-sm" id="g2b_f_search" oninput="g2bFilterChanged()" placeholder="Vendor, GSTIN, invoice no..."></div>
      <div class="fld"><label>Vendor</label><select class="form-select form-select-sm" id="g2b_f_vendor" onchange="g2bFilterChanged()"></select></div>
      <div class="fld"><label>GSTIN</label><select class="form-select form-select-sm" id="g2b_f_gstin" onchange="g2bFilterChanged()"></select></div>
      <div class="fld"><label>Invoice date from</label><input type="date" class="form-control form-control-sm" id="g2b_f_from" onchange="g2bFilterChanged()"></div>
      <div class="fld"><label>to</label><input type="date" class="form-control form-control-sm" id="g2b_f_to" onchange="g2bFilterChanged()"></div>
      <div class="fld"><label>Status</label><select class="form-select form-select-sm" id="g2b_f_status" onchange="g2bStatusSelect(this.value)">
        <option value="">All</option><option value="matched">Fully Matched</option><option value="mismatch">Mismatch</option><option value="missing2b">Missing in GSTR-2B</option><option value="missingpr">Missing in Purchase Register</option></select></div>
      <button class="btn btn-sm btn-light" onclick="g2bResetFilters()">Reset</button>
      <button class="btn btn-sm btn-brand ms-auto" onclick="g2bExportExcel()"><i class="bi bi-file-earmark-excel"></i> Export to Excel</button>
    </div>
    <div class="panel">
      <div class="g2b-table-wrap"><table><thead id="g2b_thead"></thead><tbody id="g2b_tbody"></tbody></table></div>
      <div class="g2b-pager" id="g2b_pager"></div>
    </div>
  </div>
</div>`;
const G2B_MODAL_HTML = `
<div class="modal fade" id="g2bHistoryModal" tabindex="-1"><div class="modal-dialog modal-xl"><div class="modal-content" style="border-radius:16px;">
  <div class="modal-header"><h5>GSTR-2B Reconciliation History</h5><button class="btn-close" data-bs-dismiss="modal"></button></div>
  <div class="modal-body"><div style="overflow-x:auto;"><table>
    <thead><tr><th>Return Period</th><th>GSTIN</th><th>Date</th><th>User</th><th>Purchase Register</th><th>GSTR-2B</th><th>Matched</th><th>Mismatch</th><th>Missing in 2B</th><th>Missing in PR</th><th></th></tr></thead>
    <tbody id="g2bHistoryBody"></tbody></table></div></div>
</div></div></div>`;

/* ---------- wiring into the Reports page (no manual HTML edits needed) ---------- */
function g2bInject() {
  const out = document.getElementById('reportOutput'); if (!out) return;
  const oldP = document.getElementById('gstr2bPanel'); if (oldP) oldP.remove();
  const oldM = document.getElementById('g2bHistoryModal'); if (oldM) oldM.remove();
  out.closest('.panel').insertAdjacentHTML('afterend', G2B_PANEL_HTML);
  document.body.insertAdjacentHTML('beforeend', G2B_MODAL_HTML);
  // GSTR-2B belongs exclusively to Reconciliation.
  if (typeof MODULES !== 'undefined' && !MODULES.some(m => m.key === 'gstReconciliation')) MODULES.push({ key:'gstReconciliation', label:'Reconciliation', actions:['view', 'upload', 'run', 'export', 'viewhistory'] });
  if (typeof ACTION_LABELS !== 'undefined') Object.assign(ACTION_LABELS, { upload:'Upload', run:'Run Reconciliation', viewhistory:'View History' });
}
function g2bSyncOption() {
  const o = document.querySelector('#rpt_category option[value="gstr2b"]'); if (!o) return;
  const ok = g2bCan('view'); o.disabled = !ok; o.hidden = !ok;
}
function g2bToggleGeneric(show) {
  const sel = document.getElementById('rpt_category'), bar = sel.closest('.filter-bar'); if (!bar) return;
  if (!show) { Array.from(bar.children).forEach(ch => { if (!ch.contains(sel)) ch.style.display = 'none'; }); g2bGenericHidden = true; }
  else if (g2bGenericHidden) { Array.from(bar.children).forEach(ch => { ch.style.display = ''; }); g2bGenericHidden = false; if (typeof toggleReportRangeInputs === 'function') toggleReportRangeInputs(); }
}
function g2bHandleCategory() {
  const sel = document.getElementById('rpt_category');
  if (sel.value === 'gstr2b' && !g2bCan('view')) { g2bToast('You do not have permission to view GSTR-2B Reconciliation.', true); sel.value = 'revenue'; }
  const on = sel.value === 'gstr2b';
  document.getElementById('gstr2bPanel').style.display = on ? 'block' : 'none';
  document.getElementById('reportOutput').closest('.panel').style.display = on ? 'none' : '';
  g2bToggleGeneric(!on);
  if (on) {
    const org = getOrg();
    document.getElementById('g2b_org').value = DB.settings.legalName || 'Your Hotel';
    const gi = document.getElementById('g2b_gstin'); if (!gi.value && org.gstr2bGstin) gi.value = org.gstr2bGstin;
    const pi = document.getElementById('g2b_period'); if (!pi.value) { const d = new Date(); d.setMonth(d.getMonth() - 1); pi.value = d.getFullYear() + '-' + g2bPad(d.getMonth() + 1); }
    g2bSyncRunButton();
  }
  return on;
}
g2bInject();
const g2bOrigToggle = toggleReportViewOptions;
toggleReportViewOptions = function () { g2bSyncOption(); if (g2bHandleCategory()) return; g2bOrigToggle.apply(this, arguments); };
const g2bOrigRender = renderReport;
renderReport = function () { const s = document.getElementById('rpt_category'); if (s && s.value === 'gstr2b') return; return g2bOrigRender.apply(this, arguments); };
