/* ================= GUESTS ================= */
function renderGuests() {
  const q = (document.getElementById('guestSearch').value || '').trim().toLowerCase();
  const list = DB.guests.filter(g => !q || g.name.toLowerCase().includes(q) || g.mobile.includes(q) || g.idNum.toLowerCase().includes(q) || (g.gstin||'').toLowerCase().includes(q));
  document.getElementById('guestTableBody').innerHTML = list.map(g => `
    <tr><td>${g.name}</td><td>${g.mobile}</td><td>${g.city||'—'}</td><td>${g.idType}: ${g.idNum}</td>
    <td>${g.gstin || '<span class="text-muted">Unregistered</span>'}</td>
    <td>${new Date(g.createdAt).toLocaleDateString('en-IN')}</td>
    <td>
      ${can('guests','edit') ? `<button class="btn btn-sm btn-outline-secondary" onclick="openEditGuestModal(${g.id})"><i class="bi bi-pencil"></i></button>` : ''}
      ${can('guests','delete') ? `<button class="btn btn-sm btn-outline-danger" onclick="deleteGuest(${g.id})"><i class="bi bi-trash"></i></button>` : ''}
    </td></tr>`).join('') || `<tr><td colspan="7" class="text-center text-muted py-3">No guests match.</td></tr>`;
}
function openCreateGuestModal() {
  if (!can('guests','create')) { showToast('No permission to add guests.', true); return; }
  document.getElementById('guestModalTitle').textContent = 'New Guest';
  document.getElementById('g_edit_id').value = '';
  ['g_name','g_mobile','g_address','g_city','g_idnum','g_gstin'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('g_state').value = 'Karnataka';
  document.getElementById('g_idtype').value = 'Aadhaar';
  updateIdPlaceholder();
}
function openEditGuestModal(id) {
  if (!can('guests','edit')) { showToast('No permission to edit guests.', true); return; }
  const g = DB.guests.find(x => x.id === id);
  document.getElementById('guestModalTitle').textContent = 'Edit Guest';
  document.getElementById('g_edit_id').value = id;
  document.getElementById('g_name').value = g.name;
  document.getElementById('g_mobile').value = g.mobile;
  document.getElementById('g_address').value = g.address || '';
  document.getElementById('g_city').value = g.city || '';
  document.getElementById('g_state').value = g.state || 'Karnataka';
  document.getElementById('g_idtype').value = g.idType;
  document.getElementById('g_idnum').value = g.idNum;
  document.getElementById('g_gstin').value = g.gstin || '';
  updateIdPlaceholder();
  new bootstrap.Modal(document.getElementById('guestModal')).show();
}
function saveGuest() {
  const editId = document.getElementById('g_edit_id').value;
  if (editId && !can('guests','edit')) { showToast('No permission to edit guests.', true); return; }
  if (!editId && !can('guests','create')) { showToast('No permission to add guests.', true); return; }
  const name = document.getElementById('g_name').value.trim();
  const mobile = document.getElementById('g_mobile').value.trim();
  const address = document.getElementById('g_address').value.trim();
  const idType = document.getElementById('g_idtype').value;
  const idNum = document.getElementById('g_idnum').value.trim();
  const gstin = document.getElementById('g_gstin').value.trim();
  if (!name || !/^[6-9]\d{9}$/.test(mobile) || !idNum) { showToast('Name, valid 10-digit mobile, and ID number are required.', true); return; }
  const idCheck = validateIdNumber(idType, idNum);
  if (!idCheck.ok) { showToast(idCheck.message, true); return; }
  const gstCheck = validateGSTIN(gstin);
  if (!gstCheck.ok) { showToast(gstCheck.message, true); return; }
  if (editId) {
    const g = DB.guests.find(x => x.id === parseInt(editId));
    g.name = name; g.mobile = mobile; g.address = address;
    g.city = document.getElementById('g_city').value.trim();
    g.state = document.getElementById('g_state').value.trim() || 'Karnataka';
    g.idType = idType; g.idNum = idNum; g.gstin = gstin; g.district = document.getElementById("g_district").value.trim();
    showToast('Guest updated.');
  } else {
    DB.guests.push({ id: DB.nextId.guest++, name, mobile, address, city: document.getElementById('g_city').value.trim(), state: document.getElementById('g_state').value.trim() || 'Karnataka', idType, idNum, gstin, district: document.getElementById("g_district").value.trim(), createdAt: new Date().toISOString() });
    showToast('Guest registered.');
  }
  saveDB(DB); renderGuests();
  bootstrap.Modal.getInstance(document.getElementById('guestModal')).hide();
}
async function deleteGuest(id) {
  if (!can('guests','delete')) { showToast('No permission to delete guests.', true); return; }
  if (DB.bookings.some(b => b.guestId === id)) { showToast('Cannot delete a guest with booking history.', true); return; }
  if (!await dashmizeDeleteConfirm('Delete record?', 'Delete this guest permanently? This action cannot be undone.')) return;
  DB.guests = DB.guests.filter(g => g.id !== id);
  saveDB(DB); renderGuests();
  showToast('Guest deleted.');
}
