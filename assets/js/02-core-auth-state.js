function dmIsHotelRoom(r){ return !!r && !/banquet|party hall|restaurant/i.test(String(r.type||"")); }
const DB_KEY = localStorage.getItem('dm_active_org') || 'grlv_db';
let selectedRoomId = null;
let currentBookingIdForBilling = null;
let bookingDateFilter = { start:'', end:'' };
let invoiceDateFilter = { start:'', end:'' };
let editingBookingId = null;
window.currentFnbItems = [];
window.currentOtherCharges = [];
let lastReportHeaders = [], lastReportRows = [];
let currentUser = null;
let currentExpTab = 'all';
let editingExpenseId = null;
let expVendorwiseDrillVendorId = null;

const DESIGNATIONS = ['Receptionist','Accountant','Manager','Finance Manager','General Manager','Owner'];

const MODULES = [
  { key:'dashboard', label:'Dashboard', actions:['view'] },
  { key:'rooms', label:'Rooms', actions:['view','create','edit','delete'] },
  { key:'guests', label:'Guests', actions:['view','create','edit','delete'] },
  { key:'bookings', label:'Bookings', actions:['view','create','edit','delete'] },
  { key:'fnb', label:'Food & Beverage', actions:['view','create','edit'] },
  { key:'billing', label:'Billing', actions:['view','create','edit','delete'] },
  { key:'reports', label:'Reports', actions:['view'] },
  { key:'expenses', label:'Expenses', actions:['view','create','edit','delete','approve','reject','sendback','markpaid','export'] },
  { key:'businessSettings', label:'Business Settings', actions:['view','create','edit','delete'] },
  { key:'paymentSettings', label:'Payment Settings', actions:['view','create','edit','delete'] },
  { key:'whatsappSettings', label:'WhatsApp Settings', actions:['view','create','edit','delete'] },
  { key:'paymentManagement', label:'Payment Management', actions:['view','create','edit','delete'] },
  { key:'paymentStatus', label:'Payment Status', actions:['view','edit'] },
];
const ACTION_LABELS = { view:'View', create:'Create', edit:'Edit', delete:'Delete', approve:'Approve', reject:'Reject', sendback:'Send Back', markpaid:'Mark Paid', export:'Export' };
function defaultPermissions() { const p = {}; MODULES.forEach(m => { p[m.key] = ['view']; }); return p; }
function dmUserIsActive(u){return !!u&&u.accessStatus!=='pending'&&u.accessStatus!=='deactivated';}
function can(moduleKey, action) {
  if (!dmUserIsActive(currentUser)) return false;
  if (currentUser.role === 'Owner') return true;
  const perms = currentUser.permissions || {};
  return (perms[moduleKey] || []).includes(action);
}
const DEFAULT_WELCOME_TEMPLATE =
`Hi {{guest_name}},

Welcome to {{hotel_name}}!

Your booking has been successfully confirmed.

We look forward to welcoming you.

Thank you,
{{hotel_name}}`;

const DEFAULT_CHECKOUT_TEMPLATE =
`Hi {{guest_name}},

Your checkout has been completed successfully at {{hotel_name}}.

Amount payable: ₹{{balance_amount}}

Please scan the QR code below to make the payment.

Thank you for staying with us.

{{hotel_name}}`;

