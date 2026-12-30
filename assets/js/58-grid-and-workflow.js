/* Shared data-cell focus and billing workspaces. No cell edits or financial writes
   are triggered by focus; invoices use the existing authenticated server command. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const selector='#appShell :is(.dm-register-scroll,.fb-table,.dm-tax-table,.booking-file-table,.dm-police-table,.dm-ops-table-wrap,.exp-register,.guest-table-wrap,.booking-table-wrap) table,#appShell :is(#page-guests,#page-bookings) table,#appShell #roomGrid table,#v2Modal :is(.dm-register-scroll,.booking-file-table,.dm-ops-table-wrap,.fb-table,.table-responsive) table,#userAccessModal table';
const control='button,a,input,select,textarea,label,[contenteditable=true],[role=button]';
let selected=null;
function enhance(table){
 if(!table?.matches(selector)||!table.tHead||!table.tBodies.length)return;
 table.classList.add('dm-interactive-grid');
 const header=table.tHead.rows[0];if(!header)return;
 const gutter=header.cells[0]?.querySelector('input[type=checkbox]');
 const numeric=Array.from(header.cells).map(c=>/^(?:amount(?: due| \(excl\. GST\)| \(incl\. GST\))?|balance|net balance|total|net invoice total|gross|gross amount|gross revenue|net|net amount|net taxable|taxable|taxable amount|taxable value|taxable revenue|debit|credit|paid|outstanding|unit cost|unit price|price|rate|nightly rate|cost|value|invoice value|cgst(?: amount| %)?|sgst(?: amount| %)?|igst(?: amount| %)?|gst(?: amount| %)?|total gst|discount|quantity|qty|on hand|reorder level|received|documents)(?:\s*\(₹\))?$/i.test(c.textContent.trim()));
 const last=header.cells.length-1,actions=/^actions?$/i.test(header.cells[last]?.textContent.trim()||'');
 for(const row of table.rows){
  if(row.cells.length!==header.cells.length)continue;
  if(gutter)row.cells[0].classList.add('dm-grid-gutter');
  if(actions)row.cells[last].classList.add('dm-grid-pin-action');
  numeric.forEach((isNumber,i)=>{if(isNumber)row.cells[i].classList.add('dm-grid-numeric');});
 }
}
function focusCell(cell,scroll=false){
 if(!cell||cell.colSpan!==1||cell.classList.contains('dm-grid-gutter')||cell.classList.contains('dm-grid-pin-action')||cell.classList.contains('dm-grid-actions'))return;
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
 const row=cell.parentElement,rows=[...cell.closest('tbody').rows],r=rows.indexOf(row),c=cell.cellIndex;
 let next;switch(ev.key){case 'ArrowLeft':next=row.cells[c-1];break;case 'ArrowRight':next=row.cells[c+1];break;case 'ArrowUp':next=rows[r-1]?.cells[c];break;case 'ArrowDown':next=rows[r+1]?.cells[c];break;default:return;}
 if(next&&!next.classList.contains('dm-grid-gutter')&&!next.classList.contains('dm-grid-pin-action')){ev.preventDefault();focusCell(next,true);}
});
let pendingTables=new Set(),scheduled=false;
function schedule(table){if(!table?.matches?.(selector))return;pendingTables.add(table);if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;for(const t of pendingTables)if(t.isConnected)enhance(t);pendingTables.clear();});}
const observer=new MutationObserver(records=>{for(const rec of records){if(rec.target.nodeType===1)schedule(rec.target.closest('table'));for(const node of rec.addedNodes)if(node.nodeType===1){if(node.matches('table'))schedule(node);node.querySelectorAll('table').forEach(schedule);}}});
document.querySelectorAll(selector).forEach(enhance);observer.observe(document.body,{subtree:true,childList:true});
window.dmEnhanceRegister=(root,config)=>{
 const table=root.querySelector('table');enhance(table);
 if(!config.key.startsWith('report-'))return;
 const scroller=root.querySelector('.dm-register-scroll'),toolbar=root.querySelector('.dmv-toolbar>div:last-child');if(!scroller||!toolbar)return;
 const nav=document.createElement('div');nav.className='dm-column-nav';nav.hidden=true;
 nav.innerHTML='<button type="button" aria-label="Previous columns" title="Previous columns"><i class="bi bi-chevron-left"></i></button><button type="button" aria-label="Next columns" title="Next columns"><i class="bi bi-chevron-right"></i></button>';
 toolbar.prepend(nav);const [prev,next]=nav.children;
 const sync=()=>{const max=scroller.scrollWidth-scroller.clientWidth;nav.hidden=max<=2;prev.disabled=scroller.scrollLeft<=2;next.disabled=scroller.scrollLeft>=max-2;};
 const move=dir=>scroller.scrollBy({left:dir*Math.max(160,Math.round(scroller.clientWidth*.65)),behavior:'smooth'});
 prev.onclick=()=>move(-1);next.onclick=()=>move(1);scroller.addEventListener('scroll',sync,{passive:true});
 scroller.addEventListener('wheel',e=>{if(e.shiftKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)&&scroller.scrollWidth>scroller.clientWidth){e.preventDefault();scroller.scrollLeft+=e.deltaY;}},{passive:false});
 requestAnimationFrame(sync);
 if(typeof ResizeObserver!=='undefined'){const old=root._dmColumnObserver;old?.disconnect();const ro=new ResizeObserver(sync);root._dmColumnObserver=ro;ro.observe(scroller);ro.observe(table);}
};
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
  dmvRegister(pendingRoot,{key:'pending-checkouts',rows,columns:[{key:'reference',label:'Booking ID'},{key:'guest',label:'Guest'},{key:'room',label:'Room'},{key:'arrival',label:'Check-in'},{key:'departure',label:'Check-out'},{key:'outstanding',label:'Amount due',num:true,html:r=>'<span data-quote-id="'+r.id+'">…</span>'}],selectable:can('billing','create'),showColumns:false,export:false,bulkLabel:'Generate invoices',bulkAction:issue,actions:r=>[['Open billing',()=>openBillingFor(r.id)]],onPage:loadPage});
 };
 renderBillingQueue=dmRenderBillingList;
 if(currentUser&&can('billing','view')&&$('page-billing')?.classList.contains('active'))dmRenderBillingList();
 const back=$('dmBillingDetail')?.querySelector('.dm-billing-back button');if(back)back.innerHTML='<i class="bi bi-arrow-left"></i> Back to billing';
}
// Remove unavailable integrations from settings without deleting stored settings.
const businessBase=dmBusinessHub;
dmBusinessHub=()=>{businessBase();$('page-business')?.querySelectorAll('.dmv-settings-grid button:disabled').forEach(b=>b.remove());};
})();
