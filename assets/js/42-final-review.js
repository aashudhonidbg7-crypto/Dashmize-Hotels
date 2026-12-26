/* Final review refinements. No backend or ledger mutations outside existing local workflows. */

// Navigation: a contextual back button for nested pages, keeping the main module intact.
function dmBackButton(callback,label='Back'){
    const button=document.createElement('button');
    button.type='button';button.className='dm-context-back';
    button.title=label;button.setAttribute('aria-label',label);
    button.innerHTML='<i class="bi bi-chevron-left"></i>';button.onclick=callback;
    return button;
}
let dmLastMainPage='dashboard';
const dmPageBeforeReview=showPage;
showPage=function(page){
    const active=document.querySelector('.page.active')?.id.replace('page-','');
    if(active&&!['business','paymentsAdmin','whatsappAdmin','inventory','procurement'].includes(active))dmLastMainPage=active;
    dmPageBeforeReview(page);
    dmApplyPageBack();
};
function dmApplyPageBack(){
    const p=document.querySelector('.page.active');if(!p)return;
    const id=p.id.replace('page-',''),heading=p.querySelector('h4');
    if(!heading||heading.querySelector('.dm-context-back'))return;
    const parent={business:()=>{showPage(dmLastMainPage);bootstrap.Modal.getOrCreateInstance(byId('adminModal')).show();},paymentsAdmin:()=>dmBusinessHub(),whatsappAdmin:()=>dmBusinessHub(),inventory:()=>showPage('expenses'),procurement:()=>showPage('expenses')}[id];
    if(parent)heading.prepend(dmBackButton(parent));
}
document.addEventListener('shown.bs.modal',event=>{
    const modal=event.target,header=modal.querySelector('.modal-header'),title=header?.querySelector('h5,.modal-title');
    if(!title||modal.id==='adminModal'||title.querySelector('.dm-context-back'))return;
    // Closing a detail returns to the page beneath it, without reopening the record.
    title.prepend(dmBackButton(()=>bootstrap.Modal.getInstance(modal)?.hide()));
});
const dmBusinessBackBase=dmBusinessHub;
dmBusinessHub=function(){dmBusinessBackBase();dmApplyPageBack();};
const dmSubBackBase=dmOpenExpenseSub;
dmOpenExpenseSub=function(k){dmSubBackBase(k);dmApplyPageBack();};
const dmReportBackBase=dmReportMode;
dmReportMode=function(mode){dmReportBackBase(mode);const region=byId('dmReportWorkspace');if(mode==='hotel'||!region)return;const h=region.querySelector('h5,h4');if(h&&!h.querySelector('.dm-context-back'))h.prepend(dmBackButton(()=>dmReportMode('hotel'),'Back to Hotel Reports'));};

// Organisation search stays scoped to the current organisation registry.
function dmFilterOrganisations(){
    const query=byId('dmOrgSearch').value.toLowerCase().trim();
    byId('dmOrgList').querySelectorAll('.dm-org-row').forEach(row=>row.hidden=!row.querySelector('.dm-org-select').textContent.toLowerCase().includes(query));
}
const dmReviewOrgRender=dmRenderOrgs;
dmRenderOrgs=function(){dmReviewOrgRender();dmFilterOrganisations();};

