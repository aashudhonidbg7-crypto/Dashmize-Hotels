/* Resource-specific records. Room stays remain in the existing booking system. */
let dmResourceKind=0,dmResourceDetailId=null,dmResourceDate=dmvToday(),dmRestaurantFilter='',dmResourceDetailTab='overview';
const dmResourceNames=['Room Management','Banquet Management','Restaurant Management'];
function dmResourceInit(){
 const d=dmvData();if(d.resourcesInitialised)return d;
 for(const r of DB.rooms.filter(r=>!dmIsHotelRoom(r))){if(/restaur/i.test(r.type)){if(d.restaurantMasterConnected)continue;let outlet=d.restaurants.find(x=>x.name==='Hotel Restaurant');if(!outlet){outlet={id:dmvId(),name:'Hotel Restaurant',floor:String(r.floor||''),notes:''};d.restaurants.push(outlet)}d.tables.push({id:dmvId(),name:'Table '+r.number,restaurantId:outlet.id,floor:r.floor,capacity:4,active:true,legacyId:r.id});}else d.banquets.push({id:dmvId(),name:'Banquet '+r.number,floor:String(r.floor||''),capacity:100,rate:+r.rate||0,active:true,notes:r.details||'',legacyId:r.id});}
 if(!d.restaurantMasterConnected&&!DB.settings.legalName&&DB.rooms.length&&d.banquets.length===0&&d.restaurants.length===0){d.banquets.push({id:dmvId(),name:'Grand Banquet Hall',floor:'1',capacity:100,rate:25000,active:true,notes:'Demo venue'});let id=dmvId();d.restaurants.push({id,name:'Hotel Restaurant',floor:'Ground',notes:'Demo outlet'});for(let i=1;i<=8;i++)d.tables.push({id:dmvId(),restaurantId:id,name:'Table '+String(i).padStart(2,'0'),capacity:i<=4?4:6,active:true});}
 d.resourcesInitialised=true;return d;
}
function dmResourceRows(k=dmResourceKind){const d=dmResourceInit();return k===0?DB.rooms.filter(dmIsHotelRoom):k===1?d.banquets:d.tables.filter(x=>!dmRestaurantFilter||x.restaurantId===dmRestaurantFilter);}
function dmResBy(k,id){return dmResourceRows(k).find(x=>String(x.id)===String(id))|| (k===2?dmvData().tables.find(x=>String(x.id)===String(id)):null);}
function dmResName(k,r){return k===0?'Room '+r.number:r.name;}
function dmResReservations(k,id){return dmvData().reservations.filter(x=>x.kind===k&&String(x.resourceId)===String(id));}
function dmResStatus(k,r){if(k===0)return r.status;if(r.active===false)return 'inactive';const rows=dmResReservations(k,r.id).filter(x=>x.date===dmResourceDate);return rows.some(x=>x.status==='in_use')?'occupied':rows.some(x=>x.status==='confirmed')?'booked':'available';}
function dmResourceSwitch(dir){dmResourceKind=({0:2,2:1,1:0})[dmResourceKind]??0;dmResourceDetailId=null;dmResourceDetailTab='overview';renderRooms();}
function dmResourceOpen(id){dmResourceDetailId=String(id);dmResourceDetailTab='overview';renderRooms();if(can('fnb','view'))void window.dmReloadFnb?.().then(()=>{if(dmResourceDetailId===String(id))renderRooms();}).catch(e=>window.dmSupportError(e,'resource details'));}
function dmResourceBack(){dmResourceDetailId=null;renderRooms();}
function renderRooms(){
 const grid=byId('roomGrid');if(!grid)return;
 const d=dmResourceInit();if(dmRestaurantFilter&&!d.restaurants.some(x=>x.id===dmRestaurantFilter))dmRestaurantFilter='';const k=dmResourceKind,detail=dmResourceDetailId&&dmResBy(k,dmResourceDetailId);
 byId('dmResourceTitle').textContent=dmResourceNames[k];
 byId('dmResourcePrev').hidden=true;byId('dmResourceNext').hidden=false;const next=({0:2,2:1,1:0})[k];byId('dmResourceNext').title='Next: '+dmResourceNames[next];byId('dmResourceNext').setAttribute('aria-label','Next: '+dmResourceNames[next]);
 byId('dmResourceTools').innerHTML=detail?'':k===0?'': '<div class="d-flex gap-2 align-items-center mb-3 flex-wrap"><label class="small text-muted">Availability date <input type="date" class="form-control form-control-sm" value="'+dmResourceDate+'" onchange="dmResourceDate=this.value;renderRooms()"></label>'+(k===2?'<label class="small text-muted">Restaurant <select class="form-select form-select-sm" onchange="dmRestaurantFilter=this.value;renderRooms()"><option value="">All restaurants</option>'+d.restaurants.map(r=>'<option value="'+r.id+'" '+(r.id===dmRestaurantFilter?'selected':'')+'>'+dmvEscape(r.name)+'</option>').join('')+'</select></label>':'')+'</div>';
 grid.hidden=!!detail;byId('dmResourceDetail').hidden=!detail;
 if(detail){dmRenderResourceDetail(k,detail);return;}
 grid.innerHTML=dmResourceRows().map(r=>{const st=dmResStatus(k,r),out=d.restaurants.find(x=>x.id===r.restaurantId);return '<button type="button" class="room-card dm-resource-card '+(st==='available'?'vacant':st)+'" onclick="dmResourceOpen(\''+r.id+'\')"><div class="d-flex justify-content-between align-items-center"><b>'+dmvEscape(k===0?r.number:r.name)+'</b>'+dmvStatus(st)+'</div><div class="text-muted small">'+dmvEscape(k===0?r.type+' · Floor '+r.floor:k===1?'Floor '+r.floor+' · '+r.capacity+' guests':(out?.name||'Restaurant')+' · '+r.capacity+' seats')+'</div><div class="small mt-1">'+(k<2?dmvMoney(r.rate)+(k===1?' / slot':''):'Floor '+dmvEscape(out?.floor||'—'))+'</div></button>'}).join('')||'<div class="text-muted p-4">No records yet. Use Master to configure resources.</div>';
}
function dmResourceMaster(){
 if(dmResourceKind===0)return openRoomMasterModal();if(!can('rooms','create')&&!can('rooms','edit'))return;
 const k=dmResourceKind,d=dmvData();
 previewModal(dmResourceNames[k]+' · Master','<div class="d-flex justify-content-start gap-2 mb-3">'+(can('rooms','create')?(k===2?dmResourceSplit('restaurant','Add restaurant','dmResOutlet()'):'')+dmResourceSplit(k===1?'banquet':'table',k===1?'Add banquet':'Add table','dmResEdit('+k+')'):'')+'</div><div id="dmResMasterList"></div>'+(k===2?dmvSection('Restaurants',dmvSimpleTable(['Restaurant','Floor','Actions'],d.restaurants.map(r=>[dmvEscape(r.name),dmvEscape(r.floor),'<button class="btn btn-sm btn-outline-secondary" onclick="dmResOutlet(\''+r.id+'\')">Edit</button>']))):''));

 dmRenderResMaster(k);
}
function dmRenderResMaster(k){const el=byId('dmResMasterList');if(!el)return;dmvRegister(el,{key:'resources-'+k,rows:k===1?dmvData().banquets:dmvData().tables,columns:[{key:'name',label:'Name'},{key:'capacity',label:'Capacity'},{key:'floor',label:k===1?'Floor':'Restaurant',value:r=>k===1?r.floor:dmvData().restaurants.find(x=>x.id===r.restaurantId)?.name,filter:true},{key:'active',label:'Status',value:r=>r.active===false?'Inactive':'Active',filter:true}],actions:r=>[['Edit',()=>dmResEdit(k,r.id)],['View details',()=>{bootstrap.Modal.getInstance(byId('v2Modal'))?.hide();dmResourceOpen(r.id)}]],selectable:false});}
async function dmResMasterSave(action,input,success,after){
 try{
  if(!window.dmCoreCommand){window.dmSupportError?.(Error('Restaurant service unavailable'),action);return false;}
  const result=await window.dmCoreCommand(action,input);
  window.dmCoreView(()=>{renderRooms();if(byId('dmResMasterList')&&byId('v2Modal')?.classList.contains('show'))dmResourceMaster();});
  if(success)showToast(success);if(after)setTimeout(()=>after(result),60);
 }catch(e){if(e.userSafe)return e.message;if(!e.reported)window.dmSupportError?.(e,action);return false;}
}
function dmResOutlet(id){
 const r=dmvData().restaurants.find(x=>x.id===id);if(id&&!r)return;if(!can('rooms',r?'edit':'create'))return;
 dmvForm(r?'Edit restaurant':'Add restaurant',[{name:'name',label:'Restaurant name',value:r?.name,required:true},{name:'floor',label:'Floor / location',value:r?.floor,required:true},{name:'notes',label:'Notes',type:'textarea',wide:true,value:r?.notes}],v=>{
  if(!v.name.trim()||!v.floor.trim())return 'Enter restaurant name and location.';
  if(v.name.trim().length>100||v.floor.trim().length>100||v.notes.length>1000)return 'Name, location or notes are too long.';
  return dmResMasterSave(r?'restaurant.edit':'restaurant.create',{...(r?{id:r.id}:{}),name:v.name.trim(),floor:v.floor.trim(),notes:v.notes},r?'Restaurant updated successfully.':'Restaurant added successfully.');
 });
}
function dmResEdit(k,id){
 const d=dmvData(),r=id?dmResBy(k,id):null;if(id&&!r)return;if(!can('rooms',r?'edit':'create'))return;
 let fields=[{name:'name',label:k===1?'Banquet name':'Table name / number',value:r?.name,required:true},{name:'capacity',label:k===1?'Guest capacity':'Seats',type:'number',min:1,max:k===2?1000:10000,value:r?.capacity||4,required:true}];
 if(k===1)fields.push({name:'floor',label:'Floor / location',value:r?.floor,required:true},{name:'rate',label:'Slot rate (₹)',type:'number',step:'0.01',min:0,value:r?.rate||0,required:true});
 else if(d.restaurants.length)fields.push({name:'restaurantId',label:'Restaurant',options:[['','Select restaurant'],...d.restaurants.map(x=>[x.id,x.name])],value:r?.restaurantId||dmRestaurantFilter||(d.restaurants.length===1?d.restaurants[0].id:''),required:true});
 else fields.push({name:'restaurantName',label:'Restaurant name',placeholder:'Main Restaurant',required:true},{name:'restaurantFloor',label:'Floor / location',required:true});
 fields.push({name:'active',label:'Status',options:[['yes','Active'],['no','Inactive']],value:r?.active===false?'no':'yes'},{name:'notes',label:'Notes',wide:true,type:'textarea',value:r?.notes});
 dmvForm((r?'Edit ':'Add ')+(k===1?'banquet':'table'),fields,v=>{
  if(!v.name.trim())return 'Enter a name.';
  if(!Number.isInteger(+v.capacity)||+v.capacity<1||+v.capacity>(k===2?1000:10000))return 'Enter a valid capacity.';
  if(v.active==='no'&&r&&dmResReservations(k,id).some(x=>['in_use','confirmed'].includes(x.status)&&x.date>=dmvToday()))return 'Cancel or complete reservations before deactivating.';
  if(k===2){
   if(v.name.trim().length>100||v.notes.length>1000)return 'Name or notes are too long.';
   if(!v.restaurantId&&(!v.restaurantName?.trim()||!v.restaurantFloor?.trim()))return 'Enter restaurant name and location.';
   if(v.restaurantName?.trim().length>100||v.restaurantFloor?.trim().length>100)return 'Restaurant name or location is too long.';
   const data={...(r?{id:r.id}:{}),name:v.name.trim(),capacity:+v.capacity,active:v.active==='yes',notes:v.notes,...(v.restaurantId?{restaurantId:v.restaurantId}:{restaurantName:v.restaurantName.trim(),restaurantFloor:v.restaurantFloor.trim()})};
   return dmResMasterSave(r?'table.edit':'table.create',data,r?'Table updated successfully.':'Table added successfully.');
  }
  if(!v.floor.trim()||!/^\d+(\.\d{1,2})?$/.test(v.rate)||!Number.isSafeInteger(Math.round(+v.rate*100)))return 'Enter a valid location and rate.';
  return dmResMasterSave(r?'banquet.edit':'banquet.create',{...(r?{id:r.id}:{}),name:v.name.trim(),floor:v.floor.trim(),capacity:+v.capacity,ratePaise:Math.round(+v.rate*100),active:v.active==='yes',notes:v.notes},r?'Banquet updated successfully.':'Banquet added successfully.');
 });
}
async function dmMasterEvents(kind){
 const hotel=DB_KEY;
 if(currentUser?.role!=='Owner')return [];
 const events=await window.dmCoreQuery('dm_audit_events',{p_hotel:hotel,p_limit:500});
 if(DB_KEY!==hotel||currentUser?.role!=='Owner')throw Error('Workspace changed');
 const pattern=[/^(?:core\.)?room[._]/,/^(?:core\.)?banquet[._]/,/^(?:core\.)?(?:restaurant|table)[._]/][kind];
 return events.filter(e=>pattern.test(e.event_type)).map(e=>{
  const id=e.details?.recordId??e.details?.roomId;
  const ref=kind===0&&id!=null?DB.rooms.find(r=>String(r.id)===String(id))?.number:null;
  const who=(DB.users||[]).find(u=>e.actor_id&&(u.id===e.actor_id||u.user_id===e.actor_id));
  return [ref??(id!=null?'#'+id:'—'),new Date(e.occurred_at).toLocaleString('en-IN'),who?.name||(e.actor_id?'User '+e.actor_id.slice(0,8):'System'),roomLabel(e.event_type.replace(/^core\./,'').replaceAll('.',' ')),e.details?.revision!=null?'Revision '+e.details.revision:'—'];
 });
}
async function dmResourceLogs(){
 const k=dmResourceKind;if(k===0)return roomLogs();
 if(!can('rooms','view'))return;
 previewModal(dmResourceNames[k]+' · Activity Logs','<div id="dmMasterHistory">Loading history…</div>');
 const host=byId('dmMasterHistory');
 try{
  const rows=await dmMasterEvents(k);
  if(!host.isConnected)return;
  const local=(dmvData().activity||[]).filter(x=>x.area===dmResourceNames[k]).reverse().map(x=>[x.ref,fbDate(x.date),x.by,x.action,'—']);
  host.innerHTML=dmvSimpleTable(['Reference','Date & time','By','Activity','Details'],rows.concat(local).map(row=>row.map(dmvEscape)));
 }catch{if(host.isConnected)host.textContent='Could not load change history. Reopen to retry.';}
}

