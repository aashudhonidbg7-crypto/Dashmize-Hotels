/* F&B 01 — data model, permissions and folio. Records are scoped to the active hotel. */
const fbViews = {orders:'All Orders', kitchen:'Kitchen Orders (KOT)', review:'Needs Review', uploads:'KOT Uploads', menu:'Menu Master'};
const fbNext = {new:'preparing', preparing:'ready', ready:'served'};
let fbView='orders', fbPage=0, fbSize=10, fbQuery='', fbDraft=[], fbUploadId=null, fbFilterBooking=null;
const fbSelected = new Set();

function fbData(){
  const data=DB.fnb ||= {menu:[],orders:[],uploads:[]};
  data.menu ||= []; data.orders ||= []; data.uploads ||= [];
  // Migrate earlier KOTs whose original uploaded file was only linked to the order.
  for(const u of data.uploads){
    const order=data.orders.find(o=>o.uploadId===u.id);
    if(order){u.bookingId ||= order.bookingId;u.orderId ||= order.id;u.guestId ||= DB.bookings.find(b=>b.id===order.bookingId)?.guestId;}
    if(u.status==='processing')u.status='failed';
  }
  return data;
}
function fbRound(n){return Math.round((Number(n)+Number.EPSILON)*100)/100;}
function fbTotals(lines){
  return lines.reduce((a,l)=>({amount:fbRound(a.amount+Number(l.amount||0)),gst:fbRound(a.gst+Number(l.gst||0))}),{amount:0,gst:0});
}
function fbBillItems(id){
  if(id==null)return [];
  return fbData().orders.filter(o=>o.bookingId===id&&o.status==='served').flatMap(o=>o.lines.map(l=>({...l,item:l.name+' × '+l.qty+' ('+fbNumber(o)+')',note:l.remarks||'',kotId:o.id})));
}
function fbPending(id){
  const d=fbData();
  return d.orders.some(o=>o.bookingId===id&&Object.hasOwn(fbNext,o.status)) ||
    d.uploads.some(u=>u.bookingId===id&&['review','failed','processing'].includes(u.status));
}
function fbGuest(b){return DB.guests.find(g=>g.id===b?.guestId)?.name||'—';}
function fbRoom(b){return DB.rooms.find(r=>r.id===b?.roomId)?.number||'—';}
function fbBooking(id){return DB.bookings.find(b=>String(b.id)===String(id));}
function fbNumber(o){return o.number||'KOT-'+o.id.slice(-6).toUpperCase();}
function fbDate(value){return new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});}
function fbPersist(){try{saveDB(DB);return true;}catch(e){showToast('Unable to save. Check available browser storage.',true);return false;}}
function fbStatus(s){return ({new:'New',preparing:'Preparing',ready:'Ready',served:'Served',cancelled:'Cancelled',review:'Needs review',failed:'Extraction failed',saved:'Saved',processing:'Processing',archived:'Record only'})[s]||s;}
function fbBadge(s){return `<span class="fb-pill ${safeText(s)}">${safeText(fbStatus(s))}</span>`;}
function fbClose(){bootstrap.Modal.getInstance(byId('v2Modal'))?.hide();}
function fbAfterClose(fn){const el=byId('v2Modal');if(!el.classList.contains('show'))return fn();el.addEventListener('hidden.bs.modal',fn,{once:true});fbClose();}
function fbRefresh(){
  if(can('fnb','view'))fbRender();
  renderRooms();renderBookings();renderBillingQueue();
}
function fbTab(v,bookingId=null){
  if(!can('fnb','view')||!fbViews[v])return;
  fbView=v;fbPage=0;fbQuery='';fbFilterBooking=bookingId;fbSelected.clear();
  if(!byId('page-fnb').classList.contains('active'))showPage('fnb');else fbRender();
}
function fbBookingOptions(selected,activeOnly=true){
  return '<option value="">Select room / booking</option>'+DB.bookings.filter(b=>activeOnly?b.status==='checked_in'&&!DB.invoices.some(i=>i.bookingId===b.id):['checked_in','checked_out'].includes(b.status)).map(b=>
    `<option value="${b.id}" ${String(b.id)===String(selected)?'selected':''}>Room ${safeText(fbRoom(b))} · ${safeText(fbGuest(b))} · Booking #${b.id} ${b.status==='checked_out'?'(checked out)':''}</option>`).join('');
}