// Unified billing register: resource bills are read-only review documents, not tax invoices.
const dmGuestInvoiceFilter=new Set(),dmSourceInvoiceFilter=new Set();
const dmInvoiceOriginalFilterSet=dmInvoiceFilterSet,dmInvoiceOriginalFilterValues=dmInvoiceFilterValues;
dmInvoiceFilterLabels.guest='Guest';dmInvoiceFilterLabels.source='Source';
function dmUnifiedInvoiceRows(){
    const room=DB.invoices.map(i=>({...i,source:'Room'}));
    const resource=dmvData().resourceBills.map(i=>({id:'res:'+i.id,resourceId:i.id,invoiceNumber:i.number,guestName:i.guest,date:i.date,paymentMode:i.mode,total:i.total,taxable:i.base,source:Number(i.kind)===1?'Banquet':'Restaurant',resource:i.resource,resourceBill:true}));
    return [...room,...resource].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.invoiceNumber).localeCompare(String(a.invoiceNumber),undefined,{numeric:true}));
}
dmInvoiceFilterSet=function(key){return key==='guest'?dmGuestInvoiceFilter:key==='source'?dmSourceInvoiceFilter:dmInvoiceOriginalFilterSet(key);};
dmInvoiceFilterValues=function(key){
    if(key==='source')return ['Room','Banquet','Restaurant'].map(v=>[v,v]);
    if(key==='guest')return [...new Set(dmUnifiedInvoiceRows().map(i=>i.guestName||'Not specified'))].sort().map(v=>[v,v]);
    return dmInvoiceOriginalFilterValues(key);
};
const dmInvoiceCtxReview=dmInvoiceContext;
dmInvoiceContext=function(){const old=dmInvContext;dmInvoiceCtxReview();if(old!==dmInvContext){dmGuestInvoiceFilter.clear();dmSourceInvoiceFilter.clear();}};
dmInvRows=function(){
    dmInvoiceContext();const query=dmInvQuery.trim().toLowerCase();
    return dmUnifiedInvoiceRows().filter(i=>(!invoiceDateFilter.start||i.date>=invoiceDateFilter.start)&&(!invoiceDateFilter.end||i.date<=invoiceDateFilter.end)&&(!dmInvStatus.size||!i.resourceBill&&dmInvStatus.has(dmEStatus(i)))&&(!dmInvMode.size||dmInvMode.has(dmInvoicePaymentValue(i)))&&(!dmGuestInvoiceFilter.size||dmGuestInvoiceFilter.has(i.guestName||'Not specified'))&&(!dmSourceInvoiceFilter.size||dmSourceInvoiceFilter.has(i.source))&&(!query||[i.invoiceNumber,i.guestName,i.roomNumber,i.resource,i.source,i.guestGSTIN,i.date,i.paymentMode,i.einvoice?.irn].join(' ').toLowerCase().includes(query)));
};
const dmClearOriginalInvoices=dmClearInvoiceFilters;
dmClearInvoiceFilters=function(){dmGuestInvoiceFilter.clear();dmSourceInvoiceFilter.clear();dmClearOriginalInvoices();};clearInvoiceFilter=dmClearInvoiceFilters;
dmRenderInvoiceRegister=function(){
    const body=byId('invoiceTableBody');if(!body)return;if(!can('billing','view')){body.innerHTML='';return;}
    const rows=dmInvRows(),page=dmInvoiceCurrentPage(),eligible=new Set(rows.filter(i=>!i.resourceBill).map(i=>i.id));
    for(const id of dmInvSelected)if(!eligible.has(id))dmInvSelected.delete(id);
    dmInvoiceFilterIndicators();
    byId('dmInvClear').hidden=!(invoiceDateFilter.start||invoiceDateFilter.end||dmInvQuery||dmInvStatus.size||dmInvMode.size||dmGuestInvoiceFilter.size||dmSourceInvoiceFilter.size);
    body.innerHTML=page.map((i,index)=>{
        const label=i.resourceBill?'':dmEStatusLabel(i),status=i.resourceBill?'':dmEStatus(i);
        return '<tr><td>'+(i.resourceBill?'—':'<input type="checkbox" data-inv-select="'+index+'" aria-label="Select invoice" '+(dmInvSelected.has(i.id)?'checked':'')+'>')+'</td><td><button class="btn btn-link dm-invoice-link" data-inv-open="'+index+'">'+safeText(i.invoiceNumber)+'</button></td><td>'+safeText(i.guestName)+'</td><td>'+safeText(i.source)+'</td><td>'+safeText(i.date)+'</td><td>'+safeText(i.paymentMode||'—')+'</td><td class="text-end dm-amount">'+inr(i.total)+'</td><td>'+(i.resourceBill?'<span class="text-muted">Review bill</span>':label?'<span class="dm-e-status '+status+'">'+safeText(label)+'</span>':'—')+'</td><td><div class="d-flex gap-1">'+(i.resourceBill?'':'<button class="btn btn-sm btn-outline-secondary" data-inv-pdf="'+index+'" title="Download PDF"><i class="bi bi-file-earmark-pdf"></i></button>')+'<button class="btn btn-sm btn-outline-secondary" data-inv-action="'+index+'" aria-label="Actions"><i class="bi bi-three-dots-vertical"></i></button></div></td></tr>';
    }).join('')||'<tr><td colspan="9" class="text-center text-muted py-4">No records found.</td></tr>';
    body.querySelectorAll('[data-inv-open]').forEach(b=>b.onclick=()=>{const i=page[+b.dataset.invOpen];i.resourceBill?dmResBillView(i.resourceId):dmOpenInvoice(i.id);});
    body.querySelectorAll('[data-inv-select]').forEach(b=>b.onchange=()=>dmInvoiceSelect(page[+b.dataset.invSelect].id,b.checked));
    body.querySelectorAll('[data-inv-pdf]').forEach(b=>b.onclick=()=>printInvoice(page[+b.dataset.invPdf].id));
    body.querySelectorAll('[data-inv-action]').forEach(b=>b.onclick=()=>{const i=page[+b.dataset.invAction];i.resourceBill?bookingPopup(b,[['View review bill',()=>dmResBillView(i.resourceId)]]):dmInvoiceActions(b,i.id);});
    const selectable=page.filter(i=>!i.resourceBill),all=byId('dmInvAll');
    all.checked=selectable.length>0&&selectable.every(i=>dmInvSelected.has(i.id));all.indeterminate=selectable.some(i=>dmInvSelected.has(i.id))&&!all.checked;all.disabled=!selectable.length;
    byId('dmInvSelection').innerHTML=dmInvSelected.size?'<span>'+dmInvSelected.size+' selected</span><button class="btn btn-sm btn-outline-primary" onclick="dmExportInvoiceRegister(true)">Export selected</button><button class="btn btn-sm btn-primary" id="dmBulkInvoiceDownload" onclick="dmBulkDownloadInvoices()">Download invoices</button><button class="btn btn-sm btn-link" onclick="dmInvSelected.clear();dmRenderInvoiceRegister()">Clear</button>':'';
    byId('dmInvFooter').innerHTML='<label>Rows per page <select onchange="dmInvSize=+this.value;dmInvPage=0;dmRenderInvoiceRegister()">'+[10,25,50,100].map(n=>'<option '+(n===dmInvSize?'selected':'')+'>'+n+'</option>').join('')+'</select></label><div class="dm-pager-buttons"><span>'+(rows.length?dmInvPage*dmInvSize+1:0)+'–'+Math.min(rows.length,(dmInvPage+1)*dmInvSize)+' of '+rows.length+'</span><button class="btn btn-sm" aria-label="First page" '+(!dmInvPage?'disabled':'')+' onclick="dmInvPage=0;dmRenderInvoiceRegister()">«</button><button class="btn btn-sm" aria-label="Previous page" '+(!dmInvPage?'disabled':'')+' onclick="dmInvPage--;dmRenderInvoiceRegister()">‹</button><button class="btn btn-sm" aria-label="Next page" '+((dmInvPage+1)*dmInvSize>=rows.length?'disabled':'')+' onclick="dmInvPage++;dmRenderInvoiceRegister()">›</button><button class="btn btn-sm" aria-label="Last page" '+((dmInvPage+1)*dmInvSize>=rows.length?'disabled':'')+' onclick="dmInvPage=Math.max(0,Math.ceil(dmInvRows().length/dmInvSize)-1);dmRenderInvoiceRegister()">»</button></div>';
};
dmInvoiceSelectPage=function(v){dmInvoiceCurrentPage().filter(i=>!i.resourceBill).forEach(i=>v?dmInvSelected.add(i.id):dmInvSelected.delete(i.id));dmRenderInvoiceRegister();};
dmExportInvoiceRegister=function(selected=false){
    if(!can('billing','view'))return;const rows=dmInvRows().filter(i=>!selected||dmInvSelected.has(i.id));
    if(!rows.length)return showToast('No records to export.',true);
    const headers=['Invoice / bill','Guest','Source','Date','Payment Mode','Taxable','CGST','SGST','IGST','Total','GSTIN','E-invoice status','IRN'];
    const data=rows.map(i=>[i.invoiceNumber,i.guestName,i.source,i.date,i.paymentMode,i.taxable,i.cgst??'',i.sgst??'',i.igst??'',i.total,i.guestGSTIN||'',i.resourceBill?'Review bill':dmEStatusLabel(i),!i.resourceBill&&dmEStatus(i)==='live'?i.einvoice.irn:''].map(v=>typeof v==='string'&&/^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v));
    exportCSV('Billing_Register',headers,data);
};
renderInvoiceList=dmRenderInvoiceRegister;

