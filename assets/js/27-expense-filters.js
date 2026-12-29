/* DASHMIZE V5 — shared expense checkbox filters */
function dmExpenseCheckboxMenu(button, options, selected, apply){
  document.querySelector('.booking-file-menu')?.remove();
  const menu=document.createElement('div');menu.className='booking-file-menu booking-checkbox-menu dm-exp-checkbox-menu';
  menu.setAttribute('role','group');menu.setAttribute('aria-label','Filter options');
  const draft=new Set(selected), inputs=[];
  const allLabel=document.createElement('label');allLabel.className='dm-filter-option dm-filter-all';
  const allBox=document.createElement('input');allBox.type='checkbox';
  allLabel.append(allBox,document.createTextNode('All'));menu.append(allLabel);
  const body=document.createElement('div');body.className='dm-filter-options';menu.append(body);
  function sync(){allBox.checked=draft.size===0;allBox.indeterminate=false;inputs.forEach(([key,box])=>{box.checked=draft.has(key);});}
  allBox.onchange=()=>{draft.clear();sync();};
  for(const [key,label] of options){
    const row=document.createElement('label');row.className='dm-filter-option';
    const box=document.createElement('input');box.type='checkbox';inputs.push([key,box]);
    box.onchange=()=>{box.checked?draft.add(key):draft.delete(key);sync();};
    row.append(box,document.createTextNode(String(label??'—')));body.append(row);
  }
  if(!options.length){const empty=document.createElement('div');empty.className='small text-muted p-2';empty.textContent='No filter values available';body.append(empty);}
  sync();
  const footer=document.createElement('div');footer.className='booking-menu-footer';
  const clear=document.createElement('button');clear.type='button';clear.textContent='Clear filter';
  const done=document.createElement('button');done.type='button';done.textContent='Apply';
  const close=e=>{if(!menu.contains(e.target)&&!button.contains(e.target))cleanup();};
  const keyClose=e=>{if(e.key==='Escape')cleanup();};
  function cleanup(){menu.remove();document.removeEventListener('click',close);document.removeEventListener('keydown',keyClose);}
  clear.onclick=()=>{cleanup();apply(new Set());};
  done.onclick=()=>{cleanup();apply(new Set(draft));};
  if(selected.size)footer.append(clear);footer.append(done);menu.append(footer);document.body.append(menu);
  const rect=dmCompactAnchorRect(button);menu.style.left=Math.max(8,Math.min(rect.right-menu.offsetWidth,dmCompactViewportWidth()-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(rect.bottom+4,dmCompactViewportHeight()-menu.offsetHeight-8))+'px';
  setTimeout(()=>{if(menu.isConnected){document.addEventListener('click',close);document.addEventListener('keydown',keyClose);}},0);
}

/* Vendor master — scoped selection, multi-select status filter, pagination,
   and safe individual/bulk deletion without affecting expense history. */
let dmVendorPage=0,dmVendorSize=50,dmVendorQuery='',dmVendorStatus=new Set(),dmVendorScope='';
const dmVendorSelection=new Set();
function dmVendorScopeKey(){return String(DB_KEY)+'|'+currentOrgId()+'|'+(currentUser?.username||'');}
function dmVendorEnsureScope(){
  const scope=dmVendorScopeKey();
  if(scope!==dmVendorScope){
    dmVendorScope=scope;dmVendorSelection.clear();dmVendorPage=0;dmVendorQuery='';dmVendorStatus.clear();
    if(byId('dmVendorSearch'))byId('dmVendorSearch').value='';
  }
}
function dmVendorLinked(v,org=getOrg()){return org.expenses.some(e=>String(e.vendorId)===String(v.id));}
function dmVendorCanDelete(v,org=getOrg()){return !!v&&!v.isSystem&&!dmVendorLinked(v,org);}
function dmVendorRows(){
  const query=dmVendorQuery.trim().toLowerCase();
  return getOrg().vendors.filter(v=>(!dmVendorStatus.size||dmVendorStatus.has(v.status))&&(!query||[v.name,v.company,v.gstin,v.mobile,v.status].join(' ').toLowerCase().includes(query)));
}
function dmVendorVisibleRows(){return dmVendorRows().slice(dmVendorPage*dmVendorSize,(dmVendorPage+1)*dmVendorSize);}
function dmVendorApplyStatus(selected){dmVendorStatus=new Set(selected);dmVendorPage=0;dmVendorSelection.clear();renderVendorsList();}
function dmVendorStatusMenu(button){
  dmExpenseCheckboxMenu(button,[['Active','Active'],['Inactive','Inactive']],dmVendorStatus,dmVendorApplyStatus);
}
function dmVendorClearFilters(){dmVendorStatus.clear();dmVendorQuery='';dmVendorPage=0;dmVendorSelection.clear();byId('dmVendorSearch').value='';renderVendorsList();}
function dmVendorMark(id,on){
  dmVendorEnsureScope();const org=getOrg(),v=org.vendors.find(v=>v.id===id);
  if(!expCan('delete')||!dmVendorCanDelete(v,org))return;
  on?dmVendorSelection.add(id):dmVendorSelection.delete(id);renderVendorsList();
}
function dmVendorMarkPage(on){
  dmVendorEnsureScope();if(!expCan('delete'))return;
  const org=getOrg();dmVendorVisibleRows().filter(v=>dmVendorCanDelete(v,org)).forEach(v=>on?dmVendorSelection.add(v.id):dmVendorSelection.delete(v.id));renderVendorsList();
}
function dmVendorSetPage(page){dmVendorPage=Math.max(0,Number(page)||0);renderVendorsList();}
function dmVendorSetSize(size){if([50,100,300,500].includes(Number(size))){dmVendorSize=Number(size);dmVendorPage=0;renderVendorsList();}}
function dmVendorMenu(button,id){
  const org=getOrg(),v=org.vendors.find(x=>x.id===id);if(!v||v.isSystem)return;
  const actions=[];
  if(expCan('edit'))actions.push(['Edit',()=>openVendorModal(id,false)],[v.status==='Active'?'Deactivate':'Activate',()=>toggleVendorStatus(id)]);
  if(expCan('delete'))actions.push(['Delete',()=>dmDeleteVendors([id])]);
  if(actions.length)bookingPopup(button,actions);
}
async function dmDeleteVendors(ids){
  dmVendorEnsureScope();if(!expCan('delete'))return showToast('You do not have permission to delete vendors.',true);
  const scope=dmVendorScopeKey(),org=getOrg(),unique=[...new Set(ids)];
  if(!unique.length)return showToast('Select vendors to delete.',true);
  const rows=unique.map(id=>org.vendors.find(v=>v.id===id));
  if(rows.some(v=>!dmVendorCanDelete(v,org)))return showToast('The system vendor and vendors linked to expenses cannot be deleted. Deactivate linked vendors instead.',true);
  const yes=await dashmizeDeleteConfirm(rows.length===1?'Delete vendor?':'Delete selected vendors?',rows.length===1?'Permanently remove '+rows[0].name+'?':`Permanently remove ${rows.length} selected vendors? Existing expense records will not be changed.`);
  if(!yes)return;
  if(scope!==dmVendorScopeKey()||!expCan('delete'))return showToast('Vendor selection changed. Please try again.',true);
  const latest=getOrg(),current=unique.map(id=>latest.vendors.find(v=>v.id===id));
  if(current.some(v=>!dmVendorCanDelete(v,latest)))return showToast('One or more vendors are now linked to expenses. No vendors were deleted.',true);
  const previous=latest.vendors;
  latest.vendors=previous.filter(v=>!unique.includes(v.id));
  if(!fbPersist()){latest.vendors=previous;return;}
  unique.forEach(id=>dmVendorSelection.delete(id));
  populateVendorSelect();renderVendorsList();showToast(rows.length===1?'Vendor deleted.':rows.length+' vendors deleted.');
}
const dmPreviousVendorToggle=toggleVendorStatus;
toggleVendorStatus=function(id){
  if(!expCan('edit'))return showToast('Permission denied.',true);
  const v=getOrg().vendors.find(v=>v.id===id);if(!v||v.isSystem)return showToast('This vendor cannot be modified.',true);
  dmPreviousVendorToggle(id);
};
renderVendorsList=function(){
  if(!expCan('view'))return;
  dmVendorEnsureScope();
  const org=getOrg(),rows=dmVendorRows(),canDelete=expCan('delete'),canEdit=expCan('edit');
  const pages=Math.max(1,Math.ceil(rows.length/dmVendorSize));
  dmVendorPage=Math.min(dmVendorPage,pages-1);
  const page=dmVendorVisibleRows(),selectable=page.filter(v=>dmVendorCanDelete(v,org));
  for(const id of [...dmVendorSelection])if(!canDelete||!rows.some(v=>v.id===id&&dmVendorCanDelete(v,org)))dmVendorSelection.delete(id);
  toggleEl('dmAddVendorBtn',expCan('create'));
  byId('dmVendorActions').innerHTML=`${dmVendorStatus.size||dmVendorQuery?'<button class="btn btn-sm btn-outline-secondary" onclick="dmVendorClearFilters()">Clear filters</button>':''}${dmVendorSelection.size?`<span class="small text-muted">${dmVendorSelection.size} selected</span><button class="btn btn-sm btn-outline-danger" onclick="dmDeleteVendors([...dmVendorSelection])"><i class="bi bi-trash me-1"></i> Delete selected</button><button class="btn btn-sm btn-link" onclick="dmVendorSelection.clear();renderVendorsList()">Clear</button>`:''}`;
  byId('dmVendorHead').innerHTML=`<tr><th><input id="dmVendorSelectAll" type="checkbox" aria-label="Select deletable vendors on this page" ${!canDelete||!selectable.length?'disabled':''} ${selectable.length&&selectable.every(v=>dmVendorSelection.has(v.id))?'checked':''} onchange="dmVendorMarkPage(this.checked)"></th><th>Vendor</th><th>Company</th><th>GSTIN</th><th>Mobile</th><th>Total Expenses</th><th>Last Expense</th><th>Status <button class="btn btn-sm p-0 ms-1 ${dmVendorStatus.size?'text-primary':''}" aria-label="Filter vendor status" onclick="dmVendorStatusMenu(this)"><i class="bi bi-funnel"></i></button></th><th>Actions</th></tr>`;
  const header=byId('dmVendorSelectAll');if(header)header.indeterminate=selectable.some(v=>dmVendorSelection.has(v.id))&&!selectable.every(v=>dmVendorSelection.has(v.id));
  byId('vendorsBody').innerHTML=page.map(v=>{
    const linked=org.expenses.filter(e=>String(e.vendorId)===String(v.id)),total=linked.reduce((sum,e)=>sum+Number(e.total||0),0),last=linked.map(e=>e.date).filter(Boolean).sort().at(-1)||'—';
    const eligible=canDelete&&dmVendorCanDelete(v,org),notice=v.isSystem?'Built-in system vendor':linked.length?'Vendor has linked expense records':!canDelete?'Delete permission required':'Select vendor';
    return `<tr><td><input type="checkbox" title="${safeText(notice)}" aria-label="Select ${safeText(v.name)}" ${eligible?'':'disabled'} ${dmVendorSelection.has(v.id)?'checked':''} onchange="dmVendorMark(${v.id},this.checked)"></td><td>${safeText(v.name)}${v.isSystem?' <span class="badge bg-secondary">System</span>':''}</td><td>${safeText(v.company||'—')}</td><td>${safeText(v.gstin||'—')}</td><td>${safeText(v.mobile||'—')}</td><td>${inr(total)}</td><td>${safeText(last)}</td><td><span class="exp-badge ${v.status==='Active'?'exp-approved':'exp-draft'}">${safeText(v.status)}</span></td><td>${!v.isSystem&&(canEdit||canDelete)?`<button type="button" class="fb-dots" aria-label="Actions for ${safeText(v.name)}" onclick="dmVendorMenu(this,${v.id})">⋮</button>`:'<span class="text-muted">—</span>'}</td></tr>`;
  }).join('')||'<tr><td colspan="9" class="text-center text-muted py-4">No vendors found.</td></tr>';
  const start=dmVendorPage*dmVendorSize;
  byId('dmVendorFooter').innerHTML=`<label>Rows per page <select aria-label="Rows per page" onchange="dmVendorSetSize(this.value)">${[50,100,300,500].map(n=>`<option ${n===dmVendorSize?'selected':''}>${n}</option>`).join('')}</select></label><div class="dm-vendor-paging"><span>${rows.length} records</span><button class="btn btn-sm" aria-label="Previous page" ${dmVendorPage===0?'disabled':''} onclick="dmVendorSetPage(dmVendorPage-1)"><i class="bi bi-chevron-left"></i></button><span>Page <select aria-label="Page number" onchange="dmVendorSetPage(+this.value-1)">${Array.from({length:pages},(_,i)=>`<option value="${i+1}" ${i===dmVendorPage?'selected':''}>${i+1}</option>`).join('')}</select> of ${pages}</span><button class="btn btn-sm" aria-label="Next page" ${dmVendorPage+1>=pages?'disabled':''} onclick="dmVendorSetPage(dmVendorPage+1)"><i class="bi bi-chevron-right"></i></button></div>`;
};
