/* DASHMIZE V3 — shared document helpers and F&B master-data */
function erpValidDocument(file){
  return !!file&&file.size>0&&file.size<=10*1024*1024&&/\.(pdf|png|jpe?g|webp)$/i.test(file.name)&&['application/pdf','image/png','image/jpeg','image/webp',''].includes(file.type);
}
function erpNewDocument(file,meta={}){
  return {id:(globalThis.crypto?.randomUUID?.()||('doc-'+Date.now()+'-'+Math.random().toString(36).slice(2))),name:file.name,size:file.size,type:file.type||(/\.pdf$/i.test(file.name)?'application/pdf':'image/'+file.name.split('.').pop().toLowerCase().replace('jpg','jpeg')),time:new Date().toISOString(),by:currentUser.username,...meta};
}
const fbDefaultCategories=['Drinks','Foods','Other'];
function fbCategoryKey(value){return String(value||'').trim().toLowerCase();}
function fbCategories(){
  const d=fbData();d.categories||=[...fbDefaultCategories];
  const all=[...fbDefaultCategories,...d.categories,...d.menu.map(m=>m.category)].filter(Boolean);
  return all.filter((v,i)=>all.findIndex(x=>fbCategoryKey(x)===fbCategoryKey(v))===i);
}
function fbCategoryOptions(selected){
  return '<option value="">Select category</option>'+fbCategories().map(c=>`<option value="${safeText(c)}" ${fbCategoryKey(c)===fbCategoryKey(selected)?'selected':''}>${safeText(c)}</option>`).join('');
}
function fbCategoryRefresh(){
  const el=byId('fbm_category');if(el){const old=el.value;el.innerHTML=fbCategoryOptions(old);}
  for(const select of document.querySelectorAll('#fbBulkRows select:not(.dm-unit-select)')){const old=select.value;select.innerHTML=fbCategoryOptions(old);}
  if(fbView==='menu')fbRender();
}
function fbCategoryPopup(button,inForm){
  const items=[];if(can('fnb','create'))items.push(['Add category',()=>fbCategoryAdd()]);
  if(can('fnb','edit'))items.push(['Edit category',()=>fbCategoryChange(false)],['Delete category',()=>fbCategoryChange(true)]);
  if(items.length)bookingPopup(button,items);
}
async function fbCategoryAdd(){
  if(!can('fnb','create'))return;
  const name=(await dmReviewPrompt('New menu category'))?.trim();if(!name)return;
  const categories=fbCategories();if(categories.some(c=>fbCategoryKey(c)===fbCategoryKey(name)))return showToast('Category already exists.',true);
  const d=fbData();d.categories=[...categories,name];if(!fbPersist()){d.categories=categories;return;}fbCategoryRefresh();if(byId('fbm_category'))byId('fbm_category').value=name;
}
async function fbCategoryChange(remove){
  if(!can('fnb','edit'))return;
  const all=fbCategories(),custom=all.filter(c=>!fbDefaultCategories.some(x=>fbCategoryKey(x)===fbCategoryKey(c)));
  if(!custom.length)return showToast('Drinks, Foods and Other are fixed. Add a custom category to edit or delete.',true);
  const old=(await dmReviewPrompt('Enter custom category name:\n'+custom.join(', ')))?.trim(),name=custom.find(x=>fbCategoryKey(x)===fbCategoryKey(old));if(!name)return;
  const d=fbData(),used=d.menu.filter(m=>fbCategoryKey(m.category)===fbCategoryKey(name));
  if(remove&&used.length)return showToast('Move the items to another category before deleting.',true);
  const next=remove?null:(await dmReviewPrompt('Rename '+name,name))?.trim();if(!remove&&(!next||all.some(x=>x!==name&&fbCategoryKey(x)===fbCategoryKey(next))))return showToast('Enter a unique category name.',true);
  if(remove&&!(await dmReviewConfirm('Delete category '+name+'?')))return;
  d.categories=all.filter(x=>x!==name);if(next)d.categories.push(next);
  used.forEach(m=>m.category=next);
  if(!fbPersist()){d.categories=all;used.forEach(m=>m.category=name);return;}fbCategoryRefresh();showToast('Category updated.');
}
// Integration contract: AI proposes lines; exact master ID/name sets rate and GST.
// An unknown or ambiguous item is never assigned an inferred price or tax.
function fbMatchExtractedLines(lines,menu){
  const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  return lines.filter(l=>l&&typeof l==='object').slice(0,200).map(l=>{
    const raw=String(l.name||'').trim(),matches=menu.filter(m=>norm(m.name)===norm(raw)&&norm(raw));
    const byIdMatch=menu.find(m=>l.menuId&&String(m.id)===String(l.menuId));
    const m=byIdMatch&&(!raw||norm(byIdMatch.name)===norm(raw))?byIdMatch:matches.length===1?matches[0]:null;
    const qty=Number(l.qty??l.quantity),validQty=Number.isInteger(qty)&&qty>0;
    return {name:m?.name||raw,menuId:m?.id||null,qty:validQty?qty:'',rate:m?Number(m.rate):0,tax:m?Number(m.tax):0,remarks:String(l.remarks||'').slice(0,400),unresolved:!m,manual:!m};
  });
}
/* KOT document export — real PNG image, local canvas, rather than an HTML download. */
function fbTicketCanvas(o){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),W=980;
  const lineHeight=64,rows=o.lines||[],H=360+rows.length*lineHeight+160;
  canvas.width=W*2;canvas.height=H*2;ctx.scale(2,2);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
  const ink='#17365d',muted='#52647c',pad=35;
  function txt(value,x,y,align='left',size=19,bold=false,max=860){ctx.textAlign=align;ctx.fillStyle=ink;ctx.font=(bold?'600 ':'')+size+'px Arial';const text=String(value??'');ctx.fillText(text,x,y,max);}
  function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
  txt(o.hotel||DB.settings.legalName||'Your Hotel',pad,53,'left',30,true);txt(fbNumber(o),W-pad,50,'right',19,true);
  rect(pad,74,W-pad*2,49,'#14365d');ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='600 23px Arial';ctx.fillText('KITCHEN ORDER TICKET',W/2,107);
  txt((o.resourceType===1?'Banquet: ':o.resourceType===2?'Table: ':'Room: ')+(o.room||fbRoom(fbBooking(o.bookingId))),pad,156,'left',18,true);txt('Date: '+new Date(o.time).toLocaleDateString('en-IN'),W-pad,156,'right',17);
  txt('Guest: '+(o.guest||fbGuest(fbBooking(o.bookingId))),pad,183,'left',18,false,520);txt(o.reservationId?'Reservation '+o.reservationId.slice(0,8):'Booking #'+o.bookingId,W-pad,183,'right',17);
  txt('Order by: '+(o.orderedBy||o.by||'—'),pad,210,'left',17,false,520);txt('Status: '+fbStatus(o.status),W-pad,210,'right',17);
  txt('Reference: '+(o.reference||'—'),pad,237,'left',16,false,540);txt('Table: '+(o.tableNo||'—'),W-pad,237,'right',16);
  rect(pad,253,W-pad*2,40,'#fff0b5');txt('Item',pad+10,279,'left',17,true);txt('Qty',535,279,'right',17,true);txt('Rate',665,279,'right',17,true);txt('GST',790,279,'right',17,true);txt('Total',W-pad-10,279,'right',17,true);
  let y=293;
  for(const l of rows){txt(l.name,pad+10,y+24,'left',19,true,420);txt(l.qty,535,y+24,'right',18);txt(inr(l.rate),665,y+24,'right',17);txt(inr(l.gst),790,y+24,'right',17);txt(inr(Number(l.amount||0)+Number(l.gst||0)),W-pad-10,y+24,'right',17,true);if(l.remarks)txt(l.remarks,pad+10,y+48,'left',14,false,450);rect(pad,y+lineHeight-1,W-pad*2,1,'#dce4ed');y+=lineHeight;}
  const t=fbTotals(rows);txt('Subtotal',620,y+32,'left',17);txt(inr(t.amount),W-pad,y+32,'right',17);txt('GST',620,y+60,'left',17);txt(inr(t.gst),W-pad,y+60,'right',17);rect(610,y+74,W-pad-610,42,'#fff4cf');ctx.fillStyle=ink;ctx.font='600 19px Arial';ctx.textAlign='left';ctx.fillText('Total',622,y+101);ctx.textAlign='right';ctx.fillText(inr(t.amount+t.gst),W-pad-10,y+101);
  txt('Instructions',pad,y+31,'left',17,true);txt(o.instructions||'—',pad,y+56,'left',16,false,530);
  return canvas;
}
function fbExportTicketImage(o,download){
  const w=download?null:window.open('','_blank');if(!download&&!w)return showToast('Allow pop-ups to view this document.',true);
  try{fbTicketCanvas(o).toBlob(blob=>{if(!blob){w?.close();return showToast('Could not render KOT image.',true);}if(download)fbSaveBlob(blob,fbNumber(o)+'.png');else{const url=URL.createObjectURL(blob);w.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000);}},'image/png');}catch(e){w?.close();showToast('Could not render KOT image.',true);}
}
/* EXPENSES 01 — register filters, selection, paging and role-checked actions */
let expRegisterPage=0,expRegisterSize=100,expSearch='',expVendorFilter=new Set(),expCategoryFilter=new Set(),expStatusFilter=new Set();
const expSelected=new Set();
function expCan(action){return can('expenses',action);}
function expAllRows(){return getOrg().expenses.slice().reverse().filter(e=>(!expVendorFilter.size||expVendorFilter.has(String(e.vendorId)))&&(!expCategoryFilter.size||expCategoryFilter.has(e.category))&&(!expStatusFilter.size||expStatusFilter.has(e.status))&&(!expSearch||[e.expenseId,e.vendorName,e.category,e.invoiceNo,e.description,e.status].join(' ').toLowerCase().includes(expSearch.toLowerCase())));}
function expHeaderFilter(button,kind){
  const all=getOrg().expenses;let values=[];
  if(kind==='vendor')values=[...new Map(all.map(e=>[String(e.vendorId),e.vendorName])).entries()];
  else if(kind==='category')values=[...new Set(all.map(e=>e.category).filter(Boolean))].map(x=>[x,x]);
  else values=[...new Set(all.map(e=>e.status))].map(x=>[x,x]);
  dmExpenseCheckboxMenu(button,values,kind==='vendor'?expVendorFilter:kind==='category'?expCategoryFilter:expStatusFilter,v=>expApplyFilter(kind,v));
}
function expApplyFilter(kind,value){const selected=new Set(value instanceof Set?value:value?[value]:[]);if(kind==='vendor')expVendorFilter=selected;else if(kind==='category')expCategoryFilter=selected;else expStatusFilter=selected;expRegisterPage=0;expSelected.clear();renderAllExpenses();}
function expStats(){
  const list=getOrg().expenses,total=list.reduce((n,e)=>n+Number(e.total||0),0),due=list.filter(e=>e.status==='Approved').reduce((n,e)=>n+Number(e.total||0),0),paid=list.filter(e=>e.status==='Paid').reduce((n,e)=>n+Number(e.paidAmount??e.total??0),0);
  byId('expenseSummary').innerHTML='<div class="expense-metrics">'+[['Total expenses',inr(total),'wallet2','blue'],['Approved payable',inr(due),'hourglass-split','orange'],['Paid expenses',inr(paid),'check-circle','green'],['Pending approval',list.filter(e=>e.status==='Pending Approval').length,'file-earmark-check','purple']].map(([k,v,i,c])=>`<div class="fb-stat ${c}"><i class="bi bi-${i}"></i><div><small>${k}</small><strong>${v}</strong></div></div>`).join('')+'</div>';
}
renderAllExpenses=function(){
  if(!expCan('view'))return;const list=expAllRows();
  expRegisterPage=Math.min(expRegisterPage,Math.max(0,Math.ceil(list.length/expRegisterSize)-1));
  const page=list.slice(expRegisterPage*expRegisterSize,(expRegisterPage+1)*expRegisterSize);
  for(const id of [...expSelected])if(!list.some(e=>e.id===id))expSelected.delete(id);
  byId('expAllToolbar').innerHTML=`<div><input id="expSearch" class="form-control form-control-sm" style="width:195px" value="${safeText(expSearch)}" placeholder="Search expenses" oninput="expSearch=this.value;expRegisterPage=0;expSelected.clear();renderAllExpenses();byId('expSearch').focus();byId('expSearch').setSelectionRange(expSearch.length,expSearch.length)">${expVendorFilter.size||expCategoryFilter.size||expStatusFilter.size?'<button class="btn btn-sm btn-outline-secondary" onclick="expVendorFilter.clear();expCategoryFilter.clear();expStatusFilter.clear();expRegisterPage=0;expSelected.clear();renderAllExpenses()">Clear filters</button>':''}</div><div>${expSelected.size?`<span class="small text-muted">${expSelected.size} selected</span><button class="btn btn-sm btn-outline-primary" onclick="expBulkMenu(this)">Actions <i class="bi bi-chevron-down"></i></button><button class="btn btn-sm btn-link" onclick="expSelected.clear();renderAllExpenses()">Clear</button>`:''}</div>`;
  byId('expAllHead').innerHTML=`<tr><th><input type="checkbox" aria-label="Select displayed expenses" ${page.length&&page.every(e=>expSelected.has(e.id))?'checked':''} onchange="expSelectPage(this.checked)"></th><th>Expense ID</th><th>Date</th><th>Vendor <button class="btn btn-sm p-0 ms-1 ${expVendorFilter.size?'text-primary':''}" aria-label="Filter vendor" onclick="expHeaderFilter(this,'vendor')"><i class="bi bi-funnel"></i></button></th><th>Category <button class="btn btn-sm p-0 ms-1 ${expCategoryFilter.size?'text-primary':''}" aria-label="Filter category" onclick="expHeaderFilter(this,'category')"><i class="bi bi-funnel"></i></button></th><th>Amount</th><th>GST</th><th>Total</th><th>Status <button class="btn btn-sm p-0 ms-1 ${expStatusFilter.size?'text-primary':''}" aria-label="Filter status" onclick="expHeaderFilter(this,'status')"><i class="bi bi-funnel"></i></button></th><th>Actions</th></tr>`;
  byId('allExpensesBody').innerHTML=page.map(e=>`<tr><td><input type="checkbox" aria-label="Select expense" ${expSelected.has(e.id)?'checked':''} onchange="expSelect(${e.id},this.checked)"></td><td><button class="btn btn-link p-0" onclick="viewExpense(${e.id})">${safeText(e.expenseId)}</button></td><td>${safeText(e.date)}</td><td>${safeText(e.vendorName)}</td><td>${safeText(e.category)}</td><td>${inr(e.amount)}</td><td>${inr(Number(e.cgst||0)+Number(e.sgst||0)+Number(e.igst||0))}</td><td>${inr(e.total)}</td><td>${expBadge(e.status)}</td><td><button class="fb-dots" aria-label="Expense actions" onclick="expRowMenu(this,${e.id})">⋮</button></td></tr>`).join('')||'<tr><td colspan="10" class="text-center text-muted py-4">No expenses found.</td></tr>';
  byId('expAllFooter').innerHTML=`<label>Rows per page <select onchange="expRegisterSize=+this.value;expRegisterPage=0;renderAllExpenses()">${[10,25,50,100].map(n=>`<option ${n===expRegisterSize?'selected':''}>${n}</option>`).join('')}</select></label><span>${list.length?expRegisterPage*expRegisterSize+1:0}–${Math.min(list.length,(expRegisterPage+1)*expRegisterSize)} of ${list.length} <button class="btn btn-sm" ${expRegisterPage===0?'disabled':''} onclick="expRegisterPage--;renderAllExpenses()">‹</button><button class="btn btn-sm" ${(expRegisterPage+1)*expRegisterSize>=list.length?'disabled':''} onclick="expRegisterPage++;renderAllExpenses()">›</button></span>`;
  expStats();
};
function expSelect(id,v){v?expSelected.add(id):expSelected.delete(id);renderAllExpenses();}
function expSelectPage(v){expAllRows().slice(expRegisterPage*expRegisterSize,(expRegisterPage+1)*expRegisterSize).forEach(e=>v?expSelected.add(e.id):expSelected.delete(e.id));renderAllExpenses();}
function expRowMenu(button,id){
  const e=getOrg().expenses.find(x=>x.id===id);if(!e)return;const items=[['View details',()=>viewExpense(id)]];
  if(['Draft','Sent Back'].includes(e.status)&&e.createdBy===currentUser.username&&expCan('edit'))items.push(['Edit',()=>editExpense(id)],['Submit for approval',()=>expBulkSubmit([id])]);
  if(e.status==='Approved'&&expCan('markpaid'))items.push(['Mark as paid',()=>openMarkExpensePaid(id)]);
  if(e.status==='Draft'&&expCan('delete'))items.push(['Delete draft',()=>deleteExpense(id)]);
  bookingPopup(button,items);
}
function expBulkMenu(button){
  const ids=[...expSelected],items=[];
  if(expCan('markpaid'))items.push(['Mark as paid',()=>expBulkPayOpen(ids)]);
  if(expCan('edit'))items.push(['Submit for approval',()=>expBulkSubmit(ids)]);
  if(expCan('delete'))items.push(['Delete drafts',()=>expBulkDelete(ids)]);
  if(expCan('export'))items.push(['Export selected',()=>expExport(ids)]);
  if(items.length)bookingPopup(button,items);else showToast('No bulk action permission.',true);
}
function expRowsByIds(ids){return getOrg().expenses.filter(e=>ids.includes(e.id));}
function expExport(ids){if(expCan('export'))exportCSV('Expenses',['Expense ID','Date','Vendor','Category','Amount','GST','Total','Status'],expRowsByIds(ids).map(e=>[e.expenseId,e.date,e.vendorName,e.category,e.amount,Number(e.cgst||0)+Number(e.sgst||0)+Number(e.igst||0),e.total,e.status]));}
function expCommit(rows,old){try{saveDB(DB);return true;}catch(e){rows.forEach((r,i)=>{for(const k of Object.keys(r))delete r[k];Object.assign(r,old[i]);});showToast('Could not save changes.',true);return false;}}
function expBulkPayOpen(ids){
  const rows=expRowsByIds(ids);if(!expCan('markpaid')||!rows.length||rows.length!==ids.length||rows.some(e=>e.status!=='Approved'))return showToast('Select only approved, unpaid expenses.',true);
  previewModal('Mark expenses as paid',`<form onsubmit="event.preventDefault();expBulkPay([${ids.join(',')}])"><div class="fb-total mb-3">${rows.length} expenses · Total ${inr(rows.reduce((n,e)=>n+Number(e.total),0))}</div><div class="row g-3"><label class="col-md-6">Payment date <span class="required-star">*</span><input id="expBulkDate" required type="date" class="form-control" value="${new Date().toISOString().slice(0,10)}"></label><label class="col-md-6">Payment method <span class="required-star">*</span><select class="form-select" id="expBulkMethod"><option>Bank Transfer</option><option>UPI</option><option>Cash</option><option>Card</option></select></label><label class="col-12">Batch payment reference (optional)<input class="form-control" id="expBulkRef"></label></div><p class="small text-muted mt-3">This records a completed payment; it does not initiate a bank transfer.</p><button class="btn btn-primary">Confirm payment</button></form>`);
}
function expBulkPay(ids){
  const rows=expRowsByIds(ids),date=byId('expBulkDate').value,method=byId('expBulkMethod').value,ref=byId('expBulkRef').value.trim();
  if(!expCan('markpaid')||!date||!rows.length||rows.length!==ids.length||rows.some(e=>e.status!=='Approved'))return showToast('Selection changed or payment details missing.',true);
  const old=rows.map(e=>JSON.parse(JSON.stringify(e)));rows.forEach(e=>{Object.assign(e,{status:'Paid',paymentDate:date,paymentMethodPaid:method,transactionRef:ref,paidAmount:e.total});(e.history||=[]).push({action:'Marked as Paid',by:currentUser.name,at:new Date().toLocaleString('en-IN'),note:'Bulk payment · '+inr(e.total)+' · '+method});});
  if(!expCommit(rows,old))return;expSelected.clear();fbClose();renderAllExpenses();showToast(rows.length+' expenses marked paid.');
}
function expBulkSubmit(ids){
  const rows=expRowsByIds(ids);if(!expCan('edit')||!rows.length||rows.length!==ids.length||rows.some(e=>!['Draft','Sent Back'].includes(e.status)||e.createdBy!==currentUser.username))return showToast('Select your own draft or sent-back expenses.',true);
  const old=rows.map(e=>JSON.parse(JSON.stringify(e)));rows.forEach(submitExpenseForApproval);if(!expCommit(rows,old))return;expSelected.clear();renderAllExpenses();renderPendingApproval();showToast('Expenses submitted.');
}
async function expBulkDelete(ids){
  const org=getOrg(),rows=expRowsByIds(ids);if(!expCan('delete')||!rows.length||rows.length!==ids.length||rows.some(e=>e.status!=='Draft'))return showToast('Select draft expenses only.',true);
  if(!await dashmizeDeleteConfirm('Delete drafts?',`Delete ${rows.length} draft expense(s)?`))return;
  if(rows.some(e=>e.status!=='Draft'))return showToast('An expense has changed.',true);
  const old=org.expenses,uploads=expUploads(),snapshot=uploads.map(u=>({...u}));org.expenses=old.filter(e=>!ids.includes(e.id));
  uploads.filter(u=>ids.includes(u.expenseId)).forEach(u=>{u.status='review';delete u.expenseId;});
  try{saveDB(DB);}catch(e){org.expenses=old;org.billUploads=snapshot;return showToast('Could not save changes.',true);}
  expSelected.clear();renderAllExpenses();showToast('Draft expenses deleted.');
}
/* EXPENSES 02 — persistent upload register and assisted/manual invoice review */
function expUploads(){const org=getOrg();return org.billUploads||=[];}
let expUploadFilter='all';
function expUploadStatus(u){return ({review:'Needs review',failed:'Extraction failed',saved:'Saved'})[u.status]||u.status;}
function expUploadView(id){
  const u=expUploads().find(x=>x.id===id);if(!u||!expCan('view'))return;
  previewModal(u.name,`<div id="expOriginalPreview">Loading document…</div><div class="mt-3 text-end"><button class="btn btn-outline-primary" onclick="expDownload('${u.id}')">Download original</button></div>`);
  fbShowFile(u,byId('expOriginalPreview'));
}
async function expDownload(id){
  const u=expUploads().find(x=>x.id===id);if(!u||!expCan('view'))return;
  try{const blob=await fbGetBlob(u);if(!blob)throw Error();fbSaveBlob(blob,u.name);}catch(e){showToast('Document unavailable on this browser.',true);}
}
openBillUpload=function(){
  if(!expCan('create'))return showToast('Permission denied.',true);
  if(currentExpTab!=='uploads')showExpTab('uploads');
  previewModal('Upload bills',`<form onsubmit="event.preventDefault();expUploadSubmit()"><label class="fb-upload-zone"><i class="bi bi-cloud-arrow-up"></i><strong>Select supplier bills / invoices</strong><small class="d-block text-muted">PDF, JPG, PNG, WEBP · Up to 10 MB per file</small><input type="file" id="expUploadFiles" multiple required class="form-control mt-3" accept=".pdf,.jpg,.jpeg,.png,.webp"></label><div class="mt-3 text-end"><button class="btn btn-primary" id="expUploadSubmit">Upload for review</button></div></form>`);
};
async function expUploadSubmit(){
  if(!expCan('create'))return;
  const files=[...byId('expUploadFiles').files];if(!files.length||files.some(f=>!erpValidDocument(f)))return showToast('Choose valid PDF or image files under 10 MB.',true);
  const button=byId('expUploadSubmit');if(button.disabled)return;button.disabled=true;button.textContent='Uploading…';let count=0,failed=0;
  for(const file of files){
    const u=erpNewDocument(file,{status:'review',fields:{},extractionNote:'Ready for manual review.'});
    try{
      await fbFileStore('put',u.id,file);expUploads().push(u);
      if(!fbPersist()){expUploads().pop();await fbFileStore('delete',u.id);throw Error('Save failed');}
      count++;
      // Backend integration receives the original bill and vendor/category context. It returns suggestions only.
      if(typeof window.dashmizeExtractExpense==='function'){
        try{
          const r=await window.dashmizeExtractExpense(file,{vendors:getOrg().vendors.map(v=>({id:v.id,name:v.name,gstin:v.gstin})),categories:[...byId('exp_category').options].map(o=>o.value)});
          if(!r||typeof r!=='object')throw Error('No extraction');
          u.fields=expNormalizeExtraction(r);u.extractionNote='Review the extracted fields before saving.';
        }catch(e){u.status='failed';u.extractionNote='Extraction failed. Enter or correct details manually.';}
        fbPersist();
      }
    }catch(e){failed++;}
  }
  button.disabled=false;button.textContent='Upload for review';if(!count)return showToast('No files saved.',true);
  expUploadFilter='review';renderUploadHistory();fbAfterClose(()=>bookingSuccess('Bills Uploaded',`${count} files ready for review${failed?` · ${failed} failed`:''}`,{kind:'upload',subtitle:'Review the bill details before creating expenses.'}));
}
function expNormalizeExtraction(r){
  const f={};for(const k of ['date','invoiceNo','vendorName','gstin','category','department','description','paymentMethod','remarks'])f[k]=String(r[k]??'').slice(0,1000);
  for(const k of ['amount','cgst','sgst','igst'])f[k]=r[k]!=null&&String(r[k]).trim()!==''&&Number.isFinite(Number(r[k]))&&Number(r[k])>=0?Number(r[k]):'';
  const vendors=getOrg().vendors.filter(v=>v.status==='Active'),tax=f.gstin.trim().toUpperCase(),name=f.vendorName.trim().toLowerCase();
  const matched=vendors.filter(v=>tax?String(v.gstin||'').trim().toUpperCase()===tax:String(v.name||'').trim().toLowerCase()===name&&name);
  if(matched.length===1)f.vendorId=matched[0].id;return f;
}
renderUploadHistory=function(){
  if(!expCan('view'))return;
  const all=expUploads(),pending=all.filter(u=>['review','failed'].includes(u.status)).length;
  byId('expUploadToolbar').innerHTML=`<div class="expense-toolbar"><div><button class="btn btn-sm ${expUploadFilter==='all'?'btn-primary':'btn-outline-secondary'}" onclick="expUploadFilter='all';renderUploadHistory()">All uploads</button><button class="btn btn-sm ${expUploadFilter==='review'?'btn-primary':'btn-outline-secondary'}" onclick="expUploadFilter='review';renderUploadHistory()">Needs review (${pending})</button><button class="btn btn-sm ${expUploadFilter==='saved'?'btn-primary':'btn-outline-secondary'}" onclick="expUploadFilter='saved';renderUploadHistory()">Saved</button></div><div>${expCan('create')?'<button class="btn btn-sm btn-primary" onclick="openBillUpload()"><i class="bi bi-upload"></i> Upload bills</button>':''}</div></div>`;
  const list=all.slice().reverse().filter(u=>expUploadFilter==='all'||(expUploadFilter==='review'?['review','failed'].includes(u.status):u.status==='saved'));
  byId('uploadHistory').innerHTML=list.map(u=>`<tr><td><button class="btn btn-link p-0" onclick="${u.status==='saved'||!expCan('create')?'expUploadView':'expReviewUpload'}('${u.id}')"><i class="bi bi-file-earmark me-1"></i>${safeText(u.name)}</button></td><td>${Math.ceil(u.size/1024)} KB</td><td>${safeText(fbDate(u.time))}</td><td><span class="fb-pill ${safeText(u.status)}">${safeText(expUploadStatus(u))}</span></td><td>${['review','failed'].includes(u.status)&&expCan('create')?`<button class="btn btn-sm btn-outline-primary me-1" onclick="expReviewUpload('${u.id}')">Review</button>`:''}<button class="fb-dots" onclick="expUploadMenu(this,'${u.id}')" aria-label="Actions">⋮</button></td></tr>`).join('')||'<tr><td colspan="5" class="text-center text-muted py-4">No documents found.</td></tr>';
};
function expUploadMenu(button,id){
  const u=expUploads().find(x=>x.id===id);if(!u)return;const items=[['View original',()=>expUploadView(id)],['Download',()=>expDownload(id)]];
  if(u.status==='saved'&&u.expenseId)items.push(['View expense',()=>viewExpense(u.expenseId)]);
  else if(expCan('create'))items.push(['Review details',()=>expReviewUpload(id)],['Discard upload',()=>expDiscardUpload(id)]);
  bookingPopup(button,items);
}
async function expDiscardUpload(id){
  const u=expUploads().find(x=>x.id===id);if(!expCan('create')||!u||u.status==='saved')return;
  if(!await dashmizeDeleteConfirm('Delete uploaded bill?','This unposted document will be removed.'))return;
  const org=getOrg(),old=org.billUploads;org.billUploads=old.filter(x=>x!==u);
  if(!fbPersist()){org.billUploads=old;return;}await fbFileStore('delete',id).catch(()=>{});renderUploadHistory();
}
function expOptions(id,selected){return [...byId(id).options].map(o=>`<option ${o.value===selected?'selected':''} value="${safeText(o.value)}">${safeText(o.textContent)}</option>`).join('');}
function expReviewUpload(id){
  const u=expUploads().find(x=>x.id===id);if(!expCan('create')||!u||!['review','failed'].includes(u.status))return;
  const f=u.fields||{},vendors=getOrg().vendors.filter(v=>v.status==='Active');
  previewModal('Review uploaded bill',`<div class="exp-review-layout"><div><div class="exp-bill-panel"><strong>${safeText(u.name)}</strong><button class="btn btn-sm btn-outline-secondary" onclick="expDownload('${u.id}')"><i class="bi bi-download"></i></button></div><div id="expReviewPreview">Loading document…</div></div>
  <form id="expenseReviewForm" onsubmit="event.preventDefault();expSaveReview('${id}',event.submitter?.value||'Draft')"><p class="small text-muted">${safeText(u.extractionNote||'Review bill details.')}</p><div class="row g-3">
  <label class="col-md-6">Bill date <span class="required-star">*</span><input type="date" required id="erDate" class="form-control" value="${safeText(f.date||'')}"></label><label class="col-md-6">Supplier invoice no.<input id="erInvoice" class="form-control" value="${safeText(f.invoiceNo||'')}"></label>
  <label class="col-12">Vendor <span class="required-star">*</span><select id="erVendor" required class="form-select" onchange="expReviewVendor()"><option value="">Select vendor</option>${vendors.map(v=>`<option value="${v.id}" ${String(f.vendorId)===String(v.id)?'selected':''}>${safeText(v.name)}</option>`).join('')}</select>${f.vendorName&&!f.vendorId?`<small>Extracted vendor: ${safeText(f.vendorName)}</small>`:''}</label><label class="col-12">Vendor GSTIN<input id="erGSTIN" class="form-control" value="${safeText(f.gstin||'')}"></label>
  <label class="col-md-6">Category <span class="required-star">*</span><select id="erCategory" class="form-select" required><option value="">Select category</option>${expOptions('exp_category',f.category)}</select></label><label class="col-md-6">Department <span class="required-star">*</span><select class="form-select" id="erDepartment" required><option value="">Select department</option>${expOptions('exp_department',f.department)}</select></label>
  <label class="col-12">Description <span class="required-star">*</span><input required id="erDescription" class="form-control" value="${safeText(f.description||'')}"></label>
  ${[['Taxable amount','Amount',f.amount],['CGST','CGST',f.cgst],['SGST','SGST',f.sgst],['IGST','IGST',f.igst]].map(([l,k,v])=>`<label class="col-6">${l}<input class="form-control" type="number" id="er${k}" required min="${k==='Amount'?'0.01':'0'}" step="0.01" oninput="expReviewTotal()" value="${safeText(v===''&&k!=='Amount'?0:v??(k==='Amount'?'':0))}"></label>`).join('')}
  <label class="col-6">Payment method<select class="form-select" id="erMethod">${expOptions('exp_paymentmethod',f.paymentMethod)}</select></label><label class="col-6">Remarks<input id="erRemarks" class="form-control" value="${safeText(f.remarks||'')}"></label>
  </div><div class="fb-total mt-3" id="erTotal"></div><div class="d-flex justify-content-end gap-2 mt-3"><button class="btn btn-outline-secondary" value="Draft">Save draft</button><button class="btn btn-primary" value="Submit">Submit for approval</button></div></form></div>`);
  if(f.vendorId&&!f.gstin)expReviewVendor();
  expReviewTotal();fbShowFile(u,byId('expReviewPreview'));
}
function expReviewVendor(){const v=getOrg().vendors.find(v=>String(v.id)===byId('erVendor').value);if(v)byId('erGSTIN').value=v.gstin||'';}
function expReviewTotal(){byId('erTotal').textContent='Total '+inr(['Amount','CGST','SGST','IGST'].reduce((n,k)=>n+(Number(byId('er'+k).value)||0),0));}
function expSaveReview(id,mode){
  const org=getOrg(),u=expUploads().find(x=>x.id===id);if(!expCan('create')||!u||!['review','failed'].includes(u.status))return;
  const g=k=>byId('er'+k).value.trim(),v=org.vendors.find(v=>String(v.id)===g('Vendor')&&v.status==='Active');
  const amount=Number(g('Amount')),cgst=Number(g('CGST')),sgst=Number(g('SGST')),igst=Number(g('IGST'));
  if(!v||!g('Date')||!g('Category')||!g('Department')||!g('Description')||amount<=0||[amount,cgst,sgst,igst].some(x=>!Number.isFinite(x)||x<0)||igst>0&&(cgst>0||sgst>0))return showToast('Check vendor, required details and tax amounts.',true);
  if(g('Invoice')&&org.expenses.some(e=>e.vendorId===v.id&&String(e.invoiceNo||'').toLowerCase()===g('Invoice').toLowerCase()))return showToast('An expense already exists for this vendor and invoice number.',true);
  const n=org.nextExpenseSeq,old={...u},e={id:n,expenseId:'EXP-'+String(n).padStart(5,'0'),date:g('Date'),invoiceNo:g('Invoice'),vendorId:v.id,vendorName:v.name,category:g('Category'),department:g('Department'),description:g('Description'),amount,cgst,sgst,igst,total:fbRound(amount+cgst+sgst+igst),gstApplicable:cgst+sgst+igst>0,gstin:g('GSTIN'),paymentMethod:g('Method'),remarks:g('Remarks'),createdBy:currentUser.username,createdByName:currentUser.name,createdAt:new Date().toLocaleString('en-IN'),history:[{action:'Reviewed uploaded bill',by:currentUser.name,at:new Date().toLocaleString('en-IN')}],status:'Draft',billUploadIds:[u.id]};
  if(mode==='Submit'&&!dmApprovalReady(amount))return;
  if(mode==='Submit')submitExpenseForApproval(e);
  org.expenses.push(e);org.nextExpenseSeq=n+1;Object.assign(u,{status:'saved',expenseId:e.id});
  if(!fbPersist()){org.expenses.pop();org.nextExpenseSeq=n;Object.assign(u,old);return;}
  renderUploadHistory();expStats();fbAfterClose(()=>bookingSuccess('Expense Saved',e.expenseId+' · '+inr(e.total),{subtitle:'The document is linked to the expense.',actions:[{label:'View expense',run:()=>viewExpense(e.id)}]}));
}
/* EXPENSES 03 — document drawer and approval register */
document.body.insertAdjacentHTML('beforeend',`<aside class="offcanvas offcanvas-end expense-detail-drawer" id="expenseDetailDrawer" tabindex="-1"><div class="offcanvas-header border-bottom"><h5 class="offcanvas-title">Expense details</h5><button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="Close"></button></div><div class="offcanvas-body" id="expenseDetailBody"></div></aside>`);
viewExpense=function(id){
  if(!expCan('view'))return;const e=getOrg().expenses.find(x=>x.id===id);if(!e)return;
  const docs=expUploads().filter(u=>u.expenseId===id||(e.billUploadIds||[]).includes(u.id)),gst=Number(e.cgst||0)+Number(e.sgst||0)+Number(e.igst||0);
  const rows=[['Expense ID',e.expenseId],['Bill date',e.date],['Supplier invoice',e.invoiceNo],['Vendor',e.vendorName],['GSTIN',e.gstin],['Category',e.category],['Department',e.department],['Payment method',e.paymentMethodPaid||e.paymentMethod],['Payment date',e.paymentDate],['Transaction reference',e.transactionRef],['Description',e.description],['Remarks',e.remarks]];
  byId('expenseDetailBody').innerHTML=`<div class="d-flex justify-content-between align-items-center mb-3"><div><h5 class="mb-1">${safeText(e.vendorName)}</h5><span class="text-muted small">${safeText(e.expenseId)}</span></div>${expBadge(e.status)}</div><div class="fb-total text-start mb-3"><small>Total expense</small><h3 class="mt-1 mb-0">${inr(e.total)}</h3></div><div class="expense-detail-grid mb-3">${rows.map(([k,v])=>`<div><span>${k}</span><strong>${safeText(v||'—')}</strong></div>`).join('')}</div><h6>Amount breakdown</h6><div class="expense-detail-grid mb-4">${[['Taxable amount',e.amount],['CGST',e.cgst],['SGST',e.sgst],['IGST',e.igst],['Total GST',gst],['Total',e.total]].map(([k,v])=>`<div><span>${k}</span><strong>${inr(v)}</strong></div>`).join('')}</div><h6>Attached documents</h6>${docs.map(u=>`<div class="expense-doc"><div><strong>${safeText(u.name)}</strong><small class="d-block text-muted">${Math.ceil(u.size/1024)} KB</small></div><div class="d-flex gap-1"><button class="btn btn-sm btn-outline-secondary" onclick="expDocFromDrawer('${u.id}')">View</button><button class="btn btn-sm btn-outline-secondary" onclick="expDownload('${u.id}')">Download</button></div></div>`).join('')}${e.billFile&&/^data:(application\/pdf|image\/(png|jpeg|webp));base64,/i.test(e.billFile)?`<div class="expense-doc"><div>${safeText(e.billName||'Attached bill')}</div><div class="d-flex gap-1"><button class="btn btn-sm btn-outline-secondary" onclick="expLegacyDoc(${e.id})">View</button><button class="btn btn-sm btn-outline-secondary" onclick="expLegacyDoc(${e.id},true)">Download</button></div></div>`:''}${!docs.length&&!e.billFile?'<p class="small text-muted">No attached documents.</p>':''}<h6 class="mt-4">Activity history</h6><div class="table-responsive"><table class="table"><thead><tr><th>Action</th><th>By</th><th>Date</th><th>Note</th></tr></thead><tbody>${(e.history||[]).map(h=>`<tr><td>${safeText(h.action)}</td><td>${safeText(h.by)}</td><td>${safeText(h.at)}</td><td>${safeText(h.note||'')}</td></tr>`).join('')||'<tr><td colspan="4">No activity.</td></tr>'}</tbody></table></div>`;
  bootstrap.Offcanvas.getOrCreateInstance(byId('expenseDetailDrawer')).show();
};
function expDocFromDrawer(id){const el=byId('expenseDetailDrawer');el.addEventListener('hidden.bs.offcanvas',()=>expUploadView(id),{once:true});bootstrap.Offcanvas.getInstance(el)?.hide();}
async function expLegacyDoc(id,download=false){
  const e=getOrg().expenses.find(x=>x.id===id);if(!e||!expCan('view')||!/^data:(application\/pdf|image\/(png|jpeg|webp));base64,/i.test(e.billFile||''))return;
  const w=download?null:window.open('','_blank');if(!download&&!w)return showToast('Allow pop-ups to view the bill.',true);
  try{const blob=await fbGetBlob({data:e.billFile});if(download)fbSaveBlob(blob,e.billName||e.expenseId+(blob.type==='application/pdf'?'.pdf':'.'+blob.type.split('/')[1]));else{const url=URL.createObjectURL(blob);w.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000);}}catch(err){w?.close();showToast('Attachment unavailable.',true);}
}
const expTabV3Base=showExpTab;
showExpTab=function(tab){
  if(!expCan('view'))return;if(tab==='create'&&!expCan('create')&&!expCan('edit'))return showToast('Permission denied.',true);
  expTabV3Base(tab);expStats();if(tab==='uploads')renderUploadHistory();
};
currentExpTab='all';
const expPendingSelected=new Set();
function expPendingRows(){return getOrg().expenses.filter(e=>e.status==='Pending Approval'&&e.approverRoleChain?.[e.currentLevelIndex]===currentUser.jobRole&&e.createdBy!==currentUser.username);}
function expSelectPending(id,on){on?expPendingSelected.add(id):expPendingSelected.delete(id);renderPendingApproval();}
function expSelectPendingAll(on){expPendingRows().forEach(e=>on?expPendingSelected.add(e.id):expPendingSelected.delete(e.id));renderPendingApproval();}
async function expApproveSelected(){
  const rows=expPendingRows().filter(e=>expPendingSelected.has(e.id));
  if(!expCan('approve')||!rows.length||rows.length!==expPendingSelected.size)return showToast('Select expenses requiring your approval.',true);
  if(!(await dmReviewConfirm('Approve '+rows.length+' selected expense(s)?')))return;
  const old=rows.map(e=>JSON.parse(JSON.stringify(e)));for(const e of rows){(e.history||=[]).push({action:'Approved ('+currentUser.jobRole+')',by:currentUser.name,at:new Date().toLocaleString('en-IN')});e.currentLevelIndex++;if(e.currentLevelIndex>=e.approverRoleChain.length)e.status='Approved';}
  if(!expCommit(rows,old))return;expPendingSelected.clear();renderPendingApproval();renderAllExpenses();showToast('Approval actions recorded.');
}
renderPendingApproval=function(){
  if(!expCan('view'))return;const rows=expPendingRows();
  for(const id of [...expPendingSelected])if(!rows.some(e=>e.id===id))expPendingSelected.delete(id);
  const toolbar=byId('expPendingToolbar');if(toolbar)toolbar.innerHTML=expPendingSelected.size&&expCan('approve')?`<div class="expense-toolbar"><span class="small text-muted">${expPendingSelected.size} selected</span><button class="btn btn-sm btn-outline-primary" onclick="expApproveSelected()">Approve selected</button></div>`:'';
  byId('expPendingHead').innerHTML=`<tr><th><input type="checkbox" aria-label="Select pending approvals" ${rows.length&&rows.every(e=>expPendingSelected.has(e.id))?'checked':''} ${expCan('approve')?'':'disabled'} onchange="expSelectPendingAll(this.checked)"></th><th>Expense ID</th><th>Date</th><th>Vendor</th><th>Category</th><th>Total</th><th>Submitted by</th><th>Level</th><th>Actions</th></tr>`;
  byId('pendingApprovalBody').innerHTML=rows.map(e=>`<tr><td><input type="checkbox" aria-label="Select approval" ${expPendingSelected.has(e.id)?'checked':''} ${expCan('approve')?'':'disabled'} onchange="expSelectPending(${e.id},this.checked)"></td><td><button class="btn btn-link p-0" onclick="viewExpense(${e.id})">${safeText(e.expenseId)}</button></td><td>${safeText(e.date)}</td><td>${safeText(e.vendorName)}</td><td>${safeText(e.category)}</td><td>${inr(e.total)}</td><td>${safeText(e.createdByName)}</td><td>${safeText(e.approverRoleChain[e.currentLevelIndex])} (${e.currentLevelIndex+1}/${e.approverRoleChain.length})</td><td><button class="fb-dots" onclick="expApprovalMenu(this,${e.id})" aria-label="Actions">⋮</button></td></tr>`).join('')||'<tr><td colspan="9" class="text-center text-muted py-4">Nothing requires your approval.</td></tr>';
};
function expApprovalMenu(button,id){const items=[['View details',()=>viewExpense(id)]];if(expCan('approve'))items.push(['Approve',()=>approveExpense(id)]);if(expCan('reject'))items.push(['Reject',()=>openRejectExpense(id)]);if(expCan('sendback'))items.push(['Send back',()=>openSendBackExpense(id)]);bookingPopup(button,items);}
/* BILLING — four clean print layouts controlled by hotel Business Settings.
   The same stored invoice data and amounts are used for every design. */