// Stock bulk add uses a proper editable table rather than delimiter-separated text.
dmStockBulk=function(){
    if(!expCan('create'))return;
    previewModal('Add stock items in bulk','<form id="dmStockBulkForm"><div class="dm-register-scroll"><table class="dm-bulk-stock-table"><thead><tr><th>SKU <span class="dm-required" aria-hidden="true">*</span></th><th>Item name <span class="dm-required" aria-hidden="true">*</span></th><th>Category <span class="dm-required" aria-hidden="true">*</span></th><th>Unit <span class="dm-required" aria-hidden="true">*</span></th><th>Cost (₹) <span class="dm-required" aria-hidden="true">*</span></th><th>Reorder level <span class="dm-required" aria-hidden="true">*</span></th><th></th></tr></thead><tbody id="dmStockBulkRows"></tbody></table></div><button type="button" class="btn btn-sm btn-outline-primary mt-2" onclick="dmStockBulkRow()">+ Add row</button><p id="dmStockBulkError" class="text-danger small mt-2" role="alert"></p><div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Add items</button></div></form>');
    dmStockBulkRow();dmStockBulkRow();dmStockBulkRow();
    byId('dmStockBulkForm').onsubmit=e=>{
        e.preventDefault();const data=dmvData(),keys=new Set(data.stockItems.map(r=>r.sku.toLowerCase())),newRows=[];
        for(const tr of byId('dmStockBulkRows').rows){
            const [sku,name,category,unit,cost,reorder]=[...tr.querySelectorAll('input')].map(x=>x.value.trim());
            if(!sku&&!name&&!category&&!unit&&!cost&&!reorder)continue;
            if(!sku||!name||!category||!unit||cost===''||reorder===''||keys.has(sku.toLowerCase())||!Number.isFinite(+cost)||+cost<0||!Number.isFinite(+reorder)||+reorder<0){byId('dmStockBulkError').textContent='Check row '+(tr.sectionRowIndex+1)+': complete every field, use a unique SKU and nonnegative values.';return;}
            keys.add(sku.toLowerCase());newRows.push({id:dmvId(),sku,name,category,unit,cost:+cost,reorder:+reorder,active:true});
        }
        if(!newRows.length){byId('dmStockBulkError').textContent='Add at least one item.';return;}
        data.stockItems.push(...newRows);if(!dmvSave()){data.stockItems.splice(-newRows.length);return;}
        dmvLog('Inventory','Bulk add',newRows.length);dmvSave();bootstrap.Modal.getInstance(byId('v2Modal'))?.hide();dmInventory();showToast(newRows.length+' items added.');
    };
};
function dmStockBulkRow(){
    const tr=byId('dmStockBulkRows').insertRow();
    tr.innerHTML=['SKU','Item name','Category','Unit','Cost','Reorder level'].map((label,i)=>'<td><input class="form-control form-control-sm" aria-label="'+label+'" aria-required="true" placeholder="'+label+'" '+(i>=4?'type="number" min="0" step=".01"':'maxlength="120"')+'></td>').join('')+'<td><button type="button" class="btn btn-sm" title="Remove row" onclick="this.closest(\'tr\').remove()"><i class="bi bi-trash"></i></button></td>';
}
// Keep PDF native viewing available offline; enhanced image controls work locally.
fbShowFile=async function(u,container){
    try{
        const blob=await fbGetBlob(u);if(!blob||!container.isConnected)throw Error('Unavailable');
        const url=URL.createObjectURL(blob);fbPreviewURLs.push(url);container.replaceChildren();
        const pdf=blob.type==='application/pdf';
        if(pdf){
            const frame=document.createElement('iframe');frame.className='dm-pdf-preview';frame.src=url;frame.title=u.name;
            container.append(frame);return;
        }
        let scale=1,rotation=0;
        const toolbar=document.createElement('div');toolbar.className='booking-toolbar';
        toolbar.innerHTML='<button type="button" disabled aria-label="Previous page">‹</button><span>1 / 1</span><button type="button" disabled aria-label="Next page">›</button><button type="button" data-transform="minus" aria-label="Zoom out">−</button><button type="button" data-transform="plus" aria-label="Zoom in">+</button><button type="button" data-transform="rotate" aria-label="Rotate">↻</button>';
        const viewport=document.createElement('div');viewport.className='dm-document-viewport';
        const img=document.createElement('img');img.src=url;img.alt=u.name;img.className='dm-document-image';viewport.append(img);container.append(toolbar,viewport);
        toolbar.querySelectorAll('[data-transform]').forEach(b=>b.onclick=()=>{if(b.dataset.transform==='rotate')rotation=(rotation+90)%360;else scale=Math.min(3,Math.max(.4,scale+(b.dataset.transform==='plus'?.15:-.15)));img.style.transform='rotate('+rotation+'deg)';img.style.width=scale*100+'%';});
    }catch(e){if(container.isConnected)container.textContent='Document preview unavailable.';}
};

