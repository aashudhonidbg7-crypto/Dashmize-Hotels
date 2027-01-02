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
  let acceptingInvite=null;
  let signedInUser=null, onboarding=null, inviteSetup=false, verifiedAwaitingContinue=false, linkPending=false, linkToken=null, pendingEmail='';
  const pendingKey='dm_pending_verification', stageKey='dm_auth_verified_stage';
  let otpKind='signup', otpVerifying=false, resendUntil=0, resendTimer=null, preparedHotel=null;
  const get = id=>document.getElementById(id);
  const redirect = () => new URL('login/',document.baseURI).href;
  const fail = e => { const error=new Error(e?.message || 'Unable to complete the request.');error.code=e?.code;error.status=e?.status;throw error; };
  const rpc = async (name,args={}) => {
    if(!client) throw Error('Backend is not configured.');
    const {data,error}=await client.rpc(name,args); if(error)fail(error); return data;
  };
  const auth = async promise => { const {data,error}=await promise; if(error)fail(error); return data; };
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;if(cls)n.className=cls;return n;};
  const button=(txt,fn,cls='btn btn-primary')=>{const b=el('button',txt,cls);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){status(e.message,true);}finally{b.disabled=false;}};return b;};
  // Only known validation failures are shown directly. Technical details stay in developer logs.
  const safeErrors={
    'Invalid current/future stay date range':'Check-in must be within the current financial year or later, and check-out must be after check-in (maximum 365 nights).',
    'Room unavailable':'This room is unavailable. Choose another room.',
    'Guest unavailable':'Select an active guest.',
    'Invalid additional guest names':'Check the additional guest names and guest count.',
    'Only confirmed reservations can be edited':'Only confirmed reservations can be edited.',
    'Only confirmed reservations can be cancelled':'Only confirmed reservations can be cancelled.',
    'Booking or room is not ready for check-in':'Check-in is not available for this reservation today.',
    'Only checked-in stays can check out':'Only checked-in reservations can check out.',
    'Reservation has receipts; correction or refund approval is required before editing or cancelling':'This reservation has receipts. A correction or refund must be reviewed first.'
  };
  function userError(error){
    const message=error?.message||'';
    if(safeErrors[message])return safeErrors[message];
    if(message.startsWith('DM_VALIDATION:'))return message.slice(14).trim();
    if(error?.code==='23P01')return 'The room is already reserved for these dates. Choose another room or dates.';
    if(error?.code==='42501')return 'You do not have permission for this action.';
    if(error?.code==='23505')return 'A matching record already exists. Check your existing records.';
    return '';
  }
  window.dmSupportError=(error,context='operation',reference=crypto.randomUUID(),detail='',options={})=>{
    console.error('Dashmize operation failed',{context,reference,code:error?.code||'unknown',status:error?.status||null});
    let d=get('dmSupportDialog');
    if(!d){d=el('dialog','','dm-support-dialog');d.id='dmSupportDialog';document.body.append(d);}
    const headings={'invoice.issue':'Tax invoice could not be generated','Generate invoice':'Tax invoice could not be generated','Invoice preview':'Invoice preview could not be loaded','View invoice':'Invoice could not be opened','Download invoice':'Invoice PDF could not be downloaded','booking.complete':'Past stay could not be recorded','booking.checkout':'Guest checkout could not be completed','booking.checkin':'Guest check-in could not be completed','booking.create':'Booking could not be created','booking.edit':'Booking could not be updated','gst.reconcile':'GST reconciliation could not be completed','bank.reconcile':'Bank reconciliation could not be completed','login':'Sign-in could not be completed','signup':'Account could not be created'};
    const [entity,action]=String(context).split('.'),generic=({room:'Room',guest:'Guest',expense:'Expense',vendor:'Vendor',purchase:'Procurement',stock:'Stock',fnb:'F&B',payment:'Payment',booking:'Booking',invoice:'Invoice',gst:'GST reconciliation',bank:'Bank reconciliation'})[entity];
    d.replaceChildren(el('div','!','dm-support-icon'),el('h3',options.acknowledged?'Saved, but records could not refresh':headings[context]||(generic?generic+' '+(action==='create'?'creation':action==='edit'?'update':'operation')+' could not be completed':'Operation could not be completed')));
    if(options.booking&&options.confirmed)d.append(el('p','Booking '+options.booking+' remains pending for invoicing.','dm-support-detail'));
    if(detail)d.append(el('p',detail,'dm-support-detail'));
    const reason=options.reason||userError(error);
    if(reason){const p=el('p','','dm-support-detail');p.append(el('strong','Reason: '),document.createTextNode(reason));d.append(p);}
    d.append(el('p','Review the relevant details or contact support.','dm-support-detail'),el('p','Reference: '+reference,'dm-support-reference'));
    if(headings[context]==='Tax invoice could not be generated'&&/GST registration|GSTIN|tax policy/i.test(reason||'')&&currentUser?.role==='Owner')d.append(button('Review GST settings',()=>{d.close();window.dmCoreTaxConfig();},'btn btn-outline-primary me-2'));
    if(options.reload)d.append(button('Refresh records',()=>{d.close();location.reload();},'btn btn-outline-primary me-2'));
    d.append(button('Close',()=>d.close(),'btn btn-primary'));
    if(!d.open)d.showModal();
  };
  function status(message,error=false){if(error)window.dmSupportError(new Error(message));}
  function hidePortal(){document.documentElement.removeAttribute('data-dm-staff');ready=false;active=false;DB_KEY='';DB=loadDB();currentUser=null;roomSnapshot=[];get('appShell').style.display='none';get('loginScreen').style.display='grid';}
  window.dmCoreView=work=>{const previous=rendering;rendering=true;try{return work();}finally{rendering=previous;if(!previous)legacyBaseline=clone(Object.fromEntries(legacyKeys.map(k=>[k,DB[k]??loadDB()[k]])));}};
  function payload(db){return clone(Object.fromEntries(keys.map(k=>[k,db[k]??loadDB()[k]])));}
  function blockSave(e){
    failure=e;console.error('Dashmize settings save failed',{code:e?.code||'unknown'});
    let d=get('dmCloudSaveDialog');
    if(!d){d=el('dialog');d.id='dmCloudSaveDialog';d.className='dm-add-dialog';document.body.append(d);d.addEventListener('cancel',ev=>ev.preventDefault());}
    d.replaceChildren(el('h5','Cloud save interrupted'),el('p','Kindly contact our support team if the problem continues.'),el('p','Your changes have not been confirmed. Retry, or reload the last saved records.'));
    d.append(button('Retry save',async()=>{failure=null;d.close();await pump();},'btn btn-primary me-2'),button('Reload cloud records',async()=>{if(await dashmizeDeleteConfirm('Reload cloud records?','Discard unsaved changes and reload?')){pending=null;failure=null;location.reload();}},'btn btn-outline-danger'));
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
  // A remembered hotel is a preference only; every entry is resolved against the
  // authenticated user's current active memberships returned by dm_bootstrap.
  function hotelPreferenceKey(){return identity?.profile?.id?'dm_last_hotel:'+identity.profile.id:'';}
  function rememberHotel(id){
    const key=hotelPreferenceKey();if(!key)return;
    try{sessionStorage.setItem('dm_cloud_hotel',id);sessionStorage.setItem(key,id);}catch(_){}
    try{localStorage.setItem(key,id);}catch(_){}
  }
  function preferredHotel(){
    const key=hotelPreferenceKey();let tab='',last='',legacy='';
    try{tab=key?sessionStorage.getItem(key):'';legacy=sessionStorage.getItem('dm_cloud_hotel');}catch(_){}
    try{last=key?localStorage.getItem(key):'';}catch(_){}
    return hotels.find(h=>h.id===tab)||hotels.find(h=>h.id===last)||hotels.find(h=>h.id===legacy)||hotels[0]||null;
  }
  const choose=async id=>{await flush();rememberHotel(id);location.reload();};
  function clearOnboarding(){document.documentElement.removeAttribute('data-dm-staff');if(onboarding){onboarding.remove();onboarding=null;}for(const id of Object.values(dmAuthPanes))get(id).hidden=true;}
  async function prepareOwner(hotel){
    const data=await rpc('dm_get_workspace',{p_hotel:hotel.id});
    DB_KEY=hotel.id;revision=data.revision;DB={...loadDB(),...data.data,users:data.users};
    signedInUser=DB.users.find(u=>u.userId===identity.profile.id&&dmUserIsActive(u));
    if(!signedInUser||signedInUser.role!=='Owner')throw Error('Owner access is no longer active.');
    rememberHotel(hotel.id);
    DB=migrateDB(DB);roomSnapshot=clone(DB.rooms);lastSaved=payload(DB);canonicalCore=clone(Object.fromEntries(coreKeys.map(k=>[k,DB[k]])));
    preparedHotel=hotel.id;
  }
  async function enter(hotel){
    clearOnboarding();
    if(hotel.role!=='Owner'){active=true;rememberHotel(hotel.id);showMember(hotel);document.documentElement.removeAttribute('data-dm-resuming');return;}
    if(preparedHotel!==hotel.id)await prepareOwner(hotel);
    preparedHotel=null;ready=true;active=true;dmEnterPortal(signedInUser);window.dmCoreView(initApp);
    history.replaceState(null,'',new URL('./',document.baseURI).pathname);
    const saved=sessionStorage.getItem('dm_page:'+hotel.id);
    if(saved&&saved!=='dashboard'&&document.getElementById('page-'+saved))showPage(saved);
    document.documentElement.removeAttribute('data-dm-resuming');
  }
  function panel(title,description){
    clearOnboarding(); const host=get('loginFormBox').parentElement;
    document.documentElement.removeAttribute('data-dm-resuming');onboarding=el('section','','dm-auth-pane');onboarding.append(el('h2',title),el('p',description,'dm-auth-subtitle'));host.append(onboarding);
    return onboarding;
  }
  function showMember(hotel){
    if(window.dmOpenStaffWorkspace){
      history.replaceState(null,'',new URL('./',document.baseURI).pathname);
      window.dmOpenStaffWorkspace(hotel,identity.profile,rpc,hotels,choose,doLogout,async()=>{await refresh();return identity.invitations||[];},acceptPendingInvitation);return;
    }
    const p=panel(hotel.name,'Select a module to manage your hotel.');document.documentElement.setAttribute('data-dm-staff','');history.replaceState(null,'',new URL('./',document.baseURI).pathname);
    if(window.dmCoreStaffPanel){window.dmCoreStaffPanel(p,hotel,rpc,()=>staffChooseHotel(),doLogout);p.append(button('Edit profile',()=>dmProfileOpen(),'btn btn-outline-secondary mt-2'));return;}
    const perms=hotel.permissions||{};
    const regs=[['rooms','rooms'],['guests','guests'],['bookings','bookings'],['invoices','billing'],['payments','paymentManagement'],['fnb_orders','fnb'],['stock_items','expenses']];
    const output=el('pre');Object.assign(output.style,{maxHeight:'300px',overflow:'auto',whiteSpace:'pre-wrap',fontSize:'12px'});
    for(const [reg,mod] of regs)if((perms[mod]||[]).includes('view'))p.append(button(reg.replaceAll('_',' '),async()=>{const res=await rpc('dm_read_register',{p_hotel:hotel.id,p_register:reg,p_limit:50});output.textContent=JSON.stringify(res.rows,null,2);},'btn btn-outline-primary m-1'));
    p.append(output,button('Switch organisation',staffChooseHotel,'btn btn-outline-secondary me-2'),button('Sign out',doLogout,'btn btn-outline-danger'));
  }
  function staffChooseHotel(){
    const d=el('dialog','','dm-add-dialog');d.append(el('h5','Organisations'));
    for(const h of hotels)d.append(button(h.name+' · '+h.role,()=>choose(h.id),'btn btn-outline-primary d-block w-100 mb-2'));
    d.append(button('Close',()=>d.close(),'btn btn-outline-secondary'));d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal();
  }
  function showNoWorkspace(){
    const pendingInvitation=!!identity?.invitations?.length;
    const p=panel(pendingInvitation?'Your invitations':'No active hotel access',pendingInvitation?'Accept a hotel invitation using your verified account.':'Kindly contact our support team.');
    if(pendingInvitation)for(const inv of identity.invitations)p.append(button('Join '+inv.hotel+' · '+inv.role,()=>openInviteSetup(inv,false),'btn btn-outline-primary d-block w-100 mb-2'));
    p.append(button('Sign out',doLogout,'btn btn-outline-secondary'));
  }
  // A rejected preflight must not look like a database rejection.
  const blockedCommand=(message,code='DM_CLIENT_BLOCKED')=>Object.assign(new Error(message),{userSafe:true,code});
  // Core commands are server transactions. Do not report success before an acknowledged RPC.
  window.dmCoreCommand=async(action,input,hotelId=DB_KEY)=>{
    if(!client||!hotelId)throw blockedCommand('Your hotel session is not ready. Refresh and sign in again if needed.','DM_SESSION_NOT_READY');
    if(uncertainCommand)throw blockedCommand('A previous operation needs confirmation. Refresh and check the saved records before trying again.','DM_PREVIOUS_UNCERTAIN');
    if(commandBusy)throw blockedCommand('Another save is in progress. Wait for it to finish, then try again.','DM_COMMAND_BUSY');
    if(failure)throw blockedCommand('A workspace settings save was interrupted. Resolve or reload those settings before trying again.','DM_SETTINGS_SAVE_BLOCKED');
    const ownerPortal=ready&&active&&hotelId===DB_KEY;
    const requestId=crypto.randomUUID();
    const args={p_hotel:hotelId,p_request:requestId,p_action:action,p_input:input};
    commandBusy=true;
    let acknowledged=false;
    try {
      if(ownerPortal){
        try{await flush();}catch(e){throw blockedCommand('Workspace settings could not be saved. Resolve the settings save or reload before trying again.','DM_SETTINGS_SAVE_BLOCKED');}
      }
      let result;
      // An HTTP/transport interruption may mean the server committed. Retry only with the SAME key.
      for(let attempt=0;attempt<2;attempt++){
        let response;try{response=await client.rpc('dm_core_command',args);}catch{response=null;}
        if(response&&!response.error){result=response.data;acknowledged=true;break;}
        const e=response?.error;
        if(e?.code&&/^[0-9A-Z]{5}$/.test(e.code)&&!e.code.startsWith('08'))fail(e);
        if(attempt===1){uncertainCommand=args;throw Error('Connection interrupted. Operation status is uncertain. Reload your workspace before any new action.');}
      }
      if(ownerPortal && /^(menu|fnb|vendor|expense|stock|purchase|gst|bank)\./.test(action)){revision=result.revision;}
      else if(ownerPortal){
        try{
          const data=await rpc('dm_get_workspace',{p_hotel:hotelId});
          revision=data.revision;DB={...loadDB(),...data.data,users:data.users};
          const wasReady=ready;ready=false;try{DB=migrateDB(DB);}finally{ready=wasReady;}roomSnapshot=clone(DB.rooms);
          lastSaved=payload(DB);canonicalCore=clone(Object.fromEntries(coreKeys.map(k=>[k,DB[k]])));legacyBaseline=clone(Object.fromEntries(legacyKeys.map(k=>[k,DB[k]??loadDB()[k]])));
          currentUser=DB.users.find(u=>u.userId===identity.profile.id&&dmUserIsActive(u));
          if(!currentUser||currentUser.role!=='Owner')throw Error('Hotel access changed.');
        }catch(e){uncertainCommand=args;throw Error('Operation acknowledged, but refresh failed. Reload to see saved records.');}
      }
      if(action==='invoice.issue'&&result?.id&&typeof window.dmSendInvoiceEmail==='function')void Promise.resolve().then(()=>window.dmSendInvoiceEmail(hotelId,Number(result.id))).catch(()=>{});
      return result;
    }catch(e){
      const safe=e.userSafe?e.message:userError(e);
      const invoice=action==='invoice.issue',booking=invoice&&ownerPortal?DB.bookings.find(b=>Number(b.id)===Number(input.bookingId)):null;
      if(safe&&!invoice){const err=new Error(safe);err.userSafe=true;err.code=e.code;throw err;}
      const detail=uncertainCommand?(acknowledged?'The server confirmed the save, but the workspace could not refresh. Reload to see your saved records. Do not submit the same transaction again.':'The operation could not be confirmed. Refresh and check your records before retrying.'):'';
      window.dmSupportError(e,action,requestId,detail,{booking:booking?dmBookingReference(booking):null,confirmed:!!(booking&&safe&&!uncertainCommand&&!/already exists/i.test(safe)),reason:safe,acknowledged,reload:!!uncertainCommand});const err=new Error(detail||safe||'Kindly contact our support team.');err.reported=true;err.uncertain=!!uncertainCommand;err.acknowledged=acknowledged;throw err;
    }finally{commandBusy=false;}
  };
  window.dmCoreQuery=(name,args={})=>rpc(name,args);
  window.dmSendInvoiceEmail=async(hotelId,invoiceId)=>{const {data,error}=await client.functions.invoke('invoice-email',{body:{hotelId,invoiceId}});if(error)throw error;return data;};
  const sheetFolder=(hotel,module)=>[hotel,identity.profile.id,module].join('/');
  const sheetBucket=()=>client.storage.from('hotel-spreadsheets');
  window.dmArchiveSheet=async(hotel,module,file)=>{
    const name=file.name.replace(/[^a-zA-Z0-9_. -]/g,'_').slice(-120);
    const contentType=/\.csv$/i.test(name)?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const result=await sheetBucket().upload(sheetFolder(hotel,module)+'/'+crypto.randomUUID()+'_'+name,file,{upsert:false,contentType});
    if(result.error)throw Object.assign(Error('Spreadsheet upload failed. Check your connection and access, then retry.'),{userSafe:true});
  };
  window.dmSheetHistory=async(host,module,hotel=DB_KEY)=>{
    const folder=sheetFolder(hotel,module),bucket=sheetBucket();
    const details=document.createElement('details'),title=document.createElement('summary');
    title.textContent='Excel history';details.className='my-2';details.append(title);host.prepend(details);
    const list=document.createElement('div');details.append(list);
    const current=()=>details.isConnected&&identity?.profile&&folder===sheetFolder(hotel,module);
    try{
      const files=[];
      for(;;){
       const {error,data}=await bucket.list(folder,{limit:100,offset:files.length,sortBy:{column:'created_at',order:'desc'}});
       if(error)throw error;if(!current())return;files.push(...data);if(data.length<100)break;
      }
      title.textContent='Excel history ('+files.length+')';
      if(!files.length)list.textContent='No spreadsheets uploaded.';
      for(const file of files){
       const name=file.name.slice(37),row=document.createElement('div');row.className='d-flex align-items-center gap-2 border-bottom py-2';
       const text=document.createElement('span');text.className='me-auto text-break';text.textContent=name+' · '+new Date(file.created_at).toLocaleString('en-IN');row.append(text);
       for(const action of ['View','Download']){
        const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent=action;
        b.onclick=async()=>{
         try{
          const {data,error}=await bucket.download(folder+'/'+file.name);if(error)throw error;if(!current())return;
          if(action==='Download')return fbSaveBlob(data,name);
          const sheet=await dmReadMappedImport(new File([data],name),[],true);if(!sheet||!current())return;
          const dialog=document.createElement('dialog'),close=document.createElement('button'),table=document.createElement('table');
          dialog.className='dm-ops-dialog';close.className='btn btn-light';close.textContent='Back';close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
          table.className='table table-sm';for(const line of [sheet.header,...sheet.rows]){
           const tr=table.insertRow();for(const value of line)tr.insertCell().textContent=value;
          }
          const scroll=document.createElement('div');scroll.style.cssText='overflow:auto;max-height:70vh';scroll.append(table);dialog.append(close,scroll);document.body.append(dialog);dialog.showModal();
         }catch{showToast('Unable to open spreadsheet. Try downloading the original.',true);}
        };row.append(b);
       }
       list.append(row);
      }
    }catch{title.textContent='Excel history unavailable';}
  };
  window.dmCoreFlush=flush;
  const privateFile=async(kind,operation,id,file)=>{if(!ready||!active||!DB_KEY||!/^[-a-f0-9]{36}$/i.test(id))throw Error('Invalid KOT document.');const bucket=client.storage.from('dashmize-private'),path=DB_KEY+'/attachments/'+kind+'_'+id;const response=operation==='put'?await bucket.upload(path,file,{upsert:false,contentType:file.type}):operation==='get'?await bucket.download(path):await bucket.remove([path]);if(response.error)throw response.error;return response.data;};
  window.dmKotFile=(operation,id,file)=>privateFile('kot',operation,id,file);
  window.dmBillFile=(operation,id,file)=>privateFile('bill',operation,id,file);
  async function supplierExtraction(action,hotel,id){
    if(!ready||!active||DB_KEY!==hotel)throw Object.assign(Error('Open the correct hotel workspace.'),{userSafe:true});
    const {data,error}=await client.functions.invoke('extract-supplier-bill',{body:{hotelId:hotel,id,action}});
    if(error){let message='AI extraction is unavailable. Continue with manual review.';try{const details=await error.context.json();if(details?.error)message=details.error;}catch{}throw Object.assign(Error(message),{userSafe:true});}
    return data;
  }
  window.dmSupplierExtractionStatus=async(hotel,id)=>Boolean((await supplierExtraction('status',hotel,id))?.configured);
  window.dmExtractSupplierBill=async(hotel,id)=>{
    const data=await supplierExtraction('extract',hotel,id);
    if(!data?.values)throw Object.assign(Error(data?.error||'No extraction returned.'),{userSafe:true});return data.values;
  };
  window.dmBookingFile=(operation,id,file)=>privateFile('booking',operation,id,file);
  async function resolveIdentity(){
    const s=await auth(client.auth.getSession());if(!s.session)return null;
    const {user}=await auth(client.auth.getUser());if(!user?.email_confirmed_at)throw Error('Email verification required.');
    signedInUser=user;await refresh();
    const firstHotelName=String(user.user_metadata?.hotel_name||'').trim();
    if(!hotels.length&&!identity.invitations.length&&firstHotelName.length>=1&&firstHotelName.length<=160){
      await rpc('dm_provision_first_hotel',{p_name:firstHotelName});await refresh();
    }
    return {selected:preferredHotel()};
  }
  async function boot(){
    if(starting||active||recovery||inviteSetup||linkPending||verifiedAwaitingContinue||otpVerifying||!client)return;
    starting=true;
    try{
      const resolved=await resolveIdentity();if(!resolved)return;
      if(resolved.selected)await enter(resolved.selected);else showNoWorkspace();
    }catch(e){hidePortal();dmShowAuthPane('login');window.dmSupportError(e,'login');}
    finally{starting=false;document.documentElement.removeAttribute('data-dm-auth-loading');document.documentElement.removeAttribute('data-dm-resuming');}
  }
  function clearPending(){pendingEmail='';resendUntil=0;clearTimeout(resendTimer);try{sessionStorage.removeItem(pendingKey);}catch(_){}}
  function setStage(stage){try{if(stage)sessionStorage.setItem(stageKey,stage);else sessionStorage.removeItem(stageKey);}catch(_){}}
  function cooldown(seconds=60){resendUntil=Date.now()+seconds*1000;savePending();renderCooldown();}
  function renderCooldown(){
    clearTimeout(resendTimer);const btn=get('dmResendVerification'),remaining=Math.max(0,Math.ceil((resendUntil-Date.now())/1000));
    btn.disabled=remaining>0;btn.textContent=remaining?'Resend code ('+remaining+'s)':'Resend code';
    if(remaining)resendTimer=setTimeout(renderCooldown,1000);
  }
  function savePending(){try{sessionStorage.setItem(pendingKey,JSON.stringify({email:pendingEmail,kind:otpKind,until:resendUntil}));}catch(_){}}
  function showCheckEmail(email,kind='signup',sent=false){
    pendingEmail=email;otpKind=kind;savePending();get('loginUser').value=email;
    dmShowAuthPane('checkEmail');
    get('dmCheckEmailTitle').textContent=kind==='recovery'?'Verify reset code':kind==='login'?'Sign in with email OTP':'Verify your email';
    get('dmCheckEmailDescription').textContent=kind==='login'?'Enter the 6-digit code sent to your registered email. If you received a sign-in link instead, use that link.':'Enter the 6-digit code sent to';
    get('dmCheckEmailAddress').textContent=email;get('dmVerificationEmailEntry').hidden=!!email;get('dmVerificationEmail').value=email;
    get('dmEmailOtp').value='';get('dmChangeOtpEmail').textContent='Change email address';
    if(sent)cooldown();else renderCooldown();
  }
  async function finishSignup(){
    verifiedAwaitingContinue=true;setStage('signup');
    document.documentElement.setAttribute('data-dm-auth-loading','');
    try{
      const resolved=await resolveIdentity();
      if(!resolved)throw Error('No verified user.');
      if(resolved.selected?.role==='Owner'){
        await prepareOwner(resolved.selected);
        get('dmVerifiedTitle').textContent='Account created successfully';
        get('dmVerifiedContinue').textContent='Continue to dashboard';
      }else{
        get('dmVerifiedTitle').textContent='Email verified successfully';
        get('dmVerifiedContinue').textContent='Continue to workspace';
      }
      clearPending();dmShowAuthPane('verified');
    }catch(e){
      await client.auth.signOut().catch(()=>{});setStage('');verifiedAwaitingContinue=false;preparedHotel=null;hidePortal();dmShowAuthPane('login');window.dmSupportError(e,'signup');
    }finally{document.documentElement.removeAttribute('data-dm-auth-loading');}
  }
  function otpError(e,id){
    if(e.code==='otp_expired'||e.code==='access_denied'||e.code==='validation_failed'||/invalid.*(otp|token)|expired/i.test(e.message))return dmAuthMessage(id,'Incorrect or expired code.');
    if(e.status===429||/rate_limit/.test(e.code||''))return dmAuthMessage(id,'Too many requests. Please wait and try again.');
    window.dmSupportError(e,'authentication');
  }
  function showLoginError(error,email){
    const code=error.code||'';
    if(code==='email_not_confirmed')return showCheckEmail(email,'signup');
    if(code==='invalid_credentials'||/invalid login credentials|invalid login|invalid email or password/i.test(error.message)){
      // Do not reveal whether an address has an account: that enables account enumeration.
      dmAuthMessage('loginError','Incorrect email or password. Check your details or reset your password.');return;
    }
    if(code==='over_request_rate_limit'||error.status===429){dmAuthMessage('loginError','Too many attempts. Please wait a moment and try again.');return;}
    window.dmSupportError(error,'login');
  }
  dmLoginIdentifierValid=()=>emailValid(dmAuthValue('loginUser').trim());
  doLogin=async()=>{
    if(!client)return dmAuthMessage('loginError','Backend connection is not configured.');
    if(dmLoginInProgress||!dmLoginIdentifierValid())return;
    dmLoginInProgress=true;const submit=get('dmLoginSubmit');submit.disabled=true;submit.innerHTML='<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Signing in…';document.documentElement.setAttribute('data-dm-signing-in','');submit.setAttribute('aria-busy','true');
    dmAuthMessage('loginError');
    const email=dmAuthValue('loginUser').trim().toLowerCase();
    try{
      const data=await auth(client.auth.signInWithPassword({email,password:dmAuthValue('loginPass')}));
      if(!data.session)throw Error('Authentication did not return a session.');
      clearPending();
      if(get('dmRememberEmail').checked)localStorage.setItem('dm_remembered_username',email);else localStorage.removeItem('dm_remembered_username');
      get('loginPass').value='';document.documentElement.setAttribute('data-dm-auth-loading','');await boot();
    }catch(e){showLoginError(e,email);}
    finally{document.documentElement.removeAttribute('data-dm-signing-in');dmLoginInProgress=false;submit.textContent='Log in';submit.removeAttribute('aria-busy');dmSyncLoginFormState(true);}
  };
  async function requestLoginOtp(email){
    try{await auth(client.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:redirect()+'?otp_login=1'}}));}
    catch(e){if(e.status===429||/rate_limit/i.test(e.code||''))throw e;if(!['user_not_found','signup_disabled','email_not_confirmed'].includes(e.code||''))throw e;}
    // A request for a non-member must not create an account or disclose its existence.
    showCheckEmail(email,'login',true);
  }
  get('dmLoginOtp').addEventListener('click',()=>dmAuthBusy('dmLoginOtp','loginError',async()=>{
    if(!client||dmLoginInProgress)return;
    const email=dmAuthValue('loginUser').trim().toLowerCase();
    if(!emailValid(email))return dmAuthMessage('loginError','Enter a valid email address.');
    try{await requestLoginOtp(email);}catch(e){otpError(e,'loginError');}
  }));
  doSignup=async()=>dmAuthBusy('dmSignupSubmit','signupError',async()=>{
    if(!client)return dmAuthMessage('signupError','Backend connection is not configured.');
    const first=dmAuthValue('su_name').trim(),last=dmAuthValue('su_lastname').trim();let name;try{name=dmPersonName(first,last);}catch(e){return dmAuthMessage('signupError',e.message);}const hotel=dmAuthValue('su_legalname').trim(),email=dmAuthValue('su_email').trim().toLowerCase(),password=dmAuthValue('su_pass');
    if(!name||!hotel||hotel.length>150||!emailValid(email))return dmAuthMessage('signupError','Enter your name, hotel and valid email.');
    if(!dmPasswordPolicy(password)||password!==dmAuthValue('su_pass2'))return dmAuthMessage('signupError',dmPasswordHint+' Passwords must match.');
    try{
      const result=await auth(client.auth.signUp({email,password,options:{emailRedirectTo:redirect(),data:{full_name:name,first_name:first,last_name:last,hotel_name:hotel}}}));
      if(result.session){await client.auth.signOut();throw Error('Email confirmation must be enabled in Supabase before deployment.');}
      showCheckEmail(email,'signup',true);
    }catch(e){
      if(e.code==='user_already_exists'||e.code==='email_exists')return showCheckEmail(email,'signup',true);
      if(e.status===429||e.code==='over_email_send_rate_limit')return dmAuthMessage('signupError','Too many email requests. Please wait, then try again.');
      if(e.code==='weak_password')return dmAuthMessage('signupError',dmPasswordHint);
      window.dmSupportError(e,'signup');
    }
  });
  window.dmAuthNavigate=async view=>{
    if(otpVerifying)return;
    const special=recovery||inviteSetup||verifiedAwaitingContinue;
    const consumed=linkPending||special||!!linkToken;
    if(special&&client){try{await auth(client.auth.signOut());}catch(e){window.dmSupportError(e,'signout');return;}}
    recovery=false;inviteSetup=false;verifiedAwaitingContinue=false;linkPending=false;linkToken=null;preparedHotel=null;setStage('');
    if(consumed)history.replaceState(null,'',location.pathname);
    clearPending();
    if(view==='checkEmail'){const email=dmAuthValue('loginUser').trim().toLowerCase();showCheckEmail(emailValid(email)?email:'','signup');return;}
    if(view==='forgot')openForgotPassword();else dmShowAuthPane(view);
  };
  get('dmCheckEmailContinue').addEventListener('click',()=>window.dmAuthNavigate('login'));
  get('dmChangeOtpEmail').addEventListener('click',()=>window.dmAuthNavigate(otpKind==='recovery'?'forgot':otpKind==='login'?'login':'signup'));
  get('dmResendVerification').addEventListener('click',async()=>{
    if(otpVerifying||Date.now()<resendUntil)return;
    const email=String(pendingEmail||dmAuthValue('dmVerificationEmail')).trim().toLowerCase();
    if(!client||!emailValid(email))return dmAuthMessage('dmCheckEmailMessage','Enter a valid email address.');
    await dmAuthBusy('dmResendVerification','dmCheckEmailMessage',async()=>{
      try{
        if(otpKind==='recovery')await auth(client.auth.resetPasswordForEmail(email,{redirectTo:redirect()+'?recovery=1'}));
        else if(otpKind==='login'){await requestLoginOtp(email);return;}
        else await auth(client.auth.resend({type:'signup',email,options:{emailRedirectTo:redirect()}}));
        showCheckEmail(email,otpKind,true);
      }catch(e){otpError(e,'dmCheckEmailMessage');}
    });renderCooldown();
  });
  get('dmOtpForm').addEventListener('submit',e=>{
    e.preventDefault();
    void dmAuthBusy('dmVerifyOtp','dmCheckEmailMessage',async()=>{
      const email=String(pendingEmail||dmAuthValue('dmVerificationEmail')).trim().toLowerCase(),token=dmAuthValue('dmEmailOtp').trim();
      if(!emailValid(email)||!/^\d{6}$/.test(token))return dmAuthMessage('dmCheckEmailMessage','Enter a valid email and 6-digit code.');
      if(otpVerifying)return;
      otpVerifying=true;setStage(otpKind);
      try{
        const result=await auth(client.auth.verifyOtp({email,token,type:otpKind==='recovery'?'recovery':'email'}));
        if(!result.session)throw Error('Verification session missing.');
        if(otpKind==='recovery'){recovery=true;clearPending();enterRecovery();}
        else if(otpKind==='login'){clearPending();setStage('');otpVerifying=false;get('loginPass').value='';if(get('dmRememberEmail').checked)localStorage.setItem('dm_remembered_username',email);else localStorage.removeItem('dm_remembered_username');await boot();}
        else await finishSignup();
      }catch(error){setStage('');otpError(error,'dmCheckEmailMessage');}
      finally{otpVerifying=false;}
    });
  });
  get('dmVerifiedContinue').addEventListener('click',async()=>{
    if(!verifiedAwaitingContinue)return;
    verifiedAwaitingContinue=false;clearPending();setStage('');
    if(preparedHotel){
      const h=hotels.find(x=>x.id===preparedHotel);
      if(h){await enter(h);return;}
    }
    await boot();
  });
  forgotStep1=async()=>dmAuthBusy('dmRecoverySubmit','fp_error1',async()=>{
    if(!client)return dmAuthMessage('fp_error1','Unable to connect.');
    const email=dmAuthValue('fp_username').trim().toLowerCase();if(!emailValid(email))return dmAuthMessage('fp_error1','Enter a valid email.');
    try{await auth(client.auth.resetPasswordForEmail(email,{redirectTo:redirect()+'?recovery=1'}));showCheckEmail(email,'recovery',true);}catch(e){otpError(e,'fp_error1');}
  });
  forgotStep2=async()=>dmAuthBusy('dmResetSubmit','fp_error2',async()=>{
    if(!recovery||!client)return dmAuthMessage('fp_error2','Verify your reset code first.');
    const password=dmAuthValue('fp_newpass');if(!dmPasswordPolicy(password)||password!==dmAuthValue('fp_confirmpass'))return dmAuthMessage('fp_error2',dmPasswordHint+' Passwords must match.');
    try{
      await auth(client.auth.updateUser({password}));await auth(client.auth.signOut());recovery=false;setStage('');clearPending();
      history.replaceState(null,'',location.pathname);hidePortal();dmShowAuthPane('resetDone');
    }catch(e){if(e.code==='same_password'||e.code==='weak_password')dmAuthMessage('fp_error2','Choose a different, strong password.');else window.dmSupportError(e,'password reset');}
  });
  dmStartSocial=async provider=>{
    if(!client)return dmAuthMessage('loginError','Backend connection is not configured.');
    if(!cfg.oauthProviders?.includes(provider))return dmAuthMessage('loginError','This sign-in provider is not configured.',true);
    try{await auth(client.auth.signInWithOAuth({provider:provider==='microsoft'?'azure':'google',options:{redirectTo:redirect(),...(provider==='microsoft'?{scopes:'email'}:{})}}));}catch(e){dmAuthMessage('loginError',e.message);}
  };
  doLogout=async()=>{try{await flush();if(client)await auth(client.auth.signOut());sessionStorage.removeItem('dm_cloud_hotel');hidePortal();location.assign(redirect());}catch(e){status(e.message,true);}};
  async function acceptPendingInvitation(inv){
    if(!await dmReviewConfirm('Accept invitation to '+inv.hotel+' as '+inv.role+'?'))return;
    try{
      await flush();await refresh();
      if(!identity.invitations.some(i=>i.id===inv.id))return showToast('Invitation is no longer available.',true);
      const id=await rpc('dm_accept_invite',{p_invite:inv.id});await refresh();
      if(!hotels.some(h=>h.id===id))throw Error('Access could not be confirmed.');
      rememberHotel(id);location.reload();
    }catch(e){window.dmSupportError(e,'Accept invitation');}
  }
  const renderOrganisationBase=typeof dmRenderOrgs==='function'?dmRenderOrgs:null;
  if(renderOrganisationBase)dmRenderOrgs=()=>{
    renderOrganisationBase();const list=get('dmOrgList'),account=identity?.profile?.id;
    if(!list||!account)return;
    refresh().then(()=>{if(identity?.profile?.id!==account||get('dmOrgPanel')?.hidden)return;list.querySelector('.dm-pending-invites')?.remove();if(!identity.invitations?.length)return;const section=el('div','','dm-pending-invites');section.append(el('small','Pending invitations','text-muted'));for(const inv of identity.invitations)section.append(button('Join '+inv.hotel+' · '+inv.role,()=>acceptPendingInvitation(inv),'btn btn-sm btn-outline-primary d-block w-100 my-1'));list.append(section);}).catch(()=>{});
  };
  dmRegistry=()=>hotels.map(h=>({key:h.id,name:h.id===DB_KEY?DB.settings.legalName:h.name}));
  dmSwitchOrg=async key=>{try{if(key===DB_KEY)return dmToggleOrg(false);if(!hotels.some(h=>h.id===key))throw Error('No hotel access.');await choose(key);}catch(e){status(e.message,true);}};
  dmSaveOrganisation=async event=>{event.preventDefault();try{await flush();const name=get('dmNewOrgName').value.trim();if(!name)return;const id=await rpc('dm_create_hotel',{p_name:name});await choose(id);}catch(e){status(e.message,true);}};
  dmRenameOrg=async org=>{try{await flush();const name=await dmReviewPrompt('Hotel legal name',org.name);if(!name?.trim())return;await rpc('dm_rename_hotel',{p_hotel:org.key,p_name:name.trim()});location.reload();}catch(e){status(e.message,true);}};
  dmDeleteOrg=async org=>{try{if(org.key===DB_KEY)throw Error('Switch to another hotel before archiving.');if(!await dashmizeDeleteConfirm('Archive hotel?','Archive '+org.name+'? Records are retained.'))return;await flush();await rpc('dm_archive_hotel',{p_hotel:org.key});await refresh();dmRenderOrgs();}catch(e){status(e.message,true);}};
  // UUID is stable when the hotel legal name changes.
  currentOrgId=()=>DB_KEY||'UNAUTHENTICATED';
  const refreshUsers=async()=>{DB.users=await rpc('dm_members',{p_hotel:DB_KEY});currentUser=DB.users.find(u=>u.userId===identity.profile.id);renderUserAccessList();applyUserMenu();};
  dmSendInvitation=async u=>{
    const {data,error}=await client.functions.invoke('invite-hotel-user',{body:{hotelId:DB_KEY,email:u.username,name:u.name,role:u.role,designation:u.jobRole,permissions:u.permissions}});
    if(error){
      let body;try{body=await error.context?.json();}catch(_){}
      if(body?.validation){const e=new Error(body.error);e.userSafe=true;throw e;}
      fail(error);
    }return data;
  };
  window.dmInvitationProviderStatus=async()=>{
    if(!dmMayManage())return null;
    const {data,error}=await client.functions.invoke('invite-hotel-user',{body:{action:'status',hotelId:DB_KEY}});
    if(error)throw error;return data;
  };
  dmRetryInvitation=async username=>{const u=DB.users.find(x=>x.username===username);if(!u)return;try{const result=await dmSendInvitation(u);await refreshUsers();showToast(result.message,!['sent','available'].includes(result.deliveryStatus));}catch(e){if(e.userSafe)showToast(e.message,true);else window.dmSupportError(e,'user invitation');}};
  saveUser=async()=>{
    if(!dmMayManage()||dmUserSaveBusy)return;
    dmUserSaveBusy=true;const saveButton=get('dmSaveUser'),oldLabel=saveButton.textContent;saveButton.disabled=true;saveButton.innerHTML='<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>'+ (get('u_edit_username').value?'Saving…':'Sending…');get('u_error').textContent='';
    try{
      const edit=get('u_edit_username').value,role=get('u_role').value,jobRole=get('u_designation').value,name=get('u_name').disabled?DB.users.find(x=>x.username===edit)?.name||'':dmPersonName(get('u_name').value,get('u_lastname').value),username=get('u_username').value.trim().toLowerCase(),permissions=role==='Owner'?{}:collectPermissionsFromForm();
      if(edit){const u=DB.users.find(x=>x.username===edit);if(u?.invitationId){await rpc('dm_update_pending_invite',{p_hotel:DB_KEY,p_invite:u.invitationId,p_name:name,p_role:role,p_designation:jobRole,p_permissions:permissions});}else if(u?.userId){await rpc('dm_update_member',{p_hotel:DB_KEY,p_user:u.userId,p_role:role,p_designation:jobRole,p_permissions:permissions,p_active:u.accessStatus==='active'});}else throw Error('Member not found.');showToast('Access updated.');}
      else {if(!name||!emailValid(username)){const error=new Error('Enter a name and valid email.');error.userSafe=true;throw error;}const result=await dmSendInvitation({username,name,role,jobRole,permissions});showToast(result.message,!['sent','available'].includes(result.deliveryStatus));}
      await refreshUsers();bootstrap.Modal.getInstance(get('userFormModal'))?.hide();
    }catch(e){if(e.userSafe)get('u_error').textContent=e.message;else if(e.code==='22023')get('u_error').textContent='Check the member details and permissions.';else window.dmSupportError(e,'user access');}
    finally{dmUserSaveBusy=false;saveButton.disabled=false;saveButton.textContent=oldLabel;}
  };
  dmToggleUser=async username=>{const u=DB.users.find(x=>x.username===username);if(!u||!dmMayManage())return;try{
    if(u.invitationId){if(!await dashmizeDeleteConfirm('Revoke invitation?','The recipient will no longer be able to accept this invitation.'))return;await rpc('dm_revoke_invite',{p_hotel:DB_KEY,p_invite:u.invitationId});}
    else{if(u.userId===identity.profile.id||!await dmAccessConfirm(u,u.accessStatus==='deactivated'))return;await rpc('dm_update_member',{p_hotel:DB_KEY,p_user:u.userId,p_role:u.role,p_designation:u.jobRole,p_permissions:u.permissions,p_active:u.accessStatus==='deactivated'});}
    await refreshUsers();showToast('Access updated.');
  }catch(e){window.dmSupportError(e,'user access');}};
  window.dmAccountProfile=()=>identity?{...identity.profile,role:currentUser?.role||hotels.find(h=>h.id===sessionStorage.getItem('dm_cloud_hotel'))?.role||'Member'}:null;
  window.dmAccountUpdate=async(field,value,password='')=>{
    if(!identity?.profile?.id)throw Error('Sign in again.');
    const err=message=>Object.assign(new Error(message),{userSafe:true});
    if(field==='name'||field==='mobile'){
      try{await rpc('dm_update_profile_field',{p_field:field,p_value:value});}
      catch(e){if(e.code==='22023')throw err('Enter a valid '+(field==='name'?'name.':'phone number.'));throw e;}
      await refresh();if(ready&&active)await refreshUsers();return 'Profile updated successfully.';
    }
    if(field!=='email'&&field!=='password')throw err('Invalid profile field.');
    if(field==='email'&&!emailValid(value))throw err('Enter a valid email.');
    if(field==='password'&&!dmPasswordPolicy(value))throw err(dmPasswordHint);
    if(!password)throw err('Enter your current password.');
    await flush();
    try{const result=await auth(client.auth.signInWithPassword({email:identity.profile.email,password}));
      if(result.user?.id!==identity.profile.id)throw Error('Account changed. Sign in again.');
    }catch(e){if(e.code==='invalid_credentials')throw err('Incorrect current password.');throw e;}
    try{
      if(field==='email'){await auth(client.auth.updateUser({email:value},{emailRedirectTo:redirect()}));return 'Check your email for the confirmation message. Your address will update after verification.';}
      await auth(client.auth.updateUser({password:value}));return 'Password changed successfully.';
    }catch(e){if(e.code==='same_password')throw err('Choose a different password.');if(e.code==='weak_password')throw err(dmPasswordHint);if(e.status===429)throw err('Too many attempts. Try again later.');throw e;}
  };
  dmProfileSave=async e=>{e.preventDefault();try{
    const p=dmAuthValue('dmProfileNew'),confirm=dmAuthValue('dmProfileConfirm');
    if(p||confirm){if(!dmPasswordPolicy(p)||p!==confirm)throw Error(dmPasswordHint+' Passwords must match.');await auth(client.auth.signInWithPassword({email:identity.profile.email,password:dmAuthValue('dmProfileOld')}));await auth(client.auth.updateUser({password:p}));}
    await rpc('dm_update_profile',{p_name:dmAuthValue('dmProfileName').trim(),p_mobile:dmAuthValue('dmProfileMobile').trim()});
    await refresh();await refreshUsers();get('dmProfileDialog').close();showToast('Profile updated.');
  }catch(e){get('dmProfileError').textContent=e.message;}};
  dmProfileRecovery=async()=>{try{await flush();const email=identity.profile.email;await auth(client.auth.signOut());sessionStorage.setItem('dm_reset_email',email);location.assign(redirect()+'?reset=1');}catch(e){window.dmSupportError(e,'password reset');}};
  // Documents: private Storage bucket, owner-only policy. No IndexedDB.
  fbFileStore=async()=>{throw Error('Legacy attachment workflows are disabled until their server module is connected.');};
  dmRenderGuestDocs=async target=>{target.replaceChildren(el('p','Guest identity document uploads are disabled in this UAT build. Do not upload real guest identity documents.','text-muted'));};
  // Keep only ephemeral notifications in memory; no booking details in browser storage.
  let notices=[];dmNotices=()=>notices;dmNoticeSave=rows=>{notices=rows;dmNoticeRender(dmUnreadOnly);};
  const baseToast=showToast;showToast=(msg,isError=false)=>baseToast(!isError&&(pending||running)?msg+' — cloud save pending.':msg,isError);
  dmBindAuth();
  const disabledMessage=()=>{document.documentElement.removeAttribute('data-dm-resuming');document.documentElement.removeAttribute('data-dm-auth-loading');dmAuthMessage('loginError','Backend is not configured. Set the Supabase URL and publishable key in config.js.');dmAuthMessage('signupError','Backend is not configured.');};
  if(!cfg.supabaseUrl||!cfg.supabasePublishableKey||!window.supabase?.createClient){disabledMessage();return;}
  try{
    const url=new URL(cfg.supabaseUrl);
    if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('HTTPS is required.');
    client=window.supabase.createClient(url.href.replace(/\/$/,''),cfg.supabasePublishableKey,{auth:{flowType:'pkce',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true,
      storage:{getItem:key=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).getItem(key),setItem:(key,val)=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).setItem(key,val),removeItem:key=>(key.endsWith('-code-verifier')?localStorage:sessionStorage).removeItem(key)}
    }});
  }catch(e){disabledMessage();return;}
  function enterRecovery(){recovery=true;setStage('recovery');hidePortal();dmShowAuthPane('forgot');get('forgotStep1').hidden=true;get('forgotStep2').hidden=false;clearOnboardingRecovery();}
  function clearOnboardingRecovery(){if(onboarding){onboarding.remove();onboarding=null;}}
  const qp=new URLSearchParams(location.search);
  const type=qp.get('auth_type');
  const inviteTarget=qp.get('invitation');
  const isInviteLink=type==='invite'||(type==='email'&&!!inviteTarget);
  let isLoginLink=qp.get('otp_login')==='1';
  try{isLoginLink=isLoginLink||JSON.parse(sessionStorage.getItem(pendingKey)||'null')?.kind==='login';}catch(_){}
  isLoginLink=isLoginLink&&!isInviteLink&&['email','magiclink'].includes(type);
  linkToken=qp.get('auth_token');
  linkPending=!!linkToken&&['email','signup','invite','recovery','magiclink'].includes(type);
  // Guard initial session events until the user explicitly confirms the link.
  // A mail security scanner opening the landing URL must not consume the token.
  client.auth.onAuthStateChange((event,session)=>{
    setTimeout(()=>{
      if(linkPending||inviteSetup||verifiedAwaitingContinue||otpVerifying||recovery||sessionStorage.getItem(stageKey))return;
      if(event==='PASSWORD_RECOVERY'&&session)enterRecovery();
      else if(event==='SIGNED_OUT'){if(active||onboarding){hidePortal();location.assign(redirect());}}
      else if(session&&new URLSearchParams(location.search).get('recovery')==='1')enterRecovery();
      else if(session&&(event==='SIGNED_IN'||event==='INITIAL_SESSION'))void boot();
    },0);
  });
  function showLink(){
    const isRecovery=type==='recovery',isInvite=isInviteLink;
    get('dmVerifyLinkTitle').textContent=isRecovery?'Reset your password':isInvite?'Accept your invitation':isLoginLink?'Sign in securely':'Verify your email';
    get('dmVerifyLinkDescription').textContent=isRecovery?'Continue to securely choose a new password.':isInvite?'Confirm your invitation to join the hotel workspace.':'Confirm your email to activate your Dashmize Hotels account.';
    get('dmVerifyLinkSubmit').textContent=isRecovery?'Continue to reset password':isInvite?'Continue with invitation':'Verify email';
    dmShowAuthPane('verifyLink');
  }
  get('dmVerifyLinkSubmit').addEventListener('click',()=>dmAuthBusy('dmVerifyLinkSubmit','dmVerifyLinkError',async()=>{
    if(!linkPending||!linkToken)return;
    const token=linkToken;
    try{
      const result=await auth(client.auth.verifyOtp({token_hash:token,type}));
      if(!result.session)throw Error('Verification did not return a session.');
      // Set the next-step guard before releasing the link guard.
      if(type==='recovery')recovery=true;
      else if(isInviteLink)inviteSetup=true;
      else if(!isLoginLink)verifiedAwaitingContinue=true;
      linkPending=false;linkToken=null;clearPending();history.replaceState(null,'',location.pathname);
      if(type==='recovery'){enterRecovery();return;}
      if(isInviteLink){await refresh();const inv=(identity.invitations||[]).find(i=>i.id===inviteTarget)||(!inviteTarget&&identity.invitations?.length===1?identity.invitations[0]:null);if(!inv)throw Error('Invitation expired or revoked.');openInviteSetup(inv,type==='invite'||!hotels.length);return;}
      if(isLoginLink){setStage('');await boot();return;}
      await finishSignup();
    }catch(e){
      recovery=false;inviteSetup=false;verifiedAwaitingContinue=false;linkPending=false;linkToken=null;history.replaceState(null,'',location.pathname);
      dmAuthMessage('dmVerifyLinkError','This email link is invalid or expired. Return to sign in and request a new link.');
      get('dmVerifyLinkSubmit').hidden=true;
    }
  }));
  function openInviteSetup(inv,needsPassword){
    clearOnboarding();inviteSetup=true;acceptingInvite=inv;setStage('invitation');
    sessionStorage.setItem('dm_invitation_setup',JSON.stringify({id:inv.id,needsPassword}));
    dmShowAuthPane('invite');get('dmInviteAcceptText').textContent='Join '+inv.hotel+' as '+inv.role+'.';
    const [first,last]=dmSplitPersonName(identity?.profile?.name||'');get('dmInviteName').value=first;get('dmInviteLast').value=last;
    get('dmInvitePassword').value='';get('dmInviteConfirm').value='';
    get('dmInvitePassword').required=needsPassword;get('dmInviteConfirm').required=needsPassword;
    get('dmInvitePasswordHint').textContent=needsPassword?'At least 8 characters, uppercase, lowercase, number and special character.':'Leave blank to keep your existing password. Changing it affects your Dashmize account.';
    get('dmInviteAcceptForm').hidden=false;
  }
  get('dmInviteAcceptForm').addEventListener('submit',event=>{
    event.preventDefault();if(!inviteSetup||!acceptingInvite)return;
    void dmAuthBusy('dmInviteAcceptSubmit','dmInviteError',async()=>{
      let name;try{name=dmPersonName(dmAuthValue('dmInviteName'),dmAuthValue('dmInviteLast'));}catch(e){return dmAuthMessage('dmInviteError',e.message);}const p=dmAuthValue('dmInvitePassword'),confirmPass=dmAuthValue('dmInviteConfirm');
      if(!name||name.length>160)return dmAuthMessage('dmInviteError','Enter your full name.');
      if((get('dmInvitePassword').required||p||confirmPass)&&(!dmPasswordPolicy(p)||p!==confirmPass))return dmAuthMessage('dmInviteError',dmPasswordHint+' Passwords must match.');
      try{
        // Re-check invitation before changing profile; acceptance is bound to verified email in SQL.
        await refresh();if(!identity.invitations.some(i=>i.id===acceptingInvite.id))throw Error('Invitation is no longer available.');
        if(p)await auth(client.auth.updateUser({password:p}));
        await rpc('dm_update_profile_field',{p_field:'name',p_value:name});
        await rpc('dm_accept_invite',{p_invite:acceptingInvite.id});
        const hotelId=acceptingInvite.hotelId;inviteSetup=false;acceptingInvite=null;setStage('');sessionStorage.removeItem('dm_invitation_setup');await refresh();
        const h=hotels.find(x=>x.id===hotelId);if(h)await enter(h);else showNoWorkspace();
      }catch(e){window.dmSupportError(e,'Accept invitation');}
    });
  });
  window.addEventListener('DOMContentLoaded',async()=>{
    if(linkPending){showLink();return;}
    if(linkToken){linkToken=null;history.replaceState(null,'',location.pathname);dmShowAuthPane('login');dmAuthMessage('loginError','This email link is not valid. Request a new link.');return;}
    // Persist the pending email and step, not the OTP or password.
    let pendingInfo=null;try{const raw=sessionStorage.getItem(pendingKey);if(raw){try{pendingInfo=JSON.parse(raw);}catch{pendingInfo={email:raw,kind:'signup',until:0};}}}catch(_){}
    const session=await auth(client.auth.getSession()).catch(()=>({session:null}));
    const stage=sessionStorage.getItem(stageKey);
    if(session.session&&stage==='invitation'){try{await refresh();const saved=JSON.parse(sessionStorage.getItem('dm_invitation_setup')||'{}');const inv=identity.invitations.find(i=>i.id===saved.id);if(inv){openInviteSetup(inv,!!saved.needsPassword);return;}}catch(e){window.dmSupportError(e,'Invitation');}setStage('');sessionStorage.removeItem('dm_invitation_setup');}
    if(session.session&&stage==='recovery'){enterRecovery();return;}
    if(session.session&&stage==='login'){clearPending();setStage('');await boot();return;}
    if(session.session&&stage==='signup'){otpVerifying=true;try{await finishSignup();}finally{otpVerifying=false;}return;}
    if(!session.session){setStage('');if(pendingInfo&&emailValid(pendingInfo.email)){resendUntil=Number(pendingInfo.until)||0;showCheckEmail(pendingInfo.email,['recovery','login'].includes(pendingInfo.kind)?pendingInfo.kind:'signup');return;}}
    if(!session.session&&qp.get('reset')==='1'){const email=sessionStorage.getItem('dm_reset_email')||'';sessionStorage.removeItem('dm_reset_email');get('loginUser').value=email;openForgotPassword();return;}
    if(document.documentElement.dataset.authPage==='signup'&&!qp.has('code'))dmShowAuthPane('signup');
    await boot();
  });
})();
