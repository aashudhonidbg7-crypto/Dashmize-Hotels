/* ================= REPORTS (+ Expense Reports + Financial Reports) ================= */
const REPORT_VIEWS = {
  revenue: [ ['overview','Overview (daily totals)'], ['detailed','Detailed breakdown'], ['by_mode','By Payment Mode'] ],
  gst: [ ['summary','Summary (Totals)'], ['split','Registered vs Unregistered'], ['partywise','Registered — Client-wise (Partywise)'] ],
};
function toggleReportViewOptions() {
  const cat = document.getElementById('rpt_category').value;
  const viewBox = document.getElementById('rpt_view_box'), viewSelect = document.getElementById('rpt_view');
  if (REPORT_VIEWS[cat]) { viewBox.style.display = 'flex'; viewSelect.innerHTML = REPORT_VIEWS[cat].map(([v,l]) => `<option value="${v}">${l}</option>`).join(''); }
  else { viewBox.style.display = 'none'; viewSelect.innerHTML = ''; }
  renderReport();
}
function toggleReportRangeInputs() {
  const type = document.getElementById('rpt_range_type').value;
  document.getElementById('rpt_month_box').style.display = type === 'month' ? 'flex' : 'none';
  document.getElementById('rpt_custom_start_box').style.display = type === 'custom' ? 'flex' : 'none';
  document.getElementById('rpt_custom_end_box').style.display = type === 'custom' ? 'flex' : 'none';
}
function inReportRange(dateStr) {
  const type = document.getElementById('rpt_range_type').value;
  if (type === 'all') return true;
  if (type === 'month') { const m = document.getElementById('rpt_month').value; return m ? dateStr.slice(0,7) === m : true; }
  if (type === 'custom') { const s = document.getElementById('rpt_start').value, e = document.getElementById('rpt_end').value; return (!s || dateStr >= s) && (!e || dateStr <= e); }
  return true;
}
function getFilteredInvoicesForReport() { return DB.invoices.filter(i => inReportRange(i.date)); }
function getFilteredBookingsForReport() { return DB.bookings.filter(b => inReportRange(b.checkIn)); }
function getFilteredPaymentsForReport() { return DB.payments.filter(p => inReportRange(p.date)); }
function getFilteredExpensesForReport() { const org = getOrg(); return org.expenses.filter(e => inReportRange(e.date)); }

