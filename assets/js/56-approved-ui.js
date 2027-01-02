/* Approved common document controls and compact register integration. */
function dmDocumentLink(name,action){
 const ext=String(name).split('.').pop().toLowerCase(),icon=ext==='pdf'?'file-earmark-pdf':['png','jpg','jpeg','webp'].includes(ext)?'file-earmark-image':'file-earmark-text',color=ext==='pdf'?'text-danger':['xls','xlsx','csv'].includes(ext)?'text-success':'text-primary';
 return '<button type="button" class="dm-document-link" onclick="'+dmvEscape(action)+'"><i class="bi bi-'+icon+' '+color+'" aria-hidden="true"></i><span>'+dmvEscape(name)+'</span></button>';
}
async function fbOpenPrivateFile(kind,id,name,download=false){
 const blob=await (kind==='bill'?window.dmBillFile('get',id):window.dmKotFile('get',id));if(download){fbSaveBlob(blob,name);return;}
 previewModal(name,'<div id="dmPrivatePreview"></div>');await window.dmViewDocument(byId('dmPrivatePreview'),blob,name);
}
const dmApprovedFnbRender=fbRender;
fbRender=()=>{
 dmApprovedFnbRender();if(!can('fnb','view'))return;const data=fbData();
 const counts={orders:data.orders.length,kitchen:data.orders.filter(o=>Object.hasOwn(fbNext,o.status)).length,review:data.uploads.filter(u=>u.status==='review').length,uploads:data.uploads.length};
 for(const [i,b] of [...byId('fbTabs').querySelectorAll('button')].entries()){const key=Object.keys(fbViews)[i];if(Object.hasOwn(counts,key))b.textContent=fbViews[key]+' ('+counts[key]+')';}
 if(!['uploads','review'].includes(fbView)||currentUser?.role!=='Owner')return;
 const reviewing=fbView==='review',rows=data.uploads.filter(u=>!reviewing||u.status==='review');
 dmvRegister('fbContent',{key:'kot-'+fbView,showSearch:true,rows,selectable:false,export:false,defaultColumns:['name','number','time','room','status'],columns:[
 {key:'name',label:'File',html:u=>dmDocumentLink(u.name,(reviewing?'fbReview':'fbFile')+"('"+u.id+"')")},
 {key:'number',label:'KOT no.',value:u=>u.orderId?'KOT-'+String(u.orderId).padStart(5,'0'):'—'},
 {key:'time',label:'Received date',value:u=>fbDate(u.time),filter:true},
 {key:'room',label:'Room / table',filter:true},
 {key:'status',label:reviewing?'KOT status':'Upload status',value:u=>reviewing?'Needs review':u.status==='discarded'?'Discarded':'Uploaded',filter:true},
 {key:'guest',label:'Guest',value:u=>fbGuest(fbBooking(u.bookingId))},{key:'by',label:'Uploaded by',filter:true}
 ],actions:u=>[['View original',()=>fbFile(u.id)],['Download',()=>fbDownload(u.id)]]});if(!reviewing)dmSheetHistory(byId('fbContent'),'fnb');
};
async function dmDiscardKots(rows){const eligible=rows.filter(u=>u.status==='review');if(!eligible.length)return showToast('Only unprocessed KOTs may be discarded.',true);if(!await dashmizeDeleteConfirm('Discard '+eligible.length+' KOT upload(s)?','No kitchen order will be created.'))return;const hotel=DB_KEY;let saved=0;try{for(const u of eligible){if(DB_KEY!==hotel)break;await window.dmCoreQuery('dm_kot_discard',{p_hotel:hotel,p_id:u.id});saved++;}}finally{await window.dmReloadFnb(true);fbRender();showToast(saved+' KOT upload(s) discarded.');}}
const dmApprovedKotOpen=fbUploadOpen;
fbUploadOpen=id=>{dmApprovedKotOpen(id);const select=byId('fbUpBooking');if(!select)return;const ref=byId('fbUpReference');if(ref)ref.closest('label').hidden=true;select.closest('label').className='col-12';select.replaceChildren(new Option('Select room / table',''));
 const rooms=document.createElement('optgroup');rooms.label='Occupied rooms';DB.bookings.filter(b=>b.status==='checked_in').forEach(b=>rooms.append(new Option(fbRoom(b)+' · '+fbGuest(b),String(b.id))));if(rooms.children.length)select.append(rooms);
 const tables=document.createElement('optgroup');tables.label='Occupied restaurant tables';dmvData().reservations.filter(r=>r.kind===2&&r.status==='in_use'&&r.date===dmvToday()).forEach(r=>tables.append(new Option((dmResBy(r.kind,r.resourceId)?.name||'Table')+' · '+r.guest,'res:'+r.id)));if(tables.children.length)select.append(tables);
 if(id)select.value=String(id);window.dmSetupKotUpload();
};
const dmApprovedReview=fbReview;
fbReview=id=>{dmApprovedReview(id);const form=byId('fbBooking')?.closest('form');if(!form)return;const queue=fbData().uploads.filter(u=>u.status==='review'),i=queue.findIndex(u=>u.id===id);if(i<0)return;const bar=document.createElement('div');bar.className='dm-review-nav';const previous=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span');previous.type=next.type='button';previous.className=next.className='btn btn-sm btn-outline-secondary';previous.innerHTML='<i class="bi bi-chevron-left"></i>';next.innerHTML='<i class="bi bi-chevron-right"></i>';previous.disabled=i===0;next.disabled=i===queue.length-1;label.textContent='Documents '+(i+1)+' of '+queue.length;const go=async n=>{if(await dashmizeDeleteConfirm('Open another document?','Unsaved changes to this review will be lost.'))fbReview(queue[n].id);};previous.onclick=()=>go(i-1);next.onclick=()=>go(i+1);bar.append(previous,label,next);form.prepend(bar);};
function dmCurrentFy(){const day=dmvToday();return Number(day.slice(0,4))-(Number(day.slice(5,7))<4?1:0);}
async function dmFinancialYearDialog(){
 const hotel=DB_KEY,y=dmCurrentFy(),selected=await window.dmCoreQuery('dm_financial_year',{p_hotel:hotel});
 if(hotel!==DB_KEY)return;
 dmvForm('Financial year',[{name:'year',label:'Your reporting financial year',value:String(selected),options:[y,y-1].map(n=>[String(n),n+'–'+String(n+1).slice(2)])}],async v=>{if(hotel!==DB_KEY)return 'Hotel changed. Open settings again.';await window.dmCoreQuery('dm_set_financial_year',{p_hotel:hotel,p_year:Number(v.year)});window.dmApplyReportYear?.(Number(v.year));showToast('Financial year updated successfully.');},{width:'370px'});
}
const dmApprovedBusinessHub=dmBusinessHub;
dmBusinessHub=()=>{dmApprovedBusinessHub();const grid=byId('page-business')?.querySelector('.dmv-settings-grid');if(!grid)return;const b=document.createElement('button');b.className='dmv-settings-card';b.innerHTML='<i class="bi bi-calendar3"></i><span><b>Financial year</b><small>Your reporting period</small></span><i class="bi bi-chevron-right"></i>';b.onclick=()=>dmFinancialYearDialog().catch(e=>window.dmSupportError(e,'Financial year'));grid.append(b);};
const dmPriorCategories=fbCategories,dmPriorUnits=dmUnits;
fbCategories=()=>currentUser?.role==='Owner'?fbData().categories||[]:dmPriorCategories();
dmUnits=()=>currentUser?.role==='Owner'?fbData().units||[]:dmPriorUnits();
async function dmCatalogEdit(kind,action,button){
 const hotel=DB_KEY,values=kind==='category'?fbCategories():dmUnits(),label=kind==='category'?'Category':'Unit';
 if(action!=='add'&&!values.length)return showToast('No '+kind+' to manage.',true);
 const fields=action==='add'?[{name:'name',label:label+' name',required:true}]:[{name:'name',label:label,options:values.map(x=>[x,x]),required:true},...(action==='rename'?[{name:'next',label:'New name',required:true}]:[])];
 dmvForm((action==='add'?'Add ':action==='rename'?'Rename ':'Delete ')+kind,fields,async v=>{
  if(hotel!==DB_KEY)return 'Hotel changed; reopen the form.';
  await window.dmCoreQuery('dm_menu_catalog_change',{p_hotel:hotel,p_kind:kind,p_action:action,p_name:v.name,p_new:v.next||''});await window.dmReloadFnb(true);
  const select=byId(kind==='category'?'fbm_category':'fbm_unit');if(select){const value=action==='rename'?v.next:action==='add'?v.name:select.value;select.innerHTML=kind==='category'?fbCategoryOptions(value):dmUnitOptions(value);}
  if(byId('page-fnb').classList.contains('active'))fbRender();showToast(label+(action==='add'?' added':action==='rename'?' updated':' deleted')+' successfully.');
 },{width:'370px'});
}
fbCategoryPopup=(button)=>bookingPopup(button,[...(can('fnb','create')?[['Add category',()=>dmCatalogEdit('category','add',button)]]:[]),...(can('fnb','edit')?[['Edit category',()=>dmCatalogEdit('category','rename',button)],['Delete category',()=>dmCatalogEdit('category','archive',button)]]:[])]);
dmUnitPopup=(button)=>bookingPopup(button,[...(can('fnb','create')?[['Add unit',()=>dmCatalogEdit('unit','add',button)]]:[]),...(can('fnb','edit')?[['Edit unit',()=>dmCatalogEdit('unit','rename',button)],['Delete unit',()=>dmCatalogEdit('unit','archive',button)]]:[])]);

/* Restaurant GST: persisted, audited, and enforced by the same order backend. */
dmFoodRate=(date=new Date())=>{
 const state=window.dmFoodGstCache?.get(DB_KEY);if(!state)return null;
 const year=Number(dmFoodFY(date).slice(0,4));if(year===state.currentYear)return state.currentRateBps==null?null:state.currentRateBps/100;
 const policy=state.policies?.find(p=>p.year===year);return !policy?null:policy.classification==='specified'?18:policy.classification==='ordinary'?5:0;
};
dmFoodTaxSettings=async()=>{
 if(!dmCanFoodTax())return showToast('Owner access required.',true);
 const hotel=DB_KEY;
 try{
  const state=await window.dmCoreQuery('dm_food_gst_settings',{p_hotel:hotel});if(DB_KEY!==hotel)return;
  window.dmFoodGstCache.set(hotel,state);
  const years=[state.currentYear,state.currentYear-1].filter(y=>y>=2025),title=y=>y+'–'+String(y+1).slice(-2);
  const options=[['','Select classification'],['ordinary','Ordinary premises · 5%'],['specified','Specified premises · 18%'],['unregistered','Not registered · 0%']];
  const saved=y=>state.policies.find(p=>p.year===Number(y))?.classification||'';
  const scope=document.createElement('input');scope.type='checkbox';scope.required=true;
  const dialog=dmvForm('F&B GST settings',[
   {name:'year',label:'Financial year',value:String(years[0]),options:years.map(y=>[String(y),title(y)]),wide:true},
   {name:'classification',label:'Restaurant premises classification',required:true,value:saved(years[0]),options,wide:true}
  ],async v=>{
   if(hotel!==DB_KEY)return 'Hotel changed. Reopen Business Settings.';
   if(!scope.checked)return 'Confirm that the classification and menu scope are correct.';
   const updated=await window.dmCoreQuery('dm_set_food_gst_settings',{p_hotel:hotel,p_year:Number(v.year),p_classification:v.classification,p_confirm_scope:true});
   if(hotel!==DB_KEY)return 'Settings saved for the previous hotel. Reopen Business Settings.';
   window.dmFoodGstCache.set(hotel,updated);try{await window.dmReloadFnb(true);}catch(e){showToast('Settings saved. Refresh F&B to view the new rate.');return;}
   if(byId('page-fnb').classList.contains('active'))fbRender();
   showToast('F&B GST settings saved successfully.');
  },{width:'460px'});
  const fields=dialog.querySelector('.dmv-form-grid'),year=dialog.querySelector('[name=year]'),classification=dialog.querySelector('[name=classification]');
  const status=document.createElement('p');status.className='wide small text-muted mb-0';
  const note=document.createElement('p');note.className='wide small text-muted mb-0';note.textContent='For restaurant services only. Ordinary premises: 5% without ITC; specified premises: 18% with ITC. Confirm prior-year accommodation supply or a valid declaration. Alcohol and separately classified goods must not be included. Existing KOTs and invoices retain their saved amounts.';
  const label=document.createElement('label');label.className='wide d-flex align-items-start gap-2';label.append(scope,document.createTextNode('I confirm this classification and that the F&B menu contains restaurant-service supplies only.'));
  fields.append(status,note,label);
  const refresh=()=>{const current=Number(year.value)===state.currentYear,allowed=current&&state.registration==='regular'?options.filter(([k])=>k!=='unregistered'):current&&state.registration==='unregistered'?options.filter(([k])=>!k||k==='unregistered'):options;
   classification.replaceChildren(...allowed.map(([k,v])=>new Option(v,k)));classification.value=saved(year.value);scope.checked=false;
   status.textContent=current?'GST registration: '+(state.registration==='regular'?'Regular':state.registration==='unregistered'?'Not registered':'Not confirmed — complete GST registration settings first.'):'Historical classification only; previous orders are not recalculated.';
  };year.onchange=refresh;refresh();
 }catch(e){if(e?.userSafe||/^DM_VALIDATION:/.test(e?.message||''))showToast(e.message.replace(/^DM_VALIDATION:/,''),true);else window.dmSupportError(e,'F&B GST settings');}
};
dmFoodTaxQuick=dmFoodTaxSettings;
const dmFoodMenuBase=fbMenu;
fbMenu=id=>{dmFoodMenuBase(id);
 const label=document.createElement('label');label.className='col-md-6';label.textContent='HSN / SAC';
 const code=document.createElement('input');code.className='form-control';code.id='fbm_code';code.maxLength=8;code.pattern='[0-9]{4}([0-9]{2}){0,2}';code.inputMode='numeric';
 code.value=fbData().menu.find(x=>String(x.id)===String(id))?.hsnSac||'';label.append(code);byId('fbm_name').closest('.row').append(label);
 const tax=byId('fbm_tax'),rate=dmFoodRate();if(tax&&rate!==null){tax.value=rate;tax.readOnly=true;tax.title='Set in Business Settings → F&B GST settings';}};
const dmFoodBulkBase=fbBulkAddRow;
fbBulkAddRow=()=>{dmFoodBulkBase();const tax=byId('fbBulkRows')?.lastElementChild?.querySelector('.dm-food-rate'),rate=dmFoodRate();if(tax&&rate!==null){tax.value=rate;tax.readOnly=true;}};
