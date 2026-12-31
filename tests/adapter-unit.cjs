/* A dependency-free VM harness for cloud adapter logic. Does not simulate a real browser or database. */
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../frontend/assets/js/47-cloud-backend.js'),'utf8');
const stores=()=>{const s=new Map;return {getItem:k=>s.get(k)||null,setItem:(k,v)=>s.set(k,v),removeItem:k=>s.delete(k)};};
const elements=new Map,events={};const el=()=>({style:{},hidden:false,value:'',checked:false,listeners:{},children:[],append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},remove(){},addEventListener(type,cb){this.listeners[type]=cb;},setAttribute(){},removeAttribute(){},showModal(){this.open=true;},close(){this.open=false;}});
const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id);};
const owner={id:'user-1',email:'test@example.test',email_confirmed_at:'yes',user_metadata:{hotel_name:'Test Hotel'}};
const hotel={id:'hotel-1',role:'Owner',name:'Test Hotel'};
const member={userId:owner.id,username:owner.email,role:'Owner',name:'Test User'};
let mockHotels=null,mockInvitations=[];
let otpRequests=0,provisionCalls=0,signups=0,resends=0,verifications=0,resets=0,lastPane='';
let session=null, saved=null, conflict=false, revision=0, rooms=[], bookings=[], commandCalls=[], committed=new Map(), lostOnce=true, holdCommand=null, failRefresh=false;
const client={auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:owner}}),signInWithPassword:async({password})=>password==='TestPass1!'?(session={user:owner},{data:{session}}):password==='Unverified1!'?({error:{message:'Email not confirmed',code:'email_not_confirmed'}}):({error:{message:'Invalid login',code:'invalid_credentials'}}),signInWithOtp:async({email,options})=>{assert.equal(email,owner.email);assert.equal(options.shouldCreateUser,false);otpRequests++;return {data:{session:null}}},signUp:async()=>{signups++;return {data:{session:null,user:owner}}},resend:async()=>{resends++;return {data:{}}},verifyOtp:async({token_hash,token})=>{verifications++;return (token_hash==='valid'||token==='123456')?(session={user:owner},{data:{session,user:owner}}):{error:{code:'otp_expired',message:'Expired'}}},resetPasswordForEmail:async()=>({data:{}}),updateUser:async()=>{resets++;return {data:{user:owner}}},signOut:async()=>{session=null;return {data:{}}},onAuthStateChange(){},},rpc:async(name,args)=>{
 if(name==='dm_bootstrap')return {data:{profile:{id:owner.id},hotels:mockHotels??(provisionCalls?[hotel]:[]),invitations:mockInvitations}};
 if(name==='dm_provision_first_hotel'){assert.equal(args.p_name,hotel.name);assert.equal(++provisionCalls,1);return {data:hotel.id};}
 if(name==='dm_accept_invite'){assert.ok(mockInvitations.some(i=>i.id===args.p_invite));const invite=mockInvitations.find(i=>i.id===args.p_invite);mockInvitations=[];mockHotels=[{id:invite.hotelId,role:invite.role,name:invite.hotel}];return {data:invite.hotelId};}
 if(name==='dm_update_profile_field')return {data:null};
 if(name==='dm_get_workspace'){if(failRefresh)return {error:{code:'P0001',message:'Refresh failed'}};return {data:{revision,data:{bookings:JSON.parse(JSON.stringify(bookings)),settings:{legalName:(mockHotels??[hotel]).find(h=>h.id===args.p_hotel)?.name??hotel.name},rooms:JSON.parse(JSON.stringify(rooms))},users:[member]}};}
 if(name==='dm_save_core_settings'){await new Promise(r=>setTimeout(r,5));if(conflict)return {error:{message:'Workspace revision conflict'}};assert.equal(args.p_revision,revision);saved=args.p_settings;return {data:{revision:++revision}};}
 if(name==='dm_core_command'){
  commandCalls.push(args.p_request);if(committed.has(args.p_request))return {data:committed.get(args.p_request)};
  if(args.p_action==='booking.create'){
   if(holdCommand)await holdCommand;
   const result={id:bookings.length+1,revision:++revision};bookings.push({id:result.id,...args.p_input});committed.set(args.p_request,result);return {data:result};
  }
  if(args.p_action!=='room.create')return {error:{code:'P0001',message:'Rejected'}};
  const id=rooms.length+1;rooms.push({id,number:args.p_input.number});const result={id,revision:++revision};committed.set(args.p_request,result);
  if(lostOnce){lostOnce=false;throw Error('Network interrupted after commit');}
  return {data:result};
 }
 throw Error('Unexpected RPC '+name);
}};
const noop=()=>{};
const initial=()=>({settings:{legalName:''},organizations:{},rooms:[],guests:[],bookings:[],invoices:[],payments:[],nextId:{room:1,guest:1,booking:1,invoice:1},roomTypes:{},roomAudit:[],fnb:{},otaSettings:{},otaInbox:[],reviewV22:{},users:[]});
const ctx={console:{...console,error:()=>{}},URL,URLSearchParams,setTimeout:(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t;},crypto:require('node:crypto').webcrypto,document:{getElementById:get,createElement:el,body:el(),baseURI:'https://hotel.example.test/',documentElement:{dataset:{authPage:'home'},setAttribute:noop,removeAttribute:noop}},location:{search:'',pathname:'/',assign:noop,reload:noop},history:{replaceState:noop},localStorage:stores(),sessionStorage:stores(),confirm:()=>false,prompt:()=>null,DB:initial(),DB_KEY:'',currentUser:null,roomSnapshot:[],dmAuthPanes:{login:'loginFormBox'},dmLoginInProgress:false,dmUserSaveBusy:false,dmAuthValue:id=>get(id).value,dmAuthEl:get,dmUserIsActive:()=>true,loadDB:initial,migrateDB:db=>db,dmEnterPortal:u=>{ctx.currentUser=u;},initApp:noop,dmBindAuth:noop,dmSyncLoginFormState:noop,dmAuthMessage:(id,msg)=>get(id).textContent=msg,dmAuthBusy:async(a,b,fn)=>fn(),dmPasswordPolicy:()=>true,dmPasswordHint:'policy',dmShowAuthPane:name=>{lastPane=name;},clearTimeout,
 DASHMIZE_CONFIG:{supabaseUrl:'https://example.test',supabasePublishableKey:'mock'},supabase:{createClient:()=>client},addEventListener:(name,cb)=>events[name]=cb,showToast:noop};