function renderReport() {
  const cat = document.getElementById('rpt_category').value;
  const view = document.getElementById('rpt_view').value;
  const out = document.getElementById('reportOutput');
  let headers = [], rows = [];

  // Detailed registers use actual stored transactions and the existing date filter.
  const amount = v => Number(v || 0).toFixed(2);
  const tax = v => Number(v.cgst || 0) + Number(v.sgst || 0) + Number(v.igst || 0);
  if (cat === 'revenue_detailed') {
    headers = ['Date','Invoice / Bill','Source','Guest','Room / Venue','Room / Venue charges','Food & Beverages','Other charges','Discount','Taxable value','GST','Total','Payment mode','Outstanding'];
    rows = [
      ...getFilteredInvoicesForReport().map(i=>[
        i.date,i.invoiceNumber,'Room',i.guestName,i.roomNumber,amount(i.roomCharges),
        amount((i.fnbItems||[]).reduce((s,f)=>s+Number(f.amount||0),0)),
        amount(Number(i.laundry||0)+Number(i.extraCharges||0)+(i.otherCharges||[]).reduce((s,o)=>s+Number(o.amount||0),0)),
        amount(i.discount),amount(i.taxable),amount(tax(i)),amount(i.total),i.paymentMode||'',amount(dmInvoiceDue(i))
      ]),
      ...dmvData().resourceBills.filter(i=>inReportRange(i.date)).map(i=>[
        i.date,i.number,Number(i.kind)===1?'Banquet':'Restaurant',i.guest,i.resource,
        amount(i.venue),amount(i.food),amount(0),amount(0),amount(i.base),amount(i.gst),amount(i.total),i.mode||'',amount(Math.max(0,Number(i.total||0)-Number(i.paid||0)))
      ])
    ].sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
  } else if (cat === 'expense_detailed') {
    headers = ['Date','Expense ID','Vendor invoice','Vendor','Category','Department','Description','Taxable value','CGST','SGST','IGST','Total','Status','Payment method','Paid amount','Payment date'];
    rows = getFilteredExpensesForReport().map(e=>[e.date,e.expenseId,e.invoiceNo||'',e.vendorName,e.category,e.department||'',e.description||'',amount(e.amount),amount(e.cgst),amount(e.sgst),amount(e.igst),amount(e.total),e.status,e.paymentMethod||'',amount(e.paidAmount??(e.status==='Paid'?e.total:0)),e.paymentDate||'']).sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
  } else if (cat === 'fnb_detailed') {
    headers = ['Date','KOT number','Resource','Guest','Item','Quantity','Rate','Amount','GST rate (%)','GST','Total','Order status','Invoice / Bill'];
    rows = fbData().orders.flatMap(o=>{
      const timestamp=new Date(o.time);
      const date=Number.isFinite(timestamp.getTime())?timestamp.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}):'';
      if(!date||!inReportRange(date))return [];
      const invoice=DB.invoices.find(i=>(i.fnbItems||[]).some(l=>l.kotId===o.id));
      const resourceBill=dmvData().resourceBills.find(i=>o.reservationId&&i.reservationId===o.reservationId);
      return (o.lines||[]).map(l=>[date,fbNumber(o),o.room||o.resourceType||'',o.guest||'',l.name||l.item||'',l.qty??'',amount(l.rate??l.price),amount(l.amount),l.tax??'',amount(l.gst),amount(Number(l.amount||0)+Number(l.gst||0)),fbStatus(o.status),o.status==='served'?(invoice?.invoiceNumber||resourceBill?.number||''):'']);
    }).sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
  } else if (cat === 'revenue') {
    const invs = getFilteredInvoicesForReport();
    if (view === 'overview') {
      const byDate = {}; invs.forEach(i => { byDate[i.date] = (byDate[i.date]||0) + i.total; });
      headers = ['Date','Revenue']; rows = Object.entries(byDate).map(([d,v]) => [d, v.toFixed(2)]);
    } else if (view === 'by_mode') {
      const pays = getFilteredPaymentsForReport(); const byMode = {};
      pays.forEach(p => { byMode[p.mode] = (byMode[p.mode]||0) + p.amount; });
      headers = ['Payment Mode','Total Collected']; rows = Object.entries(byMode).map(([m,v]) => [m, v.toFixed(2)]);
    } else {
      const byDate = {};
      invs.forEach(i => {
        if (!byDate[i.date]) byDate[i.date] = { room:0, fnb:0, laundry:0, other:0, extra:0, discount:0, taxable:0, gst:0, total:0, count:0 };
        const fnbTotal = (i.fnbItems||[]).reduce((s,f)=>s+f.amount,0);
        const otherTotal = (i.otherCharges||[]).reduce((s,o)=>s+o.amount,0);
        byDate[i.date].room += i.roomCharges; byDate[i.date].fnb += fnbTotal; byDate[i.date].laundry += i.laundry||0; byDate[i.date].other += otherTotal;
        byDate[i.date].extra += i.extraCharges||0; byDate[i.date].discount += i.discount||0; byDate[i.date].taxable += i.taxable;
        byDate[i.date].gst += (i.cgst+i.sgst+i.igst); byDate[i.date].total += i.total; byDate[i.date].count += 1;
      });
      headers = ['Date','Invoices','Room Revenue','F&B Revenue','Laundry','Other Charges','Extra Charges','Discount','Taxable Value','GST','Total Revenue'];
      rows = Object.entries(byDate).map(([d,v]) => [d, v.count, v.room.toFixed(2), v.fnb.toFixed(2), v.laundry.toFixed(2), v.other.toFixed(2), v.extra.toFixed(2), v.discount.toFixed(2), v.taxable.toFixed(2), v.gst.toFixed(2), v.total.toFixed(2)]);
    }
  } else if (cat === 'gst') {
    const invs = getFilteredInvoicesForReport();
    if (view === 'summary') {
      const totalCgst = invs.reduce((s,i)=>s+i.cgst,0), totalSgst = invs.reduce((s,i)=>s+i.sgst,0), totalIgst = invs.reduce((s,i)=>s+i.igst,0);
      headers = ['Tax Type','Amount']; rows = [['CGST', totalCgst.toFixed(2)], ['SGST', totalSgst.toFixed(2)], ['IGST', totalIgst.toFixed(2)]];
    } else if (view === 'split') {
      const registered = invs.filter(i => i.guestGSTIN), unregistered = invs.filter(i => !i.guestGSTIN);
      const sum = (arr, key) => arr.reduce((s,i)=>s+i[key],0);
      headers = ['Category','Invoices','Taxable Value','CGST','SGST','IGST','Total'];
      rows = [
        ['Registered (with GSTIN)', registered.length, sum(registered,'taxable').toFixed(2), sum(registered,'cgst').toFixed(2), sum(registered,'sgst').toFixed(2), sum(registered,'igst').toFixed(2), sum(registered,'total').toFixed(2)],
        ['Unregistered', unregistered.length, sum(unregistered,'taxable').toFixed(2), sum(unregistered,'cgst').toFixed(2), sum(unregistered,'sgst').toFixed(2), sum(unregistered,'igst').toFixed(2), sum(unregistered,'total').toFixed(2)],
      ];
    } else {
      const registered = invs.filter(i => i.guestGSTIN); const byClient = {};
      registered.forEach(i => {
        const key = i.guestGSTIN + '|' + i.guestName;
        if (!byClient[key]) byClient[key] = { name:i.guestName, gstin:i.guestGSTIN, invoices:0, taxable:0, cgst:0, sgst:0, igst:0, total:0 };
        byClient[key].invoices += 1; byClient[key].taxable += i.taxable; byClient[key].cgst += i.cgst; byClient[key].sgst += i.sgst; byClient[key].igst += i.igst; byClient[key].total += i.total;
      });
      headers = ['Guest / Client','GSTIN','Invoices','Taxable Value','CGST','SGST','IGST','Total'];
      rows = Object.values(byClient).sort((a,b)=>b.total-a.total).map(c => [c.name, c.gstin, c.invoices, c.taxable.toFixed(2), c.cgst.toFixed(2), c.sgst.toFixed(2), c.igst.toFixed(2), c.total.toFixed(2)]);
    }
  } else if (cat === 'source') {
    const bks = getFilteredBookingsForReport(); const counts = {};
    bks.forEach(b => { counts[b.source] = (counts[b.source]||0)+1; });
    headers = ['Source','Bookings']; rows = Object.entries(counts).map(([s,c]) => [s, c]);
  } else if (cat === 'outstanding') {
    const invs = getFilteredInvoicesForReport().filter(i => i.outstanding > 0);
    headers = ['Invoice','Guest','Outstanding']; rows = invs.map(i => [i.invoiceNumber, i.guestName, i.outstanding.toFixed(2)]);
  } else if (cat === 'police') {
    const bks = getFilteredBookingsForReport();
    headers = ['Guest Name','ID Type','ID Number','Mobile','Address','City','State','Room','Check-in','Check-out','Actual Check-in','Actual Check-out'];
    rows = [];
    bks.forEach(b => {
      const g = DB.guests.find(x => x.id === b.guestId);
      const room = DB.rooms.find(r => r.id === b.roomId);
      if (g) rows.push([g.name, g.idType, g.idNum, g.mobile, g.address||'', g.city||'', g.state||'', room?room.number:'', b.checkIn, b.checkOut, b.actualCheckIn?new Date(b.actualCheckIn).toLocaleString('en-IN'):'', b.actualCheckOut?new Date(b.actualCheckOut).toLocaleString('en-IN'):'']);
      (b.additionalGuests||[]).forEach(ag => { rows.push([ag.name, '—', ag.idNum||'', '—', ag.address||'', '—', '—', room?room.number:'', b.checkIn, b.checkOut, '', '']); });
    });
  } else if (cat === 'tally') {
    const invs = getFilteredInvoicesForReport();
    headers = ['Date','Voucher Type','Voucher No','Party Ledger','GSTIN','Sales Ledger (Cr)','CGST Ledger (Cr)','SGST Ledger (Cr)','IGST Ledger (Cr)','Total (Dr)','Narration'];
    rows = invs.map(i => [i.date, 'Sales', i.invoiceNumber, i.guestName, i.guestGSTIN || 'Unregistered', i.taxable.toFixed(2), i.cgst.toFixed(2), i.sgst.toFixed(2), i.igst.toFixed(2), i.total.toFixed(2), `Room ${i.roomNumber} stay ${i.checkIn} to ${i.checkOut}`]);
  } else if (cat === 'expense_summary') {
    const list = getFilteredExpensesForReport();
    const total = list.reduce((s,e)=>s+e.total,0);
    const pending = list.filter(e=>e.status==='Pending Approval').length;
    const approved = list.filter(e=>e.status==='Approved').length;
    const rejected = list.filter(e=>e.status==='Rejected').length;
    const paidList = list.filter(e=>e.status==='Paid');
    const paidTotal = paidList.reduce((s,e)=>s+(e.paidAmount||e.total),0);
    const outstanding = list.filter(e=>e.status==='Approved').reduce((s,e)=>s+e.total,0);
    const cgst = list.reduce((s,e)=>s+e.cgst,0), sgst = list.reduce((s,e)=>s+e.sgst,0), igst = list.reduce((s,e)=>s+e.igst,0);
    headers = ['Metric','Value'];
    rows = [
      ['Total Expenses', total.toFixed(2)], ['Total Transactions', list.length],
      ['Pending Approval', pending], ['Approved', approved], ['Rejected', rejected], ['Paid', paidList.length],
      ['Paid Amount', paidTotal.toFixed(2)], ['Outstanding (Approved, unpaid)', outstanding.toFixed(2)],
      ['Total GST', (cgst+sgst+igst).toFixed(2)], ['CGST', cgst.toFixed(2)], ['SGST', sgst.toFixed(2)], ['IGST', igst.toFixed(2)],
    ];
  } else if (cat === 'expense_vendorwise') {
    const list = getFilteredExpensesForReport();
    const byVendor = {};
    list.forEach(e => {
      if (!byVendor[e.vendorId]) byVendor[e.vendorId] = { name: e.vendorName, count:0, total:0, gst:0, paid:0, outstanding:0, lastDate:'' };
      const v = byVendor[e.vendorId];
      v.count++; v.total += e.total; v.gst += (e.cgst+e.sgst+e.igst);
      if (e.status === 'Paid') v.paid += (e.paidAmount||e.total);
      if (e.status === 'Approved') v.outstanding += e.total;
      if (!v.lastDate || e.date > v.lastDate) v.lastDate = e.date;
    });
    headers = ['Vendor','Expenses','Total Amount','GST','Paid','Outstanding','Last Expense Date'];
    rows = Object.values(byVendor).map(v => [v.name, v.count, v.total.toFixed(2), v.gst.toFixed(2), v.paid.toFixed(2), v.outstanding.toFixed(2), v.lastDate]);
  } else if (cat === 'cashflow') {
    const org = getOrg();
    const invs = getFilteredInvoicesForReport();
    const dates = [...new Set([...invs.map(i=>i.date), ...org.expenses.filter(e=>e.status==='Paid').map(e=>e.paymentDate)])].filter(d=>inReportRange(d)).sort();
    let running = 0;
    headers = ['Date','Cash In (Revenue)','Cash Out (Expenses Paid)','Net Cash Flow','Running Balance'];
    rows = dates.map(d => {
      const cashIn = invs.filter(i=>i.date===d).reduce((s,i)=>s+i.total,0);
      const cashOut = org.expenses.filter(e=>e.status==='Paid' && e.paymentDate===d).reduce((s,e)=>s+(e.paidAmount||e.total),0);
      const net = cashIn - cashOut; running += net;
      return [d, cashIn.toFixed(2), cashOut.toFixed(2), net.toFixed(2), running.toFixed(2)];
    });
  } else if (cat === 'pnl') {
    const invs = getFilteredInvoicesForReport();
    const expenses = getFilteredExpensesForReport().filter(e => e.status !== 'Rejected' && e.status !== 'Draft');
    const roomRev = invs.reduce((s,i)=>s+i.roomCharges,0);
    const fnbRev = invs.reduce((s,i)=>s+(i.fnbItems||[]).reduce((a,f)=>a+f.amount,0),0);
    const laundryRev = invs.reduce((s,i)=>s+i.laundry,0);
    const otherRev = invs.reduce((s,i)=>s+(i.otherCharges||[]).reduce((a,o)=>a+o.amount,0)+i.extraCharges,0);
    const totalRevenue = roomRev + fnbRev + laundryRev + otherRev;
    const expByCat = {};
    expenses.forEach(e => { expByCat[e.category] = (expByCat[e.category]||0) + e.amount; });
    const totalExpense = Object.values(expByCat).reduce((s,v)=>s+v,0);
    const netProfit = totalRevenue - totalExpense;
    headers = ['Line Item','Amount (₹, excl. GST)'];
    rows = [
      ['Room Revenue', roomRev.toFixed(2)], ['F&B Revenue', fnbRev.toFixed(2)], ['Laundry Revenue', laundryRev.toFixed(2)], ['Other/Extra Revenue', otherRev.toFixed(2)],
      ['Total Revenue', totalRevenue.toFixed(2)],
      ...Object.entries(expByCat).map(([cat,amt]) => [`Expense — ${cat}`, amt.toFixed(2)]),
      ['Total Expenses', totalExpense.toFixed(2)],
      [netProfit >= 0 ? 'Net Profit' : 'Net Loss', Math.abs(netProfit).toFixed(2)],
    ];
  }

  lastReportHeaders = headers; lastReportRows = rows;
  out.innerHTML = rows.length ? `<table><thead><tr>${headers.map(h=>`<th>${safeText(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${safeText(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<div class="text-muted py-3 text-center">No data for the selected period.</div>`;
}
function exportCurrentReportCSV() {
  if (!can('reports','view')) { showToast('No permission to export reports.', true); return; }
  if (!lastReportRows.length) { showToast('No report data to export.', true); return; }
  const category=byId('rpt_category').value;
  const detailed=['revenue_detailed','expense_detailed','fnb_detailed'].includes(category);
  const rows=detailed?lastReportRows.map(row=>row.map(value=>typeof value==='string'&&/^[\s]*[=+\-@\t\r]/.test(value)&&!/^[-+]?\d+(?:\.\d+)?$/.test(value)?"'"+value:value)):lastReportRows;
  exportCSV(category + '_report', lastReportHeaders, rows);
}
