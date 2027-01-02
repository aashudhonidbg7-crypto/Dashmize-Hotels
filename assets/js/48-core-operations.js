/* Dashmize core UAT — preserve the existing owner navigation/ribbon and invoice PDF.
   Supported writes call one verified, idempotent DB command, then refresh the canonical read model. */
(() => {
 'use strict';
 const get=id=>document.getElementById(id);
 const val=id=>get(id)?.value?.trim()||'';
 const int=(v,name)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw Error('Enter a valid '+name);return n;};
 const paise=v=>{const s=String(v??'').trim();if(!s)return 0;if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('Enter a positive amount with at most two decimal places.');const [a,b='']=s.split('.');return int(Number(a)*100+Number(b.padEnd(2,'0')),'amount');};
 const txt=(tag,message,cls='')=>{const e=document.createElement(tag);e.textContent=message;if(cls)e.className=cls;return e;};
 const btn=(label,fn,cls='btn btn-outline-primary btn-sm')=>{const e=txt('button',label,cls);e.type='button';e.addEventListener('click',fn);return e;};
 const close=id=>bootstrap.Modal.getInstance(get(id))?.hide();
 const notice=()=>showToast('This module is not available yet.',true);
 function rerender(){window.dmCoreView(()=>{applyHotelName();const page=document.querySelector('.page.active')?.id;switch(page){case 'page-rooms':renderRooms();break;case 'page-guests':renderGuests();break;case 'page-bookings':renderBookings();break;case 'page-billing':renderBillingQueue();renderInvoiceList();break;default:renderDashboard();}});}
 async function command(action,input,after){
  let result;try{result=await window.dmCoreCommand(action,input);}catch(e){if(!e.reported){if(e.userSafe)showToast(e.message,true);else window.dmSupportError(e,action);}return null;}
  try{rerender();if(after)await after(result);const messages={'room.create':'Room added successfully.','room.edit':'Room updated successfully.','room.archive':'Room archived successfully.','room.status':'Room status updated successfully.','guest.create':'Guest created successfully.','guest.edit':'Guest updated successfully.','guest.archive':'Guest archived successfully.','booking.cancel':'Booking cancelled successfully.','tax.configure':'GST settings updated successfully.','payment.record':'Payment recorded successfully.','payment.advance':'Advance recorded successfully.'};if(messages[action])showToast(messages[action]);}catch(e){window.dmSupportError(e,action,undefined,'Saved successfully. Refresh to see your updated records.');}return result;
 }
 async function busyButton(button,run){if(!button)return run();if(button.disabled)return;const original=button.innerHTML;button.disabled=true;button.setAttribute('aria-busy','true');button.innerHTML='<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving…';try{return await run();}finally{button.disabled=false;button.removeAttribute('aria-busy');button.innerHTML=original;}}
 let formId=0;
 function form(title,fields,run){
  const d=document.createElement('dialog');d.className='dm-add-dialog dm-core-compact-dialog';
  const f=document.createElement('form'),head=txt('header','','dm-dialog-heading'),body=txt('div','','dm-core-fields'),foot=txt('footer','','dm-dialog-footer');const fieldsByName={};const errors=txt('p','','text-danger small');const x=btn('×',()=>d.close(),'btn btn-light');x.setAttribute('aria-label','Close');head.append(txt('h5',title),x);f.append(head,body,foot);
  for(const field of fields){
   const label=txt('label',field.label,'d-block mb-2');const input=document.createElement(field.options?'select':'input');input.id='dm-core-field-'+(++formId);label.htmlFor=input.id;
   input.className=(field.options?'form-select':'form-control')+' mt-1';input.name=field.name;input.required=field.required!==false;if(input.required)label.append(txt('span',' *','text-danger'));
   if(field.options){for(const [value,display] of field.options){const o=txt('option',display);o.value=value;input.append(o);}}
   else{input.type=field.type||'text';if(input.type==='number'){input.min=field.min??0;input.step=field.step??'1';}}
   input.value=field.value??'';if(field.placeholder)input.placeholder=field.placeholder;label.append(input);body.append(label);fieldsByName[field.name]=input;
  }
  const submit=txt('button','Save','btn btn-primary');submit.type='submit';const cancel=btn('Cancel',()=>d.close(),'btn btn-outline-secondary');body.append(errors);foot.append(cancel,submit);d.addEventListener('cancel',e=>{if(submit.disabled)e.preventDefault();});d.append(f);document.body.append(d);
  d.addEventListener('close',()=>d.remove(),{once:true});f.addEventListener('submit',async e=>{e.preventDefault();if(submit.disabled)return;const original=submit.innerHTML;submit.disabled=x.disabled=cancel.disabled=true;submit.setAttribute('aria-busy','true');submit.innerHTML='<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving…';errors.textContent='';try{const result=await run(Object.fromEntries(Object.entries(fieldsByName).map(([k,v])=>[k,v.value])));if(result!==false)d.close();}catch(err){if(err.userSafe)errors.textContent=err.message;else if(!err.reported)window.dmSupportError(err,'operation');}finally{submit.disabled=x.disabled=cancel.disabled=false;submit.removeAttribute('aria-busy');submit.innerHTML=original;}});
  d.showModal();
 }
 // Existing room, guest and booking forms keep all visible styling.
 saveRoom=async()=>{const button=get('roomModal')?.querySelector('[onclick^="saveRoom("]');if(button?.disabled)return;try{
  const id=val('r_edit_id'),input={number:val('r_number'),type:val('r_type'),ratePaise:paise(val('r_rate')),floor:int(val('r_floor')||1,'floor'),details:val('r_details')};if(id)input.id=int(id,'room ID');
  await busyButton(button,()=>command(id?'room.edit':'room.create',input,()=>{renderRoomMaster();close('roomModal');}));
 }catch(e){showToast(e.message,true);}};
 deleteRoom=async id=>{if(await dashmizeDeleteConfirm('Archive room?','Room history will be retained.'))await command('room.archive',{id},renderRoomMaster);};
 changeRoomStatus=status=>{if(status==='occupied')return showToast('Check in a reservation to mark its room occupied.',true);void command('room.status',{id:statusRoomId,status},()=>{renderRoomMaster();close('statusModal');});};
 saveGuest=async()=>{const button=get('guestModal')?.querySelector('[onclick^="saveGuest("]');if(button?.disabled)return;try{
  if(get('guestDocument')?.files?.length)throw Error('Identity file uploads are disabled in V2 UAT. Do not upload real IDs.');
  const id=val('g_edit_id');const input={name:val('g_name'),mobile:val('g_mobile'),email:val('g_email'),address:val('g_address'),city:val('g_city'),state:val('g_state'),district:val('g_district'),idType:val('g_idtype'),idLast4:val('g_idnum').replace(/[^A-Za-z0-9]/g,'').slice(-4),gstin:val('g_gstin')};if(id)input.id=int(id,'guest ID');
  await busyButton(button,()=>command(id?'guest.edit':'guest.create',input,result=>{if(returnToBooking)get('b_guest').dataset.newGuest=String(result.id);close('guestModal');}));
 }catch(e){showToast(e.message,true);}};
 deleteGuest=async id=>{if(await dashmizeDeleteConfirm('Archive guest?','Guest booking history will be retained.'))await command('guest.archive',{id});};
 const modes=[['Cash','Cash'],['UPI','UPI'],['Net Banking','Net Banking'],['Card','Card']];
 // Match the server's hotel-local date policy before a request is submitted.
 const hotelToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>p.type!=='literal').reduce((o,p)=>(o[p.type]=p.value,o),{});
 const todayISO=()=>{const d=hotelToday();return d.year+'-'+d.month+'-'+d.day;};
 const financialYearStart=()=>{const d=hotelToday();return (Number(d.year)-(Number(d.month)<4?1:0))+'-04-01';};
 const addDays=(iso,n)=>new Date(Date.parse(iso+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 function bookingMessage(message=''){const box=get('dmBookingError');box.textContent=message;box.hidden=!message;}
 function stayError(){
  const a=val('b_checkin'),z=val('b_checkout');
  if(!a||!z)return 'Select check-in and check-out dates.';
  if(a<financialYearStart())return 'Check-in must be within the current financial year or later.';
  if(z<=a)return 'Check-out must be after check-in.';
  if(z>addDays(a,365))return 'A stay cannot exceed 365 nights.';
  return '';
 }
 function setDateLimits(){
  const a=get('b_checkin'),z=get('b_checkout');a.min=financialYearStart();z.min=addDays(a.value&&a.value>=a.min?a.value:a.min,1);
  z.max=addDays(a.value&&a.value>=a.min?a.value:a.min,365);
 }
 function resetAvailability(){
  bookingMessage();setDateLimits();selectedRoomId=null;get('availableRoomsBox').replaceChildren();get('currentRoomNote').replaceChildren();
  const b=get('confirmBookingBtn');b.disabled=true;b.textContent='Select a room first';
 }
 for(const id of ['b_checkin','b_checkout'])get(id).addEventListener('change',resetAvailability);

 let detailsLoading=false,detailsGeneration=0,detailsFailure=false;
 const detailKeys=['name','mobile','address','idType','idLast4'];
 const collectDetails=()=>[...get('guestDetailsBox').querySelectorAll('[data-guest-slot]')].map(box=>({slot:Number(box.dataset.guestSlot),...Object.fromEntries(detailKeys.map(k=>[k,box.querySelector('[data-detail="'+k+'"]').value.trim()]))}));
 function showGuestDetails(prior){
  const host=get('guestDetailsBox'),n=Math.min(30,Math.max(1,Number(val('b_numguests'))||1));host.replaceChildren();if(n<2)return;
  host.append(txt('label','Additional guests','form-label'));
  for(let i=2;i<=n;i++){
   const box=txt('details','','dm-companion-card'),summary=txt('summary','Guest '+i),grid=txt('div','','dm-companion-fields'),old=prior.find(x=>x.slot===i)||{};box.dataset.guestSlot=String(i);box.append(summary,grid);
   for(const [key,label,max] of [['name','Guest name',160],['mobile','Mobile number',16],['address','Address',300],['idType','ID type',40],['idLast4','ID last four characters',4]]){
    const lab=txt('label',label),input=document.createElement(key==='idType'?'select':'input');input.dataset.detail=key;input.className=key==='idType'?'form-select':'form-control';if(key==='name')input.classList.add('guest-extra-name');
    if(key==='idType'){for(const value of ['','Aadhaar','PAN','Passport','Driving License','Voter ID','Other'])input.append(new Option(value||'Select ID type',value));}else{input.maxLength=max;input.type=key==='mobile'?'tel':'text';}
    input.value=old[key]||'';if(key==='name')input.addEventListener('input',()=>{summary.textContent='Guest '+i+(input.value.trim()?' · '+input.value.trim():'');});lab.append(input);grid.append(lab);
   }
   summary.textContent='Guest '+i+(old.name?' · '+old.name:'');box.open=i===2;host.append(box);
  }
  host.append(txt('p','Only masked ID details are stored. Document attachment upload is not enabled.','text-muted small mt-2'));
 }
 renderGuestDetailFields=()=>showGuestDetails(collectDetails());
 const resetBooking=resetBookingForm;resetBookingForm=()=>{++detailsGeneration;detailsLoading=detailsFailure=false;get('guestDetailsBox').replaceChildren();resetBooking();bookingMessage();for(const o of Array.from(get('b_guest').options)){if(DB.guests.find(g=>g.id===Number(o.value))?.archived)o.remove();}renderPrimaryGuest();get('b_checkin').value=todayISO();get('b_checkout').value=addDays(todayISO(),1);setDateLimits();};
 const editBooking=openEditBookingModal;openEditBookingModal=id=>{
  const seq=++detailsGeneration,hotel=DB_KEY,b=DB.bookings.find(x=>x.id===id);detailsLoading=true;detailsFailure=false;get('guestDetailsBox').replaceChildren();editBooking(id);bookingMessage();setDateLimits();
  const initial=(b?.additionalGuests||[]).map((a,i)=>({slot:i+2,name:typeof a==='string'?a:a.name||''}));
  showGuestDetails(initial);get('guestDetailsBox').querySelectorAll('input,select').forEach(i=>i.disabled=true);
  window.dmCoreQuery('dm_booking_guest_details',{p_hotel:hotel,p_booking:Number(id)}).then(rows=>{if(seq!==detailsGeneration||hotel!==DB_KEY||editingBookingId!==id)return;showGuestDetails(rows.length?rows:initial);detailsLoading=false;}).catch(()=>{if(seq!==detailsGeneration||hotel!==DB_KEY)return;detailsLoading=false;detailsFailure=true;bookingMessage('Additional guest details could not be loaded. Reopen this booking before editing.');});
 };
 const checkAvailability=findAvailableRooms;findAvailableRooms=()=>{bookingMessage();setDateLimits();const error=stayError();if(error){resetAvailability();bookingMessage(error);return;}checkAvailability();};
 let bookingBusy=false;
 async function submitBooking(reference=''){
  if(bookingBusy)return false;
  if(typeof detailsLoading!=='undefined'&&(detailsLoading||detailsFailure)){bookingMessage('Load the additional guest details before saving.');return false;}
  bookingMessage();
  try{
   const dates=stayError();if(dates){bookingMessage(dates);return false;}
   const room=DB.rooms.find(r=>r.id===selectedRoomId&&!r.archived),guest=DB.guests.find(g=>g.id===Number(val('b_guest'))&&!g.archived);
   if(!room||!guest){bookingMessage('Select an available room and a registered guest.');return false;}
   if(!isRoomAvailable(room.id,val('b_checkin'),val('b_checkout'),editingBookingId)){bookingMessage('This room is already reserved for these dates.');return false;}
   if([...document.querySelectorAll('.guest-extra-doc')].some(x=>x.files?.length)){bookingMessage('Guest document uploads are not available yet. Remove the files before saving.');return false;}
   const input={roomId:room.id,guestId:guest.id,checkIn:val('b_checkin'),checkOut:val('b_checkout'),numGuests:int(val('b_numguests'),'guest count'),source:val('b_source')||'Walk-in',sourceRef:val('b_source')==='Walk-in'?'':val('b_sourceBookingId'),extraPaise:paise(val('b_extraPersonCharge')),earlyPaise:paise(val('b_earlyMorningCharge')),additionalGuests:[...document.querySelectorAll('.guest-extra-name')].map(e=>e.value.trim()).filter(Boolean)};
   const guestCards=[...document.querySelectorAll('#guestDetailsBox [data-guest-slot]')];if(guestCards.length||editingBookingId&&typeof detailsLoading!=='undefined'){const details=guestCards.map(box=>({slot:Number(box.dataset.guestSlot),...Object.fromEntries(['name','mobile','address','idType','idLast4'].map(k=>[k,box.querySelector('[data-detail="'+k+'"]').value.trim()]))})).filter(x=>Object.entries(x).some(([k,v])=>k!=='slot'&&v));if(details.some(x=>!x.name||x.idLast4&&(!x.idType||!/^[A-Za-z0-9]{4}$/.test(x.idLast4))||x.mobile&&!/^\+?\d{7,15}$/.test(x.mobile))){bookingMessage('Complete guest names, valid mobile numbers and masked ID details.');return false;}input.guestDetails=details;input.additionalGuests=details.map(x=>x.name);}
   if(typeof window.dmBookingChargeInput==='function')Object.assign(input,window.dmBookingChargeInput());
   if(!editingBookingId&&['Booking.com','Agoda','OYO','MakeMyTrip'].includes(input.source)&&!input.sourceRef.trim()){bookingMessage('Enter the reservation ID.');return false;}
   if(input.numGuests<1||input.numGuests>30||input.additionalGuests.length>input.numGuests-1){bookingMessage('Select between 1 and 30 guests and check the guest details.');return false;}
   const advance=paise(val('b_advanceAmount'));
   if(editingBookingId){input.id=editingBookingId;const original=DB.bookings.find(b=>b.id===editingBookingId);if(advance!==paise(original?.advanceAmount||0)){bookingMessage('Record advances as separate receipts.');return false;}}
   else if(advance){input.advancePaise=advance;input.advanceMode=val('b_advancePaymentMode')||'Cash';input.advanceReference=reference;if(input.advanceMode!=='Cash'&&!reference.trim()){bookingMessage('Enter the payment reference.');return false;}}
   const isEdit=!!editingBookingId,action=isEdit?'booking.edit':'booking.create';
   bookingBusy=true;const button=get('confirmBookingBtn'),label=button.textContent;button.disabled=true;button.textContent='Saving…';
   let savedOnServer=false,needsRefresh=false;
   try{
     if(typeof window.dmCoreCommand!=='function')throw Object.assign(new Error('Booking service is not ready. Refresh the page and try again.'),{userSafe:true});
     const result=await window.dmCoreCommand(action,input);
     savedOnServer=true;
     const saved=DB.bookings.find(row=>row.id===Number(result.id));
     const modal=get('bookingModal');
     const announce=()=>{if(isEdit){showToast('Reservation updated successfully.');return;}
       const nights=Math.round((Date.parse(input.checkOut)-Date.parse(input.checkIn))/86400000);
       const amount=nights*(saved?.rate??room.rate)+(saved?.extraPersonCharge??input.extraPaise/100)+(saved?.earlyMorningCharge??input.earlyPaise/100);
       const baseDetail='Room '+room.number+' · Booking '+dmBookingReference(saved||result)+'\n'+input.checkIn+' – '+input.checkOut+'\nStay amount (before tax): '+inr(amount);
       bookingSuccess('Booking Created Successfully',baseDetail,{kind:'booking',subtitle:'Your reservation is confirmed.',actions:[{label:'View Booking',run:()=>bookingSuccessView(Number(result.id))}]});
       // Never substitute a hard-coded GST rate. Display an estimate only from the configured hotel policy.
       window.dmCoreQuery('dm_core_tax_status',{p_hotel:DB_KEY}).then(policy=>{
         if(!policy||!policy.policy_version||!policy.enabled||input.extraPaise||input.earlyPaise||input.checkIn<policy.effective_from||addDays(input.checkOut,-1)>policy.effective_to)return;
         const ratePaise=Math.round((saved?.rate??room.rate)*100),bps=ratePaise<=policy.threshold_paise?policy.low_bps:policy.high_bps;
         const taxPaise=Math.round(Math.round(amount*100)*bps/10000);
         if(get('dmSuccessDialog')?.open&&get('dmSuccessDetail')?.textContent===baseDetail)get('dmSuccessDetail').textContent=baseDetail+'\nEstimated GST: '+inr(taxPaise/100);
       }).catch(()=>{});

     };
     if(modal.classList.contains('show')){modal.addEventListener('hidden.bs.modal',announce,{once:true});close('bookingModal');}else announce();
     try{rerender();}catch(e){window.dmSupportError(e,'booking.refresh',undefined,'Reservation saved. Refresh to see the booking.',{acknowledged:true});}
     return !!result;
   }catch(e){
     needsRefresh=savedOnServer||!!e.uncertain||!!e.acknowledged;
     if(savedOnServer||e.acknowledged){
       bookingMessage('Booking saved. Refresh the workspace to view it; do not submit it again.');
       if(!e.reported)window.dmSupportError(e,'booking.refresh',undefined,'Booking saved. Refresh the workspace to see it.',{acknowledged:true});
     }else if(e.userSafe){
       bookingMessage(e.message);
       if(String(e.code||'').startsWith('DM_'))window.dmSupportError(e,action,undefined,'',{reason:e.message,reload:['DM_SESSION_NOT_READY','DM_PREVIOUS_UNCERTAIN'].includes(e.code)});
     }
     else if(!e.reported)window.dmSupportError(e,action,undefined,'The booking could not be submitted. Please check the booking register before retrying.');
     return false;
   }
   finally{bookingBusy=false;button.textContent=needsRefresh?'Refresh to check booking':label;button.disabled=needsRefresh||savedOnServer;}
  }catch(e){bookingMessage(e.message);return false;}
 }
 saveBooking=async()=>{if(bookingBusy)return;try{if(!editingBookingId&&paise(val('b_advanceAmount'))>0&&(val('b_advancePaymentMode')||'Cash')!=='Cash'){form('Advance receipt reference',[{name:'ref',label:'UTR / Transaction ID / Reference ID',placeholder:'Enter the payment reference'}],v=>submitBooking(v.ref));return;}await submitBooking();}catch(e){bookingMessage(e.message);}};
 checkIn=id=>command('booking.checkin',{id},()=>{const b=DB.bookings.find(x=>x.id===id),r=DB.rooms.find(x=>x.id===b?.roomId);bookingSuccess('Guest Checked In Successfully','Room '+(r?.number||'—')+' · Booking '+dmBookingReference(b||{id}),{kind:'checkin',actions:[{label:'View Bookings',run:()=>showPage('bookings')}]});});
 window.dmCompletePastStay=async id=>{if(!await dmReviewConfirm('Record this completed past stay? This does not change the room’s current status or backdate the invoice.'))return;await command('booking.complete',{id:Number(id)},()=>{showToast('Past stay recorded. Generate the invoice from Billing.');});};
 checkOut=id=>command('booking.checkout',{id},()=>{showToast('Guest checked out successfully. Generate the invoice from Billing.');});
 cancelBooking=async id=>{if(await dashmizeDeleteConfirm('Cancel reservation?','This preserves reservation history. Payments require a refund review.'))await command('booking.cancel',{id});};
 deleteBooking=()=>showToast('Posted reservation history cannot be deleted. Cancel an eligible reservation instead.',true);
 bookingBulkAction=()=>showToast('Bulk booking updates are disabled until the transactional bulk API is implemented.',true);
 window.dmOriginalBulkOpen=dmBulkOpen;get('dmBulkForm').removeEventListener('submit',dmBulkSave);
 dmBulkOpen=()=>notice();
 // Server computes all invoice amounts. The existing PDF renderer consumes the saved record.
 openBillingFor=bookingId=>{
  const b=DB.bookings.find(x=>x.id===bookingId);if(!b||b.status!=='checked_out')return showToast('Select a completed stay.',true);
  currentBookingIdForBilling=bookingId;
  const root=get('billingPanel');root.replaceChildren(txt('h5','Issue room invoice'),txt('p','The server computes the invoice from the reserved dates, recorded room rate, approved discount and configured UAT tax policy. Served room-linked restaurant orders are included automatically.','text-muted small'));
  const g=DB.guests.find(x=>x.id===b.guestId);root.append(txt('p',g?.name||'Guest'),txt('p','Room '+(DB.rooms.find(x=>x.id===b.roomId)?.number||'—')+' · '+b.checkIn+' to '+b.checkOut));
  const discount=document.createElement('input');discount.type='number';discount.min='0';discount.step='0.01';discount.value='0';discount.className='form-control mb-3';discount.id='dmCoreDiscount';const label=txt('label','Discount (₹)');label.htmlFor=discount.id;root.append(label,discount,btn('Issue invoice',async e=>{const trigger=e.currentTarget;trigger.disabled=true;try{await command('invoice.issue',{bookingId,discountPaise:paise(discount.value)},r=>{root.replaceChildren(txt('h5','Invoice '+r.invoiceNumber+' issued'),txt('p','Total '+inr(r.totalPaise/100)+' · Outstanding '+inr(r.outstandingPaise/100)),btn('View invoice',()=>dmViewInvoice(r.id),'btn btn-primary'));});}catch(x){showToast(x.message,true);}finally{trigger.disabled=false;}},'btn btn-primary'));
 };
 generateInvoice=id=>openBillingFor(id);
 function recordPayment(id){
  const i=DB.invoices.find(x=>x.id===id);if(!i||i.outstanding<=0)return showToast('No outstanding amount.',true);
  const hotel=DB_KEY,ops=window.dmOpsHelpers;
  const d=ops.modal('Record payment',[
   {key:'amount',label:'Amount received (₹)',type:'number',min:'0.01',step:'0.01',value:i.outstanding},
   {key:'mode',label:'Payment mode',type:'select',options:modes,value:'Cash'},
   {key:'reference',label:'Payment reference / UTR',type:'text',required:false,wide:true}
  ],async v=>{
   const amount=paise(v.amount);if(DB_KEY!==hotel)throw Object.assign(Error('Hotel changed. Reopen the payment form.'),{userSafe:true});
   if(amount<=0||amount>paise(i.outstanding))throw Object.assign(Error('Enter an amount greater than zero and no more than the outstanding balance.'),{userSafe:true});
   if(v.mode!=='Cash'&&!v.reference.trim())throw Object.assign(Error('Enter the payment reference / UTR.'),{userSafe:true});
   await window.dmCoreCommand('payment.record',{invoiceId:i.id,amountPaise:amount,mode:v.mode,reference:v.reference.trim()},hotel);
   window.dmCoreView(()=>{renderInvoiceList();renderBillingQueue();if(document.getElementById('dmBillingDetail')&&!document.getElementById('dmBillingDetail').hidden)dmViewInvoice(i.id);});
   showToast('Payment recorded successfully.');
  });
  d.classList.add('dm-receipt-dialog');
  const body=d.querySelector('.dm-ops-fields'),summary=txt('div',i.invoiceNumber+' · Balance due: '+inr(i.outstanding),'dm-form-wide dm-receipt-summary');
  body.prepend(summary);const mode=d.querySelector('[name=mode]'),ref=d.querySelector('[name=reference]'),label=ref.closest('label'),star=txt('span',' *','text-danger dm-required-mark');label.insertBefore(star,ref);const sync=()=>{ref.required=mode.value!=='Cash';star.hidden=!ref.required;};mode.onchange=sync;sync();
  d.querySelector('button[type=submit]').textContent='Record payment';
 }
 dmInvoicePayment=recordPayment;rcCommitPayment=id=>recordPayment(id);
 // No legacy organization-key rename: tenant UUID is stable.
 saveBusinessSettings=async()=>{
  if(currentUser?.role!=='Owner')return showToast('Permission denied.',true);
  if(dmLogoLoading)return showToast('Wait for the logo upload to finish.',true);
  const old={...DB.settings};
  try{
   const format=document.querySelector('input[name="dmInvoiceFormat"]:checked')?.value||'dashmize';
   Object.assign(DB.settings,{legalName:val('bs_legalname'),gstin:val('bs_gstin').toUpperCase(),email:val('bs_email'),phone:val('bs_phone'),address:val('bs_address'),propertyStateCode:val('bs_propertyState'),invoiceFormat:format,invoiceFormatVersion:2,companyLogo:dmPendingCompanyLogo,invoiceBank:dmReadBankSettings()});
   if(!DB.settings.legalName||!get('bs_email').checkValidity())throw Error('Enter business name and valid email.');
   saveDB(DB);await window.dmCoreFlush();applyHotelName();close('businessSettingsModal');showToast('Business settings updated successfully.');
  }catch(e){DB.settings=old;showToast(e.message,true);}
 };
 // GST registration is explicit; statutory room rates are server-managed.
 async function taxConfig(){
  if(currentUser?.role!=='Owner')return showToast('Ask the hotel owner to confirm GST registration.',true);
  try{
   const p=await window.dmCoreQuery('dm_core_tax_status',{p_hotel:DB_KEY});
   form('GST registration & room tax',[{name:'registration',label:'GST registration status',options:[['','Select status'],['regular','Regular GST registered'],['unregistered','Not registered under GST']],value:p?.policy_version?(p.enabled?'regular':'unregistered'):''},{name:'effectiveFrom',label:'Effective date',type:'date',value:p?.policy_version?p.effective_from:todayISO()}],async v=>{
    const r=await command('tax.configure',{registration:v.registration,effectiveFrom:v.effectiveFrom});if(!r)return false;
    if(document.getElementById('page-billing')?.classList.contains('active')&&currentBookingIdForBilling)openBillingFor(currentBookingIdForBilling);
   });
  }catch(e){if(e.userSafe)showToast(e.message,true);else window.dmSupportError(e,'gst.registration');}
 }
 // Customer-facing booking IDs have independent, server-allocated sequences.
 let numberingLoading=false;
 async function bookingNumbering(){
  if(numberingLoading||currentUser?.role!=='Owner')return;
  const hotel=DB_KEY;numberingLoading=true;
  try {
   const cfg=await window.dmCoreQuery('dm_get_booking_numbering',{p_hotel:hotel});
   if(DB_KEY!==hotel)return;
   const d=document.createElement('dialog');d.className='dm-numbering';
   d.setAttribute('aria-labelledby','dm-numbering-heading');
   const f=document.createElement('form'),head=document.createElement('header'),body=document.createElement('section'),footer=document.createElement('footer');
   const title=txt('h5','Booking ID settings','m-0');title.id='dm-numbering-heading';
   const close=btn('',()=>d.close(),'btn-close');close.setAttribute('aria-label','Close');
   head.append(title,close);
   const field=(name,label,type,value)=>{
    const l=txt('label',label),i=document.createElement('input');
    i.type=type;i.name=name;i.value=value;i.required=true;i.className='form-control mt-1';
    l.append(i);body.append(l);return i;
   };
   const prefix=field('prefix','Prefix','text',cfg.prefix);prefix.maxLength=25;prefix.placeholder='HBG-';prefix.autocomplete='off';
   const digits=field('digits','Minimum number of digits','number',cfg.digits);digits.min=3;digits.max=10;digits.step=1;
   const next=field('nextNumber','Next booking number','number',cfg.nextNumber);next.min=cfg.nextNumber;next.max=999999999999;next.step=1;
   const panel=txt('div','','dm-numbering-preview'),preview=txt('strong','');
   preview.setAttribute('aria-live','polite');
   const error=txt('p','','text-danger small mb-2');
   const note=txt('p','Existing booking IDs will not change.','text-muted small');
   function values(){const p=prefix.value.trim().toUpperCase(),n=Number(next.value),width=Number(digits.value);if(!/^[A-Z0-9][A-Z0-9/_-]{0,23}[-/_]$/.test(p)||!Number.isInteger(width)||width<3||width>10||!Number.isSafeInteger(n)||n<cfg.nextNumber||n>999999999999)return null;return {p,n,width};}
   function update(){const v=values();preview.textContent='Next Booking ID: '+(v?v.p+String(v.n).padStart(v.width,'0'):'—');}
   [prefix,digits,next].forEach(i=>i.addEventListener('input',update));update();
   const save=txt('button','Save','btn btn-primary me-2');save.type='submit';
   const cancel=btn('Cancel',()=>d.close(),'btn btn-outline-secondary');
   error.setAttribute('role','alert');save.classList.remove('me-2');
   prefix.parentNode.append(txt('small','End with a hyphen (-), slash (/) or underscore (_).','text-muted'));
   panel.append(preview,note);body.append(panel,error);footer.append(cancel,save);
   f.append(head,body,footer);d.append(f);document.body.append(d);
   d.addEventListener('close',()=>d.remove(),{once:true});d.addEventListener('cancel',ev=>{if(save.disabled)ev.preventDefault();});
   f.onsubmit=async ev=>{ev.preventDefault();error.textContent='';const v=values();if(!v){error.textContent='Use a prefix ending in -, / or _, 3–10 digits and a next number at or above the current sequence.';return;}
    if(DB_KEY!==hotel){d.close();return;}
    close.disabled=save.disabled=cancel.disabled=true;save.textContent='Saving…';
    try {await window.dmCoreQuery('dm_set_booking_numbering',{p_hotel:hotel,p_prefix:v.p,p_digits:v.width,p_next_number:v.n});d.close();showToast('Booking ID settings saved successfully.');}
    catch(e){if(e.message?.startsWith('DM_VALIDATION:'))error.textContent=e.message.replace(/^DM_VALIDATION:/,'');else window.dmSupportError(e,'booking numbering');}
    finally{close.disabled=save.disabled=cancel.disabled=false;save.textContent='Save';}
   };
   d.showModal();
  }catch(e){window.dmSupportError(e,'booking numbering');}finally{numberingLoading=false;}
 }
 const baseBusiness=dmBusinessHub;
 dmBusinessHub=()=>{baseBusiness();const grid=get('page-business')?.querySelector('.dmv-settings-grid');if(grid){const c=btn('GST registration & room tax',taxConfig,'dmv-settings-card');grid.append(c);for(const card of grid.querySelectorAll('button'))if(!/business profile|GST registration & room tax|F&B GST settings|automatic invoice delivery/i.test(card.textContent)){card.disabled=true;card.title='Integration not yet available';}
  if(currentUser?.role==='Owner'){const card=btn('',bookingNumbering,'dmv-settings-card');card.innerHTML='<i class="bi bi-hash"></i><span><b>Booking ID settings</b><small>Set prefix and automatic numbering</small></span><i class="bi bi-chevron-right"></i>';grid.append(card);}
 }};
 // Block unsupported legacy navigation/actions rather than presenting fake saved results.
 const allowed=new Set(['dashboard','rooms','guests','bookings','billing','reports','business']);
 async function serverReport(){
  const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  form('Server revenue and trial balance',[{name:'from',label:'From',type:'date',value:day.slice(0,8)+'01'},{name:'to',label:'To',type:'date',value:day}],async v=>{
   const a=await window.dmCoreQuery('dm_core_summary',{p_hotel:DB_KEY,p_from:v.from,p_to:v.to});
   const t=await window.dmCoreQuery('dm_core_trial_balance',{p_hotel:DB_KEY,p_to:v.to});
   const d=document.createElement('dialog');d.className='dm-add-dialog';d.style.maxWidth='95vw';d.append(txt('h5','Server reports: '+v.from+' – '+v.to));
   for(const [label,key] of [['Room revenue','roomRevenuePaise'],['Configured tax','taxPaise'],['Invoice totals','invoiceTotalPaise'],['Manual receipts','receiptsPaise'],['Outstanding now (all dates)','outstandingCurrentPaise']])d.append(txt('p',label+': '+inr(a[key]/100)));
   d.append(txt('h6','Trial balance through '+v.to));
   for(const r of t)d.append(txt('p',r.account+' · Dr '+inr(r.debit_paise/100)+' · Cr '+inr(r.credit_paise/100),'small'));
   d.append(btn('Close',()=>d.close()));document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
  });
 }
 const baseShow=showPage;showPage=page=>{
  if(!allowed.has(page))return notice();
  window.dmCoreView(()=>baseShow(page));
  if(page==='reports'&&!get('dmCoreReportButton')){const b=btn('Server revenue & trial balance',serverReport,'btn btn-primary btn-sm my-2');b.id='dmCoreReportButton';get('page-reports')?.prepend(b);}
 };
 openGST=notice;openChannels=notice;openOTASettings=notice;
 const basePerms=applyPermissionsToUI;applyPermissionsToUI=()=>{basePerms();for(const nav of document.querySelectorAll('.nav-link[data-page]'))if(!allowed.has(nav.dataset.page)){nav.style.opacity='.48';nav.title='Backend integration pending';}};
 window.dmCoreTaxConfig=taxConfig;
 // A scoped staff command interface; no owner-only snapshot is loaded or returned.
 window.dmCoreStaffPanel=(host,hotel,rpc,choose,logout,onlyModule)=>{
  const perms=hotel.permissions||{};const permits=(module,action)=>(!onlyModule||onlyModule===module)&&(perms[module]||[]).includes('view')&&(perms[module]||[]).includes(action);
  const region=document.createElement('div');region.style.maxHeight='45vh';region.style.overflow='auto';
  async function view(reg){
   const result=await rpc('dm_read_register',{p_hotel:hotel.id,p_register:reg,p_limit:50});region.replaceChildren();
   for(const row of result.rows){const div=txt('div','','border rounded p-2 mb-2');const items=reg==='rooms'?[row.id,row.number,row.type,row.status]:reg==='guests'?[row.id,row.name,row.city]:reg==='bookings'?[dmBookingReference(row),'Record #'+row.id,row.checkIn,row.checkOut,row.status]:reg==='invoices'?[row.id,row.invoiceNumber,inr(row.total),inr(row.outstanding)]:[row.id,inr(row.amount),row.mode,row.date];div.textContent=items.join(' · ');region.append(div);}
   if(!result.rows.length)region.append(txt('p','No records.'));
   if(result.total>50)region.append(txt('p','Showing first 50 records.','text-muted small'));
  }
  const run=async(action,input,reg)=>{const result=await window.dmCoreCommand(action,input,hotel.id);if(reg)await view(reg);if(action==='booking.create')bookingSuccess('Booking Created Successfully','Booking '+dmBookingReference(result)+'\n'+input.checkIn+' – '+input.checkOut,{kind:'booking'});else if(action==='booking.checkin')bookingSuccess('Guest Checked In Successfully','Booking '+dmBookingReference(result),{kind:'checkin'});else showToast(({'booking.checkout':'Guest checked out successfully.','booking.cancel':'Booking cancelled successfully.','room.create':'Room added successfully.','guest.create':'Guest created successfully.','payment.record':'Payment recorded successfully.','payment.advance':'Advance recorded successfully.','invoice.issue':'Invoice issued successfully.'})[action]||'Record updated successfully.');};
  const fieldId={name:'id',label:'Record ID',type:'number',min:1};
  const action=(module,permission,label,fields,transform,act,reg)=>{if(permits(module,permission))host.append(btn(label,()=>form(label,fields,v=>run(act,transform(v),reg)),'btn btn-outline-primary btn-sm m-1'));};
  for(const [reg,mod] of [['rooms','rooms'],['guests','guests'],['bookings','bookings'],['invoices','billing'],['payments','paymentManagement']])if(permits(mod,'view'))host.append(btn('View '+reg,()=>view(reg).catch(e=>showToast(e.message,true)),'btn btn-outline-secondary btn-sm m-1'));
  action('rooms','create','Add room',[{name:'number',label:'Room number'},{name:'type',label:'Room type',value:'Standard'},{name:'rate',label:'Nightly rate ₹',type:'number',step:'0.01'},{name:'floor',label:'Floor',type:'number',value:1}],v=>({number:v.number,type:v.type,ratePaise:paise(v.rate),floor:int(v.floor,'floor')}),'room.create','rooms');
  action('rooms','delete','Archive room',[fieldId],v=>({id:int(v.id,'ID')}),'room.archive','rooms');
  action('rooms','edit','Set room status',[fieldId,{name:'status',label:'Status',options:[['vacant','Vacant'],['cleaning','Cleaning'],['maintenance','Maintenance']]}],v=>({id:int(v.id,'ID'),status:v.status}),'room.status','rooms');
  action('guests','create','Register guest',[{name:'name',label:'Guest name'},{name:'mobile',label:'Mobile (test only)',required:false},{name:'city',label:'City',required:false},{name:'idLast4',label:'ID last 4 (test only)',required:false}],v=>v,'guest.create','guests');
  action('guests','delete','Archive guest',[fieldId],v=>({id:int(v.id,'ID')}),'guest.archive','guests');
  action('bookings','create','New reservation',[{name:'roomId',label:'Room ID',type:'number',min:1},{name:'guestId',label:'Guest ID',type:'number',min:1},{name:'checkIn',label:'Check-in',type:'date'},{name:'checkOut',label:'Check-out',type:'date'},{name:'numGuests',label:'Number of guests',type:'number',min:1,value:1}],v=>({...v,roomId:int(v.roomId,'room ID'),guestId:int(v.guestId,'guest ID'),numGuests:int(v.numGuests,'guests')}),'booking.create','bookings');
  for(const [label,act] of [['Check in','booking.checkin'],['Check out','booking.checkout'],['Cancel reservation','booking.cancel']])action('bookings','edit',label,[fieldId],v=>({id:int(v.id,'booking ID')}),act,'bookings');
  action('billing','create','Issue room invoice',[{name:'bookingId',label:'Booking ID',type:'number',min:1},{name:'discount',label:'Discount ₹',type:'number',step:'0.01',value:0}],v=>({bookingId:int(v.bookingId,'booking ID'),discountPaise:paise(v.discount)}),'invoice.issue','invoices');
  action('paymentManagement','create','Record receipt',[{name:'invoiceId',label:'Invoice ID',type:'number',min:1},{name:'amount',label:'Amount ₹',type:'number',step:'0.01'},{name:'mode',label:'Mode',options:modes},{name:'reference',label:'Reference (non-cash required)',required:false}],v=>({invoiceId:int(v.invoiceId,'invoice ID'),amountPaise:paise(v.amount),mode:v.mode,reference:v.reference}),'payment.record','payments');
  host.append(region);if(!onlyModule)host.append(btn('Choose hotel',choose,'btn btn-outline-secondary m-1'),btn('Sign out',logout,'btn btn-outline-danger m-1'));else {const reg={rooms:'rooms',guests:'guests',bookings:'bookings',billing:'invoices',paymentManagement:'payments'}[onlyModule];if(reg&&permits(onlyModule,'view'))void view(reg).catch(e=>window.dmSupportError(e,'Load '+reg));}
 };
})();
