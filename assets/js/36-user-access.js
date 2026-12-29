/* User Access — management UI and backend invitation adapter.
   No email preview, local invitation URL generation or mail credentials here.
   The backend must authenticate the administrator, check the organisation and
   permissions, issue a single-use token and send the email. */
function dmAccessStatus(user) {
  return user.accessStatus || 'active';
}
function dmMayManage() {
  return dmUserIsActive(currentUser) && currentUser.role === 'Owner';
}
function dmLastActiveOwner(user) {
  return user.role === 'Owner' && dmUserIsActive(user) &&
    DB.users.filter(u => u.role === 'Owner' && dmUserIsActive(u)).length <= 1;
}
function renderUserAccessList() {
  const host = byId('userAccessBody');
  host.replaceChildren();
  for (const user of DB.users) {
    const status = dmAccessStatus(user);
    const statusLabel = {active:'Active', pending:({sent:'Invited',available:'Acceptance available',pending:'Pending delivery',failed:'Email not sent'}[user.invitationDelivery]||'Pending delivery'), deactivated:'Deactivated'}[status] || 'Unknown';
    const row = document.createElement('tr');
    row.innerHTML = '<td>'+safeText(user.username)+'</td><td>'+safeText(user.name)+'</td><td><span class="badge '+(user.role==='Owner'?'bg-primary':'bg-secondary')+'">'+safeText(user.role)+'</span></td><td>'+safeText(user.jobRole||'—')+'</td><td><span class="dm-access-state dm-access-'+safeText(status)+'">'+safeText(statusLabel)+'</span></td><td class="dm-user-actions"></td>';
    const actions = row.lastElementChild, items=[];
    if (dmMayManage() && user.username!==currentUser.username) {
      items.push(['Edit access',()=>openEditUserForm(user.username)]);
      if(status==='pending')items.push([user.invitationDelivery==='sent'?'Resend invitation':'Send invitation',()=>dmRetryInvitation(user.username)]);
      if(!dmLastActiveOwner(user))items.push([status==='pending'?'Revoke invitation':status==='deactivated'?'Reactivate':'Deactivate',()=>dmToggleUser(user.username)]);
    }
    if(items.length){
      const trigger=document.createElement('button');trigger.type='button';trigger.className='dm-user-more';trigger.setAttribute('aria-label','Actions for '+user.name);trigger.innerHTML='<i class="bi bi-three-dots-vertical" aria-hidden="true"></i>';
      trigger.onclick=()=>dmUserActionsMenu(trigger,items);actions.append(trigger);
    }else actions.textContent='—';
    host.append(row);
  }
  if(!host.children.length){const row=document.createElement('tr');row.innerHTML='<td colspan="6" class="text-center text-muted py-3">No users found.</td>';host.append(row);}
}
function dmUserActionsMenu(trigger,items){
  const modal=byId('userAccessModal');modal.querySelector('.dm-user-action-menu')?.remove();
  const menu=document.createElement('div');menu.className='dm-user-action-menu';menu.setAttribute('role','group');menu.setAttribute('aria-label','User actions');
  const close=()=>{menu.remove();trigger.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);modal.removeEventListener('scroll',close,true);modal.removeEventListener('hide.bs.modal',close);};
  const outside=e=>{if(!menu.contains(e.target)&&e.target!==trigger&&!trigger.contains(e.target))close();};
  const key=e=>{if(e.key==='Escape'){e.stopPropagation();close();trigger.focus();}};
  for(const [label,action] of items){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{close();if(trigger.disabled)return;trigger.disabled=true;trigger.innerHTML='<span class="spinner-border spinner-border-sm" role="status" aria-label="Processing"></span>';try{await action();}finally{if(trigger.isConnected){trigger.disabled=false;trigger.innerHTML='<i class="bi bi-three-dots-vertical" aria-hidden="true"></i>';}}};menu.append(b);}
  modal.append(menu);const a=trigger.getBoundingClientRect(),r=modal.getBoundingClientRect();
  menu.style.left=Math.max(8,Math.min(a.right-r.left-menu.offsetWidth,r.width-menu.offsetWidth-8))+'px';
  menu.style.top=Math.max(8,Math.min(a.top-r.top+(a.height-menu.offsetHeight)/2,r.height-menu.offsetHeight-8))+'px';
  trigger.setAttribute('aria-expanded','true');document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);modal.addEventListener('scroll',close,true);modal.addEventListener('hide.bs.modal',close,{once:true});menu.firstElementChild?.focus();
}
function dmAccessConfirm(user, reactivating) {
  const dialog=byId('dmAccessConfirmDialog');
  if (dialog.open) return Promise.resolve(false);
  byId('dmAccessConfirmTitle').textContent=reactivating?'Reactivate user?':'Deactivate user?';
  byId('dmAccessConfirmName').textContent=user.name+' · '+user.username;
  byId('dmAccessConfirmBody').textContent=reactivating?
    'This user will regain the access assigned to their role. If their invitation is still pending, they must accept it before signing in.':
    'This user will no longer be able to sign in or access this hotel workspace. Their profile, assigned permissions and activity will be retained. You can reactivate their account at any time.';
  const confirmButton=byId('dmAccessConfirmAction');
  confirmButton.textContent=reactivating?'Reactivate user':'Deactivate user';
  confirmButton.className='btn '+(reactivating?'btn-primary':'btn-danger');
  dialog.returnValue='cancel';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});
    dialog.showModal();
  });
}
let dmUserSaveBusy=false;
async function dmToggleUser(){showToast('Backend unavailable.',true);}
async function dmSendInvitation(){throw Error('Backend unavailable.');}
async function dmRetryInvitation(){showToast('Backend unavailable.',true);}
async function saveUser(){showToast('Backend unavailable.',true);}
const dmOpenInviteBase14=openInviteForm,dmOpenEditUserBase14=openEditUserForm;
function dmOpenAccessEditor(open){
  const list=byId('userAccessModal'),editor=byId('userFormModal');
  const launch=()=>{open();if(list.dataset.returnToList==='1')editor.addEventListener('hidden.bs.modal',()=>{delete list.dataset.returnToList;renderUserAccessList();bootstrap.Modal.getOrCreateInstance(list).show();},{once:true});};
  if(list.classList.contains('show')){
    list.dataset.returnToList='1';list.addEventListener('hidden.bs.modal',launch,{once:true});bootstrap.Modal.getInstance(list)?.hide();
  }else launch();
}
openInviteForm=function(){if(!dmMayManage())return;dmOpenAccessEditor(()=>{dmOpenInviteBase14();byId('u_name').disabled=byId('u_lastname').disabled=false;byId('dmSaveUser').textContent='Send invitation';});};
openEditUserForm=function(username){if(!dmMayManage())return;dmOpenAccessEditor(()=>{dmOpenEditUserBase14(username);byId('u_name').disabled=byId('u_lastname').disabled=!!DB.users.find(u=>u.username===username)?.userId;byId('dmSaveUser').textContent='Save access';});};


byId('userAccessModal')?.addEventListener('shown.bs.modal',async()=>{
 const modal=byId('userAccessModal'),toolbar=modal.querySelector('.modal-body');if(!toolbar||!window.dmInvitationProviderStatus||!dmMayManage())return;
 const previous=toolbar.querySelector('.dm-invite-config-note');previous?.remove();
 const hotel=DB_KEY;
 try{const result=await window.dmInvitationProviderStatus();if(DB_KEY!==hotel||!modal.classList.contains('show')||!result||result.configured!==false)return;
 const note=document.createElement('p');note.className='dm-invite-config-note text-muted small mb-2';note.textContent='Invitation email delivery is not configured. Pending users can accept using their verified Dashmize account.';toolbar.querySelector('table')?.before(note);
 }catch{}
});
