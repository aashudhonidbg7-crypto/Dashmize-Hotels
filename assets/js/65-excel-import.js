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
window.dmOpenExcelImport=(kind,staffContext=null)=>{
 if(!['booking','kot'].includes(kind))return;
 const module=kind==='booking'?'bookings':'fnb',fields=kind==='booking'?booking:kot,hotel=staffContext?.hotel||DB_KEY,actor=staffContext?window.dmStaffUserId:currentUser?.username;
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
 const stage=ready=>{d.classList.toggle('dm-browse',!ready);foot.hidden=note.hidden=msg.hidden=!ready;};
 stage(false);
 const lock=v=>{busy=v;upload.disabled=close.disabled=cancel.disabled=template.disabled=v;save.disabled=v||!records.length||uncertain||!!linked.querySelector('input:not(:checked)');};
 close.onclick=cancel.onclick=()=>{if(!busy)d.close();};d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});d.addEventListener('close',()=>{++mappingSeq;d.remove();},{once:true});
 template.onclick=async()=>{try{await dmDownloadBulkTemplate(fields,kind==='booking'?'Booking_Import':'KOT_Import');}catch{errors.textContent='Could not download the template.';}};
 upload.onchange=async()=>{
  const file=upload.files[0];if(!file||busy)return;const seq=++mappingSeq;records=[];stage(false);linked.replaceChildren();review.hidden=true;review.replaceChildren();errors.textContent='';lock(true);
  try{
   const extra=kind==='booking'?bookingReview:kotReview;
   const mappingFields=[...fields,...extra.map(f=>({...f,label:f.label+' (review only)',aliases:[f.label,...f.aliases]}))];
   const detected=await dmReadMappedImport(file,mappingFields,true);if(!detected)return;let saved=[],timer;
   try{
    const templates=await Promise.race([
     dmCoreQuery('dm_excel_templates',{p_hotel:hotel,p_kind:kind}),
     new Promise(resolve=>{timer=setTimeout(()=>resolve([]),1800);})
    ]);
    if(Array.isArray(templates))saved=templates.filter(t=>t&&typeof t.name==='string'&&t.mapping);
   }catch{/* Optional templates must never prevent mapping a local file. */}
   finally{clearTimeout(timer);}
   if(!active()||!d.isConnected||seq!==mappingSeq)return;
   const values=await dmMapImportDialog(detected,mappingFields,{allowIncomplete:true,label:kind==='booking'?'booking':'KOT',kind,templates:saved,saveTemplate:(name,mapping)=>{if(!active())throw invalid('Workspace changed.');return dmCoreQuery('dm_excel_template_save',{p_hotel:hotel,p_kind:kind,p_name:name,p_mapping:mapping});}});
   if(!values||!active()||!d.isConnected||seq!==mappingSeq)return;
   const table=el('table','table table-sm'),thead=el('thead'),row=el('tr');row.append(el('th','','#'));for(const f of fields)row.append(el('th','',f.label));thead.append(row);const tb=el('tbody');
   for(const [i,v] of values.entries()){const tr=el('tr');tr.append(el('td','',String(i+1)));for(const f of fields){const td=el('td'),input=el('input','form-control form-control-sm');input.value=v[f.key]||'';input.setAttribute('aria-label',f.label+' record '+(i+1));input.oninput=()=>{v[f.key]=input.value;validate();};td.append(input);tr.append(td);}tb.append(tr);}
   table.append(thead,tb);review.append(table);stage(true);review.hidden=false;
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
   function validate(){try{records=build(kind,values,fields);msg.textContent=values.length+' spreadsheet rows · '+records.length+' '+(kind==='booking'?'bookings':'KOTs')+' ready for review';errors.textContent='';}catch(e){records=[];msg.textContent='Review the record below before importing.';errors.textContent=e.message;}save.disabled=busy||!records.length||uncertain||(ack.isConnected&&!approved.checked);}
   validate();
  }catch(e){errors.textContent=e.userSafe?e.message:'Unable to open this file. Save an unprotected copy as .xlsx or CSV and retry.';}finally{upload.value='';if(d.isConnected)lock(false);}
 };
 f.onsubmit=async e=>{
  e.preventDefault();if(busy||save.disabled||!records.length||uncertain||!active())return;const name='Excel';const payload={sourceSystem:name,rows:records};
  if(new TextEncoder().encode(JSON.stringify(payload)).length>28000){errors.textContent='Split this import into smaller batches.';return;}
  lock(true);if(!await dashmizeDeleteConfirm('Import '+records.length+' '+(kind==='booking'?'bookings':'KOTs')+'?','Records will be created together after server validation. No historical payments or invoices will be posted.')){if(d.isConnected)lock(false);return;}
  if(!active()||!d.isConnected){if(d.isConnected)lock(false);return;}
  try{const result=await dmCoreCommand(kind==='booking'?'booking.excel_import':'fnb.excel_import',payload,hotel);showToast(result.count+' records imported.');d.close();if(staffContext){if(active())showPage(module);}else if(kind==='booking')dmCoreView(()=>renderBookings());else{await dmReloadFnb(true);fbRender();}}catch(e){uncertain=!!e.uncertain||!!e.acknowledged||!!e.reported;errors.textContent=e.userSafe?e.message:'Import not confirmed. Check the register before retrying.';}finally{if(d.isConnected)lock(false);}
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