function loadDB() {
  let db = JSON.parse(localStorage.getItem(DB_KEY) || 'null');
  if (!db) {
    const fullPerms = {}; MODULES.forEach(m => fullPerms[m.key] = [...m.actions]);
    db = {
      settings: { legalName: '' },
      organizations: {},
      users: [{ username: 'owner', password: 'owner123', name: 'Owner', role: 'Owner', jobRole:'Owner', permissions: fullPerms }],
      rooms: [
        { id: 1, number: '101', type: 'Standard', rate: 1800, floor: 1, status: 'vacant', details:'' },
        { id: 2, number: '102', type: 'Standard', rate: 1800, floor: 1, status: 'occupied', details:'' },
        { id: 3, number: '201', type: 'Deluxe', rate: 2800, floor: 2, status: 'vacant', details:'' },
        { id: 4, number: '202', type: 'Deluxe', rate: 2800, floor: 2, status: 'cleaning', details:'' },
        { id: 5, number: '301', type: 'Suite', rate: 4500, floor: 3, status: 'vacant', details:'' },
      ],
      guests: [
        { id: 1, name: 'Rohan Mehta', mobile: '9876543210', address:'', city: 'Bengaluru', state: 'Karnataka', idType: 'Aadhaar', idNum: '123456789012', gstin:'', createdAt: new Date().toISOString() }
      ],
      bookings: [], invoices: [], payments: [],
      nextId: { room: 6, guest: 2, booking: 1, invoice: 1 },
    };
    saveDB(db);
  }
  return db;
}
function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

function migrateDB(db) {
  if (!db.organizations) db.organizations = {};
  if (!db.settings) db.settings = { legalName: '' };
  if (db.settings.legalName === undefined) db.settings.legalName = '';
  if (!db.payments) db.payments = [];
  db.users.forEach(u => {
    if (u.role === 'Admin') u.role = 'Owner';
    if (!u.role) u.role = 'Member';
    if (!u.jobRole) u.jobRole = u.role === 'Owner' ? 'Owner' : 'Receptionist';
    if (!u.permissions) {
      if (u.role === 'Owner') { const fp = {}; MODULES.forEach(m => fp[m.key] = [...m.actions]); u.permissions = fp; }
      else u.permissions = defaultPermissions();
    } else {
      MODULES.forEach(m => { if (!u.permissions[m.key]) u.permissions[m.key] = u.role === 'Owner' ? [...m.actions] : []; });
    }
  });
  db.guests.forEach(g => { if (g.gstin === undefined) g.gstin = ''; if (g.address === undefined) g.address = ''; });
  db.rooms.forEach(r => { if (r.details === undefined) r.details = ''; });
  db.bookings.forEach(b => {
    if (b.gstApplicable === undefined) b.gstApplicable = true;
    if (b.extraPersonCharge === undefined) b.extraPersonCharge = 0;
    if (b.earlyMorningCharge === undefined) b.earlyMorningCharge = 0;
    if (b.advanceAmount === undefined) b.advanceAmount = 0;
    if (b.advancePaymentMode === undefined) b.advancePaymentMode = 'Cash';
    if (b.additionalGuests === undefined) b.additionalGuests = [];
    if (b.sourceBookingId === undefined) b.sourceBookingId = '';
  });
  db.invoices.forEach(i => {
    if (i.paymentMode === undefined) i.paymentMode = 'Cash';
    if (i.fnbItems === undefined) i.fnbItems = i.kotItems || [];
    if (i.otherCharges === undefined) i.otherCharges = [];
    if (i.extraCharges === undefined) i.extraCharges = 0;
    if (i.guestGSTIN === undefined) i.guestGSTIN = '';
  });
  saveDB(db);
  return db;
}
let DB = migrateDB(loadDB());

function applyHotelName() {
  const name = DB.settings.legalName || 'Your Hotel';
  document.getElementById('pageTitle').textContent = currentUser ? name + ' — Dashmize Hotels' : document.documentElement.dataset.pageTitle || 'Dashmize Hotels | Hotel Management Software';
  document.getElementById('dmOrgName').textContent = name;
}
function applyUserMenu() {
  if (!currentUser) return;
  const initials = currentUser.name.split(' ').map(p => p[0]).slice(0,2).join('').toUpperCase();
  document.getElementById('userMenuAvatar').textContent = initials;
  document.getElementById('userMenuName').textContent = currentUser.name;
  document.getElementById('udName').textContent = currentUser.name;
  document.getElementById('udEmail').textContent = currentUser.username;
  if (typeof dmNoticeRender === 'function') dmNoticeRender(false);
}
applyHotelName();

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  document.getElementById('toastBody').textContent = msg;
  el.classList.toggle('bg-danger', isError);
  new bootstrap.Toast(el).show();
}

