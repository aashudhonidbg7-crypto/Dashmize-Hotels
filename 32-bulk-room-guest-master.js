/* =====================================================================
   Bulk creation: shared row editor, validation and transactional persistence
   Existing master records are never overwritten. Per-operation permission checks
   remain in place. Actual authorisation must also be enforced by the server.
   ===================================================================== */
const dmBulkIdTypes=['Aadhaar','PAN','Passport','Driving License'];
const dmBulkState={module:null,returnToRoomMaster:false};
function dmBulkTypes(){
  return {...DEFAULT_RATES,...(DB.roomTypes||{}),...Object.fromEntries(DB.rooms.filter(r=>!Object.hasOwn(DEFAULT_RATES,r.type)&&!Object.hasOwn(DB.roomTypes||{},r.type)).map(r=>[r.type,r.rate]))};
}
function dmBulkOptions(values,selected){
  return values.map(v=>'<option value="'+safeText(v)+'" '+(v===selected?'selected':'')+'>'+safeText(v)+'</option>').join('');
}
function dmBulkOpen(module){
  if(!['rooms','guests'].includes(module)||!can(module,'create'))return showToast('You do not have permission to create these records.',true);
  dmBulkState.module=module;
  const room=module==='rooms',master=byId('roomMasterModal');
  dmBulkState.returnToRoomMaster=room&&master.classList.contains('show');
  const open=()=>{
    byId('dmBulkTitle').textContent=room?'Add Bulk Rooms':'Add Bulk Guests';
    byId('dmBulkIntro').textContent=room?'Enter room details. New rooms start as vacant.':'Enter guest details. Required fields are marked '+String.fromCharCode(42)+'.';
    byId('dmBulkSaveButton').textContent=room?'Save rooms':'Save guests';
    byId('dmBulkGrid').classList.toggle('dm-bulk-guest',!room);
    byId('dmBulkHead').innerHTML=room?
      '<tr><th>#</th><th>Room number <span class="text-danger">*</span></th><th>Room type <span class="text-danger">*</span></th><th>Rate (₹) <span class="text-danger">*</span></th><th>Floor</th><th>Room details</th><th></th></tr>':
      '<tr><th>#</th><th>Guest name <span class="text-danger">*</span></th><th>Mobile <span class="text-danger">*</span></th><th>ID type / ID number <span class="text-danger">*</span></th><th>City / District</th><th>State / GSTIN</th><th>Address</th><th></th></tr>';
    byId('dmBulkRows').replaceChildren();dmBulkError('');for(let i=0;i<3;i++)dmBulkAddRow();
    bootstrap.Modal.getOrCreateInstance(byId('dmBulkMasterModal')).show();
  };
  if(dmBulkState.returnToRoomMaster){master.addEventListener('hidden.bs.modal',open,{once:true});bootstrap.Modal.getOrCreateInstance(master).hide();}
  else open();
}
function dmBulkError(message){
  const el=byId('dmBulkError');el.textContent=message;el.hidden=!message;
}
function dmBulkAddRow(){
  if(!can(dmBulkState.module,'create'))return;
  const tbody=byId('dmBulkRows');
  if(tbody.rows.length>=100)return dmBulkError('A maximum of 100 rows can be entered at once.');
  const tr=document.createElement('tr');
  if(dmBulkState.module==='rooms'){
    const types=dmBulkTypes(),options=dmBulkOptions(Object.keys(types),'Standard');
    tr.innerHTML='<td class="dm-bulk-rowno"></td><td><input data-field="number" class="form-control" aria-label="Room number" maxlength="25" placeholder="101"></td><td><select data-field="type" class="form-select" aria-label="Room type">'+options+'</select></td><td><input data-field="rate" type="number" step="0.01" min="0.01" class="form-control" aria-label="Nightly rate" value="'+safeText(types.Standard||1800)+'"></td><td><input data-field="floor" type="number" step="1" min="-10" max="200" class="form-control" aria-label="Floor" placeholder="1"></td><td><input data-field="details" class="form-control" maxlength="200" aria-label="Room details" placeholder="Optional"></td>';
    tr.querySelector('[data-field="type"]').addEventListener('change',e=>tr.querySelector('[data-field="rate"]').value=dmBulkTypes()[e.target.value]??'');
  }else{
    const states=Array.from(byId('g_state').options).map(o=>o.value).filter(Boolean);
    tr.innerHTML='<td class="dm-bulk-rowno"></td><td><input data-field="name" class="form-control" aria-label="Guest name" maxlength="100" placeholder="Full name"></td><td><input data-field="mobile" class="form-control" aria-label="Mobile" inputmode="numeric" maxlength="10" placeholder="10 digits"></td><td><div class="dm-bulk-fields"><select data-field="idType" class="form-select" aria-label="ID type">'+dmBulkOptions(dmBulkIdTypes,'Aadhaar')+'</select><input data-field="idNum" class="form-control" aria-label="ID number" maxlength="20" placeholder="ID number"></div></td><td><div class="dm-bulk-fields"><input data-field="city" class="form-control" aria-label="City" placeholder="City" maxlength="80"><input data-field="district" class="form-control" aria-label="District" placeholder="District" maxlength="80"></div></td><td><div class="dm-bulk-fields"><select data-field="state" class="form-select" aria-label="State">'+dmBulkOptions(states,'Karnataka')+'</select><input data-field="gstin" class="form-control" aria-label="GSTIN" placeholder="GSTIN (optional)" maxlength="15"></div></td><td><input data-field="address" class="form-control" aria-label="Address" placeholder="Address (optional)" maxlength="200"></td>';
    tr.querySelector('[data-field="mobile"]').addEventListener('input',e=>e.target.value=e.target.value.replace(/\D/g,'').slice(0,10));
  }
  tr.insertAdjacentHTML('beforeend','<td><button type="button" class="btn btn-sm btn-outline-secondary dm-bulk-remove" title="Remove row" aria-label="Remove row"><i class="bi bi-x-lg"></i></button></td>');
  tr.querySelector('.dm-bulk-remove').onclick=()=>{tr.remove();if(!tbody.rows.length)dmBulkAddRow();dmBulkRenumber();};
  tr.addEventListener('input',()=>{tr.classList.remove('dm-bulk-invalid');dmBulkError('');});
  tbody.append(tr);dmBulkRenumber();
}
function dmBulkRenumber(){
  const rows=[...byId('dmBulkRows').rows];rows.forEach((tr,i)=>tr.querySelector('.dm-bulk-rowno').textContent=i+1);
  byId('dmBulkCount').textContent=rows.length+' editable row'+(rows.length===1?'':'s');
}
const dmBulkNormalizeId=v=>String(v||'').replace(/[\s-]/g,'').toUpperCase();
function dmBulkBlank(module,values,types){
  if(module==='rooms')return !values.number&&!values.floor&&!values.details&&values.type==='Standard'&&Number(values.rate)===Number(types.Standard||1800);
  return !['name','mobile','idNum','city','district','gstin','address'].some(k=>values[k])&&values.idType==='Aadhaar'&&(!values.state||values.state==='Karnataka');
}
function dmBulkValidate(module,input,existing,types){
  const rows=[],errors=[],seen=new Set();
  const key=module==='rooms'?r=>String(r.number).trim().toLowerCase():r=>String(r.idType).toLowerCase()+'|'+dmBulkNormalizeId(r.idNum);
  for(const old of existing)seen.add(key(old));
  input.forEach((raw,index)=>{
    const v=Object.fromEntries(Object.entries(raw).map(([k,x])=>[k,String(x??'').trim()]));
    if(dmBulkBlank(module,v,types))return;
    let record,error='';
    if(Object.values(v).some(x=>/[<>\x00-\x1f]/.test(x)))error='Remove invalid characters.';
    else if(module==='rooms'){
      const rate=Number(v.rate),floor=v.floor===''?1:Number(v.floor);
      if(!v.number||v.number.length>25)error='Enter a room number (up to 25 characters).';
      else if(!Object.hasOwn(types,v.type))error='Select a valid room type.';
      else if(!v.rate||!Number.isFinite(rate)||rate<=0)error='Enter a positive room rate.';
      else if(!Number.isInteger(floor)||floor < -10 || floor>200)error='Enter a valid whole-number floor.';
      else record={number:v.number,type:v.type,rate:Math.round(rate*100)/100,floor,details:v.details||'',status:'vacant'};
    }else{
      const idNum=dmBulkNormalizeId(v.idNum),gstin=String(v.gstin||'').replace(/\s/g,'').toUpperCase();
      if(!v.name||v.name.length>100||!(/^[6-9]\d{9}$/.test(v.mobile)))error='Enter a name and valid 10-digit mobile.';
      else if(!dmBulkIdTypes.includes(v.idType)||!idNum)error='Select an ID type and enter the ID number.';
      else if(!validateIdNumber(v.idType,idNum).ok)error=validateIdNumber(v.idType,idNum).message;
      else if(!validateGSTIN(gstin).ok)error=validateGSTIN(gstin).message;
      else record={name:v.name,mobile:v.mobile,idType:v.idType,idNum,gstin,address:v.address||'',city:v.city||'',district:v.district||'',state:v.state||'Karnataka',createdAt:new Date().toISOString()};
    }
    if(!error&&record){const k=key(record);if(seen.has(k))error=module==='rooms'?'Duplicate room number.':'Guest with this ID already exists.';else {seen.add(k);rows.push(record);}}
    if(error)errors.push({index,message:error});
  });
  return {rows,errors};
}
function dmBulkSave(event){
  event.preventDefault();
  const module=dmBulkState.module;
  if(!['rooms','guests'].includes(module)||!can(module,'create'))return dmBulkError('You do not have permission to create these records.');
  const trs=[...byId('dmBulkRows').rows];
  trs.forEach(t=>t.classList.remove('dm-bulk-invalid'));
  const input=trs.map(t=>Object.fromEntries([...t.querySelectorAll('[data-field]')].map(el=>[el.dataset.field,el.value])));
  const result=dmBulkValidate(module,input,DB[module],dmBulkTypes());
  if(result.errors.length){
    result.errors.forEach(e=>trs[e.index].classList.add('dm-bulk-invalid'));
    return dmBulkError(result.errors.map(e=>'Row '+(e.index+1)+': '+e.message).join('  ·  ')+' Nothing saved.');
  }
  if(!result.rows.length)return dmBulkError('Enter at least one complete record.');
  const idKey=module==='rooms'?'room':'guest',oldRows=DB[module],oldNext=DB.nextId[idKey];
  const firstId=Math.max(1,Number(oldNext)||1,oldRows.reduce((n,r)=>Math.max(n,Number(r.id)||0),0)+1);
  DB[module]=oldRows.concat(result.rows.map((r,i)=>({...r,id:firstId+i})));DB.nextId[idKey]=firstId+result.rows.length;
  try{saveDB(DB);}catch(error){DB[module]=oldRows;DB.nextId[idKey]=oldNext;console.error(error);return dmBulkError('Could not save records. Check available storage and try again. Nothing saved.');}
  if(module==='rooms'){renderRooms();renderRoomMaster();}else{guestReset();}
  showToast(result.rows.length+' '+(module==='rooms'?'room':'guest')+(result.rows.length===1?'':'s')+' created.');
  bootstrap.Modal.getOrCreateInstance(byId('dmBulkMasterModal')).hide();
}
byId('dmBulkForm').addEventListener('submit',dmBulkSave);
byId('dmBulkMasterModal').addEventListener('hidden.bs.modal',()=>{
  if(dmBulkState.returnToRoomMaster&&can('rooms','view')){renderRoomMaster();bootstrap.Modal.getOrCreateInstance(byId('roomMasterModal')).show();}
  dmBulkState.returnToRoomMaster=false;dmBulkState.module=null;byId('dmBulkRows').replaceChildren();dmBulkError('');
});
