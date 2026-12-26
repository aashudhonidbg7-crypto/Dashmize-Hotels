/* ============================================================
   DASHMIZE V7 — Sidebar, invoice register, F&B tax and unit master
   ============================================================ */
function dmSetSidebar(collapsed){
 const app=byId('appShell'),button=byId('dmSidebarToggle');if(!app||!button)return;
 app.classList.toggle('dm-sidebar-min',collapsed);
 button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',collapsed?'Expand modules':'Collapse modules');button.title=collapsed?'Expand modules':'Collapse modules';
 button.textContent=collapsed?'›':'‹';
 document.querySelectorAll('.sidebar .nav-link').forEach(n=>{const t=n.querySelector('.dm-nav-label')?.textContent.trim();if(t){n.title=t;n.setAttribute('aria-label',t);}});
}
// Keep the user's desktop preference; narrow screens start with the icon rail.
const dmNarrowLayout=window.matchMedia('(max-width: 850px)');
function dmSyncSidebarViewport(){
 let collapsed=dmNarrowLayout.matches;
 if(!collapsed){try{collapsed=localStorage.getItem('dashmize.sidebar.min')==='1';}catch(e){}}
 dmSetSidebar(collapsed);
}
function dmToggleSidebar(){
 const next=!byId('appShell').classList.contains('dm-sidebar-min');
 dmSetSidebar(next);
 if(!dmNarrowLayout.matches){try{localStorage.setItem('dashmize.sidebar.min',next?'1':'0');}catch(e){}}
}
dmSyncSidebarViewport();
dmNarrowLayout.addEventListener('change',dmSyncSidebarViewport);

