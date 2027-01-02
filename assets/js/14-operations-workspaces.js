/* ================= V3: ROOM MANAGEMENT ================= */
renderRooms = function () {
    byId('roomGrid').innerHTML = DB.rooms.map(room => `
        <article class="room-card ${safeText(room.status)}">
            <div class="d-flex justify-content-between"><b>${safeText(room.number)}</b><span class="status-badge ${safeText(room.status)}">${safeText(room.status)}</span></div>
            <div class="small text-muted">${safeText(room.type)} · Floor ${safeText(room.floor)}</div>
            <div class="d-flex justify-content-between align-items-center">${inr(room.rate)}</div>
            ${can('rooms','edit')?`<button class="btn btn-link" onclick="openStatusModal(${room.id})">Change status</button>`:''}
        </article>`).join('');
};
/* ================= V3: GST WORKSPACE ================= */
let gstWorkspace = false;
const v3ShowPage = showPage;
showPage = function (page) {
    gstWorkspace = false;
    byId('gstTabs').hidden = true;
    byId('reportHeading').textContent = 'Reports';
    for (const option of byId('rpt_category').options) option.hidden = ['gst','gstr2b'].includes(option.value);
    if (page==='reports' && ['gst','gstr2b'].includes(byId('rpt_category').value)) byId('rpt_category').value='revenue';
    v3ShowPage(page);
    if(page==='expenses' && can('expenses','view')) showExpTab('all');
};
openGST = function () {
    if (!g2bCan('view') || !can('reports','view')) return showToast('GST and reports access required.',true);
    showPage('reports'); gstWorkspace=true;
    byId('gstTabs').hidden=false; byId('reportHeading').textContent='GST';
    for (const option of byId('rpt_category').options) option.hidden=!['gst','gstr2b'].includes(option.value);
    selectGST('gstr2b');
};
function selectGST(category) { if(!gstWorkspace || !g2bCan('view'))return; byId('rpt_category').value=category; toggleReportViewOptions(); }
/* ================= V3: GUEST CREATION FROM BOOKINGS ================= */
let returnToBooking = false;
function renderPrimaryGuest() {
    const guest=DB.guests.find(g=>g.id===Number(byId('b_guest').value));
    byId('primaryGuestDetails').innerHTML=guest?`<div class="border rounded p-2"><b>Guest 1</b><br>${safeText(guest.name)}<br><span class="booking-mobile">${safeText(guest.mobile)}</span><br>${safeText(guest.city||'')} · ${safeText(guest.idType||'ID')} ${safeText(String(guest.idNum||'').slice(-4))}<br><button class="btn btn-sm btn-link" onclick="editPrimaryGuest()">Edit guest details / document</button></div>`:'Select or create a primary guest.';
}
function switchGuestModal(edit) {
    if(!can('guests',edit?'edit':'create'))return showToast('Guest permission required.',true);
    returnToBooking=true;
    const booking=byId('bookingModal');
    booking.addEventListener('hidden.bs.modal',()=>{if(edit)openEditGuestModal(Number(byId('b_guest').value));else{openCreateGuestModal();bootstrap.Modal.getOrCreateInstance(byId('guestModal')).show();}},{once:true});
    bootstrap.Modal.getInstance(booking).hide();
}
function addGuestFromBooking(){switchGuestModal(false);}
function editPrimaryGuest(){switchGuestModal(true);}
const v3ResetBooking=resetBookingForm, v3EditBooking=openEditBookingModal;
resetBookingForm=function(){v3ResetBooking();renderPrimaryGuest();};
openEditBookingModal=function(id){v3EditBooking(id);renderPrimaryGuest();};
const v3CreateGuest=openCreateGuestModal,v3EditGuest=openEditGuestModal;
openCreateGuestModal=function(){v3CreateGuest();byId('guestDocument').value='';};
openEditGuestModal=function(id){v3EditGuest(id);byId('guestDocument').value='';};
const v3SaveGuest=saveGuest;
saveGuest=function(){
    const before=DB.guests.length; const edit=Number(byId('g_edit_id').value); const file=byId('guestDocument').files[0];
    v3SaveGuest();
    if(DB.guests.length>before || (edit && !byId('guestModal').classList.contains('show'))){
        const guest=DB.guests.find(g=>g.id===edit)||DB.guests.at(-1);
        if(file && guest){guest.documentPending={name:file.name,status:'Secure upload pending'};saveDB(DB);}
        if(returnToBooking && guest) byId('b_guest').dataset.newGuest=guest.id;
    }
};
byId('guestModal').addEventListener('hidden.bs.modal',()=>{
    if(!returnToBooking)return;returnToBooking=false;
    const select=byId('b_guest'),id=select.dataset.newGuest||select.value;
    select.innerHTML=DB.guests.map(g=>`<option value="${g.id}">${safeText(g.name)} — ${safeText(g.mobile)}</option>`).join('');select.value=id;delete select.dataset.newGuest;renderPrimaryGuest();bootstrap.Modal.getOrCreateInstance(byId('bookingModal')).show();
});
/* ================= BOOKINGS: DOCUMENT REVIEW ================= */
let registerFiles = [], registerURL = null;
const bookingUploads = new Map(), bookingGuestDocs = new Map();
let bookingPdf = null, bookingPageNumber = 1, bookingZoom = 1, bookingRotation = 0, bookingRenderToken = 0;
const uploadKey = () => DB_KEY;
function uploadList(){if(!bookingUploads.has(uploadKey()))bookingUploads.set(uploadKey(),[]);return bookingUploads.get(uploadKey());}
let bookingBulkMode=false, bookingUploadPage=0, bookingUploadSize=50, bookingUploadTab="uploads";
function openBulkBooking(bulk=false){
  bookingBulkMode=bulk; bookingSelected.clear(); bookingStatusFilter.clear(); bookingUploadPage=0; bookingUploadTab="uploads";
  if(!can('bookings','create'))return;
  registerFiles=[];
  previewModal(bulk?'Split GRC / Register':'Booking Uploads', `<div class="booking-upload"><div class="d-flex gap-3 border-bottom mb-3"><button id="bookingUploadsTab" class="btn btn-link" onclick="bookingTab('uploads')">Booking Uploads</button><button id="bookingQueueTab" class="btn btn-link" onclick="bookingTab('queue')">Needs Review</button></div><div id="bookingUploadsPane"><label id="bookingDrop" class="booking-drop"><i class="bi bi-cloud-arrow-up fs-2"></i><strong>Upload GRC or guest register</strong><span>PDF, JPG, PNG or WEBP · Up to 20 bookings</span><input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onchange="bookingFiles(this.files)"></label><div class="d-flex gap-2 my-3"><input id="bookingUploadSearch" class="form-control form-control-sm" style="max-width:220px" placeholder="Search files..." oninput="bookingUploadPage=0;renderBookingUploads()"></div><div id="bookingUploadList"></div></div><div id="bookingReview" hidden><div class="booking-review-grid"><div><select id="bookingFileSelect" class="form-select" onchange="bookingPreview()"></select><div class="booking-toolbar"><button onclick="bookingPdfMove(-1)">‹</button><span id="bookingPdfPage">1 / 1</span><button onclick="bookingPdfMove(1)">›</button><button onclick="bookingTransform(-.15)">−</button><button onclick="bookingTransform(.15)">+</button><button onclick="bookingTransform(0)">↻</button></div><div id="bookingPreview"></div></div><div><h6>Review booking details</h6><p class="small text-muted" id="bookingExtractStatus"></p><div id="bulkRows"></div>${bulk?'<button class="btn btn-outline-primary mt-3" onclick="addBulkRow()">+ Add another row</button>':''}</div></div><div class="d-flex justify-content-end mt-3"><button class="btn-brand" onclick="commitBulkBookings()">Save bookings</button></div></div></div>`);
  renderBookingUploads();
}
// Booking document workspace: upload history, review queue and safe deletion.
let bookingStatusFilter=new Set(), bookingSelected=new Set();
function bookingTab(tab){
 bookingUploadTab=tab; bookingUploadPage=0; bookingSelected.clear(); bookingStatusFilter.clear();
 byId('bookingUploadsPane').hidden=tab==='review'; byId('bookingReview').hidden=tab!=='review';
 byId('bookingDrop').hidden=tab!=='uploads';
 byId('bookingUploadsTab').classList.toggle('active',tab==='uploads');
 byId('bookingQueueTab').classList.toggle('active',tab!=='uploads');
 if(tab!=='review')renderBookingUploads();
}
async function bookingDeleteFiles(indices){
 if(!can('bookings','delete'))return;
 const list=uploadList(), eligible=indices.filter(i=>list[i]&&list[i].status!=='Saved');
 if(!eligible.length||!await dashmizeDeleteConfirm('Delete documents?', `Delete ${eligible.length} unsaved document(s)?`))return;
 [...new Set(eligible)].sort((a,b)=>b-a).forEach(i=>list.splice(i,1));bookingSelected.clear();renderBookingUploads();
}
function bookingViewFile(i){const f=uploadList()[i]?.file;if(!f)return;const url=URL.createObjectURL(f);window.open(url,'_blank','noopener');setTimeout(()=>URL.revokeObjectURL(url),60000);}
function bookingFileMenu(button,i){
 document.querySelector('.booking-file-menu')?.remove();const menu=document.createElement('div');menu.className='booking-file-menu';
 const record=uploadList()[i];if(!record)return;
 const actions=[['View document',()=>bookingViewFile(i)],['Download',()=>bookingViewFile(i,true)]];
 if(record.status!=='Saved'&&bookingUploadTab==='queue')actions.push(['Review / retry',()=>reviewBookingUpload(i)]);
 if(bookingUploadTab==='queue'&&record.status!=='Saved'&&can('bookings','delete'))actions.push(['Delete',()=>bookingDeleteFiles([i])]);
 for(const [label,fn] of actions){const el=document.createElement('button');el.textContent=label;el.onclick=()=>{menu.remove();fn();};menu.append(el);}
 document.body.append(menu);const r=dmCompactAnchorRect(button);menu.style.left=Math.max(8,Math.min(r.right-170,dmCompactViewportWidth()-180))+'px';menu.style.top=Math.min(r.top,dmCompactViewportHeight()-menu.offsetHeight-8)+'px';menu.style.zIndex=2000;
 setTimeout(()=>document.addEventListener('click',()=>menu.remove(),{once:true}),0);
}
function renderBookingUploads(){
 const search=(byId('bookingUploadSearch')?.value||'').toLowerCase();
 const rows=uploadList().map((r,i)=>({...r,i})).filter(r=>(bookingUploadTab!=='queue'||r.status!=='Saved')&&r.file.name.toLowerCase().includes(search)&&(!bookingStatusFilter.size||bookingStatusFilter.has(r.status)));
 const size=bookingUploadSize;bookingUploadPage=Math.max(0,Math.min(bookingUploadPage,Math.ceil(rows.length/size)-1));const start=bookingUploadPage*size, visible=rows.slice(start,start+size), deletable=visible.filter(r=>bookingUploadTab==='queue'&&r.status!=='Saved'&&can('bookings','delete'));
 byId('bookingQueueTab').textContent=`Needs Review (${uploadList().filter(r=>r.status!=='Saved').length})`;
 byId('bookingUploadList').innerHTML=`<div class="mb-2">${bookingSelected.size?`<button class="btn btn-sm btn-outline-danger" onclick="bookingDeleteFiles([...bookingSelected])">Delete selected (${bookingSelected.size})</button>`:''}</div><div class="booking-file-table"><table><thead><tr><th><input type="checkbox" aria-label="Select unsaved files" ${deletable.length&&deletable.every(r=>bookingSelected.has(r.i))?'checked':''} ${!deletable.length?'disabled':''} onchange="[${deletable.map(r=>r.i)}].forEach(i=>this.checked?bookingSelected.add(i):bookingSelected.delete(i));renderBookingUploads()"></th><th>File</th><th>Size</th><th>Uploaded by</th><th>Uploaded at</th><th>Status <button class="booking-funnel" aria-label="Filter status" onclick="bookingFilterMenu(this,true)"><i class="bi bi-funnel"></i></button></th><th>Actions</th></tr></thead><tbody>${visible.map(r=>`<tr><td><input type="checkbox" aria-label="Select file" ${bookingSelected.has(r.i)?'checked':''} ${bookingUploadTab!=='queue'||r.status==='Saved'||!can('bookings','delete')?'disabled':''} onchange="this.checked?bookingSelected.add(${r.i}):bookingSelected.delete(${r.i});renderBookingUploads()"></td><td><button class="btn btn-link p-0 text-start" onclick="${bookingUploadTab==='queue'?'reviewBookingUpload':'bookingViewFile'}(${r.i})"><i class="bi bi-file-earmark-text"></i> ${safeText(r.file.name)}</button></td><td>${(r.file.size/1024).toFixed(1)} KB</td><td>${safeText(r.uploader||'—')}</td><td>${safeText(r.time)}</td><td>${safeText(r.status)}</td><td><button class="btn btn-sm btn-light" aria-label="File actions" onclick="bookingFileMenu(this,${r.i})">⋮</button></td></tr>`).join('')||'<tr><td colspan="7" class="text-center text-muted py-4">No documents found</td></tr>'}</tbody></table></div><div class="booking-file-footer"><label>Rows per page <select onchange="bookingUploadSize=+this.value;bookingUploadPage=0;renderBookingUploads()">${[50,100,300,500].map(n=>`<option ${n===size?'selected':''}>${n}</option>`).join('')}</select></label><span>${rows.length} records <button class="btn btn-light btn-sm" ${start===0?'disabled':''} onclick="bookingUploadPage--;renderBookingUploads()">‹</button> <button class="btn btn-light btn-sm" ${start+size>=rows.length?'disabled':''} onclick="bookingUploadPage++;renderBookingUploads()">›</button></span></div>`;
}
async function bookingFiles(files){
 const accepted=Array.from(files).filter(f=>['image/jpeg','image/png','image/webp','application/pdf'].includes(f.type)&&f.size<=20*1024*1024);
 if(!accepted.length)return showToast('Select a supported file under 20 MB.',true);
 const records=uploadList();for(const file of accepted)records.push({file,time:new Date().toLocaleString(),status:'Needs review',uploader:currentUser?.name||currentUser?.username||'—',bulk:bookingBulkMode});
 renderBookingUploads();
 const rejected=files.length-accepted.length;
 bookingSuccess('File Uploaded Successfully',accepted.map(f=>`${f.name} · ${(f.size/1024).toFixed(1)} KB`).join('\n')+(rejected?`\n${rejected} file(s) rejected`:''),{kind:'upload',actions:[{label:'View File',run:()=>bookingViewFile(records.indexOf(records.find(r=>r.file===accepted[0])))},{label:'Upload More',run:()=>{const input=byId('bookingDrop')?.querySelector('input');if(input){input.value='';input.click();}}}]});
}
async function reviewBookingUpload(i){
 const record=uploadList()[i];if(!record||record.status==='Saved')return;registerFiles=[record.file];bookingTab('review');byId('bookingFileSelect').innerHTML=`<option>${safeText(record.file.name)}</option>`;byId('bulkRows').replaceChildren();addBulkRow();bookingPreview();
 const target=byId('bulkRows'), status=byId('bookingExtractStatus');
 if(typeof window.dashmizeExtractBookings!=='function'){record.status='Extraction failed';status.textContent='Extraction unavailable. Review manually or retry.';return;}
 status.textContent='Extracting booking details…';
 try{const rows=await window.dashmizeExtractBookings(registerFiles);if(byId('bulkRows')!==target)return;if(!Array.isArray(rows)||!rows.length||rows.length>20)throw Error();target.replaceChildren();rows.forEach(addBulkRow);status.textContent='Review extracted details before saving';}catch(e){record.status='Extraction failed';if(byId('bulkRows')===target)status.textContent='Extraction failed. Review manually or retry.';}
}
async function bookingPreview(){
 const token=++bookingRenderToken;bookingPdf=null;bookingPageNumber=1;bookingZoom=1;bookingRotation=0;const f=registerFiles[0];if(!f)return;
 if(registerURL)URL.revokeObjectURL(registerURL);registerURL=URL.createObjectURL(f);const pane=byId('bookingPreview');pane.replaceChildren();
 if(f.type==='application/pdf'){try{const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';const pdf=await pdfjs.getDocument({data:await f.arrayBuffer()}).promise;if(token!==bookingRenderToken)return;bookingPdf=pdf;await bookingDraw();}catch(e){if(token===bookingRenderToken)pane.textContent='Unable to display PDF. Please retry.';}}
 else{const img=document.createElement('img');img.src=registerURL;img.alt='Document preview';pane.append(img);byId('bookingPdfPage').textContent='1 / 1';}
}
async function bookingDraw(){if(!bookingPdf)return;const token=++bookingRenderToken;const page=await bookingPdf.getPage(bookingPageNumber);const viewport=page.getViewport({scale:bookingZoom,rotation:(page.rotate+bookingRotation)%360});const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;if(token!==bookingRenderToken||!byId('bookingPreview'))return;byId('bookingPreview').replaceChildren(canvas);byId('bookingPdfPage').textContent=`${bookingPageNumber} / ${bookingPdf.numPages}`;}
function bookingPdfMove(delta){if(bookingPdf){bookingPageNumber=Math.max(1,Math.min(bookingPdf.numPages,bookingPageNumber+delta));bookingDraw();}}
function bookingTransform(delta){if(delta)bookingZoom=Math.max(.4,Math.min(3,bookingZoom+delta));else bookingRotation=(bookingRotation+90)%360;if(bookingPdf)bookingDraw();else{const img=byId('bookingPreview').querySelector('img');if(img)img.style.transform=`rotate(${bookingRotation}deg) scale(${bookingZoom})`;}}
function addBulkRow(data={}){
 const body=byId('bulkRows');if(body.children.length>=20)return showToast('Maximum 20 bookings.',true);const row=document.createElement('section');row.className='booking-review-card';
 const fields=[['name','Guest name','text'],['mobile','Mobile number','tel'],['idType','ID type','text'],['idNum','ID number (Aadhaar last 4 only)','text'],['address','Address','text'],['checkIn','Check-in','date'],['checkOut','Check-out','date'],['numGuests','No. of persons','number'],['package','Package / plan','text'],['rate','Room tariff per night (₹)','number']];
 row.innerHTML=`<div class="d-flex justify-content-between mb-3"><strong>Booking details</strong><button class="btn btn-sm btn-light" onclick="this.closest('section').remove()">Remove</button></div><div class="booking-fields"><label>Existing guest<select data-field="guestId" class="form-select" onchange="bookingSelectGuest(this)"><option value="">New guest</option>${DB.guests.map(g=>`<option value="${g.id}">${safeText(g.name)} · ${safeText(g.mobile)}</option>`).join('')}</select></label><label>Room <b>*</b><select data-field="roomId" class="form-select"><option value="">Select room</option>${DB.rooms.filter(r=>r.status!=='maintenance').map(r=>`<option value="${r.id}">${safeText(r.number)}</option>`).join('')}</select></label>${fields.map(([k,l,t])=>`<label>${l}<input data-field="${k}" type="${t}" class="form-control" ${t==='number'?'min="0" step="any"':''}></label>`).join('')}<label>CGST (₹)<output data-tax="cgst">0.00</output></label><label>SGST (₹)<output data-tax="sgst">0.00</output></label><label>Grand total (₹)<output class="booking-total">0.00</output></label></div>`;
 body.append(row);const normalized={...data,roomId:data.roomId||DB.rooms.find(r=>String(r.number)===String(data.roomNumber))?.id,idNum:data.idType==='Aadhaar'?String(data.idNum||data.idLast4||'').slice(-4):data.idNum||data.idLast4};row.querySelectorAll('[data-field]').forEach(el=>el.value=normalized[el.dataset.field]??({numGuests:1,package:'Room only'}[el.dataset.field]??''));row.querySelector('[data-field="roomId"]').addEventListener('change',e=>{row.querySelector('[data-field="rate"]').value=DB.rooms.find(r=>r.id===Number(e.target.value))?.rate||'';bookingTotal(row);});row.addEventListener('input',()=>bookingTotal(row));bookingTotal(row);
}
function bookingValues(row){return Object.fromEntries(Array.from(row.querySelectorAll('[data-field]'),el=>[el.dataset.field,el.value.trim()]));}
function bookingTax(r){const nights=Math.max(0,(Date.parse(r.checkOut)-Date.parse(r.checkIn))/86400000)||0;const rate=Number(r.rate)||0;const taxable=Math.round(nights*rate*100)/100;const gst=rate<=7500?.05:.18;const cgst=Math.round(taxable*gst/2*100)/100;return {taxable,cgst,sgst:cgst,total:Math.round((taxable+2*cgst)*100)/100};}
function bookingTotal(row){const t=bookingTax(bookingValues(row));row.querySelector('[data-tax="cgst"]').textContent=t.cgst.toFixed(2);row.querySelector('[data-tax="sgst"]').textContent=t.sgst.toFixed(2);row.querySelector('.booking-total').textContent=inr(t.total);}
function bookingSelectGuest(select){const g=DB.guests.find(x=>x.id===Number(select.value));if(!g)return;const row=select.closest('section');for(const k of ['name','mobile','address','idType','idNum'])row.querySelector(`[data-field="${k}"]`).value=k==='idNum'&&g.idType==='Aadhaar'?String(g[k]||'').slice(-4):g[k]||'';}
function commitBulkBookings(){
 if(!can('bookings','create'))return;const rows=Array.from(byId('bulkRows').children,bookingValues);if(!rows.length)return showToast('Add a booking first.',true);
 for(const [i,r] of rows.entries()){r.roomId=Number(r.roomId);r.guestId=Number(r.guestId);if(!r.name||!/^\d{10}$/.test(r.mobile)||!r.checkIn||!r.checkOut||r.checkOut<=r.checkIn||!Number.isInteger(Number(r.numGuests))||Number(r.numGuests)<1||!Number.isFinite(Number(r.rate))||Number(r.rate)<=0||!DB.rooms.some(x=>x.id===r.roomId&&x.status!=='maintenance')||!isRoomAvailable(r.roomId,r.checkIn,r.checkOut)||rows.slice(0,i).some(x=>x.roomId===r.roomId&&x.checkIn<r.checkOut&&x.checkOut>r.checkIn)||(!r.guestId&&!can('guests','create'))||(r.guestId&&!DB.guests.some(g=>g.id===r.guestId)))return showToast(`Booking ${i+1}: check details and room availability. Nothing saved.`,true);}
 const snapshot=JSON.stringify(DB), links=[];try{for(const r of rows){let guest=DB.guests.find(g=>g.id===r.guestId);if(!guest){guest={id:DB.nextId.guest++,name:r.name,mobile:r.mobile,address:r.address,idType:r.idType,idNum:r.idType.toLowerCase()==='aadhaar'?r.idNum.slice(-4):r.idNum,createdAt:new Date().toISOString()};DB.guests.push(guest);}const id=DB.nextId.booking++;DB.bookings.push({id,guestId:guest.id,roomId:r.roomId,checkIn:r.checkIn,checkOut:r.checkOut,numGuests:Number(r.numGuests),package:r.package,source:'Walk-in',sourceBookingId:'',additionalGuests:[],gstApplicable:true,rate:Number(r.rate),status:'confirmed',advanceAmount:0,actualCheckIn:null,actualCheckOut:null,registerAmounts:bookingTax(r)});links.push(guest.id);}saveDB(DB);}catch(e){Object.assign(DB,JSON.parse(snapshot));return showToast('Unable to save bookings.',true);}
 // Only individual GRCs may be linked; multi-guest registers require guest-specific redacted extracts.
 if(rows.length===1){const record=uploadList().find(r=>registerFiles.includes(r.file));if(record&&!record.bulk){const key=DB_KEY+':'+links[0];const docs=bookingGuestDocs.get(key)||[];if(!docs.includes(record.file))docs.push(record.file);bookingGuestDocs.set(key,docs);}}

 for(const record of uploadList())if(registerFiles.includes(record.file))record.status='Saved';renderBookings();renderGuests();bootstrap.Modal.getInstance(byId('v2Modal')).hide();bookingSuccess('Document Saved Successfully',`${rows.length} booking(s) created · ${registerFiles.map(f=>f.name).join(', ')}`,{kind:'document',actions:[{label:'View Bookings',run:()=>showPage('bookings')}]});
}
// BOOKINGS — shared success dialog, independent of booking persistence.
function bookingSuccess(title, detail, options = {}) {
  const dialog = byId('dmSuccessDialog');
  const kind = options.kind || (/checked in/i.test(title) ? 'checkin' : /upload/i.test(title) ? 'upload' : 'booking');
  const icons = {checkin:'check-lg', upload:'cloud-arrow-up', document:'file-earmark-check', booking:'calendar2-check'};
  dialog.dataset.kind = kind;
  byId('dmSuccessIcon').className = 'bi bi-' + icons[kind];
  byId('dmSuccessTitle').textContent = title + '!';
  byId('dmSuccessSubtitle').textContent = options.subtitle || ({checkin:'The guest has been checked in.',upload:'Your documents are ready for review.',document:'Booking details and document review have been saved.',booking:'Your booking records have been updated.'}[kind]);
  byId('dmSuccessDetail').textContent = detail;
  const actions = byId('dmSuccessActions'); actions.replaceChildren();
  for (const action of options.actions || []) {
    const button = document.createElement('button'); button.type='button'; button.className='dm-success-secondary'; button.textContent=action.label;
    button.onclick=()=>{dialog.close();action.run();}; actions.append(button);
  }
  const done=document.createElement('button');done.type='button';done.className='dm-success-primary';done.textContent='✓  Done';done.onclick=()=>dialog.close();actions.append(done);
  if(!dialog.open) dialog.showModal();
  done.focus();
}
function bookingSuccessView(id) {
  showPage('bookings');
  const booking=DB.bookings.find(b=>b.id===id);
  if(booking && can('bookings','edit')) openEditBookingModal(id);
}

/* ================= BOOKINGS: ONLINE CHANNELS ================= */
// OTA — channel identity, reservation register and export
const bookingChannelLogos = {"Booking.com": "assets/img/channel-booking.png", "Agoda": "assets/img/channel-agoda.png", "OYO": "assets/img/channel-oyo.png", "MakeMyTrip": "assets/img/channel-makemytrip.png"};
function onlineRows(){return DB.bookings.filter(b=>Object.keys(bookingChannelLogos).some(c=>c.toLowerCase()===String(b.source).toLowerCase()));}
function onlineCells(b){const m=bookingMoney(b);return [b.source,b.sourceBookingId||'—',DB.guests.find(g=>g.id===b.guestId)?.name,DB.guests.find(g=>g.id===b.guestId)?.mobile,DB.rooms.find(r=>r.id===b.roomId)?.number,b.checkIn,b.checkOut,b.numGuests,m.amount,m.gst,bookingStatusLabel(b.status)];}
function exportOnlineBookings(){if(!can('bookings','export'))return showToast('Export permission required.',true);exportCSV('Online_Bookings',['Channel','Reservation ID','Guest','Mobile','Room','Arrival','Departure','Guests','Amount excl GST','GST','Status'],onlineRows().map(onlineCells));}
function openChannels(){if(!can('bookings','view'))return;const rows=onlineRows();previewModal('Online Bookings',`<div class="booking-channel-grid">${Object.entries(bookingChannelLogos).map(([c,logo])=>`<div class="booking-channel"><img class="ota-logo" src="${logo}" alt="${c}"><small>${rows.filter(b=>String(b.source).toLowerCase()===c.toLowerCase()).length} reservations</small><span>Not connected</span></div>`).join('')}</div>${otaInboxMarkup()}<div class="d-flex align-items-center justify-content-between mt-3 mb-2"><h6 class="mb-0">Reservation history</h6>${can('bookings','export')?'<button class="btn btn-sm btn-outline-secondary" onclick="exportOnlineBookings()"><i class="bi bi-download"></i> Export</button>':''}</div><div class="booking-file-table"><table><thead><tr>${['Channel','Reservation ID','Guest','Mobile','Room','Arrival','Departure','Guests','Amount (excl. GST)','GST','Status'].map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${rows.map(b=>`<tr>${onlineCells(b).map((v,i)=>`<td>${safeText(i===8||i===9?inr(v):v??'—')}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="11">No online reservations yet</td></tr>'}</tbody></table></div>`);}
// OTA INBOX — property-scoped incoming reservation review and acceptance.
function otaPending(){return (DB.otaInbox||[]).filter(e=>!DB.bookings.some(b=>b.source===e.source&&b.sourceBookingId===e.id));}
function otaInboxMarkup(){return `<h6 class="mt-3">Incoming reservations</h6><div class="booking-file-table ota-inbox"><table><thead><tr><th>Channel</th><th>Reservation ID</th><th>Guest</th><th>Arrival</th><th>Departure</th><th>Actions</th></tr></thead><tbody>${otaPending().map((e,i)=>`<tr><td>${safeText(e.source)}</td><td>${safeText(e.id)}</td><td>${safeText(e.guestName||'—')}</td><td>${safeText(e.checkIn||'—')}</td><td>${safeText(e.checkOut||'—')}</td><td><button class="btn btn-sm btn-outline-primary" onclick="otaReview(${i})">Add booking</button></td></tr>`).join('')||'<tr><td colspan="6" class="text-muted">No incoming reservations</td></tr>'}</tbody></table></div>`;}
function otaReview(i){if(!can('bookings','create'))return showToast('Permission denied.',true);const e=otaPending()[i];if(!e)return;const key=DB_KEY;const modal=byId('v2Modal');modal.addEventListener('hidden.bs.modal',()=>{if(key!==DB_KEY)return;resetBookingForm();byId('b_source').value=e.source;toggleSourceBookingId();byId('b_sourceBookingId').value=e.id;byId('b_checkin').value=e.checkIn||'';byId('b_checkout').value=e.checkOut||'';byId('b_numguests').value=e.numGuests||1;const guest=DB.guests.find(g=>e.mobile&&String(g.mobile)===String(e.mobile)&&String(g.name).trim().toLowerCase()===String(e.guestName||'').trim().toLowerCase());byId('b_guest').value=guest?String(guest.id):'';renderPrimaryGuest();bootstrap.Modal.getOrCreateInstance(byId('bookingModal')).show();if(!guest)showToast('Register or select the matching guest before confirming.');},{once:true});bootstrap.Modal.getOrCreateInstance(modal).hide();}
function openOTASettings(){if(currentUser?.role!=='Owner')return showToast('Owner access required.',true);bootstrap.Modal.getInstance(byId('adminModal'))?.hide();setTimeout(()=>previewModal('Online Booking Integrations',Object.entries(bookingChannelLogos).map(([c,logo],i)=>`<div class="booking-channel d-flex align-items-center gap-3"><img class="ota-logo" src="${logo}" alt="${c}"><div class="flex-grow-1"><label>Property ID</label><input class="form-control" id="otaProperty${i}" value="${safeText(DB.otaSettings?.[c]?.propertyId||'')}" placeholder="Enter property ID"></div><span>Not connected</span><button class="btn btn-sm btn-outline-secondary" onclick="saveOTAProperty(${i})">Save mapping</button></div>`).join('')),350);}
function saveOTAProperty(i){if(currentUser?.role!=='Owner')return;const c=Object.keys(bookingChannelLogos)[i];const value=byId('otaProperty'+i).value.trim();if(!value)return showToast('Enter property ID.',true);DB.otaSettings=DB.otaSettings||{};DB.otaSettings[c]={propertyId:value};saveDB(DB);showToast('Property mapping saved.');}

// Call only from an authenticated, property-scoped reservation integration.
function receiveOnlineBookingNotice(event){if(!event?.id||!event.source||!currentUser||event.type!=='new_booking'||String(event.propertyKey)!==String(DB_KEY))return;if(!Object.hasOwn(bookingChannelLogos,event.source))return;const id=String(event.id);DB.otaInbox ||= [];if(!DB.otaInbox.some(e=>e.id===id&&e.source===event.source)){DB.otaInbox.push({id,source:event.source,guestName:String(event.guestName||''),mobile:String(event.mobile||''),checkIn:String(event.checkIn||''),checkOut:String(event.checkOut||''),numGuests:Math.max(1,Number(event.numGuests)||1)});saveDB(DB);}const rows=dmNotices();if(rows.some(n=>n.id===id&&n.source===event.source))return;rows.unshift({id,title:event.title||'New reservation received',source:event.source,at:new Date().toISOString(),read:false});dmNoticeSave(rows.slice(0,100));if(localStorage.getItem('dm_sound')==='yes')dmSoundPlay();}
/* ================= V3: EXPENSE UPLOAD REGISTER ================= */
let uploadRecords=[];
const v3QueueBills=queueBills;
queueBills=function(files){v3QueueBills(files);for(const file of billQueue)uploadRecords.push({file,time:new Date(),status:'Needs manual review'});renderUploadHistory();};
function renderUploadHistory(){byId('uploadHistory').innerHTML=uploadRecords.map((r,i)=>`<tr><td>${safeText(r.file.name)}</td><td>${(r.file.size/1024).toFixed(1)} KB</td><td>${safeText(r.time.toLocaleString())}</td><td>${r.status}</td><td><button class="btn btn-sm btn-outline-primary" onclick="reviewUpload(${i})">Review</button> <button class="btn btn-sm btn-outline-danger" onclick="uploadRecords.splice(${i},1);renderUploadHistory()">Remove</button></td></tr>`).join('')||'<tr><td colspan="5">No uploads in this session.</td></tr>';}
function reviewUpload(i){billQueue=[uploadRecords[i].file];billIndex=0;previewModal('Review bill','');reviewBill();}
const v3ExpTab=showExpTab;
showExpTab=function(tab){v3ExpTab(tab);if(tab==='uploads')renderUploadHistory();};
/* ================= V3: SHARED REGISTER SEARCH AND ACTIONS ================= */
function filterRegister(input,bodyId){const query=input.value.toLowerCase();for(const row of byId(bodyId).rows)row.hidden=!row.textContent.toLowerCase().includes(query);}
for(const id of ['bookingTableBody','allExpensesBody','pendingApprovalBody']){
    const body=byId(id);if(!body)continue;const table=body.closest('table');const panel=table.parentElement;
    panel.insertAdjacentHTML('beforebegin',`<input class="form-control register-search" placeholder="Search records…" oninput="filterRegister(this,'${id}')">`);
    const header=table.querySelector('thead th:last-child');if(header&&!header.textContent.trim())header.textContent='Actions';
}
function enhanceRegisterActions(bodyId){
    for(const row of byId(bodyId).rows){const cell=row.cells[row.cells.length-1];if(!cell||cell.querySelector('.dropdown'))continue;const buttons=Array.from(cell.querySelectorAll('button'));if(!buttons.length)continue;
        const wrapper=document.createElement('div');wrapper.className='dropdown v3-actions';wrapper.innerHTML='<button class="btn btn-sm btn-light" data-bs-toggle="dropdown" aria-label="Actions">⋮</button><div class="dropdown-menu dropdown-menu-end"></div>';
        for(const button of buttons){const icon=button.querySelector('i');const name=button.textContent.trim()||(icon?.classList.contains('bi-pencil')?'Edit':icon?.classList.contains('bi-trash')?'Delete':'View');button.textContent=name;button.className='dropdown-item'+(name==='Delete'?' text-danger':'');wrapper.lastElementChild.append(button);}cell.replaceChildren(wrapper);
    }
}
const v3RenderBookings=renderBookings,v3RenderGuests=renderGuests,v3RenderExpenses=renderAllExpenses;
renderBookings=function(){v3RenderBookings();enhanceRegisterActions('bookingTableBody');};
renderGuests=function(){v3RenderGuests();enhanceRegisterActions('guestTableBody');};
renderAllExpenses=function(){v3RenderExpenses();enhanceRegisterActions('allExpensesBody');};
if(currentUser){renderRooms();renderBookings();renderGuests();}
