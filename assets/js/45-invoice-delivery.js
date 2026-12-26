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
function dm26InvoiceDeliverySettings(){
  if(!dmvOwner())return showToast('Owner access required.',true);
  const s=dm26DeliveryPreferences(),connected=!!dm26DeliveryEndpoint();
  const dialog=dmvForm('Automatic invoice delivery',[
    {name:'email',label:'Send tax invoice by email',options:[['off','Off'],['on','On — automatically after invoice issue']],value:s.email?'on':'off',wide:true},
    {name:'senderEmail',label:'Hotel sender email',type:'email',value:s.senderEmail||DB.settings.email||'',wide:true,placeholder:'billing@hotel.example'},
    {name:'whatsapp',label:'Send tax invoice by WhatsApp',options:[['off','Off'],['on','On — with guest consent']],value:s.whatsapp?'on':'off',wide:true},
    {name:'senderWhatsApp',label:'Hotel registered WhatsApp Business number',type:'tel',value:s.senderWhatsApp||'',wide:true,placeholder:'+91 98765 43210'}
  ],v=>{
    if(v.email==='on'&&!dm26Email(v.senderEmail))return 'Enter the hotel sender email.';
    if(v.whatsapp==='on'&&!dm26Phone(v.senderWhatsApp))return 'Enter the registered WhatsApp Business number with country code.';
    const settings=dmvData().settings,previous=settings.invoiceDelivery;
    settings.invoiceDelivery={email:v.email==='on',whatsapp:v.whatsapp==='on',senderEmail:v.senderEmail.trim(),senderWhatsApp:dm26Phone(v.senderWhatsApp)};
    if(!dmvSave()){settings.invoiceDelivery=previous;return false;}
    showToast('Invoice delivery preferences saved.');
  },{width:'570px'});
  const body=dialog.querySelector('.dmv-form-grid');
  const info=document.createElement('div');info.className='wide dm26-delivery-status';
  info.innerHTML='<b>Delivery connection: '+(connected?'Endpoint configured':'Not connected')+'</b><p class="mb-2 mt-1">A delivery request is created only after checkout and successful invoice generation. '+(connected?'The server must verify the sender and confirm delivery.':'Requests are saved locally until an authenticated email / WhatsApp delivery service is connected.')+'</p>';
  const jobs=dm26InvoiceDeliveryQueue().slice().reverse().slice(0,10);
  if(jobs.length)info.insertAdjacentHTML('beforeend',dmvSimpleTable(['Invoice','Channel','Status'],jobs.map(j=>[dmvEscape(j.invoiceNumber),dmvEscape(j.channel),dmvEscape(j.status)])));
  const pending=jobs.filter(j=>['Awaiting connection','Queued','Delivery unconfirmed','PDF preparation failed'].includes(j.status));
  if(connected&&pending.length){
    const retry=document.createElement('button');
    retry.type='button';retry.className='btn btn-sm btn-outline-primary mt-2';
    retry.textContent='Submit pending requests';
    retry.onclick=async()=>{
      if(!dmvOwner()||!dm26DeliveryEndpoint())return;
      retry.disabled=true;
      const org=DB_KEY,originalDB=DB,settings=dm26DeliveryPreferences();
      for(const job of pending){
        if(DB!==originalDB||DB_KEY!==org||!currentUser)break;
        if(job.channel==='Email'&&!settings.email||job.channel==='WhatsApp'&&!settings.whatsapp)continue;
        const invoice=DB.invoices.find(i=>i.id===job.invoiceId);
        if(!invoice)continue;
        job.status='Queued';if(!dmvSave())break;
        await dm26DispatchInvoiceDelivery([job],invoice,org);
      }
      dialog.close();if(DB===originalDB&&DB_KEY===org&&dmvOwner())dm26InvoiceDeliverySettings();
    };
    info.append(retry);
  }
  body.append(info);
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