const dmInvoiceFormats=[
  ['dashmize','Black & white (default)','#161616','#ffffff'],
  ['classic','Royal blue','#263b88','#edf1fb'],
  ['minimal','Navy','#173a59','#edf4f9'],
  ['teal','Teal','#17635f','#eaf6f3'],
  ['compact','Charcoal','#475569','#eff2f5']
];
// Only the accent palette varies; A4 geometry and financial values never change.
function dmInvoicePalette(format){
  const [, , accent, tint]=dmInvoiceFormats.find(f=>f[0]===format)||dmInvoiceFormats[0];
  return {accent,tint};
}
function dmInvoiceFormatOptions(){
  const selected=dmSelectedInvoiceFormat();
  byId('invoiceFormatOptions').innerHTML=dmInvoiceFormats.map(([id,name,color])=>`<label class="invoice-format-option"><div class="invoice-mini" style="--mini:${color};--invoice-choice:${color}"><b></b><span></span><span></span><span></span></div><input type="radio" name="dmInvoiceFormat" value="${id}" ${selected===id?'checked':''}> ${name}</label>`).join('');
}
const dmOpenBusinessBase=openBusinessSettings;
openBusinessSettings=function(){
  if(currentUser?.role!=='Owner')return showToast('Only an Owner can edit business settings.',true);
  for(const k of ['gstin','phone','email','address'])byId('bs_'+k).value=DB.settings[k]||'';
  dmInvoiceFormatOptions();dmPopulatePropertyState();dmLoadBrandSettings();dmOpenBusinessBase();
};
saveBusinessSettings=function(){
  if(currentUser?.role!=='Owner')return showToast('Permission denied.',true);
  const name=byId('bs_legalname').value.trim(),gstin=byId('bs_gstin').value.trim().toUpperCase(),email=byId('bs_email').value.trim(),format=document.querySelector('input[name="dmInvoiceFormat"]:checked')?.value||'dashmize';
  if(!name)return showToast('Enter the hotel legal name.',true);
  if(gstin&&!/^[0-9A-Z]{15}$/.test(gstin))return showToast('GSTIN must contain 15 characters.',true);
  if(email&&!byId('bs_email').checkValidity())return showToast('Enter a valid email.',true);
  if(!dmInvoiceFormats.some(f=>f[0]===format))return;
  if(dmLogoLoading)return showToast('Wait for the logo upload to finish.',true);
  let invoiceBank;try{invoiceBank=dmReadBankSettings();}catch(e){return showToast(e.message,true);}
  const old={...DB.settings},oldKey=currentOrgId(),newKey=name.toUpperCase().replace(/\s+/g,'_'),oldOrg=DB.organizations?.[oldKey];
  if(oldKey!==newKey&&DB.organizations?.[newKey])return showToast('This organisation name is already in use.',true);
  if(oldOrg&&newKey!==oldKey){DB.organizations[newKey]=oldOrg;delete DB.organizations[oldKey];}
  Object.assign(DB.settings,{legalName:name,gstin,email,propertyStateCode:byId('bs_propertyState').value,phone:byId('bs_phone').value.trim(),address:byId('bs_address').value.trim(),invoiceFormat:format,invoiceFormatVersion:2,companyLogo:dmPendingCompanyLogo,invoiceBank});
  if(!fbPersist()){DB.settings=old;if(oldOrg&&oldKey!==newKey){DB.organizations[oldKey]=oldOrg;delete DB.organizations[newKey];}return;}
  applyHotelName();bootstrap.Modal.getInstance(byId('businessSettingsModal'))?.hide();showToast('Business settings saved.');
};
/* Rate-labelled document totals use the issued invoice snapshot, not current tax settings. */
function dmInvoiceTaxRows(i){
 const paise=n=>Math.round(Number(n||0)*100), c=paise(i.cgst),s=paise(i.sgst),ig=paise(i.igst),total=c+s+ig;
 const original=[['CGST',c],['SGST',s],['IGST',ig]].filter(x=>x[1]!==0).map(([k,v])=>[k,v/100]);
 if(total<=0||c<0||s<0||ig<0||(ig&&c+s))return original;
 const buckets=new Map();
 function add(rate,amount){if(amount<=0)return;const k=Number(rate)>0&&Number.isFinite(Number(rate))?Number(rate):null;buckets.set(k,(buckets.get(k)||0)+amount);}
 function infer(base,tax){if(!(base>0))return null;const rates=[5,12,18,28].filter(r=>Math.round(base*r)===tax);return rates.length===1?rates[0]:null;}
 // base is rupees, tax is paise. A recorded explicit rate must agree with the recorded amount.
 const food=i.fnbItems||[];
 for(const f of food){const tax=paise(f.gst),base=Number(f.amount||0),r=Number(f.tax);add(r>0&&Math.abs(Math.round(base*r)-tax)<=1?r:infer(base,tax),tax);}
 const roomBase=Number(i.taxable||0)-food.reduce((n,f)=>n+Number(f.amount||0),0);
 if(i.roomTax!=null){const tax=paise(i.roomTax),r=Number(i.roomGSTRate);add(r>0&&Math.abs(Math.round(roomBase*r)-tax)<=1?r:infer(roomBase,tax),tax);}
 else if(!i.laundry&&!(i.otherCharges||[]).length&&food.every(f=>f.gst!=null)){
   const remaining=total-food.reduce((n,f)=>n+paise(f.gst),0);
   add(infer(roomBase,remaining),remaining);
 }
 const accounted=[...buckets.values()].reduce((a,b)=>a+b,0);
 if(accounted>total)return original;
 if(accounted<total)add(null,total-accounted);
 if(!buckets.size)return original;
 const groups=[...buckets].sort((a,b)=>(a[0]??999)-(b[0]??999));
 let remainingC=c,remainingTax=total;const rows=[];
 for(const [rate,tax] of groups){
   const percent=(r)=>rate===null?'':' '+Number(r.toFixed(4))+'%';
   if(ig)rows.push(['IGST'+percent(rate),tax/100]);
   else{
     const share=remainingTax===tax?remainingC:Math.max(0,Math.min(tax,remainingC,Math.round(tax*remainingC/remainingTax)));
     if(share)rows.push(['CGST'+percent(rate/2),share/100]);
     if(tax-share)rows.push(['SGST'+percent(rate/2),(tax-share)/100]);
     remainingC-=share;remainingTax-=tax;
   }
 }
 return rows;
}

