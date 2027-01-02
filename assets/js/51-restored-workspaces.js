/* Restore approved F&B and billing workspaces with authoritative server reads/writes. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
const money=v=>inr(v/100);
const clean=v=>String(v??'').trim();
const error=(e,action)=>{if(e?.userSafe||/^DM_VALIDATION:/.test(e?.message||''))showToast((e.message||'').replace(/^DM_VALIDATION:/,''),true);else if(!e?.reported)window.dmSupportError(e,action);};
const valid=message=>Object.assign(new Error(message),{userSafe:true});
const units=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw valid('Enter a valid quantity.');return n;};
const dec=(v,label='amount')=>{if(!/^\d+(\.\d{1,2})?$/.test(clean(v)))throw valid('Enter a valid '+label+'.');const n=Math.round(Number(v)*100);if(!Number.isSafeInteger(n)||n<0)throw valid('Enter a valid '+label+'.');return n;};
const ask=(title,msg)=>dashmizeDeleteConfirm(title,msg);
const run=(action,data)=>window.dmCoreCommand(action,data);
window.dmFoodGstCache ||= new Map();
let cache={hotel:null,menu:[],orders:[],uploads:[],categories:[],units:[]},request=0,loadJob=null,loadedAt=0;
const baseData=fbData;fbData=()=>currentUser?.role==='Owner'&&DB_KEY?(cache.hotel===DB_KEY?cache:{menu:[],orders:[],uploads:[],categories:[],units:[]}):baseData();
const readAll=async(reg,hotel)=>{const out=[];let offset=0;while(true){const result=await window.dmCoreQuery('dm_ops_read',{p_hotel:hotel,p_register:reg,p_offset:offset,p_limit:200});out.push(...result.rows);if(out.length>=result.total||!result.rows.length)break;offset+=result.rows.length;}return out;};
async function loadFnb(force=false){
 const hotel=DB_KEY;if(!hotel||currentUser?.role!=='Owner')return;
 if(!force&&cache.hotel===hotel&&Date.now()-loadedAt<15000)return;
 if(loadJob&&!force)return loadJob;
 const seq=++request;
 loadJob=Promise.all([readAll('menu',hotel),readAll('orders',hotel),window.dmCoreQuery('dm_kot_uploads',{p_hotel:hotel}),window.dmCoreQuery('dm_menu_catalog',{p_hotel:hotel}),window.dmCoreQuery('dm_food_gst_settings',{p_hotel:hotel}).catch(()=>null)]).then(([menu,orders,uploads,catalog,foodGst])=>{
  if(seq!==request||hotel!==DB_KEY)return;
  if(foodGst)window.dmFoodGstCache.set(hotel,foodGst);
  cache={hotel,categories:catalog.filter(c=>c.kind==='category').map(c=>c.name),units:catalog.filter(c=>c.kind==='unit').map(c=>c.name),menu:menu.filter(x=>x.active).map(x=>({id:String(x.id),name:x.name,hsnSac:x.hsn_sac,category:x.category,unit:x.unit,rate:x.price_paise/100,tax:x.tax_bps/100})),orders:orders.reverse().map(o=>{
   const b=DB.bookings.find(b=>b.id===o.booking_id),res=o.resource_reservation_id?dmvData().reservations.find(r=>r.id===o.resource_reservation_id):null;
   return {id:String(o.id),creator_label:o.creator_label,number:'KOT-'+String(o.id).padStart(5,'0'),bookingId:o.booking_id,reservationId:o.resource_reservation_id,resourceType:res?.kind,resourceId:res?.resourceId,room:b?fbRoom(b):o.label,guest:b?fbGuest(b):res?.guest||'—',hotel:DB.settings.legalName,time:o.created_at,status:o.status==='pending'?'new':o.status,lines:(o.items||[]).map(l=>({menuId:String(l.menu_id),hsnSac:l.hsn_sac,name:l.name,qty:l.qty,rate:l.price_paise/100,tax:l.tax_bps/100,amount:l.net_paise/100,gst:l.tax_paise/100})),raw:o};
  }),uploads:uploads.map(u=>{const res=u.resource_reservation_id?dmvData().reservations.find(r=>r.id===u.resource_reservation_id):null,resource=res&&dmResBy(res.kind,res.resourceId);return {id:u.id,name:u.file_name,bookingId:u.booking_id,reservationId:u.resource_reservation_id,resourceType:res?.kind,resourceId:res?.resourceId,room:u.booking_id?fbRoom(fbBooking(u.booking_id)):resource?.name||u.reference||'Restaurant',reference:u.reference,status:u.status,time:u.created_at,by:'Hotel staff',lines:[],orderId:u.order_id,extractionNote:'Select matching menu items and confirm quantities.'};})};loadedAt=Date.now();
 }).finally(()=>{if(seq===request)loadJob=null;});
 return loadJob;
}
window.dmReloadFnb=loadFnb;
const oldRender=fbRender;fbRender=()=>{if(cache.hotel!==DB_KEY&&currentUser?.role==='Owner'){if($('fbContent'))$('fbContent').innerHTML='<p class="text-muted p-3">Loading records…</p>';return;}oldRender();};
const prior=showPage;
showPage=page=>{
 if(page!=='fnb'||currentUser?.role!=='Owner')return prior(page);
 if(!can('fnb','view'))return;
 document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.querySelectorAll('.nav-link[data-page]').forEach(n=>n.classList.remove('active'));
 const host=$('page-fnb');host.classList.remove('dm-live-ops-page');host.classList.add('active');document.querySelector('.nav-link[data-page="fnb"]')?.classList.add('active');sessionStorage.setItem('dm_page:'+DB_KEY,'fnb');host.scrollTop=0;
 if(cache.hotel===DB_KEY)fbRender();
 else $('fbContent').innerHTML='<p class="text-muted p-3">Loading records…</p>';
 void loadFnb().then(()=>{if(host.classList.contains('active'))fbRender();}).catch(e=>{if(host.classList.contains('active'))$('fbContent').innerHTML='<div class="p-3">Unable to load records. <button class="btn btn-sm btn-outline-primary" onclick="showPage(\'fnb\')">Retry</button></div>';error(e,'F&B register');});
};
const originalRefresh=fbRefresh;fbRefresh=()=>{if(currentUser?.role!=='Owner')return originalRefresh();void loadFnb(true).then(()=>{if($('page-fnb').classList.contains('active'))fbRender();}).catch(e=>error(e,'F&B refresh'));renderRooms();renderBookings();renderBillingQueue();};
fbBookingOptions=(selected,activeOnly=true)=>'<option value="">Select room / table</option><option value="0" '+(String(selected)==='0'?'selected':'')+'>Restaurant / standalone order</option>'+DB.bookings.filter(b=>activeOnly?b.status==='checked_in': ['checked_in','checked_out'].includes(b.status)).map(b=>'<option value="'+b.id+'" '+(String(b.id)===String(selected)?'selected':'')+'>Room '+safeText(fbRoom(b))+' · '+safeText(fbGuest(b))+' · Booking #'+b.id+'</option>').join('');
// Custom categories and units are entered directly in the saved menu record; no local-only masters.
const roomOrderOptions=fbBookingOptions;
fbBookingOptions=(selected,activeOnly=true)=>roomOrderOptions(selected,activeOnly)+dmvData().reservations.filter(r=>!activeOnly||r.date===dmvToday()&&['confirmed','in_use'].includes(r.status)).map(r=>{const resource=dmResBy(r.kind,r.resourceId);return '<option value="res:'+r.id+'" '+(String(selected)==='res:'+r.id?'selected':'')+'>'+safeText((resource?.name||'Resource')+' · '+r.guest+' · '+r.start+'–'+r.end)+'</option>';}).join('');
const targetValue=value=>String(value).startsWith('res:')?{bookingId:0,reservationId:String(value).slice(4)}:{bookingId:Number(value)};
const oldBulk=fbBulkEditor;fbBulkEditor=()=>{oldBulk();const f=$('fbBulkRows')?.closest('form');if(!f)return;const bar=document.createElement('div');bar.className='d-flex align-items-center gap-2 my-2';bar.innerHTML='<label class="btn btn-sm btn-outline-primary mb-0">Bulk upload CSV <input id="dmMenuCSV" type="file" accept=".csv,text/csv" hidden></label><button type="button" class="btn btn-sm btn-link" id="dmMenuTemplate">Download template</button>';f.prepend(bar);$('dmMenuTemplate').onclick=()=>fbSaveBlob(new Blob(['Item,Category,Unit,Rate,GST %\n'],{type:'text/csv'}),'Menu_Master_Template.csv');$('dmMenuCSV').onchange=async e=>{try{const file=e.target.files[0];if(!file||file.size>1000000)throw valid('Choose a CSV file up to 1 MB.');const rows=window.dmOpsHelpers.parseCSV((await file.text()).replace(/^\uFEFF/,''));const header=rows.shift();if(header?.map(clean).join(',')!=='Item,Category,Unit,Rate,GST %'||!rows.length||rows.length>100||rows.some(r=>r.length!==5))throw valid('Use the template with 1–100 complete items.');for(const tr of [...$('fbBulkRows').rows])tr.remove();for(const r of rows){fbBulkAddRow();const inputs=[...$('fbBulkRows').lastElementChild.querySelectorAll('input,select')];inputs.forEach((input,i)=>input.value=i===4&&dmFoodRate()!==null?dmFoodRate():r[i]);}}catch(ex){error(ex,'Menu import');}finally{e.target.value='';}};};
const addRow=fbBulkAddRow;fbBulkAddRow=()=>{if($('fbBulkRows')?.rows.length>=100)return;addRow();const row=$('fbBulkRows').lastElementChild;for(const select of [...row.querySelectorAll('select')]){const input=document.createElement('input');input.className='form-control';input.required=true;input.value=select.value||'';input.maxLength=select.classList.contains('dm-unit-select')?24:80;const parent=select.parentElement;if(parent.tagName==='DIV')parent.replaceWith(input);else select.replaceWith(input);}const tax=row.querySelector('.dm-food-rate');if(tax)tax.readOnly=false;};
const menuRow=([name,category,unit,rate,tax])=>{if(!clean(name)||!clean(category)||!clean(unit))throw valid('Complete item, category and unit.');const pricePaise=dec(rate,'rate'),taxBps=dec(tax,'GST rate');if(pricePaise<=0||taxBps>10000)throw valid('Enter a positive rate and GST between 0% and 100%.');return {name:clean(name),category:clean(category),unit:clean(unit),pricePaise,taxBps};};
let busy=false;
async function save(action,data,callback){if(busy)return;busy=true;const button=$('v2Body')?.querySelector('form button[type=submit],form button.btn-primary:not([type])'),original=button?.innerHTML;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.innerHTML='<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving…';}try{const r=await run(action,data);await loadFnb(true);if(callback)callback(r);else{fbClose();fbRender();showToast(action==='menu.create'?'Menu item added successfully.':action==='menu.edit'?'Menu item updated successfully.':'Order updated successfully.');}}catch(e){error(e,action);}finally{busy=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.innerHTML=original;}}}
fbSaveMenu=id=>{try{const item=menuRow(['name','category','unit','rate','tax'].map(k=>$('fbm_'+k).value));void save(id?'menu.edit':'menu.create',{...item,hsnSac:$('fbm_code').value.trim(),...(id?{id:Number(id)}:{})});}catch(e){error(e,'Menu item');}};
fbBulkSave=()=>{try{const rows=[...$('fbBulkRows').rows].map(row=>[...row.querySelectorAll('input,select')].map(i=>i.value)).filter(r=>r[0]||r[3]).map(menuRow);if(!rows.length)throw valid('Enter at least one complete item.');void save('menu.bulk',{rows},()=>{fbAfterClose(()=>bookingSuccess('Menu Items Saved Successfully',rows.length+' items added',{kind:'upload'}));fbRender();});}catch(e){error(e,'Bulk menu');}};
fbDeleteMenu=async ids=>{if(!ids.length||!await ask('Archive menu items?','Existing kitchen orders keep their original rates.'))return;await save('menu.bulk_archive',{rows:ids.map(id=>({id:Number(id)}))},()=>{fbSelected.clear();fbRender();showToast('Menu items archived.');});};
fbBulkMove=async(ids,status)=>{if(!ids.length)return;if(status==='cancelled'&&!await ask('Cancel kitchen orders?','Selected orders will be cancelled.'))return;await save('fnb.bulk_status',{rows:ids.map(id=>({id:Number(id)})),status},()=>{fbSelected.clear();fbRender();showToast('Order status updated.');});};
function createMenuFromOrder(){
 const hotel=DB_KEY,form=$('fbLines')?.closest('form'),rate=dmFoodRate();if(!form||!can('fnb','create'))return;
 if(rate==null)return showToast('Configure F&B GST in Administration first.',true);
 const cats=fbData().categories||[],units=fbData().units||[],options=v=>[['','Select'],...v.map(x=>[x,x])];
 window.dmOpsHelpers.modal('Create menu item',[
 {key:'name',label:'Item name',type:'text',maxLength:160,wide:true},
 {key:'category',label:'Category',type:'select',options:options(cats)},
 {key:'unit',label:'Unit',type:'select',options:options(units)},
 {key:'rate',label:'Rate before GST (₹)',type:'number',min:'0.01',step:'0.01'},
 {key:'tax',label:'GST % (configured)',type:'text',value:String(rate)}
 ],async v=>{
  if(DB_KEY!==hotel||!form.isConnected||!can('fnb','create'))throw valid('Order is no longer open.');
  const item=menuRow([v.name,v.category,v.unit,v.rate,String(rate)]);
  const result=await run('menu.create',item);
  try{await loadFnb(true);if(DB_KEY!==hotel||!form.isConnected)return;const created=fbData().menu.find(m=>String(m.id)===String(result.id))||fbData().menu.find(m=>m.name===item.name);
  if(!created){showToast('Menu item saved. Refresh the menu to select it.',true);return;}
  let line=fbDraft.findIndex(l=>!l.menuId&&!l.name);if(line<0){line=fbDraft.length;fbDraft.push({name:'',qty:1,rate:0,tax:0,remarks:''});}fbPick(line,created.id);showToast('Menu item created and added to the order.');
  }catch{showToast('Menu item saved. Refresh the menu before retrying.',true);}
 });
 const dialog=[...document.querySelectorAll('dialog[open]')].at(-1),tax=dialog?.querySelector('[name=tax]');if(tax)tax.readOnly=true;
}
const baseOpen=fbOpen;fbOpen=(id,u)=>{baseOpen(id,u);const add=$('fbLines')?.closest('form')?.querySelector('button[onclick*="fbDraft.push"]');if(add&&can('fnb','create')){const create=document.createElement('button');create.type='button';create.className='btn btn-outline-primary btn-sm ms-2';create.textContent='+ Create Item';create.onclick=createMenuFromOrder;add.after(create);}if($('fbBooking')&&u)$('fbBooking').value=u.reservationId?'res:'+u.reservationId:String(u.bookingId??0);const served=$('fbAlreadyServed');if(served){served.closest('label').remove();}for(const key of ['fbOrderedBy','fbPriority','fbInstructions']){const item=$(key);if(item)item.closest('label')?.remove();}for(const item of document.querySelectorAll('.fb-note-cell'))item.hidden=true;};
fbSaveOrder=()=>{try{const select=$('fbBooking');if(!select.value)throw valid('Select a room or restaurant table.');const target=targetValue(select.value),label=[$('fbTableNo')?.value,$('fbRef')?.value].map(clean).filter(Boolean).join(' · ');if(!target.bookingId&&!target.reservationId&&!label)throw valid('Enter a table or customer reference.');if(!fbDraft.length||fbDraft.some(l=>!l.menuId||!Number.isInteger(l.qty)||l.qty<1))throw valid('Select menu items and enter valid quantities.');const items=fbDraft.map(l=>({menuId:Number(l.menuId),qty:units(l.qty)}));const uploadId=fbUploadId;void save(uploadId?'fnb.review_order':'fnb.create',{...target,label,items,...(uploadId?{uploadId}:{})},r=>{fbRender();fbAfterClose(()=>bookingSuccess('Order Created Successfully','KOT-'+String(r.id).padStart(5,'0'),{subtitle:'Kitchen order saved.',actions:[{label:'View KOT',run:()=>fbTicket(String(r.id))}]}));});}catch(e){error(e,'Create KOT');}};
fbFileStore=(op,id,file)=>window.dmKotFile(op,id,file);
const baseUploadOpen=fbUploadOpen;
fbUploadOpen=id=>{baseUploadOpen(id);};
fbUploadSubmit=()=>{}; // File selection starts the shared upload transaction.
window.dmSetupKotUpload=()=>{
 const input=$('fbUpFiles'),select=$('fbUpBooking');if(!input||!select)return;
 const form=input.closest('form');$('fbUpSubmit')?.parentElement.remove();form.onsubmit=e=>e.preventDefault();
 window.dmMountDocumentUpload({input,zone:input.closest('.fb-upload-zone'),original:form,limit:20,
  hotel:()=>DB_KEY,canStart:()=>!busy&&!!select.value&&can('fnb','create'),context:()=>targetValue(select.value),setBusy:v=>{busy=v;},
  put:(id,file)=>fbFileStore('put',id,file),
  register:(hotel,target,id,file)=>window.dmCoreQuery('dm_kot_register_v2',{p_hotel:hotel,p_id:id,p_booking:target.bookingId||null,p_reservation:target.reservationId||null,p_name:file.name,p_reference:''}),
  exists:async(hotel,id)=>(await window.dmCoreQuery('dm_kot_uploads',{p_hotel:hotel})).some(r=>r.id===id),
  refresh:()=>loadFnb(true),
  done:(_,hotel)=>{fbAfterClose(()=>{if(DB_KEY===hotel)fbTab('review');});}
 });
};
fbReview=id=>{const u=fbData().uploads.find(x=>x.id===id&&x.status==='review');if(u)fbOpen(u.reservationId?'res:'+u.reservationId:u.bookingId??0,u);};
fbRejectUpload=async()=>{const id=fbUploadId;if(!id||!await ask('Discard uploaded KOT?','No order or charge will be created.'))return;try{await window.dmCoreQuery('dm_kot_discard',{p_hotel:DB_KEY,p_id:id});await loadFnb(true);fbClose();fbRender();showToast('KOT discarded.');}catch(e){error(e,'Discard KOT');}};
const priorDots=fbRowMenu;fbRowMenu=(button,id)=>{const order=fbData().orders.find(o=>o.id===id);if(fbView==='orders'&&order&&['served','paid'].includes(order.status)&&!order.bookingId&&!order.reservationId){const actions=[['View KOT',()=>fbTicket(id)],['Print KOT',()=>fbPrint(id)]];if(order.status==='served')actions.push(['Record payment',()=>window.dmOpsHelpers.modal('Record restaurant payment',window.dmOpsHelpers.paymentFields,async v=>{await run('fnb.pay',{id:Number(id),...v});await loadFnb(true);fbRender();showToast('Payment recorded.');})]);else actions.push(['View receipt',()=>window.dmOpsHelpers.receipt(order.raw)]);bookingPopup(button,actions);return;}priorDots(button,id);};
// Approved billing detail: no local invoice creation or guesses at GST.
let billSeq=0,billTimer=null,currentQuote=null,invoiceBusy=false;
function billRows(rows){return rows.map(([k,v])=>'<div class="bill-row"><span>'+safeText(k)+'</span><strong>'+safeText(v)+'</strong></div>').join('');}
async function quote(id){
 const seq=++billSeq;currentQuote=null;const submit=$('dmIssueInvoice');if(submit)submit.disabled=true;
 try{const q=await window.dmCoreQuery('dm_invoice_quote',{p_hotel:DB_KEY,p_booking:id,p_discount:dec($('bl_discount').value||'0','discount')});if(seq!==billSeq||currentBookingIdForBilling!==id||!$('billBreakdown'))return;currentQuote=q;
  $('fnbList').innerHTML=q.items.length?'<div class="table-responsive"><table class="table table-sm"><thead><tr><th>F&amp;B / KOT item</th><th>Qty</th><th>Amount</th><th>GST</th></tr></thead><tbody>'+q.items.map(l=>'<tr><td>'+safeText(l.item)+'</td><td>'+l.qty+'</td><td>'+money(l.amount)+'</td><td>'+money(l.gst)+'</td></tr>').join('')+'</tbody></table></div>':'<small class="text-muted">No served F&amp;B orders</small>';
  $('billBreakdown').innerHTML=billRows([['Accommodation',money(q.room)],['Additional charges',money(q.extras)],['Discount','− '+money(q.discount)],['Food & beverage',money(q.food)],['Room GST',q.roomTax===null?'Not configured':money(q.roomTax)],['F&B GST',money(q.foodTax)],['Total',q.total===null?'—':money(q.total)],['Advance received',money(q.advance)],['Balance due',q.outstanding===null?'—':money(q.outstanding)]]);
  $('dmBillValidation').textContent=q.validation||'';$('dmBillTaxConfig').hidden=!q.validation||!/tax policy|GSTIN|GST registration/i.test(q.validation);submit.disabled=false;
 }catch(e){if(seq===billSeq&&$('dmBillValidation')){$('dmBillValidation').textContent=(e.message||'Unable to load invoice preview.').replace(/^DM_VALIDATION:/,'');if(!/^DM_VALIDATION:/.test(e.message||'')&&!e.userSafe)error(e,'Invoice preview');}}
}
openBillingFor=id=>{
 id=Number(id);const existing=DB.invoices.find(i=>i.bookingId===id);if(existing){dmOpenInvoice(existing.id);return;}
 const b=DB.bookings.find(x=>x.id===id&&x.status==='checked_out');if(!b)return showToast('Select a completed stay.',true);
 const g=DB.guests.find(x=>x.id===b.guestId),r=DB.rooms.find(x=>x.id===b.roomId);
 currentBookingIdForBilling=id;dmBillSelected=id;dmBillMode='pending';window.currentNights=Math.max(1,Math.round((Date.parse(b.checkOut)-Date.parse(b.checkIn))/86400000));window.currentRate=b.rate??r?.rate??0;
 $('billingPanel').innerHTML='<div class="d-flex justify-content-between align-items-start"><div><h5 class="mb-1">'+safeText(g?.name||'Guest')+'</h5><small class="text-muted">Checkout billing</small></div><span class="badge text-bg-light">Pending invoice</span></div><div class="dm-bill-stay">'+[['Room',r?.number||'—'],['Check-in',b.checkIn],['Check-out',b.checkOut],['Nights',window.currentNights]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+safeText(v)+'</strong></div>').join('')+'</div><section class="dm-bill-section"><h6>Charges</h6><div id="fnbList" class="mt-2"></div><label class="col-6 small">Discount (₹)<input class="form-control form-control-sm" id="bl_discount" value="0" type="number" min="0" step=".01"></label></section><section class="dm-bill-section"><h6>Invoice summary</h6><div id="billBreakdown">Loading invoice details…</div><p id="dmBillValidation" class="text-danger small mt-2" role="alert"></p><button id="dmBillTaxConfig" class="btn btn-sm btn-outline-primary" hidden>GST registration &amp; room tax settings</button></section><div class="dm-bill-actions"><button id="dmIssueInvoice" class="btn btn-primary" disabled><i class="bi bi-receipt"></i> Generate invoice</button></div>';
 dmShowBillingDetail();$('dmBillTaxConfig').onclick=()=>window.dmCoreTaxConfig();$('bl_discount').oninput=()=>{clearTimeout(billTimer);currentQuote=null;$('dmIssueInvoice').disabled=true;billTimer=setTimeout(()=>quote(id),200);};$('dmIssueInvoice').onclick=()=>generateInvoice(id);void quote(id);
};
generateInvoice=async id=>{if(invoiceBusy||!currentQuote||Number(id)!==currentBookingIdForBilling)return;const q=currentQuote;if(q.validation){const booking=DB.bookings.find(b=>Number(b.id)===Number(id));window.dmSupportError(Object.assign(Error(q.validation),{userSafe:true}),'invoice.issue',undefined,'',{booking:booking?dmBookingReference(booking):null,confirmed:true,reason:q.validation});return;}if(!await ask('Generate invoice?','Issue invoice for '+money(q.total)+'?'))return;invoiceBusy=true;const button=$('dmIssueInvoice');button.disabled=true;button.textContent='Generating…';try{const res=await run('invoice.issue',{bookingId:Number(id),discountPaise:q.discount});try{dmOpenInvoice(Number(res.id));}catch(viewError){window.dmSupportError(viewError,'View invoice',undefined,'Invoice '+res.invoiceNumber+' was saved. Refresh Billing to open it.');return;}bookingSuccess('Invoice Created Successfully',res.invoiceNumber+' · '+money(res.totalPaise),{subtitle:'Invoice saved.',actions:[{label:'View invoice',run:()=>dmOpenInvoice(res.id)}]});}catch(e){error(e,'Generate invoice');if(!e.uncertain)await quote(Number(id));else currentQuote=null;}finally{invoiceBusy=false;if(button.isConnected){button.disabled=!currentQuote;button.textContent='Generate invoice';}}};
dmCreateInvoice=id=>generateInvoice(id);
const previousBack=dmBillingBack;dmBillingBack=()=>{billSeq++;currentQuote=null;clearTimeout(billTimer);previousBack();};

// Restore approved room/guest bulk editors, no client-side writes.
dmBulkOpen=window.dmOriginalBulkOpen;
const bulkForm=$('dmBulkForm');
if(bulkForm){
 const originalAdd=dmBulkAddRow;dmBulkAddRow=()=>{originalAdd();const row=$('dmBulkRows').lastElementChild;if(dmBulkState.module==='guests'&&row){const field=row.querySelector('[data-field="idNum"]');if(field){field.maxLength=4;field.placeholder='Last 4 only';field.setAttribute('aria-label','Last four ID characters only');}}};
 $('dmBulkMasterModal').addEventListener('shown.bs.modal',()=>{if(dmBulkState.module==='guests'){const head=$('dmBulkHead').querySelectorAll('th')[3];if(head)head.textContent='ID type / last 4 characters';}for(const el of $('dmBulkRows').querySelectorAll('[data-field="idNum"]')){el.maxLength=4;el.placeholder='Last 4 only';}});
 bulkForm.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;const module=dmBulkState.module;if(!['rooms','guests'].includes(module)||!can(module,'create'))return;try{
  const values=[...$('dmBulkRows').rows].map(r=>Object.fromEntries([...r.querySelectorAll('[data-field]')].map(x=>[x.dataset.field,clean(x.value)])));
  const rows=values.filter(v=>module==='rooms'?v.number||v.details:v.name||v.mobile||v.idNum).map(v=>{if(module==='rooms'){if(!v.number||!v.type||!v.rate)throw valid('Complete room number, type and rate.');const floor=Number(v.floor||1);if(!Number.isInteger(floor)||floor<0||floor>200)throw valid('Enter a floor between 0 and 200.');return {number:v.number,type:v.type,ratePaise:dec(v.rate,'room rate'),floor,details:v.details||''};}if(!v.name||!v.mobile||v.idNum&&!/^[A-Za-z0-9]{4}$/.test(v.idNum))throw valid('Enter guest name, mobile and at most the last four ID characters.');return {name:v.name,mobile:v.mobile,address:v.address||'',city:v.city||'',district:v.district||'',state:v.state||'',idType:v.idType||'',idLast4:v.idNum||'',gstin:(v.gstin||'').toUpperCase()};});
  if(!rows.length)throw valid('Enter at least one complete record.');busy=true;const b=$('dmBulkSaveButton');b.disabled=true;b.textContent='Saving…';try{const res=await run(module==='rooms'?'room.bulk':'guest.bulk',{rows});window.dmCoreView(()=>{if(module==='rooms'){renderRooms();renderRoomMaster();}else guestReset();});bootstrap.Modal.getOrCreateInstance($('dmBulkMasterModal')).hide();showToast(res.count+' records created.');}finally{busy=false;b.disabled=false;b.textContent=module==='rooms'?'Save rooms':'Save guests';}
 }catch(e){if(e.userSafe)dmBulkError(e.message);else error(e,'Bulk master');}});
}
})();
