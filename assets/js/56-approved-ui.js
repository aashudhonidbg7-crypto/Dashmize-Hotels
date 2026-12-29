/* Approved common document controls and compact register integration. */
function dmDocumentLink(name,action){
 const ext=String(name).split('.').pop().toLowerCase(),icon=ext==='pdf'?'file-earmark-pdf':['png','jpg','jpeg','webp'].includes(ext)?'file-earmark-image':'file-earmark-text',color=ext==='pdf'?'text-danger':['xls','xlsx','csv'].includes(ext)?'text-success':'text-primary';
 return '<button type="button" class="dm-document-link" onclick="'+dmvEscape(action)+'"><i class="bi bi-'+icon+' '+color+'" aria-hidden="true"></i><span>'+dmvEscape(name)+'</span></button>';
}
function dmBindUploadZone(input,limit=20){
 if(!input||input.dataset.dmBound)return;
 const zone=input.closest('.fb-upload-zone')||input.parentElement;input.dataset.dmBound='1';zone.classList.add('dm-browse-zone');input.classList.add('dm-native-file');
 const browse=document.createElement('span');browse.className='dm-browse-action';browse.textContent='or browse files →';
 const caption=zone.querySelector('strong');if(caption){caption.textContent='Drag your documents here';caption.after(browse);}else zone.append(browse);
 const list=document.createElement('div');list.className='dm-upload-selection';zone.after(list);
 function draw(){list.replaceChildren();const files=[...input.files];if(!files.length)return;const summary=document.createElement('small');summary.textContent=files.length+' file(s) selected';list.append(summary);for(const [i,f] of files.entries()){const row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');name.textContent=f.name+' · '+Math.ceil(f.size/1024)+' KB';remove.type='button';remove.className='btn btn-sm';remove.textContent='×';remove.setAttribute('aria-label','Remove '+f.name);remove.onclick=()=>{const dt=new DataTransfer();[...input.files].forEach((x,n)=>{if(i!==n)dt.items.add(x)});input.files=dt.files;draw();};row.append(name,remove);list.append(row);}}
 function check(){if(input.files.length>limit){input.value='';showToast('Select no more than '+limit+' files.',true);}draw();}
 input.addEventListener('change',check);zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('dm-dragging')});zone.addEventListener('dragleave',()=>zone.classList.remove('dm-dragging'));zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('dm-dragging');if(e.dataTransfer?.files.length){input.files=e.dataTransfer.files;check();}});
}
function dmBatchProgress(form,total){
 form.querySelector('.dm-batch-progress')?.remove();const wrap=document.createElement('div');wrap.className='dm-batch-progress';const text=document.createElement('p'),track=document.createElement('progress');track.max=total;track.value=0;track.setAttribute('aria-label','Documents uploaded');wrap.append(text,track);form.append(wrap);
 function update(done){track.value=done;text.textContent=done+' / '+total+' documents uploaded · '+Math.floor(done*100/total)+'%';}update(0);return update;
}
async function fbOpenPrivateFile(kind,id,name,download=false){
 const blob=await (kind==='bill'?window.dmBillFile('get',id):window.dmKotFile('get',id));if(download){fbSaveBlob(blob,name);return;}
 const url=URL.createObjectURL(blob);previewModal(name,'<div id="dmPrivatePreview"></div>');const obj=document.createElement(blob.type==='application/pdf'?'iframe':'img');obj.src=url;obj.title=name;obj.style.cssText='width:100%;height:55vh;object-fit:contain;border:0';byId('dmPrivatePreview').append(obj);byId('v2Modal').addEventListener('hidden.bs.modal',()=>URL.revokeObjectURL(url),{once:true});
}
const dmApprovedFnbRender=fbRender;
fbRender=()=>{
 dmApprovedFnbRender();if(!can('fnb','view'))return;const data=fbData();
 const counts={orders:data.orders.length,kitchen:data.orders.filter(o=>Object.hasOwn(fbNext,o.status)).length,review:data.uploads.filter(u=>u.status==='review').length,uploads:data.uploads.length};
 for(const [i,b] of [...byId('fbTabs').querySelectorAll('button')].entries()){const key=Object.keys(fbViews)[i];if(Object.hasOwn(counts,key))b.textContent=fbViews[key]+' ('+counts[key]+')';}
 if(!['uploads','review'].includes(fbView)||currentUser?.role!=='Owner')return;
 const reviewing=fbView==='review',rows=data.uploads.filter(u=>!reviewing||u.status==='review');
 dmvRegister('fbContent',{key:'kot-'+fbView,showSearch:false,rows,selectable:can('fnb','edit'),export:false,defaultColumns:['name','number','time','room','status'],columns:[
 {key:'name',label:'File',html:u=>dmDocumentLink(u.name,(reviewing?'fbReview':'fbFile')+"('"+u.id+"')")},
 {key:'number',label:'KOT no.',value:u=>u.orderId?'KOT-'+String(u.orderId).padStart(5,'0'):'—'},
 {key:'time',label:'Received date',value:u=>fbDate(u.time),filter:true},
 {key:'room',label:'Room / table',filter:true},
 {key:'status',label:reviewing?'KOT status':'Upload status',value:u=>reviewing?'Needs review':u.status==='discarded'?'Discarded':'Uploaded',filter:true},
 {key:'guest',label:'Guest',value:u=>fbGuest(fbBooking(u.bookingId))},{key:'by',label:'Uploaded by',filter:true}
 ],actions:u=>[['View original',()=>fbFile(u.id)],['Download',()=>fbDownload(u.id)],...(u.status==='review'&&can('fnb','edit')?[['Discard',()=>dmDiscardKots([u])]]:[])],onBulkDelete:dmDiscardKots});
};
async function dmDiscardKots(rows){const eligible=rows.filter(u=>u.status==='review');if(!eligible.length)return showToast('Only unprocessed KOTs may be discarded.',true);if(!await dashmizeDeleteConfirm('Discard '+eligible.length+' KOT upload(s)?','No kitchen order will be created.'))return;const hotel=DB_KEY;let saved=0;try{for(const u of eligible){if(DB_KEY!==hotel)break;await window.dmCoreQuery('dm_kot_discard',{p_hotel:hotel,p_id:u.id});saved++;}}finally{await window.dmReloadFnb(true);fbRender();showToast(saved+' KOT upload(s) discarded.');}}
const dmApprovedKotOpen=fbUploadOpen;
fbUploadOpen=id=>{dmApprovedKotOpen(id);const select=byId('fbUpBooking');if(!select)return;const ref=byId('fbUpReference');if(ref)ref.closest('label').hidden=true;select.closest('label').className='col-12';select.replaceChildren(new Option('Select room / table',''));
 const rooms=document.createElement('optgroup');rooms.label='Occupied rooms';DB.bookings.filter(b=>b.status==='checked_in').forEach(b=>rooms.append(new Option(fbRoom(b)+' · '+fbGuest(b),String(b.id))));if(rooms.children.length)select.append(rooms);
 const tables=document.createElement('optgroup');tables.label='Occupied restaurant tables';dmvData().reservations.filter(r=>r.kind===2&&r.status==='in_use'&&r.date===dmvToday()).forEach(r=>tables.append(new Option((dmResBy(r.kind,r.resourceId)?.name||'Table')+' · '+r.guest,'res:'+r.id)));if(tables.children.length)select.append(tables);
 if(id)select.value=String(id);dmBindUploadZone(byId('fbUpFiles'),20);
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
