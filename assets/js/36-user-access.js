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
    const statusLabel = {active:'Active', pending:user.invitationDelivery === 'sent' ? 'Invited' : user.invitationDelivery === 'available' ? 'Awaiting acceptance' : 'Email not sent', deactivated:'Deactivated'}[status] || 'Unknown';
    const row = document.createElement('tr');
    row.innerHTML = '<td>'+safeText(user.username)+'</td><td>'+safeText(user.name)+'</td><td><span class="badge '+(user.role==='Owner'?'bg-primary':'bg-secondary')+'">'+safeText(user.role)+'</span></td><td>'+safeText(user.jobRole||'—')+'</td><td><span class="dm-access-state dm-access-'+safeText(status)+'">'+statusLabel+'</span></td><td class="dm-user-actions"></td>';
    const actions = row.lastElementChild;
    function button(label, style, action, disabled=false) {
      const btn = document.createElement('button');
      btn.type='button'; btn.className='btn btn-sm btn-outline-'+style;
      btn.textContent=label; btn.onclick=action; btn.disabled=disabled;
      actions.append(btn);
    }
    if (dmMayManage()) {
      button('Edit','secondary',()=>openEditUserForm(user.username),user.username===currentUser.username);
      if (status==='pending' && !['sent','available'].includes(user.invitationDelivery) )
        button('Send invitation','primary',()=>dmRetryInvitation(user.username));
      button(status==='pending'?'Revoke':status==='deactivated'?'Reactivate':'Deactivate',status==='deactivated'?'success':'danger',
        ()=>dmToggleUser(user.username),user.username===currentUser.username||dmLastActiveOwner(user));
    }
    host.append(row);
  }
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
openInviteForm=function(){if(!dmMayManage())return;dmOpenAccessEditor(()=>{dmOpenInviteBase14();byId('u_name').disabled=false;byId('dmSaveUser').textContent='Send invitation';});};
openEditUserForm=function(username){if(!dmMayManage())return;dmOpenAccessEditor(()=>{dmOpenEditUserBase14(username);byId('u_name').disabled=!!DB.users.find(u=>u.username===username)?.userId;byId('dmSaveUser').textContent='Save access';});};

