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
 const summary=$('expenseSummary');summary.replaceChildren();summary.hidden=true;
 for(const tab of tabs){const pane=$('expTab-'+tab);if(pane){const visible=activeTab===tab||tab==='uploads'&&activeTab==='review';pane.hidden=!visible;pane.classList.toggle('active',visible);pane.style.display=visible?'block':'none';}}
 for(const b of $('expTabs').querySelectorAll('button')){b.classList.toggle('active',b.dataset.tab===activeTab);if(b.dataset.tab==='pending')b.textContent='Pending Approval ('+pending.length+')';if(b.dataset.tab==='review')b.textContent='Needs Review ('+loaded.uploads.filter(u=>u.status==='review').length+')';if(b.dataset.tab==='uploads')b.textContent='Bill Uploads ('+loaded.uploads.length+')';}
 const conf={all:['expenses','expAllToolbar','expAllHead','allExpensesBody','expAllFooter',loaded.expenses],pending:['expenses','expPendingToolbar','expPendingHead','pendingApprovalBody','dmPendingFooter',pending],vendors:['vendors',null,'dmVendorHead','vendorsBody','dmVendorFooter',loaded.vendors]}[activeTab];
 if(activeTab==='payables'){const root=$('expTab-payables');dmvRegister(root,{key:'expense-payables',rows:approved.filter(r=>r.total_paise>r.paid_paise),columns:h.columns.expenses.map(([key,label,fmt])=>({key,label,value:fmt?r=>fmt(r[key]):undefined,filter:true,num:/_paise$/.test(key)})),actions:r=>h.actions(ctx(),'expenses',r).map(b=>[b.textContent,()=>b.click()])});return;}
 if(['uploads','review'].includes(activeTab)){renderUploads();return;}
 if(!conf)return;
 const [reg,toolbar,head,body,footer,records]=conf,cols=h.columns[reg],pane=$('expTab-'+activeTab);
 let host=pane.querySelector('.dm-exp-shared-register');if(!host){host=node('div','','dm-exp-shared-register');pane.append(host);}
 for(const el of pane.children)if(el!==host)el.hidden=true;
 dmvRegister(host,{key:'expense-'+activeTab,rows:records,columns:cols.map(([key,label,fmt])=>({key,label,value:fmt?r=>fmt(r[key]):undefined,filter:true,num:/_paise$/.test(key)})),actions:r=>h.actions(ctx(),reg,r).map(b=>[b.textContent,()=>b.click()]),...(activeTab==='vendors'?{onAdd:openVendorModal,addLabel:'Add vendor',onBulkAdd:dmBulkVendorOpen}:{})});

}
const prior=showPage;showPage=page=>{if(page!=='expenses'||currentUser?.role!=='Owner')return prior(page);document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.querySelectorAll('.nav-link[data-page]').forEach(n=>n.classList.remove('active'));const pane=$('page-expenses');pane.classList.remove('dm-live-ops-page');pane.classList.add('active');document.querySelector('.nav-link[data-page="expenses"]')?.classList.add('active');sessionStorage.setItem('dm_page:'+DB_KEY,page);if(!$('expTabs').querySelector('[data-tab="uploads"]')){const r=button('Needs Review',()=>showExpTab('review'),'');r.dataset.tab='review';const b=button('Bill Uploads',()=>showExpTab('uploads'),'');b.dataset.tab='uploads';$('expTabs').append(r,b);}if(loaded&&baseHotel===DB_KEY)render();void open();};
const previousTab=showExpTab;showExpTab=tab=>{if(currentUser?.role!=='Owner'||!tabs.includes(tab))return previousTab(tab);activeTab=tab;if(loaded&&baseHotel===DB_KEY)render();else void open();};
openCreateBill=()=>h.expenseForm(ctx()).catch(e=>failure(e,'Create bill'));
openVendorModal=()=>h.vendorForm(ctx());
dmBulkVendorOpen=()=>{const d=h.modal('Add Bulk Vendors',[{key:'csv',label:'Vendor,Company,GSTIN,Email,Mobile',type:'textarea',value:'Vendor,Company,GSTIN,Email,Mobile\n'}],async v=>{const rows=h.parseCSV(v.csv.trim().replace(/^\uFEFF/,''));if(rows.shift()?.map(x=>x.trim()).join(',')!=='Vendor,Company,GSTIN,Email,Mobile'||!rows.length||rows.length>100||rows.some(r=>r.length!==5||!r[0].trim()))throw validation('Use the CSV template with 1–100 vendor rows.');await window.dmCoreCommand('vendor.bulk',{rows:rows.map(([name,company,gstin,email,phone])=>({name:name.trim(),company:company.trim(),gstin:gstin.trim(),email:email.trim(),phone:phone.trim()}))});await open(true);showToast(rows.length+' vendors added.');});const label=node('label','Bulk upload CSV','dm-ops-field'),file=node('input','','form-control');file.type='file';file.accept='.csv,text/csv';label.append(file);d.querySelector('.dm-ops-fields').prepend(label,button('Download template',()=>fbSaveBlob(new Blob(['Vendor,Company,GSTIN,Email,Mobile\n'],{type:'text/csv'}),'Vendor_Master_Template.csv')));file.onchange=async()=>{const selected=file.files[0];if(!selected||selected.size>1e6)return showToast('Choose a CSV file up to 1 MB.',true);d.querySelector('textarea').value=(await selected.text()).replace(/^\uFEFF/,'');};};
function supplierUpload(source='expenses',onRefresh=null,onDone=null){
 if(!can('expenses','create'))return;
 previewModal('Upload Bills','<form id="dmExpenseUploadForm"><label class="fb-upload-zone"><i class="bi bi-cloud-arrow-up"></i><strong>Upload supplier invoices</strong><small class="d-block text-muted">PDF, JPG, PNG, WEBP · Up to 10 MB each</small><input id="dmExpenseFiles" multiple type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"></label></form>');
 const input=$('dmExpenseFiles'),form=input.closest('form');form.onsubmit=e=>e.preventDefault();
 window.dmMountDocumentUpload({input,zone:input.closest('.fb-upload-zone'),original:form,limit:670,
  hotel:()=>DB_KEY,setBusy:v=>{busy=v;},put:(id,file)=>window.dmBillFile('put',id,file),
  register:async(hotel,context,id,file)=>{const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('');return window.dmCoreQuery('dm_supplier_bill_register',{p_hotel:hotel,p_id:id,p_name:file.name,p_source:source,p_hash:hash});},
  removeDuplicate:id=>window.dmBillFile('delete',id),
  exists:async(hotel,id)=>(await window.dmCoreQuery('dm_bill_uploads',{p_hotel:hotel})).some(r=>r.id===id),
  refresh:async()=>{await open(true);await onRefresh?.();},done:(_,hotel)=>{fbAfterClose(()=>{if(DB_KEY===hotel){if(onDone)onDone();else showExpTab('review');}});}
 });
}
openBillUpload=()=>supplierUpload();
window.dmOpenSupplierUpload=supplierUpload;

