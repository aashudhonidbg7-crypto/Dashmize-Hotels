/* Private booking uploads and manual OTA reservation management. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
let busy=false,review=null,seq=0;
const fail=(e,action)=>{if(e?.userSafe||String(e?.message).startsWith('DM_VALIDATION:'))showToast(String(e.message).replace(/^DM_VALIDATION:/,''),true);else if(!e?.reported)window.dmSupportError(e,action);};
const invalid=message=>Object.assign(Error(message),{userSafe:true});
const fileType=f=>f.type||(/\.pdf$/i.test(f.name)?'application/pdf':/\.png$/i.test(f.name)?'image/png':/\.webp$/i.test(f.name)?'image/webp':'image/jpeg');
async function refresh(hotel=DB_KEY){
 const token=++seq;
 const rows=await window.dmCoreQuery('dm_booking_uploads',{p_hotel:hotel});
 if(token!==seq||hotel!==DB_KEY)return false;
 bookingUploads.set(uploadKey(),rows.map(r=>({id:r.id,file:{name:r.file_name,size:Number(r.file_size),type:r.mime_type},time:new Date(r.created_at).toLocaleString(),status:r.status==='saved'?'Saved':'Needs review',uploader:r.uploader,bulk:r.bulk})));
 bookingSelected.clear();
 if($('bookingUploadList')&&bookingUploadTab!=='review')renderBookingUploads();
 return true;
}
const originalOpen=openBulkBooking;
openBulkBooking=(bulk=false)=>{
 if(currentUser?.role!=='Owner')return showToast('Owner access required.',true);
 review=null;bookingUploads.set(uploadKey(),[]);originalOpen(bulk);
 const drop=$('bookingDrop');if(!drop)return;
 drop.querySelector('span').textContent='PDF, JPG, PNG or WEBP · Up to 10 MB each';
 const input=drop.querySelector('input');
 const bar=drop.closest('.booking-upload').firstElementChild;
 const history=document.createElement('button');history.type='button';history.id='dmBookingHistoryTab';history.className='btn btn-link';history.textContent='History';history.onclick=()=>bookingTab('history');bar.insertBefore(history,$('bookingQueueTab'));$('bookingUploadsTab').textContent='Upload';
 const start=window.dmMountDocumentUpload({input,zone:drop,original:drop.closest('.booking-upload'),limit:20,
  hotel:()=>DB_KEY,canStart:()=>!busy&&can('bookings','create'),context:()=>bookingBulkMode,setBusy:v=>{busy=v;},
  put:(id,file)=>window.dmBookingFile('put',id,file),
  register:(hotel,bulk,id,file,type)=>window.dmCoreQuery('dm_booking_upload_register',{p_hotel:hotel,p_id:id,p_name:file.name,p_size:file.size,p_type:type,p_bulk:bulk}),
  exists:async(hotel,id)=>(await window.dmCoreQuery('dm_booking_uploads',{p_hotel:hotel})).some(r=>r.id===id),
  refresh,done:(_,hotel)=>{if(DB_KEY===hotel)bookingTab('queue');else fbClose();}
 });
 bookingFiles=files=>start([...files]);
 $('bookingUploadList').textContent='Loading…';
 refresh().catch(e=>{if($('bookingUploadList'))$('bookingUploadList').textContent='Unable to load documents.';fail(e,'booking.documents.list');});
};
const oldBookingTab=bookingTab;
bookingTab=tab=>{oldBookingTab(tab);
 const bar=$('bookingUploadsTab').parentElement;
 bar.querySelectorAll('button').forEach(b=>b.hidden=tab==='review');
 if(tab==='review'){const back=document.createElement('button');back.className='btn btn-light';back.textContent='← Back';back.onclick=()=>{back.remove();bookingTab('queue');};bar.append(back);}
 $('dmBookingExcelHistory')?.remove();
 if(tab==='history'){const host=document.createElement('div');host.id='dmBookingExcelHistory';$('bookingUploadList').before(host);dmSheetHistory(host,'bookings');}
 const modal=$('v2Modal');modal.classList.toggle('dm-compact-upload-active',tab==='uploads');$('dmBookingHistoryTab')?.classList.toggle('active',tab==='history');$('bookingQueueTab')?.classList.toggle('active',['queue','review'].includes(tab));};
bookingViewFile=async (i,download=false)=>{
 const record=uploadList()[i],hotel=DB_KEY;if(!record)return;
 try{const blob=await window.dmBookingFile('get',record.id);if(hotel!==DB_KEY)return;if(download)return fbSaveBlob(blob,record.file.name);
 const d=document.createElement('dialog'),back=document.createElement('button'),pane=document.createElement('div');
 d.className='dm-ops-dialog';back.textContent='Back';back.className='btn btn-light';back.onclick=()=>d.close();d.onclose=()=>d.remove();d.append(back,pane);document.body.append(d);d.showModal();await dmViewDocument(pane,blob,record.file.name);}catch(e){fail(e,'booking.documents.view');}
};
bookingDeleteFiles=async indices=>{
 if(busy||!can('bookings','delete'))return;
 const hotel=DB_KEY,records=[...new Set(indices)].map(i=>uploadList()[i]).filter(r=>r&&r.status!=='Saved');
 if(!records.length||!await dashmizeDeleteConfirm('Delete documents?',`Delete ${records.length} unsaved document(s)?`))return;
 if(hotel!==DB_KEY)return;
 busy=true;
 try{for(const r of records){await window.dmCoreQuery('dm_booking_upload_discard',{p_hotel:hotel,p_id:r.id});if(hotel===DB_KEY)await window.dmBookingFile('delete',r.id).catch(()=>{});}if(hotel===DB_KEY){await refresh(hotel);showToast('Documents deleted successfully.');}}
 catch(e){if(hotel===DB_KEY)await refresh(hotel).catch(()=>{});fail(e,'booking.documents.discard');}finally{busy=false;}
};
reviewBookingUpload=async i=>{
 const record=uploadList()[i],hotel=DB_KEY;if(busy||!record||record.status==='Saved')return;
 busy=true;
 try{
  const file=await window.dmBookingFile('get',record.id);if(hotel!==DB_KEY||!$('bookingReview'))return;
  review={id:record.id,hotel,bulk:record.bulk,name:record.file.name};
  registerFiles=[new File([file],record.file.name,{type:record.file.type})];
  bookingTab('review');$('bookingFileSelect').innerHTML='<option></option>';$('bookingFileSelect').options[0].textContent=record.file.name;
  const button=$('bookingReview').querySelector('button[onclick="addBulkRow()"]');
  if(button)button.hidden=!record.bulk;
  else if(record.bulk){const b=document.createElement('button');b.className='btn btn-outline-primary mt-3';b.textContent='+ Add another row';b.onclick=()=>addBulkRow();b.id='dmBookingAddRow';$('bulkRows').after(b);}
  const extra=$('dmBookingAddRow');if(extra)extra.hidden=!record.bulk;
  $('bulkRows').replaceChildren();addBulkRow();
  $('bookingExtractStatus').textContent='Review and confirm the booking details.';
  bookingPreview();
 }catch(e){fail(e,'booking.documents.review');}finally{busy=false;}
};
// Browser-native PDF viewer; never sends a guest's file to an external extraction service.
bookingPreview=()=>{const file=registerFiles[0],pane=$('bookingPreview');if(!file||!pane)return;if(registerURL)URL.revokeObjectURL(registerURL);registerURL=null;bookingPdf=null;const toolbar=pane.previousElementSibling;if(toolbar)toolbar.hidden=true;void window.dmViewDocument(pane,file,file.name);};
const baseRow=addBulkRow;
addBulkRow=data=>{
 if(!review)return;
 if(!review.bulk&&$('bulkRows').children.length)return;
 baseRow(data);
 const row=$('bulkRows').lastElementChild;if(!row)return;
 row.querySelector('[data-field="idNum"]').maxLength=4;
 row.querySelector('[data-field="idNum"]').closest('label').firstChild.textContent='ID last 4 characters';
 row.querySelector('[data-field="rate"]').readOnly=true;
 row.querySelector('[data-field="package"]').closest('label').hidden=true;
 row.querySelector('[data-field="roomId"]').querySelectorAll('option').forEach(o=>{if(DB.rooms.find(r=>r.id===Number(o.value))?.archived)o.remove();});
 row.querySelector('[data-field="guestId"]').querySelectorAll('option').forEach(o=>{if(DB.guests.find(g=>g.id===Number(o.value))?.archived)o.remove();});
 row.querySelectorAll('[data-tax]').forEach(o=>o.closest('label').hidden=true);
 row.querySelector('.booking-total').closest('label').firstChild.textContent='Stay amount (before tax)';
 bookingTotal(row);
};
bookingTotal=row=>{
 const r=bookingValues(row),room=DB.rooms.find(x=>x.id===Number(r.roomId)),rate=Number(room?.rate)||0,nights=Math.max(0,(Date.parse(r.checkOut)-Date.parse(r.checkIn))/86400000)||0;
 row.querySelector('[data-field="rate"]').value=rate||'';
 row.querySelector('.booking-total').textContent=inr(nights*rate);
};
commitBulkBookings=async()=>{
 if(busy||!review||review.hotel!==DB_KEY)return;
 const hotel=DB_KEY,doc=review,container=$('bulkRows'),button=$('bookingReview').querySelector('button[onclick="commitBulkBookings()"]');
 try{
  const rows=[...container.children].map(bookingValues);
  if(!rows.length||rows.length>20||(!doc.bulk&&rows.length!==1))throw invalid('Enter the booking details.');
  const data=rows.map(r=>{
   if(!r.roomId||!r.checkIn||!r.checkOut||r.checkIn<todayISO()||r.checkOut<=r.checkIn||!Number.isInteger(Number(r.numGuests))||Number(r.numGuests)<1||Number(r.numGuests)>30)throw invalid('Check the room, dates and guest count.');
   if(!r.guestId&&(!r.name||!/^\d{10}$/.test(r.mobile)||r.idNum.length>4))throw invalid('Enter guest name, mobile number and ID last four characters only.');
   return {roomId:Number(r.roomId),checkIn:r.checkIn,checkOut:r.checkOut,numGuests:Number(r.numGuests),...(r.guestId?{guestId:Number(r.guestId)}:{guest:{name:r.name,mobile:r.mobile,address:r.address,idType:r.idType,idLast4:r.idNum}})};
  });
  busy=true;button.disabled=true;button.textContent='Saving…';
  const result=await window.dmCoreCommand('document.review',{id:doc.id,rows:data});
  if(hotel!==DB_KEY)return;
  review=null;window.dmCoreView(()=>{renderGuests();renderBookings();});fbAfterClose(()=>bookingSuccess('Document Saved Successfully',`${result.count} booking(s) created · ${doc.name}`,{kind:'document',actions:[{label:'View Bookings',run:()=>showPage('bookings')}]}));
 }catch(e){fail(e,'booking.documents.save');}
 finally{busy=false;if(button){button.disabled=false;button.textContent='Save bookings';}}
};
if($('v2Modal'))$('v2Modal').addEventListener('hidden.bs.modal',()=>{review=null;++seq;if(registerURL){URL.revokeObjectURL(registerURL);registerURL=null;}registerFiles=[];});
window.dmNewOnlineBooking=()=>{
 const hotel=DB_KEY;if(!can('bookings','create'))return;
 fbAfterClose(()=>{if(hotel!==DB_KEY)return;resetBookingForm();$('b_source').value='Booking.com';toggleSourceBookingId();bootstrap.Modal.getOrCreateInstance($('bookingModal')).show();});
};
openChannels=()=>{
 if(!can('bookings','view'))return;
 const rows=onlineRows();
 previewModal('Online Bookings',`<div class="d-flex justify-content-end gap-2 mb-3">${can('bookings','create')?'<button class="btn btn-primary" onclick="dmNewOnlineBooking()">+ Add online booking</button>':''}${can('bookings','export')?'<button class="btn btn-outline-secondary" onclick="exportOnlineBookings()">Export</button>':''}</div><div class="booking-channel-grid">${Object.entries(bookingChannelLogos).map(([c,logo])=>`<div class="booking-channel"><img class="ota-logo" src="${logo}?v=3" alt="${safeText(c)}"><small>${rows.filter(b=>String(b.source).toLowerCase()===c.toLowerCase()).length} reservation${rows.filter(b=>String(b.source).toLowerCase()===c.toLowerCase()).length===1?'':'s'}</small><span>Not connected</span></div>`).join('')}</div><h6 class="mt-3">Incoming reservations</h6><div class="booking-file-table"><table><thead><tr><th>Channel</th><th>Reservation ID</th><th>Guest</th><th>Arrival</th><th>Departure</th><th>Actions</th></tr></thead><tbody><tr><td colspan="6">No incoming reservations</td></tr></tbody></table></div><h6 class="mt-3">Reservation history</h6><div class="booking-file-table"><table><thead><tr>${['Channel','Reservation ID','Guest','Mobile','Room','Arrival','Departure','Guests','Amount (excl. GST)','GST','Status'].map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${rows.map(b=>`<tr>${onlineCells(b).map((v,i)=>`<td>${safeText(i===9?'—':i===8?inr(v):v??'—')}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="11">No online reservations yet</td></tr>'}</tbody></table></div>`);
};
})();
