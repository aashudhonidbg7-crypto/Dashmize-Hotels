/* Approved billing flow, with invoice register preserved behind a dedicated detail view. */
let dmPendingExpanded=false,dmPendingLastCount=-1,dmPendingOrg='';
function dmSyncPending(){
 const count=can('billing','view')?dmPendingBills().length:0,key=DB_KEY+'|'+(currentUser?.username||'');
 if(dmPendingOrg!==key){dmPendingOrg=key;dmPendingLastCount=-1;dmPendingExpanded=false;byId('dmBillingSearch').value='';}
 if(count>0&&dmPendingLastCount<=0)dmPendingExpanded=true;
 if(!count)dmPendingExpanded=false;
 dmPendingLastCount=count;
 const button=byId('dmPendingToggle'),body=byId('dmPendingBody'),arrow=byId('dmPendingArrow');
 button.disabled=!count;button.setAttribute('aria-expanded',String(dmPendingExpanded));
 body.hidden=!dmPendingExpanded;arrow.hidden=!count;arrow.className='bi bi-chevron-'+(dmPendingExpanded?'up':'down');byId('dmBillingCount').textContent=count;
}
function dmTogglePending(){if(!can('billing','view')||!dmPendingBills().length)return;dmPendingExpanded=!dmPendingExpanded;dmSyncPending();}
const dmV8BillingList=dmRenderBillingList;
dmRenderBillingList=function(){dmV8BillingList();dmSyncPending();};
renderBillingQueue=dmRenderBillingList;
function dmShowBillingDetail(){
 if(!can('billing','view'))return;
 byId('dmBillingHome').hidden=true;byId('dmBillingDetail').hidden=false;
 if(byId('page-billing').classList.contains('active'))byId('dmBillingDetail').scrollIntoView?.({block:'start'});
}
function dmBillingBack(){
 byId('dmBillingDetail').hidden=true;byId('dmBillingHome').hidden=false;byId('billingPanel').innerHTML='';
 dmBillSelected=null;dmBillMode='pending';currentBookingIdForBilling=null;
 dmRenderBillingList();dmRenderInvoiceRegister();
}
const dmV8OpenBillingFor=openBillingFor;
openBillingFor=function(id){
 if(!can('billing','create'))return showToast('You do not have permission to create invoices.',true);
 const b=DB.bookings.find(x=>x.id===id&&x.status==='checked_out');
 if(!b||!DB.guests.some(g=>g.id===b.guestId)||!DB.rooms.some(r=>r.id===b.roomId)||DB.invoices.some(i=>i.bookingId===id))return;
 dmV8OpenBillingFor(id);
 if(currentBookingIdForBilling===id&&byId('billBreakdown'))dmShowBillingDetail();
};
async function dmPrintTaxInvoice(id){
 if(!can('billing','view'))return;
 const invoice=DB.invoices.find(i=>i.id===id);if(!invoice)return;
 try{
  const tab=window.open('','_blank');if(tab)tab.opener=null;const blob=await dmMakeInvoicePDF(invoice),url=URL.createObjectURL(blob);if(tab)tab.location.href=url;if(tab){try{tab.opener=null;}catch(e){}showToast('Invoice PDF opened. Use the PDF viewer’s Print button.');}
  else{fbSaveBlob(blob,invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf');showToast('Print preview blocked. Open the downloaded PDF to print.');}
  setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch(e){showToast('Invoice print preview could not be created. Please retry.',true);}
}
const dmV8InvoiceView=dmViewInvoice;
dmViewInvoice=function(id){
 if(!can('billing','view')||!DB.invoices.some(i=>i.id===id))return;
 dmV8InvoiceView(id);
 const actions=byId('billingPanel')?.querySelector('.dm-bill-actions');
 if(actions)actions.insertAdjacentHTML('afterbegin','<button class="btn btn-sm btn-outline-secondary" type="button" onclick="dmPrintTaxInvoice('+Number(id)+')"><i class="bi bi-printer"></i> Print</button>');
};
if(currentUser&&can('billing','view')){dmRenderBillingList();dmRenderInvoiceRegister();}