function dmInvoiceMarkup(inv,format=dmSelectedInvoiceFormat()){
  const hotel=dmInvoiceHotel(inv),b=DB.bookings.find(x=>x.id===inv.bookingId),lines=[];
  lines.push(['Room charges',inv.packs||b?.numGuests||1,inv.nights,inv.roomCharges]);
  if(inv.extraCharges>0)lines.push(['Extra person / early morning charges','—','—',inv.extraCharges]);
  if((inv.fnbItems||[]).length)lines.push(['Food & Beverages','—','—',inv.fnbItems.reduce((sum,f)=>sum+Number(f.amount||0),0)]);
  if(inv.laundry>0)lines.push(['Laundry','—','—',inv.laundry]);
  for(const o of inv.otherCharges||[])lines.push([o.desc,'—','—',o.amount]);
  if(inv.discount>0)lines.push(['Discount','—','—',-inv.discount]);
  const tax=Number(inv.cgst||0)+Number(inv.sgst||0)+Number(inv.igst||0);
  const amount=n=>Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const row=(label,value,cls='')=>`<tr class="${cls}"><td colspan="4" class="sum-cell">${label}</td><td class="num">${amount(value)}</td></tr>`;
  return `<article class="dm-invoice dm-monochrome dm26-invoice-theme ${safeText(dmInvoiceFormats.some(f=>f[0]===format)?format:'dashmize')}" style="--invoice-accent:${dmInvoicePalette(format).accent};--invoice-tint:${dmInvoicePalette(format).tint}"><header><div class="dm-inv-identity">${dmInvoiceLogoMarkup(hotel)}<div><h1>${safeText(hotel.legalName||'Your Hotel')}</h1>${hotel.address?`<p>${safeText(hotel.address)}</p>`:''}${hotel.gstin?`<p>GSTIN: ${safeText(hotel.gstin)}</p>`:''}<p>${safeText(dmInvoiceStateLabel(hotel))}</p></div></div><div class="doc-meta"><strong>${tax>0?'TAX INVOICE':'INVOICE'}</strong><p>Invoice No: ${safeText(inv.invoiceNumber)}</p><p>Date: ${safeText(inv.date)}</p><p>Payment mode: ${safeText(inv.paymentMode||'—')}</p></div></header>
  <div class="inv-details"><article><h3>Billed to</h3><div><b>${safeText(inv.guestName)}</b>${inv.guestAddress?`<br>${safeText(inv.guestAddress)}`:''}${inv.guestGSTIN?`<br>GSTIN: ${safeText(inv.guestGSTIN)}`:''}<br><span class="dm-pos-label">Place of supply:</span> ${safeText(dmInvoiceSupply(inv))}</div></article><article><h3>Stay details</h3><div>Room: ${safeText(inv.roomNumber)}<br>Check-in: ${safeText(inv.checkIn)}<br>Check-out: ${safeText(inv.checkOut)}<br>Nights: ${safeText(inv.nights)}${b?.numGuests?`<br>Guests: ${safeText(b.numGuests)}`:''}</div></article></div>
  <table><thead><tr><th>Sl No.</th><th>Description</th><th class="num">Packs</th><th class="num">Days</th><th class="num">Amount (₹)</th></tr></thead><tbody>${lines.map(([label,qty,days,value],i)=>`<tr><td>${i+1}</td><td>${safeText(label)}</td><td class="num">${safeText(qty)}</td><td class="num">${safeText(days)}</td><td class="num">${amount(value)}</td></tr>`).join('')}${row('Taxable value',inv.taxable,'taxable-row')}${dmInvoiceTaxRows(inv).map(([label,value])=>row(label,value)).join('')}${row('Total amount',inv.total,'total-row')}</tbody></table>
  <section class="dm-invoice-words"><span>Total amount in words</span><strong>${safeText(dmAmountInWords(inv.total))}</strong></section>
  <div class="dm-invoice-bottom">${dmInvoiceBankMarkup(hotel)}<div class="inv-sign"><b>For ${safeText(hotel.legalName||'Your Hotel')}</b><span>Authorized signatory</span></div></div>${hotel.phone||hotel.email?`<div class="inv-footer">${[hotel.phone,hotel.email].filter(Boolean).map(safeText).join(' · ')}</div>`:''}</article>`;
}
printInvoice=function(id){
  if(!can('billing','view'))return;
  const inv=DB.invoices.find(i=>i.id===id);if(!inv)return;
  byId('invoicePrint').innerHTML=dmInvoiceMarkup(inv);window.print();
};
// Suppress legacy duplicate search bar on the redesigned expense register only.
byId('expTab-all').querySelector('.register-search')?.remove();
// Keep register summaries intact when legacy tab wrappers run.
if(currentUser&&can('expenses','view'))expStats();
/* Preserve the source register when a draft created from an upload is deleted. */
deleteExpense=function(id){return expBulkDelete([id]);};
const expOldConfirmPayment=confirmMarkExpensePaid;
confirmMarkExpensePaid=function(){
  const e=getOrg().expenses.find(x=>x.id===window._markPaidTargetId);
  if(!expCan('markpaid')||!e||e.status!=='Approved')return showToast('Only approved expenses can be marked paid.',true);
  if(!byId('mep_date').value||fbRound(Number(byId('mep_amount').value))!==fbRound(Number(e.total)))return showToast('Enter the full expense amount and payment date.',true);
  expOldConfirmPayment();expStats();
};
