/* Dashmize Hotels v27 — authenticated Supabase UAT adapter.
 * No demo credentials, local workspace persistence or privileged API keys.
 * Keep all writes behind RPC authorization and optimistic concurrency.
 */
(() => {
  'use strict';
  const cfg = window.DASHMIZE_CONFIG || {};
  const keys = ['settings','roomTypes'];
  const coreKeys=['rooms','guests','bookings','invoices','payments','nextId'];
  let canonicalCore=null, commandBusy=false, uncertainCommand=null;
  const legacyKeys=['organizations','roomAudit','fnb','otaSettings','otaInbox','reviewV22'];
  let legacyBaseline=null, rendering=false;
  const clone = x => JSON.parse(JSON.stringify(x));
  const emailValid = x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
  let client, identity, hotels=[], ready=false, active=false, recovery=false, starting=false;
  let revision=0, pending=null, running=null, failure=null, lastSaved=null;
  let signedInUser=null, onboarding=null, inviteSetup=false;
  const get = id=>document.getElementById(id);
  const redirect = () => new URL('login/',document.baseURI).href;
  const fail = e => { throw new Error(e?.message || 'Unable to complete the request.'); };
  const rpc = async (name,args={}) => {
    if(!client) throw Error('Backend is not configured.');
    const {data,error}=await client.rpc(name,args); if(error)fail(error); return data;
  };
  const auth = async promise => { const {data,error}=await promise; if(error)fail(error); return data; };
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;if(cls)n.className=cls;return n;};
  const button=(txt,fn,cls='btn btn-primary')=>{const b=el('button',txt,cls);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){status(e.message,true);}finally{b.disabled=false;}};return b;};
  let banner;
  function status(message,error=false){
    if(!banner){banner=el('div','', 'dm-cloud-status');banner.setAttribute('role','status');Object.assign(banner.style,{position:'fixed',bottom:'12px',right:'12px',zIndex:'10000',padding:'9px 14px',background:'#fff',border:'1px solid #b7c2d3',borderRadius:'6px',boxShadow:'0 2px 12px #0002',maxWidth:'calc(100vw - 24px)',fontSize:'13px'});document.body.append(banner);}
    banner.textContent=message;banner.style.color=error?'#a32121':'#243856';banner.hidden=!message;
  }
  function hidePortal(){ready=false;active=false;DB_KEY='';DB=loadDB();currentUser=null;roomSnapshot=[];get('appShell').style.display='none';get('loginScreen').style.display='grid';}
  window.dmCoreView=work=>{const previous=rendering;rendering=true;try{return work();}finally{rendering=previous;if(!previous)legacyBaseline=clone(Object.fromEntries(legacyKeys.map(k=>[k,DB[k]??loadDB()[k]])));}};
  function payload(db){return clone(Object.fromEntries(keys.map(k=>[k,db[k]??loadDB()[k]])));}
  function blockSave(e){
    failure=e;status('Not saved to cloud. Editing is paused.',true);
    let d=get('dmCloudSaveDialog');
    if(!d){d=el('dialog');d.id='dmCloudSaveDialog';d.className='dm-add-dialog';document.body.append(d);d.addEventListener('cancel',ev=>ev.preventDefault());}
    d.replaceChildren(el('h5','Cloud save interrupted'),el('p',String(e.message||e)),el('p','Your latest changes are only in this tab. Retry, or reload the last saved cloud records (unsaved changes will be lost).'));
    d.append(button('Retry save',async()=>{failure=null;d.close();await pump();},'btn btn-primary me-2'),button('Reload cloud records',()=>{if(confirm('Discard unsaved changes and reload?')){pending=null;failure=null;location.reload();}},'btn btn-outline-danger'));
    if(!d.open)d.showModal();
  }
  async function pump(){
    if(running)return running;
    if(!pending||failure||!ready)return;
    running=(async()=>{
      while(pending&&!failure&&ready){
        const batch=pending;pending=null;
        try{
          const result=await rpc('dm_save_core_settings',{p_hotel:DB_KEY,p_revision:revision,p_settings:batch.settings,p_room_types:batch.roomTypes});
          revision=result.revision;lastSaved=batch;
          if(pending)status('Saving to cloud…');else status('Saved to cloud');
        }catch(e){pending=pending||batch;blockSave(e);}
      }
    })().finally(()=>{running=null;});
    return running;
  }
  window.dmCloudQueueSave=db=>{
    if(!ready||!active||!currentUser||currentUser.role!=='Owner'||rendering)return;
    if(failure)throw Error('Cloud save paused. Retry or reload.');
    if(uncertainCommand)throw Error('Previous operation outcome is uncertain. Reload before editing.');
    if(commandBusy)throw Error('Wait for the current server operation.');
    if(canonicalCore && coreKeys.some(k=>JSON.stringify(db[k])!==JSON.stringify(canonicalCore[k]))) {
      for(const k of coreKeys)db[k]=clone(canonicalCore[k]);
      roomSnapshot=clone(DB.rooms);
      throw Error('This legacy action cannot change server-controlled records. Use the supported V2 actions.');
    }
    if(legacyBaseline && legacyKeys.some(k=>JSON.stringify(db[k]??loadDB()[k])!==JSON.stringify(legacyBaseline[k]))) {
      for(const k of legacyKeys)db[k]=clone(legacyBaseline[k]);
      throw Error('This preview module is not connected to V2. No transaction was saved.');
    }
    const next=payload(db);
    if(JSON.stringify(next)===JSON.stringify(pending||lastSaved)&&!running)return;
    pending=next;status('Saving to cloud…');void pump();
  };
  async function flush(){
    while(pending||running){if(failure)throw Error('Resolve the unsaved cloud changes first.');await pump();if(running)await running;}
    if(failure)throw Error('Resolve the unsaved cloud changes first.');
  }
  window.addEventListener('beforeunload',e=>{if(pending||running||failure){e.preventDefault();e.returnValue='';}});
  const refresh=async()=>{identity=await rpc('dm_bootstrap');hotels=identity.hotels;return identity;};
  const choose=async id=>{await flush();sessionStorage.setItem('dm_cloud_hotel',id);location.reload();};
  function clearOnboarding(){if(onboarding){onboarding.remove();onboarding=null;}for(const id of Object.values(dmAuthPanes))get(id).hidden=true;}
  async function enter(hotel){
    clearOnboarding();
    if(hotel.role!=='Owner'){showMember(hotel);return;}
    const data=await rpc('dm_get_workspace',{p_hotel:hotel.id});
    DB_KEY=hotel.id;revision=data.revision;DB={...loadDB(),...data.data,users:data.users};
    signedInUser=DB.users.find(u=>u.userId===identity.profile.id&&dmUserIsActive(u));
    if(!signedInUser||signedInUser.role!=='Owner')throw Error('Owner access is no longer active.');
    sessionStorage.setItem('dm_cloud_hotel',hotel.id);
    DB=migrateDB(DB);roomSnapshot=clone(DB.rooms);lastSaved=payload(DB);canonicalCore=clone(Object.fromEntries(coreKeys.map(k=>[k,DB[k]])));
    ready=true;active=true;dmEnterPortal(signedInUser);window.dmCoreView(initApp);status('Connected to core backend');
  }
  function panel(title,description){
    clearOnboarding(); const host=get('loginFormBox').parentElement;
    onboarding=el('section','','dm-auth-pane');onboarding.append(el('h2',title),el('p',description,'dm-auth-subtitle'));host.append(onboarding);
    return onboarding;
  }
  function showMember(hotel){
    const p=panel(hotel.name,'Your hotel membership is verified. Use your assigned core operations.');
    if(window.dmCoreStaffPanel){window.dmCoreStaffPanel(p,hotel,rpc,()=>showOnboarding(),doLogout);return;}
    const perms=hotel.permissions||{};
    const regs=[['rooms','rooms'],['guests','guests'],['bookings','bookings'],['invoices','billing'],['payments','paymentManagement'],['fnb_orders','fnb'],['stock_items','expenses']];
    const output=el('pre');Object.assign(output.style,{maxHeight:'300px',overflow:'auto',whiteSpace:'pre-wrap',fontSize:'12px'});
    for(const [reg,mod] of regs)if((perms[mod]||[]).includes('view'))p.append(button(reg.replaceAll('_',' '),async()=>{const res=await rpc('dm_read_register',{p_hotel:hotel.id,p_register:reg,p_limit:50});output.textContent=JSON.stringify(res.rows,null,2);},'btn btn-outline-primary m-1'));
    p.append(output,button('Choose hotel',showOnboarding,'btn btn-outline-secondary me-2'),button('Sign out',doLogout,'btn btn-outline-danger'));
  }
  function showOnboarding(){
    const p=panel('Your hotel workspace','Choose an existing hotel, accept an invitation, or create your own hotel.');
    for(const h of hotels)p.append(button(h.name+' · '+h.role,()=>enter(h),'btn btn-outline-primary d-block w-100 mb-2'));
    for(const inv of identity.invitations||[])p.append(button('Accept invitation · '+inv.hotel,async()=>{await rpc('dm_accept_invite',{p_invite:inv.id});await refresh();const h=hotels.find(x=>x.id===inv.hotelId);if(h)await enter(h);else showOnboarding();},'btn btn-outline-primary d-block w-100 mb-2'));
    const name=el('input');name.className='form-control my-2';name.placeholder='Hotel legal name';name.maxLength=160;name.value=signedInUser?.user_metadata?.hotel_name||'';
    p.append(name,button('Create new hotel',async()=>{if(!name.value.trim())throw Error('Enter the hotel legal name.');const id=await rpc('dm_create_hotel',{p_name:name.value.trim(),p_full_name:identity.profile.name});await refresh();await enter(hotels.find(h=>h.id===id));},'btn btn-primary d-block w-100 mb-2'),button('Sign out',doLogout,'btn btn-outline-secondary'));
  }
  // Core commands are server transactions. Do not report success before an acknowledged RPC.
  window.dmCoreCommand=async(action,input,hotelId=DB_KEY)=>{
    if(!client||!hotelId||commandBusy||uncertainCommand)throw Error('Another operation is pending or requires a refresh.');
    const ownerPortal=ready&&active&&hotelId===DB_KEY;
    commandBusy=true;status('Submitting server operation…');
    const requestId=crypto.randomUUID();
    const args={p_hotel:hotelId,p_request:requestId,p_action:action,p_input:input};
    try {
      if(ownerPortal)await flush();
      let result;
      // An HTTP/transport interruption may mean the server committed. Retry only with the SAME key.
      for(let attempt=0;attempt<2;attempt++){
        let response;try{response=await client.rpc('dm_core_command',args);}catch{response=null;}
        if(response&&!response.error){result=response.data;break;}
        const e=response?.error;
        if(e?.code&&/^[0-9A-Z]{5}$/.test(e.code)&&!e.code.startsWith('08'))throw Error(e.message||'Operation rejected.');
        if(attempt===1){uncertainCommand=args;throw Error('Connection interrupted. Operation status is uncertain. Reload your workspace before any new action.');}
      }
      if(ownerPortal){
        try{
          const data=await rpc('dm_get_workspace',{p_hotel:hotelId});
          revision=data.revision;DB={...loadDB(),...data.data,users:data.users};
          const wasReady=ready;ready=false;DB=migrateDB(DB);ready=wasReady;roomSnapshot=clone(DB.rooms);
          lastSaved=payload(DB);canonicalCore=clone(Object.fromEntries(coreKeys.map(k=>[k,DB[k]])));legacyBaseline=clone(Object.fromEntries(legacyKeys.map(k=>[k,DB[k]??loadDB()[k]])));
          currentUser=DB.users.find(u=>u.userId===identity.profile.id&&dmUserIsActive(u));
          if(!currentUser||currentUser.role!=='Owner')throw Error('Hotel access changed.');
        }catch(e){uncertainCommand=args;throw Error('Operation acknowledged, but refresh failed. Reload to see saved records.');}
      }
      status('Server operation saved.');return result;
    }catch(e){status(e.message,true);throw e;}finally{commandBusy=false;}
  };
  window.dmCoreQuery=(name,args={})=>rpc(name,args);
  window.dmCoreFlush=flush;
  async function boot(){
    if(starting||active||recovery||inviteSetup||!client)return;
    starting=true;
    try{
      const s=await auth(client.auth.getSession());if(!s.session)return;
      const {user}=await auth(client.auth.getUser());if(!user?.email_confirmed_at)throw Error('Verify your email before signing in.');
      signedInUser=user;await refresh();
      // A public signup supplies a name for a NEW hotel, never an authorization role.
      // The RPC checks verified identity, prior memberships and pending invitations.
      const firstHotelName=String(user.user_metadata?.hotel_name||'').trim();
      if(!hotels.length&&!identity.invitations.length&&firstHotelName.length>=1&&firstHotelName.length<=160){
        await rpc('dm_provision_first_hotel',{p_name:firstHotelName});
        await refresh();
      }
      const preferred=sessionStorage.getItem('dm_cloud_hotel');
      const selected=hotels.find(h=>h.id===preferred)||(hotels.length===1&&!identity.invitations.length?hotels[0]:null);
      if(selected)await enter(selected);else showOnboarding();
    }catch(e){hidePortal();dmShowAuthPane('login');dmAuthMessage('loginError',e.message);}
    finally{starting=false;}
  }
  dmLoginIdentifierValid=()=>emailValid(dmAuthValue('loginUser').trim());
  doLogin=async()=>{
    if(!client)return dmAuthMessage('loginError','Backend connection is not configured.');
    if(dmLoginInProgress||!dmLoginIdentifierValid())return;
    dmLoginInProgress=true;get('dmLoginSubmit').disabled=true;
    try{
      const email=dmAuthValue('loginUser').trim().toLowerCase();
      await auth(client.auth.signInWithPassword({email,password:dmAuthValue('loginPass')}));
      if(get('dmRememberEmail').checked)localStorage.setItem('dm_remembered_username',email);else localStorage.removeItem('dm_remembered_username');
      get('loginPass').value='';await boot();
    }catch(e){dmAuthMessage('loginError',e.message);}
    finally{dmLoginInProgress=false;dmSyncLoginFormState(true);}
  };
  doSignup=async()=>dmAuthBusy('dmSignupSubmit','signupError',async()=>{
    if(!client)return dmAuthMessage('signupError','Backend connection is not configured.');
    const name=dmAuthValue('su_name').trim(),hotel=dmAuthValue('su_legalname').trim(),email=dmAuthValue('su_email').trim().toLowerCase(),password=dmAuthValue('su_pass');
    if(!name||!hotel||!emailValid(email))return dmAuthMessage('signupError','Enter your name, hotel and valid email.');
    if(!dmPasswordPolicy(password)||password!==dmAuthValue('su_pass2'))return dmAuthMessage('signupError',dmPasswordHint+' Passwords must match.');
    try{const result=await auth(client.auth.signUp({email,password,options:{emailRedirectTo:redirect(),data:{full_name:name,hotel_name:hotel}}}));
      if(result.session){await client.auth.signOut();throw Error('Email confirmation must be enabled in Supabase before deployment.');}
      dmAuthEl('loginUser').value=email;dmShowAuthPane('login');dmAuthMessage('loginError','If registration is available for this email, check your inbox and verify your email before logging in.',true);
    }catch(e){dmAuthMessage('signupError',e.message);}
  });
  forgotStep1=async()=>dmAuthBusy('dmRecoverySubmit','fp_error1',async()=>{
    if(!client)return dmAuthMessage('fp_error1','Backend connection is not configured.');
    const email=dmAuthValue('fp_username').trim().toLowerCase();if(!emailValid(email))return dmAuthMessage('fp_error1','Enter a valid email.');
    try{await auth(client.auth.resetPasswordForEmail(email,{redirectTo:redirect()+'?recovery=1'}));dmAuthMessage('fp_error1','If the account exists, an email with a reset link will arrive shortly.',true);}catch(e){dmAuthMessage('fp_error1',e.message);}
  });
  forgotStep2=async()=>dmAuthBusy('dmResetSubmit','fp_error2',async()=>{
    if(!recovery||!client)return dmAuthMessage('fp_error2','Open the password reset link from your email.');
    const password=dmAuthValue('fp_newpass');if(!dmPasswordPolicy(password)||password!==dmAuthValue('fp_confirmpass'))return dmAuthMessage('fp_error2',dmPasswordHint+' Passwords must match.');
    try{await auth(client.auth.updateUser({password}));await auth(client.auth.signOut());recovery=false;history.replaceState(null,'',location.pathname);hidePortal();dmShowAuthPane('login');dmAuthMessage('loginError','Password updated. Sign in with your new password.',true);}catch(e){dmAuthMessage('fp_error2',e.message);}
  });
  dmStartSocial=async provider=>{
    if(!client)return dmAuthMessage('loginError','Backend connection is not configured.');
    if(!cfg.oauthProviders?.includes(provider))return dmAuthMessage('loginError','This sign-in provider is not configured.',true);
    try{await auth(client.auth.signInWithOAuth({provider:provider==='microsoft'?'azure':'google',options:{redirectTo:redirect(),...(provider==='microsoft'?{scopes:'email'}:{})}}));}catch(e){dmAuthMessage('loginError',e.message);}
  };
  doLogout=async()=>{try{await flush();if(client)await auth(client.auth.signOut());sessionStorage.removeItem('dm_cloud_hotel');hidePortal();location.assign(redirect());}catch(e){status(e.message,true);}};
  dmRegistry=()=>hotels.map(h=>({key:h.id,name:h.id===DB_KEY?DB.settings.legalName:h.name}));
  dmSwitchOrg=async key=>{try{if(key===DB_KEY)return dmToggleOrg(false);if(!hotels.some(h=>h.id===key))throw Error('No hotel access.');await choose(key);}catch(e){status(e.message,true);}};
  dmSaveOrganisation=async event=>{event.preventDefault();try{await flush();const name=get('dmNewOrgName').value.trim();if(!name)return;const id=await rpc('dm_create_hotel',{p_name:name});await choose(id);}catch(e){status(e.message,true);}};
  dmRenameOrg=async org=>{try{await flush();const name=prompt('Hotel legal name',org.name);if(!name?.trim())return;await rpc('dm_rename_hotel',{p_hotel:org.key,p_name:name.trim()});location.reload();}catch(e){status(e.message,true);}};
  dmDeleteOrg=async org=>{try{if(org.key===DB_KEY)throw Error('Switch to another hotel before archiving.');if(!confirm('Archive '+org.name+'? Records are retained.'))return;await flush();await rpc('dm_archive_hotel',{p_hotel:org.key});await refresh();dmRenderOrgs();}catch(e){status(e.message,true);}};
  // UUID is stable when the hotel legal name changes.
  currentOrgId=()=>DB_KEY||'UNAUTHENTICATED';
  const refreshUsers=async()=>{DB.users=await rpc('dm_members',{p_hotel:DB_KEY});currentUser=DB.users.find(u=>u.userId===identity.profile.id);renderUserAccessList();applyUserMenu();};
  dmSendInvitation=async u=>{
    const {data,error}=await client.functions.invoke('invite-hotel-user',{body:{hotelId:DB_KEY,email:u.username,name:u.name,role:u.role,designation:u.jobRole,permissions:u.permissions}});
    if(error)fail(error);return data;
  };
  dmRetryInvitation=async username=>{const u=DB.users.find(x=>x.username===username);if(!u)return;try{const result=await dmSendInvitation(u);await refreshUsers();showToast(result.message,result.deliveryStatus!=='sent');}catch(e){showToast(e.message,true);}};
  saveUser=async()=>{
    if(!dmMayManage()||dmUserSaveBusy)return;
    dmUserSaveBusy=true;get('dmSaveUser').disabled=true;get('u_error').textContent='';
    try{
      const edit=get('u_edit_username').value,role=get('u_role').value,jobRole=get('u_designation').value,name=get('u_name').value.trim(),username=get('u_username').value.trim().toLowerCase(),permissions=role==='Owner'?{}:collectPermissionsFromForm();
      if(edit){const u=DB.users.find(x=>x.username===edit);if(!u?.userId)throw Error('Pending invitations must be revoked and reissued.');await rpc('dm_update_member',{p_hotel:DB_KEY,p_user:u.userId,p_role:role,p_designation:jobRole,p_permissions:permissions,p_active:u.accessStatus==='active'});showToast('Access updated.');}
      else {if(!name||!emailValid(username))throw Error('Enter a name and valid email.');const result=await dmSendInvitation({username,name,role,jobRole,permissions});showToast(result.message,result.deliveryStatus!=='sent');}
      await refreshUsers();bootstrap.Modal.getInstance(get('userFormModal'))?.hide();
    }catch(e){get('u_error').textContent=e.message;}
    finally{dmUserSaveBusy=false;get('dmSaveUser').disabled=false;}
  };
  dmToggleUser=async username=>{const u=DB.users.find(x=>x.username===username);if(!u||!dmMayManage())return;try{
    if(u.invitationId){if(!confirm('Revoke this invitation?'))return;await rpc('dm_revoke_invite',{p_hotel:DB_KEY,p_invite:u.invitationId});}
    else{if(u.userId===identity.profile.id||!await dmAccessConfirm(u,u.accessStatus==='deactivated'))return;await rpc('dm_update_member',{p_hotel:DB_KEY,p_user:u.userId,p_role:u.role,p_designation:u.jobRole,p_permissions:u.permissions,p_active:u.accessStatus==='deactivated'});}
    await refreshUsers();showToast('Access updated.');
  }catch(e){showToast(e.message,true);}};
  dmProfileSave=async e=>{e.preventDefault();try{
    const p=dmAuthValue('dmProfileNew'),confirm=dmAuthValue('dmProfileConfirm');
    if(p||confirm){if(!dmPasswordPolicy(p)||p!==confirm)throw Error(dmPasswordHint+' Passwords must match.');await auth(client.auth.signInWithPassword({email:identity.profile.email,password:dmAuthValue('dmProfileOld')}));await auth(client.auth.updateUser({password:p}));}
    await rpc('dm_update_profile',{p_name:dmAuthValue('dmProfileName').trim(),p_mobile:dmAuthValue('dmProfileMobile').trim()});
    await refresh();await refreshUsers();get('dmProfileDialog').close();showToast('Profile updated.');
  }catch(e){get('dmProfileError').textContent=e.message;}};
  dmProfileRecovery=async()=>{try{await auth(client.auth.resetPasswordForEmail(identity.profile.email,{redirectTo:redirect()+'?recovery=1'}));get('dmProfileError').textContent='Password reset email requested.';}catch(e){get('dmProfileError').textContent=e.message;}};
  // Documents: private Storage bucket, owner-only policy. No IndexedDB.
  fbFileStore=async()=>{throw Error('Legacy attachment workflows are disabled until their server module is connected.');};
  dmRenderGuestDocs=async target=>{target.replaceChildren(el('p','Guest identity document uploads are disabled in this UAT build. Do not upload real guest identity documents.','text-muted'));};
  // Keep only ephemeral notifications in memory; no booking details in browser storage.
  let notices=[];dmNotices=()=>notices;dmNoticeSave=rows=>{notices=rows;dmNoticeRender(dmUnreadOnly);};
  const baseToast=showToast;showToast=(msg,isError=false)=>baseToast(!isError&&(pending||running)?msg+' — cloud save pending.':msg,isError);
  dmBindAuth();
  const disabledMessage=()=>{dmAuthMessage('loginError','Backend is not configured. Set the Supabase URL and publishable key in config.js.');dmAuthMessage('signupError','Backend is not configured.');};
  if(!cfg.supabaseUrl||!cfg.supabasePublishableKey||!window.supabase?.createClient){disabledMessage();return;}
  try{
    const url=new URL(cfg.supabaseUrl);
    if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('HTTPS is required.');
    client=window.supabase.createClient(url.href.replace(/\/$/,''),cfg.supabasePublishableKey,{auth:{flowType:'pkce',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true,
      storage:{getItem:key=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).getItem(key),setItem:(key,val)=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).setItem(key,val),removeItem:key=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).removeItem(key)}
    }});
  }catch(e){disabledMessage();return;}
  function enterRecovery(){recovery=true;hidePortal();dmShowAuthPane('forgot');get('forgotStep1').hidden=true;get('forgotStep2').hidden=false;clearOnboardingRecovery();}
  function clearOnboardingRecovery(){if(onboarding){onboarding.remove();onboarding=null;}}
  client.auth.onAuthStateChange((event,session)=>{
    setTimeout(()=>{
      if(event==='PASSWORD_RECOVERY'&&session)enterRecovery();
      else if(event==='SIGNED_OUT'){if(active||onboarding){hidePortal();location.assign(redirect());}}
      else if(session&&new URLSearchParams(location.search).get('recovery')==='1')enterRecovery();
      else if(session&&(event==='SIGNED_IN'||event==='INITIAL_SESSION'))void boot();
    },0);
  });
  // Token-hash templates avoid cross-device PKCE verifier failures. Tokens are
  // one-use and are cleared from the address bar before other navigation.
  const qp=new URLSearchParams(location.search);
  const token=qp.get('auth_token'),type=qp.get('auth_type');
  if(token&&type==='recovery')recovery=true;
  if(token&&type==='invite')inviteSetup=true;
  get('dmInviteAcceptForm').addEventListener('submit',async event=>{
    event.preventDefault();
    if(!inviteSetup)return;
    const p=dmAuthValue('dmInvitePassword');
    if(!dmPasswordPolicy(p)||p!==dmAuthValue('dmInviteConfirm'))return dmAuthMessage('dmInviteError',dmPasswordHint+' Passwords must match.');
    try{await auth(client.auth.updateUser({password:p}));inviteSetup=false;await boot();}catch(e){dmAuthMessage('dmInviteError',e.message);}
  });
  window.addEventListener('DOMContentLoaded',async()=>{
    if(token&&['email','invite','recovery'].includes(type)){
      history.replaceState(null,'',location.pathname);
      try{
        await auth(client.auth.verifyOtp({token_hash:token,type}));
        if(type==='recovery'){enterRecovery();return;}
        if(type==='invite'){dmShowAuthPane('invite');get('dmInviteAcceptText').textContent='Set your password, then accept your verified hotel invitation.';get('dmInviteAcceptForm').hidden=false;return;}
      }catch(e){recovery=false;inviteSetup=false;dmShowAuthPane('login');dmAuthMessage('loginError','This email link is invalid or expired. Request a new link.');return;}
    }
    if(document.documentElement.dataset.authPage==='signup'&&!qp.has('code'))dmShowAuthPane('signup');
    void boot();
  });
})();