/* F&B 02 — workspace, sticky tables and bulk selection */
function fbRender(){
  if(!can('fnb','view'))return;
  const d=fbData(), t=fbTotals(d.orders.filter(o=>o.status==='served').flatMap(o=>o.lines));
  const stats=[['Total Orders',d.orders.length,'cart3','blue'],['Open KOTs',d.orders.filter(o=>Object.hasOwn(fbNext,o.status)).length,'bell','green'],['Served Value',inr(t.amount+t.gst),'currency-rupee','orange'],['Needs Review',d.uploads.filter(u=>['review','failed'].includes(u.status)).length,'file-earmark-check','purple']];
  byId('fbStats').hidden=true;byId('fbStats').innerHTML=stats.map(([k,v,icon,c])=>`<div class="fb-stat ${c}"><i class="bi bi-${icon}"></i><div><small>${k}</small><strong>${v}</strong></div></div>`).join('');
  byId('fbTabs').innerHTML=Object.entries(fbViews).map(([k,v])=>`<button class="${fbView===k?'active':''}" onclick="fbTab('${k}')">${v}</button>`).join('');
  const root=byId('fbContent');
  byId('fbAddOrder').hidden=!can('fnb','create')||!['orders','kitchen'].includes(fbView);byId('fbUploadTop').hidden=!can('fnb','create')||fbView==='menu';
  if(fbView==='kitchen'){
    const orders=d.orders.filter(o=>Object.hasOwn(fbNext,o.status));
    root.innerHTML='<div class="fb-grid">'+orders.map(o=>`<article class="fb-kot"><div class="d-flex justify-content-between align-items-start"><h5>${safeText(fbNumber(o))}</h5>${fbBadge(o.status)}</div><p class="small text-muted">Room ${safeText(o.room||fbRoom(fbBooking(o.bookingId)))} · ${safeText(o.guest||fbGuest(fbBooking(o.bookingId)))}</p><hr>${o.lines.map(l=>`<div class="d-flex justify-content-between mb-2"><span>${safeText(l.name)} <small class="text-muted">${safeText(l.remarks||'')}</small></span><b>× ${l.qty}</b></div>`).join('')}<hr><div class="d-flex gap-2 align-items-center"><button class="btn btn-sm btn-outline-secondary" onclick="fbTicket('${o.id}')">View KOT</button>${can('fnb','edit')?`<button class="btn btn-sm btn-outline-primary" onclick="fbMove('${o.id}','${fbNext[o.status]}')">${fbMoveLabel(fbNext[o.status])}</button>`:''}</div></article>`).join('')+'</div>';
    if(!orders.length)root.innerHTML='<div class="border rounded p-5 text-center text-muted">No open kitchen orders.</div>';
    return;
  }
  let heads=[],records=[];
  const bulk=['orders','menu'].includes(fbView);
  if(fbView==='orders'){
    heads=['KOT No.','Resource','Guest','Created','Amount','GST','Total','Status','Action'];
    records=d.orders.slice().reverse().filter(o=>!fbFilterBooking||o.bookingId===fbFilterBooking).map(o=>{
      const b=fbBooking(o.bookingId),t=fbTotals(o.lines);
      return {id:o.id,search:[fbNumber(o),o.room||fbRoom(b),o.guest||fbGuest(b),fbStatus(o.status),...o.lines.map(l=>l.name)].join(' '),
        cells:[`<button class="btn btn-link p-0 dm-kot-number" onclick="fbTicket('${o.id}')">${safeText(fbNumber(o))}</button>`,safeText(o.room||fbRoom(b)),safeText(o.guest||fbGuest(b)),safeText(fbDate(o.time)),inr(t.amount),inr(t.gst),inr(t.amount+t.gst),fbBadge(o.status),fbDots(o.id)]};
    });
  }else if(fbView==='menu'){
    heads=['Item',`Category ${can('fnb','edit')?'<button class="btn btn-sm p-0 ms-2" aria-label="Manage categories" onclick="fbCategoryPopup(this,false)">⋮</button>':''}`,`Unit ${can('fnb','edit')||can('fnb','create')?'<button class="btn btn-sm p-0 ms-2" aria-label="Manage units" onclick="dmUnitPopup(this)">⋮</button>':''}`,'Rate','GST %','Action'];
    records=d.menu.map(m=>({id:m.id,search:[m.name,m.category,m.unit,m.rate,m.tax].join(' '),cells:[safeText(m.name),safeText(m.category),safeText(m.unit),inr(m.rate),dmFoodRate()===null?'Not configured':safeText(dmFoodRate())+'%',fbDots(m.id)]}));
  }else{
    heads=['File','Booking / resource','Guest','Uploaded by','Uploaded at','Status','Action'];
    records=d.uploads.filter(u=>fbView==='uploads'||['review','failed'].includes(u.status)).slice().reverse().map(u=>{
      const b=fbBooking(u.bookingId);
      return {id:u.id,search:[u.name,fbRoom(b),fbGuest(b),u.by,fbStatus(u.status)].join(' '),cells:[`<button class="btn btn-link p-0" onclick="${['review','failed'].includes(u.status)&&can('fnb','create')?'fbReview':'fbFile'}('${u.id}')"><i class="bi bi-file-earmark-text me-1"></i>${safeText(u.name)}</button>`,u.reservationId?safeText(u.room):b?`#${b.id} · ${safeText(fbRoom(b))}`:'Unlinked',safeText(u.guest||fbGuest(b)),safeText(u.by),safeText(fbDate(u.time)),fbBadge(u.status),(['review','failed'].includes(u.status)&&can('fnb','create')?`<button class="btn btn-sm btn-outline-primary me-1" onclick="fbReview('${u.id}')">Review</button>`:'')+fbDots(u.id)]};
    });
  }
  records=records.filter(r=>r.search.toLowerCase().includes(fbQuery.toLowerCase()));
  fbPage=Math.min(fbPage,Math.max(0,Math.ceil(records.length/fbSize)-1));
  const page=records.slice(fbPage*fbSize,(fbPage+1)*fbSize);
  const selectable=bulk&&can('fnb','edit');
  const checked=page.length&&page.every(r=>fbSelected.has(r.id));
  root.innerHTML=`<div class="fb-toolbar"><div class="fb-tools"><input class="form-control form-control-sm" style="width:195px" placeholder="Search..." id="fbSearch" value="${safeText(fbQuery)}" oninput="fbQuery=this.value;fbPage=0;fbSelected.clear();fbRender();byId('fbSearch').focus();byId('fbSearch').setSelectionRange(fbQuery.length,fbQuery.length)">${fbFilterBooking?`<button class="btn btn-sm btn-outline-secondary" onclick="fbTab('orders')">Booking #${fbFilterBooking} ×</button>`:''}</div><div class="fb-tools">${selectable&&fbSelected.size?`<span class="small text-muted">${fbSelected.size} selected</span><button class="btn btn-sm btn-outline-primary" onclick="fbBulkMenu(this)">Actions <i class="bi bi-chevron-down"></i></button><button class="btn btn-sm btn-link" onclick="fbSelected.clear();fbRender()">Clear</button>`:''}${fbView==='menu'&&can('fnb','create')?'<div class="btn-group"><button class="btn btn-sm btn-primary" onclick="fbMenu()">+ Add Item</button><button aria-label="Add bulk items" class="btn btn-sm btn-primary dropdown-toggle dropdown-toggle-split" onclick="bookingPopup(this,[[\'Add bulk items\',fbBulkEditor]])"></button></div>':''}</div></div>
  <div class="fb-table"><table><thead><tr>${bulk?`<th><input type="checkbox" aria-label="Select page" ${checked?'checked':''} ${!selectable||!page.length?'disabled':''} onchange="fbSelectPage(this.checked)"></th>`:''}${heads.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${page.map(r=>`<tr>${bulk?`<td><input type="checkbox" aria-label="Select record" ${fbSelected.has(r.id)?'checked':''} ${selectable?'':'disabled'} onchange="fbSelect('${r.id}',this.checked)"></td>`:''}${r.cells.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${heads.length+Number(bulk)}" class="text-center text-muted py-4">No records found.</td></tr>`}</tbody></table></div>
  <div class="fb-footer"><label>Rows per page <select onchange="fbSize=+this.value;fbPage=0;fbRender()">${[10,25,50,100].map(n=>`<option ${n===fbSize?'selected':''}>${n}</option>`).join('')}</select></label><div>${records.length?fbPage*fbSize+1:0}–${Math.min(records.length,(fbPage+1)*fbSize)} of ${records.length} <button class="btn btn-sm" aria-label="First page" ${fbPage===0?'disabled':''} onclick="fbPage=0;fbRender()">«</button><button class="btn btn-sm" aria-label="Previous page" ${fbPage===0?'disabled':''} onclick="fbPage--;fbRender()">‹</button><button class="btn btn-sm" aria-label="Next page" ${(fbPage+1)*fbSize>=records.length?'disabled':''} onclick="fbPage++;fbRender()">›</button><button class="btn btn-sm" aria-label="Last page" ${(fbPage+1)*fbSize>=records.length?'disabled':''} onclick="fbPage=${Math.max(0,Math.ceil(records.length/fbSize)-1)};fbRender()">»</button></div></div>`;
  root.dataset.pageIds=JSON.stringify(page.map(r=>r.id));
}
function fbDots(id){return `<button type="button" class="fb-dots" aria-label="More actions" onclick="fbRowMenu(this,'${id}')"><i class="bi bi-three-dots-vertical"></i></button>`;}
function fbSelect(id,v){v?fbSelected.add(id):fbSelected.delete(id);fbRender();}
function fbSelectPage(v){JSON.parse(byId('fbContent').dataset.pageIds||'[]').forEach(id=>v?fbSelected.add(id):fbSelected.delete(id));fbRender();}
function fbRowMenu(button,id){
  const d=fbData(),items=[];
  if(fbView==='orders'){
    const o=d.orders.find(o=>o.id===id);if(!o)return;
    items.push(['View KOT',()=>fbTicket(id)],['Print KOT',()=>fbPrint(id)]);
    if(can('fnb','edit')&&fbNext[o.status])items.push([fbMoveLabel(fbNext[o.status]),()=>fbMove(id,fbNext[o.status])],['Cancel order',()=>fbBulkMove([id],'cancelled')]);
  }else if(fbView==='menu'){
    if(can('fnb','edit'))items.push(['Edit item',()=>fbMenu(id)],['Delete item',()=>fbDeleteMenu([id])]);
  }else{
    const u=d.uploads.find(u=>u.id===id);if(!u)return;
    items.push(['View document',()=>fbFile(id)],['Download',()=>fbDownload(id)]);
    if(can('fnb','create')&&['review','failed'].includes(u.status))items.push(['Review',()=>fbReview(id)]);
  }
  if(items.length)bookingPopup(button,items);
}
function fbBulkMenu(button){
  const ids=[...fbSelected];
  if(fbView==='menu')bookingPopup(button,[['Delete selected',()=>fbDeleteMenu(ids)],['Export selected',()=>fbExportMenu(ids)]]);
  else bookingPopup(button,[['Start preparation',()=>fbBulkMove(ids,'preparing')],['Mark ready',()=>fbBulkMove(ids,'ready')],['Mark served',()=>fbBulkMove(ids,'served')],['Cancel orders',()=>fbBulkMove(ids,'cancelled')],['Export selected',()=>fbExportOrders(ids)]]);
}
function fbExportMenu(ids){exportCSV('Menu_Master',['Item','Category','Unit','Rate','GST %'],fbData().menu.filter(m=>ids.includes(m.id)).map(m=>[m.name,m.category,m.unit,m.rate,m.tax]));}
function fbExportOrders(ids){exportCSV('Food_Beverage_Orders',['KOT','Booking','Room','Guest','Amount','GST','Total','Status'],fbData().orders.filter(o=>ids.includes(o.id)).map(o=>{const t=fbTotals(o.lines);return [fbNumber(o),o.bookingId,o.room||fbRoom(fbBooking(o.bookingId)),o.guest||fbGuest(fbBooking(o.bookingId)),t.amount,t.gst,fbRound(t.amount+t.gst),fbStatus(o.status)];}));}

/* F&B 03 — menu master, single and bulk entry */
function fbMenu(id){
  if(!can('fnb',id?'edit':'create'))return;
  const m=fbData().menu.find(x=>x.id===id)||{};
  const fields=[['Item name','name','text'],['Category','category','select'],['Unit','unit','select'],['Rate excl. GST (₹)','rate','number'],['GST rate (%)','tax','number']];
  previewModal(id?'Edit Item':'Add Item',`<form onsubmit="event.preventDefault();fbSaveMenu('${id||''}')"><div class="row g-3">${fields.map(([l,k,t])=>`<label class="col-md-6">${l} <span class="required-star">*</span>${k==='category'?`<div class="d-flex gap-2"><select required class="form-select" id="fbm_category">${fbCategoryOptions(m.category)}</select><button type="button" class="btn btn-outline-secondary" aria-label="Category actions" onclick="fbCategoryPopup(this,true)">⋮</button></div>`:k==='unit'?`<div class="d-flex gap-2"><select required class="form-select" id="fbm_unit">${dmUnitOptions(m.unit||'pcs')}</select><button type="button" class="btn btn-outline-secondary" aria-label="Unit actions" onclick="dmUnitPopup(this)">⋮</button></div>`:`<input required class="form-control" id="fbm_${k}" type="${t}" ${t==='number'?'min="0" step="0.01"':''} ${k==='tax'?'max="100" readonly':''} value="${safeText(k==='tax'?dmFoodRate()??'':m[k]??'')}">`}</label>`).join('')}</div>${dmFoodTaxNotice()}<button class="btn btn-primary mt-3">Save Item</button></form>`);
}
function fbValidMenu(m){return m.name&&fbCategories().includes(m.category)&&m.unit&&Number.isFinite(m.rate)&&m.rate>=0&&Number.isFinite(m.tax)&&m.tax>=0&&m.tax<=100;}
function fbSaveMenu(id){
  if(!can('fnb',id?'edit':'create'))return;
  if(!dmRequireFoodRate())return;
  const m={id:id||crypto.randomUUID(),name:byId('fbm_name').value.trim(),category:byId('fbm_category').value.trim(),unit:byId('fbm_unit').value.trim(),rate:+byId('fbm_rate').value,tax:dmFoodRate(),taxClass:'restaurant'};
  if(!fbValidMenu(m))return showToast('Check item details.',true);
  const d=fbData();
  if(d.menu.some(x=>x.id!==id&&x.name.toLowerCase()===m.name.toLowerCase()))return showToast('Item with this name already exists.',true);
  const old=d.menu.slice();d.menu=d.menu.filter(x=>x.id!==m.id).concat(m);
  if(!fbPersist()){d.menu=old;return;}fbClose();fbRender();showToast('Menu item saved.');
}
function fbBulkEditor(){
  if(!can('fnb','create'))return;
  previewModal('Add Bulk Items',`<form onsubmit="event.preventDefault();fbBulkSave()"><div class="table-responsive"><table class="table fb-bulk-grid"><thead><tr><th>Item <span class="required-star">*</span></th><th>Category <span class="required-star">*</span></th><th>Unit <span class="required-star">*</span></th><th>Rate ₹ <span class="required-star">*</span></th><th>GST % <span class="required-star">*</span></th><th></th></tr></thead><tbody id="fbBulkRows"></tbody></table></div>${dmFoodTaxNotice()}<button type="button" class="btn btn-outline-secondary" onclick="fbBulkAddRow()">+ Add row</button> <button class="btn btn-primary">Save all items</button></form>`);
  for(let i=0;i<3;i++)fbBulkAddRow();
}
function fbBulkAddRow(){
  byId('fbBulkRows').insertAdjacentHTML('beforeend',`<tr><td><input required class="form-control" placeholder="Item name"></td><td><select required class="form-select">${fbCategoryOptions()}</select></td><td><div class="d-flex gap-1"><select required class="form-select dm-unit-select">${dmUnitOptions('pcs')}</select><button type="button" class="btn btn-sm btn-outline-secondary" onclick="dmUnitPopup(this)" aria-label="Unit actions">⋮</button></div></td><td><input required type="number" min="0" step=".01" class="form-control"></td><td><input required readonly type="number" min="0" max="100" step=".01" class="form-control dm-food-rate" value="${dmFoodRate()??''}"></td><td><button type="button" class="btn btn-sm" onclick="this.closest('tr').remove()">×</button></td></tr>`);
}
function fbBulkSave(){
  if(!can('fnb','create'))return;
  if(!dmRequireFoodRate())return;
  const items=[...byId('fbBulkRows').rows].map(row=>{const [name,category,unit,rate,tax]=[...row.querySelectorAll('input,select')].map(i=>i.value.trim());return {id:crypto.randomUUID(),name,category,unit,rate:+rate,tax:dmFoodRate(),taxClass:'restaurant'};});
  if(!items.length||items.some(m=>!fbValidMenu(m)))return showToast('Complete all item details.',true);
  const d=fbData(),names=[...d.menu,...items].map(m=>m.name.toLowerCase());
  if(new Set(names).size!==names.length)return showToast('Duplicate item names found. Nothing saved.',true);
  const prev=d.menu.slice();d.menu.push(...items);if(!fbPersist()){d.menu=prev;return;}
  fbClose();fbRender();bookingSuccess('Menu Items Saved',items.length+' items added',{subtitle:'The items are available for new kitchen orders.'});
}
async function fbDeleteMenu(ids){
  if(!can('fnb','edit')||!ids.length)return;
  if(!await dashmizeDeleteConfirm('Delete menu items?',`Delete ${ids.length} item(s) from Menu Master? Existing KOTs will retain their original rates and details.`))return;
  const d=fbData(),old=d.menu;d.menu=d.menu.filter(m=>!ids.includes(m.id));
  if(!fbPersist()){d.menu=old;return;}fbSelected.clear();fbRender();showToast('Menu items deleted.');
}

/* F&B 04 — order entry, item selection and kitchen workflow */
function fbOpen(id,upload){
  if(!can('fnb','create'))return showToast('Permission denied.',true);
  fbUploadId=upload?.id||null;
  fbDraft=upload?.lines?.length?upload.lines.map(l=>({...l})):[{name:'',qty:1,rate:0,tax:0,remarks:''}];
  const form=`<form onsubmit="event.preventDefault();fbSaveOrder()">
    <div class="row g-3 mb-3"><label class="col-md-6">Room stay / banquet / table <span class="required-star">*</span><select required class="form-select" id="fbBooking">${fbBookingOptions(id||upload?.bookingId)}</select></label>
    <label class="col-md-3">Order by<input class="form-control" id="fbOrderedBy" value="${safeText(upload?.orderedBy||currentUser.name||currentUser.username)}"></label>
    <label class="col-md-3">Priority<select class="form-select" id="fbPriority"><option ${upload?.priority!=='Urgent'?'selected':''}>Normal</option><option ${upload?.priority==='Urgent'?'selected':''}>Urgent</option></select></label>
    <label class="col-md-6">Table No. (optional)<input class="form-control" id="fbTableNo" value="${safeText(upload?.tableNo||'')}"></label>
    <label class="col-md-6">Reference / handwritten KOT No.<input class="form-control" id="fbRef" value="${safeText(upload?.reference||'')}"></label></div>
    <div class="table-responsive"><table class="table fb-lines"><thead><tr><th>Item <span class="required-star">*</span></th><th>Qty <span class="required-star">*</span></th><th>Rate ₹</th><th>GST %</th><th>GST ₹</th><th>Total ₹</th><th>Remarks</th><th></th></tr></thead><tbody id="fbLines"></tbody></table></div>
    <button type="button" class="btn btn-outline-secondary btn-sm" onclick="fbDraft.push({name:'',qty:1,rate:0,tax:0,remarks:''});fbDrawLines()">+ Add Item</button>
    <label class="d-block mt-3">Special instructions<textarea class="form-control" id="fbInstructions" rows="2">${safeText(upload?.instructions||'')}</textarea></label>
    <label class="d-flex gap-2 align-items-center mt-3"><input type="checkbox" id="fbAlreadyServed"> Already served (post to selected folio)</label>
    ${!upload?'<label class="fb-attach mt-3"><span><i class="bi bi-paperclip me-2"></i>Attach handwritten KOT (optional)</span><input type="file" id="fbAttachedKOT" class="form-control form-control-sm mt-2" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple></label>':''}
    ${dmFoodTaxNotice()}<div id="fbOrderTotal" class="fb-total mt-3"></div><div class="d-flex gap-2 mt-3"><button id="fbOrderSave" class="btn btn-primary">Save Order &amp; KOT</button>${upload?'<button type="button" class="btn btn-outline-secondary" onclick="fbRejectUpload()">Discard upload</button>':''}</div></form>`;
  previewModal(upload?'Review Uploaded KOT':'New F&B Order',upload?`<div class="fb-review"><div><strong>${safeText(upload.name)}</strong><div class="small text-muted mb-2">${safeText(upload.extractionNote||'Review handwritten details and match menu items.')}</div><div id="fbReviewPreview" class="mt-2">Loading document…</div></div>${form}</div>`:form);
  if(upload)fbShowFile(upload,byId('fbReviewPreview'));
  fbDrawLines();
}
function fbDrawLines(){
  const menu=fbData().menu, rate=dmFoodRate();
  if(rate!==null)fbDraft.forEach(l=>{l.tax=rate;});
  byId('fbLines').innerHTML=fbDraft.map((l,i)=>{
    const match=menu.find(m=>m.name===l.name);
    return `<tr><td class="fb-item-cell"><select class="form-select form-select-sm" aria-label="Menu item ${i+1}" onchange="fbPick(${i},this.value)"><option value="">Select item</option>${menu.map(m=>`<option value="${m.id}" ${match?.id===m.id?'selected':''}>${safeText(m.name)}</option>`).join('')}<option value="manual" ${(l.name&&!match||l.manual)?'selected':''}>Other / manual entry</option></select>${l.name&&!match||l.manual?`<input required class="form-control form-control-sm mt-1" placeholder="Item name" value="${safeText(l.name)}" oninput="fbDraft[${i}].name=this.value;fbDraft[${i}].unresolved=false">`:''}</td>${['qty','rate','tax'].map(k=>`<td><input required aria-label="${k} ${i+1}" type="number" min="${k==='qty'?1:0}" ${k==='tax'?'max="100" readonly':''} step="${k==='qty'?1:.01}" class="form-control form-control-sm" value="${safeText(l[k])}" oninput="fbDraft[${i}].${k}=this.value===''?NaN:+this.value;fbCalc()"></td>`).join('')}<td id="fbTax${i}"></td><td id="fbLine${i}"></td><td class="fb-note-cell"><input class="form-control form-control-sm" placeholder="Remarks" value="${safeText(l.remarks||'')}" oninput="fbDraft[${i}].remarks=this.value"></td><td><button type="button" aria-label="Remove item" class="btn btn-sm" onclick="fbDraft.splice(${i},1);fbDrawLines()">×</button></td></tr>`;
  }).join('');
  fbCalc();
}
function fbPick(i,id){
  const line=fbDraft[i],m=fbData().menu.find(m=>m.id===id);
  if(m){Object.assign(line,{name:m.name,rate:m.rate,tax:dmFoodRate()??m.tax,unit:m.unit,manual:false,unresolved:false,menuId:m.id});}
  else{line.name='';line.manual=id==='manual';line.unresolved=false;line.menuId=null;line.rate=0;line.tax=0;}
  fbDrawLines();
}
function fbCalc(){
  fbDraft.forEach((l,i)=>{
    l.amount=Number.isFinite(l.qty*l.rate)?fbRound(l.qty*l.rate):0;
    l.gst=Number.isFinite(l.amount*l.tax)?fbRound(l.amount*l.tax/100):0;
    byId('fbTax'+i).textContent=inr(l.gst);byId('fbLine'+i).textContent=inr(l.amount+l.gst);
  });
  const t=fbTotals(fbDraft);byId('fbOrderTotal').textContent=`Subtotal ${inr(t.amount)} · GST ${inr(t.gst)} · Total ${inr(t.amount+t.gst)}`;
}
async function fbSaveOrder(){
  if(!can('fnb','create'))return;
  if(!dmRequireFoodRate())return;
  fbDraft.forEach(l=>{l.tax=dmFoodRate();l.taxFY=dmFoodFY();l.taxClass='restaurant';});
  const ctx=dmFnbContext(byId('fbBooking').value),d=fbData(),u=d.uploads.find(u=>u.id===fbUploadId);
  if(!dmFnbContextActive(ctx)||!fbDraft.length||fbDraft.some(l=>l.unresolved||!l.name.trim()||!Number.isInteger(l.qty)||l.qty<1||!Number.isFinite(l.rate)||l.rate<0||!Number.isFinite(l.tax)||l.tax<0||l.tax>100)||u&&!['review','failed'].includes(u.status))return showToast('Review room and item details.',true);
  if(u&&!dmFnbUploadMatches(u,ctx))return showToast('The document belongs to another booking.',true);
  const attachments=[...(byId('fbAttachedKOT')?.files||[])];
  if(attachments.some(f=>!erpValidDocument(f)))return showToast('Choose PDF or image files up to 10 MB each.',true);
  if(u&&u.saving||byId('fbOrderSave')?.disabled)return;
  const button=byId('fbOrderSave');if(button)button.disabled=true;if(u)u.saving=true;
  fbCalc();
  const time=new Date().toISOString(),year=new Date().getFullYear();
  const prevSequence=d.nextKot||0;
  const sequence=Math.max(prevSequence,...d.orders.map(o=>o.sequence||0),0)+1;d.nextKot=sequence;
  const o={id:crypto.randomUUID(),number:`KOT-${year}-${String(sequence).padStart(5,'0')}`,sequence,
    ...dmFnbLink(ctx),hotel:DB.settings.legalName||'Your Hotel',
    lines:fbDraft.map(l=>({...l,name:l.name.trim()})),status:byId('fbAlreadyServed')?.checked?'served':'new',time,by:currentUser.username,
    orderedBy:byId('fbOrderedBy').value.trim(),priority:byId('fbPriority').value,tableNo:byId('fbTableNo').value.trim(),reference:byId('fbRef').value.trim(),
    instructions:byId('fbInstructions').value.trim(),uploadId:u?.id,history:[{status:'created',time,by:currentUser.username}]};
  if(o.status==='served')o.history.push({status:'served',time,by:currentUser.username});
  const linked=[];
  try {
    for(const f of attachments){
      const doc=erpNewDocument(f,{...dmFnbLink(ctx),orderId:o.id,status:'saved',reference:o.reference});
      await fbFileStore('put',doc.id,f);linked.push(doc);
    }
    if(!dmFnbContextActive(ctx))throw Error('Resource closed');
  }catch(err){for(const doc of linked)await fbFileStore('delete',doc.id).catch(()=>{});d.nextKot=Math.max(prevSequence,...d.orders.map(x=>x.sequence||0),0);if(button)button.disabled=false;if(u)delete u.saving;return showToast('Could not save attachment or stay has closed. No order posted.',true);}
  d.uploads.push(...linked);
  d.orders.push(o);const previous=u&&{...u};if(u)delete u.saving;
  if(u)Object.assign(u,{status:'saved',...dmFnbLink(ctx),orderId:o.id});
  if(!fbPersist()){d.orders=d.orders.filter(x=>x!==o);d.uploads=d.uploads.filter(x=>!linked.includes(x));d.nextKot=Math.max(prevSequence,...d.orders.map(x=>x.sequence||0),0);if(u){Object.assign(u,previous);delete u.saving;}for(const doc of linked)await fbFileStore('delete',doc.id).catch(()=>{});if(button)button.disabled=false;return;}
  fbAfterClose(()=>bookingSuccess('Order Created Successfully',`${fbNumber(o)} · ${o.resourceType?'':'Room '}${o.room}`,{subtitle:o.status==='served'?'Served items have been posted to the guest folio.':'Kitchen order is ready for preparation.',actions:[{label:'View KOT',run:()=>fbTicket(o.id)}]}));
  fbRefresh();
}
function fbMoveLabel(s){return ({preparing:'Start preparation',ready:'Mark ready',served:'Mark served',cancelled:'Cancel order'})[s]||s;}
function fbMove(id,status){return fbBulkMove([id],status);}
async function fbBulkMove(ids,status){
  if(!can('fnb','edit'))return;
  const orders=fbData().orders.filter(o=>ids.includes(o.id));
  const allowed=o=>dmFnbOrderActive(o)&&Object.hasOwn(fbNext,o.status)&&(status==='cancelled'||fbNext[o.status]===status);
  if(!orders.length||orders.length!==ids.length||orders.some(o=>!allowed(o)))return showToast('Selection contains ineligible orders. No orders changed.',true);
  if(status==='cancelled'&&!await dashmizeDeleteConfirm('Cancel kitchen orders?',`Cancel ${orders.length} order(s)? Their records will be retained, but not charged to guests.`))return;
  if(orders.some(o=>!allowed(o)))return showToast('An order changed. Please review again.',true);
  const old=orders.map(o=>({status:o.status,history:o.history})),time=new Date().toISOString();
  orders.forEach(o=>{o.status=status;o.history=[...(o.history||[]),{status,time,by:currentUser.username}];});
  if(!fbPersist()){orders.forEach((o,i)=>Object.assign(o,old[i]));return;}
  fbSelected.clear();fbRefresh();showToast(`${orders.length} order(s) · ${fbStatus(status)}`);
}

/* F&B 05 — formal KOT preview, print and downloadable document */
const fbTicketCSS=`
.fb-ticket{font:14px Arial,sans-serif;color:#172942;border:1px solid #bac9db;background:#fff;padding:24px;max-width:920px;margin:auto}
.fb-ticket *{box-sizing:border-box}.fb-ticket h2{font-size:25px;color:#17365d;margin:0}.fb-ticket small{font-size:12px}
.fb-ticket-title{text-align:center;background:#14365d!important;color:#fff!important;padding:11px;margin:18px 0;font-weight:bold;letter-spacing:1px;font-size:19px}
.fb-ticket-meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;padding:12px;border:1px solid #b7c6d9;margin-bottom:14px}
.fb-ticket-meta div{line-height:1.8;overflow-wrap:anywhere}.fb-ticket table{border-collapse:collapse;width:100%;font-size:13px}.fb-ticket th{position:static!important;background:#fff4cf!important;color:#14284a!important;font-weight:bold}.fb-ticket td,.fb-ticket th{border:1px solid #b7c6d9;padding:9px;text-align:left}.fb-ticket td.num,.fb-ticket th.num{text-align:right}
.fb-ticket-bottom{display:grid;grid-template-columns:1.2fr 1fr;gap:16px;margin-top:15px}.fb-ticket-note{background:#fff; border:1px solid #dbe2ea;padding:14px;border-radius:5px;white-space:pre-wrap;overflow-wrap:anywhere}
.fb-ticket-sum div{display:flex;justify-content:space-between;gap:10px;border:1px solid #b7c6d9;border-bottom:0;padding:8px 10px}.fb-ticket-sum .grand{background:#fff4cf!important;color:#14284a!important;font-weight:bold;border-bottom:1px solid #b7c6d9}
@media print{body{margin:0}.fb-ticket{border:0;padding:0;max-width:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid}}
@media(max-width:620px){.fb-ticket-meta,.fb-ticket-bottom{grid-template-columns:1fr}.fb-ticket{padding:10px;overflow:auto}}
`;
function fbTicketMarkup(o){
  const b=fbBooking(o.bookingId),t=fbTotals(o.lines);
  return `<article class="fb-ticket"><header><h2>${safeText(o.hotel||DB.settings.legalName||'Your Hotel')}</h2></header><div class="fb-ticket-title">KITCHEN ORDER TICKET (KOT)</div><section class="fb-ticket-meta"><div><b>KOT No.:</b> ${safeText(fbNumber(o))}<br><b>Date:</b> ${safeText(new Date(o.time).toLocaleDateString('en-IN'))}<br><b>Time:</b> ${safeText(new Date(o.time).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}))}</div><div><b>${o.resourceType===1?'Banquet:':o.resourceType===2?'Table:':'Room No.:'}</b> ${safeText(o.room||fbRoom(b))}<br><b>Guest:</b> ${safeText(o.guest||fbGuest(b))}<br><b>${o.reservationId?'Reservation:':'Booking:'}</b> ${o.reservationId?safeText(o.reservationId.slice(0,8)):'#'+o.bookingId}<br><b>Table No.:</b> ${safeText(o.tableNo||'—')}</div><div><b>Order by:</b> ${safeText(o.orderedBy||o.by||'—')}<br><b>Priority:</b> ${safeText(o.priority||'Normal')}<br><b>Status:</b> ${safeText(fbStatus(o.status))}<br><b>Reference:</b> ${safeText(o.reference||'—')}</div></section>
  <table><thead><tr><th>S.No.</th><th>Item name</th><th class="num">Qty</th><th class="num">Rate (₹)</th><th class="num">Amount (₹)</th><th class="num">GST (₹)</th><th>Remarks</th></tr></thead><tbody>${o.lines.map((l,i)=>`<tr><td>${i+1}</td><td>${safeText(l.name)}</td><td class="num">${l.qty}</td><td class="num">${inr(l.rate)}</td><td class="num">${inr(l.amount)}</td><td class="num">${inr(l.gst)} <small>(${l.tax}%)</small></td><td>${safeText(l.remarks||'—')}</td></tr>`).join('')}</tbody></table>
  <div class="fb-ticket-bottom"><div class="fb-ticket-note"><b>Special Instructions</b><br>${safeText(o.instructions||'None')}</div><div class="fb-ticket-sum"><div><span>Sub Total</span><b>${inr(t.amount)}</b></div><div><span>GST</span><b>${inr(t.gst)}</b></div><div class="grand"><span>Total Amount</span><span>${inr(t.amount+t.gst)}</span></div></div></div></article>`;
}
function fbTicket(id){
  if(!can('fnb','view'))return;const o=fbData().orders.find(o=>o.id===id);if(!o)return;
  previewModal(fbNumber(o),`<style>${fbTicketCSS}</style>${fbTicketMarkup(o)}<div class="mt-3 d-flex gap-2 justify-content-end"><button class="btn btn-outline-secondary" onclick="fbPrint('${o.id}')"><i class="bi bi-printer"></i> Print / Save PDF</button><button class="btn btn-outline-primary" onclick="fbDownloadTicket('${o.id}')">Download KOT</button></div>`);
}
function fbTicketDocument(o){return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${safeText(fbNumber(o))}</title><style>${fbTicketCSS}</style></head><body>${fbTicketMarkup(o)}</body></html>`;}
function fbPrint(id){
  const o=fbData().orders.find(o=>o.id===id);if(!o||!can('fnb','view'))return;
  const w=window.open('','_blank');if(!w)return showToast('Allow pop-ups to print the KOT.',true);
  w.document.write(fbTicketDocument(o));w.document.close();w.focus();w.print();
}
function fbSaveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function fbDownloadTicket(id){
  const o=fbData().orders.find(o=>o.id===id);if(!o||!(can('fnb','view')||can('guests','view')))return;
  fbExportTicketImage(o,true);
}

/* F&B 06 — upload original files to IndexedDB; only metadata goes into the ERP database.
   Optional extraction callback supplies suggestions, never writes charges without approval. */
let fbFileDBPromise;
function fbFileDB(){
  if(!fbFileDBPromise)fbFileDBPromise=new Promise((resolve,reject)=>{
    const req=indexedDB.open('dashmize-kot-documents',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{fbFileDBPromise=null;reject(req.error);};
  });
  return fbFileDBPromise;
}
async function fbFileStore(mode,id,blob){
  const db=await fbFileDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('files',mode==='get'?'readonly':'readwrite'),store=tx.objectStore('files'),key=DB_KEY+':'+id;
    const req=mode==='get'?store.get(key):mode==='delete'?store.delete(key):store.put(blob,key);
    tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
function fbUploadOpen(bookingId){
  if(!can('fnb','create'))return;
  previewModal('Upload Handwritten KOT',`<form onsubmit="event.preventDefault();fbUploadSubmit(this)">
    <div class="row g-3 mb-3"><label class="col-md-7">Room stay / banquet / table <span class="required-star">*</span><select required class="form-select" id="fbUpBooking">${fbBookingOptions(bookingId,true)}</select></label>
    <label class="col-md-5">Handwritten KOT reference (optional)<input class="form-control" id="fbUpReference"></label></div>
    <label class="fb-upload-zone"><i class="bi bi-cloud-arrow-up"></i><strong>Upload handwritten KOTs</strong><small class="d-block text-muted">PDF, JPG, PNG, WEBP · Up to 10 MB each</small><input required type="file" multiple id="fbUpFiles" accept=".pdf,.jpg,.jpeg,.png,.webp" class="form-control mt-3"></label>
    <div class="mt-3 text-end"><button class="btn btn-primary" id="fbUpSubmit">Upload for review</button></div></form>`);
}
async function fbUploadSubmit(form){
  if(!can('fnb','create'))return;
  const ctx=dmFnbContext(byId('fbUpBooking').value),reference=byId('fbUpReference').value.trim(),files=[...byId('fbUpFiles').files];
  if(!dmFnbContextActive(ctx)||!files.length)return showToast('Select an active booking and handwritten KOT files.',true);
  if(files.some(f=>!erpValidDocument(f)))return showToast('Select PDF or image files up to 10 MB each.',true);
  const button=byId('fbUpSubmit');if(button.disabled)return;button.disabled=true;button.textContent='Uploading…';
  let count=0,failed=0;
  for(const f of files){
    const u=erpNewDocument(f,{...dmFnbLink(ctx),reference,status:'review',lines:[],extractionNote:'Ready for manual review.'});
    try{
      await fbFileStore('put',u.id,f);
      if(!dmFnbContextActive(ctx)){await fbFileStore('delete',u.id);throw Error('Resource closed');}
      fbData().uploads.push(u);
      if(!fbPersist()){fbData().uploads.pop();await fbFileStore('delete',u.id);throw Error('Could not save metadata');}
      count++;
      if(typeof window.dashmizeExtractKOT==='function'){
        try{
          const result=await window.dashmizeExtractKOT(f,{menu:fbData().menu.map(m=>({...m})),booking:{id:ctx.bookingId||ctx.reservationId,room:ctx.room}});
          if(!Array.isArray(result?.lines)||!result.lines.length)throw Error('No items found');
          u.lines=fbMatchExtractedLines(result.lines,fbData().menu);
          for(const k of ['orderedBy','tableNo','instructions'])u[k]=String(result[k]||'').slice(0,500);
          u.reference=String(result.reference||reference).slice(0,100);u.priority=result.priority==='Urgent'?'Urgent':'Normal';
          u.extractionNote=u.lines.some(l=>l.unresolved)?'Some items need a menu match. Confirm all lines before saving.':'Items matched with Menu Master. Verify quantities and details.';
        }catch(e){u.status='failed';u.extractionNote='Extraction failed. Review and enter items manually.';}
        fbPersist();
      }
    }catch(e){failed++;}
  }
  button.disabled=false;button.textContent='Upload for review';
  if(!count)return showToast('No documents could be saved. Check browser storage.',true);
  fbAfterClose(()=>{fbTab('review');bookingSuccess('KOT Uploaded',`${count} document(s) ready for review${failed?` · ${failed} failed`:''}`,{kind:'upload',subtitle:'Confirm the items before an order is created.',actions:[{label:'Review KOTs',run:()=>fbTab('review')}]});});
}

async function fbGetBlob(u){
  if(u.data&&/^data:(application\/pdf|image\/(png|jpeg|webp));base64,/i.test(u.data)){
    const raw=atob(u.data.split(',')[1]),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    return new Blob([bytes],{type:u.data.split(';')[0].slice(5)});
  }
  return fbFileStore('get',u.id);
}
let fbPreviewURLs=[];
async function fbShowFile(u,container){
  try{
    const blob=await fbGetBlob(u);if(!blob||!container.isConnected)throw Error('Unavailable');
    const url=URL.createObjectURL(blob);fbPreviewURLs.push(url);container.replaceChildren();
    const el=document.createElement(blob.type==='application/pdf'?'iframe':'img');
    el.className='fb-file-preview';el.title=u.name;el.alt=u.name;el.src=url+(blob.type==='application/pdf'?'#toolbar=0':'');container.append(el);
  }catch(e){if(container.isConnected)container.textContent='Document preview unavailable.';}
}
byId('v2Modal').addEventListener('hidden.bs.modal',()=>{fbPreviewURLs.forEach(URL.revokeObjectURL);fbPreviewURLs=[];});
function fbFile(id){
  if(!(can('fnb','view')||can('guests','view')))return;
  const u=fbData().uploads.find(u=>u.id===id);if(!u)return;
  if(can('guests','view')&&!can('fnb','view')&&!u.guestId&&!fbBooking(u.bookingId))return;
  previewModal(u.name,`<div class="small text-muted mb-2">Booking #${safeText(u.bookingId||'Unlinked')} · ${safeText(fbDate(u.time))} · ${safeText(u.by)}</div><div id="fbFilePreview">Loading document…</div><button class="btn btn-outline-primary mt-3" onclick="fbDownload('${u.id}')">Download original</button>`);
  fbShowFile(u,byId('fbFilePreview'));
}
async function fbDownload(id){
  if(!(can('fnb','view')||can('guests','view')))return;
  const u=fbData().uploads.find(u=>u.id===id);if(!u)return;
  try{const blob=await fbGetBlob(u);if(!blob)throw Error();fbSaveBlob(blob,u.name);}catch(e){showToast('Original document is unavailable.',true);}
}
function fbReview(id){
  if(!can('fnb','create'))return;
  const u=fbData().uploads.find(u=>u.id===id);if(!u||!['review','failed'].includes(u.status))return;
  fbOpen(dmFnbUploadTarget(u),u);
}
async function fbRejectUpload(){
  const u=fbData().uploads.find(u=>u.id===fbUploadId);
  if(!can('fnb','create')||!u||!['review','failed'].includes(u.status)||u.saving)return;
  if(!await dashmizeDeleteConfirm('Discard uploaded KOT?','Discard this unsaved import? No order or charge will be created.'))return;
  const d=fbData(),old=d.uploads;d.uploads=old.filter(x=>x!==u);
  if(!fbPersist()){d.uploads=old;return;}
  await fbFileStore('delete',u.id).catch(()=>{});fbClose();fbRender();
}

/* F&B 07 — compact rooms, stay documents and guest history */
const fbOldShow=showPage;
showPage=function(page){
  fbOldShow(page);
  if(page==='fnb'&&can('fnb','view'))fbRender();
  // Billing keeps its independent selection; no checkout is opened automatically.
};
const fbOldRooms=renderRooms;
renderRooms=function(){
  fbOldRooms();
  const cards=byId('roomGrid').querySelectorAll('.room-card');
  DB.rooms.forEach((r,i)=>{
    const card=cards[i];if(!card)return;
    card.querySelector('button')?.remove();
    card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-label','View room '+r.number);
    card.onclick=e=>{if(!e.target.closest('button'))fbRoomDetails(r.id);};
    card.onkeydown=e=>{if(e.target===card&&['Enter',' '].includes(e.key)){e.preventDefault();fbRoomDetails(r.id);}};
  });
};
function fbRoomDetails(id){
  if(!can('rooms','view'))return;
  const r=DB.rooms.find(r=>r.id===id);if(!r)return;
  const b=DB.bookings.find(b=>b.roomId===id&&b.status==='checked_in'),t=b?fbTotals(fbBillItems(b.id)):{amount:0,gst:0};
  const history=b&&can('fnb','view')?fbData().orders.filter(o=>o.bookingId===b.id):[];
  previewModal('Room '+r.number,`<div class="d-flex justify-content-end mb-3">${can('rooms','edit')?`<button class="btn btn-outline-secondary btn-sm" onclick="fbAfterClose(()=>openStatusModal(${r.id}))">Change status</button>`:''}</div><div class="fb-room-summary"><div><small>Room type</small><strong>${safeText(r.type)}</strong></div><div><small>Status</small><strong>${safeText(roomLabel(r.status))}</strong></div><div><small>Floor</small><strong>${safeText(r.floor)}</strong></div><div><small>Nightly rate</small><strong>${inr(r.rate)}</strong></div>${b?`<div><small>Guest</small><strong>${safeText(fbGuest(b))}</strong></div><div><small>Booking</small><strong>#${b.id}</strong></div><div><small>Check-in</small><strong>${safeText(b.checkIn)}</strong></div><div><small>Check-out</small><strong>${safeText(b.checkOut)}</strong></div>`:''}</div>${b&&can('fnb','view')?`<div class="d-flex justify-content-between align-items-center mb-3"><div><h6 class="mb-1">Food &amp; Beverage</h6><b>${inr(t.amount+t.gst)}</b> <small class="text-muted">Served value</small></div><div class="d-flex gap-2">${can('fnb','create')?`<button class="btn btn-primary btn-sm" onclick="fbOpen(${b.id})">+ Add Order</button><button class="btn btn-outline-secondary btn-sm" onclick="fbUploadOpen(${b.id})">Upload KOT</button>`:''}<button class="btn btn-outline-primary btn-sm" onclick="fbAfterClose(()=>fbTab('orders',${b.id}))">View KOTs</button></div></div><div class="table-responsive"><table class="table"><thead><tr><th>KOT</th><th>Items</th><th>Total</th><th>Status</th></tr></thead><tbody>${history.map(o=>{const v=fbTotals(o.lines);return `<tr><td><button class="btn btn-link p-0 dm-kot-number" onclick="fbTicket('${o.id}')">${safeText(fbNumber(o))}</button></td><td>${o.lines.length}</td><td>${inr(v.amount+v.gst)}</td><td>${fbBadge(o.status)}</td></tr>`;}).join('')||'<tr><td colspan="4" class="text-muted">No kitchen orders for this stay.</td></tr>'}</tbody></table></div>`:''}`);
}
function fbGuestRecords(id){
  const bookings=DB.bookings.filter(b=>b.guestId===id),ids=new Set(bookings.map(b=>b.id));
  return {orders:fbData().orders.filter(o=>ids.has(o.bookingId)),uploads:fbData().uploads.filter(u=>ids.has(u.bookingId))};
}
const fbGuestProfileBase=guestProfileRender;
guestProfileRender=function(tab){
  fbGuestProfileBase(tab);
  if(!can('guests','view')||!guestProfileId)return;
  const {orders,uploads}=fbGuestRecords(guestProfileId);
  if(tab==='profile'||tab==='documents'){
    const target=byId('guestProfileDocs');if(!target||!orders.length&&!uploads.length)return;
    if(target.textContent==='No documents available.')target.textContent='';
    const block=document.createElement('section');block.innerHTML='';
    for(const o of orders)block.insertAdjacentHTML('beforeend',`<div class="fb-doc-row"><i class="bi bi-file-earmark-text fs-4 text-primary"></i><div><strong>${safeText(fbNumber(o))}.png</strong><small class="d-block text-muted">Generated KOT · Booking #${o.bookingId} · ${safeText(fbDate(o.time))}</small></div><button class="btn btn-outline-secondary btn-sm" onclick="fbGuestViewTicket('${o.id}')">View</button><button class="btn btn-outline-secondary btn-sm" onclick="fbDownloadTicket('${o.id}')">Download</button></div>`);
    for(const u of uploads)block.insertAdjacentHTML('beforeend',`<div class="fb-doc-row"><i class="bi bi-file-earmark-image fs-4 text-primary"></i><div><strong>${safeText(u.name)}</strong><small class="d-block text-muted">Uploaded KOT · Booking #${u.bookingId} · ${safeText(fbStatus(u.status))}</small></div><button class="btn btn-sm btn-outline-secondary" onclick="fbGuestViewUpload('${u.id}')">View</button><button class="btn btn-sm btn-outline-secondary" onclick="fbDownload('${u.id}')">Download</button></div>`);
    target.append(block);
  }
  if(tab==='history'&&(orders.length||uploads.length)){
    byId('guestProfileContent').insertAdjacentHTML('beforeend',`<h6 class="mt-4">Food &amp; Beverage History</h6><div class="table-responsive"><table><thead><tr><th>KOT / File</th><th>Booking</th><th>Date</th><th>Total</th><th>Status</th></tr></thead><tbody>${orders.map(o=>{const t=fbTotals(o.lines);return `<tr><td><button class="btn btn-link p-0" onclick="fbGuestViewTicket('${o.id}')">${safeText(fbNumber(o))}</button></td><td>#${o.bookingId}</td><td>${safeText(fbDate(o.time))}</td><td>${inr(t.amount+t.gst)}</td><td>${fbBadge(o.status)}</td></tr>`;}).join('')}${uploads.map(u=>`<tr><td><button class="btn btn-link p-0" onclick="fbGuestViewUpload('${u.id}')">${safeText(u.name)}</button></td><td>#${u.bookingId}</td><td>${safeText(fbDate(u.time))}</td><td>—</td><td>${fbBadge(u.status)}</td></tr>`).join('')}</tbody></table></div>`);
  }
};
function fbGuestViewTicket(id){
  if(!can('guests','view'))return;
  const o=fbGuestRecords(guestProfileId).orders.find(o=>o.id===id);if(!o)return;
  fbExportTicketImage(o,false);
}
async function fbGuestViewUpload(id){
  if(!can('guests','view'))return;
  const u=fbGuestRecords(guestProfileId).uploads.find(u=>u.id===id);if(!u)return;
  const w=window.open('','_blank');if(!w)return showToast('Allow pop-ups to view the document.',true);
  try{const blob=await fbGetBlob(u);if(!blob)throw Error();const url=URL.createObjectURL(blob);w.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){w.close();showToast('Document unavailable.',true);}
}

/* F&B 08 — checkout and read-only served-order billing breakdown */
let fbLastCheckout=null;
const fbOriginalCheckout=checkOut;
checkOut=function(id){
  fbOriginalCheckout(id);
  if(fbBooking(id)?.status==='checked_out'){
    fbLastCheckout=id;
    // Checkout is complete. Billing is opened only by the user's sidebar action.
  }
};
const fbOriginalBilling=openBillingFor;
openBillingFor=function(id){
  if(!can('billing','create')||fbBooking(id)?.status!=='checked_out'||DB.invoices.some(i=>i.bookingId===id))return;
  fbOriginalBilling(id);
  const b=fbBooking(id);window.currentRate=Number(b.rate??DB.rooms.find(r=>r.id===b.roomId)?.rate??0);
  const generate=byId('billingPanel').querySelector('button[onclick^="generateInvoice"]');
  if(generate)generate.setAttribute('onclick',`generateInvoice(${id},${window.currentNights},${window.currentRate})`);
  window.currentFnbItems=fbBillItems(id);
  byId('fnb_item')?.closest('.row')?.remove();
  byId('fnbList').innerHTML=window.currentFnbItems.length?`<div class="table-responsive"><table class="table table-sm"><thead><tr><th>KOT / Item</th><th class="text-end">Amount</th><th class="text-end">GST</th><th class="text-end">Total</th></tr></thead><tbody>${window.currentFnbItems.map(l=>`<tr><td>${safeText(l.item)}</td><td class="text-end">${inr(l.amount)}</td><td class="text-end">${inr(l.gst)}</td><td class="text-end">${inr(l.amount+l.gst)}</td></tr>`).join('')}</tbody></table></div>`:'<small class="text-muted">No served orders.</small>';
  recalcBill();
};
if(currentUser){applyPermissionsToUI();renderRooms();}
