/* ============================================================
   RECONCILIATION 02 — workspace, file import and review
   All records are scoped to the active organisation and user.
   ============================================================ */
const rcEl=id=>document.getElementById(id);
const rcEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rcCan=a=>can('gstReconciliation',a);
const rcUser=()=>currentUser?.username||currentUser?.name||'Unknown user';
const rcOrg=()=>DB_KEY+'|'+currentOrgId()+'|'+rcUser();
const rcGSTIN=()=>rcKey(DB.settings.gstin||'');
let rcMode='gst',rcContext='',rcStates={},rcMapping=null;
function rcState(){
 if(rcContext!==rcOrg()){rcContext=rcOrg();rcStates={};rcMode='gst';}
 if(!rcStates[rcMode]){const d=new Date(),parts=new Intl.DateTimeFormat('en-GB',{year:'numeric',month:'2-digit',timeZone:'Asia/Kolkata'}).formatToParts(d),month=parts.find(p=>p.type==='year').value+'-'+parts.find(p=>p.type==='month').value;rcStates[rcMode]={from:month,to:month,gstin:rcGSTIN(),account:'',left:null,right:null,rows:null,manual:[],view:'summary',search:'',statuses:new Set(),parties:new Set(),selected:new Set(),page:0,size:100,tol:1,days:2,runDate:'',feedback:''};}
 return rcStates[rcMode];
}
function rcDialog(id,title,sub,body,foot){
 const el=rcEl(id);el.innerHTML='<div class="dm-reco-dialog-head"><div><h5>'+rcEsc(title)+'</h5><small>'+rcEsc(sub)+'</small></div><button type="button" class="btn-close" aria-label="Close" onclick="this.closest(\'dialog\').close()"></button></div><div class="dm-reco-dialog-body">'+body+'</div><div class="dm-reco-dialog-foot">'+foot+'</div>';
 if(!el.open)el.showModal();
}
function rcButton(label,action,primary=false,disabled=false){return '<button type="button" class="btn btn-sm '+(primary?'btn-primary':'btn-outline-secondary')+'" '+(disabled?'disabled':'')+' onclick="'+action+'">'+label+'</button>';}
function openGST(){
 if(!rcCan('view'))return showToast('Reconciliation access is required.',true);
 document.querySelectorAll('.page,.nav-link').forEach(x=>x.classList.remove('active'));
 rcEl('page-reconciliation').classList.add('active');
 document.querySelector('.nav-link[data-page="reconciliation"]')?.classList.add('active');
 rcRender();
}
function rcSwitch(mode){if(!rcCan('view')||!RC_MODES[mode])return;rcState();rcMode=mode;rcRender();}
async function rcScopeChange(key,value){
 const s=rcState();if(s[key]===value)return;
 if((s.left||s.right||s.rows)&&!(await dmReviewConfirm('Change the reconciliation scope? Unsaved results and imports for this view will be cleared.'))){rcRender();return;}
 s[key]=key==='gstin'?rcKey(value):value;s.left=null;s.right=null;s.rows=null;s.manual=[];s.selected.clear();s.statuses.clear();s.parties.clear();s.search='';s.page=0;rcRender();
}
function rcValidateScope(){const s=rcState();if(!/^\d{4}-\d{2}$/.test(s.from)||!/^\d{4}-\d{2}$/.test(s.to)||s.from>s.to)throw Error('Select a valid return / transaction period.');if(rcMode!=='bank'&&s.gstin&&!RC_GSTIN.test(s.gstin))throw Error('Enter a valid GSTIN for this organisation.');if(rcMode==='bank'&&!s.account.trim())throw Error('Enter a bank account label or last four digits.');}
function rcRender(){
 if(!rcCan('view'))return;
 const s=rcState(),c=RC_MODES[rcMode];
 rcEl('dmRecoRoot').innerHTML='<div class="dm-reco-heading"><h4>Reconciliation</h4><div class="d-flex gap-2">'+(rcCan('viewhistory')?rcButton('<i class="bi bi-clock-history"></i> History','rcHistory()'): '')+'</div></div>'+
 '<div class="dm-reco-tabs">'+Object.entries(RC_MODES).map(([k,v])=>'<button class="'+(k===rcMode?'active':'')+'" onclick="rcSwitch(\''+k+'\')">'+v.tab+'</button>').join('')+'</div>'+
 '<div class="dm-reco-heading"><h5 class="mb-0">'+c.title+'</h5>'+(s.rows?rcButton('New reconciliation','rcSetup()',true,!rcCan('run')):'')+'</div>'+
 '<div class="dm-reco-scope">'+(rcMode==='bank'?'<label><span class="dm-reco-field-title">Bank account <span class="text-danger">*</span></span><input class="form-control form-control-sm" placeholder="Account label / last 4 digits" value="'+rcEsc(s.account)+'" onchange="rcScopeChange(\'account\',this.value)"></label>':'<label><span class="dm-reco-field-title">GSTIN <small class="text-muted">(optional)</small></span><input class="form-control form-control-sm" maxlength="15" value="'+rcEsc(s.gstin)+'" placeholder="Organisation GSTIN" onchange="rcScopeChange(\'gstin\',this.value)"></label>')+
 '<label><span class="dm-reco-field-title">From month <span class="text-danger">*</span></span><input type="month" class="form-control form-control-sm" value="'+s.from+'" onchange="rcScopeChange(\'from\',this.value)"></label><label><span class="dm-reco-field-title">To month <span class="text-danger">*</span></span><input type="month" class="form-control form-control-sm" value="'+s.to+'" onchange="rcScopeChange(\'to\',this.value)"></label></div>'+
 '<div id="dmRecoResults" class="dm-reco-result"></div>';
 rcRenderResults();
}
function rcRenderResults(){
 const s=rcState(),c=RC_MODES[rcMode],el=rcEl('dmRecoResults');if(!el)return;
 if(!s.rows){el.innerHTML='<div class="dm-reco-empty"><div><i class="bi bi-'+c.icon+'"></i><h5>Start reconciliation</h5><p>Compare '+c.left.toLowerCase()+' with '+c.right.toLowerCase()+'. Import records, verify the mapping and review differences.</p>'+rcButton('Start reconciliation','rcSetup()',true,!rcCan('run'))+'</div></div>';return;}
 const filtered=rcFiltered(),view=s.view,detail=view==='detail';
 el.innerHTML='<div class="dm-reco-result-bar"><div class="dm-reco-views">'+[['summary','Summary'],['month','Month'],['party',c.party],['detail',rcMode==='bank'?'Transaction view':'Invoice view']].map(([k,n])=>'<button class="'+(view===k?'active':'')+'" onclick="rcView(\''+k+'\')">'+n+'</button>').join('')+'</div><div class="d-flex flex-wrap gap-2">'+rcButton('Sources','rcSetup()')+(rcCan('export')?rcButton('<i class="bi bi-download"></i> Export results','rcExport(false)'):'')+(rcCan('run')?rcButton('Save reconciliation','rcSave()',true):'')+'</div></div>'+
 '<div class="dm-reco-note">'+rcEsc(s.left.name)+' · '+s.left.rows.length+' records &nbsp; | &nbsp; '+rcEsc(s.right.name)+' · '+s.right.rows.length+' records &nbsp; | &nbsp; Tolerance '+inr(s.tol)+(rcMode==='gst'?' · Matching is not an ITC eligibility determination.':rcMode==='bank'?' · Only incoming non-cash receipts are in scope.':' · E-invoice matching does not generate or cancel IRNs.')+(s.left.warning?' · '+rcEsc(s.left.warning):'')+(s.right.warning?' · '+rcEsc(s.right.warning):'')+'</div>'+
 '<div class="dm-reco-filterbar"><div><input class="form-control form-control-sm" id="rcSearch" placeholder="Search records..." value="'+rcEsc(s.search)+'" oninput="rcSearch(this.value)" aria-label="Search reconciliation records">'+rcButton('Status <i class="bi bi-funnel"></i>','rcFilters(\'status\')')+rcButton(c.party+' <i class="bi bi-funnel"></i>','rcFilters(\'party\')')+((s.statuses.size||s.parties.size||s.search)?rcButton('Clear filters','rcClear()'):'')+'</div><div>'+(s.selected.size&&detail?'<span>'+s.selected.size+' selected</span>'+rcButton('Review selected','rcManual()',true,!rcCan('run'))+(rcCan('export')?rcButton('Export selected','rcExport(true)'):''):'')+'</div></div>'+
 (detail?rcDetailTable(filtered):rcGroupTable(filtered,view))+
 '<div class="dm-reco-footer"><div>Rows per page: <select aria-label="Rows per page" onchange="rcPageSize(this.value)">'+[25,50,100,250].map(n=>'<option '+(s.size===n?'selected':'')+'>'+n+'</option>').join('')+'</select></div><div id="rcPager"></div></div>';
 const total=detail?filtered.length:rcGroups(filtered,view).length,max=Math.max(0,Math.ceil(total/s.size)-1);s.page=Math.min(s.page,max);
 rcEl('rcPager').innerHTML=(total?s.page*s.size+1:0)+'–'+Math.min(total,(s.page+1)*s.size)+' of '+total+' '+rcButton('‹','rcPage(-1)',false,s.page===0)+rcButton('›','rcPage(1)',false,s.page>=max);
}
function rcView(view){const s=rcState();s.view=view;s.page=0;s.selected.clear();rcRenderResults();}
function rcParty(row){return [...row.left,...row.right].map(r=>r.gstin||r.party||r.reference||'Unspecified').filter(Boolean).join(' / ');}
function rcFiltered(){const s=rcState(),q=s.search.toLowerCase();return (s.rows||[]).filter(r=>(!s.statuses.size||s.statuses.has(r.status))&&(!s.parties.size||s.parties.has(rcParty(r)))&&(!q||JSON.stringify(r).toLowerCase().includes(q)));}
function rcSearch(q){const s=rcState();s.search=q;s.page=0;s.selected.clear();rcRenderResults();const e=rcEl('rcSearch');e.focus();e.setSelectionRange(q.length,q.length);}
function rcClear(){const s=rcState();s.search='';s.statuses.clear();s.parties.clear();s.selected.clear();s.page=0;rcRenderResults();}
function rcFilters(type){
 const s=rcState(),options=type==='status'?RC_STATUS:[...new Set(s.rows.map(rcParty))].sort(),chosen=type==='status'?s.statuses:s.parties;
 rcDialog('dmRecoDetail',type==='status'?'Filter by status':'Filter by '+RC_MODES[rcMode].party,'Select one or more values','<div class="d-flex flex-column gap-2">'+options.map((x,i)=>'<label class="d-flex gap-2 align-items-center"><input type="checkbox" class="rc-filter-box" value="'+rcEsc(x)+'" '+(chosen.has(x)?'checked':'')+'> '+rcEsc(x)+'</label>').join('')+'</div>',(chosen.size?rcButton('Clear','rcApplyFilter(\''+type+'\',true)'):'')+rcButton('Apply','rcApplyFilter(\''+type+'\',false)',true));
}
function rcApplyFilter(type,clear){const s=rcState(),set=type==='status'?s.statuses:s.parties;set.clear();if(!clear)rcEl('dmRecoDetail').querySelectorAll('.rc-filter-box:checked').forEach(x=>set.add(x.value));s.page=0;s.selected.clear();rcEl('dmRecoDetail').close();rcRenderResults();}
function rcPage(d){rcState().page=Math.max(0,rcState().page+d);rcRenderResults();}
function rcPageSize(n){const s=rcState();s.size=Number(n);s.page=0;rcRenderResults();}
function rcChip(status){const col=/Fully|Manually/.test(status)?'good':/Suggested|Ambiguous|mismatch/.test(status)?'warn':/Missing|Invalid/.test(status)?'bad':'info';return '<span class="dm-reco-chip '+col+'">'+rcEsc(status)+'</span>';}
function rcGroups(rows,view){
 const m=new Map();if(view==='summary')RC_STATUS.forEach(k=>m.set(k,[]));
 for(const r of rows){const a=r.left[0]||r.right[0],k=view==='summary'?r.status:view==='month'?(a.date||'Unknown').slice(0,7):rcParty(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return [...m.entries()];
}
function rcGroupTable(rows,view){
 const c=RC_MODES[rcMode],s=rcState(),bank=rcMode==='bank',cols=bank?2:3,groups=rcGroups(rows,view);s.page=Math.min(s.page,Math.max(0,Math.ceil(groups.length/s.size)-1));
 const cell=(v,mon=false,diff=false)=>'<td class="n '+(diff&&v!==0?'diff':'')+'">'+(mon?inr(v):v)+'</td>';
 function line(label,g,total=false){const a=rcTotals(g,'left',rcMode),b=rcTotals(g,'right',rcMode),d={count:a.count-b.count,value:rcMoney(a.value-b.value),tax:rcMoney(a.tax-b.tax)};return '<tr class="'+(total?'r-total':'')+'"><td class="r-label">'+(total?label:view==='summary'?'<button class="btn btn-sm p-0" onclick="rcDrill(this.dataset.status)" data-status="'+rcEsc(label)+'">'+rcChip(label)+'</button>':rcEsc(label))+'</td>'+[a,b,d].map((x,i)=>cell(x.count,false,i===2)+cell(x.value,true,i===2)+(bank?'':cell(x.tax,true,i===2))).join('')+'</tr>';}
 return '<div class="dm-reco-tablewrap"><table class="dm-reco-table"><thead><tr><th rowspan="2">'+(view==='summary'?'Match status':view==='month'?'Month':c.party)+'</th>'+[c.left,c.right,'Difference (source − books)'].map(t=>'<th colspan="'+cols+'" class="text-center">'+t+'</th>').join('')+'</tr><tr>'+[1,2,3].map(()=>'<th class="n">Count</th><th class="n">'+(bank?'Amount':'Taxable value')+'</th>'+(bank?'':'<th class="n">GST value</th>')).join('')+'</tr></thead><tbody>'+groups.slice(s.page*s.size,(s.page+1)*s.size).map(([k,g])=>line(k,g)).join('')+line('Total (filtered)',rows,true)+'</tbody></table></div>';
}
function rcDrill(status){const s=rcState();s.statuses=new Set([status]);rcView('detail');}
function rcDetailTable(rows){
 const s=rcState(),c=RC_MODES[rcMode];s.page=Math.min(s.page,Math.max(0,Math.ceil(rows.length/s.size)-1));const paged=rows.slice(s.page*s.size,(s.page+1)*s.size);
 const side=(r,key)=>{const a=r[key],t=rcTotals([r],key,rcMode);return '<td>'+rcEsc(a.map(x=>x.doc||x.reference||'—').join(', '))+'</td><td>'+rcEsc(a.map(x=>x.date||'—').join(', '))+'</td><td class="n">'+(a.length?inr(t.total):'—')+'</td>'+(rcMode==='bank'?'':'<td class="n">'+(a.length?inr(t.tax):'—')+'</td>');};
 return '<div class="dm-reco-tablewrap"><table class="dm-reco-table"><thead><tr><th><input type="checkbox" aria-label="Select page" '+(paged.length&&paged.every(r=>s.selected.has(r.id))?'checked':'')+' onchange="rcSelectPage(this.checked)"></th><th>Match status</th><th>'+c.party+'</th>'+[c.left,c.right].map(n=>'<th>'+n+' reference</th><th>Date</th><th class="n">Amount</th>'+(rcMode==='bank'?'':'<th class="n">GST</th>')).join('')+'<th class="n">Difference</th><th>Reason</th><th>Actions</th></tr></thead><tbody>'+paged.map(r=>{const delta=rcMoney(rcTotals([r],'left',rcMode).total-rcTotals([r],'right',rcMode).total);return '<tr><td><input type="checkbox" aria-label="Select record" data-id="'+rcEsc(r.id)+'" '+(s.selected.has(r.id)?'checked':'')+' onchange="rcToggle(this.dataset.id,this.checked)"></td><td>'+rcChip(r.status)+'</td><td>'+rcEsc(rcParty(r))+'</td>'+side(r,'left')+side(r,'right')+'<td class="n '+(delta?'diff':'')+'">'+inr(delta)+'</td><td title="'+rcEsc(r.reason)+'">'+rcEsc(r.reason)+'</td><td><button class="btn btn-sm btn-light" aria-label="View comparison" data-id="'+rcEsc(r.id)+'" onclick="rcDetail(this.dataset.id)">⋮</button></td></tr>';}).join('')+(paged.length?'':'<tr><td colspan="15" class="text-center text-muted py-4">No matching records found</td></tr>')+'</tbody></table></div>';
}
function rcToggle(id,on){const s=rcState();on?s.selected.add(id):s.selected.delete(id);rcRenderResults();}
function rcSelectPage(on){const s=rcState();for(const r of rcFiltered().slice(s.page*s.size,(s.page+1)*s.size))on?s.selected.add(r.id):s.selected.delete(r.id);rcRenderResults();}
function rcDetail(id){
 const r=rcState().rows.find(r=>r.id===id);if(!r)return;
 const panel=(a,title)=>'<div><h6>'+rcEsc(title)+'</h6>'+(!a.length?'<p class="text-muted">No record</p>':a.map(x=>'<dl>'+Object.entries(x).filter(([k,v])=>!['id','rawPeriod'].includes(k)&&v!==''&&v!==null&&v!==undefined).map(([k,v])=>'<dt>'+rcEsc(k.replace(/([A-Z])/g,' $1'))+'</dt><dd>'+rcEsc(v)+'</dd>').join('')+'</dl><hr>').join(''))+'</div>';
 rcDialog('dmRecoDetail','Record comparison',r.reason,rcChip(r.status)+'<div class="dm-reco-detail-grid">'+panel(r.left,RC_MODES[rcMode].left)+panel(r.right,RC_MODES[rcMode].right)+'</div>'+(r.note?'<p>'+rcEsc(r.note)+'</p>':''),rcButton('Close',"rcEl('dmRecoDetail').close()",'')+(rcCan('run')&&r.status==='Manually matched'?rcButton('Undo manual match','rcUndo(this.dataset.id)').replace(' onclick=',' data-id="'+rcEsc(id)+'" onclick='):'')+(rcCan('run')&&r.status!=='Manually matched'?rcButton('Review match','rcState().selected=new Set([this.dataset.id]);rcEl(\'dmRecoDetail\').close();rcManual()',true).replace(' onclick=',' data-id="'+rcEsc(id)+'" onclick='):''));
}
async function rcManual(){
 if(!rcCan('run'))return;const s=rcState(),rows=s.rows.filter(r=>s.selected.has(r.id)),left=rows.flatMap(r=>r.left),right=rows.flatMap(r=>r.right);
 if(!left.length||!right.length||[...left,...right].some(r=>r.issue||r.scope)||rows.some(r=>r.status==='Manually matched'))return showToast('Select valid records from both sources. Undo existing manual links first.',true);
 if(rcMode!=='bank'&&(left.length!==1||right.length!==1||left[0].gstin!==right[0].gstin||left[0].type!==right[0].type))return showToast('Select one invoice from each source with the same GSTIN and document type.',true);
 const note=(await dmReviewPrompt('Review '+left.length+' source and '+right.length+' book record(s). Difference: '+inr(rcMoney(rcTotals(rows,'left',rcMode).total-rcTotals(rows,'right',rcMode).total))+'. Enter a reason for this manual match.'));
 if(!note?.trim())return;s.manual.push({left:left.map(r=>r.id),right:right.map(r=>r.id),by:rcUser(),note:note.trim().slice(0,500),at:new Date().toISOString()});rcRecalculate();showToast('Manual match recorded. Save reconciliation to retain it.');
}
async function rcUndo(id){if(!rcCan('run'))return;const s=rcState(),row=s.rows.find(r=>r.id===id);if(!row||!(await dmReviewConfirm('Undo this manual link?')))return;s.manual=s.manual.filter(m=>!m.left.some(i=>row.left.some(r=>r.id===i)));rcEl('dmRecoDetail').close();rcRecalculate();}
function rcRecalculate(){const s=rcState();s.rows=rcMatch(s.left.rows,s.right.rows,rcMode,s.tol,s.days,s.manual);s.selected.clear();s.page=0;rcRender();}
/* 03 — Source selection, mapping, and validated imports */
function rcSetup(){
 if(!rcCan('run'))return;try{rcValidateScope();}catch(e){return showToast(e.message,true);}
 const s=rcState(),c=RC_MODES[rcMode];
 function source(side){const left=side==='left',src=s[side],internal=!left||rcMode==='sales';
 return '<section class="dm-reco-source"><h6>'+c[side]+'</h6>'+(src?'<div class="dm-reco-note"><strong>'+rcEsc(src.name)+'</strong> · '+src.rows.length+' records '+(src.warning?'· '+rcEsc(src.warning):'')+'</div>':'<small class="text-muted">No records loaded</small>')+
 '<div class="d-flex gap-2 flex-wrap">'+(internal?rcButton(left?'Fetch Dashmize e-invoices':'Load from Dashmize','rcInternal(\''+side+'\')',false,!rcCan('upload')):'')+(left&&rcMode!=='bank'?rcButton('Fetch from GST portal','rcFetchPortal()',false,!rcCan('upload')):'')+
 rcButton('Upload CSV / Excel / JSON','rcEl(\'rc-file-'+side+'\').click()',false,!rcCan('upload'))+rcButton('Template','rcTemplate(\''+side+'\')')+(src?rcButton('Remove source','rcRemoveSource(\''+side+'\')',false,!rcCan('upload')):'')+'</div><input hidden type="file" id="rc-file-'+side+'" accept=".csv,.tsv,.xlsx,.json" onchange="rcUpload(\''+side+'\',this.files[0])"></section>';}
 rcDialog('dmRecoSetup',c.title,DB.settings.legalName||'Current organisation','<div class="dm-reco-note">'+rcEsc(rcMode==='bank'?s.account:s.gstin)+' · '+s.from+' to '+s.to+'</div>'+source('left')+source('right')+
 '<div class="dm-reco-fields"><label>Amount tolerance (₹)<input id="rcTolerance" type="number" min="0" max="100" step=".01" class="form-control" value="'+s.tol+'"></label><label>Suggested match date window (days)<input id="rcDays" type="number" min="0" max="30" class="form-control" value="'+s.days+'"></label></div><div class="dm-reco-note">Exact matches compare document keys, tax components and values. Suggested matches require review. Imported records never change the original accounting entries.</div>',
 '<small class="text-muted">'+(s.left&&s.right?'Both sources ready':'Load both sources to continue')+'</small>'+rcButton('Run reconciliation','rcRun()',true,!s.left||!s.right));
}
async function rcSetSource(side,rows,name,warning=''){
 const s=rcState();if((s.rows||s[side])&&!(await dmReviewConfirm('Replace '+RC_MODES[rcMode][side]+'? Current reconciliation results and manual links will be cleared.')))return;
 s[side]={name,rows:rcApplyScope(rows,rcMode,side,s),warning};s.rows=null;s.manual=[];s.selected.clear();s.statuses.clear();s.parties.clear();rcRender();rcSetup();
}
async function rcRemoveSource(side){if(!rcCan('upload')||!(await dmReviewConfirm('Remove this imported source?')))return;const s=rcState();s[side]=null;s.rows=null;s.manual=[];rcRender();rcSetup();}
function rcInternal(side){
 if(!rcCan('upload'))return;const s=rcState();let raw=[],name='',warning='';
 if(rcMode!=='bank'&&s.gstin&&rcGSTIN()!==s.gstin)return showToast('Set the selected GSTIN in the active organisation Business Settings before loading its books.',true);
 if(rcMode==='gst'&&side==='right'){
   name='Dashmize · Approved and paid expenses';
   raw=(getOrg().expenses||[]).filter(e=>['Approved','Paid'].includes(e.status)&&rcStr(e.date).slice(0,7)>=s.from&&rcStr(e.date).slice(0,7)<=s.to).map(e=>({sourceRow:e.expenseId||e.id,doc:e.invoiceNo,date:e.date,party:e.vendorName,gstin:e.gstin,taxable:e.amount,cgst:e.cgst,sgst:e.sgst,igst:e.igst,cess:e.cess,total:e.total,type:e.voucherType||'Invoice'}));
 }else if(rcMode==='sales'){
   name=side==='right'?'Dashmize · Sales invoices':'Dashmize · Stored IRP responses';
   const invoices=(DB.invoices||[]).filter(i=>rcStr(i.date).slice(0,7)>=s.from&&rcStr(i.date).slice(0,7)<=s.to);
   if(side==='right')raw=invoices.map(i=>({sourceRow:i.id,doc:i.invoiceNumber,date:i.date,party:i.guestName,gstin:i.guestGSTIN,seller:(i.hotelSnapshot||DB.settings).gstin,taxable:i.taxable,cgst:i.cgst,sgst:i.sgst,igst:i.igst,cess:i.cess,total:i.total}));
   else raw=invoices.filter(i=>i.einvoice?.mode==='live'&&i.einvoice?.record).map(i=>({...i.einvoice.record,sourceRow:i.id,irn:i.einvoice.irn,ack:i.einvoice.ackNo,status:i.einvoice.status||'Active'}));
   if(side==='left')warning='Only stored live IRP records; sandbox responses are excluded.';
 }else if(rcMode==='bank'&&side==='right'){
   name='Dashmize · Recorded receipts';
   raw=(DB.payments||[]).filter(p=>rcStr(p.date).slice(0,7)>=s.from&&rcStr(p.date).slice(0,7)<=s.to).map(p=>{const b=DB.bookings.find(x=>x.id===p.bookingId),g=DB.guests.find(x=>x.id===b?.guestId),invoice=DB.invoices.find(x=>x.bookingId===p.bookingId);return {sourceRow:p.id,doc:invoice?.invoiceNumber||'Booking '+p.bookingId,reference:p.reference||p.utr||p.transactionRef,party:g?.name,date:p.date,description:p.type+' · '+(p.mode||''),status:p.mode,amount:p.amount,accountUnverified:!p.bankAccount,scope:p.type==='advance-adjustment'?'Advance adjustment — verify actual bank movement':p.bankAccount&&p.bankAccount!==s.account?'Different bank account':undefined};});
   warning='Receipts without a bank account or UTR need manual verification. Cash and adjustments are excluded from matching.';
 }
 rcSetSource(side,raw.map((r,i)=>rcNormalize(r,rcMode,side,i,name)),name,warning);
}
function rcFields(side){let a=rcMode==='bank'?RC_BANK_FIELDS:RC_FIELDS.filter(f=>rcMode==='sales'||!['irn','ack','seller','status'].includes(f[0]));if(rcMode==='sales'&&side==='left')a=a.map(f=>f[0]==='irn'?[f[0],f[1],true,f[3]]:f);return a;}
function rcTemplate(side){const fields=rcFields(side);rcDownload(fields.map(f=>f[0]).join(',')+'\n','Dashmize-'+rcMode+'-'+side+'-template.csv');}
async function rcUpload(side,file){
 if(!file||!rcCan('upload'))return;const context=rcOrg(),mode=rcMode,s=rcState();try{
   if(file.size>15*1024*1024)throw Error('File exceeds 15 MB. Split the register into smaller files.');
   const ext=file.name.split('.').pop().toLowerCase();let sheets={};
   if(ext==='json'){
     const data=JSON.parse(await file.text());
     if(rcMode==='gst'&&side==='left'&&!Array.isArray(data)&&!Array.isArray(data.records)&&!Array.isArray(data.data)){
       const parsed=rcGSTJson(data);if(s.gstin&&parsed.gstin&&rcKey(parsed.gstin)!==s.gstin)throw Error('GSTIN in the uploaded return does not match the selected GSTIN.');
       if(parsed.period&&/^\d{6}$/.test(parsed.period)){const p=parsed.period.slice(2)+'-'+parsed.period.slice(0,2);if(p<s.from||p>s.to)throw Error('Uploaded GSTR-2B return period is outside the selected period.');}
       if(!parsed.records.length&&!parsed.unsupported.length)throw Error('Unrecognized GSTR-2B JSON. Use a flat register or supported portal document format.');
       if(context!==rcOrg()||mode!==rcMode||s!==rcState())return;
       rcSetSource(side,parsed.records.map((r,i)=>rcNormalize(r,mode,side,i,file.name)),file.name,parsed.unsupported.length?'Unprocessed sections: '+parsed.unsupported.join(', ')+'. Upload these separately as a flat register.':'');return;
     }
     const list=Array.isArray(data)?data:data.records||data.data;if(!Array.isArray(list)||list.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Use a JSON array of flat record objects.');const heads=[...new Set(list.flatMap(r=>Object.keys(r)))];sheets.JSON=[heads,...list.map(r=>heads.map(h=>r[h]))];
   }else if(ext==='xlsx'){
     if(typeof ExcelJS==='undefined')throw Error('Excel reader unavailable. Use CSV instead.');
     const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer());wb.eachSheet(ws=>{const rows=[];ws.eachRow({includeEmpty:true},(r,n)=>{if(n<=20001)rows[n-1]=r.values.slice(1).map(v=>v instanceof Date?v:(typeof v==='object'&&v!==null?(v.result??v.text??(v.richText||[]).map(t=>t.text).join('')):v));});if(ws.rowCount>20001)throw Error('Maximum 20,000 records per import.');sheets[ws.name]=rows;});
   }else if(['csv','tsv'].includes(ext))sheets.CSV=rcCSV((await file.text()).replace(/^\uFEFF/,''));
   else throw Error('Use CSV, TSV, XLSX or JSON.');
   if(context!==rcOrg()||mode!==rcMode||s!==rcState())return;
   if(!Object.values(sheets).some(a=>a.length))throw Error('The file has no records.');
   rcMapping={side,mode,context,state:s,name:file.name,sheets,sheet:Object.keys(sheets)[0],header:1,fmt:'DMY',voucher:'Invoice'};rcMapRender();
 }catch(e){showToast('Import failed: '+e.message,true);}
}
function rcMapRender(){
 const m=rcMapping;if(!m)return;const data=m.sheets[m.sheet],header=data[m.header-1]||[],fields=rcFields(m.side);
 rcDialog('dmRecoMap','Map register columns',m.name,'<div class="dm-reco-fields"><label>Worksheet<select class="form-select" onchange="rcMapping.sheet=this.value;rcMapping.header=1;rcMapRender()">'+Object.keys(m.sheets).map(k=>'<option '+(k===m.sheet?'selected':'')+'>'+rcEsc(k)+'</option>').join('')+'</select></label><label>Header row<input type="number" min="1" max="'+Math.min(data.length,50)+'" value="'+m.header+'" class="form-control" onchange="rcMapping.header=Math.max(1,Math.min('+Math.min(data.length,50)+',Number(this.value)||1));rcMapRender()"></label><label>Date format<select class="form-select" onchange="rcMapping.fmt=this.value"><option value="DMY" '+(m.fmt==='DMY'?'selected':'')+'>DD/MM/YYYY</option><option value="MDY" '+(m.fmt==='MDY'?'selected':'')+'>MM/DD/YYYY</option></select></label>'+(m.mode!=='bank'?'<label>Default voucher type<select class="form-select" onchange="rcMapping.voucher=this.value">'+['Invoice','Credit note','Debit note'].map(v=>'<option '+(m.voucher===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label>':'')+'</div><div class="dm-reco-note">'+Math.max(0,data.length-m.header)+' source rows. Map all available tax components; unassigned tax columns are treated as zero. Invalid rows remain visible in results.</div><table class="dm-reco-map-table"><thead><tr><th>Dashmize field</th><th>Source column</th><th>Sample</th></tr></thead><tbody>'+fields.map(f=>{const match=rcAliases(header,f);return '<tr><td>'+f[1]+(f[2]?' <span class="text-danger">*</span>':'')+'</td><td><select class="form-select form-select-sm" id="rc-map-'+f[0]+'"><option value="">Select column</option>'+Array.from(header,(h,i)=>'<option value="'+i+'" '+(i===match?'selected':'')+'>'+rcEsc(h||'Column '+(i+1))+'</option>').join('')+'</select></td><td>'+rcEsc(match>=0?data[m.header]?.[match]??'':'')+'</td></tr>';}).join('')+'</tbody></table>',rcButton('Cancel',"rcEl('dmRecoMap').close()")+rcButton('Map & import','rcMapImport()',true));
}
async function rcMapImport(){
 const m=rcMapping;if(!m||m.context!==rcOrg()||m.mode!==rcMode||m.state!==rcState()||!rcCan('upload'))return;
 const fields=rcFields(m.side),map={};for(const f of fields){const v=rcEl('rc-map-'+f[0]).value;if(f[2]&&v==='')return showToast('Map required field: '+f[1],true);if(v!=='')map[f[0]]=Number(v);}
 if(rcMode==='bank'&&!['amount','debit','credit'].some(k=>k in map))return showToast('Map a signed amount or debit / credit columns.',true);
 if(rcMode==='bank'&&'amount' in map&&('debit' in map||'credit' in map))return showToast('Choose signed amount OR debit/credit, not both.',true);
 if(rcMode!=='bank'&&!['cgst','sgst','igst','cess'].some(k=>k in map)&&!(await dmReviewConfirm('No tax components mapped. Continue with zero tax?')))return;
 const data=m.sheets[m.sheet].slice(m.header);if(data.length>20000)return showToast('Maximum 20,000 records per import.',true);
 const raw=data.map((row,i)=>({row,i})).filter(x=>x.row?.some(v=>rcStr(v)!=='')).map(({row,i})=>{const r={sourceRow:m.header+i+1};for(const [k,n] of Object.entries(map))r[k]=row[n];if(!r.type)r.type=m.voucher;return r;});
 if(!raw.length)return showToast('No data rows found after the header.',true);
 const rows=raw.map((r,i)=>rcNormalize(r,rcMode,m.side,i,m.name,m.fmt));rcEl('dmRecoMap').close();rcSetSource(m.side,rows,m.name);
}
async function rcRun(){
 if(!rcCan('run'))return;const s=rcState();if(!s.left||!s.right)return;try{rcValidateScope();const tol=Number(rcEl('rcTolerance').value),days=Number(rcEl('rcDays').value);if(!Number.isFinite(tol)||tol<0||tol>100||!Number.isInteger(days)||days<0||days>30)throw Error('Enter valid tolerance and date window.');s.tol=tol;s.days=days;
 if(s.rows&&!(await dmReviewConfirm('Re-run reconciliation and clear manual links?')))return;s.manual=[];s.runDate=new Date().toISOString();s.view='summary';s.statuses.clear();s.parties.clear();s.search='';rcEl('dmRecoSetup').close();rcRecalculate();showToast('Reconciliation completed. Review exceptions before saving.');
 }catch(e){showToast(e.message,true);}
}
/* 04 — Export and immutable saved run snapshots */
function rcDownload(data,name,type='text/csv;charset=utf-8'){fbSaveBlob(new Blob([data],{type}),name);}
function rcCSVCell(v){let t=String(v??'');if(typeof v!=='number'&&/^[\s]*[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';}
function rcExport(selected){
 if(!rcCan('export'))return;const s=rcState(),rows=rcFiltered().filter(r=>!selected||s.selected.has(r.id));const keys=['id','sourceRow','doc','date','party','gstin','type','reference','amount','taxable','cgst','sgst','igst','cess','tax','total','itc','irn','ack','status','issue','scope'];
 const lines=[['Match group','Match status','Reason','Review note','Side','Source file',...keys]];
 for(const r of rows)for(const side of ['left','right'])for(const x of r[side])lines.push([r.id,r.status,r.reason,r.note,RC_MODES[rcMode][side],x.source,...keys.map(k=>x[k])]);rcDownload('\uFEFF'+lines.map(r=>r.map(rcCSVCell).join(',')).join('\n'),'Dashmize-'+rcMode+'-'+s.from+'-results.csv');
}
function rcSave(){
 if(!rcCan('run'))return;const s=rcState();if(!s.rows)return;const org=getOrg();org.recoRuns=org.recoRuns||[];
 const snapshot={id:Date.now()+'-'+Math.random().toString(36).slice(2,8),mode:rcMode,by:rcUser(),at:new Date().toISOString(),data:JSON.parse(JSON.stringify({from:s.from,to:s.to,gstin:s.gstin,account:s.account,left:s.left,right:s.right,manual:s.manual,tol:s.tol,days:s.days,runDate:s.runDate}))};
 org.recoRuns.unshift(snapshot);if(!fbPersist()){org.recoRuns.shift();return;}showToast('Reconciliation saved to history.');
}
function rcHistory(){
 if(!rcCan('viewhistory'))return;const runs=getOrg().recoRuns||[];
 rcDialog('dmRecoDetail','Reconciliation history','Saved snapshots for this organisation',runs.length?'<div class="dm-reco-tablewrap"><table class="dm-reco-table"><thead><tr><th>Reconciliation</th><th>Scope</th><th>Saved by</th><th>Saved at</th><th>Action</th></tr></thead><tbody>'+runs.map(r=>'<tr><td>'+rcEsc(RC_MODES[r.mode]?.title)+'</td><td>'+rcEsc(r.data.gstin||r.data.account)+' · '+rcEsc(r.data.from)+' to '+rcEsc(r.data.to)+'</td><td>'+rcEsc(r.by)+'</td><td>'+rcEsc(new Date(r.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+'</td><td>'+rcButton('Open','rcOpenRun(this.dataset.id)').replace(' onclick=',' data-id="'+rcEsc(r.id)+'" onclick=')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="text-muted">No saved reconciliations.</p>',rcButton('Close',"rcEl('dmRecoDetail').close()"));
}
async function rcOpenRun(id){if(!rcCan('viewhistory')||!rcCan('view'))return;const r=(getOrg().recoRuns||[]).find(x=>x.id===id);if(!r)return;if(rcState().rows&&!(await dmReviewConfirm('Open saved snapshot? Unsaved changes in this view may be replaced.')))return;rcMode=r.mode;rcStates[rcMode]={...JSON.parse(JSON.stringify(r.data)),view:'summary',search:'',statuses:new Set(),parties:new Set(),selected:new Set(),page:0,size:100};rcEl('dmRecoDetail').close();rcRecalculate();}
/* ============================================================
   RECONCILIATION 05 — authenticated server adapter
   Never store GST passwords, API secrets, or OTPs in this file.
   The server must enforce tenant scope, authorization, tax schema,
   idempotency, statutory eligibility and actual provider responses.
   ============================================================ */
function rcConfig(){return getOrg().recoIntegration||{enabled:false,path:'/api/reconciliation',mode:'sandbox'};}
function rcAdmin(){return currentUser?.role==='Owner'||can('businessSettings','edit');}
function dmRecoSettings(){
 if(!rcAdmin())return showToast('Only authorised administrators can change integrations.',true);
 const c=rcConfig();
 if(typeof bootstrap!=='undefined')bootstrap.Modal.getInstance(rcEl('adminModal'))?.hide();
 rcDialog('dmRecoSettingsDialog','GST & e-invoice integration',DB.settings.legalName||'Current organisation','<div class="dm-reco-note"><strong>'+ (c.enabled?'Connector configured — connection not yet verified':'Not configured')+'</strong><br>Use your authorised GST / IRP connection for GSTR-2B, e-invoice retrieval and IRN generation.</div><label class="d-flex align-items-center gap-2"><input type="checkbox" id="rcEnabled" '+(c.enabled?'checked':'')+'> Enable GST / IRP connector</label><div class="dm-reco-fields"><label>Environment<select class="form-select" id="rcEnvironment"><option value="sandbox" '+(c.mode==='sandbox'?'selected':'')+'>Sandbox / UAT</option><option value="live" '+(c.mode==='live'?'selected':'')+'>Live</option></select></label><label>API route<input id="rcEndpoint" class="form-control" value="'+rcEsc(c.path)+'" placeholder="/api/reconciliation"></label></div><div class="dm-reco-note">Connection uses your authenticated Dashmize session. No GST credentials or API keys are saved in the browser.</div><div id="rcConnectionResult" role="status"></div>',rcButton('Test connection','rcTestConnector()')+rcButton('Save settings','rcSaveConnector()',true));
}
function rcReadSettings(){const p=rcEl('rcEndpoint').value.trim();if(!/^\/api\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(p))throw Error('Enter a same-origin /api/ route.');return {enabled:rcEl('rcEnabled').checked,path:p,mode:rcEl('rcEnvironment').value};}
function rcSaveConnector(){if(!rcAdmin())return;try{const org=getOrg(),old=org.recoIntegration;org.recoIntegration=rcReadSettings();if(!fbPersist()){org.recoIntegration=old;return;}rcEl('dmRecoSettingsDialog').close();showToast('Integration settings saved. Test connection before use.');}catch(e){showToast(e.message,true);}}
async function rcCall(action,payload,config=rcConfig()){
 if(!config.enabled)throw Error('GST / IRP integration is not enabled. Configure it in Administration, or upload a register.');
 if(!/^\/api\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(config.path))throw Error('Invalid API route.');
 if(location.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Open the hosted Dashmize application to connect.');
 const context=rcOrg(),reply=await fetch(config.path+'/'+action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({organisation:currentOrgId(),gstin:rcGSTIN(),mode:config.mode,...payload}),signal:AbortSignal.timeout(45000),redirect:'error'});
 if(!reply.ok)throw Error('Connection request failed ('+reply.status+'). No records changed.');
 const data=await reply.json();if(context!==rcOrg())throw Error('Organisation or user changed during the request.');
 if(data.mode!==config.mode)throw Error('Connector environment mismatch.');if(data.error)throw Error(rcStr(data.message||data.error).slice(0,250));return data;
}
async function rcTestConnector(){if(!rcAdmin())return;let node=rcEl('rcConnectionResult');node.textContent='Testing connection…';try{const c=rcReadSettings(),r=await rcCall('health',{},c);if(r.status!=='ok')throw Error('Provider health check did not confirm availability.');node.textContent='Connection verified · '+c.mode+' · '+rcStr(r.provider||'GST / IRP adapter');}catch(e){node.textContent=e.message;}}
let rcFetching=false;
async function rcFetchPortal(){
 if(!rcCan('upload')||rcMode==='bank'||rcFetching)return;
 const mode=rcMode,s=rcState(),ctx=rcOrg(),cfg=rcConfig();rcFetching=true;
 try{
   if(cfg.mode!=='live')throw Error('Select Live in Integration Settings to import actual GST portal records. For UAT, upload a test file.');
   rcValidateScope();if(!RC_GSTIN.test(s.gstin))throw Error('A valid GSTIN is required for portal retrieval. Local file matching does not require one.');const request={gstin:s.gstin,from:s.from,to:s.to},action=mode==='gst'?'gstr2b/fetch':'einvoice/fetch';
   showToast('Requesting portal records…');
   let data=await rcCall(action,request,cfg);
   if(data.otpRequired){
     const username=(await dmReviewPrompt('GST portal username'));if(!username?.trim())return;
     const challenge=await rcCall('gst/otp/request',{gstin:s.gstin,username:username.trim()},cfg);
     if(!challenge.challengeId)throw Error('No OTP challenge returned by provider.');
     const otp=(await dmReviewPrompt('Enter the OTP sent by the authorised GST provider'));if(!otp?.trim())return;
     const verified=await rcCall('gst/otp/verify',{gstin:s.gstin,challengeId:challenge.challengeId,otp:otp.trim()},cfg);
     if(verified.status!=='verified')throw Error('OTP verification was not confirmed.');
     data=await rcCall(action,request,cfg);
   }
   if(contextChanged())return;
   if(data.status!=='ok'||rcKey(data.gstin)!==s.gstin||data.from!==s.from||data.to!==s.to||!Array.isArray(data.records)||data.records.length>20000)throw Error('Portal response does not match the selected scope or record format.');
   if(data.records.some(x=>!x||typeof x!=='object'))throw Error('Invalid portal records.');
   const name=mode==='gst'?'GST portal · GSTR-2B':'IRP · Live e-invoice records';
   rcSetSource('left',data.records.map((r,i)=>rcNormalize(r,mode,'left',i,name)),name,rcStr(data.warning));
 }catch(e){showToast(e.message,true);}finally{rcFetching=false;}
 function contextChanged(){return ctx!==rcOrg()||mode!==rcMode||s!==rcState();}
}
/* 06 — Billing integration. Official IRP responses only. */
const rcOriginalInvoiceView=dmViewInvoice;
dmViewInvoice=function(id){rcOriginalInvoiceView(id);if(!can('billing','view'))return;const i=DB.invoices.find(x=>x.id===id);if(!i)return;const panel=rcEl('billingPanel');if(!panel)return;const e=rcConfig().mode==='live'?i.einvoice:i.einvoiceSandbox||i.einvoice,box=document.createElement('section');box.className='dm-reco-invoice-box';
 box.innerHTML='<div class="d-flex justify-content-between align-items-center gap-2"><strong>E-invoice</strong>'+rcChip(e?(e.mode==='live'?'IRN generated':'Sandbox IRN'):'Not generated')+'</div>'+(e?'<div class="mt-2"><small>IRN</small><br><code>'+rcEsc(e.irn)+'</code><br><small>Acknowledgement: '+rcEsc(e.ackNo)+' · '+rcEsc(e.ackDate)+'</small></div><div class="mt-2">'+rcButton('Download IRP response','rcDownloadIRP('+Number(id)+')')+'</div>':'<div class="mt-2">'+rcButton('Generate e-invoice','rcGenerateIRP('+Number(id)+')',true,!(can('billing','create')||can('billing','edit')))+'</div>');
 panel.append(box);
};
const rcIRPBusy=new Set();
async function rcGenerateIRP(id){
 if(!can('billing','create')&&!can('billing','edit'))return;
 const i=DB.invoices.find(x=>x.id===id);if(!i||rcIRPBusy.has(id))return;
 const c=rcConfig(),resultKey=c.mode==='live'?'einvoice':'einvoiceSandbox';if(i[resultKey])return;
 const gstin=rcKey((i.hotelSnapshot||DB.settings).gstin),buyer=rcKey(i.guestGSTIN);if(!RC_GSTIN.test(gstin)||!RC_GSTIN.test(buyer))return showToast('A valid seller and recipient GSTIN is required for this B2B generation workflow.',true);
 if(!c.enabled)return showToast('Configure GST & e-invoice integration in Administration first.',true);
 if(!(await dmReviewConfirm('Generate '+(c.mode==='live'?'LIVE':'SANDBOX')+' IRN for '+i.invoiceNumber+'? Confirm that the invoice is eligible and the details are correct.')))return;
 rcIRPBusy.add(id);showToast('Submitting invoice for IRN generation…');
 try{
   const r=await rcCall('einvoice/generate',{gstin,invoiceId:i.id,invoiceNumber:i.invoiceNumber,idempotencyKey:gstin+'|'+i.invoiceNumber+'|'+i.date+'|'+c.mode,invoice:{...i}},c);
   if(r.status!=='generated'||!(/^[a-f0-9]{64}$/i.test(r.irn||''))||!r.ackNo||!r.ackDate||!r.signedInvoice||!r.signedQRCode||!r.record||rcKey(r.record.doc)!==rcKey(i.invoiceNumber)||rcKey(r.record.seller)!==gstin||rcKey(r.record.gstin)!==buyer)throw Error('IRP did not return a complete, validated invoice response. Check IRP before retrying.');
   i[resultKey]={mode:c.mode,irn:r.irn,ackNo:r.ackNo,ackDate:r.ackDate,signedInvoice:r.signedInvoice,signedQRCode:r.signedQRCode,record:r.record,status:'Active',generatedBy:rcUser(),generatedAt:new Date().toISOString()};
   if(!fbPersist()){delete i[resultKey];return showToast('IRP response received but local save failed. Retrieve the official response before retrying.',true);}dmViewInvoice(id);showToast(c.mode==='live'?'E-invoice IRN generated.':'Sandbox IRN generated. Not a legal e-invoice.');
 }catch(e){showToast(e.message,true);}finally{rcIRPBusy.delete(id);}
}
function rcDownloadIRP(id){if(!can('billing','view'))return;const i=DB.invoices.find(x=>x.id===id);const response=rcConfig().mode==='live'?i?.einvoice:i?.einvoiceSandbox||i?.einvoice;if(!response)return;rcDownload(JSON.stringify(response,null,2),'IRP-'+i.invoiceNumber.replace(/[^A-Za-z0-9_-]/g,'-')+'.json','application/json');}
/* Only admins can see and edit integration settings. */
const rcOriginalPermissions=applyPermissionsToUI;
applyPermissionsToUI=function(){rcOriginalPermissions();toggleEl('dmRecoSettingsBtn',rcAdmin());};
/* Receipt metadata is captured at actual payment confirmation, never inferred. */
dmInvoicePayment=function(id){
 const i=DB.invoices.find(x=>x.id===id);if(!i||!can('paymentStatus','edit')||!dmInvoiceDue(i))return;
 rcDialog('dmRecoDetail','Record payment',i.invoiceNumber+' · '+inr(dmInvoiceDue(i)),'<div class="dm-reco-fields"><label>Payment mode<select id="rcPayMode" class="form-select">'+['Cash','UPI','Net Banking','Card'].map(m=>'<option '+(m===i.paymentMode?'selected':'')+'>'+m+'</option>').join('')+'</select></label><label>Receipt reference / UTR<input id="rcPayRef" maxlength="100" class="form-control"></label><label>Bank account label<input id="rcPayAccount" maxlength="80" class="form-control" placeholder="Account label / last 4 digits"></label><label>Receipt date <span class="text-danger">*</span><input id="rcPayDate" type="date" class="form-control" value="'+new Date().toISOString().slice(0,10)+'"></label></div><label><input id="rcPayConfirm" type="checkbox"> I confirm the payment has been received.</label>',rcButton('Cancel',"rcEl('dmRecoDetail').close()")+rcButton('Record payment','rcCommitPayment('+Number(id)+')',true));
};
function rcCommitPayment(id){
 const i=DB.invoices.find(x=>x.id===id);if(!i||!can('paymentStatus','edit')||!dmInvoiceDue(i))return;
 const mode=rcEl('rcPayMode').value,date=rcEl('rcPayDate').value,amount=dmInvoiceDue(i);
 if(!rcEl('rcPayConfirm').checked||!rcDate(date))return showToast('Confirm receipt and enter a valid date.',true);
 const payment={id:Date.now(),bookingId:i.bookingId,type:'final',mode,amount,date,reference:rcEl('rcPayRef').value.trim(),bankAccount:rcEl('rcPayAccount').value.trim()};
 const old=i.outstanding;DB.payments.push(payment);i.outstanding=0;if(!fbPersist()){DB.payments.pop();i.outstanding=old;return;}rcEl('dmRecoDetail').close();renderDashboard();dmViewInvoice(id);showToast('Payment recorded.');
}