// Reconciliation: read-only period registers from existing receipts and invoices.
const dmRecoReviewRender=rcRender;
rcRender=function(){
    dmRecoReviewRender();if(!rcCan('view')||!['bank','sales'].includes(rcMode))return;
    const s=rcState(),root=byId('dmRecoRoot'),records=rcMode==='bank'?(DB.payments||[]):DB.invoices;
    const rows=records.filter(r=>String(r.date).slice(0,7)>=s.from&&String(r.date).slice(0,7)<=s.to);
    const section=document.createElement('section');section.className='dm-reco-local-register';
    const months=[...new Set(rows.map(r=>r.date.slice(0,7)))].sort().reverse();
    const title=rcMode==='bank'?'Recorded receipts by month':'Sales invoices by month';
    section.innerHTML='<div class="d-flex align-items-center justify-content-between"><h6>'+title+'</h6><button class="btn btn-sm btn-outline-primary" '+(!rcCan('run')?'disabled':'')+' onclick="rcSetup()">'+(rcMode==='bank'?'Upload bank statement':'Reconcile invoices')+'</button></div>'+months.map(month=>'<details><summary>'+safeText(month)+' <span class="text-muted">'+rows.filter(r=>r.date.slice(0,7)===month).length+' records</span></summary><div class="dm-register-scroll">'+dmvSimpleTable(rcMode==='bank'?['Date','Reference','Mode','Account','Amount']:['Date','Invoice','Guest','Total','E-invoice'],rows.filter(r=>r.date.slice(0,7)===month).map(r=>rcMode==='bank'?[safeText(r.date),safeText(r.reference||r.utr||('Booking '+r.bookingId)),safeText(r.mode||'—'),safeText(r.bankAccount||'Not mapped'),inr(r.amount)]:[safeText(r.date),safeText(r.invoiceNumber),safeText(r.guestName),inr(r.total),safeText(dmEStatusLabel(r)||'Not generated')]))+'</div></details>').join('')+(months.length?'':'<p class="text-muted small mb-0">No records in the selected period.</p>');
    if(!s.rows)root.append(section);
};
// Clear local GSTIN is permitted for file matching; actual portal retrieval still validates GSTIN.
const dmRecoSetupReview=rcSetup;
rcSetup=function(){dmRecoSetupReview();const el=byId('dmRecoSetup');if(!el.open)return;const val=el.querySelector('.dm-reco-scope-value');if(val&&rcMode!=='bank'&&!rcState().gstin)val.prepend(document.createTextNode('Not specified (optional) '));};

