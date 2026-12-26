/* The issued-invoice screen uses the exact A4 renderer that produces the PDF.
   Keep the semantic invoice as a screen-reader alternative and safe fallback. */
const dm25InvoiceViewBase = dmViewInvoice;
dmViewInvoice = function(id) {
  dm25InvoiceViewBase(id);
  const invoice=DB.invoices.find(i=>i.id===id);
  const preview=byId('billingPanel')?.querySelector('.dm-bill-preview');
  if (!invoice || !preview || !can('billing','view')) return;
  dm25RenderInvoicePreview(preview,invoice);
};
async function dm25RenderInvoicePreview(preview,invoice) {
  const alternative=preview.querySelector('.dm-invoice');
  try {
    const pages=await dmInvoiceDocument(invoice,dmSelectedInvoiceFormat());
    if(!preview.isConnected){
      pages.forEach(page=>{page.width=1;page.height=1;});
      return;
    }
    const group=document.createElement('div');
    group.className='dm25-a4-preview';
    pages.forEach((page,index)=>{
      page.className='dm25-a4-page';
      page.setAttribute('role','img');
      page.setAttribute('aria-label','Invoice preview page '+(index+1)+' of '+pages.length);
      group.append(page);
    });
    if(alternative)alternative.classList.add('dm25-invoice-alternative');
    preview.append(group);
  } catch(error) {
    // The accessible HTML invoice remains visible if the document can't be drawn.
    console.error('Invoice preview:',error);
  }
}