function renderUploads(){
 const pane=$('expTab-uploads');let target=pane.querySelector('.dm-exp-upload-register');if(!target){target=node('div','','dm-exp-upload-register');pane.append(target);}for(const el of pane.children)if(el!==target)el.hidden=true;
 renderSupplierRegister(target,loaded.uploads,activeTab==='review','expenses',()=>open(true));
}
function renderSupplierRegister(target,uploads,reviewing,source,refresh){
 const rows=uploads.filter(u=>!reviewing||u.status==='review');
 const view=u=>reviewing?review(u,uploads,refresh,source):fbOpenPrivateFile('bill',u.id,u.file_name);
 dmvRegister(target,{key:'bill-'+source+'-'+(reviewing?'review':'uploads'),rows,selectable:true,export:false,columns:[
 {key:'file_name',label:'File',html:u=>dmDocumentLink(u.file_name,"dmBillOpenDocument('"+u.id+"')")},
 {key:'source',label:'Source',value:u=>u.source==='procurement'?'Procurement':'Expenses',filter:true},
 {key:'created_at',label:'Uploaded at',value:u=>u.created_at?.slice(0,10),filter:true},
 {key:'status',label:reviewing?'Review status':'Upload status',value:u=>reviewing?'Needs review':(u.status==='discarded'?'Discarded':'Uploaded'),filter:true}],actions:u=>[['Download',()=>fbOpenPrivateFile('bill',u.id,u.file_name,true)],...(u.status==='review'?[['Discard',()=>discardBills([u],refresh)]]:[])],onBulkDelete:rs=>discardBills(rs,refresh)});
 window.dmBillOpenDocument=id=>{const u=rows.find(x=>x.id===id);if(u)void view(u).catch(e=>failure(e,'Open bill'));};
}
window.dmRenderSupplierRegister=renderSupplierRegister;
async function discardBills(rows,refresh=()=>open(true)){const eligible=rows.filter(u=>u.status==='review');if(!eligible.length)return showToast('Only unprocessed bills can be discarded.',true);if(!await dashmizeDeleteConfirm('Discard '+eligible.length+' bill upload(s)?','No expenses will be created.'))return;const hotel=DB_KEY;let count=0;for(const u of eligible){if(DB_KEY!==hotel)break;try{await window.dmCoreQuery('dm_bill_upload_discard',{p_hotel:hotel,p_id:u.id});count++;}catch(e){failure(e,'Discard bill');break;}}loadTime=0;await refresh();showToast(count+' bill upload(s) discarded.');}
async function review(u,uploads=loaded?.uploads||[],refresh=()=>open(true),source='expenses'){
 const hotel=DB_KEY,queue=uploads.filter(v=>v.status==='review'),index=queue.findIndex(v=>v.id===u.id);
 const blob=await window.dmBillFile('get',u.id);if(DB_KEY!==hotel)return;
 previewModal('Review bill','<div id="dmBillReviewNav" class="dm-review-nav"></div><div id="dmBillFilePreview" class="mb-3"></div><p id="dmBillExtractStatus" class="small text-muted" role="status"></p>');
 const bar=$('dmBillReviewNav'),go=v=>review(v,uploads,refresh,source),previous=button('‹',()=>go(queue[index-1])),next=button('›',()=>go(queue[index+1]));previous.disabled=index<=0;next.disabled=index>=queue.length-1;
 bar.append(previous,node('span','Documents '+(index+1)+' of '+queue.length),next);
 const form=(extraction=null)=>fbAfterClose(()=>h.expenseForm({...ctx(),refresh:async()=>{loadTime=0;await refresh();}},null,null,{...u,source:u.source||source,extraction,previewBlob:blob,nextReview:queue[index+1]?()=>go(queue[index+1]):null}).catch(e=>failure(e,'Review supplier bill')));
 bar.append(button('Edit',()=>form()),button('Delete',async()=>{await discardBills([u],refresh);fbClose();},'btn btn-sm btn-outline-danger'));
 const feedback=$('dmBillExtractStatus');
 const extract=button('Extract with AI',async()=>{if(extract.disabled)return;extract.disabled=true;extract.innerHTML='<span class="spinner-border spinner-border-sm"></span> Extracting…';const feedback=$('dmBillExtractStatus');try{
   if(!await dmReviewConfirm('Send this supplier invoice to OpenAI to extract bill details? Review all extracted values before saving.'))return;
   if(DB_KEY!==hotel||!feedback.isConnected)return;
   const result=await window.dmExtractSupplierBill(hotel,u.id);if(DB_KEY!==hotel||!feedback.isConnected)return;form(result);
 }catch(e){if(feedback.isConnected)feedback.textContent=e.message||'AI extraction unavailable. You can review the bill manually.';}finally{if(extract.isConnected){extract.disabled=false;extract.textContent='Extract with AI';}}},'btn btn-sm btn-primary');
 extract.disabled=true;bar.append(extract);feedback.textContent='Checking AI extraction availability…';
 void window.dmSupplierExtractionStatus(hotel,u.id).then(configured=>{
  if(DB_KEY!==hotel||!feedback.isConnected)return;
  extract.disabled=!configured;feedback.textContent=configured?'':'AI extraction needs an OpenAI API key in Supabase. Manual review remains available.';
 }).catch(e=>{if(feedback.isConnected)feedback.textContent=e.message||'AI extraction is unavailable. Manual review remains available.';});
 await window.dmViewDocument($('dmBillFilePreview'),blob,u.file_name);
}
})();
