/* Presentation refinements. Matching, invoice and accounting engines are unchanged. */
const dmRegisterBeforeV24 = dmvRegister;
dmvRegister = function(root, config) {
  dmRegisterBeforeV24(root, config);
  const node = typeof root === 'string' ? byId(root) : root;
  const add = node?.querySelector('[data-add]');
  const bulk = node?.querySelector('[data-bulkadd]');
  if (!add || !bulk || add.parentNode !== bulk.parentNode || add.parentNode.classList.contains('dm-stock-split')) return;
  const group = document.createElement('div');
  group.className = 'dm-stock-split btn-group';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Add records');
  add.before(group);
  group.append(add, bulk);
};

/* Reconciliation workspace — scope belongs to the source drawer, not the page. */
function rc24Register() {
  const bank = rcMode === 'bank', sales = rcMode === 'sales';
  const records = bank ? (DB.payments || []) : sales ? (DB.invoices || []) :
    (getOrg().expenses || []).filter(e => ['Approved','Paid'].includes(e.status));
  const months = [...new Set(records.map(r => String(r.date || '').slice(0,7)).filter(m => /^\d{4}-\d{2}$/.test(m)))].sort().reverse();
  const heading = bank ? 'Recorded receipts by month' : sales ? 'Sales invoices by month' : 'Purchase register by month';
  const cols = bank ? ['Date','Reference','Mode','Account','Amount'] : sales ? ['Date','Invoice','Guest','Total','E-invoice'] : ['Date','Invoice','Supplier','Total','Status'];
  const values = r => bank ? [r.date,r.reference||r.utr||('Booking '+r.bookingId),r.mode||'—',r.bankAccount||'Not mapped',inr(r.amount)] :
    sales ? [r.date,r.invoiceNumber,r.guestName,inr(r.total),dmEStatusLabel(r)||'Not generated'] :
    [r.date,r.invoiceNo,r.vendorName,inr(r.total),r.status];
  return '<section class="dm24-records"><div class="dm24-section-head"><h6>'+heading+'</h6><span>'+records.length+' records</span></div>'+
    (months.length ? months.map(month => {
      const rows = records.filter(r => String(r.date||'').slice(0,7)===month);
      const total = rows.reduce((sum,r)=>sum+(Number(bank?r.amount:r.total)||0),0);
      const name = new Date(month+'-01T12:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
      return '<details><summary><span>'+rcEsc(name)+'</span><small>'+rows.length+' records</small><strong>'+inr(total)+'</strong></summary><div class="dm24-month-table">'+dmvSimpleTable(cols,rows.map(r=>values(r).map(rcEsc)))+'</div></details>';
    }).join('') : '<div class="dm24-register-empty"><i class="bi bi-inbox"></i> No recorded transactions yet.</div>')+'</section>';
}
rcRender = function() {
  if (!rcCan('view')) return;
  const s=rcState(), c=RC_MODES[rcMode], bank=rcMode==='bank';
  const hasSources=!!(s.left||s.right);
  const heading = bank ? 'Upload statement' : rcMode==='sales' ? 'Reconcile invoices' : 'Start reconciliation';
  const action = hasSources ? 'Review sources' : heading;
  rcEl('dmRecoRoot').innerHTML =
    '<header class="dm-reco-heading"><h4>Reconciliation</h4></header>'+
    '<nav class="dm-reco-tabs" aria-label="Reconciliation type">'+Object.entries(RC_MODES).map(([k,v])=>'<button class="'+(k===rcMode?'active':'')+'" onclick="rcSwitch(\''+k+'\')">'+rcEsc(v.tab)+'</button>').join('')+'</nav>'+
    '<section class="dm24-reco-intro"><div><h5>'+rcEsc(c.title)+'</h5><p>'+({bank:'Compare bank credits against recorded receipts.',sales:'Compare sales invoices with e-invoice records.',gst:'Compare your purchase register with GSTR-2B.'}[rcMode])+'</p></div>'+(!s.rows?rcButton('<i class="bi bi-'+(bank?'upload':'arrow-repeat')+'"></i> '+action,'rcSetup()',true,!rcCan('run')):'')+'</section>'+
    (hasSources?'<div class="dm24-current-scope"><i class="bi bi-calendar3"></i> '+rcEsc(s.from)+' – '+rcEsc(s.to)+(bank?' · '+rcEsc(s.account):s.gstin?' · '+rcEsc(s.gstin):'')+'</div>':'')+
    (!s.rows?rc24Register():'<div id="dmRecoResults" class="dm-reco-result"></div>');
  if(s.rows) rcRenderResults();
};

function rc24ScopeError(message) {
  const el=rcEl('rc24ScopeError');
  if(el){el.textContent=message;el.hidden=!message;}
}
async function rc24CommitScope() {
  const s=rcState(), bank=rcMode==='bank';
  const candidate={from:rcEl('rc24From').value,to:rcEl('rc24To').value};
  if(bank)candidate.account=rcEl('rc24Account').value.trim();
  else candidate.gstin=rcKey(rcEl('rc24GSTIN').value);
  if(!/^\d{4}-\d{2}$/.test(candidate.from)||!/^\d{4}-\d{2}$/.test(candidate.to)||candidate.from>candidate.to){rc24ScopeError('Select a valid period.');return false;}
  if(bank&&!candidate.account){rc24ScopeError('Enter a bank account label or last four digits.');return false;}
  if(!bank&&candidate.gstin&&!RC_GSTIN.test(candidate.gstin)){rc24ScopeError('Enter a valid GSTIN or leave it blank.');return false;}
  rc24ScopeError('');
  if(Object.keys(candidate).every(k=>candidate[k]===s[k]))return true;
  if((s.left||s.right||s.rows)&&!(await dmReviewConfirm('Change this scope? Current unsaved imports and results will be cleared.')))return false;
  Object.assign(s,candidate,{left:null,right:null,rows:null,manual:[],search:'',page:0});
  s.selected.clear();s.statuses.clear();s.parties.clear();
  rcRender();rcSetup();return true;
}
async function rc24SourceAction(action,side) {
  if(!rcCan('run'))return;
  if(action!=='run'&&!rcCan('upload'))return;
  if(!(await rc24CommitScope()))return;
  if(action==='upload')rcEl('rc-file-'+side).click();
  else if(action==='internal')rcInternal(side);
  else if(action==='fetch')rcFetchPortal();
  else if(action==='run')rcRun();
}
rcSetup = function() {
  if(!rcCan('run'))return;
  const s=rcState(), c=RC_MODES[rcMode], bank=rcMode==='bank', dis=!rcCan('upload');
  const accounts=[...new Set((DB.payments||[]).map(p=>p.bankAccount).filter(Boolean))];
  const star='<span class="dm24-required">*</span>';
  const scope='<section class="dm24-drawer-scope"><label>'+ (bank?'Bank account '+star:'GSTIN <small>(optional)</small>')+
     (bank?'<input id="rc24Account" required list="rc24Accounts" class="form-control" placeholder="Account label / last 4 digits" value="'+rcEsc(s.account)+'"><datalist id="rc24Accounts">'+accounts.map(v=>'<option value="'+rcEsc(v)+'"></option>').join('')+'</datalist>':
     '<input id="rc24GSTIN" class="form-control" maxlength="15" placeholder="Organisation GSTIN" value="'+rcEsc(s.gstin)+'">')+'</label>'+
     '<div class="dm-reco-fields"><label>From month '+star+'<input required type="month" id="rc24From" class="form-control" value="'+rcEsc(s.from)+'"></label><label>To month '+star+'<input required type="month" id="rc24To" class="form-control" value="'+rcEsc(s.to)+'"></label></div><p id="rc24ScopeError" role="alert" hidden></p>'+
     '</section>';
  const source=side=>{
    const left=side==='left',src=s[side],internal=!left||rcMode==='sales';
    return '<section class="dm24-drawer-source"><div class="dm-reco-source-label"><h6>'+rcEsc(c[side])+'</h6><button class="btn btn-sm btn-link" onclick="rcTemplate(\''+side+'\')">Template</button></div>'+
      (src?'<div class="dm-reco-loaded"><i class="bi bi-file-earmark-check"></i><div><strong>'+rcEsc(src.name)+'</strong><small>'+src.rows.length+' records · Ready'+(src.warning?' · '+rcEsc(src.warning):'')+'</small></div><button class="btn btn-sm" '+(dis?'disabled':'')+' aria-label="Remove source" onclick="rcRemoveSource(\''+side+'\')"><i class="bi bi-trash"></i></button></div>':'')+
      '<button '+(dis?'disabled':'')+' class="dm-reco-upload-card" onclick="rc24SourceAction(\'upload\',\''+side+'\')"><i class="bi bi-cloud-arrow-up"></i><strong>'+(src?'Replace ':'Upload ')+rcEsc(c[side])+'</strong><small>CSV, Excel (.xlsx) or JSON</small></button>'+
      '<input hidden type="file" id="rc-file-'+side+'" accept=".csv,.tsv,.xlsx,.json" onchange="rcUpload(\''+side+'\',this.files[0])">'+
      '<div class="dm24-source-actions">'+(internal?rcButton('<i class="bi bi-database"></i> '+(left?'Load stored IRP records':'Load from Dashmize'),'rc24SourceAction(\'internal\',\''+side+'\')',false,dis):'')+
      (left&&!bank?rcButton('<i class="bi bi-cloud-download"></i> Fetch from portal','rc24SourceAction(\'fetch\',\''+side+'\')',false,dis):'')+'</div></section>';
  };
  rcDialog('dmRecoSetup',bank?'Upload bank statement':c.title,DB.settings.legalName||'Current organisation',
    scope+source('left')+source('right')+
    '<div class="dm25-reco-links">'+(bank?'<button type="button" class="btn btn-sm btn-link" onclick="rcEl(\'dmRecoSetup\').close();dmStatementLogs()">Statement logs</button>':'')+(rcCan('viewhistory')?'<button type="button" class="btn btn-sm btn-link" onclick="rcEl(\'dmRecoSetup\').close();rcHistory()">Previous reconciliations</button>':'')+'</div>'+
    '<details class="dm-reco-advanced"><summary>Matching settings</summary><div class="dm-reco-fields"><label>Amount tolerance (₹)<input id="rcTolerance" type="number" min="0" max="100" step=".01" class="form-control" value="'+s.tol+'"></label><label>Suggested match date window (days)<input id="rcDays" type="number" min="0" max="30" class="form-control" value="'+s.days+'"></label></div></details><p class="dm-reco-policy">Suggested matches require review. Imported records do not alter the books.</p>',
    '<small class="text-muted">'+(s.left&&s.right?'Both sources ready':'Load both sources to continue')+'</small>'+rcButton('<i class="bi bi-play"></i> Run reconciliation','rc24SourceAction(\'run\')',true,!s.left||!s.right));
};

/* Police report — a paginated view of source records. Removal is session-only. */
let dmPoliceState=null;
const dmRenderReportBeforeV24=renderReport;
renderReport=function(){
  dmRenderReportBeforeV24();
  const active=byId('rpt_category').value==='police';
  byId('dmLegacyReports')?.classList.toggle('dm-police-active',active);
  if(!active)return;
  const keys=[];
  getFilteredBookingsForReport().forEach(b=>{
    if(DB.guests.some(g=>g.id===b.guestId))keys.push(String(b.id)+':primary');
    (b.additionalGuests||[]).forEach((g,i)=>keys.push(String(b.id)+':additional:'+i));
  });
  const snapshot=JSON.stringify([DB_KEY,...lastReportRows]);
  if(!dmPoliceState||dmPoliceState.snapshot!==snapshot){
    dmPoliceState={snapshot,rows:lastReportRows.map((values,i)=>({id:keys[i]||String(i),values})),headers:[...lastReportHeaders],selected:new Set(),excluded:new Set(),size:10,page:0};
  }
  dmPoliceRender();
};
function dmPoliceRender(){
  const s=dmPoliceState;
  if(!s)return;
  const rows=s.rows.filter(r=>!s.excluded.has(r.id));
  lastReportRows=rows.map(r=>r.values);lastReportHeaders=s.headers;
  const max=Math.max(0,Math.ceil(rows.length/s.size)-1);s.page=Math.max(0,Math.min(s.page,max));
  const page=rows.slice(s.page*s.size,(s.page+1)*s.size);
  const pbtn=(key,label,disabled)=>'<button class="btn btn-sm" data-police-page="'+key+'" '+(disabled?'disabled':'')+' aria-label="'+key+' page">'+label+'</button>';
  const out=byId('reportOutput');
  out.innerHTML='<div class="dm-police-toolbar">'+(s.selected.size?'<span>'+s.selected.size+' selected</span><button id="dmPoliceActions" class="btn btn-sm btn-outline-secondary">Actions <i class="bi bi-chevron-down"></i></button><button id="dmPoliceClear" class="btn btn-sm btn-link">Clear</button>':'')+(s.excluded.size?'<button id="dmPoliceRestore" class="btn btn-sm btn-link">Restore '+s.excluded.size+' hidden records</button>':'')+'</div>'+
    '<div class="dm-police-table"><table><thead><tr><th><input type="checkbox" id="dmPoliceAll" aria-label="Select page" '+(page.length&&page.every(r=>s.selected.has(r.id))?'checked':'')+'></th>'+s.headers.map(h=>'<th>'+rcEsc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    (page.map(r=>'<tr><td><input type="checkbox" data-police-id="'+rcEsc(r.id)+'" aria-label="Select report row" '+(s.selected.has(r.id)?'checked':'')+'></td>'+r.values.map(v=>'<td>'+rcEsc(v)+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+(s.headers.length+1)+'" class="text-center text-muted py-4">No records found.</td></tr>')+
    '</tbody></table></div><div class="dm-police-footer"><label>Rows per page: <select id="dmPoliceSize">'+[10,25,50,100].map(n=>'<option '+(n===s.size?'selected':'')+'>'+n+'</option>').join('')+'</select></label><div><span>'+ (rows.length?s.page*s.size+1:0)+'–'+Math.min(rows.length,(s.page+1)*s.size)+' of '+rows.length+'</span>'+pbtn('first','«',s.page===0)+pbtn('previous','‹',s.page===0)+pbtn('next','›',s.page===max)+pbtn('last','»',s.page===max)+'</div></div>';
  byId('dmPoliceAll').onchange=e=>{page.forEach(r=>e.target.checked?s.selected.add(r.id):s.selected.delete(r.id));dmPoliceRender();};
  out.querySelectorAll('[data-police-id]').forEach(b=>b.onchange=()=>{b.checked?s.selected.add(b.dataset.policeId):s.selected.delete(b.dataset.policeId);dmPoliceRender();});
  byId('dmPoliceSize').onchange=e=>{s.size=+e.target.value;s.page=0;dmPoliceRender();};
  out.querySelectorAll('[data-police-page]').forEach(b=>b.onclick=()=>{s.page=({first:0,previous:s.page-1,next:s.page+1,last:max})[b.dataset.policePage];dmPoliceRender();});
  const actions=byId('dmPoliceActions');
  if(actions)actions.onclick=()=>bookingPopup(actions,[
    ['Export selected',()=>exportCSV('police_report_selected',s.headers,s.rows.filter(r=>s.selected.has(r.id)).map(r=>r.values))],
    ['Remove selected from report view',async()=>{if(await dmReviewConfirm('Hide selected rows from this report view only? Source booking, guest and statutory records remain unchanged.')){s.selected.forEach(id=>s.excluded.add(id));s.selected.clear();dmPoliceRender();}}]
  ]);
  if(byId('dmPoliceClear'))byId('dmPoliceClear').onclick=()=>{s.selected.clear();dmPoliceRender();};
  if(byId('dmPoliceRestore'))byId('dmPoliceRestore').onclick=()=>{s.excluded.clear();dmPoliceRender();};
}
