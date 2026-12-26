/* ================= BILLING ================= */
function renderBillingQueue() {
  const pending = DB.bookings.filter(b => b.status === 'checked_out' && !DB.invoices.some(i => i.bookingId === b.id));
  const box = document.getElementById('pendingQueue');
  box.innerHTML = pending.length === 0 ? `<div class="text-muted small">No pending checkouts.</div>` :
    pending.map(b => { const guest = DB.guests.find(g => g.id === b.guestId); const room = DB.rooms.find(r => r.id === b.roomId);
      return `<div class="d-flex justify-content-between py-2 border-bottom" style="cursor:pointer;" onclick="openBillingFor(${b.id})">
        <div><b>${safeText(guest?.name||'—')}</b><br><span class="text-muted small">Room ${safeText(room?.number||'—')} · F&amp;B ${inr(fbTotals(fbBillItems(b.id)).amount+fbTotals(fbBillItems(b.id)).gst)}</span></div><i class="bi bi-chevron-right"></i></div>`; }).join('');
}
function openBillingFor(bookingId) {
  if (!can('billing','create')) { showToast('No permission to generate invoices.', true); return; }
  currentBookingIdForBilling = bookingId;
  window.currentFnbItems = []; window.currentOtherCharges = [];
  const b = DB.bookings.find(x => x.id === bookingId);
  const guest = DB.guests.find(g => g.id === b.guestId);
  const room = DB.rooms.find(r => r.id === b.roomId);
  const nights = Math.max(1, Math.round((new Date(b.checkOut) - new Date(b.checkIn)) / 86400000));
  document.getElementById('billingPanel').innerHTML = `
    <h5 class="fw-bold">${guest.name}</h5>
    <div class="text-muted small mb-3">Room ${room.number} · ${nights} night(s) · GST: ${b.gstApplicable ? 'Applicable' : 'Not Applicable'}</div>
    <div class="row g-2 mb-2">
      <div class="col-md-6"><label class="form-label small">Laundry (₹)</label><input type="number" id="bl_laundry" value="0" class="form-control" oninput="recalcBill()"></div>
      <div class="col-md-6"><label class="form-label small">Discount (₹)</label><input type="number" id="bl_discount" value="0" class="form-control" oninput="recalcBill()"></div>
    </div>
    <div class="border rounded-3 p-2 mb-3">
      <label class="form-label small fw-bold">Food & Beverage</label>
      <div class="row g-2 mb-2">
        <div class="col-md-4"><input class="form-control form-control-sm" id="fnb_item" placeholder="Item description"></div>
        <div class="col-md-3"><input type="number" class="form-control form-control-sm" id="fnb_amount" placeholder="Amount"></div>
        <div class="col-md-4"><input class="form-control form-control-sm" id="fnb_note" placeholder="Internal note (not printed)"></div>
        <div class="col-md-1"><button class="btn btn-sm btn-brand w-100" onclick="addFnbItem()"><i class="bi bi-plus"></i></button></div>
      </div>
      <div id="fnbList"></div>
    </div>
    <div class="border rounded-3 p-2 mb-3">
      <label class="form-label small fw-bold">Other Charges</label>
      <div class="row g-2 mb-2">
        <div class="col-md-8"><input class="form-control form-control-sm" id="other_desc" placeholder="Description"></div>
        <div class="col-md-3"><input type="number" class="form-control form-control-sm" id="other_amount" placeholder="Amount"></div>
        <div class="col-md-1"><button class="btn btn-sm btn-brand w-100" onclick="addOtherCharge()"><i class="bi bi-plus"></i></button></div>
      </div>
      <div id="otherList"></div>
    </div>
    <div class="mb-3">
      <label class="form-label small">Payment Mode (final settlement)</label>
      <select id="bl_paymentmode" class="form-select form-select-sm" style="max-width:200px;"><option>Cash</option><option>UPI</option><option>Net Banking</option><option>Card</option></select>
    </div>
    <div id="billBreakdown"></div>
    <button class="btn-brand mt-2" onclick="generateInvoice(${bookingId}, ${nights}, ${Number(b.rate??room.rate)})"><i class="bi bi-receipt"></i> Generate Invoice</button>
  `;
  window.currentNights = nights; window.currentRate = Number(b.rate??room.rate);
  renderFnbList(); renderOtherList();
  recalcBill();
}
function addFnbItem() {
  const item = document.getElementById('fnb_item').value.trim();
  const amount = parseFloat(document.getElementById('fnb_amount').value) || 0;
  const note = document.getElementById('fnb_note').value.trim();
  if (!item || amount <= 0) { showToast('Enter item description and a valid amount.', true); return; }
  window.currentFnbItems.push({ item, amount, note });
  document.getElementById('fnb_item').value = ''; document.getElementById('fnb_amount').value = ''; document.getElementById('fnb_note').value = '';
  renderFnbList(); recalcBill();
}
function removeFnbItem(idx) { window.currentFnbItems.splice(idx,1); renderFnbList(); recalcBill(); }
function renderFnbList() {
  document.getElementById('fnbList').innerHTML = window.currentFnbItems.map((f,i) => `
    <div class="fnb-row"><span>${f.item}${f.note?` <span class="note">(internal: ${f.note})</span>`:''}</span>
    <span>₹${f.amount.toFixed(2)} <i class="bi bi-x-circle text-danger" style="cursor:pointer" onclick="removeFnbItem(${i})"></i></span></div>`).join('') || '<div class="text-muted small">No F&B items added yet.</div>';
}
function addOtherCharge() {
  const desc = document.getElementById('other_desc').value.trim();
  const amount = parseFloat(document.getElementById('other_amount').value) || 0;
  if (!desc || amount <= 0) { showToast('Enter description and a valid amount.', true); return; }
  window.currentOtherCharges.push({ desc, amount });
  document.getElementById('other_desc').value = ''; document.getElementById('other_amount').value = '';
  renderOtherList(); recalcBill();
}
function removeOtherCharge(idx) { window.currentOtherCharges.splice(idx,1); renderOtherList(); recalcBill(); }
function renderOtherList() {
  document.getElementById('otherList').innerHTML = window.currentOtherCharges.map((o,i) => `
    <div class="fnb-row"><span>${o.desc}</span><span>₹${o.amount.toFixed(2)} <i class="bi bi-x-circle text-danger" style="cursor:pointer" onclick="removeOtherCharge(${i})"></i></span></div>`).join('') || '<div class="text-muted small">No other charges added.</div>';
}
function recalcBill() {
  const laundry = Math.max(0,parseFloat(document.getElementById('bl_laundry').value||0)||0);
  const discount = Math.min(window.currentNights*window.currentRate,Math.max(0,parseFloat(document.getElementById('bl_discount').value||0)||0));
  const fnbTotal = window.currentFnbItems.reduce((s,f)=>s+f.amount,0);
  const otherTotal = window.currentOtherCharges.reduce((s,o)=>s+o.amount,0);
  const b = DB.bookings.find(x => x.id === currentBookingIdForBilling);
  const guest = DB.guests.find(g => g.id === b.guestId);
  const extraCharges = (b.extraPersonCharge||0) + (b.earlyMorningCharge||0);
  const roomCharges = window.currentNights * window.currentRate;
  const subtotal = roomCharges + extraCharges + fnbTotal + laundry + otherTotal;
  const taxable = Math.max(0, subtotal - discount);
  const gstApplicable = b.gstApplicable !== false;
  const roomTax = gstApplicable ? calculateRoomTax(Math.max(0,taxable-fnbTotal), roomCharges, extraCharges, discount, Math.max(1, window.currentNights)) : 0;
  const fnbTax = fbRound(window.currentFnbItems.reduce((a,f)=>a+(f.gst||0),0));
  const totalTax = fbRound(roomTax+fnbTax);
  const total = +(taxable + totalTax).toFixed(2);
  const isIntraState = true; // Domestic accommodation: property location, assuming local supplier registration.
  const advancePaid = b.advanceAmount || 0;
  window.currentBalanceDue = Math.max(0, total - advancePaid);
  document.getElementById('billBreakdown').innerHTML = `
    <div class="bill-row"><span>Room Charges (${window.currentNights} nights)</span><span>₹${roomCharges.toFixed(2)}</span></div>
    ${extraCharges>0?`<div class="bill-row"><span>Extra Person / Early Morning Charges</span><span>₹${extraCharges.toFixed(2)}</span></div>`:''}
    <div class="bill-row"><span>Food &amp; Beverage (served)</span><span>${inr(fnbTotal)}</span></div>
    <div class="bill-row"><span>Room GST</span><span>${inr(roomTax)}</span></div>
    <div class="bill-row"><span>F&amp;B GST</span><span>${inr(fnbTax)}</span></div>
    ${laundry>0?`<div class="bill-row"><span>Laundry</span><span>₹${laundry.toFixed(2)}</span></div>`:''}
    ${otherTotal>0?`<div class="bill-row"><span>Other Charges</span><span>₹${otherTotal.toFixed(2)}</span></div>`:''}
    ${discount>0?`<div class="bill-row"><span>Discount</span><span>-₹${discount.toFixed(2)}</span></div>`:''}
    <div class="bill-row"><span>Taxable Value</span><span>₹${taxable.toFixed(2)}</span></div>
    ${totalTax>0 ? (isIntraState ? `
      <div class="bill-row"><span>CGST</span><span>₹${fbRound(totalTax/2).toFixed(2)}</span></div>
      <div class="bill-row"><span>SGST</span><span>₹${fbRound(totalTax-fbRound(totalTax/2)).toFixed(2)}</span></div>` :
      `<div class="bill-row"><span>IGST</span><span>₹${totalTax.toFixed(2)}</span></div>`) :
      `<div class="bill-row"><span>GST</span><span>Not Applicable</span></div>`}
    <div class="bill-row"><span>Grand Total</span><span>${inr(total)}</span></div>
    <div class="bill-row"><span>Advance Paid</span><span>₹${advancePaid.toFixed(2)}</span></div>
    <div class="bill-row total"><span>Amount Due</span><span>₹${window.currentBalanceDue.toFixed(2)}</span></div>
  `;
  renderPaymentCollectionPanel('billingPanel', 'BOOKING_'+b.id, guest.name, guest.mobile, window.currentBalanceDue);
}
function generateInvoice(bookingId, nights, rate) {
  if (!can('billing','create') || DB.invoices.some(i=>i.bookingId===bookingId) || DB.bookings.find(b=>b.id===bookingId)?.status!=='checked_out') return showToast('Invoice unavailable or already generated.',true);
  if (Number(byId('bl_discount').value)>nights*rate) return showToast('Discount cannot exceed room charges.',true);
  window.currentFnbItems=fbBillItems(bookingId);
  const laundry = Math.max(0,parseFloat(document.getElementById('bl_laundry').value||0)||0);
  const discount = Math.min(window.currentNights*window.currentRate,Math.max(0,parseFloat(document.getElementById('bl_discount').value||0)||0));
  const fnbTotal = window.currentFnbItems.reduce((s,f)=>s+f.amount,0);
  const otherTotal = window.currentOtherCharges.reduce((s,o)=>s+o.amount,0);
  const paymentMode = document.getElementById('bl_paymentmode').value;
  const b = DB.bookings.find(x => x.id === bookingId);
  const guest = DB.guests.find(g => g.id === b.guestId);
  const room = DB.rooms.find(r => r.id === b.roomId);
  const extraCharges = (b.extraPersonCharge||0) + (b.earlyMorningCharge||0);
  const roomCharges = nights * rate;
  if (laundry || otherTotal || /hall|banquet/i.test(room.type) || b.checkIn < "2025-09-22") { showToast("Tax classification or historical rate requires manual review; invoice not generated.", true); return; }
  const taxable = Math.max(0, roomCharges + extraCharges + fnbTotal + laundry + otherTotal - discount);
  const gstApplicable = b.gstApplicable !== false;
  const roomTax = gstApplicable ? calculateRoomTax(Math.max(0,taxable-fnbTotal), roomCharges, extraCharges, discount, Math.max(1,nights)) : 0;
  const fnbTax = fbRound(window.currentFnbItems.reduce((a,f)=>a+(f.gst||0),0));
  const totalTax = fbRound(roomTax+fnbTax);
  const total = +(taxable + totalTax).toFixed(2);
  const supplyCode=dmHotelSupplyState(DB.settings);
  const supplierCode=String(DB.settings.gstin||'').slice(0,2);
  if (totalTax>0 && supplyCode && supplierCode && supplyCode!==supplierCode) {
    showToast('Hotel property state and supplier GSTIN state differ. Review registration and tax treatment before issuing.',true);return;
  }
  const isIntraState = true; // Local hotel property registration.
  const advancePaid = b.advanceAmount || 0;
  const dueNow = Math.max(0, total - advancePaid);
  const invoice = {
    id: DB.nextId.invoice++, bookingId, invoiceNumber: `INV/${new Date().getFullYear()}/${String(DB.nextId.invoice).padStart(5,'0')}`,
    date: new Date().toISOString().slice(0,10), guestName: guest.name, guestAddress: guest.address||'', roomNumber: room.number,
    checkIn: b.checkIn, checkOut: b.checkOut, nights,
    roomCharges, extraCharges, laundry, discount, roomTax, fnbTax, roomGSTRate: roomTax>0 ? (Math.max(0,taxable-fnbTotal)/Math.max(1,nights)<=7500?5:18) : 0,
    fnbItems: [...window.currentFnbItems], otherCharges: [...window.currentOtherCharges],
    taxable,
    cgst: isIntraState ? fbRound(totalTax/2) : 0, sgst: isIntraState ? fbRound(totalTax-fbRound(totalTax/2)) : 0,
    igst: gstApplicable && !isIntraState ? totalTax : 0,
    total, advancePaid, paymentMode, guestGSTIN: guest.gstin || '', outstanding: (byId('dmPaymentReceived')?.checked || dueNow === 0) ? 0 : dueNow, packs: b.numGuests || 1, placeOfSupplyCode: dmHotelSupplyState(DB.settings), hotelSnapshot: {legalName:DB.settings.legalName,address:DB.settings.address,gstin:DB.settings.gstin,phone:DB.settings.phone,email:DB.settings.email,propertyStateCode:DB.settings.propertyStateCode||'',companyLogo:DB.settings.companyLogo||'',invoiceBank:{...(DB.settings.invoiceBank||{})}}
  };
  const paymentCount=DB.payments.length;
  const deliveryJobs=dm26PrepareInvoiceDelivery(invoice,b,guest);
  const deliveryQueue=dm26InvoiceDeliveryQueue();
  deliveryQueue.push(...deliveryJobs);
  DB.invoices.push(invoice);
  if (invoice.outstanding === 0 && dueNow > 0) DB.payments.push({ id: Date.now(), bookingId, type: 'final', mode: paymentMode, amount: dueNow, date: invoice.date, reference: byId('rcCheckoutRef')?.value.trim()||'', bankAccount: byId('rcCheckoutAccount')?.value.trim()||'' });
  if(!fbPersist()){DB.invoices.pop();DB.payments.length=paymentCount;DB.nextId.invoice--;deliveryQueue.splice(deliveryQueue.length-deliveryJobs.length,deliveryJobs.length);return;}
  dm26DispatchInvoiceDelivery(deliveryJobs,invoice,DB_KEY);
  window.currentFnbItems = []; window.currentOtherCharges = [];
  renderBillingQueue(); renderDashboard(); renderInvoiceList();
  document.getElementById('billingPanel').innerHTML = `
    <div class="text-center py-4">
      <i class="bi bi-check-circle text-success" style="font-size:44px;"></i>
      <h5 class="mt-3">Invoice ${invoice.invoiceNumber} generated</h5>
      <p class="text-muted">Total: ₹${invoice.total.toFixed(2)} · ${invoice.outstanding>0?'Payment pending':'Paid'}</p>
      <button class="btn-brand" onclick="printInvoice(${invoice.id})"><i class="bi bi-printer"></i> Print Invoice</button>
    </div>`;
  showToast('Invoice generated.');
}
function printInvoice(invoiceId) {
  const inv = DB.invoices.find(i => i.id === invoiceId);
  const hotelName = DB.settings.legalName || 'Your Hotel';
  document.getElementById('invoicePrint').innerHTML = `
    <div class="inv-header">
      <div><h3 class="mb-0">${hotelName}</h3><div>GSTIN: [Enter Hotel GSTIN]</div></div>
      <div class="text-end"><div class="inv-title">TAX INVOICE</div><div>Invoice No: <b>${inv.invoiceNumber}</b></div><div>Date: ${inv.date}</div><div>Payment Mode: ${inv.paymentMode}</div></div>
    </div>
    <table class="inv-table mb-3">
      <tr><td width="50%"><b>Billed To</b><br>${inv.guestName}<br>${inv.guestAddress||''}${inv.guestGSTIN?('<br>GSTIN: '+inv.guestGSTIN):''}</td>
      <td width="50%"><b>Stay Details</b><br>Room: ${inv.roomNumber}<br>Check-in: ${inv.checkIn}<br>Check-out: ${inv.checkOut}<br>Nights: ${inv.nights}</td></tr>
    </table>
    <table class="inv-table">
      <thead><tr><th>Description</th><th style="text-align:right;">Amount (₹)</th></tr></thead>
      <tbody>
        <tr><td>Room Charges (${inv.nights} nights)</td><td style="text-align:right;">${inv.roomCharges.toFixed(2)}</td></tr>
        ${inv.extraCharges>0?`<tr><td>Extra Person / Early Morning Charges</td><td style="text-align:right;">${inv.extraCharges.toFixed(2)}</td></tr>`:''}
        ${inv.fnbItems && inv.fnbItems.length ? `<tr><td>Food &amp; Beverages</td><td style="text-align:right;">${inv.fnbItems.reduce((n,f)=>n+Number(f.amount||0),0).toFixed(2)}</td></tr>` : ''}
        ${inv.laundry>0?`<tr><td>Laundry</td><td style="text-align:right;">${inv.laundry.toFixed(2)}</td></tr>`:''}
        ${inv.otherCharges && inv.otherCharges.length ? inv.otherCharges.map(o=>`<tr><td>${o.desc}</td><td style="text-align:right;">${o.amount.toFixed(2)}</td></tr>`).join('') : ''}
        ${inv.discount>0?`<tr><td>Discount</td><td style="text-align:right;">-${inv.discount.toFixed(2)}</td></tr>`:''}
        <tr><td><b>Taxable Value</b></td><td style="text-align:right;"><b>${inv.taxable.toFixed(2)}</b></td></tr>
        ${inv.igst>0?`<tr><td>IGST</td><td style="text-align:right;">${inv.igst.toFixed(2)}</td></tr>`:(inv.cgst>0?`<tr><td>CGST</td><td style="text-align:right;">${inv.cgst.toFixed(2)}</td></tr><tr><td>SGST</td><td style="text-align:right;">${inv.sgst.toFixed(2)}</td></tr>`:`<tr><td>GST</td><td style="text-align:right;">Not Applicable</td></tr>`)}
        <tr><td>Advance Paid</td><td style="text-align:right;">${inv.advancePaid.toFixed(2)}</td></tr>
        <tr style="background:#f0f4fc;"><td><b>Total Amount</b></td><td style="text-align:right;"><b>${inv.total.toFixed(2)}</b></td></tr>
        <tr style="background:#f0f4fc;"><td><b>Balance Due</b></td><td style="text-align:right;"><b>${Math.max(0,inv.total-inv.advancePaid).toFixed(2)}</b></td></tr>
      </tbody>
    </table>
    <div class="sign-box"><div>For ${hotelName}</div><div class="sign-line">Authorized Signatory</div></div>
    <div style="font-size:11px; color:#6b7684; margin-top:20px;">This is a computer-generated invoice. Thank you for staying with us.</div>
  `;
  window.print();
}
function getFilteredInvoicesForDisplay() { return DB.invoices.filter(i => (!invoiceDateFilter.start || i.date >= invoiceDateFilter.start) && (!invoiceDateFilter.end || i.date <= invoiceDateFilter.end)); }
function renderInvoiceList() {
  invoiceDateFilter.start = document.getElementById('inv_filter_start').value;
  invoiceDateFilter.end = document.getElementById('inv_filter_end').value;
  const list = getFilteredInvoicesForDisplay();
  document.getElementById('invoiceTableBody').innerHTML = list.slice().reverse().map(i => `
    <tr><td>${i.invoiceNumber}</td><td>${i.guestName}</td><td>${i.date}</td><td>${i.paymentMode}</td><td>₹${i.total.toFixed(2)}</td>
    <td><button class="btn btn-sm btn-outline-secondary" onclick="printInvoice(${i.id})"><i class="bi bi-printer"></i></button></td></tr>`).join('') || `<tr><td colspan="6" class="text-center text-muted py-3">No invoices for this range.</td></tr>`;
}
function clearInvoiceFilter() { document.getElementById('inv_filter_start').value = ''; document.getElementById('inv_filter_end').value = ''; renderInvoiceList(); }
function exportInvoicesCSV() {
  const list = getFilteredInvoicesForDisplay();
  const headers = ['Invoice','Guest','Date','Payment Mode','Taxable','CGST','SGST','IGST','Total','GSTIN'];
  const rows = list.map(i => [i.invoiceNumber, i.guestName, i.date, i.paymentMode, i.taxable, i.cgst, i.sgst, i.igst, i.total, i.guestGSTIN||'']);
  exportCSV('Invoices_Report', headers, rows);
}
