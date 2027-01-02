/* Dashmize review: reusable UI, compact registers, safe confirmations.
 * Local review data is scoped to the current organisation. No network calls. */
const dmvToday = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
function dmvId(){return globalThis.crypto?.randomUUID?.()||'id-'+Date.now()+'-'+Math.random().toString(36).slice(2);}
function dmvEscape(v){return safeText(String(v??''));}
function dmvData(){
  if(!DB.reviewV22) DB.reviewV22={};
  const d=DB.reviewV22;
  for(const k of ['banquets','restaurants','tables','reservations','resourceBills','tasks','activity','stockItems','stockMoves','purchaseOrders','journal','accounts','periods','audits','communication','fixedAssets'])d[k] ||= [];
  d.settings ||= {};return d;
}
function dmvSave(){try{saveDB(DB);return true;}catch(e){showToast('Unable to save browser data. Please check available storage.',true);return false;}}
function dmvLog(area,action,ref=''){dmvData().activity.push({id:dmvId(),area,action,ref:String(ref),date:new Date().toISOString(),by:currentUser?.name||currentUser?.username||'Staff'});}
function dmvStatus(v){const text=String(v||'—'), key=text.toLowerCase().replaceAll(' ','_');return '<span class="dmv-status '+dmvEscape(key)+'">'+dmvEscape(text.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()))+'</span>';}
function dmvInfo(label,value){return '<div><small>'+dmvEscape(label)+'</small><b>'+dmvEscape(value??'—')+'</b></div>';}
function dmvSection(title,body,right=''){return '<section class="dmv-section"><div class="d-flex align-items-center justify-content-between mb-3"><h6 class="mb-0">'+dmvEscape(title)+'</h6>'+right+'</div>'+body+'</section>';}
function dmvSimpleTable(heads,rows){return '<div class="table-responsive"><table class="table mb-0"><thead><tr>'+heads.map(h=>'<th>'+dmvEscape(h)+'</th>').join('')+'</tr></thead><tbody>'+(rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+heads.length+'" class="text-center text-muted py-3">No records found.</td></tr>')+'</tbody></table></div>';}
function dmvMoney(n){return inr(Number(n)||0);}
function dmvForm(title,fields,onSave,options={}){
  document.getElementById('dmvFormDialog')?.remove();
  const dialog=document.createElement('dialog');dialog.id='dmvFormDialog';dialog.className='dmv-custom-dialog';
  dialog.style.cssText='border:0;padding:0;border-radius:12px;width:min('+(options.width||'550px')+',calc(100vw - 24px));max-height:calc(100dvh - 24px);box-shadow:0 20px 80px #152c5050;overflow:hidden';
  const fieldHtml=fields.map(f=>{const required=f.required?' required':'',attrs=(f.min!==undefined?' min="'+f.min+'"':'')+(f.step?' step="'+f.step+'"':'')+(f.max!==undefined?' max="'+f.max+'"':'');
    let control=f.options?'<select class="form-select" name="'+f.name+'"'+required+'>'+f.options.map(o=>{let a=Array.isArray(o)?o:[o,o];return '<option value="'+dmvEscape(a[0])+'" '+(String(a[0])===String(f.value??'')?'selected':'')+'>'+dmvEscape(a[1])+'</option>'}).join('')+'</select>':f.type==='textarea'?'<textarea name="'+f.name+'" class="form-control" rows="'+(f.rows||3)+'"'+required+' placeholder="'+dmvEscape(f.placeholder||'')+'">'+dmvEscape(f.value||'')+'</textarea>':'<input class="form-control" name="'+f.name+'" type="'+(f.type||'text')+'" value="'+dmvEscape(f.value??'')+'"'+required+attrs+' placeholder="'+dmvEscape(f.placeholder||'')+'">';
    return '<label class="'+(f.wide?'wide':'')+'">'+dmvEscape(f.label)+(f.required?' <span class="text-danger">*</span>':'')+control+'</label>';
  }).join('');
  dialog.innerHTML='<form style="display:flex;flex-direction:column;max-height:calc(100dvh - 24px)"><header class="d-flex justify-content-between align-items-center border-bottom p-3"><h5 class="m-0">'+dmvEscape(title)+'</h5><button class="btn-close" type="button" aria-label="Close"></button></header><div style="overflow:auto;padding:16px" class="dmv-form-grid">'+fieldHtml+'<div class="wide text-danger small" role="alert" id="dmvFormError"></div></div><footer class="border-top p-3 d-flex justify-content-end gap-2"><button class="btn btn-light" type="button" data-cancel>Cancel</button><button class="btn btn-primary" type="submit">'+dmvEscape(options.submit||'Save')+'</button></footer></form>';
  document.body.append(dialog);
  dialog.querySelector('.btn-close').onclick=dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const submit=e.target.querySelector('[type=submit]');if(submit.disabled)return;const original=submit.innerHTML;submit.disabled=true;submit.setAttribute('aria-busy','true');submit.innerHTML='<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving…';try{const values=Object.fromEntries(new FormData(e.target));const result=await onSave(values);if(typeof result==='string')dialog.querySelector('#dmvFormError').textContent=result;else if(result!==false)dialog.close();}catch(err){dialog.querySelector('#dmvFormError').textContent=err.message||'Unable to save.'}finally{submit.disabled=false;submit.removeAttribute('aria-busy');submit.innerHTML=original}};
  dialog.showModal();return dialog;
}
const dmvRegState=new Map();
/** Render a paginated register. Data and column filters are derived from the whole data set. */
function dmvRegister(root,config){
  if(typeof root==='string')root=byId(root);if(!root)return;
  const orgKey=DB_KEY||globalThis.dmStaffHotelId||'';let st=dmvRegState.get(config.key);if(!st||st.org!==orgKey){st={org:orgKey,q:'',page:0,size:50,filters:{},selected:new Set()};dmvRegState.set(config.key,st)}
  if(config.reportDate){
    st.filters={}; st.page=0; st.size=Math.max(1,config.rows.length);
    config={...config,showSearch:false,showColumns:false,columns:config.columns.map(c=>({...c,filter:false}))};
  }
  if(/^(stock-live-|purchases-live-|expense-(all|pending|payables)$)/.test(config.key)){
    const cols=config.columns.filter(c=>!['created_at','creator_label'].includes(c.key));
    config={...config,columns:[...cols,{key:'creator_label',label:'User',value:r=>r.creator_label||'Unknown',filter:true},{key:'created_at',label:'Created',value:r=>dmCreated(r.created_at),filter:true}]};
  }
  const rows=config.rows||[],allColumns=config.columns;
  const dates=config.dateFilter===false||config.key==='pending-checkouts'||config.reportDate?[]:(globalThis.dmDateKeys?.(allColumns)||[]);
  if(st.dateKey&&!dates.some(c=>c.key===st.dateKey)){st.dateKey='';st.from='';st.to='';}
  const dateKey=st.dateKey||dates[0]?.key;
  const preferenceKey='dm_columns:'+orgKey+':'+(currentUser?.username||currentUser?.name||globalThis.dmStaffUserId||'staff')+':'+config.key;
  let preference;try{preference=JSON.parse(localStorage.getItem(preferenceKey)||'null')}catch{}
  const visible=Array.isArray(preference)?preference:config.defaultColumns||allColumns.map(c=>c.key);
  const columns=allColumns.filter(c=>config.showColumns===false||visible.includes(c.key));
  if(!columns.length)columns.push(allColumns[0]);
  if(config.showSearch===false)st.q='';
  for(const key of Object.keys(st.filters))if(!columns.some(c=>c.key===key))delete st.filters[key];
  const cleanVal=(r,c)=>String(c.value?c.value(r):r[c.key]??'');
  const valid=new Set(rows.map(r=>String(r.id)));for(const id of st.selected)if(!valid.has(id))st.selected.delete(id);
  let filtered=rows.filter(r=>(!dateKey||!globalThis.dmDateInRange||dmDateInRange(r[dateKey],st.from,st.to))&&columns.some(c=>cleanVal(r,c).toLowerCase().includes(st.q.toLowerCase()))&&columns.every(c=>!st.filters[c.key]||cleanVal(r,c)===st.filters[c.key]));
  st.page=Math.max(0,Math.min(st.page,Math.ceil(filtered.length/st.size)-1));const page=filtered.slice(st.page*st.size,(st.page+1)*st.size);
  const render=()=>{const old=root.querySelector('.dm-register-scroll'),left=old?.scrollLeft||0;dmvRegister(root,config);const next=root.querySelector('.dm-register-scroll');if(next)next.scrollLeft=left;};
  const numeric=c=>c.num===true||/^(?:gross|discount|taxable|net|total|paid|outstanding|debit|credit|amount|cost|value|qty|quantity|received|balance|delta|on_hand|reorder|tax|gst|cgst|sgst|igst)(?:_paise|_milli|_amount)?$/.test(c.key);
  const id='dmv-'+config.key.replace(/[^a-z0-9_-]/gi,'');
  root.innerHTML='<div class="dmv-register"><div class="dmv-toolbar">'+(config.showSearch===false?'':'<input id="'+id+'-q" class="form-control form-control-sm" placeholder="Search…" value="'+dmvEscape(st.q)+'">')+(config.extra||'')+'<div class="ms-auto d-flex gap-2 align-items-center">'+(st.selected.size?'<small>'+st.selected.size+' selected</small>'+(config.bulkAction?'<button class="btn btn-sm btn-primary" data-bulk-direct>'+dmvEscape(config.bulkLabel||'Apply')+'</button>':'<button class="btn btn-sm btn-outline-secondary" data-bulk>Actions <i class="bi bi-chevron-down"></i></button>')+'<button class="btn btn-sm btn-link" data-clear>Clear</button>':'')+(config.onAdd?'<button class="btn btn-sm btn-primary" data-add>+ '+dmvEscape(config.addLabel||'Add record')+'</button>':'')+(config.onBulkAdd?'<button class="btn btn-sm btn-outline-primary" data-bulkadd aria-label="Bulk add records" title="Bulk add records"><i class="bi bi-chevron-down"></i></button>':'')+(config.showColumns===false?'':'<button class="btn btn-sm btn-outline-secondary" data-columns><i class="bi bi-layout-three-columns"></i> Columns</button>')+ (config.export===false?'':'<button class="btn btn-sm btn-outline-secondary" data-export><i class="bi bi-download"></i> Export</button>')+'</div></div><div class="dm-register-scroll" tabindex="0" aria-label="Scrollable register"><table class="dm-data-grid"><thead><tr>'+(config.selectable?'<th class="dm-grid-select"><input type="checkbox" aria-label="Select current page" data-select-all '+(page.length&&page.every(r=>st.selected.has(String(r.id)))?'checked':'')+(page.length?'':' disabled')+'></th>':'')+columns.map((c,i)=>'<th class="'+(numeric(c)?'text-end dm-grid-number':'')+(i===0?' dm-grid-identifier':'')+'">'+dmvEscape(c.label)+(c.filter?'<button class="btn btn-sm p-0 ms-1 '+(st.filters[c.key]?'text-primary':'text-muted')+'" data-filter="'+i+'" aria-label="Filter '+dmvEscape(c.label)+'"><i class="bi bi-funnel"></i></button>':'')+'</th>').join('')+(config.actions?'<th class="dm-grid-actions">Actions</th>':'')+'</tr></thead><tbody>'+(page.map(r=>'<tr>'+(config.selectable?'<td class="dm-grid-select"><input type="checkbox" aria-label="Select record" data-select="'+dmvEscape(r.id)+'" '+(st.selected.has(String(r.id))?'checked':'')+'></td>':'')+columns.map((c,i)=>'<td class="'+(numeric(c)?'text-end dm-grid-number':'')+(i===0?' dm-grid-identifier':'')+'"'+(c.html?'':' title="'+dmvEscape(cleanVal(r,c))+'"')+'>'+(c.html?c.html(r):dmvEscape(cleanVal(r,c)))+'</td>').join('')+(config.actions?'<td class="dm-grid-actions"><button class="btn btn-sm" data-action="'+dmvEscape(r.id)+'" aria-label="Actions"><i class="bi bi-three-dots-vertical"></i></button></td>':'')+'</tr>').join('')||'<tr><td colspan="'+(columns.length+Number(!!config.selectable)+Number(!!config.actions))+'" class="text-center text-muted p-4 dm-empty-grid">No records found.</td></tr>')+'</tbody></table></div><div class="dmv-footer"><label>Rows per page: <select data-size>'+[50,100,300,500].map(n=>'<option '+(st.size===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label><div class="dm-grid-pager"><span class="dm-grid-total">'+filtered.length+(filtered.length===1?' record':' records')+'</span><button class="btn btn-sm dm-page-arrow" aria-label="Previous page" data-page="prev" '+(st.page===0?'disabled':'')+'><i class="bi bi-chevron-left"></i></button><button class="btn btn-sm dm-page-arrow" aria-label="Next page" data-page="next" '+((st.page+1)*st.size>=filtered.length?'disabled':'')+'><i class="bi bi-chevron-right"></i></button></div></div></div>';
  if(config.reportDate)root.querySelector('.dmv-footer').hidden=true;
  const q=root.querySelector('#'+id+'-q');if(q)q.oninput=()=>{st.q=q.value;st.page=0;st.selected.clear();render();const z=root.querySelector('#'+id+'-q');z.focus();z.setSelectionRange(z.value.length,z.value.length)};
  root.querySelector('[data-size]').onchange=e=>{st.size=+e.target.value;st.page=0;render()};
  root.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{st.page=({first:0,prev:st.page-1,next:st.page+1,last:Math.max(0,Math.ceil(filtered.length/st.size)-1)})[b.dataset.page];render()});
  root.querySelectorAll('[data-select]').forEach(b=>b.onchange=()=>{b.checked?st.selected.add(b.dataset.select):st.selected.delete(b.dataset.select);render()});
  const selectAll=root.querySelector('[data-select-all]');if(selectAll){selectAll.indeterminate=page.some(r=>st.selected.has(String(r.id)))&&!selectAll.checked;}if(selectAll)selectAll.onchange=()=>{page.forEach(r=>selectAll.checked?st.selected.add(String(r.id)):st.selected.delete(String(r.id)));render()};
  root.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{const c=columns[+b.dataset.filter],vals=[...new Set(rows.map(r=>cleanVal(r,c)))].filter(Boolean).sort();bookingPopup(b,[['All '+c.label,()=>{delete st.filters[c.key];st.page=0;st.selected.clear();render()}],...vals.map(v=>[v,()=>{st.filters[c.key]=v;st.page=0;st.selected.clear();render()}])])});
  root.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{const r=rows.find(r=>String(r.id)===b.dataset.action);if(r)bookingPopup(b,config.actions(r))});
  const add=root.querySelector('[data-add]');if(add)add.onclick=config.onAdd;const ba=root.querySelector('[data-bulkadd]');if(ba)ba.onclick=()=>bookingPopup(ba,[['Add bulk items',config.onBulkAdd]]);
  const clear=root.querySelector('[data-clear]');if(clear)clear.onclick=()=>{st.selected.clear();render()};
  const exportButton=root.querySelector('[data-export]');if(exportButton)exportButton.onclick=()=>{const heads=allColumns.map(c=>c.label),data=(st.selected.size?filtered.filter(r=>st.selected.has(String(r.id))):filtered).map(r=>allColumns.map(c=>cleanVal(r,c)));if(config.reportDate&&globalThis.dmExportReportExcel){bookingPopup(exportButton,[['Excel (.xlsx)',()=>dmExportReportExcel(config.key,heads,data).catch(e=>showToast(e.message||'Export failed.',true))],['CSV',()=>exportCSV(config.key,heads,data)],['Print / Save PDF',()=>dmPrintReport(config.reportTitle||config.key,heads,data)]]);}else exportCSV(config.key,heads,data);};
  const columnsButton=root.querySelector('[data-columns]');if(columnsButton)columnsButton.onclick=e=>{
    const menu=document.createElement('div');menu.className='dm-columns-popover';menu.setAttribute('role','group');menu.setAttribute('aria-label','Visible columns');
    document.querySelector('.dm-columns-popover')?.remove();
    for(const c of allColumns){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=columns.includes(c);label.append(check,document.createTextNode(c.label));menu.append(label);check.onchange=()=>{const chosen=[...menu.querySelectorAll('input')].map((x,i)=>x.checked?allColumns[i].key:null).filter(Boolean);if(!chosen.length){check.checked=true;return}try{localStorage.setItem(preferenceKey,JSON.stringify(chosen))}catch{}render();menu.remove();};}
    const reset=document.createElement('button');reset.type='button';reset.className='btn btn-sm btn-link';reset.textContent='Reset columns';reset.onclick=()=>{localStorage.removeItem(preferenceKey);menu.remove();render()};menu.append(reset);document.body.append(menu);const rect=e.currentTarget.getBoundingClientRect();menu.style.top=Math.min(rect.bottom+4,innerHeight-menu.offsetHeight-8)+'px';menu.style.left=Math.max(8,rect.right-menu.offsetWidth)+'px';setTimeout(()=>document.addEventListener('pointerdown',function close(ev){if(!menu.contains(ev.target)){menu.remove();document.removeEventListener('pointerdown',close)} }),0);
  };
  const direct=root.querySelector('[data-bulk-direct]');if(direct)direct.onclick=async()=>{if(direct.disabled||st.busy)return;st.busy=true;direct.disabled=true;const label=direct.textContent;direct.setAttribute('aria-busy','true');direct.innerHTML='<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Processing…';try{await config.bulkAction(rows.filter(r=>st.selected.has(String(r.id))),direct);}catch(err){showToast(err.message||'Operation could not be completed.',true);}finally{st.busy=false;if(direct.isConnected){direct.disabled=false;direct.removeAttribute('aria-busy');direct.textContent=label;}}};
  const bulk=root.querySelector('[data-bulk]');if(bulk)bulk.onclick=()=>{let selected=rows.filter(r=>st.selected.has(String(r.id)));const opts=config.export===false?[]:[['Export selected',()=>exportCSV(config.key,columns.map(c=>c.label),selected.map(r=>columns.map(c=>cleanVal(r,c))))]];if(config.bulkActions)opts.unshift(...config.bulkActions(selected));if(config.onBulkDelete)opts.unshift(['Delete selected',()=>config.onBulkDelete(selected)]);if(opts.length)bookingPopup(bulk,opts)};
  if(!config.reportDate&&globalThis.dmOpenFilterPanel&&(config.reportDate||dates.length||config.key!=='pending-checkouts'&&allColumns.some(c=>c.filter))){
    const applicable=allColumns.filter(c=>c.filter&&columns.includes(c)&&!dates.some(d=>d.key===c.key));
    const state=config.reportDate?{...config.reportDate.state,values:st.filters}:{from:st.from,to:st.to,dateKey,values:st.filters};
    const count=Number(!!(state.from||state.to))+Object.keys(st.filters).length;
    const button=dmFilterButton(count,()=>dmOpenFilterPanel({dates:config.reportDate?.dates||dates,asOf:config.reportDate?.asOf,requiredDate:!!config.reportDate,defaults:config.reportDate?.defaults,state,
      fields:applicable.map(c=>({key:c.key,label:c.label,values:[...new Set(rows.map(r=>cleanVal(r,c)))].filter(Boolean).sort()})),
      apply:v=>{st.filters=v.values||{};st.page=0;st.selected.clear();if(config.reportDate){config.reportDate.apply(v);}else{st.dateKey=v.dateKey;st.from=v.from;st.to=v.to;render();}}}));
    if(q)q.after(button);else root.querySelector('.dmv-toolbar').prepend(button);
  }
  if(globalThis.dmRegisterHeaderActions?.(root,config)){
    root.querySelector('[data-add]')?.remove();root.querySelector('[data-bulkadd]')?.remove();
  }
  if(config.totalColumns?.length&&filtered.length){
    const foot=document.createElement('tfoot'),tr=document.createElement('tr');
    if(config.selectable)tr.append(document.createElement('td'));
    columns.forEach((c,i)=>{const td=document.createElement('td');if(config.totalColumns.includes(c.key)){td.className='dm-grid-number';td.textContent=config.totalFormat?config.totalFormat(c.key,filtered):dmvMoney(filtered.reduce((sum,r)=>sum+Number(r[c.key]||0),0)/100);}else if(i===0)td.textContent='Total';tr.append(td);});
    if(config.actions)tr.append(document.createElement('td'));foot.append(tr);root.querySelector('table').append(foot);
  }
  globalThis.dmRegisterEditors?.(root,config,columns,page);
  config.onPage?.(page,root);
  globalThis.dmEnhanceRegister?.(root,config);
}
function dmvBulkText(title,columns,fn){dmvForm(title,[{name:'lines',label:columns.join(' | ')+' (one record per line)',type:'textarea',rows:7,required:true,wide:true,placeholder:columns.join(' | ')}],v=>{let rows=v.lines.split(/\r?\n/).filter(x=>x.trim()).map(x=>x.split('|').map(y=>y.trim()));if(!rows.length||rows.some(r=>r.length!==columns.length))return 'Each row must contain '+columns.length+' fields separated by |.';return fn(rows)},{submit:'Add records'})}
function dmvOwner(){return currentUser?.role==='Owner';}
const dmvOriginalSuccess=bookingSuccess;
bookingSuccess=function(title,detail,options={}){
  dmvOriginalSuccess(title.replace(/!+$/,''),detail,options);
  const dialog=byId('dmSuccessDialog'),inner=dialog.querySelector('.dm-success-inner');
  inner.querySelectorAll('.dm-confetti,.dm-success-communication,.dm-success-channel').forEach(el=>el.remove());
  const conf=document.createElement('div');conf.className='dm-confetti';conf.setAttribute('aria-hidden','true');
  for(let i=0;i<21;i++){const e=document.createElement('i'),a=i*2*Math.PI/21;const dx=Math.cos(a)*(75+i%4*22),dy=Math.sin(a)*65;e.style.cssText='--x:'+dx+'px;--y:'+dy+'px;--r:'+(i*31)+'deg;--c:'+['#ffc51c','#1264e9','#80a7fa'][i%3]+';animation-delay:'+(i%4)*.02+'s';conf.append(e)}
  inner.prepend(conf);
  if(options.channel){const ch=document.createElement('div');ch.className='dm-success-channel small mb-1';const logo=bookingChannelLogos[options.channel];ch.innerHTML=(logo?'<img class="dm-ota-logo me-2" src="'+logo+'" alt="'+dmvEscape(options.channel)+'">':'')+'Reservation received';byId('dmSuccessTitle').before(ch)}
  if(options.bookingId){const c=dmvData().communication.find(x=>x.bookingId===options.bookingId);if(c){const row=document.createElement('div');row.className='dm-success-communication';row.innerHTML='<div><b><i class="bi bi-whatsapp text-success me-2"></i>WhatsApp confirmation</b><small>'+dmvEscape(c.status==='Queued'?'Message queued for backend delivery.':c.status==='Not requested'?'No message requested.':c.status)+'</small></div>'+dmvStatus(c.status);byId('dmSuccessDetail').after(row)}}
};
function dmQueueBookingCommunication(id,guest){
  const send=document.querySelector('input[name=dmBookingWhatsApp]:checked')?.value==='yes';
  if(!send)return;
  dmvData().communication.push({id:dmvId(),bookingId:id,guestId:guest?.id,type:'WhatsApp booking confirmation',status:'Queued',date:new Date().toISOString(),consentRecorded:true});
  dmvSave();
}
const dmvOriginalResetBooking=resetBookingForm;
resetBookingForm=function(){dmvOriginalResetBooking();const a=document.querySelector('input[name=dmBookingWhatsApp][value=no]');if(a)a.checked=true;byId('dmConsentNote').hidden=true};
document.querySelectorAll('input[name=dmBookingWhatsApp]').forEach(el=>el.addEventListener('change',()=>byId('dmConsentNote').hidden=el.value!=='yes'||!el.checked));
/* Organisation menu: keep options anchored next to the original row. */
const dmvOrgRender=dmRenderOrgs;
dmRenderOrgs=function(){
  dmvOrgRender();const rows=byId('dmOrgList')?.querySelectorAll('.dm-org-row')||[];
  rows.forEach(row=>{const bar=row.nextElementSibling;if(!bar?.classList.contains('dm-org-actionbar'))return;row.append(bar);const trigger=row.querySelector('.dm-org-actions');if(trigger)trigger.onclick=e=>{e.stopPropagation();const open=bar.hidden;byId('dmOrgList').querySelectorAll('.dm-org-actionbar').forEach(b=>{b.hidden=true;b.style.display='none'});bar.hidden=!open;bar.style.display=open?'flex':'none'}});
};
// Cloud organization rename is assigned by module 47.
// Cloud organization archival is assigned by module 47.
/* Consistent accessible dialogs, rather than browser-native message boxes. */
function dmReviewAsk(message,value,isPrompt){return new Promise(resolve=>{const old=byId('dmReviewAskDialog');if(old?.open){resolve(isPrompt?null:false);return}old?.remove();const dialog=document.createElement('dialog');dialog.id='dmReviewAskDialog';dialog.className='dmv-custom-dialog';dialog.style.cssText='width:min(490px,calc(100vw - 24px));max-height:calc(100dvh - 28px);padding:0;border:0;border-radius:12px;box-shadow:0 20px 70px #17304f40';dialog.innerHTML='<form style="display:flex;flex-direction:column;max-height:calc(100dvh - 28px)"><header class="d-flex align-items-center justify-content-between p-3 border-bottom"><h5 class="m-0">'+(isPrompt?'Enter details':'Please confirm')+'</h5><button type="button" aria-label="Close" class="btn-close"></button></header><div class="p-3" style="overflow:auto"><div style="white-space:pre-wrap;overflow-wrap:anywhere">'+dmvEscape(message)+'</div>'+(isPrompt?'<input id="dmReviewAskValue" class="form-control mt-3" type="'+(/\bOTP\b/i.test(message)?'password':'text')+'" value="'+dmvEscape(value??'')+'">':'')+'</div><footer class="d-flex gap-2 justify-content-end p-3 border-top"><button class="btn btn-light" type="button" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">'+(isPrompt?'Continue':'Confirm')+'</button></footer></form>';document.body.append(dialog);let result=isPrompt?null:false;const close=()=>dialog.close();dialog.querySelector('.btn-close').onclick=dialog.querySelector('[data-cancel]').onclick=close;dialog.querySelector('form').onsubmit=e=>{e.preventDefault();result=isPrompt?dialog.querySelector('input').value:true;close()};dialog.addEventListener('close',()=>{dialog.remove();resolve(result)},{once:true});dialog.showModal();if(isPrompt)dialog.querySelector('input').focus();});}
function dmReviewConfirm(message){return dmReviewAsk(message,'',false)}
function dmReviewPrompt(message,value=''){return dmReviewAsk(message,value,true)}
