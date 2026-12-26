/* ================= V2: SHARED UTILITIES ================= */
const byId = id => document.getElementById(id);
const safeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function previewModal(title, content) {
    byId('v2Title').textContent = title;
    byId('v2Body').innerHTML = content;
    bootstrap.Modal.getOrCreateInstance(byId('v2Modal')).show();
}
/* ================= V2: ROOM MASTER & AUDIT ================= */
function refreshRoomTypes() {
    const types = {...DEFAULT_RATES, ...(DB.roomTypes || {})};
    DB.rooms.forEach(room => { if (!(room.type in types)) types[room.type] = room.rate; });
    Object.assign(DEFAULT_RATES, types);
    const select = byId('r_type'), selected = select.value;
    select.innerHTML = Object.keys(types).map(type => `<option>${safeText(type)}</option>`).join('');
    if (types[selected] !== undefined) select.value = selected;
}
async function createRoomType() {
    if (!can('rooms','create')) return;
    const name = (await dmReviewPrompt('New room type name'))?.trim();
    if (!name || Object.keys(DEFAULT_RATES).some(t => t.toLowerCase() === name.toLowerCase())) return;
    const rate = Number((await dmReviewPrompt('Default nightly rate (₹)')));
    if (!(rate > 0)) return showToast('Enter a positive rate.', true);
    DB.roomTypes = {...DB.roomTypes, [name]:rate};
    saveDB(DB); refreshRoomTypes(); byId('r_type').value = name; byId('r_rate').value = rate;
}
const oldCreateRoom = openCreateRoomModal, oldEditRoom = openEditRoomModal;
openCreateRoomModal = function(){ refreshRoomTypes(); oldCreateRoom(); };
openEditRoomModal = function(id){ refreshRoomTypes(); oldEditRoom(id); };
let roomAutomationRunning = false, dmManualRoomStatus = false;
let roomSnapshot = JSON.parse(JSON.stringify(DB.rooms));
const originalSaveDB = saveDB;
saveDB = function(db) {
    if (db === DB) {
        const previous = new Map(roomSnapshot.map(r => [r.id,r]));
        // Room lifecycle: release starts a persisted 60-minute cleaning window.
        for (const room of db.rooms) {
            const before = previous.get(room.id);
            if (!dmManualRoomStatus && before?.status === 'occupied' && room.status === 'vacant') room.status = 'cleaning';
            if (room.status === 'cleaning' && !room.cleaningUntil) room.cleaningUntil = Date.now() + 3600000;
            if (room.status !== 'cleaning') delete room.cleaningUntil;
        }
        const next = new Map(db.rooms.map(r => [r.id,r]));
        db.roomAudit = db.roomAudit || [];
        for (const id of new Set([...previous.keys(),...next.keys()])) {
            const before = previous.get(id), after = next.get(id);
            if (JSON.stringify(before) !== JSON.stringify(after)) db.roomAudit.unshift({id, room:(after||before).number, time:new Date().toISOString(), user:roomAutomationRunning ? 'System' : (currentUser?.username || 'System'), action:!before?'Created':!after?'Deleted':'Updated', before, after});
        }
        roomSnapshot = JSON.parse(JSON.stringify(db.rooms));
    }
    return originalSaveDB(db);
};
renderRooms = function() {
    byId('roomGrid').innerHTML = `<table><thead><tr><th>Room</th><th>Type</th><th>Floor</th><th>Nightly rate</th><th>Status</th><th>Actions</th></tr></thead><tbody>${DB.rooms.map(r=>`<tr><td><b>${safeText(r.number)}</b></td><td>${safeText(r.type)}</td><td>${safeText(r.floor)}</td><td>${inr(r.rate)}</td><td><span class="status-badge ${safeText(r.status)}">${safeText(r.status)}</span></td><td><button class="btn btn-sm btn-outline-secondary" onclick="roomLogs(${r.id})">Logs</button> ${can('rooms','edit')?`<button class="btn btn-sm btn-outline-primary" onclick="openStatusModal(${r.id})">Status</button>`:''}</td></tr>`).join('')}</tbody></table>`;
};
/* ROOM MODULE — Activity log presentation and pagination */
const roomLogState = {page: 1, size: 10, query: '', tab: 'changes'};
function roomLabel(value) { return String(value ?? '—').replaceAll('_',' ').replace(/^./, c => c.toUpperCase()); }
function roomChangeText(log) {
    if (!log.before || !log.after) return roomLabel(log.action);
    const labels = {status:'Status', number:'Room number', type:'Room type', rate:'Nightly rate', floor:'Floor', details:'Details'};
    return Object.keys(labels).filter(k => log.before[k] !== log.after[k]).map(k => `${labels[k]}: ${roomLabel(log.before[k])} → ${roomLabel(log.after[k])}`).join(' · ') || 'Room record updated';
}
function roomLogs() {
    if (!can('rooms','view')) return;
    Object.assign(roomLogState,{page:1,query:'',tab:'changes'});
    previewModal('Room Activity Logs', `<div class="room-log-workspace"><div class="room-log-tabs"><button onclick="roomLogTab('changes')">Change history</button><button onclick="roomLogTab('stays')">Guest stays</button></div><div class="room-log-toolbar"><input aria-label="Search room logs" placeholder="Search room, guest, user or status…" oninput="roomLogState.query=this.value;roomLogState.page=1;renderRoomLogs()"><span class="text-muted small">Activity history</span></div><div id="roomLogTable"></div><div class="room-log-footer"><label>Rows per page <select onchange="roomLogState.size=Number(this.value);roomLogState.page=1;renderRoomLogs()"><option>10</option><option>25</option><option>50</option><option>100</option></select></label><span id="roomLogCount"></span><button aria-label="Previous page" onclick="roomLogState.page--;renderRoomLogs()">‹</button><button aria-label="Next page" onclick="roomLogState.page++;renderRoomLogs()">›</button></div></div>`);
    renderRoomLogs();
}
function roomLogTab(tab) { roomLogState.tab=tab;roomLogState.page=1;renderRoomLogs(); }
function renderRoomLogs() {
    if (!byId('roomLogTable')) return;
    const stays=roomLogState.tab==='stays';
    const headers=stays?['Room','Guest','Check-in','Check-out','Status']:['Room','Date & time','Changed by','Activity','Change details'];
    const rows=stays?DB.bookings.map(b=>[DB.rooms.find(r=>r.id===b.roomId)?.number,DB.guests.find(g=>g.id===b.guestId)?.name,b.actualCheckIn?new Date(b.actualCheckIn).toLocaleString('en-IN'):b.checkIn,b.actualCheckOut?new Date(b.actualCheckOut).toLocaleString('en-IN'):b.checkOut,roomLabel(b.status)]):(DB.roomAudit||[]).map(l=>[l.room,new Date(l.time).toLocaleString('en-IN'),l.user,l.action,roomChangeText(l)]);
    const filtered=rows.filter(row=>row.join(' ').toLowerCase().includes(roomLogState.query.toLowerCase()));
    roomLogState.page=Math.max(1,Math.min(roomLogState.page,Math.ceil(filtered.length/roomLogState.size)));
    const offset=(roomLogState.page-1)*roomLogState.size;
    byId('roomLogTable').innerHTML=`<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${filtered.slice(offset,offset+roomLogState.size).map(row=>`<tr>${row.map(v=>`<td>${safeText(v??'—')}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="5">No matching records.</td></tr>'}</tbody></table>`;
    byId('roomLogCount').textContent=`${filtered.length?offset+1:0}–${Math.min(offset+roomLogState.size,filtered.length)} of ${filtered.length}`;
    document.querySelectorAll('.room-log-tabs button').forEach((b,i)=>b.classList.toggle('selected',i===Number(stays)));
}
/* ================= V2: EXPENSE BILL REVIEW ================= */
let billQueue=[], billIndex=0, billURL;
function openBillUpload(){
    if (!can('expenses','create')) return;
    previewModal('Bulk Upload Bills', `<div class="upload-zone" ondragover="event.preventDefault()" ondrop="event.preventDefault();queueBills(event.dataTransfer.files)"><h5>Drop your files or browse</h5><input type="file" multiple accept=".pdf,.png,.jpg,.jpeg" onchange="queueBills(this.files)"><p class="text-muted mt-3">PDF, PNG, JPG, JPEG · 2 MB per file</p></div><p class="mt-3">Review and enter bill details before saving.</p>`);
}
function queueBills(files){
    billQueue=Array.from(files).filter(f=>/\.(pdf|png|jpe?g)$/i.test(f.name)&&f.size<=2*1024*1024);billIndex=0;
    if(!billQueue.length)return showToast('Select supported files under 2 MB.',true);
    reviewBill();
}
function reviewBill(){
    if(billURL)URL.revokeObjectURL(billURL);
    const file=billQueue[billIndex];if(!file)return;
    billURL=URL.createObjectURL(file);
    byId('v2Title').textContent=`Review bill ${billIndex+1} of ${billQueue.length}`;
    byId('v2Body').innerHTML=`<div class="review-grid"><div><p>${safeText(file.name)}</p>${/\.pdf$/i.test(file.name)?`<iframe src="${billURL}"></iframe>`:`<img src="${billURL}">`}</div><form id="billReviewForm" onsubmit="event.preventDefault();transferBill()"><p class="text-muted">Manual review · AI extraction not connected</p><div class="row g-3"><div class="col-6"><label>Bill date <span class="required-star">*</span></label><input id="reviewDate" type="date" required class="form-control"></div><div class="col-6"><label>Supplier invoice no.</label><input id="reviewNo" class="form-control"></div><div class="col-12"><label>Vendor <span class="required-star">*</span></label><select id="reviewVendor" required class="form-select"><option value="">Select vendor</option>${getOrg().vendors.map(v=>`<option value="${v.id}">${safeText(v.name)}</option>`).join('')}</select></div><div class="col-12"><label>Description <span class="required-star">*</span></label><input id="reviewDesc" required class="form-control"></div><div class="col-6"><label>Taxable amount <span class="required-star">*</span></label><input id="reviewAmount" required type="number" min="0.01" step="0.01" class="form-control"></div>${['CGST','SGST','IGST'].map(t=>`<div class="col-4"><label>${t}</label><input id="review${t}" type="number" min="0" step="0.01" value="0" class="form-control"></div>`).join('')}</div><button class="btn-brand mt-4" type="submit">Continue to expense</button> <button type="button" class="btn btn-light mt-4" onclick="nextBill()">Skip / Next</button></form></div>`;
}
function nextBill(){if(++billIndex<billQueue.length)reviewBill();else bootstrap.Modal.getInstance(byId('v2Modal')).hide();}
function transferBill(){
    const fields={exp_date:byId('reviewDate').value,exp_vendor:byId('reviewVendor').value,exp_description:[byId('reviewNo').value,byId('reviewDesc').value].filter(Boolean).join(' — '),exp_amount:byId('reviewAmount').value,exp_cgst:byId('reviewCGST').value,exp_sgst:byId('reviewSGST').value,exp_igst:byId('reviewIGST').value};
    showExpTab('create');populateVendorSelect();
    Object.entries(fields).forEach(([k,v])=>byId(k).value=v);onVendorSelected();
    byId('exp_gstApplicable').value=['exp_cgst','exp_sgst','exp_igst'].some(k=>Number(fields[k])>0)?'yes':'no';toggleExpenseGSTFields();recalcExpenseTotal();
    const transfer=new DataTransfer();transfer.items.add(billQueue[billIndex]);byId('exp_bill_file').files=transfer.files;
    bootstrap.Modal.getInstance(byId('v2Modal')).hide();showToast('Review category and department, then save or submit expense.');
}
const oldExpenseTab=showExpTab;
showExpTab=function(tab){oldExpenseTab(tab);const list=getOrg().expenses;byId('expenseSummary').textContent=`${list.length} expenses · ${inr(list.reduce((a,e)=>a+Number(e.total||0),0))} recorded total`;};
/* ================= V2: GST NAVIGATION & ROOM RATE ================= */
function openGST(){if(!g2bCan('view'))return; if(!can('reports','view'))return showToast('Reports access is required.',true);showPage('reports');byId('rpt_category').value='gstr2b';toggleReportViewOptions();}
function calculateRoomTax(taxable, roomCharges, extras, discount, nights){
    // Preview assumes accommodation-only supply; separately classified charges require review.
    const rate = taxable/nights<=7500 ? 0.05 : 0.18;
    return Math.round(taxable*rate*100)/100;
}
if (currentUser) { renderRooms(); applyPermissionsToUI(); }