function validateIdNumber(idType, rawIdNum) {
  const idNum = rawIdNum.replace(/\s|-/g, '').toUpperCase();
  if (idType === 'Aadhaar') { if (!/^\d{12}$/.test(idNum)) return { ok:false, message:'Aadhaar must be exactly 12 digits.' }; }
  else if (idType === 'PAN') { if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(idNum)) return { ok:false, message:'PAN must be in format ABCDE1234F.' }; }
  else if (idType === 'Passport') { if (!/^[A-Z]\d{7}$/.test(idNum)) return { ok:false, message:'Passport must be 1 letter followed by 7 digits.' }; }
  else if (idType === 'Driving License') { if (!/^[A-Z0-9]{13,16}$/.test(idNum)) return { ok:false, message:'Driving License must be 13–16 alphanumeric characters.' }; }
  return { ok:true, message:'' };
}
function validateGSTIN(rawGstin) {
  const gstin = rawGstin.replace(/\s/g,'').toUpperCase();
  if (!gstin) return { ok:true, message:'' };
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return { ok:false, message:'GSTIN format looks invalid.' };
  return { ok:true, message:'' };
}
function updateIdPlaceholder() {
  const type = document.getElementById('g_idtype').value;
  const el = document.getElementById('g_idnum');
  const placeholders = { 'Aadhaar':'12-digit Aadhaar number', 'PAN':'ABCDE1234F', 'Passport':'A1234567', 'Driving License':'KA0120210012345' };
  el.placeholder = placeholders[type] || '';
}

function buildCSVBlob(headers, rows) {
  let csv = headers.join(',') + '\n';
  rows.forEach(r => { csv += r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',') + '\n'; });
  return new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
}
function exportCSV(filename, headers, rows) {
  const blob = buildCSVBlob(headers, rows);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename + '.csv'; a.click();
  URL.revokeObjectURL(url);
  showToast('CSV downloaded — opens directly in Excel.');
}

/* ==================================================================
   DASHMIZE ACCOUNT ACCESS — local ERP review build
   Production: replace this storage adapter with server-side identity,
   email recovery and OAuth. Browser-local roles are NOT a security boundary.
   ================================================================== */

// 1. Identity and password storage
const dmAuthConfig = { oauthStartUrls: { google: '', microsoft: '' } };
const dmAuthEl = id => document.getElementById(id);
const dmAuthValue = id => dmAuthEl(id).value;
const dmAuthUser = identifier => DB.users.find(u => String(u.username).toLowerCase() === String(identifier).trim().toLowerCase());
const dmPasswordPolicy = p => typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[^A-Za-z0-9\s]/.test(p);
const dmPasswordHint = 'Use at least 8 characters, one uppercase letter and one special character.';
const dmHex = array => Array.from(array, b => b.toString(16).padStart(2, '0')).join('');
const dmRandomHex = n => dmHex(crypto.getRandomValues(new Uint8Array(n)));
async function dmPasswordDigest(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt:new TextEncoder().encode(salt), iterations}, key, 256);
  return dmHex(new Uint8Array(bits));
}
async function dmSetPassword(user, password) {
  const salt = dmRandomHex(16), iterations = 150000;
  const hash = await dmPasswordDigest(password, salt, iterations);
  Object.assign(user, {passwordHash:hash, passwordSalt:salt, passwordIterations:iterations});
  delete user.password;
}
async function dmVerifyPassword(user, password) {
  if (!user) return false;
  if (user.passwordHash) return (await dmPasswordDigest(password,user.passwordSalt,user.passwordIterations)) === user.passwordHash;
  return typeof user.password === 'string' && user.password === password;
}
async function dmRecoveryDigest(code) {
  const normalized = String(code).toUpperCase().replace(/[\s-]/g,'');
  return dmHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized))));
}
async function dmIssueRecovery(user) {
  const code = dmRandomHex(16).toUpperCase().match(/.{4}/g).join('-');
  user.recoveryHash = await dmRecoveryDigest(code);
  return code;
}
function dmWriteSession(user, orgKey = DB_KEY) {
  sessionStorage.setItem('grlv_session',JSON.stringify({username:user.username,orgKey}));
}
function dmAuthMessage(id,text='',info=false) {
  const node=dmAuthEl(id); node.textContent=text; node.hidden=!text; node.classList.toggle('info',info);
}
async function dmAuthBusy(id,errorId,work) {
  const btn=dmAuthEl(id); if(btn.disabled)return;
  btn.disabled=true; dmAuthMessage(errorId);
  try { await work(); }
  catch(error) { console.error('Dashmize local auth:',error); dmAuthMessage(errorId,'Unable to complete this request. Please check your browser settings and try again.'); }
  finally { btn.disabled=false; }
}