/* Tax invoice register: checkbox selection, column filters and payment controls. */
/* Invoice register checkbox filters — non-destructive, independent of invoice selection. */
const dmInvoiceFilterLabels={status:'E-invoice',payment:'Payment Mode'};
const dmInvoiceStatusOptions={live:'E-invoiced',blank:'Not generated',sandbox:'Sandbox only',cancelled:'Cancelled'};
function dmInvoicePaymentValue(i){return String(i.paymentMode||'Not specified');}
function dmInvoiceFilterSet(key){return key==='status'?dmInvStatus:dmInvMode;}
function dmInvoiceFilterValues(key){
  if(key==='status')return Object.entries(dmInvoiceStatusOptions);
  return [...new Set(['Cash','UPI','Net Banking','Card',...DB.invoices.map(dmInvoicePaymentValue),...dmInvMode])].sort((a,b)=>a.localeCompare(b)).map(v=>[v,v]);
}
function dmInvoiceFilterIndicators(){
  document.querySelectorAll('.dm-invoice-filter-trigger').forEach(b=>{
    const count=dmInvoiceFilterSet(b.dataset.filter).size;
    b.classList.toggle('active',Boolean(count));b.setAttribute('aria-pressed',String(Boolean(count)));
    b.querySelector('.dm-filter-counter').textContent=count?String(count):'';
  });
}
function dmInvoiceCloseFilter(){
  document.querySelector('.dm-invoice-filter-menu')?.remove();
  document.querySelectorAll('.dm-invoice-filter-trigger').forEach(b=>b.setAttribute('aria-expanded','false'));
}
function dmInvoiceOpenFilter(button){
  if(!can('billing','view'))return;
  const key=button.dataset.filter;
  if(document.querySelector('.dm-invoice-filter-menu')?.dataset.filter===key){dmInvoiceCloseFilter();return;}
  dmInvoiceCloseFilter();
  const filter=dmInvoiceFilterSet(key),values=dmInvoiceFilterValues(key);
  const menu=document.createElement('div');menu.className='dm-invoice-filter-menu';menu.dataset.filter=key;menu.setAttribute('role','group');menu.setAttribute('aria-label',dmInvoiceFilterLabels[key]+' filter');
  const draft=new Set(filter.size?filter:values.map(([v])=>v));
  const heading=document.createElement('h6');heading.textContent=dmInvoiceFilterLabels[key];
  const allLabel=document.createElement('label'),all=document.createElement('input');all.type='checkbox';allLabel.append(all,document.createTextNode('Select all'));
  const options=document.createElement('div');options.className='dm-invoice-filter-options';
  const fields=[];
  function sync(){all.checked=draft.size===values.length;all.indeterminate=draft.size>0&&!all.checked;fields.forEach(([v,cb])=>cb.checked=draft.has(v));}
  for(const [v,labelText] of values){
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';label.append(check,document.createTextNode(labelText));options.append(label);fields.push([v,check]);
    check.onchange=()=>{check.checked?draft.add(v):draft.delete(v);sync();};
  }
  all.onchange=()=>{draft.clear();if(all.checked)values.forEach(([v])=>draft.add(v));sync();};
  const footer=document.createElement('div');footer.className='dm-invoice-filter-footer';
  const clear=document.createElement('button');clear.type='button';clear.className='btn btn-sm btn-light';clear.textContent='Clear';
  clear.onclick=()=>{filter.clear();dmInvoiceCloseFilter();dmInvPage=0;dmInvSelected.clear();dmRenderInvoiceRegister();};
  const apply=document.createElement('button');apply.type='button';apply.className='btn btn-sm btn-primary';apply.textContent='Apply';
  apply.onclick=()=>{
    if(!draft.size){showToast('Select at least one option or use Clear.',true);return;}
    filter.clear();if(draft.size!==values.length)draft.forEach(v=>filter.add(v));
    dmInvoiceCloseFilter();dmInvPage=0;dmInvSelected.clear();dmRenderInvoiceRegister();
  };
  footer.append(clear,apply);menu.append(heading,allLabel,options,footer);document.body.append(menu);sync();
  button.setAttribute('aria-expanded','true');
  const r=dmCompactAnchorRect(button);
  menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,dmCompactViewportWidth()-menu.offsetWidth-8))+'px';
  menu.style.top=Math.max(8,Math.min(r.bottom+5,dmCompactViewportHeight()-menu.offsetHeight-8))+'px';
  all.focus();
}
document.addEventListener('click',e=>{if(!e.target.closest('.dm-invoice-filter-menu,.dm-invoice-filter-trigger'))dmInvoiceCloseFilter();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')dmInvoiceCloseFilter();});
document.addEventListener('scroll',e=>{if(!e.target.closest?.('.dm-invoice-filter-menu'))dmInvoiceCloseFilter();},true);
window.addEventListener('resize',dmInvoiceCloseFilter);

let dmInvContext='',dmInvSelected=new Set(),dmInvPage=0,dmInvSize=25,dmInvQuery='',dmInvStatus=new Set(),dmInvMode=new Set();
function dmInvoiceContext(){
 const key=DB_KEY+'|'+(currentUser?.username||'');
 if(dmInvContext===key)return;if(dmInvContext&&byId('dmBillingDetail')){byId('dmBillingDetail').hidden=true;byId('dmBillingHome').hidden=false;byId('billingPanel').innerHTML='';dmBillSelected=null;}dmInvContext=key;dmInvSelected.clear();dmInvPage=0;dmInvQuery='';dmInvStatus.clear();dmInvMode.clear();invoiceDateFilter.start='';invoiceDateFilter.end='';
 for(const id of ['inv_filter_start','inv_filter_end','dmInvSearch'])if(byId(id))byId(id).value='';
}
function dmEStatus(i){
 if(i.einvoice?.mode==='live'&&/cancel/i.test(i.einvoice.status||''))return 'cancelled';
 if(i.einvoice?.mode==='live'&&i.einvoice.irn)return 'live';
 if(i.einvoiceSandbox?.irn||i.einvoice?.mode==='sandbox'&&i.einvoice?.irn)return 'sandbox';
 return 'blank';
}
function dmEStatusLabel(i){return {live:'E-invoiced',cancelled:'Cancelled',sandbox:'Sandbox only',blank:''}[dmEStatus(i)];}
function dmInvRows(){
 dmInvoiceContext();
 const q=dmInvQuery.trim().toLowerCase();
 return DB.invoices.filter(i=>(!invoiceDateFilter.start||i.date>=invoiceDateFilter.start)&&(!invoiceDateFilter.end||i.date<=invoiceDateFilter.end)&&(!dmInvStatus.size||dmInvStatus.has(dmEStatus(i)))&&(!dmInvMode.size||dmInvMode.has(dmInvoicePaymentValue(i)))&&(!q||[i.invoiceNumber,i.guestName,i.roomNumber,i.guestGSTIN,i.date,i.paymentMode,i.einvoice?.irn].join(' ').toLowerCase().includes(q))).slice().reverse();
}
getFilteredInvoicesForDisplay=dmInvRows;
function dmInvoiceCurrentPage(){const rows=dmInvRows();dmInvPage=Math.min(dmInvPage,Math.max(0,Math.ceil(rows.length/dmInvSize)-1));return rows.slice(dmInvPage*dmInvSize,(dmInvPage+1)*dmInvSize);}
function dmRenderInvoiceRegister(){
 const body=byId('invoiceTableBody');if(!body)return;
 if(!can('billing','view')){body.innerHTML='';return;}
 const rows=dmInvRows(),page=dmInvoiceCurrentPage(),ids=new Set(rows.map(i=>i.id));
 dmInvoiceFilterIndicators();if(byId('dmInvClear'))byId('dmInvClear').hidden=!(invoiceDateFilter.start||invoiceDateFilter.end||dmInvQuery.trim()||dmInvStatus.size||dmInvMode.size);for(const id of dmInvSelected)if(!ids.has(id))dmInvSelected.delete(id);
 body.innerHTML=page.map(i=>{
  const status=dmEStatus(i),label=dmEStatusLabel(i);
  return '<tr><td><input aria-label="Select '+safeText(i.invoiceNumber)+'" type="checkbox" '+(dmInvSelected.has(i.id)?'checked':'')+' onchange="dmInvoiceSelect('+Number(i.id)+',this.checked)"></td><td><button class="btn btn-link dm-invoice-link" onclick="dmOpenInvoice('+Number(i.id)+')">'+safeText(i.invoiceNumber)+'</button></td><td>'+safeText(i.guestName)+'</td><td>'+safeText(i.date)+'</td><td>'+safeText(i.paymentMode||'—')+'</td><td class="text-end dm-amount">'+inr(i.total)+'</td><td>'+(label?'<span class="dm-e-status '+status+'"><i class="bi '+(status==='live'?'bi-check-circle-fill':status==='cancelled'?'bi-x-circle':'bi-flask')+'"></i> '+label+'</span>':'')+'</td><td><div class="d-flex gap-2"><button class="btn btn-sm btn-outline-secondary" title="Download tax invoice" aria-label="Download invoice" onclick="printInvoice('+Number(i.id)+')"><i class="bi bi-file-earmark-pdf"></i></button><button class="btn btn-sm btn-outline-secondary" title="Invoice actions" aria-label="Invoice actions" onclick="dmInvoiceActions(this,'+Number(i.id)+')"><i class="bi bi-three-dots-vertical"></i></button></div></td></tr>';
 }).join('')||'<tr><td colspan="8" class="text-center text-muted py-4">No invoices for this range.</td></tr>';
 const all=byId('dmInvAll');all.checked=page.length>0&&page.every(i=>dmInvSelected.has(i.id));all.indeterminate=page.some(i=>dmInvSelected.has(i.id))&&!all.checked;all.disabled=!page.length;
 byId('dmInvSelection').innerHTML=dmInvSelected.size?'<span>'+dmInvSelected.size+' selected</span><button class="btn btn-sm btn-outline-primary" onclick="dmExportInvoiceRegister(true)">Export selected</button><button id="dmBulkInvoiceDownload" class="btn btn-sm btn-primary" onclick="dmBulkDownloadInvoices()"><i class="bi bi-download"></i> Download invoices</button><button class="btn btn-sm btn-link" onclick="dmInvSelected.clear();dmRenderInvoiceRegister()">Clear</button>':'';
 byId('dmInvFooter').innerHTML='<label>Rows per page <select onchange="dmInvSize=+this.value;dmInvPage=0;dmRenderInvoiceRegister()">'+[10,25,50,100].map(n=>'<option '+(n===dmInvSize?'selected':'')+'>'+n+'</option>').join('')+'</select></label><div>'+(rows.length?dmInvPage*dmInvSize+1:0)+'–'+Math.min(rows.length,(dmInvPage+1)*dmInvSize)+' of '+rows.length+' <button class="btn btn-sm" aria-label="Previous page" '+(!dmInvPage?'disabled':'')+' onclick="dmInvPage--;dmRenderInvoiceRegister()">‹</button><button class="btn btn-sm" aria-label="Next page" '+((dmInvPage+1)*dmInvSize>=rows.length?'disabled':'')+' onclick="dmInvPage++;dmRenderInvoiceRegister()">›</button></div>';
}
function dmInvoiceSelect(id,v){v?dmInvSelected.add(id):dmInvSelected.delete(id);dmRenderInvoiceRegister();}
function dmInvoiceSelectPage(v){dmInvoiceCurrentPage().forEach(i=>v?dmInvSelected.add(i.id):dmInvSelected.delete(i.id));dmRenderInvoiceRegister();}
function dmInvoiceQuery(v){dmInvQuery=v;dmInvPage=0;dmInvSelected.clear();dmRenderInvoiceRegister();}
function dmApplyInvoiceFilters(){
 const from=byId('inv_filter_start').value,to=byId('inv_filter_end').value;
 if(from&&to&&from>to)return showToast('From date cannot be later than To date.',true);
 invoiceDateFilter.start=from;invoiceDateFilter.end=to;dmInvPage=0;dmInvSelected.clear();dmRenderInvoiceRegister();
}
function dmClearInvoiceFilters(){for(const id of ['inv_filter_start','inv_filter_end','dmInvSearch'])byId(id).value='';dmInvQuery='';dmInvMode.clear();dmInvStatus.clear();dmInvoiceCloseFilter();dmApplyInvoiceFilters();}
clearInvoiceFilter=dmClearInvoiceFilters;
function dmExportInvoiceRegister(selected=false){
 if(!can('billing','view'))return;const rows=dmInvRows().filter(i=>!selected||dmInvSelected.has(i.id));
 if(!rows.length)return showToast('No invoices to export.',true);
 const headers=['Invoice','Guest','Date','Payment Mode','Taxable','CGST','SGST','IGST','Total','GSTIN','E-invoice status','IRN'];
 const data=rows.map(i=>[i.invoiceNumber,i.guestName,i.date,i.paymentMode,i.taxable,i.cgst,i.sgst,i.igst,i.total,i.guestGSTIN||'',dmEStatusLabel(i),dmEStatus(i)==='live'?i.einvoice.irn:''].map(v=>typeof v==='string'&&/^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v));
 exportCSV('Tax_Invoices',headers,data);
}
exportInvoicesCSV=()=>dmExportInvoiceRegister(false);
function dmInvoiceActions(button,id){
 const i=DB.invoices.find(x=>x.id===id);if(!i||!can('billing','view'))return;
 const items=[['View tax invoice',()=>dmOpenInvoice(id)],['Download PDF',()=>printInvoice(id)]];
 if(!['live','cancelled'].includes(dmEStatus(i))&&(can('billing','create')||can('billing','edit')))items.push(['Generate e-invoice',()=>rcGenerateIRP(id)]);
 if(dmInvoiceDue(i)&&can('paymentStatus','edit'))items.push(['Record payment',()=>dmInvoicePayment(id)]);
 bookingPopup(button,items);
}
function dmOpenInvoice(id){if(!can('billing','view')||!DB.invoices.some(i=>i.id===id))return;dmViewInvoice(id);dmShowBillingDetail();}
dmRenderBillingList=function(){
 const target=byId('dmBillingRows');if(!target)return;
 if(!can('billing','view')){target.innerHTML='';return;}
 const pending=dmPendingBills(),q=(byId('dmBillingSearch').value||'').toLowerCase();
 const rows=pending.map(b=>({b,g:DB.guests.find(g=>g.id===b.guestId),r:DB.rooms.find(r=>r.id===b.roomId)})).filter(({b,g,r})=>[b.id,g?.name,g?.mobile,r?.number,b.checkOut].join(' ').toLowerCase().includes(q));
 target.innerHTML=rows.map(({b,g,r})=>'<button class="dm-bill-entry '+(dmBillMode==='pending'&&dmBillSelected===b.id?'active':'')+'" onclick="openBillingFor('+Number(b.id)+')" '+(!can('billing','create')?'disabled':'')+'><div><strong>'+safeText(g?.name||'Guest')+'</strong><small>Room '+safeText(r?.number||'—')+' · '+safeText(b.checkOut)+'</small></div><i class="bi bi-chevron-right"></i></button>').join('')||'<div class="text-muted small px-3 py-3">No pending checkouts.</div>';
 byId('dmBillingCount').textContent=pending.length;
};
renderBillingQueue=dmRenderBillingList;renderInvoiceList=dmRenderInvoiceRegister;
const dmV7ViewInvoice=dmViewInvoice;
dmViewInvoice=function(id){dmV7ViewInvoice(id);dmRenderInvoiceRegister();};

/* Restaurant GST configuration by premises and financial year.
   New restaurant service uses 5% (ordinary) / 18% (specified).
   No automatic classification by today's room tariff. No tax changes to issued invoices. */
function dmFoodFY(date=new Date()){
 let d=date instanceof Date?date:new Date(date);if(!Number.isFinite(d.getTime()))return '';
 const parts=new Intl.DateTimeFormat('en-GB',{year:'numeric',month:'numeric',timeZone:'Asia/Kolkata'}).formatToParts(d),year=+parts.find(p=>p.type==='year').value,month=+parts.find(p=>p.type==='month').value,first=month>=4?year:year-1;
 return first+'-'+String(first+1).slice(-2);
}
function dmFoodRate(date=new Date()){
 const fy=dmFoodFY(date),setting=DB.settings?.restaurantGST?.[fy];
 if(+fy.slice(0,4)<2025||!setting||!['ordinary','specified'].includes(setting.classification))return null;
 return setting.classification==='specified'?18:5;
}
function dmCanFoodTax(){return currentUser?.role==='Owner';}
function dmFoodTaxNotice(){return '';}
function dmRequireFoodRate(){if(dmFoodRate()!==null)return true;showToast('Ask the hotel owner to confirm this financial year’s restaurant GST in Administration → F&B GST settings.',true);return false;}
function dmStoreFoodTax(fy,type){
 if(!dmCanFoodTax()||!/^20\d\d-\d\d$/.test(fy)||+fy.slice(0,4)<2025||String(+fy.slice(0,4)+1).slice(-2)!==fy.slice(-2)||!['ordinary','specified'].includes(type))return false;
 const old=DB.settings.restaurantGST,settings={...(old||{})};settings[fy]={classification:type,confirmedBy:currentUser.username,confirmedAt:new Date().toISOString()};
 DB.settings.restaurantGST=settings;if(!fbPersist()){DB.settings.restaurantGST=old;return false;}
 dmRefreshFoodTax();return true;
}
async function dmFoodTaxQuick(){
 if(!dmCanFoodTax())return;const fy=dmFoodFY(),choice=(await dmReviewPrompt('Confirm restaurant GST for FY '+fy+' (not the current room tariff).\n1 = Ordinary premises: 5% without ITC\n2 = Specified premises: 18% with ITC\nSelect based on previous FY accommodation value or valid opt-in declaration.',dmFoodRate()===18?'2':'1'));
 if(choice===null)return;if(!['1','2'].includes(choice.trim()))return showToast('Enter 1 or 2.',true);
 if(!(await dmReviewConfirm('Confirm '+(choice.trim()==='1'?'ordinary premises / 5%':'specified premises / 18%')+' for '+fy+'? Applies to new restaurant orders; existing posted orders are not changed.')))return;
 if(dmStoreFoodTax(fy,choice.trim()==='1'?'ordinary':'specified'))showToast('Restaurant GST saved.');
}
function dmRefreshFoodTax(){
 const rate=dmFoodRate(),value=rate===null?'':rate;
 if(byId('fbm_tax'))byId('fbm_tax').value=value;
 document.querySelectorAll('.dm-food-rate').forEach(n=>n.value=value);
 document.querySelectorAll('.dm-food-tax-note').forEach(n=>{const span=n.querySelector('span');if(span)span.innerHTML=(rate===null?'Restaurant GST for FY '+dmFoodFY()+' is not confirmed.':'Restaurant GST: '+rate+'% · FY '+dmFoodFY()+' · automatically applied')+' <small>For food & non-alcoholic drinks supplied as restaurant service.</small>';});
 if(byId('fbLines'))fbDrawLines();
 if(byId('page-fnb')?.classList.contains('active'))fbRender();
}
function dmFoodTaxSettings(){
 if(!dmCanFoodTax())return showToast('Owner access required.',true);
 try{bootstrap.Modal.getInstance(byId('adminModal'))?.hide();}catch(e){}
 const fy=dmFoodFY(),current=DB.settings.restaurantGST?.[fy]?.classification||'';
 rcDialog('dmRecoDetail','F&B GST settings',DB.settings.legalName||'Current organisation',
 '<label class="dm-v7-label">Financial year <input id="dmFoodFYInput" class="form-control" value="'+fy+'" maxlength="7" onchange="dmLoadFoodFY()"></label><label class="dm-v7-label">Restaurant premises classification <span class="required-star">*</span><select id="dmFoodClassification" class="form-select"><option value="">Select confirmed classification</option><option value="ordinary" '+(current==='ordinary'?'selected':'')+'>Ordinary premises · 5% without ITC</option><option value="specified" '+(current==='specified'?'selected':'')+'>Specified premises · 18% with ITC</option></select></label><div class="dm-reco-note">From 1 April 2025: specified premises include hotels where any accommodation unit was supplied above ₹7,500 per day in the preceding financial year, or where the required opt-in declaration was filed. Confirm your property’s status each year. Only restaurant-service food and non-alcoholic drinks belong in this workflow. Alcohol and separately classified goods need separate tax review.</div><div class="dm-reco-note">Notification 05/2025–Central Tax (Rate), dated 16 January 2025. Existing issued invoices and KOT values are not changed automatically.</div><label class="d-flex gap-2"><input id="dmFoodConfirm" type="checkbox"> I have verified the classification for the selected financial year.</label>',
 rcButton('Cancel',"rcEl('dmRecoDetail').close()")+rcButton('Save GST setting','dmSaveFoodConfig()',true));
}
function dmLoadFoodFY(){const fy=byId('dmFoodFYInput').value;byId('dmFoodClassification').value=DB.settings.restaurantGST?.[fy]?.classification||'';byId('dmFoodConfirm').checked=false;}
function dmSaveFoodConfig(){
 if(!dmCanFoodTax())return;
 if(!byId('dmFoodConfirm').checked)return showToast('Confirm the premises classification.',true);
 if(dmStoreFoodTax(byId('dmFoodFYInput').value.trim(),byId('dmFoodClassification').value)){rcEl('dmRecoDetail').close();showToast('Restaurant GST configuration saved.');}else showToast('Enter a valid financial year and classification.',true);
}
/* Verify old unbilled restaurant orders before generating tax invoices.
   Explicit correction is limited to unbilled served orders and logged. */
function dmFoodReview(id){
 const orders=fbData().orders.filter(o=>o.bookingId===id&&o.status==='served');
 const mismatches=[];
 for(const o of orders){const expected=dmFoodRate(o.time);for(const l of o.lines||[]){if(expected===null||l.taxClass!=='restaurant'||Number(l.tax)!==expected||Math.abs(Number(l.gst)-fbRound(Number(l.amount)*expected/100))>.009)mismatches.push({o,l,expected});}}
 return mismatches;
}
const dmV7BillingFor=openBillingFor;
openBillingFor=function(id){
 dmV7BillingFor(id);
 if(currentBookingIdForBilling!==id||!byId('billBreakdown'))return;
 const issues=dmFoodReview(id);
 if(issues.length){const box=document.createElement('div');box.className='dm-food-tax-review';box.innerHTML='<strong><i class="bi bi-exclamation-circle"></i> Review food GST</strong><div>'+issues.length+' served item(s) have an unverified tax classification or a GST difference. Review before issuing an invoice.</div>'+(dmCanFoodTax()?'<button type="button" class="btn btn-sm btn-outline-primary" onclick="dmFixUnbilledFood('+Number(id)+')">Review and confirm GST</button>':'');byId('billingPanel').prepend(box);}
};
async function dmFixUnbilledFood(id){
 if(!dmCanFoodTax()||DB.invoices.some(i=>i.bookingId===id)||fbBooking(id)?.status!=='checked_out')return;
 const issues=dmFoodReview(id);if(!issues.length)return;
 if(issues.some(x=>x.expected===null))return showToast('Confirm the restaurant GST setting for each order’s financial year in Administration first.',true);
 const oldTax=fbRound(issues.reduce((sum,x)=>sum+Number(x.l.gst||0),0)),newTax=fbRound(issues.reduce((sum,x)=>sum+fbRound(Number(x.l.amount)*x.expected/100),0));
 if(!(await dmReviewConfirm('Confirm all '+issues.length+' items are restaurant-service food or non-alcoholic drinks and correct unbilled GST from '+inr(oldTax)+' to '+inr(newTax)+'? Existing invoices will not change.')))return;
 const originals=issues.map(x=>({...x.l})),orders=[...new Set(issues.map(x=>x.o))],oldHistory=orders.map(o=>(o.history||[]).slice());
 issues.forEach(x=>{x.l.tax=x.expected;x.l.gst=fbRound(Number(x.l.amount)*x.expected/100);x.l.taxClass='restaurant';x.l.taxFY=dmFoodFY(x.o.time);});
 orders.forEach((o,n)=>{o.history=[...oldHistory[n],{status:'GST reviewed before billing',time:new Date().toISOString(),by:currentUser.username}];});
 if(!fbPersist()){issues.forEach((x,n)=>{Object.keys(x.l).forEach(k=>delete x.l[k]);Object.assign(x.l,originals[n]);});orders.forEach((o,n)=>o.history=oldHistory[n]);return;}
 openBillingFor(id);showToast('Food GST corrected and review recorded.');
}
const dmV7GenerateInvoice=generateInvoice;
generateInvoice=function(id,nights,rate){if(dmFoodReview(id).length)return showToast('Review unbilled F&B GST before generating the tax invoice.',true);return dmV7GenerateInvoice(id,nights,rate);};

/* Unit master: scoped to the current hotel's F&B data, with stable historical KOTs. */
const dmDefaultUnits=['pcs','plate','bowl','cup','glass','bottle','serving','kg','g','L','ml'];
const dmUnitKey=s=>String(s||'').trim().toLowerCase();
function dmUnits(){
 const d=fbData();if(!Array.isArray(d.units))d.units=dmDefaultUnits.slice();
 const units=[...d.units,...d.menu.map(m=>m.unit)].filter(Boolean);
 return units.filter((u,i)=>units.findIndex(v=>dmUnitKey(v)===dmUnitKey(u))===i);
}
function dmUnitOptions(selected){return '<option value="">Select unit</option>'+dmUnits().map(u=>'<option value="'+safeText(u)+'" '+(dmUnitKey(u)===dmUnitKey(selected)?'selected':'')+'>'+safeText(u)+'</option>').join('');}
function dmRefreshUnits(oldName='',nextName=''){
 for(const el of document.querySelectorAll('#fbm_unit,.dm-unit-select')){const selected=dmUnitKey(el.value)===dmUnitKey(oldName)?nextName:el.value;el.innerHTML=dmUnitOptions(selected);}
 if(byId('page-fnb')?.classList.contains('active'))fbRender();
}
function dmUnitPopup(button){const items=[];if(can('fnb','create'))items.push(['Add unit',()=>dmUnitAdd(button)]);if(can('fnb','edit'))items.push(['Edit unit',()=>dmUnitEdit(false,button)],['Delete unit',()=>dmUnitEdit(true,button)]);if(items.length)bookingPopup(button,items);}
async function dmUnitAdd(button){
 if(!can('fnb','create'))return;const name=(await dmReviewPrompt('Enter a new unit (for example: portion)'))?.trim();if(!name)return;
 const all=dmUnits();if(name.length>24||all.some(u=>dmUnitKey(u)===dmUnitKey(name)))return showToast('Enter a unique unit of up to 24 characters.',true);
 const d=fbData(),old=d.units;d.units=[...all,name];if(!fbPersist()){d.units=old;return;}dmRefreshUnits();const select=button?.parentElement?.querySelector('select');if(select)select.value=name;showToast('Unit added.');
}
async function dmUnitEdit(remove,button){
 if(!can('fnb','edit'))return;
 const all=dmUnits(),selected=button?.parentElement?.querySelector('select')?.value||'',input=(await dmReviewPrompt((remove?'Delete':'Edit')+' which unit?\n'+all.join(', '),selected))?.trim(),name=all.find(u=>dmUnitKey(u)===dmUnitKey(input));
 if(!name)return;const d=fbData(),used=d.menu.filter(m=>dmUnitKey(m.unit)===dmUnitKey(name));
 if(remove&&used.length)return showToast('Move menu items using this unit to a different unit before deletion.',true);
 const next=remove?'':(await dmReviewPrompt('Rename '+name,name))?.trim();if(!remove&&(!next||next.length>24||all.some(u=>u!==name&&dmUnitKey(u)===dmUnitKey(next))))return showToast('Enter a unique unit name (up to 24 characters).',true);
 if(remove&&!(await dmReviewConfirm('Delete unit '+name+'?')))return;
 const old=d.units;d.units=all.filter(u=>u!==name);if(next)d.units.push(next);used.forEach(m=>m.unit=next);
 if(!fbPersist()){d.units=old;used.forEach(m=>m.unit=name);return;}dmRefreshUnits(name,next);showToast(remove?'Unit deleted.':'Unit updated.');
}
const dmV7Perms=applyPermissionsToUI;
applyPermissionsToUI=function(){dmV7Perms();toggleEl('dmFoodTaxBtn',dmCanFoodTax());};

/* Reconciliation source drawer — readable separated sections, full-width upload cards. */
function rcSetup(){
 if(!rcCan('run'))return;try{rcValidateScope();}catch(e){return showToast(e.message,true);}
 const s=rcState(),c=RC_MODES[rcMode];
 const scope='<div class="dm-reco-orgline"><span>Organisation</span><strong>'+rcEsc(DB.settings.legalName||'Current organisation')+'</strong></div><label class="dm-v7-label">'+(rcMode==='bank'?'Bank account':'GSTIN')+'<div class="dm-reco-scope-value">'+rcEsc(rcMode==='bank'?s.account:s.gstin)+'<button class="btn btn-sm btn-link" onclick="rcEl(\'dmRecoSetup\').close()">Change</button></div></label><div class="dm-reco-period"><span>Return / transaction period</span><div><i class="bi bi-calendar3"></i> '+rcEsc(s.from)+' — '+rcEsc(s.to)+'</div></div>';
 function source(side){
  const left=side==='left',src=s[side],internal=!left||rcMode==='sales',title=c[side],dis=!rcCan('upload');
  const fetchButton=left&&rcMode!=='bank'?'<button '+(dis?'disabled':'')+' class="dm-reco-outline" onclick="rcFetchPortal()"><i class="bi bi-cloud-download"></i> Fetch '+(rcMode==='gst'?'GSTR-2B':'e-invoices')+' from portal</button>':'';
  const localButton=internal?'<button '+(dis?'disabled':'')+' class="dm-reco-outline" onclick="rcInternal(\''+side+'\')"><i class="bi bi-database"></i> '+(left?'Fetch Dashmize e-invoices':'Load '+title+' from Dashmize')+'</button>':'';
  return '<section class="dm-reco-upload-section"><div class="dm-reco-source-label"><h6>'+rcEsc(title)+'</h6><button class="btn btn-sm btn-link" onclick="rcTemplate(\''+side+'\')">Template</button></div>'+fetchButton+localButton+
   (src?'<div class="dm-reco-loaded"><i class="bi bi-file-earmark-check"></i><div><strong>'+rcEsc(src.name)+'</strong><small>'+src.rows.length+' records · Ready'+(src.warning?' · '+rcEsc(src.warning):'')+'</small></div><button '+(dis?'disabled':'')+' aria-label="Remove source" class="btn btn-sm" onclick="rcRemoveSource(\''+side+'\')"><i class="bi bi-trash"></i></button></div>':'')+
   '<button '+(dis?'disabled':'')+' class="dm-reco-upload-card" onclick="rcEl(\'rc-file-'+side+'\').click()"><i class="bi bi-cloud-arrow-up"></i><strong>'+ (src?'Replace ':'Upload ')+rcEsc(title)+'</strong><small>CSV, Excel (.xlsx) or JSON</small></button><input hidden type="file" id="rc-file-'+side+'" accept=".csv,.tsv,.xlsx,.json" onchange="rcUpload(\''+side+'\',this.files[0])"></section>';
 }
 rcDialog('dmRecoSetup',c.title,'',scope+'<div class="dm-reco-input-card">'+source('left')+source('right')+'</div><details class="dm-reco-advanced"><summary>Matching settings</summary><div class="dm-reco-fields"><label>Amount tolerance (₹)<input id="rcTolerance" type="number" min="0" max="100" step=".01" class="form-control" value="'+s.tol+'"></label><label>Suggested match date window (days)<input id="rcDays" type="number" min="0" max="30" class="form-control" value="'+s.days+'"></label></div></details><p class="dm-reco-policy">Exact matches compare document keys and values. Suggested matches require review.</p>',
 '<small class="text-muted">'+(s.left&&s.right?'Both sources ready':'Load both sources to continue')+'</small>'+rcButton('<i class="bi bi-play"></i> Run Reconciliation','rcRun()',true,!s.left||!s.right));
}