function dmResReserve(k,id){
 if(!can('rooms','edit')||!can('bookings','create'))return;const r=dmResBy(k,id);if(!r||r.active===false)return showToast('Resource is inactive.',true);
 dmvForm(k===1?'Reserve banquet':'Reserve table',[{name:'guest',label:'Guest / event name',required:true,wide:true},{name:'phone',label:'Contact number',type:'tel'},{name:'date',label:'Date',type:'date',value:dmResourceDate,min:dmvToday(),required:true},{name:'start',label:'Start time',type:'time',value:'12:00',required:true},{name:'end',label:'End time',type:'time',value:'14:00',required:true},{name:'people',label:'Guests',type:'number',min:1,max:r.capacity,value:Math.min(2,r.capacity),required:true},{name:'rate',label:'Venue charge (₹, before tax)',type:'number',min:0,step:'0.01',value:k===1?r.rate:0,required:true},{name:'status',label:'Status',options:[['confirmed','Booked'],['in_use','In use']]},{name:'notes',label:'Requirements / notes',wide:true,type:'textarea'}],v=>{
  if(!v.guest.trim()||v.end<=v.start||!/^\d+(\.\d{1,2})?$/.test(v.rate))return 'Enter a guest, valid time range and charge.';
  if(!Number.isInteger(+v.people)||+v.people<1||+v.people>r.capacity)return 'Check the guest capacity.';
  return dmResMasterSave('resource.reserve',{kind:k,resourceId:r.id,guest:v.guest.trim(),phone:v.phone,date:v.date,start:v.start,end:v.end,people:+v.people,ratePaise:Math.round(+v.rate*100),status:v.status,notes:v.notes},null,()=>bookingSuccess('Reservation Confirmed Successfully',dmResName(k,r)+' · '+v.date+' · '+v.start+'–'+v.end,{subtitle:'Reservation saved.'}));
 });
}
async function dmResChange(id,status){
 if(!can('rooms','edit')||!can('bookings','edit'))return;
 if(status==='cancelled'&&!await dashmizeDeleteConfirm('Cancel reservation?','This reservation will be cancelled.'))return;
 const result=await dmResMasterSave('resource.status',{id,status},status==='in_use'?'Reservation started successfully.':status==='cancelled'?'Reservation cancelled successfully.':'Reservation completed successfully.');
 if(typeof result==='string')showToast(result,true);
}
async function dmResBill(id){
 const d=dmvData(),x=d.reservations.find(a=>a.id===id);if(!x||!can('billing','create')||!can('paymentManagement','create')||x.status==='cancelled')return;
 const old=d.resourceBills.find(b=>b.reservationId===id);if(old)return dmResBillView(old.id);
 try{await window.dmReloadFnb?.(true);}catch(e){window.dmSupportError(e,'resource billing');return;}
 if(fbData().orders.some(o=>o.reservationId===id&&Object.hasOwn(fbNext,o.status))||fbData().uploads.some(u=>u.reservationId===id&&u.status==='review'))return showToast('Resolve open KOTs and uploads before billing.',true);
 const t=fbTotals(fbData().orders.filter(o=>o.reservationId===id&&o.status==='served').flatMap(o=>o.lines));
 if(!x.rate&&!t.amount)return dmResChange(id,'completed');
 const dialog=dmvForm('Settle reservation',[{name:'tax',label:'Venue GST rate % (confirm applicable rate)',type:'number',min:0,max:100,step:'.01',value:x.rate?'':0,required:true},{name:'paid',label:'Full payment received (₹)',type:'number',min:0,step:'.01',value:fbRound(x.rate+t.amount+t.gst),required:true},{name:'mode',label:'Payment mode',options:['Cash','UPI','Net Banking','Card']},{name:'ref',label:'Payment reference'}],v=>{
  if(!/^\d+(\.\d{1,2})?$/.test(v.tax)||!/^\d+(\.\d{1,2})?$/.test(v.paid))return 'Enter the GST rate and full amount received.';
  const tot=fbRound(x.rate+fbRound(x.rate*+v.tax/100)+t.amount+t.gst);
  if(+v.paid!==tot)return 'Full payment required: '+dmvMoney(tot)+'.';
  if(v.mode!=='Cash'&&!v.ref.trim())return 'Enter a payment reference.';
  return dmResMasterSave('resource.bill',{id,taxBps:Math.round(+v.tax*100),paidPaise:Math.round(+v.paid*100),mode:v.mode,reference:v.ref},null,r=>{void window.dmReloadFnb?.(true);dmResBillView(String(r.id));});
 },{submit:'Record payment'});
 const form=dialog.querySelector('form'),tax=form.elements.tax,paid=form.elements.paid,summary=document.createElement('div');summary.className='wide text-muted small';form.querySelector('.dmv-form-grid').prepend(summary);
 function calculate(){const total=fbRound(x.rate+fbRound(x.rate*(+tax.value||0)/100)+t.amount+t.gst);summary.textContent='Venue '+dmvMoney(x.rate)+' · F&B '+dmvMoney(t.amount+t.gst)+' · Total '+dmvMoney(total);paid.value=total.toFixed(2);}tax.addEventListener('input',calculate);calculate();
}
function dmResBillView(id){const b=dmvData().resourceBills.find(x=>String(x.id)===String(id));if(!b)return;previewModal('Settlement Receipt · '+b.number,'<div class="p-3"><h4>'+dmvEscape(DB.settings.legalName||'Your Hotel')+'</h4><p>'+dmvEscape(b.resource)+' · '+dmvEscape(b.guest)+' · '+b.date+'</p>'+dmvSimpleTable(['Description','Taxable','GST'],[['Venue / reservation',dmvMoney(b.venue),dmvMoney(b.venueTax)],['Served F&B',dmvMoney(b.food),dmvMoney(b.foodTax)]])+'<div class="dmv-info-grid mt-3">'+dmvInfo('Total',dmvMoney(b.total))+dmvInfo('Received',dmvMoney(b.paid))+dmvInfo('Outstanding',dmvMoney(b.total-b.paid))+'</div><p class="small text-muted mt-3">Payment receipt — not a statutory tax invoice.</p></div>');}
function dmResourceTask(k,id){if(!can('rooms','edit'))return;dmvForm('Add housekeeping / maintenance task',[{name:'type',label:'Task type',options:['Housekeeping','Maintenance','Inspection']},{name:'due',label:'Due date',type:'date',value:dmvToday(),required:true},{name:'assigned',label:'Assigned to'},{name:'notes',label:'Task details',type:'textarea',required:true,wide:true}],v=>dmResMasterSave('resource.task_create',{kind:k,resourceId:String(id),...v},'Task created successfully.'));}
function dmRenderResourceDetail(k,r){
 const d=dmvData(),id=String(r.id),name=dmResName(k,r),status=dmResStatus(k,r),bookings=k===0?DB.bookings.filter(b=>String(b.roomId)===id):dmResReservations(k,id);
 const active=k===0?bookings.find(b=>b.status==='checked_in'):bookings.find(b=>b.status==='in_use'&&b.date===dmvToday())||bookings.find(b=>b.status==='confirmed'&&b.date===dmvToday());
 const orders=fbData().orders.filter(o=>k===0?bookings.some(b=>String(b.id)===String(o.bookingId)):o.resourceType===k&&String(o.resourceId)===id);
 const uploads=fbData().uploads.filter(o=>k===0?bookings.some(b=>String(b.id)===String(o.bookingId)):o.resourceType===k&&String(o.resourceId)===id);
 const bills=k===0?DB.invoices.filter(i=>bookings.some(b=>b.id===i.bookingId)):d.resourceBills.filter(b=>b.kind===k&&String(b.resourceId)===id);
 const btn=(s,onclick,primary=false)=>'<button class="btn btn-sm '+(primary?'btn-primary':'btn-outline-secondary')+'" onclick="'+onclick+'">'+s+'</button>';
 let overview='<div class="dmv-info-grid">'+dmvInfo(k===0?'Room number':'Name',k===0?r.number:r.name)+dmvInfo('Status',status)+dmvInfo('Floor',k===2?d.restaurants.find(x=>x.id===r.restaurantId)?.floor:r.floor)+dmvInfo(k===0?'Room type':'Capacity',k===0?r.type:r.capacity)+(k!==2?dmvInfo(k===0?'Nightly rate':'Rate per slot',dmvMoney(r.rate)):'')+dmvInfo('Notes',r.notes||r.details||'—')+'</div>';
 let hist=k===0?dmvSimpleTable(['Booking','Guest','Check-in','Check-out','Status'],bookings.map(b=>['#'+b.id,dmvEscape(fbGuest(b)),dmvEscape(b.checkIn||b.checkin||''),dmvEscape(b.checkOut||b.checkout||''),dmvStatus(b.status)])):dmvSimpleTable(['Guest / event','Date','Slot','Guests','Status','Actions'],bookings.slice().reverse().map(b=>[dmvEscape(b.guest),dmvEscape(b.date),dmvEscape(b.start+'–'+b.end),dmvEscape(b.people),dmvStatus(b.status),(can('rooms','edit')&&['confirmed','in_use'].includes(b.status)?(b.status==='confirmed'?btn('Start',"dmResChange('"+b.id+"','in_use')"):'')+' '+btn('Cancel',"dmResChange('"+b.id+"','cancelled')")+' '+btn('Bill',"dmResBill('"+b.id+"')")+' '+btn('Complete',"dmResChange('"+b.id+"','completed')"):b.status==='completed'?btn('View bill',"dmResBill('"+b.id+"')"):'—')]));
 let tasks=dmvSimpleTable(['Type','Due','Assigned','Details','Status','Action'],d.tasks.filter(t=>t.kind===k&&String(t.resourceId)===id).map(t=>[dmvEscape(t.type),dmvEscape(t.due),dmvEscape(t.assigned),dmvEscape(t.notes),dmvStatus(t.status),t.status==='Pending'&&can('rooms','edit')?btn('Complete',"dmFinishTask('"+t.id+"')"):'—']));
 let food=dmvSimpleTable(['KOT','Guest','Date','Total','Status','Action'],orders.map(o=>[dmvEscape(fbNumber(o)),dmvEscape(o.guest),dmvEscape(fbDate(o.time)),dmvMoney(fbTotals(o.lines).amount+fbTotals(o.lines).gst),fbBadge(o.status),btn('View KOT',"fbTicket('"+o.id+"')")]));
 let docs=dmvSimpleTable(['File','Uploaded','Status','Action'],uploads.map(u=>[dmvEscape(u.name),dmvEscape(fbDate(u.time)),fbBadge(u.status),btn('View',"fbFile('"+u.id+"')")]));
 let billTable=dmvSimpleTable(['Bill','Date','Total','Action'],bills.map(b=>[dmvEscape(b.number||b.invoiceNo||b.id),dmvEscape(b.date||''),dmvMoney(b.total||b.grandTotal),k===0?btn('Billing',"showPage('billing')"):btn('View',"dmResBillView('"+b.id+"')")]));
 const tabs=[['overview','Overview'],['history','Booking History'],['tasks','Housekeeping & Maintenance'],['food','F&B Orders & KOTs'],['billing','Billing']].filter(([v])=>v==='food'?can('fnb','view'):v==='billing'?can('billing','view'):true);if(!tabs.some(([v])=>v===dmResourceDetailTab))dmResourceDetailTab='overview';
 let target=k===0?active?.id:active?'res:'+active.id:null;
 byId('dmResourceDetail').innerHTML='<div class="d-flex align-items-center justify-content-between flex-wrap mb-3"><div>'+btn('‹ Back',"dmResourceBack()")+' <strong class="ms-2 fs-5">'+dmvEscape(name)+'</strong> '+dmvStatus(status)+'</div><div class="d-flex gap-2">'+(can('rooms','edit')?(k===0?btn('Edit room','openEditRoomModal('+r.id+')')+btn('Change status','openStatusModal('+r.id+')'):btn('Edit',"dmResEdit("+k+",'"+id+"')")+btn('+ Reserve',"dmResReserve("+k+",'"+id+"')",true)):'')+'</div></div><div class="dmv-tabs">'+tabs.map(([v,l])=>'<button class="'+(dmResourceDetailTab===v?'active':'')+'" onclick="dmResourceDetailTab=\''+v+'\';renderRooms()">'+l+'</button>').join('')+'</div>'+({overview:dmvSection('Resource details',overview)+dmvSection('Current booking / reservation',active?dmvInfo('Guest',k===0?fbGuest(active):active.guest):'<p class="text-muted mb-0">No active booking for this resource.</p>'),history:dmvSection('Booking history',hist),tasks:dmvSection('Tasks',tasks,can('rooms','edit')?btn('+ Add task',"dmResourceTask("+k+",'"+id+"')",true):''),food:dmvSection('Orders & KOTs',food,target&&can('fnb','create')?btn('+ Add order',"fbOpen('"+target+"')",true):'')+dmvSection('Uploaded KOTs',docs,target&&can('fnb','create')?btn('Upload KOT',"fbUploadOpen('"+target+"')"):'') ,billing:dmvSection('Bills',billTable,k!==0&&active?btn('Create bill',"dmResBill('"+active.id+"')",true):'')})[dmResourceDetailTab];
}
async function dmFinishTask(id){if(!can('rooms','edit'))return;const v=await dmResMasterSave('resource.task_complete',{id},'Task completed successfully.');if(typeof v==='string')showToast(v,true);}
function dmFnbContext(value){if(String(value).startsWith('res:')){const x=dmvData().reservations.find(r=>r.id===String(value).slice(4));if(!x)return null;const resource=dmResBy(x.kind,x.resourceId);return {reservation:x,resourceType:x.kind,resourceId:x.resourceId,reservationId:x.id,bookingId:null,guestId:null,room:resource?dmResName(x.kind,resource):'Resource',guest:x.guest};}const b=fbBooking(value);return b?{booking:b,bookingId:b.id,guestId:b.guestId,resourceType:0,resourceId:b.roomId,room:fbRoom(b),guest:fbGuest(b)}:null;}
function dmFnbContextActive(c){if(!c)return false;return c.reservation?['confirmed','in_use'].includes(c.reservation.status)&&c.reservation.date<=dmvToday()&&!dmvData().resourceBills.some(b=>b.reservationId===c.reservationId):c.booking?.status==='checked_in'&&!DB.invoices.some(i=>i.bookingId===c.bookingId);}
function dmFnbLink(c){return {bookingId:c.bookingId,guestId:c.guestId,resourceType:c.resourceType,resourceId:c.resourceId,reservationId:c.reservationId,room:c.room,guest:c.guest};}
function dmFnbUploadTarget(u){return u?.reservationId?'res:'+u.reservationId:u?.bookingId;}
function dmFnbUploadMatches(u,c){return u.reservationId?u.reservationId===c.reservationId:u.bookingId===c.bookingId;}
function dmFnbOrderActive(o){return dmFnbContextActive(dmFnbContext(dmFnbUploadTarget(o)));}
const dmRoomOptions=fbBookingOptions;
fbBookingOptions=function(selected,activeOnly=true){return dmRoomOptions(selected,activeOnly).replace('Select room / booking','Select room, banquet or table')+dmvData().reservations.filter(x=>!activeOnly||dmFnbContextActive(dmFnbContext('res:'+x.id))).map(x=>{let c=dmFnbContext('res:'+x.id);return '<option value="res:'+x.id+'" '+(String(selected)==='res:'+x.id?'selected':'')+'>'+dmvEscape(c.room+' · '+x.guest+' · '+x.date)+'</option>'}).join('')};
const dmOldFbOpen=fbOpen;fbOpen=function(id,u){dmOldFbOpen(id||dmFnbUploadTarget(u),u)};
const dmOldFbRefresh=fbRefresh;fbRefresh=function(){dmOldFbRefresh();if(dmResourceDetailId&&byId('page-rooms').classList.contains('active'))renderRooms()};
const dmOldMaster=renderRoomMaster;renderRoomMaster=function(){dmOldMaster();const ids=DB.rooms.filter(r=>!dmIsHotelRoom(r)).map(r=>String(r.number));byId('roomMasterBody')?.querySelectorAll('tr').forEach(row=>{if(ids.includes(row.cells[0]?.textContent.trim()))row.remove()});};
document.querySelectorAll('#r_type option').forEach(x=>{if(/banquet|party hall|restaurant/i.test(x.value||x.textContent))x.remove()});

