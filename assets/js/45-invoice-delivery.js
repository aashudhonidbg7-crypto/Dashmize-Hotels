/* Automatic invoice delivery.
 * The static review uses a durable, organisation-local outbox. Production
 * dispatch requires a same-origin authenticated backend with the hotel's
 * verified email sender and registered WhatsApp Business account.
 * No credentials are stored or transmitted by this settings form.
 */
function dm26InvoiceDeliveryQueue(){
  const data=dmvData();
  return data.invoiceDeliveries ||= [];
}
function dm26DeliveryPreferences(){
  return dmvData().settings.invoiceDelivery || {email:false,whatsapp:false,senderEmail:'',senderWhatsApp:''};
}
function dm26DeliveryEndpoint(){
  const value=window.DASHMIZE_CONFIG?.invoiceDeliveryEndpoint;
  if(!value||location.protocol!=='https:')return '';
  try{
    const url=new URL(value,location.origin);
    return url.origin===location.origin&&url.protocol==='https:'&&!url.username&&!url.password?url.href:'';
  }catch{return '';}
}
function dm26Phone(value){
  let text=String(value||'').trim().replace(/[\s().-]/g,'');
  if(/^\d{10}$/.test(text))text='+91'+text;
  else if(/^91\d{10}$/.test(text))text='+'+text;
  return /^\+[1-9]\d{7,14}$/.test(text)?text:'';
}
function dm26Email(value){
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||'').trim());
}
async function dm26InvoiceDeliverySettings(){
 if(!dmvOwner())return;
 const hotel=DB_KEY;
 try{
  const settings=await window.dmCoreQuery('dm_invoice_email_settings',{p_hotel:hotel});if(hotel!==DB_KEY)return;
  const dialog=dmvForm('Automatic invoice delivery',[{name:'email',label:'Email invoice after checkout',options:[['off','Off'],['on','On']],value:settings.enabled?'on':'off',wide:true}],async v=>{
   await window.dmCoreQuery('dm_set_invoice_email',{p_hotel:hotel,p_enabled:v.email==='on'});showToast('Invoice email settings updated successfully.');
  },{width:'780px'});
  const body=dialog.querySelector('.dmv-form-grid'),section=document.createElement('section');section.className='wide';
  const labels={queued:'Queued',processing:'Processing',accepted:'Accepted by email provider',failed:'Failed',skipped:'Guest email unavailable',uncertain:'Delivery unconfirmed'};
  section.innerHTML='<p class="small text-muted">Only the issued invoice and a thank-you message are emailed. WhatsApp remains separate.</p>'+dmvSimpleTable(['Invoice','Status','Action'],settings.jobs.map(j=>[dmvEscape(j.invoice_no),dmvEscape(labels[j.status]||j.status),settings.enabled&&['queued','failed'].includes(j.status)&&j.attempts<5?'<button type="button" class="btn btn-sm btn-outline-primary" data-mail="'+Number(j.invoice_id)+'">Send</button>':'—']));
  section.querySelectorAll('[data-mail]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const result=await window.dmSendInvoiceEmail(hotel,Number(b.dataset.mail));if(result.status==='accepted')showToast('Invoice email accepted by provider.');else if(result.status==='awaiting_configuration')showToast('Email provider is not configured.',true);else showToast(labels[result.status]||'Invoice email not sent.',true);dialog.close();if(DB_KEY===hotel)void dm26InvoiceDeliverySettings();}catch(e){window.dmSupportError(e,'invoice email');}finally{b.disabled=false;}});
  body.append(section);
 }catch(e){window.dmSupportError(e,'invoice email settings');}
}

/* Collect missing contact details only when automatic delivery is enabled.
 * Booking-confirmation consent is deliberately not treated as invoice consent. */
const dm26OpenBillingBase=openBillingFor;
openBillingFor=function(id){
  dm26OpenBillingBase(id);
  if(!can('billing','create')||currentBookingIdForBilling!==id||!byId('billBreakdown')||DB.invoices.some(i=>i.bookingId===id))return;
  const settings=dm26DeliveryPreferences();
  if(!settings.email&&!settings.whatsapp)return;
  const booking=DB.bookings.find(b=>b.id===id),guest=DB.guests.find(g=>g.id===booking?.guestId);
  const actions=byId('billingPanel').querySelector('.dm-bill-actions');
  if(!actions||byId('dm26InvoiceDeliveryFields'))return;
  const section=document.createElement('section');section.id='dm26InvoiceDeliveryFields';section.className='dm26-delivery-fields';
  section.innerHTML='<h6>Automatic invoice delivery</h6>'+
    (settings.email?'<label class="small">Guest email<input type="email" id="dm26GuestInvoiceEmail" class="form-control form-control-sm mt-1" value="'+dmvEscape(guest?.email||'')+'" placeholder="guest@example.com"></label>':'')+
    (settings.whatsapp?'<label class="small">Guest WhatsApp number<input type="tel" id="dm26GuestInvoiceWhatsApp" class="form-control form-control-sm mt-1" value="'+dmvEscape(guest?.mobile||'')+'" placeholder="+91"></label><label class="small"><input type="checkbox" id="dm26GuestInvoiceConsent"> Guest has agreed to receive this invoice on WhatsApp.</label>':'')+
    '<p class="dm26-delivery-note">'+(dm26DeliveryEndpoint()?'The PDF is submitted to the configured delivery service after issue.':'Delivery is not connected. Eligible requests will be queued, not sent.')+' Missing or invalid contacts are skipped.</p>';
  actions.before(section);
};
function dm26PrepareInvoiceDelivery(invoice,booking,guest){
  if(booking?.status!=='checked_out')return [];
  const s=dm26DeliveryPreferences(),jobs=[];
  const base={bookingId:booking.id,invoiceId:invoice.id,invoiceNumber:invoice.invoiceNumber,format:dmSelectedInvoiceFormat(),date:new Date().toISOString()};
  const queue=dm26InvoiceDeliveryQueue();
  const add=(channel,recipient,sender,reason)=>{
    if(queue.some(j=>j.invoiceId===invoice.id&&j.channel===channel))return;
    jobs.push({...base,id:dmvId(),channel,recipient,sender,status:reason|| (dm26DeliveryEndpoint()?'Queued':'Awaiting connection')});
  };
  if(s.email){
    const email=String(byId('dm26GuestInvoiceEmail')?.value??guest?.email??'').trim();
    add('Email',email,s.senderEmail,dm26Email(email)?'':'Skipped — missing or invalid email');
  }
  if(s.whatsapp){
    const number=dm26Phone(byId('dm26GuestInvoiceWhatsApp')?.value??guest?.mobile);
    const consent=!!byId('dm26GuestInvoiceConsent')?.checked;
    add('WhatsApp',number,s.senderWhatsApp,!consent?'Skipped — consent not recorded':!number?'Skipped — missing or invalid number':'');
  }
  return jobs;
}
/* The real backend must authenticate the user, authorize the organisation,
 * verify sender ownership/consent and invoice data, and enforce idempotency.
 * Response: {deliveryStatus:"sent"|"queued"}; anything else is an error.
 * Matching PDF pages are generated with the exact selected invoice palette.
 */
async function dm26DispatchInvoiceDelivery(jobs,invoice,orgKey){
  const endpoint=dm26DeliveryEndpoint(),eligible=jobs.filter(j=>j.status==='Queued');
  if(!endpoint||!eligible.length)return;
  const originalDB=DB;
  let pdf;
  try{
    const pages=await dmInvoiceDocument(invoice,eligible[0].format);
    try{pdf=dmCanvasPDF(pages);}finally{pages.forEach(p=>{p.width=1;p.height=1;});}
  }catch(error){
    eligible.forEach(j=>j.status='PDF preparation failed');
    if(DB===originalDB&&DB_KEY===orgKey)dmvSave();
    return;
  }
  for(const job of eligible){
    if(DB!==originalDB||DB_KEY!==orgKey||!currentUser)return; // never send across hotel contexts
    const currentSettings=dm26DeliveryPreferences();
    if(job.channel==='Email'&&(!currentSettings.email||currentSettings.senderEmail!==job.sender)||
       job.channel==='WhatsApp'&&(!currentSettings.whatsapp||currentSettings.senderWhatsApp!==job.sender)){
      job.status='Skipped — sender or preference changed';dmvSave();continue;
    }
    try{
      const data=new FormData();
      data.append('request',JSON.stringify({idempotencyKey:job.id,organisation:currentOrgId(),invoiceId:job.invoiceId,invoiceNumber:job.invoiceNumber,channel:job.channel,recipient:job.recipient,sender:job.sender}));
      data.append('invoice',pdf,invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf');
      const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'X-Dashmize-Request':'invoice-delivery'},body:data});
      if(!response.ok)throw Error('Delivery endpoint rejected request.');
      const result=await response.json();
      if(!['sent','queued'].includes(result.deliveryStatus))throw Error('Unconfirmed delivery.');
      job.status=result.deliveryStatus==='sent'?'Sent':'Accepted by delivery service';
    }catch{job.status='Delivery unconfirmed';}
    if(DB===originalDB&&DB_KEY===orgKey)dmvSave();
  }
}
