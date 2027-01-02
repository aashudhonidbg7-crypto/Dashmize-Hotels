/* Keep Bootstrap in charge of keyboard navigation and dismissals. */
(()=>{
'use strict';
document.addEventListener('shown.bs.dropdown',event=>{
 const trigger=event.target;
 if(!trigger.closest('.v3-actions'))return;
 const menu=trigger.nextElementSibling;
 if(!menu?.showPopover)return;
 menu.popover='manual';
 menu.classList.add('dm-float-menu');
 menu.showPopover();
 const rect=trigger.getBoundingClientRect(),gap=5;
 const y=rect.bottom+gap+menu.offsetHeight<=innerHeight?rect.bottom+gap:Math.max(4,rect.top-menu.offsetHeight-gap);
 const x=Math.max(4,Math.min(rect.right-menu.offsetWidth,innerWidth-menu.offsetWidth-4));
 menu.style.setProperty('--menu-x',x+'px');menu.style.setProperty('--menu-y',y+'px');
 const ctrl=new AbortController(),hide=()=>bootstrap.Dropdown.getInstance(trigger)?.hide();
 window.addEventListener('resize',hide,{signal:ctrl.signal});
 document.addEventListener('scroll',e=>{if(!menu.contains(e.target))hide();},{capture:true,signal:ctrl.signal});
 trigger.addEventListener('hidden.bs.dropdown',()=>{
  ctrl.abort();menu.hidePopover();menu.removeAttribute('popover');menu.classList.remove('dm-float-menu');
  menu.style.removeProperty('--menu-x');menu.style.removeProperty('--menu-y');
 },{once:true});
});
// Use the same authenticated command and full guest schema as the edit dialog.
window.dmGuestPayload=function guestPayload(g){
 const input={id:g.id,idLast4:String(g.idNum||'').slice(-4)};
 for(const k of ['name','mobile','address','email','city','district','state','idType','gstin'])input[k]=g[k]||'';
 return input;
}
const render=renderGuests;
renderGuests=function(){
 render();
 const body=document.getElementById('guestTableBody'),hotel=DB_KEY;
 if(!body)return;
 const upload=document.getElementById('dmGuestSheet');if(upload){upload.hidden=!can('guests','create');window.dmUploadMenu(upload,'guests');}
 const table=body.closest('table'),admin=currentUser?.role==='Owner'&&can('guests','delete'),edit=can('guests','edit');
 const tools=document.getElementById('guestSearch')?.parentElement;
 document.getElementById('dmGuestBatch')?.remove();
 table.querySelector('[data-batch-head]')?.remove();
 const selected=new Set(),bar=document.createElement('div');
 bar.id='dmGuestBatch';bar.hidden=true;
 const all=document.createElement('input');all.type='checkbox';all.setAttribute('aria-label','Select displayed guests');
 if(admin||edit){
  const th=document.createElement('th');th.dataset.batchHead='';th.append(all);table.tHead.rows[0].prepend(th);
  tools?.append(bar);
 }
 const count=document.createElement('span');bar.append(count);
 const active=()=>hotel===DB_KEY&&document.getElementById('dmGuestBatch')===bar;
 const choices=[];
 const sync=()=>{
  count.textContent=selected.size+' selected';bar.hidden=!selected.size;
  all.checked=!!choices.length&&selected.size===choices.length;all.indeterminate=selected.size>0&&!all.checked;
 };
 all.onchange=()=>{const checked=all.checked;for(const c of choices){c.checked=checked;c.onchange();}};
 async function apply(list,key,value){
  let done=0;
  try{
   for(const g of list){
    if(!active()||!can('guests',key?'edit':'delete')||(!key&&currentUser?.role!=='Owner'))throw Error();
    await dmCoreCommand(key?'guest.edit':'guest.archive',key?{...dmGuestPayload(g),[key]:value}:{id:g.id},hotel);done++;
   }
   showToast(done+' guest records '+(key?'updated':'archived')+'.');
  }catch(e){showToast(done+' confirmed. '+(e.userSafe?e.message:'Refresh and check the remaining records.'),true);}
  finally{if(DB_KEY===hotel)dmCoreView(()=>renderGuests());}
 }
 function action(label,fn){
  const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent=label;b.onclick=fn;bar.append(b);
 }
 if(edit)action('Bulk edit',async()=>{
  const city=prompt('New city for the selected guests');if(!city?.trim()||!active())return;
  const list=[...selected];if(await dashmizeDeleteConfirm('Update city for '+list.length+' guests?',city.trim()))await apply(list,'city',city.trim());
 });
 if(admin)action('Delete selected',async()=>{
  const list=[...selected];if(list.some(g=>DB.bookings.some(b=>b.guestId===g.id)))return showToast('Deselect guests with booking history.',true);
  if(await dashmizeDeleteConfirm('Archive '+list.length+' guests?','Booking history is preserved.'))await apply(list);
 });
 for(const tr of body.rows){
  const link=tr.querySelector('.guest-name-link');if(!link)continue;
  const g=DB.guests.find(x=>Number(x.id)===Number(link.getAttribute('onclick')?.match(/\d+/)?.[0]));if(!g)continue;
  const mobile=link.closest('td').nextElementSibling;
  if(edit){
   for(const [node,key] of [[link,'name'],[mobile,'mobile']]){
    node.title='Click to edit · Enter to save · Esc to cancel';
    node.onclick=e=>{
     if(e.target.matches('input')||!active()||!can('guests','edit'))return;
     const input=document.createElement('input');input.className='form-control form-control-sm';input.value=g[key]||'';input.maxLength=key==='name'?160:16;
     input.setAttribute('aria-label','Edit guest '+key);node.hidden=true;if(node.tagName==="TD"){node.hidden=false;node.replaceChildren(input);}else node.after(input);
     const restore=()=>{input.onblur=null;node.hidden=false;input.remove();if(node.tagName==="TD")node.textContent=g[key]||"";};
     input.onblur=restore;input.onkeydown=async ev=>{
      ev.stopPropagation();if(ev.key==='Escape')restore();
      if(ev.key!=='Enter'||ev.isComposing)return;
      ev.preventDefault();const v=input.value.trim();
      if(key==='name'?!v:v&&!/^\+?\d{7,15}$/.test(v))return showToast('Check guest '+key+'.',true);
      restore();if(v!==g[key])await apply([g],key,v);
     };
     input.focus();input.select();
    };
   }
   const profile=document.createElement('button');profile.className='btn btn-sm';profile.innerHTML='<i class="bi bi-person"></i>';profile.title='Guest details';profile.onclick=()=>guestOpenDetails(g.id);link.after(profile);
  }
  if(admin||edit){
   const cell=tr.insertCell(0),box=document.createElement('input');box.type='checkbox';box.setAttribute('aria-label','Select '+g.name);choices.push(box);
   box.onchange=()=>{if(box.checked)selected.add(g);else selected.delete(g);sync();};cell.append(box);
  }
 }
};
})();
window.dmUploadMenu=(button,module,documents)=>{
 if(!button)return;
 if(button.parentElement.dataset.uploadMenu){button.parentElement.hidden=button.hidden;return;}
 const wrapper=document.createElement('div'),menu=document.createElement('div');
 wrapper.dataset.uploadMenu=module;wrapper.className='dropdown d-inline-block';wrapper.hidden=button.hidden;button.before(wrapper);wrapper.append(button,menu);
 button.className='btn btn-primary dropdown-toggle';button.innerHTML='<i class="bi bi-upload me-1"></i> Upload ';button.dataset.bsToggle='dropdown';button.onclick=null;button.removeAttribute('onclick');
 menu.className='dropdown-menu dropdown-menu-end';
 function add(label,click){const a=document.createElement('button');a.type='button';a.className='dropdown-item';a.textContent=label;a.onclick=click;menu.append(a);}
 add('Upload Excel',()=>dmOpenExcelImport(module));
 if(documents)add('Upload image or PDF',documents);
 else add('Upload history',()=>{
  const d=document.createElement('dialog'),close=document.createElement('button');d.className='dm-ops-dialog';close.textContent='Back';close.className='btn btn-light';close.onclick=()=>d.close();d.onclose=()=>d.remove();d.append(close);document.body.append(d);d.showModal();dmSheetHistory(d,module);
 });
};
function dmCreated(value){
 if(!value||!Number.isFinite(Date.parse(value)))return '—';
 return new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true});
}
const dmUserFilters=new Map();
function dmUserFilterMatches(key,r){
 const state=dmUserFilters.get(key);
 return !state||state.hotel!==DB_KEY||state.name===(r.creator_label||'Unknown');
}
function dmChooseCreator(button,key){
 const rows=key==='booking'?DB.bookings:fbData().orders;
 const set=name=>{if(name)dmUserFilters.set(key,{name,hotel:DB_KEY});else dmUserFilters.delete(key);
  if(key==='booking'){bookingPage=0;bookingMarked.clear();renderBookings();}
  else{fbPage=0;fbSelected.clear();fbRender();}
 };
 bookingPopup(button,[['All users',()=>set(null)],...[...new Set(rows.map(r=>r.creator_label||'Unknown'))].sort().map(name=>[name,()=>set(name)])]);
}
function dmUserHeading(key){
 return 'User <button type="button" class="booking-funnel" aria-label="Filter user" onclick="dmChooseCreator(this,\''+key+'\')"><i class="bi bi-funnel"></i></button>';
}
// Replace only the display content during editing. Persist through normal commands.
function dmInline(cell,initial,label,save){
 if(cell.querySelector('input'))return;
 const original=[...cell.childNodes],input=document.createElement('input');
 input.className='form-control form-control-sm';input.setAttribute('aria-label',label);
 input.value=initial??'';cell.replaceChildren(input);
 const reset=()=>{input.onblur=null;cell.replaceChildren(...original);};
 input.onblur=reset;
 input.onkeydown=async e=>{
  e.stopPropagation();
  if(e.key==='Escape')return reset();
  if(e.key!=='Enter'||e.isComposing)return;
  e.preventDefault();const value=input.value.trim();reset();
  if(value===String(initial??''))return;
  try{await save(value);}
  catch(err){if(!err.reported)showToast(err.userSafe?err.message:'Check the value and refresh the record.',true);}
 };
 input.focus();input.select();
}
function dmRegisterEditors(root,config,columns,page){
 const key=config.key,stock=key.startsWith('stock-live-'),bill=['expense-all','expense-pending'].includes(key);
 if(!stock&&!bill)return;
 const hotel=DB_KEY,module=stock?'inventory':'expenses';
 if(!can(module,'edit'))return;
 const editable=stock?['name','sku','category','hsn_sac']:['invoice_ref','category'];
 root.querySelectorAll('tbody tr').forEach((tr,i)=>{
  const r=page[i];if(!r||(stock?!r.active:!['draft','rejected'].includes(r.status)))return;
  columns.forEach((col,j)=>{
   if(!editable.includes(col.key))return;
   const cell=tr.cells[j+Number(!!config.selectable)];if(!cell)return;
   cell.classList.add('dm-inline');cell.title='Click to edit · Enter to save';
   cell.onclick=e=>{
    if(e.target.tagName==='INPUT')return;
    dmInline(cell,r[col.key],col.label,async value=>{
     if(DB_KEY!==hotel||!can(module,'edit')||!cell.isConnected)return;
     const x={...r,[col.key]:value};
     const payload=stock?{id:x.id,name:x.name,unit:x.unit,sku:x.sku||'',category:x.category||'',hsnSac:x.hsn_sac||'',costPaise:x.cost_paise,reorderMilli:x.reorder_milli}:
      {id:x.id,vendorId:x.vendor_id,purchaseId:x.purchase_id||0,invoiceRef:x.invoice_ref,invoiceDate:x.invoice_date,dueDate:x.due_date||'',category:x.category,description:x.description||'',lineItems:x.line_items||[],taxablePaise:x.taxable_paise,cgstPaise:x.cgst_paise,sgstPaise:x.sgst_paise,igstPaise:x.igst_paise};
     await dmCoreCommand(stock?'stock.edit':'expense.edit',payload,hotel);
     if(DB_KEY===hotel){Object.assign(r,x);cell.textContent=value;showToast('Changes saved.');}
    });
   };
  });
 });
}
function dmGuestNameEdit(cell,id){
 const guest=DB.guests.find(g=>g.id===id),hotel=DB_KEY;
 if(!guest||!can('guests','edit'))return;
 dmInline(cell,guest.name,'Guest name',async name=>{
  if(!name)return showToast('Guest name is required.',true);
  if(!cell.isConnected||DB_KEY!==hotel||!can('guests','edit'))return;
  await dmCoreCommand('guest.edit',{...dmGuestPayload(guest),name},hotel);
  if(DB_KEY===hotel)dmCoreView(()=>{renderBookings();showToast('Guest name updated.');});
 });
}