function dmResourceSplit(kind,label,action){return '<div class="btn-group"><button class="btn btn-primary" onclick="'+action+'">+ '+label+'</button><button class="btn btn-primary" aria-label="Bulk add" onclick="bookingPopup(this,[[\'Add bulk '+kind+'s\',()=>dmResourceBulk(\''+kind+'\')]])"><i class="bi bi-chevron-down"></i></button></div>';}
function dmResourceBulk(kind){
 if(!can('rooms','create'))return;
 const hotels=dmvData().restaurants;
 if(kind==='table'&&!hotels.length)return showToast('Add a restaurant before adding bulk tables.',true);
 const fields=kind==='restaurant'?['Name','Location']:kind==='banquet'?['Name','Location','Capacity','Rate (₹)']:['Table name','Restaurant','Seats'];
 const dialog=dmvForm('Add bulk '+kind+'s',[{name:'placeholder',label:'',value:''}],async()=>{
  try{const rows=[...dialog.querySelectorAll('tbody tr')].map(tr=>[...tr.querySelectorAll('input,select')].map(x=>x.value.trim())).filter(r=>r[0]).map(r=>{
    if(kind==='restaurant'){if(!r[1])throw Error('Enter a location for every restaurant.');return {name:r[0],floor:r[1],notes:''};}
    if(kind==='table'){if(!r[1]||!Number.isInteger(+r[2])||+r[2]<1)throw Error('Select a restaurant and enter the seat count.');return {name:r[0],restaurantId:r[1],capacity:+r[2],active:true,notes:''};}
    if(!r[1]||!Number.isInteger(+r[2])||+r[2]<1||!/^\d+(\.\d{1,2})?$/.test(r[3]))throw Error('Enter location, capacity and rate.');return {name:r[0],floor:r[1],capacity:+r[2],ratePaise:Math.round(+r[3]*100),active:true,notes:''};
  });if(!rows.length)return 'Enter at least one row.';return await dmResMasterSave(kind+'.bulk',{rows},rows.length+' '+kind+'(s) added successfully.');}catch(e){return e.message;}
 },{width:'740px'});
 // Keep standard form submission; replace placeholder with structured manual-entry grid.
 const field=dialog.querySelector('[name=placeholder]').closest('label'),host=document.createElement('div');host.className='wide';const table=document.createElement('table');table.className='table table-sm';const head=table.createTHead().insertRow();for(const label of [...fields,'']){const th=document.createElement('th');th.textContent=label;head.append(th);}const body=table.createTBody();
 const add=()=>{if(body.rows.length>=100)return;const tr=body.insertRow();fields.forEach((label,i)=>{const td=tr.insertCell();let input;if(kind==='table'&&i===1){input=document.createElement('select');input.append(new Option('Select restaurant',''));for(const r of hotels)input.append(new Option(r.name,r.id));}else{input=document.createElement('input');input.placeholder=label;input.type=i>=2?'number':'text';if(i>=2){input.min=i===3?'0':'1';input.step=i===3?'0.01':'1';}}input.className='form-control form-control-sm';td.append(input)});const remove=document.createElement('button');remove.type='button';remove.className='btn btn-sm';remove.innerHTML='<i class="bi bi-trash"></i>';remove.setAttribute('aria-label','Remove row');remove.onclick=()=>tr.remove();tr.insertCell().append(remove);};
 const more=document.createElement('button');more.type='button';more.className='btn btn-sm btn-outline-primary';more.textContent='+ Add row';more.onclick=add;host.append(table,more);field.replaceWith(host);for(let i=0;i<3;i++)add();
}