for(const k of ['dmLoginIdentifierValid','doLogin','doSignup','forgotStep1','forgotStep2','dmStartSocial','doLogout','dmRegistry','dmSwitchOrg','dmSaveOrganisation','dmRenameOrg','dmDeleteOrg','currentOrgId','dmSendInvitation','dmRetryInvitation','saveUser','dmToggleUser','dmProfileSave','dmProfileRecovery','fbFileStore','dmRenderGuestDocs','dmNotices','dmNoticeSave'])ctx[k]=noop;
ctx.window=ctx;vm.createContext(ctx);const core=fs.readFileSync(path.join(__dirname,'../frontend/assets/js/02-core-auth-state.js'),'utf8');vm.runInContext(core.slice(core.indexOf('function dmSplitPersonName'),core.indexOf('function dmRibbonName')),ctx);vm.runInContext(src,ctx);
(async()=>{
 get('loginUser').value='owner';assert.equal(ctx.dmLoginIdentifierValid(),false);
 get('loginUser').value=owner.email;get('loginPass').value='wrong';await ctx.doLogin();assert.equal(get('loginError').textContent,'Incorrect email or password. Check your details or reset your password.');assert.equal(ctx.currentUser,null);
 get('loginPass').value='Unverified1!';await ctx.doLogin();assert.equal(lastPane,'checkEmail');assert.equal(get('dmCheckEmailAddress').textContent,owner.email);
 await get('dmResendVerification').listeners.click();assert.equal(resends,1);
 get('dmCheckEmailContinue').listeners.click();assert.equal(lastPane,'login');
 get('su_legalname').value='Test Hotel';get('su_name').value='Test';get('su_lastname').value='User';get('su_email').value=owner.email;get('su_pass').value='TestPass1!';get('su_pass2').value='TestPass1!';await ctx.doSignup();assert.equal(signups,1);assert.equal(lastPane,'checkEmail');assert.equal(JSON.parse(ctx.sessionStorage.getItem('dm_pending_verification')).email,owner.email);
 get('dmCheckEmailContinue').listeners.click();assert.equal(ctx.sessionStorage.getItem('dm_pending_verification'),null);
 get('loginPass').value='TestPass1!';await ctx.doLogin();assert.equal(ctx.currentUser.userId,owner.id);assert.equal(ctx.DB_KEY,hotel.id);assert.equal(provisionCalls,1);
 ctx.DB.rooms.push({id:999,number:'Injected'});
 assert.throws(()=>ctx.dmCloudQueueSave(ctx.DB),/legacy action/);assert.equal(ctx.DB.rooms.length,0);
 const result=await ctx.dmCoreCommand('room.create',{number:'101'});assert.equal(result.id,1);
 assert.equal(ctx.DB.rooms.length,1);assert.equal(commandCalls.length,2);assert.equal(commandCalls[0],commandCalls[1]);assert.equal(rooms.length,1);
 await assert.rejects(ctx.dmCoreCommand('room.invalid',{}),/contact our support team/);
 // Report the actual preflight blocker rather than a generic booking.save popup.
 const before=commandCalls.length;
 let release;holdCommand=new Promise(resolve=>{release=resolve;});
 const booking=ctx.dmCoreCommand('booking.create',{roomId:1,guestId:1});
 await assert.rejects(ctx.dmCoreCommand('booking.create',{roomId:1,guestId:1}),e=>e.userSafe&&/Another save is in progress/.test(e.message));
 release();await booking;holdCommand=null;
 assert.equal(commandCalls.length,before+1);assert.equal(ctx.DB.bookings.length,1);
 // A real preflight problem must not be interpreted as a new server request.
 await assert.rejects(ctx.dmCoreCommand('booking.create',{},''),e=>e.userSafe&&/session is not ready/.test(e.message));

 ctx.DB.settings.legalName='New name';ctx.dmCloudQueueSave(ctx.DB);await new Promise(r=>setTimeout(r,50));
 assert.equal(saved.legalName,'New name');assert(!Object.hasOwn(saved,'rooms'));assert.equal(revision,3);
 ctx.DB.fnb.orders=[{id:'bad'}];assert.throws(()=>ctx.dmCloudQueueSave(ctx.DB),/preview module/);
 conflict=true;ctx.DB.settings.legalName='Conflict';ctx.dmCloudQueueSave(ctx.DB);await new Promise(r=>setTimeout(r,40));assert.equal(revision,3);
 assert.throws(()=>ctx.dmCloudQueueSave(ctx.DB),/paused/);
 const blockedCount=commandCalls.length;
 await assert.rejects(ctx.dmCoreCommand('booking.create',{roomId:1}),e=>e.userSafe&&/settings save was interrupted/.test(e.message));
 assert.equal(commandCalls.length,blockedCount);

 // Exercise the unconsumed link states in an isolated VM; no real tokens are used.
 async function linkContext(query){
   session=null;elements.clear();lastPane='';
   const c={...ctx,DB:initial(),DB_KEY:'',currentUser:null,window:null,document:{...ctx.document},location:{...ctx.location,search:query},sessionStorage:stores(),localStorage:stores(),dmEnterPortal:u=>{c.currentUser=u;}};
   c.window=c;vm.createContext(c);vm.runInContext(src,c);await events.DOMContentLoaded();return c;
 }
 let test=await linkContext('');
 get('su_legalname').value=hotel.name;get('su_name').value='Test';get('su_lastname').value='User';get('su_email').value=owner.email;get('su_pass').value='TestPass1!';get('su_pass2').value='TestPass1!';
 await test.doSignup();assert.equal(lastPane,'checkEmail');assert.equal(get('dmResendVerification').disabled,true);
 get('dmEmailOtp').value='999999';await get('dmOtpForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,5));
 assert.equal(get('dmCheckEmailMessage').textContent,'Incorrect or expired code.');assert.equal(test.currentUser,null);
 get('dmEmailOtp').value='123456';await get('dmOtpForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,5));
 assert.equal(lastPane,'verified');assert.equal(test.currentUser,null);assert.equal(test.DB_KEY,hotel.id);assert.equal(get('dmVerifiedTitle').textContent,'Account created successfully');
 await get('dmVerifiedContinue').listeners.click();assert.equal(test.currentUser.userId,owner.id);
 test=await linkContext('');get('fp_username').value=owner.email;await test.forgotStep1();assert.equal(lastPane,'checkEmail');
 get('dmEmailOtp').value='123456';await get('dmOtpForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,5));
 assert.equal(lastPane,'forgot');assert.equal(test.currentUser,null);assert.equal(get('forgotStep2').hidden,false);
 get('fp_newpass').value='NewPass1!';get('fp_confirmpass').value='NewPass1!';await test.forgotStep2();assert.equal(lastPane,'resetDone');
 const priorVerifications=verifications,priorResets=resets;
 test=await linkContext('?auth_type=email&auth_token=valid');assert.equal(lastPane,'verifyLink');assert.equal(verifications,priorVerifications);
 await get('dmVerifyLinkSubmit').listeners.click();assert.equal(verifications,priorVerifications+1);assert.equal(lastPane,'verified');assert.equal(test.currentUser,null);
 await get('dmVerifiedContinue').listeners.click();assert.equal(test.currentUser.userId,owner.id);
 test=await linkContext('?auth_type=email&auth_token=expired');await get('dmVerifyLinkSubmit').listeners.click();assert.match(get('dmVerifyLinkError').textContent,/invalid or expired/);assert.equal(test.currentUser,null);
 test=await linkContext('?auth_type=recovery&auth_token=valid');await get('dmVerifyLinkSubmit').listeners.click();assert.equal(lastPane,'forgot');assert.equal(get('forgotStep2').hidden,false);get('fp_newpass').value='NewPass1!';get('fp_confirmpass').value='NewPass1!';await test.forgotStep2();assert.equal(resets,priorResets+1);assert.equal(lastPane,'resetDone');
 test=await linkContext('');get('loginUser').value=owner.email;await get('dmLoginOtp').listeners.click();assert.equal(otpRequests,1);assert.equal(lastPane,'checkEmail');assert.equal(JSON.parse(test.sessionStorage.getItem('dm_pending_verification')).kind,'login');assert.equal(get('dmResendVerification').disabled,true);
 get('dmEmailOtp').value='999999';await get('dmOtpForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,5));assert.equal(test.currentUser,null);assert.equal(get('dmCheckEmailMessage').textContent,'Incorrect or expired code.');
 get('dmEmailOtp').value='123456';await get('dmOtpForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,5));assert.equal(test.currentUser.userId,owner.id);assert.equal(test.DB_KEY,hotel.id);assert.equal(test.sessionStorage.getItem('dm_pending_verification'),null);
 console.log('PASS: existing-account sign-in OTP, no automatic signups, cooldown and invalid/correct code (mock Auth/RPC).');
 // A returning multi-hotel owner must never be redirected to the creation screen.
 const hotel2={id:'hotel-2',role:'Owner',name:'Second Hotel'};
 mockHotels=[hotel,hotel2];mockInvitations=[{id:'invite-1',hotel:'Unrelated Pending Hotel',hotelId:'hotel-3',role:'Member'}];
 const login=async c=>{get('loginUser').value=owner.email;get('loginPass').value='TestPass1!';await c.doLogin();};
 const beforeProvision=provisionCalls;
 test=await linkContext('');await login(test);assert.equal(test.DB_KEY,hotel.id);assert.equal(test.currentUser.userId,owner.id);
 assert.equal(test.localStorage.getItem('dm_last_hotel:'+owner.id),hotel.id);
 test=await linkContext('');test.localStorage.setItem('dm_last_hotel:'+owner.id,hotel2.id);await login(test);assert.equal(test.DB_KEY,hotel2.id);
 await test.dmSwitchOrg(hotel.id);assert.equal(test.localStorage.getItem('dm_last_hotel:'+owner.id),hotel.id);
 test=await linkContext('');test.localStorage.setItem('dm_last_hotel:'+owner.id,'removed-hotel');test.sessionStorage.setItem('dm_last_hotel:'+owner.id,'removed-hotel');await login(test);assert.equal(test.DB_KEY,hotel.id);
 assert.equal(provisionCalls,beforeProvision);
 // Verified account with no membership can accept a pending invitation without relying on email.
 mockHotels=[];mockInvitations=[{id:'invite-accept',hotel:'Inviting Hotel',hotelId:'hotel-invited',role:'Owner'}];
 test=await linkContext('');const parent=el();get('loginFormBox').parentElement=parent;
 await login(test);assert.equal(test.currentUser,null);
 const panel=parent.children.at(-1),join=panel.children.find(x=>x.textContent==='Join Inviting Hotel · Owner');
 assert.ok(join);await join.onclick();assert.equal(lastPane,'invite');assert.equal(get('dmInvitePassword').required,false);
 get('dmInviteName').value='Test User';await get('dmInviteAcceptForm').listeners.submit({preventDefault:noop});await new Promise(r=>setTimeout(r,10));
 assert.equal(mockInvitations.length,0);assert.equal(test.DB_KEY,'hotel-invited');assert.equal(test.currentUser.userId,owner.id);
 assert.equal(provisionCalls,beforeProvision);mockHotels=null;mockInvitations=[];
 // A committed booking with a failed read-back must not be presented as unsaved.
 mockHotels=[hotel];mockInvitations=[];
 test=await linkContext('');await login(test);
 failRefresh=true;
 await assert.rejects(test.dmCoreCommand('booking.create',{roomId:1,guestId:1}),e=>e.reported&&e.uncertain&&e.acknowledged&&/server confirmed the save/.test(e.message));
 const failedRefreshCount=commandCalls.length;
 await assert.rejects(test.dmCoreCommand('booking.create',{roomId:1,guestId:1}),e=>e.userSafe&&/previous operation needs confirmation/.test(e.message));
 assert.equal(commandCalls.length,failedRefreshCount);
 failRefresh=false;
 console.log('PASS: booking preflight blockers, normal save, acknowledged-but-refresh-failed handling and no unsafe duplicate retry.');
 console.log('PASS: verified account accepts pending invitation without email, no automatic hotel creation or acceptance.');
 console.log('PASS: multi-hotel login, pending invitation does not block login, remembered hotel, explicit switch and stale preference fallback.');
 console.log('PASS: signup OTP, resend cooldown, incorrect OTP, owner provisioning before confirmation, password reset OTP, legacy links, and login (mock Auth/RPC).');
 console.log('PASS: login guard, first hotel auto-provisioning and owner hydration, legacy core and preview write rejection, lost-response retry with same key, server rejection, settings-only save and conflict pause (mock Auth/RPC).');
})().catch(e=>{console.error(e);process.exitCode=1;});
