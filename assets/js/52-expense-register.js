/* Reconnect the approved expenses workspace and private bill upload queue. */
(()=> {
'use strict';
const $=id=>document.getElementById(id),h=window.dmOpsHelpers;
const node=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,fn,cls='btn btn-sm btn-outline-primary')=>{const b=node('button',text,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(e=>failure(e,text));return b;};
const failure=(e,why)=>{if(e?.userSafe||/^DM_VALIDATION:/.test(e?.message||''))showToast(e.message.replace(/^DM_VALIDATION:/,''),true);else if(!e?.reported)window.dmSupportError(e,why);};
const validation=message=>Object.assign(Error(message),{userSafe:true});
const money=v=>inr((Number(v)||0)/100);
let activeTab='all',seq=0,busy=false,loaded=null,baseHotel=null,loadTime=0;
const tabs=['all','pending','payables','vendors','review','uploads'];
const ctx=()=>({hotel:DB_KEY,owner:true,perms:{},module:'expenses',refresh:()=>open(true)});
async function all(reg){const out=[];let offset=0;while(true){const r=await h.read(ctx(),reg,offset,200);out.push(...r.rows);if(out.length>=r.total||!r.rows.length)return out;offset+=r.rows.length;}}
async function open(force=false){
 const token=++seq,hotel=DB_KEY;if(!force&&baseHotel===hotel&&loaded&&Date.now()-loadTime<15000){render();return;}
 try{const [expenses,vendors,uploads]=await Promise.all([all('expenses'),all('vendors'),window.dmCoreQuery('dm_bill_uploads',{p_hotel:hotel})]);if(token!==seq||DB_KEY!==hotel)return;loaded={expenses,vendors,uploads};baseHotel=hotel;loadTime=Date.now();if($('page-expenses').classList.contains('active'))render();}catch(e){failure(e,'Expense register');}
}
function render(){
 if(!loaded||baseHotel!==DB_KEY)return;
 const approved=loaded.expenses.filter(r=>['approved','paid'].includes(r.status)),pending=loaded.expenses.filter(r=>r.status==='submitted');
 const summary=$('expenseSummary');summary.replaceChildren();const strip=node('div','','dmv-money-strip');for(const [label,v] of [['Recorded expenses',approved.reduce((n,r)=>n+r.total_paise,0)],['Approved payable',approved.reduce((n,r)=>n+r.total_paise-r.paid_paise,0)],['Paid expenses',approved.reduce((n,r)=>n+r.paid_paise,0)]]){const cell=node('div');cell.append(node('small',label),node('strong',label==='Pending approval'?String(v):money(v)));strip.append(cell);}summary.append(strip);
 for(const tab of tabs){const pane=$('expTab-'+tab);if(pane){const visible=activeTab===tab||tab==='uploads'&&activeTab==='review';pane.hidden=!visible;pane.classList.toggle('active',visible);pane.style.display=visible?'block':'none';}}
 for(const b of $('expTabs').querySelectorAll('button')){b.classList.toggle('active',b.dataset.tab===activeTab);if(b.dataset.tab==='pending')b.textContent='Pending Approval ('+pending.length+')';if(b.dataset.tab==='review')b.textContent='Needs Review ('+loaded.uploads.filter(u=>u.status==='review').length+')';if(b.dataset.tab==='uploads')b.textContent='Bill Uploads ('+loaded.uploads.length+')';}
 const conf={all:['expenses','expAllToolbar','expAllHead','allExpensesBody','expAllFooter',loaded.expenses],pending:['expenses','expPendingToolbar','expPendingHead','pendingApprovalBody','dmPendingFooter',pending],vendors:['vendors',null,'dmVendorHead','vendorsBody','dmVendorFooter',loaded.vendors]}[activeTab];
 if(activeTab==='payables'){const root=$('expTab-payables');root.replaceChildren(h.table(ctx(),'expenses',approved.filter(r=>r.total_paise>r.paid_paise)));return;}
 if(['uploads','review'].includes(activeTab)){renderUploads();return;}
 if(!conf)return;
 const [reg,toolbar,head,body,footer,records]=conf,cols=h.columns[reg],pane=$('expTab-'+activeTab);
 let host=pane.querySelector('.dm-exp-shared-register');if(!host){host=node('div','','dm-exp-shared-register');pane.append(host);}
 for(const el of pane.children)if(el!==host)el.hidden=true;
 dmvRegister(host,{key:'expense-'+activeTab,rows:records,columns:cols.map(([key,label,fmt])=>({key,label,value:fmt?r=>fmt(r[key]):undefined,filter:true})),actions:r=>h.actions(ctx(),reg,r).map(b=>[b.textContent,()=>b.click()]),...(activeTab==='vendors'?{onAdd:openVendorModal,addLabel:'Add vendor',onBulkAdd:dmBulkVendorOpen}:{})});

}
const prior=showPage;showPage=page=>{if(page!=='expenses'||currentUser?.role!=='Owner')return prior(page);document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.querySelectorAll('.nav-link[data-page]').forEach(n=>n.classList.remove('active'));const pane=$('page-expenses');pane.classList.remove('dm-live-ops-page');pane.classList.add('active');document.querySelector('.nav-link[data-page="expenses"]')?.classList.add('active');sessionStorage.setItem('dm_page:'+DB_KEY,page);if(!$('expTabs').querySelector('[data-tab="uploads"]')){const r=button('Needs Review',()=>showExpTab('review'),'');r.dataset.tab='review';const b=button('Bill Uploads',()=>showExpTab('uploads'),'');b.dataset.tab='uploads';$('expTabs').append(r,b);}if(loaded&&baseHotel===DB_KEY)render();void open();};
const previousTab=showExpTab;showExpTab=tab=>{if(currentUser?.role!=='Owner'||!tabs.includes(tab))return previousTab(tab);activeTab=tab;if(loaded&&baseHotel===DB_KEY)render();else void open();};
openCreateBill=()=>h.expenseForm(ctx()).catch(e=>failure(e,'Create bill'));
openVendorModal=()=>h.vendorForm(ctx());
dmBulkVendorOpen=()=>{const d=h.modal('Add Bulk Vendors',[{key:'csv',label:'Vendor,Company,GSTIN,Email,Mobile',type:'textarea',value:'Vendor,Company,GSTIN,Email,Mobile\n'}],async v=>{const rows=h.parseCSV(v.csv.trim().replace(/^\uFEFF/,''));if(rows.shift()?.map(x=>x.trim()).join(',')!=='Vendor,Company,GSTIN,Email,Mobile'||!rows.length||rows.length>100||rows.some(r=>r.length!==5||!r[0].trim()))throw validation('Use the CSV template with 1–100 vendor rows.');await window.dmCoreCommand('vendor.bulk',{rows:rows.map(([name,company,gstin,email,phone])=>({name:name.trim(),company:company.trim(),gstin:gstin.trim(),email:email.trim(),phone:phone.trim()}))});await open(true);showToast(rows.length+' vendors added.');});const label=node('label','Bulk upload CSV','dm-ops-field'),file=node('input','','form-control');file.type='file';file.accept='.csv,text/csv';label.append(file);d.querySelector('.dm-ops-fields').prepend(label,button('Download template',()=>fbSaveBlob(new Blob(['Vendor,Company,GSTIN,Email,Mobile\n'],{type:'text/csv'}),'Vendor_Master_Template.csv')));file.onchange=async()=>{const selected=file.files[0];if(!selected||selected.size>1e6)return showToast('Choose a CSV file up to 1 MB.',true);d.querySelector('textarea').value=(await selected.text()).replace(/^\uFEFF/,'');};};
openBillUpload=()=>{previewModal('Upload Bills','<form id="dmExpenseUploadForm"><label class="fb-upload-zone"><i class="bi bi-cloud-arrow-up"></i><strong>Upload supplier invoices</strong><small class="d-block text-muted">PDF, JPG, PNG, WEBP · Up to 10 MB each</small><input id="dmExpenseFiles" required multiple type="file" class="form-control mt-3" accept=".pdf,.jpg,.jpeg,.png,.webp"></label><button id="dmExpenseUploadSubmit" type="submit" class="btn btn-primary mt-3">Upload for review</button></form>');$('dmExpenseUploadForm').onsubmit=async e=>{e.preventDefault();if(busy)return;const files=[...$('dmExpenseFiles').files];if(!files.length||files.length>670||files.some(f=>!erpValidDocument(f)))return showToast('Select up to 670 valid documents.',true);busy=true;let saved=0;const hotel=DB_KEY,progress=dmBatchProgress($('dmExpenseFiles').closest('form'),files.length);const b=$('dmExpenseUploadSubmit');b.disabled=true;b.textContent='Uploading…';try{for(const file of files){if(DB_KEY!==hotel)throw validation('Hotel changed; upload stopped.');const id=crypto.randomUUID();await window.dmBillFile('put',id,file);try{await window.dmCoreQuery('dm_bill_upload_register',{p_hotel:hotel,p_id:id,p_name:file.name});saved++;progress(saved);}catch(ex){throw ex;}}activeTab='uploads';await open(true);fbAfterClose(()=>bookingSuccess('Bills Uploaded Successfully',saved+' document(s) ready for review',{kind:'upload'}));}catch(ex){failure(ex,'Bill upload');if(saved)showToast(saved+' bills confirmed uploaded. Refresh upload history before retrying remaining files.',true);await open(true);}finally{busy=false;b.disabled=false;b.textContent='Upload for review';}};dmBindUploadZone($('dmExpenseFiles'),670);};
function renderUploads(){
 const pane=$('expTab-uploads');let target=pane.querySelector('.dm-exp-upload-register');if(!target){target=node('div','','dm-exp-upload-register');pane.append(target);}for(const el of pane.children)if(el!==target)el.hidden=true;
 const reviewing=activeTab==='review',rows=loaded.uploads.filter(u=>!reviewing||u.status==='review');
 const view=u=>reviewing?review(u):fbOpenPrivateFile('bill',u.id,u.file_name);
 dmvRegister(target,{key:'bill-'+activeTab,rows,showSearch:false,selectable:true,export:false,columns:[
 {key:'file_name',label:'File',html:u=>dmDocumentLink(u.file_name,"dmBillOpenDocument('"+u.id+"')")},
 {key:'created_at',label:'Uploaded at',value:u=>u.created_at?.slice(0,10),filter:true},
 {key:'status',label:reviewing?'Review status':'Upload status',value:u=>reviewing?'Needs review':(u.status==='discarded'?'Discarded':'Uploaded'),filter:true}],actions:u=>[['Download',()=>fbOpenPrivateFile('bill',u.id,u.file_name,true)],...(u.status==='review'?[['Discard',()=>discardBills([u])]]:[])],onBulkDelete:discardBills});
 window.dmBillOpenDocument=id=>{const u=rows.find(x=>x.id===id);if(u)void view(u).catch(e=>failure(e,'Open bill'));};
}
async function discardBills(rows){const eligible=rows.filter(u=>u.status==='review');if(!eligible.length)return showToast('Only unprocessed bills can be discarded.',true);if(!await dashmizeDeleteConfirm('Discard '+eligible.length+' bill upload(s)?','No expenses will be created.'))return;const hotel=DB_KEY;let count=0;for(const u of eligible){if(DB_KEY!==hotel)break;try{await window.dmCoreQuery('dm_bill_upload_discard',{p_hotel:hotel,p_id:u.id});count++;}catch(e){failure(e,'Discard bill');break;}}await open(true);showToast(count+' bill upload(s) discarded.');}
async function review(u){
 const hotel=DB_KEY,queue=loaded.uploads.filter(v=>v.status==='review'),index=queue.findIndex(v=>v.id===u.id),reviewing=activeTab==='review';
 const blob=await window.dmBillFile('get',u.id);if(DB_KEY!==hotel)return;
 const url=URL.createObjectURL(blob);previewModal('Review bill','<div id="dmBillReviewNav" class="dm-review-nav"></div><div id="dmBillFilePreview" class="mb-3"></div>');
 const bar=$('dmBillReviewNav'),previous=button('‹',()=>review(queue[index-1])),next=button('›',()=>review(queue[index+1]));previous.disabled=index<=0;next.disabled=index>=queue.length-1;
 bar.append(previous,node('span','Documents '+(index+1)+' of '+queue.length),next);
 bar.append(button('Edit',()=>fbAfterClose(()=>h.expenseForm(ctx(),null,null,{...u,nextReview:queue[index+1]?()=>review(queue[index+1]):null}).catch(e=>failure(e,'Review supplier bill')))),button('Delete',async()=>{await discardBills([u]);fbClose();},'btn btn-sm btn-outline-danger'));
 const obj=node(blob.type==='application/pdf'?'iframe':'img');obj.src=url;obj.title=u.file_name;obj.style.cssText='width:100%;max-height:55vh;object-fit:contain;min-height:200px';$('dmBillFilePreview').append(obj);
 const modal=$('v2Modal');let released=false;const release=()=>{if(!released){released=true;URL.revokeObjectURL(url);}};modal.addEventListener('hidden.bs.modal',release,{once:true});previous.addEventListener('click',release);next.addEventListener('click',release);
}

})();