// 2. Screen navigation, sign in and sign up
const dmAuthPanes = {login:'loginFormBox',signup:'signupFormBox',forgot:'dmForgotPane',recovery:'dmRecoveryPane',invite:'dmInviteAcceptPane'};
let dmResetToken=null;
let dmLoginInProgress=false;
function dmLoginIdentifierValid() {
  const value=dmAuthEl('loginUser').value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ||
    (!value.includes('@') && !!value && !!dmAuthUser(value));
}
function dmSyncLoginFormState(showError=false) {
  const user=dmAuthEl('loginUser'),pass=dmAuthEl('loginPass'),button=dmAuthEl('dmLoginSubmit');
  const valid=dmLoginIdentifierValid();
  button.disabled=dmLoginInProgress||!valid||!pass.value;
  const invalid=showError&&!!user.value.trim()&&!valid;
  user.setAttribute('aria-invalid',String(invalid));
  dmAuthEl('dmLoginEmailError').hidden=!invalid;
}

function dmShowAuthPane(name) {
  for(const [key,id] of Object.entries(dmAuthPanes)) dmAuthEl(id).hidden=key!==name;
  for(const id of ['loginError','signupError','fp_error1','fp_error2','dmInviteError'])dmAuthMessage(id);
  if(name!=='forgot')dmResetToken=null;
  if(name!=='recovery')dmAuthEl('dmRecoveryDisplay').textContent='';
  for(const id of ['loginPass','su_pass','su_pass2','fp_recovery','fp_newpass','fp_confirmpass','dmInvitePassword','dmInviteConfirm']) {
    const input=dmAuthEl(id); input.value=''; input.type='password';
  }
  document.querySelectorAll('[data-password]').forEach(btn=>{btn.setAttribute('aria-pressed','false'); btn.setAttribute('aria-label','Show password');btn.querySelector('i').className='bi bi-eye';});
  dmSyncLoginFormState();
}
function showSignup(){dmShowAuthPane('signup');}
function showLogin(){dmShowAuthPane('login');}
function dmEnterPortal(user) {
  currentUser=user;applyHotelName();
  dmAuthEl('loginScreen').style.display='none';
  dmAuthEl('appShell').style.display='block';
}
async function doLogin() {
  if(dmLoginInProgress||!dmLoginIdentifierValid()||!dmAuthEl('loginPass').value){dmSyncLoginFormState(true);return;}
  dmLoginInProgress=true;
  try{await dmAuthBusy('dmLoginSubmit','loginError',async()=>{
    const user=dmAuthUser(dmAuthValue('loginUser'));
    const password=dmAuthValue('loginPass');
    if(!dmUserIsActive(user)||!await dmVerifyPassword(user,password))return dmAuthMessage('loginError','Invalid email, username or password.');
    // Upgrade old demo accounts without changing their credentials.
    if(!user.passwordHash){await dmSetPassword(user,password);saveDB(DB);}
    if(dmAuthEl('dmRememberEmail').checked)localStorage.setItem('dm_remembered_username',user.username);
    else localStorage.removeItem('dm_remembered_username');
    dmAuthEl('loginPass').value='';
    dmWriteSession(user);dmEnterPortal(user);initApp();
  });}finally{dmLoginInProgress=false;dmSyncLoginFormState(true);}
}
async function doSignup() {
  await dmAuthBusy('dmSignupSubmit','signupError',async()=>{
    const legalName=dmAuthValue('su_legalname').trim(),name=dmAuthValue('su_name').trim(),email=dmAuthValue('su_email').trim().toLowerCase(),password=dmAuthValue('su_pass');
    if(!legalName||!name||!/^\S+@\S+\.\S+$/.test(email))return dmAuthMessage('signupError','Enter the business name, your name and a valid email.');
    if(!dmPasswordPolicy(password))return dmAuthMessage('signupError',dmPasswordHint);
    if(password!==dmAuthValue('su_pass2'))return dmAuthMessage('signupError','Passwords do not match.');
    if(dmAuthUser(email))return dmAuthMessage('signupError','An account with this email already exists.');
    // Do not auto-grant hotel administration; retain the existing approval policy.
    const user={username:email,name,role:'Member',jobRole:'Receptionist',permissions:{dashboard:['view']}};
    await dmSetPassword(user,password);
    const recovery=await dmIssueRecovery(user);
    if(dmAuthUser(email))return dmAuthMessage('signupError','An account with this email already exists.');
    if(!DB.settings.legalName){DB.settings.legalName=legalName;applyHotelName();}
    DB.users.push(user);
    try{saveDB(DB);}catch(error){DB.users.pop();throw error;}
    dmAuthEl('loginUser').value=email;
    dmShowRecovery(recovery,'Account created','Your hotel owner grants module access. Keep this code for password reset.');
  });
}
function doLogout(){sessionStorage.removeItem('grlv_session');currentUser=null;location.reload();}

