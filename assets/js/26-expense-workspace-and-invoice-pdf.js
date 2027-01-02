/* =============================================================
   DASHMIZE V4 — EXPENSE WORKSPACE
   Create Bill, upload register, review and permission-safe approval
   ============================================================= */
const dmModal = id => bootstrap.Modal.getOrCreateInstance(byId(id));
const dmExpenseTabBase = showExpTab;
function openCreateBill(editing=false) {
  if (!expCan('view') || !expCan(editing?'edit':'create')) return showToast('Permission denied.',true);
  resetExpenseForm();
  byId('dmBillModalTitle').textContent = editing ? 'Edit Bill' : 'Create Bill';
  dmModal('dmBillModal').show();
}
showExpTab = function(tab) {
  if(tab==='create') return openCreateBill(true);
  if(tab==='uploads') return openBillUpload();
  dmExpenseTabBase(tab);
  if(tab==='all') bootstrap.Modal.getInstance(byId('dmBillModal'))?.hide();
  toggleEl('dmCreateBillBtn',expCan('create'));
  toggleEl('dmUploadBillsBtn',expCan('view'));
};
const dmEditExpense = editExpense;
editExpense = function(id) {
  const e=getOrg().expenses.find(x=>x.id===id);
  if(!e||!expCan('edit')||e.createdBy!==currentUser.username||!['Draft','Sent Back'].includes(e.status))return showToast('Only the creator can edit a draft or sent-back bill.',true);
  dmEditExpense(id);
};
function dmApprovalReady(amount) {
  const settings=getOrg().expenseSettings;
  if(!settings.approvalEnabled)return true;
  const chain=computeApprovalChain(amount);
  if(chain.length){
    if(Array.isArray(DB.users)&&chain.some(role=>!DB.users.some(u=>u.username!==currentUser.username&&u.jobRole===role&&(u.role==='Owner'||u.permissions?.expenses?.includes('approve'))))){
      showToast('An approval level has no eligible approver. Ask the owner to review user access. You can save a draft.',true);return false;
    }
    return true;
  }
  showToast('No approval route for this amount. Ask the owner to configure Expense Approval Settings. You can save a draft.',true);
  return false;
}
function dmCanReview(id,action) {
  const e=getOrg().expenses.find(x=>x.id===id);
  if(expCan(action)&&e?.status==='Pending Approval'&&e.createdBy!==currentUser.username&&e.approverRoleChain?.[e.currentLevelIndex]===currentUser.jobRole)return true;
  showToast('This bill is not awaiting your approval.',true);return false;
}
const dmApproveExpense=approveExpense,dmRejectExpense=openRejectExpense,dmSendBackExpense=openSendBackExpense;
const dmConfirmReject=confirmRejectExpense,dmConfirmSendBack=confirmSendBackExpense;
approveExpense=id=>{if(dmCanReview(id,'approve'))dmApproveExpense(id);};
openRejectExpense=id=>{if(dmCanReview(id,'reject'))dmRejectExpense(id);};
openSendBackExpense=id=>{if(dmCanReview(id,'sendback'))dmSendBackExpense(id);};
confirmRejectExpense=()=>{if(dmCanReview(window._rejectTargetId,'reject'))dmConfirmReject();};
confirmSendBackExpense=()=>{if(dmCanReview(window._sendbackTargetId,'sendback'))dmConfirmSendBack();};
const dmOldBulkSubmit=expBulkSubmit;
expBulkSubmit=ids=>{if(expRowsByIds(ids).every(e=>dmApprovalReady(e.amount)))dmOldBulkSubmit(ids);};
resubmitExpense=id=>expBulkSubmit([id]);
const dmOldApprovalSettings=saveExpenseApprovalSettings;
saveExpenseApprovalSettings=function(){
  if(currentUser?.role!=='Owner')return;
  if(byId('eas_enabled').checked){
    if(byId('eas_amount_enabled').checked){
      const tiers=tempTiers.slice().sort((a,b)=>a.min-b.min);
      if(!tiers.length||tiers.some((t,i)=>!t.roles.length||t.min<0||(t.max!==null&&t.max<t.min)||(i>0&&(tiers[i-1].max===null||t.min<=tiers[i-1].max))))return showToast('Use non-overlapping ranges and choose at least one approver per range.',true);
    }else if(!DESIGNATIONS.some((r,i)=>byId('eas_role_'+i).checked))return showToast('Select at least one approver.',true);
  }
  dmOldApprovalSettings();
};
/* Bill uploads — same independent tabs and document register as booking uploads. */
let dmUploadTab='all',dmUploadQuery='',dmUploadStatus=new Set(),dmUploadPage=0,dmUploadSize=50,dmUploadBusy=false,dmUploadError='';
const dmUploadSelection=new Set();
function dmUploadRows() {
  return expUploads().slice().reverse().filter(u=>
    (dmUploadTab==='all'||['review','failed'].includes(u.status))&&
    (!dmUploadStatus.size||dmUploadStatus.has(u.status))&&
    String(u.name+' '+u.by).toLowerCase().includes(dmUploadQuery.toLowerCase()));
}
openBillUpload=function(tab='all'){
  if(!expCan('view'))return showToast('Permission denied.',true);
  dmUploadTab=tab;dmUploadQuery='';dmUploadStatus.clear();dmUploadPage=0;dmUploadSelection.clear();dmUploadError='';
  previewModal('Bill Uploads','<section class="dm-upload-workspace" id="dmExpenseUploadWorkspace"></section>');
  dmRenderUploads();
};
function dmChangeUploadTab(tab){dmUploadTab=tab;dmUploadPage=0;dmUploadStatus.clear();dmUploadQuery='';dmUploadSelection.clear();dmRenderUploads();}
function dmRenderUploads(){
  const host=byId('dmExpenseUploadWorkspace');if(!host)return;
  const count=expUploads().filter(u=>['review','failed'].includes(u.status)).length;
  const rows=dmUploadRows();dmUploadPage=Math.min(dmUploadPage,Math.max(0,Math.ceil(rows.length/dmUploadSize)-1));
  const page=rows.slice(dmUploadPage*dmUploadSize,(dmUploadPage+1)*dmUploadSize);
  for(const id of [...dmUploadSelection])if(!rows.some(u=>u.id===id&&u.status!=='saved'))dmUploadSelection.delete(id);
  host.innerHTML=`
    <nav class="dm-upload-tabs"><button class="${dmUploadTab==='all'?'active':''}" onclick="dmChangeUploadTab('all')">Bill Uploads</button><button class="${dmUploadTab==='review'?'active':''}" onclick="dmChangeUploadTab('review')">Needs Review (${count})</button></nav>
    ${dmUploadTab==='all'&&expCan('create')?`<div class="dm-exp-drop" ondragover="event.preventDefault();this.classList.add('drag')" ondragleave="this.classList.remove('drag')" ondrop="event.preventDefault();this.classList.remove('drag');dmUploadFiles(event.dataTransfer.files)">
    <i class="bi bi-cloud-arrow-up"></i><strong>Upload supplier bills or invoices</strong><span class="small text-muted">PDF, JPG, PNG or WEBP · Up to 10 MB per file</span>
    <input type="file" class="form-control form-control-sm" id="expUploadFiles" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onchange="dmUploadFiles(this.files)" ${dmUploadBusy?'disabled':''}>
    <span class="small text-muted">${dmUploadBusy?'Uploading and preparing review…':'Choose files or drag and drop'}</span></div>`:''}
    ${dmUploadError?`<div class="dm-upload-error" role="alert">${safeText(dmUploadError)}</div>`:''}
    <div class="expense-toolbar"><div><input class="form-control form-control-sm" id="dmUploadSearch" placeholder="Search files..." style="width:210px" value="${safeText(dmUploadQuery)}" oninput="dmUploadQuery=this.value;dmUploadPage=0;dmRenderUploads();byId('dmUploadSearch').focus();byId('dmUploadSearch').setSelectionRange(dmUploadQuery.length,dmUploadQuery.length)">${dmUploadStatus.size?'<button class="btn btn-sm btn-link" onclick="dmSetUploadStatus([])">Clear filter</button>':''}</div><div>${dmUploadSelection.size?`<span class="small">${dmUploadSelection.size} selected</span><button class="btn btn-sm btn-outline-danger" onclick="dmDeleteUploads([...dmUploadSelection])">Delete selected</button>`:''}</div></div>
    <div class="panel exp-register"><table><thead><tr><th><input type="checkbox" aria-label="Select unsaved uploads" ${page.some(u=>u.status!=='saved')&&page.filter(u=>u.status!=='saved').every(u=>dmUploadSelection.has(u.id))?'checked':''} ${expCan('create')?'':'disabled'} onchange="dmSelectUploadPage(this.checked)"></th><th>File</th><th>Size</th><th>Uploaded by</th><th>Uploaded at</th><th>Status <button class="btn btn-sm p-0 ms-1" aria-label="Filter status" onclick="dmUploadFilterMenu(this)"><i class="bi bi-funnel"></i></button></th><th>Actions</th></tr></thead><tbody>
    ${page.map(u=>`<tr><td><input type="checkbox" ${u.status==='saved'||!expCan('create')?'disabled':''} ${dmUploadSelection.has(u.id)?'checked':''} onchange="dmSelectUpload('${u.id}',this.checked)" aria-label="Select upload"></td><td><button class="btn btn-link p-0" onclick="${dmUploadTab==='review'&&expCan('create')?'expReviewUpload':'expUploadView'}('${u.id}')"><i class="bi bi-file-earmark me-2"></i>${safeText(u.name)}</button></td><td>${Math.ceil(u.size/1024)} KB</td><td>${safeText(u.byName||u.by)}</td><td>${safeText(new Date(u.time).toLocaleString('en-IN'))}</td><td><span class="badge ${u.status==='saved'?'text-bg-success':u.status==='failed'?'text-bg-danger':'text-bg-light'}">${expUploadStatus(u)}</span></td><td><button class="fb-dots" aria-label="File actions" onclick="dmUploadRowMenu(this,'${u.id}')">⋮</button></td></tr>`).join('')||'<tr><td colspan="7" class="text-center text-muted py-4">No documents found</td></tr>'}
    </tbody></table></div>
    <div class="fb-footer"><label>Rows per page <select onchange="dmUploadSize=+this.value;dmUploadPage=0;dmRenderUploads()">${[50,100,300,500].map(n=>`<option ${n===dmUploadSize?'selected':''}>${n}</option>`).join('')}</select></label><span>${rows.length} records <button class="btn btn-sm" ${dmUploadPage===0?'disabled':''} onclick="dmUploadPage--;dmRenderUploads()"><i class="bi bi-chevron-left"></i></button><button class="btn btn-sm" ${(dmUploadPage+1)*dmUploadSize>=rows.length?'disabled':''} onclick="dmUploadPage++;dmRenderUploads()"><i class="bi bi-chevron-right"></i></button></span></div>`;
}
function dmSelectUpload(id,on){on?dmUploadSelection.add(id):dmUploadSelection.delete(id);dmRenderUploads();}
function dmSelectUploadPage(on){dmUploadRows().slice(dmUploadPage*dmUploadSize,(dmUploadPage+1)*dmUploadSize).filter(u=>u.status!=='saved').forEach(u=>on?dmUploadSelection.add(u.id):dmUploadSelection.delete(u.id));dmRenderUploads();}
function dmUploadFilterMenu(button){const all=[['review','Needs review'],['failed','Extraction failed'],['saved','Saved']];dmExpenseCheckboxMenu(button,dmUploadTab==='review'?all.slice(0,2):all,dmUploadStatus,dmSetUploadStatus);}
function dmSetUploadStatus(value){dmUploadStatus=new Set(value instanceof Set||Array.isArray(value)?value:value?[value]:[]);dmUploadPage=0;dmUploadSelection.clear();dmRenderUploads();}
function dmUploadRowMenu(button,id){
  const u=expUploads().find(x=>x.id===id);if(!u)return;
  const actions=[['View original',()=>expUploadView(id)],['Download',()=>expDownload(id)]];
  if(u.status==='saved')actions.push(['View expense',()=>{fbAfterClose(()=>viewExpense(u.expenseId));}]);
  else if(expCan('create'))actions.push(['Review details',()=>expReviewUpload(id)],['Delete upload',()=>dmDeleteUploads([id])]);
  bookingPopup(button,actions);
}
/* Prefer IndexedDB. When unavailable on a local HTML file, small files use
   a persistent data URL fallback. Never report success if storage fails. */
