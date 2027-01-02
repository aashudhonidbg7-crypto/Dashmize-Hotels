/* Import reusable mappings and current reservations / pending KOTs via atomic core commands.
   Historical billed records intentionally cannot be posted as new business. */
(()=>{
'use strict';
const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=txt;return n;};
const field=(key,label,required=false,aliases=[])=>({key,label,required,aliases});
const booking=[field('externalId','External booking ID',true,['Booking ID','Reservation ID','Booking number','Confirmation number']),field('room','Room number',true,['Room','Room no','Room #']),field('name','Guest name',true,['Guest','Customer','Name','Customer name']),field('mobile','Mobile',true,['Phone','Contact number','Mobile number']),field('checkIn','Check-in date',true,['Arrival','Arrival date','Check in','Check-in']),field('checkOut','Check-out date',true,['Departure','Departure date','Check out','Check-out']),field('status','Booking status',true,['Status','Reservation status']),field('numGuests','Number of guests',false,[' Pax','Guests','Occupants','Person count']),field('source','Booking source',false,['Source','Channel']),field('sourceRef','OTA reference',false,['OTA booking ID','Channel reference']),field('rate','Nightly rate (₹)',false,['Nightly rate','Room rate','Rate per night']),field('email','Email',false,['Email address']),field('address','Address'),field('city','City'),field('state','State'),field('district','District'),field('idType','ID type'),field('idLast4','ID last 4 characters',false,['ID last four']),field('gstin','GSTIN')];
const kot=[field('externalId','External KOT number',true,['KOT','Ticket No','KOT No','KOT Number','Ticket no','Order ID','Order no']),field('date','Order date',true,['KOT date','Date','Created date']),field('status','Order status',true,['Status','KOT status']),field('label','Table / customer reference',false,['Location','Table','Table number','Customer reference']),field('bookingReference','Dashmize booking ID',false,['Booking reference','Booking ID']),field('name','Menu item',true,['Item name','Item','Product','Dish']),field('qty','Quantity',true,['Qty','Units']),field('rate','Unit rate (₹)',false,['Rate','Price','Unit price']),field('gst','GST %',false,['Tax rate','GST rate','Tax %'])];
// Extra values are visible for reconciliation only. The operational RPC has a strict allowlist.
const auditFields=[
 field('invoice','Invoice number',false,['Invoice No','Bill No']),field('invoiceDate','Invoice date'),
 field('sac','SAC',false,['SAC code']),field('hsn','HSN',false,['HSN code','HSN/SAC']),
 field('taxable','Taxable value',false,['Taxable amount','Assessable value']),field('cgst','CGST',false,['CGST amount']),
 field('sgst','SGST',false,['SGST amount']),field('igst','IGST',false,['IGST amount']),field('taxTotal','Total GST',false,['GST amount','Total tax']),
 field('total','Stay total',false,['Invoice value','Grand total','Net amount','Total']),field('paid','Paid',false,['Amount received','Advance paid']),
 field('balance','Balance',false,['Outstanding']),field('paymentMode','Payment mode'),field('paymentDate','Payment date'),
 field('discount','Discount'),field('taxBasis','Tax inclusive'),field('receipt','Receipt number')
];
const bookingReview=[field('nights','Nights'),field('category','Room type'),field('taxRate','GST %',false,['GST rate']),...auditFields];
const kotReview=[field('time','Time'),field('server','Server'),field('station','Station'),field('instructions','Instructions'),...auditFields];
const present=(values,f)=>values.some(r=>trim(r[f.key]));
function linkedPreview(parent,rows,fields,primary,title){
 const group=el('details','dm-form-wide'),summary=el('summary','',title+' · '+rows.length+' rows · review only');
 const wrap=el('div','dm-extra-preview'),table=el('table','table table-sm'),head=table.createTHead().insertRow();
 const visible=fields.filter(f=>present(rows,f));
 const ids=new Set(primary.map(r=>trim(r.externalId).toLowerCase()).filter(Boolean));
 head.append(el('th','','Reference check'));
 for(const f of visible)head.append(el('th','',f.label));
 const tb=table.createTBody();
 for(const r of rows){
  const row=tb.insertRow();row.insertCell().textContent=ids.has(trim(r.externalId).toLowerCase())?'Matched':'Check reference';
  for(const f of visible)row.insertCell().textContent=trim(r[f.key]);
 }
 wrap.append(table);group.append(summary,wrap);parent.append(group);group.open=true;
}
const trim=v=>String(v??'').trim();
const invalid=s=>Object.assign(Error(s),{userSafe:true});
const date=v=>{const s=trim(v);let iso=s;if(/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(s)){const [d,m,y]=s.split(/[/-]/);iso=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');}if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||Number.isNaN(Date.parse(iso))||new Date(iso+'T00:00:00Z').toISOString().slice(0,10)!==iso)throw invalid('Use a valid date in YYYY-MM-DD or DD-MM-YYYY format.');return iso;};
const whole=(v,min,max)=>{if(!/^\d+$/.test(trim(v)))throw invalid('Enter a whole number.');const n=Number(v);if(!Number.isSafeInteger(n)||n<min||n>max)throw invalid('Number is outside the supported range.');return n;};
const price=v=>window.dmBulkScalar(v,2,1,1000000000);
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function build(kind,rows,fields,now=localDay()){
 const records=[],byRef=new Map();
 if(rows.length>100)throw invalid('Split this file into batches of up to 100 rows before import.');
 for(const [i,r] of rows.entries()){
  try{
   for(const f of fields)if(f.required&&!trim(r[f.key]))throw invalid(f.label+' is required.');
   const ref=trim(r.externalId),key=ref.toLowerCase();
   if(ref.length>100)throw invalid('External reference is too long.');
   if(kind==='booking'){
    if(byRef.has(key))throw invalid('External booking ID is repeated.');
    const a=date(r.checkIn),z=date(r.checkOut),status=trim(r.status).toLowerCase();
    if(!['confirmed','reserved','booked'].includes(status)||a<now)throw invalid('Historical or non-confirmed stays must be migrated separately.');
    if(z<=a)throw invalid('Check-out must be after check-in.');
    const guest=Object.fromEntries(['name','mobile','email','address','city','state','district','idType','idLast4','gstin'].filter(k=>trim(r[k])).map(k=>[k,trim(r[k])]));
    if(!/^\+?\d{7,15}$/.test(guest.mobile))throw invalid('Enter a valid mobile number.');
    if(guest.idLast4&&!/^[A-Za-z0-9]{4}$/.test(guest.idLast4))throw invalid('Only the last four ID characters may be imported.');
    const x={externalId:ref,room:trim(r.room),guest,checkIn:a,checkOut:z,status,numGuests:trim(r.numGuests)?whole(r.numGuests,1,30):1,source:trim(r.source)||'Walk-in',sourceRef:trim(r.sourceRef)};
    if(trim(r.rate))x.ratePaise=price(r.rate);byRef.set(key,x);records.push(x);
   }else{
    const day=date(r.date),status=trim(r.status).toLowerCase(),label=trim(r.label),bookingReference=trim(r.bookingReference);
    if(day!==now||!['pending','new','open'].includes(status))throw invalid('Only current pending KOTs are supported. Historical or paid KOTs require separate migration.');
    if(!label&&!bookingReference)throw invalid('Provide a table/customer reference or checked-in booking ID.');
    let x=byRef.get(key);if(!x){x={externalId:ref,date:day,status,label,bookingReference,items:[]};byRef.set(key,x);records.push(x);}else if(x.date!==day||x.status!==status||x.label!==label||x.bookingReference!==bookingReference)throw invalid('Rows for the same KOT have different details.');
    if(x.items.length>=30)throw invalid('A KOT may contain at most 30 line items.');
    const item={name:trim(r.name),qty:whole(r.qty,1,999)};if(trim(r.rate))item.ratePaise=price(r.rate);if(trim(r.gst))item.taxBps=window.dmBulkScalar(r.gst,2,0,10000);x.items.push(item);
   }
  }catch(e){throw invalid('Record '+(i+1)+': '+e.message);}
 }
 return records;
}
window.dmBuildExcelImport=(kind,rows,now)=>build(kind,rows,kind==='booking'?booking:kot,now);
// Each adapter returns one validated command for an entire document.
function adapter(kind){
 if(kind==='guests')return {
  unit:'guest',fields:[field('name','Guest name',true,['Name','Guest']),field('mobile','Mobile',true,['Phone']),...['city','district','state','address','gstin','idType','idLast4'].map(k=>field(k,({idType:'ID type',idLast4:'ID last 4 characters',gstin:'GSTIN'})[k]||k[0].toUpperCase()+k.slice(1)))],
  build:([v])=>{if(!/^[6-9]\d{9}$/.test(v.mobile))throw invalid('Enter a 10-digit mobile number.');if(v.idLast4&&(!v.idType||!/^\w{4}$/.test(v.idLast4)))throw invalid('Check ID type and last four characters.');return {...v,gstin:v.gstin.toUpperCase()};},
  send:(rows,h)=>dmCoreCommand('guest.bulk',{rows},h),refresh:()=>dmCoreView(()=>guestReset())
 };
 if(kind==='inventory')return {
  unit:'item',fields:dmStockFields,build:([v])=>{
   if(v.hsnSac&&!/^[0-9]{4}([0-9]{2}){0,2}$/.test(v.hsnSac))throw invalid('Check HSN / SAC.');
   return {sku:v.sku,name:v.name,category:v.category,unit:v.unit,hsnSac:v.hsnSac,costPaise:dmBulkScalar(v.cost,2,0,1e9),reorderMilli:dmBulkScalar(v.reorder||'0',3,0,1e12)};
  },send:(rows,h)=>dmCoreCommand('stock.bulk',{rows},h),refresh:()=>showPage(kind)
 };
 if(!['expenses','procurement'].includes(kind))return null;
 let vendors=[],items=[];
 return {
  unit:'bill',fields:[field('invoiceRef','Invoice number',true,['Invoice No','Bill No','Supplier invoice number']),field('vendor','Vendor',true,['Supplier','Supplier name']),field('invoiceDate','Invoice date',true,['Bill date']),field('dueDate','Due date'),field('category','Category'),field('note','Narration'),field('description','Item',true,['Item name','Description']),field('hsnSac','HSN / SAC',false,['HSN','SAC']),field('qty','Quantity',true,['Qty']),field('rate','Rate',true,['Unit price']),field('gst','GST %',true,['GST rate']),field('treatment','GST treatment',false,['Tax type']),field('purchaseId','PO number')],
  async prepare(h){
   const ctx={hotel:h};vendors=await dmOpsHelpers.list(ctx,'vendors');
   if(can('inventory','view'))items=await dmOpsHelpers.list(ctx,'stock').catch(()=>[]);
  },
  key:v=>JSON.stringify([v.vendor,v.invoiceRef]).toLowerCase(),
  build:rows=>{
   const v=rows[0],matches=vendors.filter(x=>x.active!==false&&x.name.toLowerCase()===v.vendor.toLowerCase());
   if(matches.length!==1)throw invalid('Match one active vendor by name.');
   if(rows.some(r=>['invoiceDate','dueDate','category','note','treatment','purchaseId'].some(k=>r[k]!==v[k])))throw invalid('Check bill details across lines.');
   for(const r of rows){
    const stock=items.filter(x=>x.active&&x.name.toLowerCase()===r.description.toLowerCase());
    if(stock.length===1&&stock[0].hsn_sac&&r.hsnSac!==stock[0].hsn_sac)throw invalid('Check '+r.description+' against Item Master code '+stock[0].hsn_sac);
   }
   const treatment=({'igst':'inter','inter':'inter','local':'local','cgst + sgst':'local'})[v.treatment.toLowerCase()]||'';
   const sum=dmCalculateBillLines(rows,treatment);
   const invoiceDate=date(v.invoiceDate),dueDate=v.dueDate?date(v.dueDate):'';
   if(dueDate&&dueDate<invoiceDate)throw invalid('Check due date.');
   return {vendorId:matches[0].id,invoiceRef:v.invoiceRef,invoiceDate,dueDate,purchaseId:v.purchaseId?whole(v.purchaseId.replace(/^PO-/i,''),1,Number.MAX_SAFE_INTEGER):0,category:v.category||'Supplies',description:v.note,lineItems:sum.rows,taxablePaise:sum.taxable,cgstPaise:sum.cgst,sgstPaise:sum.sgst,igstPaise:sum.igst};
  },
  async send(rows,h){
   let count=0;
   for(const bill of rows){
    try{if(DB_KEY!==h)throw invalid('Hotel changed.');await dmCoreCommand('expense.create',bill,h);count++;}
    catch(e){e.completed=count;throw e;}
   }
   return {count};
  },refresh:()=>showPage(kind)
 };
}
window.dmOpenExcelImport=(kind,staffContext=null)=>{
 const spec=adapter(kind);if(!spec&&!['booking','kot'].includes(kind))return;
 const module=spec?kind:kind==='booking'?'bookings':'fnb',fields=spec?spec.fields:kind==='booking'?booking:kot,hotel=staffContext?.hotel||DB_KEY,actor=staffContext?window.dmStaffUserId:currentUser?.username;
 const templateKey=JSON.stringify(['sheet-template',hotel,currentUser?.userId||actor,kind]);
 const active=()=>staffContext?!!actor&&staffContext.root.isConnected&&staffContext.root.classList.contains('active')&&staffContext.root.dataset.dmStaffModule===module&&window.dmStaffHotelId===hotel&&window.dmStaffUserId===actor&&staffContext.perms.includes('view')&&staffContext.perms.includes('create'):!!hotel&&DB_KEY===hotel&&currentUser?.username===actor&&can(module,'create');
 if(!active())return showToast('Permission denied.',true);
 const d=el('dialog','dm-ops-dialog dm-excel-review'),f=el('form'),head=el('header','dm-dialog-heading'),title=el('h5','',kind==='booking'?'Import bookings from Excel':'Import KOTs from Excel'),close=el('button','btn btn-light','×');close.type='button';close.setAttribute('aria-label','Close');head.append(title,close);
 const body=el('div','dm-ops-fields'),note=el('p','small text-muted',kind==='booking'?'Upload new confirmed bookings only. Existing rooms are matched by room number. Historical stays and invoices are not posted by this import.':'Upload current pending KOTs, one row per item. Rows with the same KOT reference are grouped. Historical and paid orders are not posted by this import.');
 const upload=el('input','form-control');upload.type='file';upload.accept='.xlsx,.csv';upload.dataset.dmUploadManaged='1';const fileLabel=el('label','dm-ops-field','Excel / CSV file');fileLabel.append(el('span','text-danger',' *'),upload);
 const review=el('div','dm-form-wide dm-extra-preview');review.hidden=true;
 const msg=el('p','small text-muted'),errors=el('p','text-danger small');errors.setAttribute('role','alert');
 fileLabel.classList.add('dm-form-wide','dm-browse-file');
 body.append(fileLabel,note,msg,review,errors);
 const foot=el('footer','dm-dialog-footer'),template=el('button','btn btn-outline-secondary me-auto','Download template'),cancel=el('button','btn btn-outline-secondary','Cancel'),save=el('button','btn btn-primary','Import records');template.type=cancel.type=close.type='button';save.type='submit';save.disabled=true;foot.append(template,cancel,save);f.append(head,body,foot);d.append(f);document.body.append(d);
 let records=[],busy=false,mappingSeq=0,uncertain=false;
 const linked=el('div','dm-form-wide');body.append(linked);
 const heading=spec?'Upload '+spec.unit+'s from Excel':title.textContent,unit=spec?spec.unit:kind==='booking'?'booking':'KOT';
 const stage=ready=>{
  d.classList.toggle('dm-browse',!ready);fileLabel.hidden=template.hidden=ready;
  note.hidden=true;msg.hidden=save.hidden=cancel.hidden=!ready;
  title.textContent=ready?'Review '+unit+'s':heading;cancel.textContent='Back';save.textContent='Create '+unit+'s';
 };
 let currentFile,previous,selectedRows=[],validateNow=()=>{};
 stage(false);
 const lock=v=>{busy=v;review.inert=v;const tools=body.querySelector('.dm-review-tools');if(tools)tools.inert=v;upload.disabled=close.disabled=cancel.disabled=template.disabled=v;cancel.disabled=v||uncertain||!!review.dataset.posted;save.disabled=v||!records.length||uncertain||!!linked.querySelector('input:not(:checked)');};
 close.onclick=()=>{if(!busy)d.close();};cancel.onclick=()=>{if(!busy&&!uncertain&&!review.dataset.posted)openFile(currentFile,true);};d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});d.addEventListener('close',()=>{++mappingSeq;d.remove();},{once:true});
 template.onclick=async()=>{try{await dmDownloadBulkTemplate(fields,kind+'_Import');}catch{errors.textContent='Could not download the template.';}};
 upload.onchange=()=>openFile(upload.files[0]);
 fileLabel.ondragover=e=>e.preventDefault();
 fileLabel.ondrop=e=>{e.preventDefault();openFile(e.dataTransfer.files[0]);};
 async function openFile(file,back=false){
  if(!file||busy||uncertain||review.dataset.posted)return;currentFile=file;if(!back)previous=null;
  const seq=++mappingSeq;records=[];stage(false);body.querySelector('.dm-review-tools')?.remove();linked.replaceChildren();review.hidden=true;review.replaceChildren();errors.textContent='';lock(true);
  try{
   const extra=spec?[]:kind==='booking'?bookingReview:kotReview;
   const mappingFields=[...fields,...extra.map(f=>({...f,label:f.label+' (review only)',aliases:[f.label,...f.aliases]}))];
   const progress=el('section','dm-upload-result is-transferring dm-form-wide');
   if(!back){
    title.textContent='Uploading documents…';fileLabel.hidden=template.hidden=true;
    progress.innerHTML='<div class="dm-upload-result-card"><div class="dm-upload-visual"><i class="bi bi-file-earmark-text dm-upload-source"></i><span class="dm-upload-dots">· · ·</span><i class="bi bi-cloud-arrow-up dm-upload-destination"></i></div><div class="dm-upload-counts">Reading 1 file</div><progress class="dm-upload-track"></progress></div>';body.prepend(progress);
   }
   const detected=back?previous:await dmReadMappedImport(file,mappingFields,true);if(!detected)return;
   if(!back){
    if(!active())return;
    await window.dmArchiveSheet(hotel,module,file);
    if(!active())return;
    await spec?.prepare?.(hotel);
    progress.querySelector('progress').value=1;progress.querySelector('.dm-upload-counts').textContent='1 file ready · 100%';title.textContent='Upload complete';await new Promise(resolve=>setTimeout(resolve,400));}
   previous=detected;let saved=[],timer;
   try{
    const templates=spec?JSON.parse(localStorage.getItem(templateKey)||'[]'):await Promise.race([
     dmCoreQuery('dm_excel_templates',{p_hotel:hotel,p_kind:kind}),
     new Promise(resolve=>{timer=setTimeout(()=>resolve([]),1800);})
    ]);
    if(Array.isArray(templates))saved=templates.filter(t=>t&&typeof t.name==='string'&&t.mapping);
   }catch{/* Optional templates must never prevent mapping a local file. */}
   finally{clearTimeout(timer);}
   if(!active()||!d.isConnected||seq!==mappingSeq)return;
   progress.remove();stage(false);
   const values=await dmMapImportDialog(detected,mappingFields,{onMapping:m=>detected.mapping=m,allowIncomplete:true,label:unit,kind,templates:saved,saveTemplate:(name,mapping)=>{if(!active())throw invalid('Workspace changed.');if(spec){localStorage.setItem(templateKey,JSON.stringify([...saved.filter(t=>t.name!==name),{name,mapping}]));return;}
    return dmCoreQuery('dm_excel_template_save',{p_hotel:hotel,p_kind:kind,p_name:name,p_mapping:mapping});}});
   if(!values||!active()||!d.isConnected||seq!==mappingSeq)return;
   const table=el('table','table table-sm'),row=table.createTHead().insertRow(),tb=table.createTBody();
   const check=label=>{const c=el('input','form-check-input');c.type='checkbox';c.setAttribute('aria-label',label);return c;};
   const all=check('Select all visible rows'),first=el('th');first.append(all);row.append(first);
   const tools=el('div','dm-form-wide dm-review-tools'),filters={};
   for(const key of spec?(spec.key?['vendor','invoiceRef']:['name']):kind==='booking'?['name','room']:['name','label']){
    const input=el('input','form-control');input.placeholder=fields.find(x=>x.key===key).label;input.oninput=validate;
    tools.append(input);filters[key]=input;
   }
   const status=el('select','form-select');status.setAttribute('aria-label','Filter status');
   for(const v of ['','Ready','Review'])status.append(new Option(v||'All statuses',v));
   status.onchange=validate;
   const remove=el('button','btn btn-outline-danger text-nowrap','Remove selected');remove.type='button';
   tools.append(status,remove);review.before(tools);
   for(const field of fields){
    const th=el('th','',field.label);if(field.required)th.append(el('span','text-danger',' *'));row.append(th);
   }
   if(kind==='booking')row.append(el('th','','Stay total'));
   row.append(el('th','','Status'));
   const entries=values.map((v,i)=>{
    const tr=tb.insertRow(),box=check('Select row '+(i+1));tr.insertCell().append(box);
    const entry={tr,box,v,inputs:{}};
    for(const field of fields){
     const input=el('input','form-control form-control-sm');input.value=v[field.key]||'';entry.inputs[field.key]=input;
     input.setAttribute('aria-label',field.label+' record '+(i+1));input.oninput=()=>{v[field.key]=input.value;validate();};tr.insertCell().append(input);
    }
    if(kind==='booking')tr.insertCell().textContent=v.total||'—';
    const cell=tr.insertCell(),label=el('span'),one=el('button','btn btn-sm','✓');
    one.type='button';one.title='Create '+unit;cell.append(label,one);Object.assign(entry,{one,label});
    box.onchange=()=>{for(const peer of entry.group)peer.box.checked=box.checked;validate();};
    one.onclick=()=>{if(busy)return;for(const e of entries)e.box.checked=e.group===entry.group;validate();if(!save.disabled)f.requestSubmit(save);};
    return entry;
   });
   function drop(group){
    for(const e of group){e.tr.remove();entries.splice(entries.indexOf(e),1);}
    validate();
   }
   review.removePosted=group=>{review.dataset.posted='1';drop(group);};
   remove.onclick=async()=>{
    const list=entries.filter(e=>e.box.checked);
    if(!busy&&list.length&&await dashmizeDeleteConfirm('Remove '+list.length+' rows from preview?','The original file will not change.'))drop(list);
   };
   all.onchange=()=>{for(const e of entries)if(!e.tr.hidden)for(const peer of e.group)peer.box.checked=all.checked;validate();};
   review.append(table);stage(true);review.hidden=false;
   function validate(){
    const groups=new Map();let ready=0;records=[];selectedRows=[];
    for(const entry of entries){
     const id=spec?(spec.key?.(entry.v)||entry):trim(entry.v.externalId).toLowerCase()||entry;
     if(!groups.has(id))groups.set(id,[]);groups.get(id).push(entry);
    }
    const blocked=ack.isConnected&&!approved.checked;
    for(const group of groups.values()){
     let issue='',record;
     try{
      const rows=group.map(e=>e.v);
      if(spec)for(const v of rows)for(const x of fields)if(x.required&&!trim(v[x.key]))throw invalid(x.label+' is required.');
      record=spec?spec.build(rows):build(kind,rows,fields)[0];ready++;
     }catch(e){issue=e.message.replace(/^Record \d+: /,'');}
     const checked=group.some(e=>e.box.checked);
     const state=issue?'Review':'Ready';
     const visible=(!status.value||status.value===state)&&Object.entries(filters).every(([k,x])=>group.some(e=>String(e.v[k]||'').toLowerCase().includes(x.value.trim().toLowerCase())));
     if(record&&checked&&visible){records.push(record);selectedRows.push(...group);}
     for(const e of group){
      e.group=group;e.tr.hidden=!visible;e.box.checked=visible&&checked;
      e.label.textContent=state;e.label.title=issue;e.label.className=issue?'dm-review-error':'dm-review-ready';
      e.one.hidden=!!issue;e.one.disabled=busy||blocked||uncertain;
      for(const field of fields)e.inputs[field.key].classList.toggle('is-invalid',field.required&&!trim(e.v[field.key])||!!issue&&issue.toLowerCase().includes(field.label.toLowerCase()));
      if(issue)e.label.textContent+=' · '+issue;
     }
    }
    const shown=entries.filter(e=>!e.tr.hidden),n=shown.filter(e=>e.box.checked).length;
    all.checked=!!n&&n===shown.length;all.indeterminate=n>0&&!all.checked;remove.disabled=!n||busy;
    msg.textContent=ready+' Ready · '+(groups.size-ready)+' Review · '+records.length+' selected for creation';
    save.textContent='Create '+unit+(records.length===1?'':'s')+' ('+records.length+')';
    save.disabled=busy||!records.length||uncertain||blocked;
   }
   const observed=extra.filter(f=>present(values,f));
   const approved=el('input','form-check-input me-2');approved.type='checkbox';
   const ack=el('label','small d-block my-2','Import operational fields only. Review-only amounts, codes and linked sheets will not be posted.');
   ack.prepend(approved);approved.onchange=()=>validate();
   if(observed.length){
    linkedPreview(linked,values,[fields[0],...observed],values,'Supplementary data');
    linked.append(ack);
   }
   for(const sheet of detected.related||[]){
    const link=el('button','btn btn-outline-secondary btn-sm me-2','Review '+sheet.name);link.type='button';
    link.onclick=async()=>{
     if(busy||!active())return;
     lock(true);
     try{
      const relatedFields=[fields[0],field('taxRate','GST %',false,['GST rate']),field('gstin','GSTIN'),...auditFields];
      const rows=await dmMapImportDialog(sheet.read(relatedFields),relatedFields,{kind,related:true,label:sheet.name});
      if(rows&&active()&&d.isConnected){
       linkedPreview(linked,rows,relatedFields,values,sheet.name);
       link.remove();approved.checked=false;linked.append(ack);
      }
     }catch(e){errors.textContent=e.userSafe?e.message:'Could not read this worksheet.';}
     finally{lock(false);}
    };linked.append(link);
   }
   validateNow=validate;validate();
  }catch(e){errors.textContent=e.userSafe?e.message:'Unable to open this file. Save an unprotected copy as .xlsx or CSV and retry.';}finally{body.querySelector('.dm-upload-result')?.remove();if(review.hidden)stage(false);upload.value='';if(d.isConnected){lock(false);if(!review.hidden)validateNow();}}
 };
 f.onsubmit=async e=>{
  e.preventDefault();if(busy||save.disabled||!records.length||uncertain||!active())return;const name='Excel';const payload={sourceSystem:name,rows:records};
  if(new TextEncoder().encode(JSON.stringify(payload)).length>28000){errors.textContent='Split this import into smaller batches.';return;}
  lock(true);if(!await dashmizeDeleteConfirm('Create '+records.length+' '+(records.length===1?unit:unit+'s')+'?','Only selected ready records will be created. Supplier bills are saved as drafts.')){if(d.isConnected)lock(false);return;}
  if(!active()||!d.isConnected){if(d.isConnected)lock(false);return;}
  try{const result=spec?await spec.send(records,hotel):await dmCoreCommand(kind==='booking'?'booking.excel_import':'fnb.excel_import',payload,hotel);showToast(result.count+' '+unit+(result.count===1?'':'s')+' created.');
   if(selectedRows.length<review.querySelectorAll('tbody tr').length){
    review.removePosted(selectedRows);cancel.disabled=true;
   }else d.close();if(spec){if(active())await spec.refresh();}else if(staffContext){if(!d.isConnected&&active())showPage(module);}else if(kind==='booking')dmCoreView(()=>renderBookings());else{await dmReloadFnb(true);fbRender();}}catch(e){
     if(e.completed){review.removePosted([...new Set(selectedRows.map(x=>x.group))].slice(0,e.completed).flat());uncertain=!!(e.uncertain||e.acknowledged);errors.textContent=e.completed+' bills created. Check the register before reopening this file.';return;}
     uncertain=!!e.uncertain||!!e.acknowledged||!!e.reported;errors.textContent=e.userSafe?e.message:'Import not confirmed. Check the register before retrying.';}finally{if(d.isConnected){lock(false);cancel.disabled=uncertain||!!review.dataset.posted;validateNow();}}
 };
 d.showModal();
};

// Staff workspaces deliberately do not load the owner snapshot.
const staffPanel=window.dmCoreStaffPanel;
if(staffPanel)window.dmCoreStaffPanel=(host,hotel,rpc,choose,logout,module)=>{
 const out=staffPanel(host,hotel,rpc,choose,logout,module);
 if(['bookings','fnb'].includes(module)){
  const perms=hotel.permissions?.[module]||[];
  if(perms.includes('view')&&perms.includes('create')){
   const b=el('button','btn btn-outline-secondary btn-sm dm-excel-upload-button','Upload Excel');
   b.type='button';b.id='dmStaffExcelUpload';b.onclick=()=>window.dmOpenExcelImport(module==='bookings'?'booking':'kot',{hotel:hotel.id,root:host,perms:[...perms]});
   const heading=host.querySelector(':scope > h4');if(heading)heading.after(b);else host.prepend(b);
  }
 }
 return out;
};
})();