// 3. Recovery-code reset — only for this local preview
function openForgotPassword(){
  const login=dmAuthValue('loginUser');
  dmShowAuthPane('forgot');
  dmResetToken=null;
  dmAuthEl('forgotStep1').hidden=false;dmAuthEl('forgotStep2').hidden=true;
  dmAuthEl('fp_username').value=login;
}
async function forgotStep1(){
  await dmAuthBusy('dmRecoverySubmit','fp_error1',async()=>{
    const user=dmAuthUser(dmAuthValue('fp_username'));
    const presented=await dmRecoveryDigest(dmAuthValue('fp_recovery'));
    if(!dmUserIsActive(user)||!user?.recoveryHash||presented!==user.recoveryHash)return dmAuthMessage('fp_error1','Invalid account or recovery code.');
    dmResetToken={username:user.username,hash:user.recoveryHash,expires:Date.now()+300000};
    dmAuthEl('fp_recovery').value='';
    dmAuthEl('forgotStep1').hidden=true;dmAuthEl('forgotStep2').hidden=false;
  });
}
async function forgotStep2(){
  await dmAuthBusy('dmResetSubmit','fp_error2',async()=>{
    const user=dmResetToken&&dmAuthUser(dmResetToken.username);
    if(!dmUserIsActive(user)||dmResetToken.expires<Date.now()||user.recoveryHash!==dmResetToken.hash){openForgotPassword();return dmAuthMessage('fp_error1','Verification expired. Please enter your recovery code again.');}
    const password=dmAuthValue('fp_newpass');
    if(!dmPasswordPolicy(password))return dmAuthMessage('fp_error2',dmPasswordHint);
    if(password!==dmAuthValue('fp_confirmpass'))return dmAuthMessage('fp_error2','Passwords do not match.');
    await dmSetPassword(user,password);const code=await dmIssueRecovery(user);saveDB(DB);
    dmAuthEl('loginUser').value=user.username;
    dmShowRecovery(code,'Password updated','Your previous recovery code no longer works. Save the new code.');
  });
}
function dmShowRecovery(code,title,note){
  dmShowAuthPane('recovery');
  dmAuthEl('dmRecoveryTitle').textContent=title;
  dmAuthEl('dmRecoveryDisplay').textContent=code;
  dmAuthEl('dmRecoveryNote').textContent=note;
  dmAuthEl('dmRecoveryCopyStatus').textContent='';
}

