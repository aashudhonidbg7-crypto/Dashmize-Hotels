/* ================= MULTI-TENANT ORG DATA + PAYMENT + WHATSAPP ================= */
function currentOrgId() { return (DB.settings.legalName || 'DEFAULT_ORG').toUpperCase().replace(/\s+/g,'_'); }
function getOrg() {
  if (!DB.organizations) DB.organizations = {};
  const id = currentOrgId();
  if (!DB.organizations[id]) {
    DB.organizations[id] = {
      paymentMethod: 'upi', upiQr: null, upiQrHistory: [],
      gateway: { provider: 'razorpay', connected: false, accountLabel: '', connectedBy: '', connectedAt: '' },
      whatsapp: { welcomeEnabled: true, checkoutEnabled: true, welcomeTemplate: DEFAULT_WELCOME_TEMPLATE, checkoutTemplate: DEFAULT_CHECKOUT_TEMPLATE },
      auditLog: [], payments: {},
      vendors: [], expenses: [], nextVendorId: 1, nextExpenseSeq: 1,
      expenseSettings: { approvalEnabled: false, hierarchy: [], amountBasedEnabled: false, tiers: [] },
    };
    saveDB(DB);
  }
  const org = DB.organizations[id];
  if (org.vendors === undefined) org.vendors = [];
  if (org.expenses === undefined) org.expenses = [];
  if (org.nextVendorId === undefined) org.nextVendorId = 1;
  if (org.nextExpenseSeq === undefined) org.nextExpenseSeq = 1;
  if (org.expenseSettings === undefined) org.expenseSettings = { approvalEnabled:false, hierarchy:[], amountBasedEnabled:false, tiers:[] };
  ensureCashVendor(org);
  return org;
}
function ensureCashVendor(org) {
  let cash = org.vendors.find(v => v.isSystem && v.systemType === 'cash');
  if (!cash) {
    cash = { id: -999, name: 'Cash / Petty Expense', company:'', contact:'', mobile:'0000000000', email:'', gstin:'', address:'', pan:'', vendorType:'Other', bankName:'', bankAccount:'', ifsc:'', upi:'', notes:'System vendor for cash/petty expenses with no external vendor.', status:'Active', isSystem:true, systemType:'cash', createdAt: new Date().toLocaleString('en-IN') };
    org.vendors.unshift(cash);
    saveDB(DB);
  }
  return cash;
}
function logAudit(action) {
  const org = getOrg();
  org.auditLog.unshift({ time: new Date().toLocaleString('en-IN'), user: currentUser?.name || 'System', action });
  org.auditLog = org.auditLog.slice(0, 50);
  saveDB(DB);
}
function fillTemplate(tpl, vars) { let out = tpl; Object.entries(vars).forEach(([k,v]) => { out = out.replaceAll(`{{${k}}}`, v); }); return out; }

