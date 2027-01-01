/* Shared data-cell focus and billing workspaces. No cell edits or financial writes
   are triggered by focus; invoices use the existing authenticated server command. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const selector='#appShell :is(.dm-register-scroll,.fb-table,.dm-tax-table,.booking-file-table,.dm-police-table,.dm-ops-table-wrap,.exp-register,.guest-table-wrap,.booking-table-wrap) table,#appShell :is(#page-guests,#page-bookings) table,#appShell #roomGrid table,#v2Modal :is(.dm-register-scroll,.booking-file-table,.dm-ops-table-wrap,.fb-table,.table-responsive) table,#userAccessModal table';
const control='button,a,input,select,textarea,label,[contenteditable=true],[role=button]';
let selected=null;
const scrollContainers=new WeakSet();
const scrollSelector='.dm-register-scroll,.fb-table,.dm-tax-table,.booking-file-table,.dm-police-table,.dm-ops-table-wrap,.exp-register,.guest-table-wrap,.booking-table-wrap,.table-responsive,#page-guests>.panel,#page-bookings>.panel,.dm-table-scroll';
function enableGridScroll(table){
 const scroller=table.closest?.(scrollSelector);
 if(!scroller||scrollContainers.has(scroller))return;
 scrollContainers.add(scroller);scroller.classList.add('dm-grid-scroll');
 if(!scroller.hasAttribute('tabindex'))scroller.tabIndex=0;
 if(!scroller.hasAttribute('role'))scroller.setAttribute('role','region');
 if(!scroller.hasAttribute('aria-label'))scroller.setAttribute('aria-label','Data grid. Use arrow keys or Shift and mouse wheel to scroll horizontally.');
 scroller.addEventListener('wheel',e=>{
  if(!e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||scroller.scrollWidth<=scroller.clientWidth)return;
  if(e.target.closest?.('input,select,textarea'))return;
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?scroller.clientWidth:1);
  const before=scroller.scrollLeft;scroller.scrollLeft+=delta;
  if(scroller.scrollLeft!==before)e.preventDefault();
 },{passive:false});
 scroller.addEventListener('keydown',e=>{
  if(e.target!==scroller)return;
  if(['ArrowDown','ArrowUp','>','<'].includes(e.key)){const body=table.tBodies[0],rows=body?.rows;if(!rows?.length||table.classList.contains('dm-grid-is-empty'))return;const row=(e.key==='ArrowUp'||e.key==='<')?rows[rows.length-1]:rows[0];const c=[...row.cells].find(x=>x.colSpan===1&&!x.matches('.dm-grid-gutter,.dm-grid-select,.dm-grid-action-cell,.dm-grid-actions'));if(c){e.preventDefault();focusCell(c,true);}return;}
  if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
  const before=scroller.scrollLeft;scroller.scrollLeft+=(e.key==='ArrowRight'?1:-1)*Math.max(100,Math.round(scroller.clientWidth*.4));
  if(scroller.scrollLeft!==before)e.preventDefault();
 });
}
function enhance(table){
 if(!table?.matches(selector)||!table.tHead||!table.tBodies.length)return;
 table.classList.add('dm-interactive-grid');enableGridScroll(table);
 const header=table.tHead.rows[0];if(!header)return;
 const empty=table.tBodies[0].rows.length===1&&table.tBodies[0].rows[0].cells.length===1&&/^No (records|bookings|invoices|guests|orders|transactions|items|rooms|vendors|uploads|matching|expenses|results)/i.test(table.tBodies[0].rows[0].textContent.trim());
 if(empty)table.classList.add('dm-grid-is-empty');else table.classList.remove('dm-grid-is-empty');if(empty)table.tBodies[0].rows[0].cells[0].classList.add('dm-empty-grid');
 const gutter=header.cells[0]?.querySelector('input[type=checkbox]');
 const numeric=Array.from(header.cells).map(c=>/^(?:amount(?: due| \(excl\. GST\)| \(incl\. GST\))?|balance|net balance|total|net invoice total|gross|gross amount|gross revenue|net|net amount|net taxable|taxable|taxable amount|taxable value|taxable revenue|debit|credit|paid|outstanding|unit cost|unit price|price|rate|nightly rate|cost|value|invoice value|cgst(?: amount| %)?|sgst(?: amount| %)?|igst(?: amount| %)?|gst(?: amount| %)?|total gst|discount|quantity|qty|on hand|reorder level|received|documents)(?:\s*\(₹\))?$/i.test(c.textContent.trim()));
 const last=header.cells.length-1,actions=/^actions?$/i.test(header.cells[last]?.textContent.trim()||'');
 const pinActions=actions;
 const pinId=gutter && /^(Booking ID|KOT No\.?)$/i.test(header.cells[1]?.textContent.trim());
 for(const row of table.rows){
  if(row.cells.length!==header.cells.length)continue;
  if(gutter)row.cells[0].classList.add('dm-grid-gutter');
  if(pinId)row.cells[1].classList.add('dm-pin-id');
  if(actions){const c=row.cells[last];c.classList.add('dm-grid-action-cell');if(pinActions)c.classList.add('dm-grid-pin-action');else c.classList.remove('dm-grid-pin-action');}
  numeric.forEach((isNumber,i)=>{if(isNumber)row.cells[i].classList.add('dm-grid-numeric');});
 }
}
function focusCell(cell,scroll=false){
 if(!cell||cell.colSpan!==1||cell.classList.contains('dm-grid-gutter')||cell.classList.contains('dm-grid-pin-action')||cell.classList.contains('dm-grid-action-cell')||cell.classList.contains('dm-grid-actions'))return;
 if(selected&&selected!==cell){selected.classList.remove('dm-cell-active');selected.removeAttribute('tabindex');}
 selected=cell;cell.classList.add('dm-cell-active');cell.tabIndex=-1;cell.focus({preventScroll:true});
 if(scroll)cell.scrollIntoView({block:'nearest',inline:'nearest'});
}
document.addEventListener('click',ev=>{
 const cell=ev.target.closest?.('td');if(!cell||ev.target.closest(control)||!cell.closest('table')?.matches(selector))return;
 if(window.getSelection()?.toString())return;
 enhance(cell.closest('table'));focusCell(cell);
});
document.addEventListener('keydown',ev=>{
 const cell=ev.target.closest?.('td.dm-cell-active');if(!cell||ev.target!==cell)return;
 if(ev.key==='Escape'){ev.preventDefault();cell.classList.remove('dm-cell-active');cell.removeAttribute('tabindex');selected=null;cell.closest('.dm-grid-scroll')?.focus({preventScroll:true});return;}
 const row=cell.parentElement,rows=[...cell.closest('tbody').rows],r=rows.indexOf(row),c=cell.cellIndex;
 let next;switch(ev.key){case 'ArrowLeft':next=row.cells[c-1];break;case 'ArrowRight':next=row.cells[c+1];break;case '<':case 'ArrowUp':next=rows[r-1]?.cells[c];break;case '>':case 'ArrowDown':next=rows[r+1]?.cells[c];break;default:return;}
 if(next&&!next.classList.contains('dm-grid-gutter')&&!next.classList.contains('dm-grid-pin-action')&&!next.classList.contains('dm-grid-action-cell')&&!next.classList.contains('dm-grid-actions')){ev.preventDefault();focusCell(next,true);}
});
let pendingTables=new Set(),scheduled=false;
function schedule(table){if(!table?.matches?.(selector))return;pendingTables.add(table);if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;for(const t of pendingTables)if(t.isConnected)enhance(t);pendingTables.clear();});}
const observer=new MutationObserver(records=>{for(const rec of records){if(rec.target.nodeType===1)schedule(rec.target.closest('table'));for(const node of rec.addedNodes)if(node.nodeType===1){if(node.matches('table'))schedule(node);node.querySelectorAll('table').forEach(schedule);}}});
document.querySelectorAll(selector).forEach(enhance);observer.observe(document.body,{subtree:true,childList:true});
window.dmEnhanceRegister=(root)=>{enhance(root.querySelector('table'));};
const guestMenu=$('guestColumns');if(guestMenu){guestHiddenColumns.clear();guestApplyColumns();guestMenu.closest('.dropdown')?.remove();}

// Separate pending stays from issued invoices without changing checkout semantics.
let billingTab='pending',billingOrg='',bulkBusy=false,quoteSeq=0;
const home=$('dmBillingHome'),pending=home?.querySelector('.dm-pending-card'),invoices=home?.querySelector('.dm-tax-register');
let pendingRoot;
if(home&&pending&&invoices){
 const tabs=document.createElement('div');tabs.className='dmv-tabs dm-billing-tabs';tabs.setAttribute('role','tablist');tabs.innerHTML='<button type="button" role="tab" data-billing-tab="pending">Pending Checkouts <span class="dm-billing-count"></span></button><button type="button" role="tab" data-billing-tab="invoices">Invoices</button>';
 home.prepend(tabs);
 pendingRoot=document.createElement('section');pendingRoot.className='dm-billing-register';pending.replaceWith(pendingRoot);
 function switchTab(tab){
  billingTab=tab;pendingRoot.hidden=tab!=='pending';invoices.hidden=tab!=='invoices';
  for(const b of tabs.querySelectorAll('button')){const active=b.dataset.billingTab===tab;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));}
  if(tab==='pending')dmRenderBillingList();else{++quoteSeq;dmRenderInvoiceRegister();}
 }
 tabs.querySelectorAll('button').forEach(b=>b.onclick=()=>{if(!bulkBusy)switchTab(b.dataset.billingTab);});
 const money=v=>v==null?'—':inr(Number(v)/100);
 async function quotes(hotel,ids){
  if(!ids.length)return [];
  return await window.dmCoreQuery('dm_pending_invoice_quotes',{p_hotel:hotel,p_booking_ids:ids});
 }
 async function loadPage(page,root){
  root.querySelectorAll('[data-pending-booking]').forEach(b=>b.onclick=()=>openBillingFor(Number(b.dataset.pendingBooking)));
  const seq=++quoteSeq,hotel=DB_KEY;const ids=page.map(r=>r.id);
  if(!ids.length||billingTab!=='pending'||!can('billing','view'))return;
  try{
   const values=await quotes(hotel,ids);
   if(seq!==quoteSeq||hotel!==DB_KEY||billingTab!=='pending')return;
   for(const v of values){const el=root.querySelector('[data-quote-id="'+Number(v.id)+'"]');if(el){el.textContent=v.validation||v.outstanding==null?'Review':money(v.outstanding);el.title=v.validation||'Balance due, from server invoice quote';}}
  }catch{if(seq===quoteSeq&&hotel===DB_KEY)root.querySelectorAll('[data-quote-id]').forEach(el=>{el.textContent='Unavailable';el.title='Open the individual bill to retry.';});}
 }
 async function issue(rows,button){
  if(bulkBusy||!can('billing','create')||!rows.length)return;
  const hotel=DB_KEY;bulkBusy=true;
  try{
   const values=[];
   for(let i=0;i<rows.length;i+=500){if(hotel!==DB_KEY)return;values.push(...await quotes(hotel,rows.slice(i,i+500).map(r=>r.id)));}
   if(hotel!==DB_KEY)return;
   const allowed=values.filter(r=>!r.validation&&r.total!=null&&r.outstanding!=null);
   if(allowed.length!==rows.length){showToast((rows.length-allowed.length)+' selected stay(s) require individual review. No invoices issued.',true);return;}
   const total=allowed.reduce((sum,r)=>sum+Number(r.total),0),balance=allowed.reduce((sum,r)=>sum+Number(r.outstanding),0);
   if(!await dmReviewConfirm('Generate '+allowed.length+' invoices with no additional discounts?\nInvoice total: '+money(total)+'\nBalance due: '+money(balance)+'\nNo payment will be recorded.'))return;
   let done=0,failed=0,uncertain=false;
   for(const row of allowed){
    if(hotel!==DB_KEY||!can('billing','create'))break;
    if(button.isConnected)button.innerHTML='<span class="spinner-border spinner-border-sm me-1"></span> '+done+' / '+allowed.length+' generated';
    try{await window.dmCoreCommand('invoice.issue',{bookingId:Number(row.id),discountPaise:0},hotel);done++;}
    catch(e){failed++;if(!e.userSafe){uncertain=true;break;}}
   }
   if(hotel!==DB_KEY)return;
   window.dmCoreView(()=>{dmvRegState.get('pending-checkouts')?.selected.clear();dmRenderBillingList();dmRenderInvoiceRegister();});
   showToast(done+' invoice'+(done===1?'':'s')+' generated. '+(allowed.length-done)+' not confirmed.'+(uncertain?' Refresh before retrying.':''),!!failed||done!==allowed.length);
  }catch(e){showToast(e.message||'Unable to verify selected stays.',true);}
  finally{bulkBusy=false;}
 }
 dmRenderBillingList=function(){
  if(!can('billing','view')){pendingRoot.replaceChildren();return;}
  if(billingOrg!==DB_KEY){billingOrg=DB_KEY;billingTab='pending';}
  const all=dmPendingBills();
  tabs.querySelector('.dm-billing-count').textContent=all.length?' ('+all.length+')':'';
  pendingRoot.hidden=billingTab!=='pending';invoices.hidden=billingTab!=='invoices';
  tabs.querySelectorAll('button').forEach(b=>{const active=b.dataset.billingTab===billingTab;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));});
  if(billingTab!=='pending')return;
  const rows=all.map(b=>({id:Number(b.id),reference:dmBookingReference(b),guest:DB.guests.find(g=>g.id===b.guestId)?.name||'—',room:DB.rooms.find(r=>r.id===b.roomId)?.number||'—',departure:b.checkOut,arrival:b.checkIn}));
  dmvRegister(pendingRoot,{key:'pending-checkouts',rows,columns:[{key:'reference',label:'Booking ID',html:r=>'<button type="button" class="dm-record-link" data-pending-booking="'+Number(r.id)+'">'+safeText(r.reference)+'</button>'},{key:'guest',label:'Guest'},{key:'room',label:'Room'},{key:'arrival',label:'Check-in'},{key:'departure',label:'Check-out'},{key:'outstanding',label:'Amount due',num:true,html:r=>'<span data-quote-id="'+r.id+'">…</span>'}],selectable:can('billing','create'),showColumns:false,export:false,bulkLabel:'Generate invoices',bulkAction:issue,actions:r=>[[can('billing','create')?'Generate invoice':'View billing',()=>openBillingFor(r.id)]],onPage:loadPage});
 };
 renderBillingQueue=dmRenderBillingList;
 if(currentUser&&can('billing','view')&&$('page-billing')?.classList.contains('active'))dmRenderBillingList();
 const back=$('dmBillingDetail')?.querySelector('.dm-billing-back button');if(back)back.innerHTML='<i class="bi bi-arrow-left"></i> Back to billing';
}
// Remove unavailable integrations from settings without deleting stored settings.
const businessBase=dmBusinessHub;
dmBusinessHub=()=>{businessBase();$('page-business')?.querySelectorAll('.dmv-settings-grid button:disabled').forEach(b=>b.remove());};
})();