// 4. Social sign-in integration hook. Set only real backend endpoints.
// The backend must validate OAuth state and session and map organisation access.
function dmStartSocial(provider){
  const url=dmAuthConfig.oauthStartUrls[provider];
  const label=provider==='google'?'Google':'Microsoft';
  if(!url)return dmAuthMessage('loginError',label+' sign-in is not configured. Please sign in with your email and password.',true);
  try{
    const target=new URL(url,location.href);
    if(target.protocol!=='https:')throw Error('Secure OAuth required');
    location.assign(target.href);
  }catch(error){dmAuthMessage('loginError','The '+label+' sign-in endpoint must be a valid HTTPS URL.');}
}

// 5. Events and session restoration
function dmBindAuth(){
  const handlers={dmLoginForm:doLogin,dmSignupForm:doSignup,dmRecoveryForm:forgotStep1,dmResetForm:forgotStep2};
  for(const [id,handler] of Object.entries(handlers))dmAuthEl(id).addEventListener('submit',e=>{e.preventDefault();handler();});
  document.querySelectorAll('[data-auth-view]').forEach(button=>button.addEventListener('click',e=>{if(button.tagName==='A')return;e.preventDefault();button.dataset.authView==='forgot'?openForgotPassword():dmShowAuthPane(button.dataset.authView);}));
  document.querySelectorAll('[data-provider]').forEach(button=>button.addEventListener('click',()=>dmStartSocial(button.dataset.provider)));
  document.querySelectorAll('[data-password]').forEach(button=>button.addEventListener('click',()=>{
    const input=dmAuthEl(button.dataset.password), visible=input.type==='password';
    input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Hide password':'Show password');button.querySelector('i').className=visible?'bi bi-eye-slash':'bi bi-eye';
  }));
  dmAuthEl('dmConfirmRecovery').addEventListener('click',showLogin);
  dmAuthEl('dmCopyRecovery').addEventListener('click',async()=>{
    const code=dmAuthEl('dmRecoveryDisplay').textContent;
    try{await navigator.clipboard.writeText(code);dmAuthEl('dmRecoveryCopyStatus').textContent='Copied.';}
    catch{dmAuthEl('dmRecoveryCopyStatus').textContent='Select the code and copy it manually.';}
  });
  const remembered=localStorage.getItem('dm_remembered_username');
  if(remembered){dmAuthEl('loginUser').value=remembered;dmAuthEl('dmRememberEmail').checked=true;}
  const user=dmAuthEl('loginUser'),pass=dmAuthEl('loginPass');
  const update=()=>dmSyncLoginFormState(true);
  for(const input of [user,pass]){
    input.addEventListener('input',update);
    input.addEventListener('change',update);
  }
  user.addEventListener('blur',update);
  dmSyncLoginFormState();
  window.addEventListener('pageshow',()=>dmSyncLoginFormState());

}
dmBindAuth();
try{
  const session=JSON.parse(sessionStorage.getItem('grlv_session')||'null');
  const user=session&&(!session.orgKey||session.orgKey===DB_KEY)&&dmAuthUser(session.username);
  if(dmUserIsActive(user)&&!location.hash.startsWith('#invite=')){dmWriteSession(user);dmEnterPortal(user);window.addEventListener('DOMContentLoaded',initApp);}
  else sessionStorage.removeItem('grlv_session');
}catch{sessionStorage.removeItem('grlv_session');}


function openBusinessSettings() {
  if (currentUser.role !== 'Owner') { showToast('Only an Owner can edit business settings.', true); return; }
  document.getElementById('bs_legalname').value = DB.settings.legalName || '';
  bootstrap.Modal.getInstance(document.getElementById('adminModal'))?.hide();
  new bootstrap.Modal(document.getElementById('businessSettingsModal')).show();
}
function saveBusinessSettings() {
  DB.settings.legalName = document.getElementById('bs_legalname').value.trim();
  saveDB(DB); applyHotelName();
  bootstrap.Modal.getInstance(document.getElementById('businessSettingsModal')).hide();
  showToast('Business settings saved.');
}