// Open a WhatsApp draft; a user must review and send it in WhatsApp.
function dmOpenWhatsAppDraft(mobile,message){
  let number=String(mobile||'').replace(/\D/g,'');
  if(number.length===10)number='91'+number;
  if(!/^\d{11,15}$/.test(number))return showToast('Add a valid guest mobile number.',true);
  window.open('https://wa.me/'+number+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
  showToast('Review and send the message in WhatsApp.');
}

function setPaymentMethod(method) {
  if (!can('paymentSettings','edit')) { showToast('No permission to change the payment collection method.', true); return; }
  const org = getOrg();
  if(method==='gateway'&&org.gateway?.verified!==true){showToast('Payment gateway is not configured.',true);renderPaymentSettingsPage();return;}
  org.paymentMethod = method;
  saveDB(DB);
  logAudit(`Changed payment collection method to ${method === 'upi' ? 'Hotel UPI QR' : 'Payment Gateway'}`);
  renderPaymentSettingsPage();
}
function renderPaymentSettingsPage() {
  const org = getOrg();
  document.getElementById('pcm_upi').checked = org.paymentMethod === 'upi';
  document.getElementById('pcm_gateway').checked = org.paymentMethod === 'gateway';
  document.getElementById('upiQrPanel').style.display = org.paymentMethod === 'upi' ? 'block' : 'none';
  document.getElementById('gatewayPanel').style.display = org.paymentMethod === 'gateway' ? 'block' : 'none';
  const canEdit = can('paymentSettings','edit');
  const canDelete = can('paymentSettings','delete');
  const canCreate = can('paymentSettings','create');
  const qr = org.upiQr;
  document.getElementById('upiQrContent').innerHTML = qr ? `
    <img src="${qr.image}" style="max-width:200px; border:1px solid #e3e8f0; border-radius:8px;" class="mb-2"><br>
    <div class="small text-muted mb-2">Status: <b class="text-success">Active</b> · Last Updated: ${qr.uploadedAt} · By: ${qr.uploadedBy}</div>
    ${canEdit ? `<button class="btn btn-sm btn-outline-secondary" onclick="openQrUploadModal()">Replace QR</button>` : ''}
    ${canDelete ? `<button class="btn btn-sm btn-outline-danger" onclick="confirmRemoveQr()">Remove QR</button>` : ''}
    <div class="alert alert-warning small mt-3">Payments made through the hotel's own UPI QR may require manual verification.</div>
  ` : `
    <div class="text-muted mb-2">No Hotel UPI QR configured.</div>
    ${canCreate ? `<button class="btn-brand" onclick="openQrUploadModal()">Upload QR</button>` : `<div class="text-muted small">No permission to upload a QR.</div>`}
  `;
  const gw = org.gateway;
  document.getElementById('gatewayContent').innerHTML = gw.connected && gw.verified === true ? `
    <div class="mb-2"><b>Razorpay</b> — <span class="text-success">✓ Connected</span></div>
    <div class="small text-muted mb-2">Connected Account: ${gw.accountLabel}<br>Last Connected: ${gw.connectedAt}<br>Connected By: ${gw.connectedBy}</div>
    ${canEdit ? `<button class="btn btn-sm btn-outline-secondary" onclick="new bootstrap.Modal(document.getElementById('gatewayConnectModal')).show()">Manage</button>` : ''}
    ${canDelete ? `<button class="btn btn-sm btn-outline-danger" onclick="confirmDisconnectGateway()">Disconnect</button>` : ''}
  ` : `
    <div class="text-muted mb-2">No payment gateway connected.</div>
    ${canCreate ? `<button class="btn-brand" onclick="new bootstrap.Modal(document.getElementById('gatewayConnectModal')).show()">Connect Razorpay</button>` : `<div class="text-muted small">No permission to connect a payment gateway.</div>`}
  `;
}
let qrPendingDataUrl = null;
function openQrUploadModal() {
  if (!can('paymentSettings','create') && !can('paymentSettings','edit')) { showToast('No permission to manage the payment QR.', true); return; }
  document.getElementById('qr_file').value = '';
  document.getElementById('qrPreviewBox').innerHTML = '';
  document.getElementById('qrSaveBtn').disabled = true;
  qrPendingDataUrl = null;
  new bootstrap.Modal(document.getElementById('qrUploadModal')).show();
}
function previewQrFile() {
  const file = document.getElementById('qr_file').files[0];
  if (!file) return;
  const validTypes = ['image/png','image/jpeg','image/webp'];
  if (!validTypes.includes(file.type)) { showToast('Unsupported file type. Use PNG, JPG, or WEBP.', true); return; }
  if (file.size > 3 * 1024 * 1024) { showToast('File too large. Maximum 3MB.', true); return; }
  const reader = new FileReader();
  reader.onload = () => {
    qrPendingDataUrl = reader.result;
    document.getElementById('qrPreviewBox').innerHTML = `<img src="${reader.result}" style="max-width:220px; border:1px solid #e3e8f0; border-radius:8px;">`;
    document.getElementById('qrSaveBtn').disabled = false;
  };
  reader.readAsDataURL(file);
}
function saveQr() {
  const org = getOrg();
  if (org.upiQr) org.upiQrHistory.unshift(org.upiQr);
  org.upiQr = { image: qrPendingDataUrl, uploadedBy: currentUser.name, uploadedAt: new Date().toLocaleString('en-IN'), status: 'Active' };
  saveDB(DB);
  logAudit('Updated Hotel UPI QR');
  bootstrap.Modal.getInstance(document.getElementById('qrUploadModal')).hide();
  renderPaymentSettingsPage();
  showToast('Hotel UPI QR updated successfully.');
}
function confirmRemoveQr() {
  showGenericConfirm('Remove Hotel UPI QR', 'Are you sure you want to remove the active payment QR?', () => {
    const org = getOrg();
    if (org.upiQr) org.upiQrHistory.unshift(org.upiQr);
    org.upiQr = null;
    saveDB(DB);
    logAudit('Removed Hotel UPI QR');
    renderPaymentSettingsPage();
    showToast('QR removed.');
  });
}
function confirmGatewayConnect() {
  if (!can('paymentSettings','create') && !can('paymentSettings','edit')) return showToast('No permission to connect a payment gateway.', true);
  showToast('Payment gateway is not configured. Set up the authorised integration first.',true);
}
function confirmDisconnectGateway() {
  showGenericConfirm('Disconnect Payment Gateway', 'Are you sure you want to disconnect the payment gateway?', () => {
    const org = getOrg();
    org.gateway.connected = false;
    saveDB(DB);
    logAudit('Disconnected payment gateway');
    renderPaymentSettingsPage();
    showToast('Payment gateway disconnected.');
  });
}
function showGenericConfirm(title, body, onConfirm) {
  document.getElementById('genericConfirmTitle').textContent = title;
  document.getElementById('genericConfirmBody').textContent = body;
  const btn = document.getElementById('genericConfirmBtn');
  const newBtn = btn.cloneNode(true); btn.parentNode.replaceChild(newBtn, btn);
  newBtn.addEventListener('click', () => { onConfirm(); bootstrap.Modal.getInstance(document.getElementById('genericConfirmModal')).hide(); });
  new bootstrap.Modal(document.getElementById('genericConfirmModal')).show();
}
function renderWhatsAppSettingsPage() {
  const org = getOrg();
  document.getElementById('wa_welcome_enabled').checked = org.whatsapp.welcomeEnabled;
  document.getElementById('wa_checkout_enabled').checked = org.whatsapp.checkoutEnabled;
  document.getElementById('wa_welcome_template').value = org.whatsapp.welcomeTemplate;
  document.getElementById('wa_checkout_template').value = org.whatsapp.checkoutTemplate;
  const editable = can('whatsappSettings','edit');
  ['wa_welcome_enabled','wa_checkout_enabled','wa_welcome_template','wa_checkout_template'].forEach(id => document.getElementById(id).disabled = !editable);
  updatePreview('welcome'); updatePreview('checkout');
}
function updatePreview(which) {
  const sampleVars = { guest_name:'Rohan', hotel_name: DB.settings.legalName || 'Your Hotel', booking_id:'B1023', check_in_date:'2026-08-12', check_out_date:'2026-08-14', room_number:'204', balance_amount:'3200' };
  if (which === 'welcome') document.getElementById('welcomePreview').textContent = fillTemplate(document.getElementById('wa_welcome_template').value, sampleVars);
  else document.getElementById('checkoutPreview').textContent = fillTemplate(document.getElementById('wa_checkout_template').value, sampleVars);
}
function saveWhatsAppSettings() {
  if (!can('whatsappSettings','edit')) { showToast('No permission to change WhatsApp settings.', true); return; }
  const org = getOrg();
  org.whatsapp.welcomeEnabled = document.getElementById('wa_welcome_enabled').checked;
  org.whatsapp.checkoutEnabled = document.getElementById('wa_checkout_enabled').checked;
  org.whatsapp.welcomeTemplate = document.getElementById('wa_welcome_template').value;
  org.whatsapp.checkoutTemplate = document.getElementById('wa_checkout_template').value;
  saveDB(DB);
  logAudit('Changed WhatsApp settings');
  showToast('WhatsApp settings saved.');
}
function resetWhatsAppDefaults() {
  document.getElementById('wa_welcome_template').value = DEFAULT_WELCOME_TEMPLATE;
  document.getElementById('wa_checkout_template').value = DEFAULT_CHECKOUT_TEMPLATE;
  updatePreview('welcome'); updatePreview('checkout');
}
async function offerWelcomeWhatsApp(guestName, mobile, bookingId, checkIn, checkOut, roomNumber) {
  const org = getOrg();
  if (!org.whatsapp.welcomeEnabled) return;
  const vars = { guest_name: guestName, hotel_name: DB.settings.legalName || 'Your Hotel', booking_id: String(bookingId), check_in_date: checkIn, check_out_date: checkOut, room_number: roomNumber };
  const message = fillTemplate(org.whatsapp.welcomeTemplate, vars);
  if ((await dmReviewConfirm(`Send WhatsApp welcome message to ${guestName} (${mobile})?\n\n${message}`))) {
    dmOpenWhatsAppDraft(mobile,message);
  }
}
function renderPaymentCollectionPanel(containerId, invoiceId, guestName, mobile, balanceDue) {
  const org = getOrg();
  const payState = org.payments[invoiceId] || { status: 'PAYMENT_PENDING' };
  let qrImg = '';
  if (org.paymentMethod === 'upi') {
    qrImg = org.upiQr ? `<img src="${org.upiQr.image}" style="max-width:180px; border:1px solid #e3e8f0; border-radius:8px;">` : `<div class="text-muted small">No Hotel UPI QR configured — set one in Administration → Payment Settings.</div>`;
  } else {
    qrImg = `<div class="border rounded-3 p-3 text-center small text-muted" style="width:180px;">Payment gateway not configured</div>`;
  }
  const statusLabels = { PAYMENT_PENDING:'Payment Pending', QR_GENERATED:'QR Generated', PAYMENT_PROCESSING:'Payment Processing', PAID:'Paid', PAYMENT_FAILED:'Payment Failed', PAYMENT_EXPIRED:'Payment Expired', PAYMENT_CANCELLED:'Payment Cancelled', PARTIALLY_PAID:'Partially Paid', REFUNDED:'Refunded' };
  document.getElementById(containerId).querySelectorAll('.dm-payment-collection').forEach(el=>el.remove());
  document.getElementById(containerId).insertAdjacentHTML("beforeend", `
    <div class="dm-payment-collection border rounded-3 p-3 mt-3">
      <div class="fw-bold mb-1">Payment Collection Method: ${org.paymentMethod === 'upi' ? 'Hotel UPI QR' : 'Payment Gateway (Razorpay)'}</div>
      <div class="mb-2">Amount Payable: <b>₹${balanceDue.toFixed(2)}</b></div>
      ${qrImg}
      <div class="mt-2">Status: <span class="status-pill ${payState.status === 'PAID' ? 'checked_in' : 'confirmed'}">${statusLabels[payState.status]}</span></div>
      <div class="mt-2 d-flex gap-2 flex-wrap">
        <button class="btn btn-sm btn-outline-success" onclick="sendCheckoutWhatsApp('${guestName.replace(/'/g,"\\'")}','${mobile}',${balanceDue})"><i class="bi bi-whatsapp"></i> Send on WhatsApp</button>
        ${org.paymentMethod === 'upi' && can('paymentStatus','edit') ? `<button class="btn btn-sm btn-brand" onclick="openMarkPaid('${invoiceId}')">Mark as Paid</button>` : ''}
        ${org.paymentMethod === 'gateway' ? `<span class="text-muted small">Gateway payments are unavailable until the connection is verified.</span>` : ''}
      </div>
    </div>`);
}
async function sendCheckoutWhatsApp(guestName, mobile, balanceDue) {
  const org = getOrg();
  if (!org.whatsapp.checkoutEnabled) { showToast('Checkout payment WhatsApp messages are disabled.', true); return; }
  const vars = { guest_name: guestName, hotel_name: DB.settings.legalName || 'Your Hotel', balance_amount: balanceDue.toFixed(2) };
  const message = fillTemplate(org.whatsapp.checkoutTemplate, vars);
  if ((await dmReviewConfirm(`Send this WhatsApp payment request to ${mobile}?\n\n${message}`))) {
    dmOpenWhatsAppDraft(mobile,message);
  }
}
let pendingMarkPaidInvoiceId = null;
function openMarkPaid(invoiceId) {
  if (!can('paymentStatus','edit')) { showToast('No permission to update payment status.', true); return; }
  pendingMarkPaidInvoiceId = invoiceId;
  document.getElementById('mp_confirm_checkbox').checked = false;
  document.getElementById('mp_utr').value = '';
  new bootstrap.Modal(document.getElementById('markPaidModal')).show();
}
function confirmMarkPaid() {
  if (!document.getElementById('mp_confirm_checkbox').checked) { showToast('Please confirm you have verified the payment.', true); return; }
  const org = getOrg();
  org.payments[pendingMarkPaidInvoiceId] = { status: 'PAID', utr: document.getElementById('mp_utr').value.trim(), verifiedBy: currentUser.name, verifiedAt: new Date().toLocaleString('en-IN'), method: org.paymentMethod };
  saveDB(DB);
  logAudit(`Marked payment as paid for ${pendingMarkPaidInvoiceId}`);
  bootstrap.Modal.getInstance(document.getElementById('markPaidModal')).hide();
  showToast('Payment marked as paid.');
  if (currentBookingIdForBilling) openBillingFor(currentBookingIdForBilling);
}
