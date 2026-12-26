/* Guest profile controller. Documents are session-only synthetic preview files. */
let guestProfileId = null;
let guestProfileUrl = null;
const guestHiddenColumns = new Set();
function guestApplyColumns() {
  document.querySelectorAll('#page-guests table tr').forEach(row => {
    if(row.cells.length === 7) Array.from(row.cells).forEach((cell,i)=>cell.hidden=guestHiddenColumns.has(i));
  });
}
['Guest Name','Mobile','Location','ID','GSTIN','Registered','Actions'].forEach((name,i)=>{
  const label=document.createElement('label'); label.className='dm-guest-column-choice';
  const check=document.createElement('input'); check.type='checkbox';check.checked=true;check.disabled=i===0||i===6;
  check.onchange=()=>{if(check.checked)guestHiddenColumns.delete(i);else guestHiddenColumns.add(i);guestApplyColumns();};
  label.append(check,document.createTextNode(name));byId('guestColumns').append(label);
});
const guestRegisterRender=renderGuests;
renderGuests=function(){guestRegisterRender();guestApplyColumns();};
function guestOpenDetails(id) {
  if(!can('guests','view'))return;
  guestProfileId=id;guestProfileRender('profile');
  bootstrap.Offcanvas.getOrCreateInstance(byId('guestProfileDrawer')).show();
}
function guestProfileRender(tab) {
  const g=DB.guests.find(item=>item.id===guestProfileId);if(!g)return;
  if(guestProfileUrl){URL.revokeObjectURL(guestProfileUrl);guestProfileUrl=null;}
  byId('guestProfileHeading').innerHTML=`<div class="d-flex justify-content-between align-items-start"><div><h5>${safeText(g.name)}</h5><div class="text-muted">${safeText(g.mobile)}</div></div>${can('guests','edit')?'<button class="btn btn-outline-secondary btn-sm" onclick="guestProfileEdit()">Edit</button>':''}</div>`;
  Array.from(byId('guestProfileTabs').children).forEach((b,i)=>b.classList.toggle('active',['profile','documents','history'][i]===tab));
  const content=byId('guestProfileContent');
  const fields=[['Full name',g.name],['Mobile',g.mobile],['Address',g.address],['City',g.city],['District',g.district],['State',g.state],['ID type',g.idType],['ID number','•••• '+String(g.idNum||'').slice(-4)],['GSTIN',g.gstin||'Unregistered'],['Registered',g.createdAt?new Date(g.createdAt).toLocaleDateString('en-IN'):'—']];
  if(tab==='profile')content.innerHTML='<div class="guest-profile-grid">'+fields.map(([k,v])=>`<div><span>${k}</span>${safeText(v||'—')}</div>`).join('')+'</div><h6 class="mt-4">Uploaded Documents</h6><div id="guestProfileDocs"></div>';
  if(tab==='documents')content.innerHTML='<h6>Uploaded Documents</h6><div id="guestProfileDocs"></div>';
  if(tab==='history')content.innerHTML='<table><thead><tr><th>Room</th><th>Check-in</th><th>Check-out</th><th>Status</th></tr></thead><tbody>'+ (DB.bookings.filter(b=>b.guestId===g.id).map(b=>`<tr><td>${safeText(DB.rooms.find(r=>r.id===b.roomId)?.number||'—')}</td><td>${safeText(b.checkIn)}</td><td>${safeText(b.checkOut)}</td><td>${safeText(b.status)}</td></tr>`).join('')||'<tr><td colspan="4">No stays recorded.</td></tr>')+'</tbody></table>';
  const docs=byId('guestProfileDocs');if(!docs)return;
  // Merge identity and booking documents without hiding earlier uploads.
  const file=guestDemoDocs.get(DB_KEY+':'+g.id);
  const files=[...new Set([file,...(bookingGuestDocs.get(DB_KEY+':'+g.id)||[])].filter(Boolean))];
  if(!files.length){docs.textContent='No documents available.';return;}
  for(const f of files){
    const card=document.createElement('div');card.className='guest-file-card';
    card.innerHTML=`<i class="bi ${f.type==='application/pdf'?'bi-file-earmark-pdf':'bi-file-earmark-image'} fs-3 text-primary"></i><div class="flex-grow-1" style="min-width:0"><strong style="overflow-wrap:anywhere">${safeText(f.name)}</strong><small class="d-block text-muted">${(f.size/1024).toFixed(1)} KB</small></div>`;
    for(const action of ['View','Download']){const btn=document.createElement('button');btn.className='btn btn-sm btn-outline-secondary';btn.textContent=action;btn.onclick=()=>{const url=URL.createObjectURL(f);if(action==='View')window.open(url,'_blank','noopener');else{const a=document.createElement('a');a.href=url;a.download=f.name;a.click();}setTimeout(()=>URL.revokeObjectURL(url),60000);};card.append(btn);}docs.append(card);
  }

}
function guestProfileEdit(){const drawer=byId('guestProfileDrawer');const id=guestProfileId;drawer.addEventListener('hidden.bs.offcanvas',()=>{openEditGuestModal(id);bootstrap.Modal.getOrCreateInstance(byId('guestModal')).show();},{once:true});bootstrap.Offcanvas.getInstance(drawer).hide();}
byId('guestProfileDrawer').addEventListener('hidden.bs.offcanvas',()=>{if(guestProfileUrl)URL.revokeObjectURL(guestProfileUrl);guestProfileUrl=null;guestProfileId=null;});
if(currentUser)renderGuests();