async function dmStoreBill(file,u){
  let timeout;
  try{
    await Promise.race([fbFileStore('put',u.id,file),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Storage timeout')),2500);})]);
  }catch(error){
    if(file.size>2*1024*1024)throw Error('Browser storage unavailable for this file. Try a hosted page or a smaller file.');
    const data=await fileToBase64(file);if(!data)throw Error('File could not be read.');
    u.data=data.replace(/^data:[^;]*;base64,/, 'data:'+u.type+';base64,');
  }finally{clearTimeout(timeout);}
}
async function dmUploadFiles(fileList){
  if(dmUploadBusy||!expCan('create'))return;
  const files=Array.from(fileList||[]);if(!files.length)return;
  dmUploadBusy=true;dmUploadError='';dmRenderUploads();
  const org=getOrg(),user=currentUser.username,orgKey=currentOrgId(),list=expUploads(),errors=[];
  let count=0;
  for(const file of files){
    if(!erpValidDocument(file)){errors.push(file.name+': Invalid file type or size.');continue;}
    let u;
    try{
      u=erpNewDocument(file,{status:'review',fields:{},byName:currentUser.name,extractionNote:'Enter or review bill details.'});
      await dmStoreBill(file,u);
      if(currentOrgId()!==orgKey||currentUser?.username!==user||!expCan('create'))throw Error('Organisation or user changed. Upload cancelled.');
      list.push(u);
      if(!fbPersist()){list.pop();throw Error('Not enough browser storage.');}
      count++;
      if(typeof window.dashmizeExtractExpense==='function'){
        try{
          const raw=await window.dashmizeExtractExpense(file,{vendors:org.vendors.map(v=>({id:v.id,name:v.name,gstin:v.gstin})),categories:[...byId('exp_category').options].map(o=>o.value)});
          if(!raw||typeof raw!=='object')throw Error('No extraction');
          if(currentOrgId()===orgKey&&currentUser?.username===user){u.fields=expNormalizeExtraction(raw);u.extractionNote='Verify extracted details before saving.';fbPersist();}
        }catch(error){if(currentOrgId()===orgKey&&currentUser?.username===user){u.status='failed';u.extractionNote='Extraction failed. Enter details manually.';fbPersist();}}
      }
    }catch(error){errors.push(file.name+': '+(error.message||'Upload failed.'));if(u&&!list.includes(u))fbFileStore('delete',u.id).catch(()=>{});}
  }
  dmUploadBusy=false;dmUploadError=errors.join(' · ');dmRenderUploads();if(count)showToast(count+' bill(s) uploaded. Open Needs Review to continue.');if(!count&&errors.length)showToast('No bill was saved. Check the upload errors.',true);
}
expUploadSubmit=()=>dmUploadFiles(byId('expUploadFiles')?.files);
async function dmDeleteUploads(ids){
  const org=getOrg(),rows=expUploads().filter(u=>ids.includes(u.id)&&u.status!=='saved');
  if(!expCan('create')||!rows.length||rows.length!==ids.length)return;
  if(!await dashmizeDeleteConfirm('Delete uploaded bills?',`Remove ${rows.length} unposted bill(s)?`))return;
  if(getOrg()!==org||!expCan('create')||rows.some(u=>u.status==='saved'))return;
  const old=org.billUploads;org.billUploads=old.filter(u=>!ids.includes(u.id));if(!fbPersist()){org.billUploads=old;return;}
  rows.forEach(u=>fbFileStore('delete',u.id).catch(()=>{}));dmUploadSelection.clear();dmRenderUploads();showToast('Uploads deleted.');
}
const dmViewUpload=expUploadView,dmReviewUpload=expReviewUpload;
function dmBackToUploads(){openBillUpload(dmUploadTab);}
function dmAddUploadBack(){byId('v2Body').insertAdjacentHTML('afterbegin','<button class="btn btn-sm btn-link p-0 mb-3" onclick="dmBackToUploads()"><i class="bi bi-arrow-left"></i> Bill Uploads</button>');}
expUploadView=id=>{dmViewUpload(id);if(byId('expOriginalPreview'))dmAddUploadBack();};
expReviewUpload=id=>{dmReviewUpload(id);if(byId('expenseReviewForm'))dmAddUploadBack();};
const dmOldHistory=renderUploadHistory;
renderUploadHistory=function(){dmOldHistory();dmRenderUploads();};
/* =============================================================
   BILLING — original Dashmize two-pane workspace
   ============================================================= */
let dmBillMode='pending',dmBillSelected=null;
function dmPendingBills(){return DB.bookings.filter(b=>b.status==='checked_out'&&!DB.invoices.some(i=>i.bookingId===b.id));}
function dmInvoiceDue(i){return Math.max(0,Number(i.outstanding??0));}
function dmBillingTab(mode){dmBillMode=mode;dmBillSelected=null;byId('billingPanel').innerHTML='<div class="text-muted text-center py-5">Select a billing record.</div>';dmRenderBillingList();}
function dmRenderBillingList(){
  const target=byId('dmBillingRows');if(!target)return;
  const pending=dmPendingBills(),invoices=DB.invoices.slice().reverse(),query=String(byId('dmBillingSearch').value||'').toLowerCase();
  if(!byId('dmBillPendingTab')||!byId('dmBillInvoiceTab'))return;
  byId('dmBillPendingTab').classList.toggle('active',dmBillMode==='pending');byId('dmBillInvoiceTab').classList.toggle('active',dmBillMode==='invoices');
  byId('dmBillPendingTab').setAttribute('aria-selected',String(dmBillMode==='pending'));byId('dmBillInvoiceTab').setAttribute('aria-selected',String(dmBillMode==='invoices'));
  const rows=(dmBillMode==='pending'?pending.map(b=>{const g=DB.guests.find(g=>g.id===b.guestId),r=DB.rooms.find(r=>r.id===b.roomId);return {id:b.id,name:g?.name||'Guest',meta:'Room '+(r?.number||'—')+' · '+b.checkOut,tag:'Awaiting invoice',search:g?.mobile||''};}):invoices.map(i=>({id:i.id,name:i.guestName,meta:i.invoiceNumber+' · Room '+i.roomNumber,tag:inr(i.total),search:i.date}))).filter(r=>[r.name,r.meta,r.search].join(' ').toLowerCase().includes(query));
  target.innerHTML=rows.map(r=>`<button class="dm-bill-entry ${dmBillSelected===r.id?'active':''}" onclick="${dmBillMode==='pending'?'openBillingFor':'dmViewInvoice'}(${r.id})"><div><strong>${safeText(r.name)}</strong><small>${safeText(r.meta)}</small></div><small>${safeText(r.tag)}</small></button>`).join('')||'<div class="text-muted small text-center p-4">No billing records found.</div>';
  byId('dmBillingCount').textContent=rows.length+' record(s)';
}
renderBillingQueue=function(){dmRenderBillingList();};
const dmOldInvoiceList=renderInvoiceList;
renderInvoiceList=function(){dmOldInvoiceList();dmRenderBillingList();};
openBillingFor=function(id){
  if(!can('billing','create'))return showToast('You do not have permission to create invoices.',true);
  const b=DB.bookings.find(b=>b.id===id&&b.status==='checked_out'),g=b&&DB.guests.find(g=>g.id===b.guestId),r=b&&DB.rooms.find(r=>r.id===b.roomId);
  if(!b||!g||!r||DB.invoices.some(i=>i.bookingId===id))return;
  dmBillMode='pending';dmBillSelected=id;currentBookingIdForBilling=id;
  window.currentNights=Math.max(1,Math.round((new Date(b.checkOut)-new Date(b.checkIn))/86400000));window.currentRate=Number(b.rate??r.rate);
  window.currentFnbItems=fbBillItems(id);window.currentOtherCharges=[];
  byId('billingPanel').innerHTML=`
    <div class="d-flex justify-content-between align-items-start"><div><h5 class="mb-1">${safeText(g.name)}</h5><small class="text-muted">${safeText(g.mobile||'')} · Checkout billing</small></div><span class="badge text-bg-light">Pending invoice</span></div>
    <div class="dm-bill-stay">${[['Room',r.number],['Check-in',b.checkIn],['Check-out',b.checkOut],['Nights',window.currentNights]].map(([k,v])=>`<div><small>${k}</small><strong>${safeText(v)}</strong></div>`).join('')}</div>
    <section class="dm-bill-section"><h6>Charges</h6><div class="bill-row"><span>Accommodation · ${window.currentNights} nights × ${inr(window.currentRate)}</span><strong>${inr(window.currentRate*window.currentNights)}</strong></div><div id="fnbList" class="mt-2"></div>
    <div class="row g-2 mt-2"><label class="col-6 small">Discount (₹)<input class="form-control form-control-sm" id="bl_discount" value="0" type="number" min="0" step=".01" oninput="recalcBill()"></label><input type="hidden" id="bl_laundry" value="0"></div></section>
    <section class="dm-bill-section"><h6>Invoice summary</h6><div id="billBreakdown"></div></section>
    <section class="dm-bill-section"><h6>Payment</h6><label class="small">Payment mode<select id="bl_paymentmode" class="form-select form-select-sm mt-1"><option>Cash</option><option>UPI</option><option>Net Banking</option><option>Card</option></select></label>
    <div class="row g-2 mt-2"><label class="col-md-6 small">Receipt reference / UTR<input id="rcCheckoutRef" class="form-control form-control-sm" maxlength="100" placeholder="Optional"></label><label class="col-md-6 small">Bank account label<input id="rcCheckoutAccount" class="form-control form-control-sm" maxlength="80" placeholder="Optional"></label></div><label class="d-block mt-3 small"><input type="checkbox" id="dmPaymentReceived"> I confirm the remaining payment has been received.</label><div id="dmPaymentArea"></div></section>
    <div class="dm-bill-actions"><button class="btn btn-primary" onclick="dmCreateInvoice(${id})"><i class="bi bi-receipt"></i> Generate invoice</button></div>`;
  byId('fnbList').innerHTML=window.currentFnbItems.length?`<div class="table-responsive"><table class="table table-sm"><thead><tr><th>F&amp;B / KOT item</th><th class="text-end">Amount</th><th class="text-end">GST</th></tr></thead><tbody>${window.currentFnbItems.map(f=>`<tr><td>${safeText(f.item)}</td><td class="text-end">${inr(f.amount)}</td><td class="text-end">${inr(f.gst)}</td></tr>`).join('')}</tbody></table></div>`:'<small class="text-muted">No served F&amp;B orders</small>';
  recalcBill();dmRenderBillingList();
};
function dmCreateInvoice(id){
  if(!can('billing','create')||currentBookingIdForBilling!==id)return;
  const old=DB.invoices.length;
  generateInvoice(id,window.currentNights,window.currentRate);
  if(DB.invoices.length>old)dmViewInvoice(DB.invoices[DB.invoices.length-1].id);
}
const dmPaymentBase=renderPaymentCollectionPanel;
renderPaymentCollectionPanel=function(containerId,invoiceId,guestName,mobile,balanceDue){
  const target=byId('dmPaymentArea');if(containerId!=='billingPanel'||!target)return dmPaymentBase(containerId,invoiceId,guestName,mobile,balanceDue);
  const org=getOrg(),qr=org.paymentMethod==='upi'&&org.upiQr?.image&&/^data:image\/(png|jpeg|webp);base64,/i.test(org.upiQr.image);
  target.innerHTML=`<div class="dm-bill-paybox">${qr?`<img src="${safeText(org.upiQr.image)}" alt="Hotel UPI payment QR">`:''}<div><strong>${qr?'Hotel UPI QR':'Payment request'}</strong><small class="d-block text-muted mt-1">${qr?'Amount due: '+inr(balanceDue):'No UPI QR configured'}</small><div class="d-flex flex-wrap gap-2 mt-2"><button class="btn btn-sm btn-outline-success" onclick="dmSharePayment(${currentBookingIdForBilling})" ${qr&&balanceDue>0?'':'disabled'}><i class="bi bi-whatsapp"></i> Send QR on WhatsApp</button>${qr?'<button class="btn btn-sm btn-outline-secondary" onclick="dmDownloadQR()">Download QR</button>':''}</div></div></div>`;
};
async function dmInvoicePayment(id){
  const i=DB.invoices.find(x=>x.id===id);
  if(!i||!can('paymentStatus','edit')||!dmInvoiceDue(i))return;
  if(!(await dmReviewConfirm('Confirm receipt of '+inr(dmInvoiceDue(i))+' for '+i.invoiceNumber+'?')))return;
  const amount=dmInvoiceDue(i),payment={id:Date.now(),bookingId:i.bookingId,type:'final',mode:i.paymentMode,amount,date:new Date().toISOString().slice(0,10)};
  DB.payments.push(payment);i.outstanding=0;if(!fbPersist()){DB.payments.pop();i.outstanding=amount;return;}renderDashboard();dmViewInvoice(id);showToast('Payment recorded.');
}
function dmViewInvoice(id){
  if(!can('billing','view'))return;
  const i=DB.invoices.find(x=>x.id===id);if(!i)return;
  dmBillSelected=id;dmBillMode='invoices';
  byId('billingPanel').innerHTML=`<div class="d-flex justify-content-between align-items-start gap-2"><div><h5 class="mb-1">${safeText(i.invoiceNumber)}</h5><small class="text-muted">${safeText(i.guestName)} · ${safeText(i.date)}</small></div><span class="badge ${dmInvoiceDue(i)?'text-bg-warning':'text-bg-success'}">${dmInvoiceDue(i)?'Payment pending':'Paid'}</span></div>
  <div class="dm-bill-amount"><span>Balance due</span><strong>${inr(dmInvoiceDue(i))}</strong></div>
  <div class="dm-bill-actions">${dmInvoiceDue(i)?`<button class="btn btn-sm btn-outline-success" onclick="dmSharePayment(${i.bookingId},${i.id})" ${getOrg().upiQr?.image?'':'disabled'}><i class="bi bi-whatsapp"></i> Send QR</button>${can('paymentStatus','edit')?`<button class="btn btn-sm btn-outline-primary" onclick="dmInvoicePayment(${i.id})">Record payment</button>`:''}`:''}<button class="btn btn-primary btn-sm" onclick="printInvoice(${id})"><i class="bi bi-download"></i> Download PDF</button></div><div class="dm-bill-preview">${dmInvoiceMarkup(i)}</div>`;
  dmRenderBillingList();
}
/* Share original QR as a file where native sharing supports attachments.
   On desktop, download QR and open the guest's chat; staff attach it themselves. */
function dmQRBlob(){const data=getOrg().upiQr?.image;if(!data||!/^data:image\/(png|jpeg|webp);base64,/i.test(data))return null;return new Blob([Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0))],{type:data.slice(5,data.indexOf(';'))});}
function dmDownloadQR(){const blob=dmQRBlob();if(!blob)return showToast('Configure the hotel QR in Payment Settings.',true);fbSaveBlob(blob,'Hotel-Payment-QR.'+blob.type.split('/')[1]);}
async function dmSharePayment(bookingId,invoiceId){
  if(!can('billing','view'))return;
  const org=getOrg(),b=DB.bookings.find(b=>b.id===bookingId),g=b&&DB.guests.find(g=>g.id===b.guestId),i=DB.invoices.find(i=>i.id===invoiceId);
  const blob=dmQRBlob();if(!g||!blob||!org.whatsapp.checkoutEnabled)return showToast('Enable checkout WhatsApp messages and configure a hotel QR.',true);
  let number=String(g.mobile||'').replace(/\D/g,'');if(number.length===10)number='91'+number;if(!/^\d{11,15}$/.test(number))return showToast('Add a valid guest mobile number with country code.',true);
  const due=i?dmInvoiceDue(i):Number(window.currentBalanceDue||0);if(due<=0)return showToast('No outstanding payment.',true);
  const message='Hello '+g.name+', your balance payable at '+DB.settings.legalName+' is '+inr(due)+'. Please scan the attached hotel UPI QR to pay.';
  const file=new File([blob],'Hotel-Payment-QR.'+blob.type.split('/')[1],{type:blob.type});
  if(typeof navigator.share==='function'&&navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file],text:message,title:'Hotel payment QR'});return;}catch(error){if(error.name==='AbortError')return;}
  }
  fbSaveBlob(blob,file.name);window.open('https://wa.me/'+number+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');showToast('QR downloaded. Attach it in the guest’s WhatsApp chat and send.');
}
/* =============================================================
   INVOICE — downloadable A4 PDF, no browser-generated header/footer.
   Canvas layout is independent of browser printing and supports Unicode.
   ============================================================= */
