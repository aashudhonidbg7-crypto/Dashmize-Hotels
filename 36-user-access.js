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
    const statusLabel = {active:'Active', pending:user.invitationDelivery === 'sent' ? 'Invited' : 'Pending delivery', deactivated:'Deactivated'}[status] || 'Unknown';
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
      button('Edit','secondary',()=>openEditUserForm(user.username));
      if (status==='pending' && user.invitationDelivery!=='sent' )
        button('Send invitation','primary',()=>dmRetryInvitation(user.username));
      button(status==='deactivated'?'Reactivate':'Deactivate',status==='deactivated'?'success':'danger',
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
async function dmToggleUser(username) {
  let user=DB.users.find(u=>u.username===username);
  if (!dmMayManage()||!user||user.username===currentUser.username||dmLastActiveOwner(user)) return showToast('You cannot change your own or the last active owner account.',true);
  const org=DB_KEY+'|'+currentOrgId(), reactivating=dmAccessStatus(user)==='deactivated';
  if (!await dmAccessConfirm(user,reactivating)) return;
  user=DB.users.find(u=>u.username===username);
  if (!dmMayManage()||!user||user.username===currentUser.username||dmLastActiveOwner(user)||org!==DB_KEY+'|'+currentOrgId()||reactivating!==(dmAccessStatus(user)==='deactivated')) return showToast('Access changed. Please try again.',true);
  const old={...user};
  if (reactivating) {user.accessStatus=user.previousAccessStatus==='pending'?'pending':'active';delete user.previousAccessStatus;}
  else {user.previousAccessStatus=dmAccessStatus(user);user.accessStatus='deactivated';}
  if (!fbPersist()) {for(const key of Object.keys(user))if(!(key in old))delete user[key];Object.assign(user,old);return;}
  renderUserAccessList();
  showToast(reactivating?'User reactivated.':'User deactivated.');
}
const dmInvitationBusy = new Set();
async function dmSendInvitation(user) {
  const endpoint=window.DASHMIZE_CONFIG?.invitationEndpoint;
  if (!endpoint) throw Error('Email service is not connected. Invitation saved for delivery.');
  const url = new URL(endpoint,document.baseURI);
  if (url.protocol!=='https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw Error('Invitation service must use HTTPS.');
  const response=await fetch(url,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
    body: JSON.stringify({email:user.username,name:user.name,designation:user.jobRole,role:user.role,permissions:user.permissions,hotel:DB.settings.legalName||''})});
  if (!response.ok) throw Error('Invitation could not be sent. Please try again.');
  const result=await response.json();
  if (result.deliveryStatus!=='sent') throw Error('Delivery not confirmed. Please check the invitation service.');
}
async function dmRetryInvitation(username) {
  const user=DB.users.find(u=>u.username===username);
  if(!dmMayManage()||!user||dmAccessStatus(user)!=='pending'||dmInvitationBusy.has(username))return;
  const org=DB_KEY+'|'+currentOrgId();
  dmInvitationBusy.add(username);
  try {
    await dmSendInvitation(user);
    if(!dmMayManage()||org!==DB_KEY+'|'+currentOrgId()||dmAccessStatus(user)!=='pending')return;
    user.invitationDelivery='sent';user.invitedAt=new Date().toISOString();
    delete user.inviteHash;delete user.inviteExpires;
    if(fbPersist())showToast('Invitation sent to '+username+'.');
    else showToast('Email was sent, but the local status could not be saved.',true);
  } catch(error) {showToast(error.message||'Invitation could not be sent.',true);}
  finally {dmInvitationBusy.delete(username);renderUserAccessList();}
}
let dmUserSaveBusy=false;
async function saveUser(){
  const value=id=>byId(id).value;
  const edit=value('u_edit_username'), username=value('u_username').trim().toLowerCase();
  const name=value('u_name').trim(), role=value('u_role'), jobRole=value('u_designation'), error=byId('u_error');
  error.textContent='';
  if(dmUserSaveBusy||!dmMayManage())return;
  if(!name||(!edit&&!/^\S+@\S+\.\S+$/.test(username))){error.textContent='Enter the full name and a valid email address.';return;}
  const permissions=role==='Owner'?Object.fromEntries(MODULES.map(m=>[m.key,[...m.actions]])):collectPermissionsFromForm();
  const save=byId('dmSaveUser');
  dmUserSaveBusy=true;save.disabled=true;
  try {
    if(edit){
      const user=DB.users.find(u=>u.username===edit);
      if(!user)throw Error('User not found.');
      if(user.role==='Owner'&&role!=='Owner'&&(user.username===currentUser.username||dmLastActiveOwner(user)))throw Error('You cannot remove your own or the last active owner access.');
      const old={...user};Object.assign(user,{name,role,jobRole,permissions});
      if(!fbPersist()){Object.assign(user,old);return;}
      if(user.username===currentUser.username){currentUser=user;dmWriteSession(user);applyUserMenu();}
      showToast('Access updated.');
    } else {
      if(dmAuthUser(username))throw Error('This email already has an account or invitation.');
      // Persist the unsent record before making a request, so a failed request can be retried.
      const user={username,name,role,jobRole,permissions,accessStatus:'pending',invitationDelivery:'pending',invitedAt:''};
      DB.users.push(user);
      if(!fbPersist()){DB.users.pop();return;}
    }
    renderUserAccessList();
    bootstrap.Modal.getInstance(byId('userFormModal'))?.hide();
    if(!edit)await dmRetryInvitation(username);
  }catch(e){error.textContent=e.message||'Unable to save access.';}
  finally{dmUserSaveBusy=false;save.disabled=false;}
}
const dmOpenInviteBase14=openInviteForm,dmOpenEditUserBase14=openEditUserForm;
openInviteForm=function(){if(!dmMayManage())return;dmOpenInviteBase14();byId('dmSaveUser').textContent='Send invitation';};
openEditUserForm=function(username){if(!dmMayManage())return;dmOpenEditUserBase14(username);byId('dmSaveUser').textContent='Save access';};

// Preserve acceptance of legacy locally issued invitations. New invitations
// are delivered by the server and must be validated by the production auth backend.
let dmInviteRouteToken='';
async function dmReadInviteRoute(){
 const match=location.hash.match(/^#invite=([a-f0-9]{64})$/);if(!match){if(!currentUser&&(new URLSearchParams(location.search).get('view')==='signup'||document.documentElement.dataset.authPage==='signup'))dmShowAuthPane('signup');return;}
 dmInviteRouteToken=match[1];currentUser=null;sessionStorage.removeItem('grlv_session');byId('appShell').style.display='none';byId('loginScreen').style.display='grid';dmShowAuthPane('invite');
 try{const hash=await dmRecoveryDigest(dmInviteRouteToken),u=DB.users.find(x=>x.inviteHash===hash&&dmAccessStatus(x)==='pending'&&x.inviteExpires>Date.now());if(!u)throw Error('This invitation is invalid, expired, or no longer active.');byId('dmInviteAcceptText').textContent='Join '+(DB.settings.legalName||'your hotel')+' as '+u.name+' ('+u.username+').';byId('dmInviteAcceptForm').hidden=false;}catch(e){dmAuthMessage('dmInviteError',e.message);byId('dmInviteAcceptForm').hidden=true;}
}
async function dmAcceptInvitation(){
 await dmAuthBusy('dmInviteAcceptSubmit','dmInviteError',async()=>{
 const p=byId('dmInvitePassword').value;if(!dmPasswordPolicy(p))return dmAuthMessage('dmInviteError',dmPasswordHint);if(p!==byId('dmInviteConfirm').value)return dmAuthMessage('dmInviteError','Passwords do not match.');
 const digest=await dmRecoveryDigest(dmInviteRouteToken),latest=JSON.parse(localStorage.getItem(DB_KEY)||'null');const u=latest?.users?.find(x=>x.inviteHash===digest&&dmAccessStatus(x)==='pending'&&x.inviteExpires>Date.now());if(!u)return dmAuthMessage('dmInviteError','This invitation is no longer active.');
 const credentials={};await dmSetPassword(credentials,p);const code=await dmIssueRecovery(credentials);
 // Re-read immediately before committing so a revoked or accepted invitation cannot be reused.
 const fresh=JSON.parse(localStorage.getItem(DB_KEY)||'null'),target=fresh?.users?.find(x=>x.username===u.username&&x.inviteHash===digest&&dmAccessStatus(x)==='pending'&&x.inviteExpires>Date.now());if(!target)return dmAuthMessage('dmInviteError','This invitation is no longer active.');
 Object.assign(target,credentials,{accessStatus:'active',acceptedAt:new Date().toISOString()});delete target.inviteHash;delete target.inviteExpires;delete target.previousAccessStatus;
 saveDB(fresh);DB=migrateDB(fresh);dmInviteRouteToken='';try{history.replaceState(null,'',location.pathname+location.search);}catch{}byId('loginUser').value=target.username;dmShowRecovery(code,'Invitation accepted','Your access is active. Save the recovery code and continue to sign in.');
 });}
byId('dmInviteAcceptForm').addEventListener('submit',e=>{e.preventDefault();dmAcceptInvitation();});
window.addEventListener('storage',e=>{if(e.key!==DB_KEY||!currentUser||!e.newValue)return;try{const u=JSON.parse(e.newValue).users.find(x=>x.username===currentUser.username);if(!dmUserIsActive(u))doLogout();}catch{}});
dmReadInviteRoute();
