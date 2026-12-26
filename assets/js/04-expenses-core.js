/* ================= EXPENSE MODULE ================= */
function inr(n) { return '₹' + Number(n||0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}); }

function showExpTab(tab) {
  currentExpTab = tab;
  document.querySelectorAll('#expTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('#page-expenses > .subtab-body').forEach(el => el.classList.remove('active'));
  document.getElementById('expTab-' + tab).classList.add('active');
  if (tab === 'create') { resetExpenseForm(); }
  if (tab === 'all') renderAllExpenses();
  if (tab === 'pending') renderPendingApproval();
  if (tab === 'vendors') renderVendorsList();
}
function loadExpensePageDefaults() { showExpTab(currentExpTab); populateVendorSelect(); }

/* ---------- Vendor Master ---------- */
function populateVendorSelect() {
  const org = getOrg();
  const sel = document.getElementById('exp_vendor');
  sel.innerHTML = `<option value="">Select vendor...</option>` + org.vendors.filter(v=>v.status==='Active').map(v => `<option value="${v.id}">${v.name}${v.gstin?(' — '+v.gstin):''}${v.isSystem?' (System)':''}</option>`).join('');
}
function openVendorModal(vendorId, selectAfterSave) {
  document.getElementById('v_edit_id').value = vendorId || '';
  document.getElementById('v_select_after_save').value = selectAfterSave ? '1' : '0';
  document.getElementById('vendorModalTitle').textContent = vendorId ? 'Edit Vendor' : 'Add Vendor';
  ['v_name','v_company','v_contact','v_mobile','v_email','v_gstin','v_address','v_pan','v_bankname','v_bankaccount','v_ifsc','v_upi','v_notes'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('v_type').value = 'Supplier';
  if (vendorId) {
    const org = getOrg();
    const v = org.vendors.find(x => x.id === vendorId);
    if (v) {
      document.getElementById('v_name').value = v.name; document.getElementById('v_company').value = v.company||'';
      document.getElementById('v_contact').value = v.contact||''; document.getElementById('v_mobile').value = v.mobile||'';
      document.getElementById('v_email').value = v.email||''; document.getElementById('v_gstin').value = v.gstin||'';
      document.getElementById('v_address').value = v.address||''; document.getElementById('v_pan').value = v.pan||'';
      document.getElementById('v_type').value = v.vendorType||'Supplier'; document.getElementById('v_bankname').value = v.bankName||'';
      document.getElementById('v_bankaccount').value = v.bankAccount||''; document.getElementById('v_ifsc').value = v.ifsc||'';
      document.getElementById('v_upi').value = v.upi||''; document.getElementById('v_notes').value = v.notes||'';
    }
  }
  new bootstrap.Modal(document.getElementById('vendorModal')).show();
}
function saveVendor() {
  const editId = document.getElementById('v_edit_id').value;
  const selectAfter = document.getElementById('v_select_after_save').value === '1';
  const name = document.getElementById('v_name').value.trim();
  const mobile = document.getElementById('v_mobile').value.trim();
  if (!name || !mobile) { showToast('Vendor name and mobile number are required.', true); return; }
  const org = getOrg();
  const data = {
    name, company: document.getElementById('v_company').value.trim(), contact: document.getElementById('v_contact').value.trim(),
    mobile, email: document.getElementById('v_email').value.trim(), gstin: document.getElementById('v_gstin').value.trim(),
    address: document.getElementById('v_address').value.trim(), pan: document.getElementById('v_pan').value.trim(),
    vendorType: document.getElementById('v_type').value, bankName: document.getElementById('v_bankname').value.trim(),
    bankAccount: document.getElementById('v_bankaccount').value.trim(), ifsc: document.getElementById('v_ifsc').value.trim(),
    upi: document.getElementById('v_upi').value.trim(), notes: document.getElementById('v_notes').value.trim(),
  };
  let newId;
  if (editId) {
    const v = org.vendors.find(x => x.id === parseInt(editId));
    if (v.isSystem) { showToast('The system Cash/Petty Expense vendor cannot be edited.', true); return; }
    Object.assign(v, data);
    newId = v.id;
    showToast('Vendor updated.');
  } else {
    newId = org.nextVendorId++;
    org.vendors.push({ id: newId, ...data, status: 'Active', createdAt: new Date().toLocaleString('en-IN') });
    showToast('Vendor saved to Vendor Master.');
  }
  saveDB(DB);
  populateVendorSelect();
  if (selectAfter) { document.getElementById('exp_vendor').value = newId; onVendorSelected(); }
  renderVendorsList();
  bootstrap.Modal.getInstance(document.getElementById('vendorModal')).hide();
}
function onVendorSelected() {
  const org = getOrg();
  const v = org.vendors.find(x => x.id === parseInt(document.getElementById('exp_vendor').value));
  if (v) document.getElementById('exp_gstin').value = v.gstin || '';
}
document.addEventListener('change', e => { if (e.target && e.target.id === 'exp_vendor') onVendorSelected(); });

function toggleCashExpense() {
  const org = getOrg();
  const cash = ensureCashVendor(org);
  const checked = document.getElementById('exp_cash_toggle').checked;
  document.getElementById('exp_vendor').disabled = checked;
  document.getElementById('exp_addvendor_btn').style.display = checked ? 'none' : '';
  if (checked) { document.getElementById('exp_vendor').value = cash.id; onVendorSelected(); }
}

function toggleVendorStatus(vendorId) {
  const org = getOrg();
  const v = org.vendors.find(x => x.id === vendorId);
  if (v.isSystem) { showToast('The system Cash/Petty Expense vendor cannot be deactivated.', true); return; }
  const newStatus = v.status === 'Active' ? 'Inactive' : 'Active';
  showGenericConfirm(newStatus === 'Inactive' ? 'Deactivate Vendor' : 'Reactivate Vendor', `Are you sure you want to set ${v.name} to ${newStatus}? Historical expenses keep this vendor.`, () => {
    v.status = newStatus; saveDB(DB); renderVendorsList(); populateVendorSelect();
    showToast(`Vendor ${newStatus.toLowerCase()}.`);
  });
}
function renderVendorsList() {
  const org = getOrg();
  document.getElementById('vendorsBody').innerHTML = org.vendors.map(v => {
    const vExpenses = org.expenses.filter(e => e.vendorId === v.id);
    const total = vExpenses.reduce((s,e) => s + e.total, 0);
    const lastDate = vExpenses.length ? vExpenses.map(e=>e.date).sort().slice(-1)[0] : '—';
    return `<tr><td>${v.name}${v.isSystem?' <span class="badge bg-secondary">System</span>':''}</td><td>${v.company||'—'}</td><td>${v.gstin||'—'}</td><td>${v.mobile}</td>
      <td>${inr(total)}</td><td>${lastDate}</td>
      <td><span class="exp-badge ${v.status==='Active'?'exp-approved':'exp-draft'}">${v.status}</span></td>
      <td>
        ${!v.isSystem ? `<button class="btn btn-sm btn-outline-secondary" onclick="openVendorModal(${v.id}, false)"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-sm btn-outline-secondary" onclick="toggleVendorStatus(${v.id})">${v.status==='Active'?'Deactivate':'Activate'}</button>` : '<span class="text-muted small">—</span>'}
      </td></tr>`;
  }).join('') || `<tr><td colspan="8" class="text-center text-muted py-3">No vendors yet.</td></tr>`;
}

/* ---------- Create / Edit Expense ---------- */
function toggleExpenseGSTFields() {
  const on = document.getElementById('exp_gstApplicable').value === 'yes';
  ['exp_gstin_box','exp_cgst_box','exp_sgst_box','exp_igst_box'].forEach(id => document.getElementById(id).style.display = on ? 'block' : 'none');
  recalcExpenseTotal();
}
function recalcExpenseTotal() {
  const amount = parseFloat(document.getElementById('exp_amount').value) || 0;
  const gstOn = document.getElementById('exp_gstApplicable').value === 'yes';
  const cgst = gstOn ? (parseFloat(document.getElementById('exp_cgst').value) || 0) : 0;
  const sgst = gstOn ? (parseFloat(document.getElementById('exp_sgst').value) || 0) : 0;
  const igst = gstOn ? (parseFloat(document.getElementById('exp_igst').value) || 0) : 0;
  document.getElementById('exp_total_display').value = inr(amount + cgst + sgst + igst);
}
function resetExpenseForm() {
  editingExpenseId = null;
  document.getElementById('exp_edit_id').value = '';
  document.getElementById('exp_date').value = new Date().toISOString().slice(0,10);
  document.getElementById('exp_category').value = 'Housekeeping Supplies';
  document.getElementById('exp_department').value = 'Front Office';
  document.getElementById('exp_cash_toggle').checked = false;
  document.getElementById('exp_vendor').disabled = false;
  document.getElementById('exp_addvendor_btn').style.display = '';
  populateVendorSelect();
  document.getElementById('exp_vendor').value = '';
  document.getElementById('exp_paymentmethod').value = 'Cash';
  document.getElementById('exp_description').value = '';byId('exp_invoice_no').value='';
  document.getElementById('exp_amount').value = '';
  document.getElementById('exp_gstApplicable').value = 'no';
  document.getElementById('exp_gstin').value = '';
  document.getElementById('exp_cgst').value = 0; document.getElementById('exp_sgst').value = 0; document.getElementById('exp_igst').value = 0;
  document.getElementById('exp_bill_file').value = '';
  document.getElementById('exp_remarks').value = '';
  toggleExpenseGSTFields();
}
function fileToBase64(file) { return new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => resolve(null); reader.readAsDataURL(file); }); }

async function saveExpense(mode) {
  const isEdit=Boolean(byId('exp_edit_id').value);
  if(!can('expenses',isEdit?'edit':'create'))return showToast('Permission denied.',true);
  const org = getOrg();
  const vendorId = parseInt(document.getElementById('exp_vendor').value);
  if (!vendorId) { showToast('Please select a vendor, add a vendor, or check Cash Expense.', true); return; }
  const description = document.getElementById('exp_description').value.trim();
  const amount = parseFloat(document.getElementById('exp_amount').value) || 0;
  if (!byId('exp_date').value||!description || amount <= 0) { showToast('Description and a valid amount are required.', true); return; }
  const gstApplicable = document.getElementById('exp_gstApplicable').value === 'yes';
  const cgst = gstApplicable ? (parseFloat(document.getElementById('exp_cgst').value)||0) : 0;
  const sgst = gstApplicable ? (parseFloat(document.getElementById('exp_sgst').value)||0) : 0;
  const igst = gstApplicable ? (parseFloat(document.getElementById('exp_igst').value)||0) : 0;
  if([cgst,sgst,igst].some(x=>!Number.isFinite(x)||x<0)||(igst>0&&(cgst>0||sgst>0)))return showToast('Check GST amounts.',true);
  const total = fbRound(amount + cgst + sgst + igst);
  const vendor = org.vendors.find(v => v.id === vendorId);

  let billFile = null;
  const fileInput = document.getElementById('exp_bill_file');
  if (fileInput.files[0]) {if(!erpValidDocument(fileInput.files[0])||fileInput.files[0].size>2*1024*1024)return showToast('Add larger documents through Bill Uploads.',true);billFile=await fileToBase64(fileInput.files[0]);if(!billFile)return showToast('Could not read attachment.',true);}

  if (mode !== 'Draft' && !dmApprovalReady(amount)) return;
  const editId = document.getElementById('exp_edit_id').value;
  if (byId('exp_invoice_no').value.trim() && org.expenses.some(e => e.id !== Number(editId) && e.vendorId === vendorId && String(e.invoiceNo||'').trim().toLowerCase() === byId('exp_invoice_no').value.trim().toLowerCase())) return showToast('This supplier invoice is already recorded.',true);
  let expense;
  if (editId) {
    expense = org.expenses.find(x => x.id === parseInt(editId));
    if(!expense||!['Draft','Sent Back'].includes(expense.status)||expense.createdBy!==currentUser.username)return showToast('This record cannot be edited.',true);
    if (billFile) expense.billFile = billFile;
  } else {
    expense = {
      id: org.nextExpenseSeq, expenseId: 'EXP-' + String(org.nextExpenseSeq).padStart(5,'0'),
      createdBy: currentUser.username, createdByName: currentUser.name, createdAt: new Date().toLocaleString('en-IN'),
      history: [], billFile,
    };
    org.nextExpenseSeq++;
    org.expenses.push(expense);
  }

  expense.date = document.getElementById('exp_date').value;
  expense.category = document.getElementById('exp_category').value;
  expense.department = document.getElementById('exp_department').value;
  expense.vendorId = vendorId;
  expense.vendorName = vendor ? vendor.name : '';
  expense.description = description;expense.invoiceNo=byId('exp_invoice_no').value.trim();if(fileInput.files[0])expense.billName=fileInput.files[0].name;
  expense.amount = amount;
  expense.gstApplicable = gstApplicable;
  expense.gstin = document.getElementById('exp_gstin').value.trim();
  expense.cgst = cgst; expense.sgst = sgst; expense.igst = igst; expense.total = total;
  expense.paymentMethod = document.getElementById('exp_paymentmethod').value;
  expense.remarks = document.getElementById('exp_remarks').value.trim();

  if (mode === 'Draft') {
    expense.status = 'Draft';
    expense.history.push({ action:'Saved as Draft', by: currentUser.name, at: new Date().toLocaleString('en-IN') });
    showToast('Expense saved as draft.');
  } else {
    submitExpenseForApproval(expense);
    showToast(expense.status === 'Approved' ? 'Expense submitted — no approval required, auto-approved.' : `Expense submitted for approval to ${expense.approverRoleChain[expense.currentLevelIndex]}.`);
  }
  saveDB(DB);
  resetExpenseForm();
  showExpTab('all');
}
function editExpense(expenseId) {
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  if (!e) return;
  if (e.status !== 'Draft' && e.status !== 'Sent Back') { showToast('Only Draft or Sent Back expenses can be edited.', true); return; }
  showExpTab('create');
  editingExpenseId = expenseId;
  document.getElementById('exp_edit_id').value = e.id;
  document.getElementById('exp_date').value = e.date;
  document.getElementById('exp_category').value = e.category;
  document.getElementById('exp_department').value = e.department;
  populateVendorSelect();
  document.getElementById('exp_vendor').value = e.vendorId;
  const org2 = getOrg();
  document.getElementById('exp_cash_toggle').checked = (e.vendorId === -999);
  document.getElementById('exp_vendor').disabled = (e.vendorId === -999);
  document.getElementById('exp_addvendor_btn').style.display = (e.vendorId === -999) ? 'none' : '';
  document.getElementById('exp_paymentmethod').value = e.paymentMethod;
  document.getElementById('exp_description').value = e.description;byId('exp_invoice_no').value=e.invoiceNo||'';
  document.getElementById('exp_amount').value = e.amount;
  document.getElementById('exp_gstApplicable').value = e.gstApplicable ? 'yes' : 'no';
  document.getElementById('exp_gstin').value = e.gstin;
  document.getElementById('exp_cgst').value = e.cgst; document.getElementById('exp_sgst').value = e.sgst; document.getElementById('exp_igst').value = e.igst;
  document.getElementById('exp_remarks').value = e.remarks;
  toggleExpenseGSTFields();
}
async function deleteExpense(expenseId) {
  if (!can('expenses','delete')) { showToast('No permission to delete expenses.', true); return; }
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  if (e.status !== 'Draft') { showToast('Only Draft expenses can be deleted.', true); return; }
  if (!await dashmizeDeleteConfirm('Delete record?', 'Delete this draft expense? This action cannot be undone.')) return;
  org.expenses = org.expenses.filter(x => x.id !== expenseId);
  saveDB(DB); renderAllExpenses();
  showToast('Expense deleted.');
}

/* ---------- Approval Routing ---------- */
function computeApprovalChain(amount) {
  const org = getOrg();
  const s = org.expenseSettings;
  if (!s.approvalEnabled) return [];
  if (s.amountBasedEnabled) {
    const tier = s.tiers.find(t => amount >= t.min && (t.max === null || amount <= t.max));
    return tier ? tier.roles : [];
  }
  return s.hierarchy;
}
function submitExpenseForApproval(expense) {
  const chain = computeApprovalChain(expense.amount);
  if (chain.length === 0) {
    expense.status = 'Approved';
    expense.approverRoleChain = [];
    expense.currentLevelIndex = -1;
  } else {
    expense.approverRoleChain = chain;
    expense.currentLevelIndex = 0;
    expense.status = 'Pending Approval';
  }
  expense.history.push({ action:'Submitted for approval', by: currentUser.name, at: new Date().toLocaleString('en-IN'), note: chain.length ? `Routed to ${chain[0]}` : 'Auto-approved (no hierarchy enabled)' });
}
async function approveExpense(expenseId) {
  if (!can('expenses','approve')) { showToast('No permission to approve expenses.', true); return; }
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  const requiredRole = e.approverRoleChain[e.currentLevelIndex];
  if (currentUser.jobRole !== requiredRole) { showToast(`This expense currently requires approval from: ${requiredRole}.`, true); return; }
  if (e.createdBy === currentUser.username) { showToast('You cannot approve your own expense.', true); return; }
  if (!(await dmReviewConfirm(`Approve expense ${e.expenseId} for ${inr(e.total)}?`))) return;
  e.history.push({ action:`Approved (${requiredRole})`, by: currentUser.name, at: new Date().toLocaleString('en-IN') });
  e.currentLevelIndex++;
  if (e.currentLevelIndex >= e.approverRoleChain.length) {
    e.status = 'Approved';
    showToast('Expense fully approved.');
  } else {
    showToast(`Approved — routed to ${e.approverRoleChain[e.currentLevelIndex]}.`);
  }
  saveDB(DB); renderPendingApproval(); renderAllExpenses();
}
function openRejectExpense(expenseId) {
  if (!can('expenses','reject')) { showToast('No permission to reject expenses.', true); return; }
  window._rejectTargetId = expenseId;
  document.getElementById('rej_reason_select').value = 'Duplicate bill';
  document.getElementById('rej_reason_text').value = '';
  new bootstrap.Modal(document.getElementById('rejectExpenseModal')).show();
}
function confirmRejectExpense() {
  const org = getOrg();
  const e = org.expenses.find(x => x.id === window._rejectTargetId);
  const reason = document.getElementById('rej_reason_select').value + (document.getElementById('rej_reason_text').value.trim() ? ' — ' + document.getElementById('rej_reason_text').value.trim() : '');
  e.status = 'Rejected'; e.rejectedBy = currentUser.name; e.rejectedAt = new Date().toLocaleString('en-IN'); e.rejectReason = reason;
  e.history.push({ action:'Rejected', by: currentUser.name, at: e.rejectedAt, note: reason });
  saveDB(DB);
  bootstrap.Modal.getInstance(document.getElementById('rejectExpenseModal')).hide();
  renderPendingApproval(); renderAllExpenses();
  showToast('Expense rejected.');
}
function openSendBackExpense(expenseId) {
  if (!can('expenses','sendback')) { showToast('No permission to send back expenses.', true); return; }
  window._sendbackTargetId = expenseId;
  document.getElementById('sb_reason_text').value = '';
  new bootstrap.Modal(document.getElementById('sendBackExpenseModal')).show();
}
function confirmSendBackExpense() {
  const reason = document.getElementById('sb_reason_text').value.trim();
  if (!reason) { showToast('Correction reason is required.', true); return; }
  const org = getOrg();
  const e = org.expenses.find(x => x.id === window._sendbackTargetId);
  e.status = 'Sent Back'; e.sentBackReason = reason;
  e.history.push({ action:'Sent back for correction', by: currentUser.name, at: new Date().toLocaleString('en-IN'), note: reason });
  saveDB(DB);
  bootstrap.Modal.getInstance(document.getElementById('sendBackExpenseModal')).hide();
  renderPendingApproval(); renderAllExpenses();
  showToast('Expense sent back to creator.');
}
function resubmitExpense(expenseId) {
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  if (e.createdBy !== currentUser.username) { showToast('Only the creator can resubmit this expense.', true); return; }
  submitExpenseForApproval(e);
  saveDB(DB); renderAllExpenses();
  showToast('Expense resubmitted.');
}
function openMarkExpensePaid(expenseId) {
  if (!can('expenses','markpaid')) { showToast('No permission to mark expenses as paid.', true); return; }
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  if (e.status !== 'Approved') { showToast('Only Approved expenses can be marked as paid.', true); return; }
  window._markPaidTargetId = expenseId;
  document.getElementById('mep_date').value = new Date().toISOString().slice(0,10);
  document.getElementById('mep_method').value = 'Bank Transfer';
  document.getElementById('mep_ref').value = '';
  document.getElementById('mep_amount').value = e.total;
  document.getElementById('mep_remarks').value = '';
  new bootstrap.Modal(document.getElementById('markExpensePaidModal')).show();
}
function confirmMarkExpensePaid() {
  const org = getOrg();
  const e = org.expenses.find(x => x.id === window._markPaidTargetId);
  const amount = parseFloat(document.getElementById('mep_amount').value) || 0;
  if (amount <= 0) { showToast('Enter a valid paid amount.', true); return; }
  e.status = 'Paid';
  e.paymentDate = document.getElementById('mep_date').value;
  e.paymentMethodPaid = document.getElementById('mep_method').value;
  e.transactionRef = document.getElementById('mep_ref').value.trim();
  e.paidAmount = amount;
  e.paymentRemarks = document.getElementById('mep_remarks').value.trim();
  e.history.push({ action:'Marked as Paid', by: currentUser.name, at: new Date().toLocaleString('en-IN'), note: `₹${amount} via ${e.paymentMethodPaid}` });
  saveDB(DB);
  bootstrap.Modal.getInstance(document.getElementById('markExpensePaidModal')).hide();
  renderAllExpenses();
  showToast('Expense marked as paid.');
}
function viewExpense(expenseId) {
  const org = getOrg();
  const e = org.expenses.find(x => x.id === expenseId);
  document.getElementById('viewExpenseBody').innerHTML = `
    <div class="row g-2 mb-3">
      <div class="col-md-6"><b>Expense ID:</b> ${e.expenseId}</div>
      <div class="col-md-6"><b>Status:</b> ${expBadge(e.status)}</div>
      <div class="col-md-6"><b>Date:</b> ${e.date}</div>
      <div class="col-md-6"><b>Vendor:</b> ${e.vendorName}</div>
      <div class="col-md-6"><b>Category:</b> ${e.category}</div>
      <div class="col-md-6"><b>Department:</b> ${e.department}</div>
      <div class="col-md-6"><b>Amount:</b> ${inr(e.amount)}</div>
      <div class="col-md-6"><b>GST:</b> ${e.gstApplicable ? `CGST ${inr(e.cgst)}, SGST ${inr(e.sgst)}, IGST ${inr(e.igst)}` : 'Not Applicable'}</div>
      <div class="col-md-6"><b>Total:</b> ${inr(e.total)}</div>
      <div class="col-md-6"><b>Payment Method:</b> ${e.paymentMethod}</div>
      <div class="col-12"><b>Description:</b> ${e.description}</div>
      <div class="col-12"><b>Remarks:</b> ${e.remarks || '—'}</div>
      ${e.billFile ? `<div class="col-12"><b>Bill:</b> <a href="${e.billFile}" download="${e.expenseId}-bill">Download attached bill</a></div>` : ''}
    </div>
    <h6 class="fw-bold">History</h6>
    <table><thead><tr><th>Action</th><th>By</th><th>At</th><th>Note</th></tr></thead>
    <tbody>${(e.history||[]).map(h => `<tr><td>${h.action}</td><td>${h.by}</td><td>${h.at}</td><td>${h.note||''}</td></tr>`).join('')}</tbody></table>
  `;
  new bootstrap.Modal(document.getElementById('viewExpenseModal')).show();
}
function expBadge(status) {
  const map = { 'Draft':'exp-draft', 'Pending Approval':'exp-pending', 'Approved':'exp-approved', 'Rejected':'exp-rejected', 'Sent Back':'exp-sentback', 'Paid':'exp-paid' };
  return `<span class="exp-badge ${map[status]||'exp-draft'}">${status}</span>`;
}
function renderAllExpenses() {
  const org = getOrg();
  document.getElementById('allExpensesBody').innerHTML = org.expenses.slice().reverse().map(e => {
    let actions = `<button class="btn btn-sm btn-outline-secondary" onclick="viewExpense(${e.id})"><i class="bi bi-eye"></i></button> `;
    if ((e.status === 'Draft' || e.status === 'Sent Back') && e.createdBy === currentUser.username && can('expenses','edit')) {
      actions += `<button class="btn btn-sm btn-outline-secondary" onclick="editExpense(${e.id})"><i class="bi bi-pencil"></i></button> `;
    }
    if (e.status === 'Sent Back' && e.createdBy === currentUser.username) {
      actions += `<button class="btn btn-sm btn-brand" onclick="resubmitExpense(${e.id})">Resubmit</button> `;
    }
    if (e.status === 'Draft' && can('expenses','delete')) {
      actions += `<button class="btn btn-sm btn-outline-danger" onclick="deleteExpense(${e.id})"><i class="bi bi-trash"></i></button> `;
    }
    if (e.status === 'Approved' && can('expenses','markpaid')) {
      actions += `<button class="btn btn-sm btn-outline-primary" onclick="openMarkExpensePaid(${e.id})">Mark Paid</button>`;
    }
    return `<tr><td>${e.expenseId}</td><td>${e.date}</td><td>${e.vendorName}</td><td>${e.category}</td><td>${inr(e.total)}</td><td>${expBadge(e.status)}</td><td>${actions}</td></tr>`;
  }).join('') || `<tr><td colspan="7" class="text-center text-muted py-3">No expenses yet.</td></tr>`;
}
function renderPendingApproval() {
  const org = getOrg();
  const list = org.expenses.filter(e => e.status === 'Pending Approval' && e.approverRoleChain[e.currentLevelIndex] === currentUser.jobRole && e.createdBy !== currentUser.username);
  document.getElementById('pendingApprovalBody').innerHTML = list.map(e => `
    <tr><td>${e.expenseId}</td><td>${e.date}</td><td>${e.vendorName}</td><td>${e.category}</td><td>${inr(e.total)}</td>
    <td>${e.createdByName}</td><td>${e.approverRoleChain[e.currentLevelIndex]} (${e.currentLevelIndex+1}/${e.approverRoleChain.length})</td>
    <td>
      <button class="btn btn-sm btn-outline-secondary" onclick="viewExpense(${e.id})"><i class="bi bi-eye"></i></button>
      ${can('expenses','approve') ? `<button class="btn btn-sm btn-success" onclick="approveExpense(${e.id})">Approve</button>` : ''}
      ${can('expenses','reject') ? `<button class="btn btn-sm btn-outline-danger" onclick="openRejectExpense(${e.id})">Reject</button>` : ''}
      ${can('expenses','sendback') ? `<button class="btn btn-sm btn-outline-secondary" onclick="openSendBackExpense(${e.id})">Send Back</button>` : ''}
    </td></tr>`).join('') || `<tr><td colspan="8" class="text-center text-muted py-3">Nothing requires your action right now.</td></tr>`;
}

/* ---------- Expense Approval Settings (Administration) ---------- */
function openExpenseApprovalSettings() {
  if (currentUser.role !== 'Owner') { showToast('Only an Owner can configure expense approval.', true); return; }
  const org = getOrg();
  const s = org.expenseSettings;
  document.getElementById('eas_enabled').checked = s.approvalEnabled;
  document.getElementById('eas_role_checks').innerHTML = DESIGNATIONS.map((r,i) => `
    <div class="form-check">
      <input class="form-check-input" type="checkbox" id="eas_role_${i}" value="${r}" ${s.hierarchy.includes(r)?'checked':''}>
      <label class="form-check-label">${r}</label>
    </div>`).join('') + `<div class="text-muted small mt-1">Check the levels in the order you want them applied.</div>`;
  document.getElementById('eas_amount_enabled').checked = s.amountBasedEnabled;
  renderAmountTiers(s.tiers.length ? s.tiers : [{min:0,max:5000,roles:[]}]);
  toggleExpenseApprovalUI(); toggleAmountTiersUI();
  bootstrap.Modal.getInstance(document.getElementById('adminModal'))?.hide();
  new bootstrap.Modal(document.getElementById('expenseApprovalSettingsModal')).show();
}
function toggleExpenseApprovalUI() { document.getElementById('eas_hierarchy_box').style.display = document.getElementById('eas_enabled').checked ? 'block' : 'none'; }
function toggleAmountTiersUI() { document.getElementById('eas_amount_tiers_box').style.display = document.getElementById('eas_amount_enabled').checked ? 'block' : 'none'; }
let tempTiers = [];
function renderAmountTiers(tiers) { tempTiers = JSON.parse(JSON.stringify(tiers)); drawAmountTiers(); }
function drawAmountTiers() {
  document.getElementById('eas_tiers_list').innerHTML = tempTiers.map((t,i) => `
    <div class="row g-2 mb-2 align-items-center border-bottom pb-2">
      <div class="col-md-3"><label class="form-label small">Min (₹)</label><input type="number" class="form-control form-control-sm" value="${t.min}" onchange="tempTiers[${i}].min=parseFloat(this.value)||0"></div>
      <div class="col-md-3"><label class="form-label small">Max (₹, blank = no limit)</label><input type="number" class="form-control form-control-sm" value="${t.max===null?'':t.max}" onchange="tempTiers[${i}].max=this.value===''?null:parseFloat(this.value)"></div>
      <div class="col-md-5"><label class="form-label small">Approval Roles (in order)</label>
        <div class="d-flex flex-wrap gap-2">
          ${DESIGNATIONS.map(r => `<label class="small"><input type="checkbox" ${t.roles.includes(r)?'checked':''} onchange="toggleTierRole(${i},'${r}',this.checked)"> ${r}</label>`).join('')}
        </div>
      </div>
      <div class="col-md-1"><button class="btn btn-sm btn-outline-danger" onclick="removeTier(${i})"><i class="bi bi-trash"></i></button></div>
    </div>`).join('');
}
function toggleTierRole(idx, role, checked) {
  const roles = tempTiers[idx].roles;
  if (checked && !roles.includes(role)) roles.push(role);
  if (!checked) tempTiers[idx].roles = roles.filter(r => r !== role);
}
function addAmountTier() { tempTiers.push({min:0,max:null,roles:[]}); drawAmountTiers(); }
function removeTier(idx) { tempTiers.splice(idx,1); drawAmountTiers(); }
function saveExpenseApprovalSettings() {
  const org = getOrg();
  const s = org.expenseSettings;
  s.approvalEnabled = document.getElementById('eas_enabled').checked;
  s.hierarchy = DESIGNATIONS.filter((r,i) => document.getElementById('eas_role_'+i).checked);
  s.amountBasedEnabled = document.getElementById('eas_amount_enabled').checked;
  s.tiers = tempTiers;
  saveDB(DB);
  logAudit('Updated Expense Approval Settings');
  bootstrap.Modal.getInstance(document.getElementById('expenseApprovalSettingsModal')).hide();
  showToast('Expense approval settings saved.');
}