// Tally integration readiness. Export balanced journals for manual import/mapping; no simulated sync.
function dmTallyIntegration(){
    if(!dmvOwner())return showToast('Owner access required.',true);
    const modal=bootstrap.Modal.getInstance(byId('adminModal'));modal?.hide();
    setTimeout(()=>{
        const d=dmvData(),cfg=d.settings.tally||{},accounts=dmAccounts(),journal=dmFinanceJournal();
        previewModal('Tally Integration','<div class="dm-tally"><p class="text-muted small">Live connection not configured. Map accounts and export existing posted entries for review before importing them into Tally.</p><label class="form-label">Tally company name<input id="dmTallyCompany" class="form-control" value="'+dmvEscape(cfg.company||'')+'"></label><h6 class="mt-3">Ledger mapping</h6><div class="dm-register-scroll dm-tally-scroll"><table><thead><tr><th>Dashmize ledger</th><th>Tally ledger name</th></tr></thead><tbody>'+accounts.map(a=>'<tr><td>'+dmvEscape(a.code+' · '+a.name)+'</td><td><input data-tally-code="'+dmvEscape(a.code)+'" class="form-control form-control-sm" value="'+dmvEscape(cfg.mapping?.[a.code]||'')+'" placeholder="Map ledger"></td></tr>').join('')+'</tbody></table></div><div class="d-flex justify-content-end gap-2 mt-3"><button class="btn btn-outline-secondary" onclick="dmTallySave()">Save mapping</button><button class="btn btn-primary" onclick="dmTallyExport()">Export journal entries ('+journal.length+')</button></div><h6 class="mt-3">Export history</h6><div class="dm-register-scroll">'+dmvSimpleTable(['Date','Entries','Status'],(cfg.history||[]).map(h=>[safeText(h.date),h.count,'Exported for manual review']))+'</div></div>');
    },modal?320:0);
}
function dmTallySave(){
    if(!dmvOwner())return false;const d=dmvData(),old=d.settings.tally||{};
    const company=byId('dmTallyCompany').value.trim();if(!company){showToast('Enter the Tally company name.',true);return false;}
    const mapping={};document.querySelectorAll('[data-tally-code]').forEach(x=>{if(x.value.trim())mapping[x.dataset.tallyCode]=x.value.trim();});
    d.settings.tally={company,mapping,history:old.history||[]};if(!dmvSave()){d.settings.tally=old;return false;}showToast('Tally mapping saved.');return true;
}
function dmTallyExport(){
    if(!dmTallySave())return;const cfg=dmvData().settings.tally,entries=dmFinanceJournal();
    if(!entries.length)return showToast('No posted entries to export.',true);
    if(entries.some(e=>e.lines.some(l=>!cfg.mapping[l.account])))return showToast('Map every ledger used by posted entries before exporting.',true);
    const rows=entries.flatMap(e=>e.lines.map(l=>[cfg.company,e.date,e.ref,e.source,cfg.mapping[l.account],l.debit,l.credit,e.description||'']));
    rcDownload([['Company','Date','Voucher reference','Source','Tally ledger','Debit','Credit','Narration'],...rows].map(row=>row.map(rcCSVCell).join(',')).join('\n'),'Dashmize-Tally-journal.csv');
    cfg.history.unshift({date:new Date().toISOString(),count:entries.length});dmvSave();showToast('Journal exported. Review and import into Tally; no live sync performed.');
}
const dmTallyMenu=document.createElement('button');dmTallyMenu.className='btn btn-outline-secondary text-start';dmTallyMenu.innerHTML='<i class="bi bi-arrow-repeat me-2"></i> Tally Integration';dmTallyMenu.onclick=dmTallyIntegration;
byId('adminModal').querySelector('.modal-body').append(dmTallyMenu);

