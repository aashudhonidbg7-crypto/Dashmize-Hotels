/* ================= BOOKINGS ================= */
function isRoomAvailable(roomId, checkIn, checkOut, excludeBookingId = null) {
  return !DB.bookings.some(b => b.roomId === roomId && b.id !== excludeBookingId && (['confirmed','checked_in'].includes(b.status)||(b.status==='checked_out'&&checkOut<=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}))) && checkIn < b.checkOut && checkOut > b.checkIn);
}
function toggleSourceBookingId() {
  const source = document.getElementById('b_source').value;
  document.getElementById('sourceBookingIdBox').style.display = source === 'Walk-in' ? 'none' : 'block';
}
function resetBookingForm() {
  if (!can('bookings','create')) { showToast('No permission to create bookings.', true); return; }
  editingBookingId = null;
  document.getElementById('bookingModalTitle').textContent = 'New Booking';
  document.getElementById('b_edit_id').value = '';
  document.getElementById('b_guest').innerHTML = DB.guests.map(g => `<option value="${g.id}">${g.name} — ${g.mobile}</option>`).join('') || `<option disabled>No guests — register one first</option>`;
  document.getElementById('b_source').value = 'Walk-in';
  document.getElementById('b_sourceBookingId').value = '';
  toggleSourceBookingId();
  document.getElementById('b_checkin').value = '';
  document.getElementById('b_checkout').value = '';
  document.getElementById('b_numguests').value = 1;
  document.getElementById('b_gstApplicable').value = 'yes';
  document.getElementById('b_extraPersonCharge').value = 0;
  document.getElementById('b_earlyMorningCharge').value = 0;
  document.getElementById('b_advanceAmount').value = 0;
  document.getElementById('b_advancePaymentMode').value = 'Cash';
  document.getElementById('availableRoomsBox').innerHTML = '';
  document.getElementById('currentRoomNote').innerHTML = '';
  document.getElementById('confirmBookingBtn').disabled = true;
  document.getElementById('confirmBookingBtn').textContent = 'Select a room first';
  selectedRoomId = null;
  renderGuestDetailFields();
}
function openEditBookingModal(id) {
  if (!can('bookings','edit')) { showToast('No permission to edit bookings.', true); return; }
  const b = DB.bookings.find(x => x.id === id);
  const room = DB.rooms.find(r => r.id === b.roomId);
  editingBookingId = id;
  document.getElementById('bookingModalTitle').textContent = 'Edit Booking · '+dmBookingReference(b);
  document.getElementById('b_edit_id').value = id;
  document.getElementById('b_guest').innerHTML = DB.guests.map(g => `<option value="${g.id}" ${g.id===b.guestId?'selected':''}>${g.name} — ${g.mobile}</option>`).join('');
  document.getElementById('b_source').value = b.source;
  document.getElementById('b_sourceBookingId').value = b.sourceBookingId || '';
  toggleSourceBookingId();
  document.getElementById('b_checkin').value = b.checkIn;
  document.getElementById('b_checkout').value = b.checkOut;
  document.getElementById('b_numguests').value = b.numGuests;
  document.getElementById('b_gstApplicable').value = b.gstApplicable ? 'yes' : 'no';
  document.getElementById('b_extraPersonCharge').value = b.extraPersonCharge || 0;
  document.getElementById('b_earlyMorningCharge').value = b.earlyMorningCharge || 0;
  document.getElementById('b_advanceAmount').value = b.advanceAmount || 0;
  document.getElementById('b_advancePaymentMode').value = b.advancePaymentMode || 'Cash';
  document.getElementById('availableRoomsBox').innerHTML = '';
  document.getElementById('currentRoomNote').innerHTML = `<div class="alert alert-info py-2 mt-2">Currently assigned: Room ${room.number}.</div>`;
  selectedRoomId = b.roomId;
  document.getElementById('confirmBookingBtn').disabled = false;
  document.getElementById('confirmBookingBtn').textContent = 'Update Booking';
  renderGuestDetailFields();
  setTimeout(() => {
    (b.additionalGuests||[]).forEach((ag, i) => {
      const nEl = document.querySelectorAll('.guest-extra-name')[i];
      const iEl = document.querySelectorAll('.guest-extra-id')[i];
      const aEl = document.querySelectorAll('.guest-extra-address')[i];
      if (nEl && !nEl.closest('[data-guest-slot]')) nEl.value = typeof ag==='string'?ag:ag.name||''; if (iEl) iEl.value = ag.idNum; if (aEl) aEl.value = ag.address || '';
    });
  }, 0);
  new bootstrap.Modal(document.getElementById('bookingModal')).show();
}
function renderGuestDetailFields() {
  const n = parseInt(document.getElementById('b_numguests').value) || 1;
  const box = document.getElementById('guestDetailsBox');
  if (n <= 1) { box.innerHTML = ''; return; }
  let html = '<label class="form-label small mt-2 d-block">Additional Guest Details</label>';
  for (let i = 2; i <= n; i++) {
    html += `<div class="row g-2 mb-2 align-items-center border-bottom pb-2">
      <div class="col-md-3"><input class="form-control form-control-sm guest-extra-name" placeholder="Guest ${i} Name"></div>
      <div class="col-md-3"><input class="form-control form-control-sm guest-extra-id" placeholder="Guest ${i} ID Number"></div>
      <div class="col-md-3"><input class="form-control form-control-sm guest-extra-address" placeholder="Guest ${i} Address"></div>
      <div class="col-md-3"><input type="file" accept="image/*" class="form-control form-control-sm guest-extra-doc"></div>
    </div>`;
  }
  html += `<div class="text-muted small mb-2">Photos are optional and stored locally in this browser.</div>`;
  box.innerHTML = html;
}
function findAvailableRooms() {
  const checkIn = document.getElementById('b_checkin').value;
  const checkOut = document.getElementById('b_checkout').value;
  if (!checkIn || !checkOut || checkOut <= checkIn) { showToast('Enter a valid date range.', true); return; }
  const rooms = DB.rooms.filter(r => dmIsHotelRoom(r) && r.status === 'vacant' && isRoomAvailable(r.id, checkIn, checkOut, editingBookingId));
  const box = document.getElementById('availableRoomsBox');
  if (rooms.length === 0) { box.innerHTML = `<div class="alert alert-warning py-2">No vacant rooms available for these dates.</div>`; return; }
  box.innerHTML = `<div class="d-flex flex-wrap gap-2 mb-2">` + rooms.map(r => `
    <div class="border rounded-3 p-2 room-pick dm-available-room" style="cursor:pointer; width:130px;" onclick="pickRoom(${r.id}, this)">
      <b>${safeText(r.number)}</b><div class="small text-muted">${r.type}</div><div class="small">₹${r.rate}</div><span class="dm-available-badge"><i class="bi bi-check-circle"></i> Available</span>
    </div>`).join('') + `</div>`;
}
function pickRoom(id, el) {
  selectedRoomId = id;
  document.querySelectorAll('.room-pick').forEach(x => x.classList.remove('border-primary','bg-light'));
  el.classList.add('border-primary','bg-light');
  const btn = document.getElementById('confirmBookingBtn');
  btn.disabled = false; btn.textContent = editingBookingId ? 'Update Booking' : 'Confirm Booking';
}
async function saveBooking() {
  const checkIn = document.getElementById('b_checkin').value;
  const checkOut = document.getElementById('b_checkout').value;
  if (!selectedRoomId || !isRoomAvailable(selectedRoomId, checkIn, checkOut, editingBookingId)) { showToast('Room not available for these dates.', true); return; }
  const room = DB.rooms.find(r => r.id === selectedRoomId);
  if(!room || !dmIsHotelRoom(room)) return showToast('Select a hotel room.',true);
  const source = document.getElementById('b_source').value;
  const sourceBookingId = source === 'Walk-in' ? '' : document.getElementById('b_sourceBookingId').value.trim();
  if(!can('bookings',editingBookingId?'edit':'create')||!DB.guests.some(g=>g.id===Number(byId('b_guest').value))||!checkIn||!checkOut||checkOut<=checkIn)return showToast('Select a guest and valid stay dates.',true);
  if(sourceBookingId&&DB.bookings.some(b=>b.id!==editingBookingId&&b.source===source&&b.sourceBookingId===sourceBookingId))return showToast('Reservation already exists.',true);
  const nameEls = document.querySelectorAll('.guest-extra-name');
  const idEls = document.querySelectorAll('.guest-extra-id');
  const addrEls = document.querySelectorAll('.guest-extra-address');
  const docEls = document.querySelectorAll('.guest-extra-doc');
  const additionalGuests = [];
  for (let i = 0; i < nameEls.length; i++) {
    let doc = null;
    if (docEls[i] && docEls[i].files[0]) doc = await fileToBase64(docEls[i].files[0]);
    additionalGuests.push({ name: nameEls[i].value.trim(), idNum: idEls[i].value.trim(), address: addrEls[i].value.trim(), doc });
  }
  const advanceAmount = parseFloat(document.getElementById('b_advanceAmount').value) || 0;
  const advanceMode = document.getElementById('b_advancePaymentMode').value;
  if (editingBookingId) {
    const b = DB.bookings.find(x => x.id === editingBookingId);
    const oldAdvance = b.advanceAmount || 0;
    b.guestId = parseInt(document.getElementById('b_guest').value);
    b.roomId = selectedRoomId; b.source = source; b.sourceBookingId = sourceBookingId;
    b.checkIn = checkIn; b.checkOut = checkOut;
    b.numGuests = parseInt(document.getElementById('b_numguests').value)||1;
    b.additionalGuests = additionalGuests;
    b.gstApplicable = document.getElementById('b_gstApplicable').value === 'yes';
    b.extraPersonCharge = parseFloat(document.getElementById('b_extraPersonCharge').value) || 0;
    b.earlyMorningCharge = parseFloat(document.getElementById('b_earlyMorningCharge').value) || 0;
    b.advanceAmount = advanceAmount; b.advancePaymentMode = advanceMode;
    b.rate = room.rate;
    if (advanceAmount !== oldAdvance) DB.payments.push({ id: Date.now(), bookingId: b.id, type: 'advance-adjustment', mode: advanceMode, amount: advanceAmount - oldAdvance, date: new Date().toISOString().slice(0,10) });
    showToast('Booking updated.');
    saveDB(DB); renderBookings();
    bootstrap.Modal.getInstance(document.getElementById('bookingModal')).hide();
  } else {
    const newId = DB.nextId.booking++;
    DB.bookings.push({
      id: newId, guestId: parseInt(document.getElementById('b_guest').value),
      roomId: selectedRoomId, source, sourceBookingId,
      checkIn, checkOut, numGuests: parseInt(document.getElementById('b_numguests').value)||1,
      additionalGuests,
      gstApplicable: document.getElementById('b_gstApplicable').value === 'yes',
      extraPersonCharge: parseFloat(document.getElementById('b_extraPersonCharge').value) || 0,
      earlyMorningCharge: parseFloat(document.getElementById('b_earlyMorningCharge').value) || 0,
      advanceAmount, advancePaymentMode: advanceMode,
      rate: room.rate, status: 'confirmed', actualCheckIn: null, actualCheckOut: null
    });
    if (advanceAmount > 0) DB.payments.push({ id: Date.now(), bookingId: newId, type: 'advance', mode: advanceMode, amount: advanceAmount, date: new Date().toISOString().slice(0,10) });
    saveDB(DB); renderBookings();
    bootstrap.Modal.getInstance(document.getElementById('bookingModal')).hide();
    const g = DB.guests.find(x => x.id === parseInt(document.getElementById('b_guest').value));
    dmQueueBookingCommunication(newId, g);
    const money=bookingMoney(DB.bookings.find(b=>b.id===newId));
    bookingSuccess('Booking Created Successfully', `Room ${room.number} · Booking #${newId}\n${checkIn} – ${checkOut}\nAmount: ${inr(money.amount)} · GST: ${inr(money.gst)}`, {kind:'booking',bookingId:newId,subtitle:'Your reservation is confirmed.',actions:[{label:'View Booking',run:()=>bookingSuccessView(newId)}]});
  }
}
function applyBookingFilter() { bookingPage=0; bookingDateFilter.start = document.getElementById('bk_filter_start').value; bookingDateFilter.end = document.getElementById('bk_filter_end').value; byId('bookingClear').hidden=!(bookingDateFilter.start||bookingDateFilter.end); renderBookings(); }
function clearBookingFilter() { byId('bookingClear').hidden=true; bookingPage=0; bookingDateFilter = { start:'', end:'' }; document.getElementById('bk_filter_start').value = ''; document.getElementById('bk_filter_end').value = ''; renderBookings(); }
function getFilteredBookingsForDisplay() { return DB.bookings.filter(b => (!bookingDateFilter.start || b.checkIn >= bookingDateFilter.start) && (!bookingDateFilter.end || b.checkIn <= bookingDateFilter.end)); }
// BOOKINGS — register selection, columns and financial display
var bookingRegisterStatus=new Set(), bookingMarked=new Set(), bookingVisible=[], bookingSelectionOrg='';
function dmBookingDisplayDate(v){return /^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.split('-').reverse().join('/'):v||'—';}
function dmOpenBookingInvoice(id){if(!can('billing','view'))return;const invoice=DB.invoices.find(i=>Number(i.bookingId)===Number(id));if(!invoice&&!can('billing','create'))return;showPage('billing');openBillingFor(Number(id));}
function dmBookingReference(b){return b?.bookingReference || (b?.id!=null?'#'+b.id:'—');}
var bookingColumns=[['reference','Booking ID'],['guest','Guest'],['room','Room'],['source','Source'],['arrival','Check-in'],['departure','Check-out'],['creator','User'],['created','Created'],['sac','SAC'],['amount','Amount (excl. GST)'],['gst','GST amount'],['status','Status']];
var bookingShown=new Set(bookingColumns.map(c=>c[0]));
function bookingStatusLabel(v){return ({confirmed:'Confirmed',checked_in:'Checked In',checked_out:'Checked Out',cancelled:'Cancelled'})[v]||v||'—';}
function bookingMoney(b){const n=Math.max(0,(Date.parse(b.checkOut)-Date.parse(b.checkIn))/86400000)||0;const rate=Number(b.rate??DB.rooms.find(r=>r.id===b.roomId)?.rate??0);const amount=Math.round((n*rate+Number(b.extraPersonCharge||0)+Number(b.earlyMorningCharge||0))*100)/100;return {amount,gst:b.gstApplicable===false?0:Math.round(amount*(rate<=7500?.05:.18)*100)/100};}
function bookingRenderHeader(){if(bookingSelectionOrg!==DB_KEY){bookingMarked.clear();bookingSelectionOrg=DB_KEY;}byId('bookingHeaders').innerHTML=`<tr><th><input type="checkbox" aria-label="Select page" ${bookingVisible.length&&bookingVisible.every(id=>bookingMarked.has(id))?'checked':''} onchange="bookingVisible.forEach(id=>this.checked?bookingMarked.add(id):bookingMarked.delete(id));renderBookings()"></th>${bookingColumns.filter(c=>bookingShown.has(c[0])).map(c=>`<th>${c[0]==='creator'?dmUserHeading('booking'):c[1]}${c[0]==='status'?'<button class="booking-funnel" aria-label="Filter status" onclick="bookingFilterMenu(this,false)"><i class="bi bi-funnel"></i></button>':''}</th>`).join('')}<th>Actions</th></tr>`;}
function bookingMark(id,on){on?bookingMarked.add(id):bookingMarked.delete(id);bookingRenderHeader();bookingBulkToolbar();}
function bookingBulkToolbar(){byId('bookingBulkTools').innerHTML=bookingMarked.size?`<span>${bookingMarked.size} selected</span> <button class="btn btn-sm btn-outline-secondary" onclick="bookingActionMenu(this)">Actions <i class="bi bi-chevron-down"></i></button> <button class="btn btn-sm btn-light" onclick="bookingMarked.clear();renderBookings()">Clear selection</button>`:'';}
function bookingPopup(button,items){document.querySelector('.booking-file-menu')?.remove();const m=document.createElement('div');m.className='booking-file-menu';m.style.zIndex=2000;for(const [label,fn] of items){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{m.remove();fn();};m.append(b);}document.body.append(m);const r=dmCompactAnchorRect(button);m.style.left=Math.max(8,Math.min(r.right-170,dmCompactViewportWidth()-180))+'px';m.style.top=Math.max(8,Math.min(r.bottom,dmCompactViewportHeight()-m.offsetHeight-8))+'px';setTimeout(()=>document.addEventListener('click',()=>m.remove(),{once:true}),0);}
// BOOKINGS — checkbox menus with persistent selection and explicit apply/reset.
function bookingCheckboxMenu(button, options, selected, apply, clearLabel, allowEmpty=true) {
  document.querySelector('.booking-file-menu')?.remove();
  const menu=document.createElement('div'); menu.className='booking-file-menu booking-checkbox-menu';
  const draft=new Set(selected);
  for(const [key,label] of options){const row=document.createElement('label'), input=document.createElement('input');input.type='checkbox';input.checked=draft.has(key);input.onchange=()=>input.checked?draft.add(key):draft.delete(key);row.append(input,document.createTextNode(label));menu.append(row);}
  const footer=document.createElement('div');footer.className='booking-menu-footer';
  const clear=document.createElement('button');clear.textContent=clearLabel;clear.onclick=()=>{menu.remove();apply(new Set(allowEmpty?[]:options.map(x=>x[0])));};
  const done=document.createElement('button');done.textContent='Apply';done.onclick=()=>{if(!allowEmpty&&!draft.size)return showToast('Keep at least one column.',true);menu.remove();apply(draft);};if(allowEmpty?selected.size>0:selected.size!==options.length)footer.append(clear);footer.append(done);menu.append(footer);
  document.body.append(menu);const r=dmCompactAnchorRect(button);menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,dmCompactViewportWidth()-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(r.bottom+4,dmCompactViewportHeight()-menu.offsetHeight-8))+'px';
  const close=e=>{if(!menu.contains(e.target)&&e.target!==button&&!button.contains(e.target)){menu.remove();document.removeEventListener('click',close);}};setTimeout(()=>document.addEventListener('click',close),0);
}
function bookingColumnsMenu(button){bookingCheckboxMenu(button,bookingColumns,bookingShown,v=>{bookingShown=v;renderBookings();},'Reset columns',false);}
function bookingFilterMenu(button,upload){const values=upload?['Needs review','Extraction failed','Saved']:['confirmed','checked_in','checked_out','cancelled'];bookingCheckboxMenu(button,values.map(v=>[v,upload?v:bookingStatusLabel(v)]),upload?bookingStatusFilter:bookingRegisterStatus,v=>{if(upload){bookingStatusFilter=v;bookingUploadPage=0;bookingSelected.clear();renderBookingUploads();}else{bookingRegisterStatus=v;bookingPage=0;bookingMarked.clear();renderBookings();}},'Clear filter');}
function bookingActionMenu(button){bookingPopup(button,[['Mark as Checked In',()=>bookingBulkAction('checked_in')],['Mark as Checked Out',()=>bookingBulkAction('checked_out')],['Cancel bookings',()=>bookingBulkAction('cancelled')]]);}
async function bookingBulkAction(target){if(!can('bookings','edit')||bookingSelectionOrg!==DB_KEY)return showToast('Permission denied.',true);const rows=DB.bookings.filter(b=>bookingMarked.has(b.id));if(target==='checked_out'&&rows.some(b=>fbPending(b.id)))return showToast('Complete or cancel open kitchen orders and review pending KOT documents before checkout.',true);const expected=target==='checked_out'?'checked_in':'confirmed';const rooms=new Set();if(!rows.length||rows.some(b=>{const r=DB.rooms.find(r=>r.id===b.roomId);if(b.status!==expected||!r)return true;if(target==='checked_in'){if(r.status!=='vacant'||rooms.has(r.id)||DB.bookings.some(x=>x.roomId===r.id&&x.status==='checked_in'))return true;rooms.add(r.id);}return false;}))return showToast('Selection contains ineligible bookings or unavailable rooms. No changes made.',true);if(!(await dmReviewConfirm(`${bookingStatusLabel(target)}: ${rows.length} booking(s)?`)))return;const now=new Date().toISOString();for(const b of rows){b.status=target;const r=DB.rooms.find(r=>r.id===b.roomId);if(target==='checked_in'){b.actualCheckIn=now;r.status='occupied';}if(target==='checked_out'){b.actualCheckOut=now;r.status='cleaning';r.cleaningUntil=Date.now()+3600000;fbLastCheckout=b.id;}}saveDB(DB);bookingMarked.clear();renderBookings();renderRooms();renderBillingQueue();bookingSuccess('Bookings updated',`${rows.length} booking(s) · ${bookingStatusLabel(target)}`);}
var bookingPage = 0;
function renderBookings() {
  const query = (document.querySelector('#page-bookings .register-search')?.value || '').toLowerCase();
  const list = getFilteredBookingsForDisplay().filter(b=>dmUserFilterMatches("booking",b)).filter(b=>!bookingRegisterStatus.size||bookingRegisterStatus.has(b.status)).filter(b => !query || [DB.guests.find(g=>g.id===b.guestId)?.name, DB.rooms.find(r=>r.id===b.roomId)?.number,b.source,b.status,b.checkIn,b.checkOut,dmBookingReference(b)].some(v=>String(v||'').toLowerCase().includes(query)));
  const size = Number(document.getElementById('bookingSize').value);
  bookingPage = Math.max(0,Math.min(bookingPage,Math.ceil(list.length/size)-1));
  const start = bookingPage*size;
  document.getElementById('bookingRange').textContent = list.length+' records';
  document.getElementById('bookingPrev').disabled=bookingPage===0;
  document.getElementById('bookingNext').disabled=start+size>=list.length;
  const visible=list.slice().reverse().slice(start,start+size); bookingVisible=visible.map(b=>b.id); bookingRenderHeader();
  document.getElementById('bookingTableBody').innerHTML = visible.map(b => {
    const guest = DB.guests.find(g => g.id === b.guestId);
    const room = DB.rooms.find(r => r.id === b.roomId);
    let actions = '';
    if (b.status === 'confirmed') {
      if (can('bookings','edit')) actions += (b.checkOut<=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})?`<button class="btn btn-sm btn-primary" onclick="dmCompletePastStay(${b.id})">Record completed stay</button>`:`<button class="btn btn-sm btn-success" onclick="checkIn(${b.id})">Check In</button>`)+` <button class="btn btn-sm btn-outline-secondary" onclick="openEditBookingModal(${b.id})"><i class="bi bi-pencil"></i></button> `;
      if (can('bookings','delete') || can('bookings','edit')) actions += `<button class="btn btn-sm btn-outline-danger" onclick="cancelBooking(${b.id})">Cancel</button> `;
    }
    if (b.status === 'checked_in' && can('bookings','edit')) actions += `<button class="btn btn-sm btn-primary" onclick="checkOut(${b.id})">Check Out</button> <button class="btn btn-sm btn-outline-secondary" onclick="openEditBookingModal(${b.id})"><i class="bi bi-pencil"></i></button> `;
    if (b.status==='checked_out'&&can('billing','view')) {const existing=DB.invoices.find(i=>i.bookingId===b.id);if(existing)actions+=`<button class="btn btn-sm btn-light" onclick="showPage('billing');dmOpenInvoice(${existing.id})">View invoice</button>`;else if(can('billing','create'))actions+=`<button class="btn btn-sm btn-light" onclick="showPage('billing');openBillingFor(${b.id})">Generate invoice</button>`;}
    if (can('bookings','delete')) actions += `<button class="btn btn-sm btn-outline-danger" onclick="deleteBooking(${b.id})"><i class="bi bi-trash"></i></button>`;
    const money=bookingMoney(b); const fb=typeof fbTotals==='function'?fbTotals(fbBillItems(b.id)):{amount:0,gst:0}; money.amount+=fb.amount; money.gst+=fb.gst;
    const cells={creator:safeText(b.creator_label||'Unknown'),created:dmCreated(b.createdAt),sac:safeText(b.roomSac||'—'),reference:b.status==='checked_out'&&can('billing','view')&&(can('billing','create')||DB.invoices.some(i=>Number(i.bookingId)===Number(b.id)))?`<button class="btn btn-link p-0 text-nowrap text-start" onclick="dmOpenBookingInvoice(${Number(b.id)})">${safeText(dmBookingReference(b))}</button>`:safeText(dmBookingReference(b)),guest:guest&&can('guests','edit')?'<span class="dm-inline" title="Edit guest name" onclick="dmGuestNameEdit(this,'+Number(guest.id)+')">'+safeText(guest.name)+'</span>':safeText(guest?.name||'—'),room:safeText(room?.number||'—'),source:safeText(b.source||'—'),arrival:safeText(dmBookingDisplayDate(b.checkIn)),departure:safeText(dmBookingDisplayDate(b.checkOut)),amount:inr(money.amount),gst:inr(money.gst),status:`<span class="booking-status booking-status-${['confirmed','checked_in','checked_out','cancelled'].includes(b.status)?b.status:'other'}">${safeText(bookingStatusLabel(b.status))}</span>`};
    return `<tr><td><input type="checkbox" aria-label="Select booking ${b.id}" ${bookingMarked.has(b.id)?'checked':''} onchange="bookingMark(${b.id},this.checked)"></td>${bookingColumns.filter(c=>bookingShown.has(c[0])).map(c=>`<td>${cells[c[0]]}</td>`).join('')}<td>${actions}</td></tr>`;
  }).join('') || `<tr><td colspan="${bookingShown.size+2}" class="text-center text-muted py-3">No bookings for this range.</td></tr>`;
  bookingBulkToolbar();
}
function checkIn(id) {
  const b = DB.bookings.find(x => x.id === id);
  if (DB.rooms.find(r => r.id === b.roomId)?.status !== 'vacant') return showToast('Room is not ready for check-in.', true);
  b.status = 'checked_in'; b.actualCheckIn = new Date().toISOString();
  DB.rooms.find(r => r.id === b.roomId).status = 'occupied';
  saveDB(DB); renderBookings(); renderRooms();
  bookingSuccess('Guest Checked In Successfully', `Room ${DB.rooms.find(r=>r.id===b.roomId)?.number||'—'} · Booking #${b.id}`);
}
function checkOut(id) {
  if(!can('bookings','edit') || DB.bookings.find(b=>b.id===id)?.status!=='checked_in')return;
  if(fbPending(id))return showToast('Complete or cancel open kitchen orders and review pending KOT documents before checkout.',true);
  const b = DB.bookings.find(x => x.id === id);
  b.status = 'checked_out'; b.actualCheckOut = new Date().toISOString();
  DB.rooms.find(r => r.id === b.roomId).status = 'cleaning';
  DB.rooms.find(r => r.id === b.roomId).cleaningUntil=Date.now()+3600000;
  saveDB(DB); renderBookings(); renderRooms(); renderBillingQueue();
  showToast('Checked out. Proceed to Billing.');
}
function cancelBooking(id) { DB.bookings.find(x => x.id === id).status = 'cancelled'; saveDB(DB); renderBookings(); showToast('Booking cancelled.'); }
// BOOKINGS: destructive actions use the shared centered confirmation.
async function deleteBooking(id) {
  if (!can('bookings','delete')) return showToast('No permission to delete bookings.',true);
  const org=DB_KEY, b=DB.bookings.find(x=>x.id===id);
  if(!b)return;
  const protectedRecord=()=>(fbData().orders.some(o=>o.bookingId===id)||fbData().uploads.some(u=>u.bookingId===id))||DB.bookings.find(x=>x.id===id)?.status==='checked_in'||DB.invoices.some(i=>i.bookingId===id)||DB.payments.some(p=>p.bookingId===id);
  if(protectedRecord())return showToast('Active stays or bookings with financial records cannot be deleted.',true);
  if(!await dashmizeDeleteConfirm('Delete booking?', 'This booking will be permanently removed. This action cannot be undone.'))return;
  if(DB_KEY!==org||!can('bookings','delete')||protectedRecord())return showToast('Booking changed. Please review again.',true);
  DB.bookings=DB.bookings.filter(x=>x.id!==id);bookingMarked.delete(id);
  saveDB(DB);renderBookings();renderBillingQueue();renderInvoiceList();showToast('Booking deleted.');
}
function exportBookingsCSV() {
  const query=(byId('bookingSearch')?.value||document.querySelector('#page-bookings .register-search')?.value||document.querySelector('#page-bookings .register-search input')?.value||'').trim().toLowerCase();
  const list=getFilteredBookingsForDisplay().filter(b=>dmUserFilterMatches("booking",b)).filter(b=>!bookingRegisterStatus.size||bookingRegisterStatus.has(b.status)).filter(b=>!query||[DB.guests.find(g=>g.id===b.guestId)?.name,DB.rooms.find(r=>r.id===b.roomId)?.number,b.source,b.status,b.checkIn,b.checkOut,dmBookingReference(b)].some(v=>String(v||'').toLowerCase().includes(query)));
  const headers = ['Booking ID','Guest','Room','Source','Source Booking ID','Check-in','Check-out','Status','Advance','Advance Mode'];
  const rows = list.map(b => { const g = DB.guests.find(x=>x.id===b.guestId), r = DB.rooms.find(x=>x.id===b.roomId);
    return [dmBookingReference(b),g?g.name:'', r?r.number:'', b.source, b.sourceBookingId||'', b.checkIn, b.checkOut, b.status, b.advanceAmount||0, b.advancePaymentMode||'']; });
  exportCSV('Bookings_Report', headers, rows);
}
