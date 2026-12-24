/* ================= ROOMS ================= */
function renderRooms() {
  document.getElementById('roomGrid').innerHTML = DB.rooms.map(r => `
    <div class="room-card ${r.status}" onclick="openStatusModal(${r.id})">
      <div class="d-flex justify-content-between"><b>${safeText(r.number)}</b><span class="status-badge ${r.status}">${r.status}</span></div>
      <div class="text-muted small">${safeText(r.type)} · Floor ${safeText(r.floor)}</div>
      <div class="small">₹${r.rate.toLocaleString('en-IN')}</div>
    </div>`).join('');
}
function openRoomMasterModal() {
  if (!can('rooms','create') && !can('rooms','edit') && !can('rooms','delete')) { showToast('No permission to manage rooms.', true); return; }
  renderRoomMaster();
  new bootstrap.Modal(document.getElementById('roomMasterModal')).show();
}
function renderRoomMaster() {
  toggleEl('dmRoomCreateGroup',can('rooms','create'));
  document.getElementById('roomMasterBody').innerHTML = DB.rooms.map(r => `
    <tr title="${safeText(r.details||'')}">
      <td>${safeText(r.number)}</td><td>${safeText(r.type)}</td><td>${safeText(r.floor)}</td><td>₹${r.rate.toLocaleString('en-IN')}</td>
      <td><span class="status-badge ${r.status}">${r.status}</span></td>
      <td>
        ${can('rooms','edit') ? `<button class="btn btn-sm btn-outline-secondary" onclick="bootstrap.Modal.getInstance(document.getElementById('roomMasterModal')).hide(); openEditRoomModal(${r.id});"><i class="bi bi-pencil"></i></button>` : ''}
        ${can('rooms','delete') ? `<button class="btn btn-sm btn-outline-danger" onclick="deleteRoom(${r.id})"><i class="bi bi-trash"></i></button>` : ''}
      </td>
    </tr>`).join('') || `<tr><td colspan="6" class="text-center text-muted py-3">No rooms yet.</td></tr>`;
}
const DEFAULT_RATES = { Standard: 1800, Deluxe: 2800, Suite: 4500, 'Party Hall': 15000, 'Banquet': 25000 };
function suggestRoomRate() { if (document.getElementById('r_edit_id').value) return; document.getElementById('r_rate').value = DEFAULT_RATES[document.getElementById('r_type').value]; }
function openCreateRoomModal() {
  if (!can('rooms','create')) { showToast('No permission to add rooms.', true); return; }
  document.getElementById('roomModalTitle').textContent = 'Add Room';
  document.getElementById('r_edit_id').value = '';
  document.getElementById('r_number').value = '';
  document.getElementById('r_type').value = 'Standard';
  document.getElementById('r_rate').value = DEFAULT_RATES.Standard;
  document.getElementById('r_floor').value = '';
  document.getElementById('r_details').value = '';
  new bootstrap.Modal(document.getElementById('roomModal')).show();
}
function openEditRoomModal(id) {
  if (!can('rooms','edit')) { showToast('No permission to edit rooms.', true); return; }
  const r = DB.rooms.find(x => x.id === id);
  document.getElementById('roomModalTitle').textContent = 'Edit Room';
  document.getElementById('r_edit_id').value = id;
  document.getElementById('r_number').value = r.number;
  document.getElementById('r_type').value = r.type;
  document.getElementById('r_rate').value = r.rate;
  document.getElementById('r_floor').value = r.floor;
  document.getElementById('r_details').value = r.details || '';
  new bootstrap.Modal(document.getElementById('roomModal')).show();
}
function saveRoom() {
  const editId = document.getElementById('r_edit_id').value;
  if (editId && !can('rooms','edit')) { showToast('No permission to edit rooms.', true); return; }
  if (!editId && !can('rooms','create')) { showToast('No permission to add rooms.', true); return; }
  const number = document.getElementById('r_number').value.trim();
  const type = document.getElementById('r_type').value;
  const rate = parseFloat(document.getElementById('r_rate').value) || 0;
  const floor = parseInt(document.getElementById('r_floor').value) || 1;
  const details = document.getElementById('r_details').value.trim();
  if (!number) { showToast('Room number is required.', true); return; }
  if (rate <= 0) { showToast('Enter a valid room rate.', true); return; }
  const dup = DB.rooms.find(r => r.number === number && String(r.id) !== editId);
  if (dup) { showToast('Room number already exists.', true); return; }
  if (editId) {
    const r = DB.rooms.find(x => x.id === parseInt(editId));
    r.number = number; r.type = type; r.rate = rate; r.floor = floor; r.details = details;
    showToast('Room updated.');
  } else {
    DB.rooms.push({ id: DB.nextId.room++, number, type, rate, floor, status: 'vacant', details });
    showToast('Room added.');
  }
  saveDB(DB); renderRooms(); renderRoomMaster();
  bootstrap.Modal.getInstance(document.getElementById('roomModal')).hide();
}
async function deleteRoom(id) {
  if (!can('rooms','delete')) { showToast('No permission to delete rooms.', true); return; }
  const room = DB.rooms.find(r => r.id === id);
  if (DB.bookings.some(b => b.roomId === id && ['confirmed','checked_in'].includes(b.status))) { showToast('Cannot delete a room with active or upcoming bookings.', true); return; }
  if (!await dashmizeDeleteConfirm('Delete room?', `Room ${room.number} will be permanently removed.`)) return;
  DB.rooms = DB.rooms.filter(r => r.id !== id);
  saveDB(DB); renderRooms(); renderRoomMaster();
  showToast('Room deleted.');
}
let statusRoomId = null;
function openStatusModal(id) { statusRoomId = id; new bootstrap.Modal(document.getElementById('statusModal')).show(); }
function changeRoomStatus(status) {
  if (!can('rooms','edit')) { showToast('No permission to change room status.', true); return; }
  const room = DB.rooms.find(r => r.id === statusRoomId);
  if (!room) return;
  if (status !== 'occupied' && DB.bookings.some(b => b.roomId === room.id && b.status === 'checked_in')) return showToast('Check out the active guest first.', true);
  if (!room || !['vacant','occupied','cleaning','maintenance'].includes(status)) return;
  room.status = status;
  if(status==='cleaning') room.cleaningUntil=Date.now()+3600000; else delete room.cleaningUntil;
  dmManualRoomStatus=true;try{saveDB(DB);}finally{dmManualRoomStatus=false;}
  renderRooms(); renderRoomMaster();
  bootstrap.Modal.getInstance(document.getElementById('statusModal')).hide();
  showToast(`Room ${room.number} set to ${status}.`);
}