// Track statement imports only after the existing source loader accepted the file.
const dmSourceLoadReview=rcSetSource;
rcSetSource=async function(side,rows,name,warning=''){
    const mode=rcMode,state=rcState(),old=state[side];
    await dmSourceLoadReview(side,rows,name,warning);
    if(mode!=='bank'||side!=='left'||state[side]===old||!state[side])return;
    const d=dmvData();d.settings.bankStatementLogs ||= [];
    d.settings.bankStatementLogs.unshift({file:name,date:new Date().toISOString(),account:state.account,from:state.from,to:state.to,count:state[side].rows.length});
    dmvSave();
};
function dmStatementLogs(){
    if(!rcCan('view'))return;
    const logs=dmvData().settings.bankStatementLogs||[];
    previewModal('Statement import history',dmvSimpleTable(['Statement','Account','Period','Imported at','Records'],logs.map(l=>[safeText(l.file),safeText(l.account),safeText(l.from+' – '+l.to),safeText(fbDate(l.date)),l.count])));
}
const dmBankReviewRender=rcRender;
rcRender=function(){
    dmBankReviewRender();if(rcMode!=='bank'||!rcCan('view'))return;
    const root=byId('dmRecoRoot'),heading=root.querySelector('.dm-reco-heading');
    const button=document.createElement('button');button.className='btn btn-sm btn-outline-secondary';button.textContent='Statement logs';button.onclick=dmStatementLogs;heading?.lastElementChild?.append(button);
    const scope=root.querySelector('.dm-reco-scope input');
    if(scope){
        const list=document.createElement('datalist');list.id='dmBankAccountList';
        const names=[...new Set((DB.payments||[]).map(p=>p.bankAccount).filter(Boolean))];
        names.forEach(n=>{const opt=document.createElement('option');opt.value=n;list.append(opt);});
        scope.setAttribute('list',list.id);scope.after(list);
    }
};
const dmReviewPermission=applyPermissionsToUI;
applyPermissionsToUI=function(){dmReviewPermission();dmTallyMenu.hidden=!dmvOwner();};
const dmOpenReconciliationReview=openGST;
openGST=function(){dmOpenReconciliationReview();if(byId('page-reconciliation').classList.contains('active')){byId('dmExpenseSubnav')?.querySelectorAll('button').forEach(b=>b.classList.remove('active'));document.querySelectorAll('.sidebar .nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page==='reconciliation'));}};