function openUserAccess() {
  if (currentUser.role !== 'Owner') { showToast('Only an Owner can manage user access.', true); return; }
  renderUserAccessList();
  bootstrap.Modal.getInstance(document.getElementById('adminModal'))?.hide();
  new bootstrap.Modal(document.getElementById('userAccessModal')).show();
}
/* User access list is provided by the access module. */
function renderPermissionsBox(existingPerms) {
  const perms = existingPerms || defaultPermissions();
  document.getElementById('permissionsBox').innerHTML = MODULES.map(m => {
    const checked = a => (perms[m.key]||[]).includes(a) ? 'checked' : '';
    const isAll = m.actions.every(a => (perms[m.key]||[]).includes(a));
    const boxes = m.actions.map(a => `<label><input type="checkbox" data-module="${m.key}" data-action="${a}" ${checked(a)}> ${ACTION_LABELS[a]||a}</label>`).join('');
    return `<div class="perm-row"><div class="mod-name">${m.label}</div>
      <div class="perm-check">
        ${m.actions.length>1?`<label><input type="checkbox" class="perm-all" data-module="${m.key}" ${isAll?'checked':''} onchange="toggleAllForModule('${m.key}', this.checked)"> All</label>`:''}
        ${boxes}
      </div></div>`;
  }).join('');
}
function toggleAllForModule(moduleKey, checked) { document.querySelectorAll(`#permissionsBox input[data-module="${moduleKey}"][data-action]`).forEach(cb => cb.checked = checked); }
function selectRole(role) {
  document.getElementById('u_role').value = role;
  document.getElementById('roleMemberPick').classList.toggle('selected', role === 'Member');
  document.getElementById('roleOwnerPick').classList.toggle('selected', role === 'Owner');
  document.getElementById('permissionsBox').style.display = role === 'Owner' ? 'none' : 'block';
}
function openInviteForm() {
  document.getElementById('userFormTitle').textContent = 'Invite User';
  document.getElementById('u_edit_username').value = '';
  document.getElementById('u_username').value = '';
  document.getElementById('u_username').disabled = false;
  document.getElementById('u_name').value = '';
  document.getElementById('u_designation').value = 'Receptionist';
  document.getElementById('u_password').value = '';
  document.getElementById('u_error').textContent = '';
  selectRole('Member');
  renderPermissionsBox(null);
  new bootstrap.Modal(document.getElementById('userFormModal')).show();
}
function openEditUserForm(username) {
  const u = DB.users.find(x => x.username === username);
  document.getElementById('userFormTitle').textContent = 'Edit Access';
  document.getElementById('u_edit_username').value = username;
  document.getElementById('u_username').value = u.username;
  document.getElementById('u_username').disabled = true;
  document.getElementById('u_name').value = u.name;
  document.getElementById('u_designation').value = u.jobRole || 'Receptionist';
  document.getElementById('u_password').value = '';
  document.getElementById('u_error').textContent = '';
  selectRole(u.role);
  renderPermissionsBox(u.permissions);
  new bootstrap.Modal(document.getElementById('userFormModal')).show();
}
function collectPermissionsFromForm() {
  const perms = {}; MODULES.forEach(m => perms[m.key] = []);
  document.querySelectorAll('#permissionsBox input[data-module][data-action]').forEach(cb => { if (cb.checked) perms[cb.dataset.module].push(cb.dataset.action); });
  return perms;
}
/* User invitation and access save are provided by the access module. */
/* User access is now deactivated, not deleted. */
function contactSupport() {
  bootstrap.Modal.getInstance(document.getElementById('adminModal'))?.hide();
  window.location.href = 'mailto:support.dashmize@gmail.com';
  new bootstrap.Modal(document.getElementById('supportModal')).show();
}