async function dmInvoiceDocument(i,format){
  // Single document layout shared by the visible preview, download and print.
  const hotel=dmInvoiceHotel(i),booking=DB.bookings.find(b=>b.id===i.bookingId);
  const logo=await dmLoadCompanyLogo(hotel),bank=dmInvoiceBank(hotel);
  const {accent,tint}=dmInvoicePalette(format);
  const ink='#161616',band=tint,bandText=accent,soft=tint,background='#ffffff';
  const lines=[['Room charges'+(i.hotelSnapshot?.roomSac?' · SAC '+i.hotelSnapshot.roomSac:''),i.packs||DB.bookings.find(b=>b.id===i.bookingId)?.numGuests||1,i.nights,i.roomCharges]];
  if(i.extraCharges>0)lines.push(['Extra person / early morning','—','—',i.extraCharges]);
  for(const line of i.fnbItems||[])lines.push([line.name+(line.hsn?' · HSN/SAC '+line.hsn:''),line.qty,'—',line.amount]);
  if(i.laundry>0)lines.push(['Laundry','—','—',i.laundry]);
  for(const o of i.otherCharges||[])lines.push([o.desc,'—','—',o.amount]);
  if(i.discount>0)lines.push(['Discount','—','—',-i.discount]);
  const totals=[['Taxable value',i.taxable],...dmInvoiceTaxRows(i),['Total amount',i.total]];
  const pages=[],W=1240,H=1754,M=64,R=W-M,bodyW=R-M;
  const money=n=>Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  let canvas,ctx,y;
  const columns=[M,M+83,M+731,M+821,M+908,R];
  function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
  function label(t,x,y,size=22,color='#000000',bold=false,align='left'){ctx.font=(bold?'600 ':'400 ')+size+'px Arial, sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='top';ctx.fillText(String(t??''),x,y);}
  function wrap(t,width,size=22,bold=false){
    ctx.font=(bold?'600 ':'400 ')+size+'px Arial, sans-serif';
    const out=[];let current='';
    for(const word of String(t??'').split(/\s+/)){
      if(!word)continue;
      if(ctx.measureText(current?current+' '+word:word).width<=width){current=current?current+' '+word:word;continue;}
      if(current)out.push(current);current='';
      let piece='';
      for(const char of word){if(ctx.measureText(piece+char).width>width&&piece){out.push(piece);piece='';}piece+=char;}current=piece;
    }
    if(current)out.push(current);return out.length?out:['—'];
  }
  function multi(t,x,y,width,size=22,color='#000000',bold=false){const a=wrap(t,width,size,bold);a.forEach((s,k)=>label(s,x,y+k*(size+8),size,color,bold));return a.length*(size+8);}
  function line(x1,y1,x2,y2,color='#000000'){ctx.strokeStyle=color;ctx.lineWidth=1.45;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();}
  function box(x,top,w,h){ctx.strokeStyle=ink;ctx.lineWidth=1.45;ctx.strokeRect(x,top,w,h);}
  function gridRow(top,height,summary=false){
    box(M,top,bodyW,height);
    (summary?[columns[4]]:columns.slice(1,-1)).forEach(x=>line(x,top,x,top+height,ink));
  }
  function newPage(first,showTable=true){
    canvas=document.createElement('canvas');canvas.width=W*2;canvas.height=H*2;ctx=canvas.getContext('2d');ctx.scale(2,2);
    rect(0,0,W,H,background);
    let nameX=M,nameW=650;if(logo){const ratio=Math.min(112/logo.width,94/logo.height),lw=logo.width*ratio,lh=logo.height*ratio;ctx.save();ctx.filter="grayscale(1)";ctx.drawImage(logo,M,56,lw,lh);ctx.restore();nameX=M+lw+20;nameW=650-lw-20;}const nm=multi(hotel.legalName||'Your Hotel',nameX,56,nameW,38,ink,true);
    let ly=56+nm;
    if(hotel.address)ly+=multi(hotel.address,nameX,ly,nameW,19);
    if(hotel.gstin){label('GSTIN: '+hotel.gstin,nameX,ly,20);ly+=28;}
    ly+=multi(dmInvoiceStateLabel(hotel),nameX,ly,nameW,19);
    const tax=Number(i.cgst||0)+Number(i.sgst||0)+Number(i.igst||0);
    label(tax>0?'TAX INVOICE':'INVOICE',R,60,28,accent,true,'right');
    label('Invoice No: '+i.invoiceNumber,R,125,22,ink,true,'right');label('Date: '+i.date,R,158,20,'#000000',false,'right');label('Payment mode: '+(i.paymentMode||'—'),R,188,20,'#000000',false,'right');
    y=Math.max(ly,220)+15;line(M,y,R,y,ink);y+=22;
    if(first){
      const half=(bodyW-18)/2;
      const guestLines=[i.guestName,i.guestAddress,i.guestGSTIN?'GSTIN: '+i.guestGSTIN:'','Place of supply: '+dmInvoiceSupply(i)].filter(Boolean);
      const stayLines=['Room: '+i.roomNumber,'Check-in: '+i.checkIn,'Check-out: '+i.checkOut,'Nights: '+i.nights,...(booking?.numGuests?['Guests: '+booking.numGuests]:[])];
      const h=Math.max(150,Math.max(guestLines.flatMap(t=>wrap(t,half-30,22)).length,stayLines.length)*30+70);
      for(const [x,title,details] of [[M,'Billed to',guestLines],[M+half+18,'Stay details',stayLines]]){
        rect(x,y,half,h,'#ffffff');box(x,y,half,h);label(title,x+15,y+10,21,ink,true);
        let yy=y+55;for(const t of details)yy+=multi(t,x+15,yy,half-30,22);
      }
      y+=h+24;
    }
    if(showTable){rect(M,y,bodyW,48,band);gridRow(y,48);
    [['Sl No.',M+12,'left'],['Description',M+100,'left'],['Packs',columns[3]-12,'right'],['Days',columns[4]-12,'right'],['Amount (INR)',R-14,'right']].forEach(([s,x,a])=>label(s,x,y+13,20,bandText,true,a));
    y+=48;}pages.push(canvas);
  }
  newPage(true);
  lines.forEach(([desc,packs,days,value],idx)=>{
    const descLines=wrap(desc,columns[2]-columns[1]-30,22),height=Math.max(48,descLines.length*30+18);
    if(y+height>H-120)newPage(false);
    rect(M,y,bodyW,height,'#ffffff');
    label(idx+1,M+20,y+12);descLines.forEach((t,j)=>label(t,M+100,y+10+j*30));
    label(packs,columns[3]-12,y+12,22,ink,false,'right');label(days,columns[4]-12,y+12,22,ink,false,'right');label(money(value),R-14,y+12,22,ink,false,'right');gridRow(y,height);y+=height;
  });
  // Summary is kept together whenever a new A4 page is necessary.
  const words=dmAmountInWords(i.total);
  const wordHeight=wrap(words,bodyW-28,21,true).length*29+58;
  const bankWidth=Math.floor(bodyW*.60), labelWidth=205;
  const bankRows=bank.map(([key,value])=>({key,value,height:Math.max(28,wrap(value,bankWidth-labelWidth-12,19).length*27+3)}));
  const bankHeight=bank.length?36+bankRows.reduce((sum,row)=>sum+row.height,0):0;
  const signWidth=bank.length?bodyW-bankWidth-35:Math.min(400,bodyW);
  const signatureTitle=wrap('For '+(hotel.legalName||'Your Hotel'),signWidth-12,21,true);
  const signHeight=signatureTitle.length*29+128;
  const footerHeight=Math.max(signHeight,bankHeight)+25;
  const summaryHeight=totals.length*47+wordHeight+footerHeight+56;
  if(y+summaryHeight>H-90)newPage(false,false);
  for(const [name,value] of totals){
    const isTotal=name==='Total amount';
    rect(M,y,bodyW,47,isTotal?soft:'#ffffff');
    label(name,columns[4]-12,y+12,22,ink,isTotal,'right');
    label(money(value),R-14,y+12,22,ink,isTotal,'right');
    gridRow(y,47,true);y+=47;
  }
  y+=15;
  rect(M,y,bodyW,wordHeight,'#ffffff');box(M,y,bodyW,wordHeight);
  label('Total amount in words',M+14,y+9,19,ink,true);
  multi(words,M+14,y+39,bodyW-28,21,ink,true);
  y+=wordHeight+22;
  // Bank details are plain text lines, without table borders or dividing rules.
  const bankTop=y;
  if(bank.length){
    label('Bank account details',M,bankTop,21,ink,true);
    let yy=bankTop+36;
    for(const row of bankRows){
      label(row.key+':',M,yy,19,ink,false);
      multi(row.value,M+labelWidth,yy,bankWidth-labelWidth-12,19,ink,false);
      yy+=row.height;
    }
  }
  // All three components share the same centre axis and reserved signature space.
  const signCentre=R-signWidth/2;
  signatureTitle.forEach((t,index)=>label(t,signCentre,bankTop+index*29,21,ink,true,'center'));
  const signLineY=bankTop+signatureTitle.length*29+80;
  const lineHalf=Math.min(155,(signWidth-16)/2);
  line(signCentre-lineHalf,signLineY,signCentre+lineHalf,signLineY,ink);
  label('Authorized signatory',signCentre,signLineY+12,19,ink,false,'center');
  const contact=[hotel.phone,hotel.email].filter(Boolean).join(' · ');
  if(contact)pages.forEach(p=>{
    ctx=p.getContext('2d');
    line(M,H-75,R,H-75,ink);
    label(contact,M,H-54,18,ink);
  });
  return pages;
}
/* PDF encoder embeds one high-resolution JPEG per page and writes a
   standards-compatible cross reference table without external libraries. */
function dmCanvasPDF(canvases){
  const encoder=new TextEncoder(),blocks=[],offsets=[0];let position=0;
  const add=b=>{const chunk=typeof b==='string'?encoder.encode(b):b;blocks.push(chunk);position+=chunk.length;};
  const obj=(id,data)=>{offsets[id]=position;add(id+' 0 obj\n');for(const value of data)add(value);add('\nendobj\n');};
  add('%PDF-1.4\n% Dashmize\n');
  obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2,['<< /Type /Pages /Count '+canvases.length+' /Kids ['+canvases.map((_,n)=>(3+n*3)+' 0 R').join(' ')+'] >>']);
  canvases.forEach((c,n)=>{
    const p=3+n*3,img=p+1,content=p+2,bytes=Uint8Array.from(atob(c.toDataURL('image/jpeg',.94).split(',')[1]),x=>x.charCodeAt(0));
    obj(p,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>`]);
    obj(img,[`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`,bytes,'\nendstream']);
    const stream='q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
    obj(content,[`<< /Length ${encoder.encode(stream).length} >>\nstream\n`,stream,'endstream']);
  });
  const xref=position;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');return new Blob(blocks,{type:'application/pdf'});
}
printInvoice=async function(id){
  if(!can('billing','view'))return;
  const invoice=DB.invoices.find(i=>Number(i.id)===Number(id));if(!invoice)return;
  try{const pdf=await dmMakeInvoicePDF(invoice);fbSaveBlob(pdf,invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf');}
  catch(error){window.dmSupportError?.(error,'Download invoice',undefined,'The saved invoice has not been changed.');}
};

async function dmMakeInvoicePDF(invoice){const pages=await dmInvoiceDocument(invoice,dmSelectedInvoiceFormat());try{return dmCanvasPDF(pages);}finally{for(const page of pages){page.width=1;page.height=1;}}}
/* Expense pagination and nested vendor master dialog. */
let dmPendingPage=0,dmPendingSize=50;
const dmPendingBase=renderPendingApproval;
renderPendingApproval=function(){
  dmPendingBase();
  if(!expCan('view'))return;
  const list=expPendingRows(),footer=byId('dmPendingFooter');
  if(!footer)return;
  dmPendingPage=Math.min(dmPendingPage,Math.max(0,Math.ceil(list.length/dmPendingSize)-1));
  const start=dmPendingPage*dmPendingSize,end=Math.min(list.length,start+dmPendingSize);
  if(list.length)Array.from(byId('pendingApprovalBody').querySelectorAll('tr')).forEach((r,i)=>r.hidden=i<start||i>=end);
  footer.innerHTML=`<label>Rows per page <select onchange="dmPendingSize=+this.value;dmPendingPage=0;renderPendingApproval()">${[50,100,300,500].map(n=>`<option ${n===dmPendingSize?'selected':''}>${n}</option>`).join('')}</select></label><span>${list.length} records <button class="btn btn-sm" ${start===0?'disabled':''} onclick="dmPendingPage--;renderPendingApproval()"><i class="bi bi-chevron-left"></i></button><button class="btn btn-sm" ${end>=list.length?'disabled':''} onclick="dmPendingPage++;renderPendingApproval()"><i class="bi bi-chevron-right"></i></button></span>`;
};
const dmVendorOpen=openVendorModal,dmVendorSave=saveVendor;
openVendorModal=function(id,selectAfter){
  if(!expCan(id?'edit':'create'))return showToast('Permission denied.',true);
  const bill=byId('dmBillModal'),vendor=byId('vendorModal');
  if(selectAfter&&bill.classList.contains('show')){
    bill.addEventListener('hidden.bs.modal',()=>{vendor.addEventListener('hidden.bs.modal',()=>dmModal('dmBillModal').show(),{once:true});dmVendorOpen(id,selectAfter);},{once:true});
    dmModal('dmBillModal').hide();
  }else dmVendorOpen(id,selectAfter);
};
saveVendor=function(){if(!expCan(byId('v_edit_id').value?'edit':'create'))return showToast('Permission denied.',true);dmVendorSave();};
