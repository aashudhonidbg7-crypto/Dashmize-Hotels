function dmIsHotelRoom(r){ return !!r && !/banquet|party hall|restaurant/i.test(String(r.type||"")); }
let DB_KEY = '';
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

// Never read a browser-stored demo workspace or password.
function loadDB() {
 return {settings:{legalName:''},organizations:{},users:[],rooms:[],guests:[],bookings:[],invoices:[],payments:[],nextId:{room:1,guest:1,booking:1,invoice:1},roomTypes:{},roomAudit:[],fnb:{menu:[],orders:[],uploads:[]},otaSettings:{},otaInbox:[],reviewV22:{}};
}
function saveDB(db) { window.dmCloudQueueSave?.(db); }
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
let DB = loadDB();

function dmSplitPersonName(name){const parts=String(name||'').trim().split(/\s+/);return [parts.shift()||'',parts.join(' ')];}
function dmPersonName(first,last){const a=String(first||'').trim(),b=String(last||'').trim();if(!a||a.length>25||b.length>35)throw Object.assign(Error('Enter a first name (up to 25 characters) and optional last name (up to 35 characters).'),{userSafe:true});return [a,b].filter(Boolean).join(' ');}
function dmRibbonName(el,name,max){if(!el)return;const v=String(name||'');el.title=v;el.textContent=Array.from(v).length>max?Array.from(v).slice(0,max-1).join('')+'…':v;}
function applyHotelName() {
  const name = DB.settings.legalName || 'Your Hotel';
  document.getElementById('pageTitle').textContent = currentUser ? name + ' — Dashmize Hotels' : document.documentElement.dataset.pageTitle || 'Dashmize Hotels | Hotel Management Software';
  dmRibbonName(document.getElementById('dmOrgName'),name,22);
}
function applyUserMenu() {
  if (!currentUser) return;
  const initials = currentUser.name.split(' ').map(p => p[0]).slice(0,2).join('').toUpperCase();
  document.getElementById('userMenuAvatar').textContent = initials;
  dmRibbonName(document.getElementById('userMenuName'),dmSplitPersonName(currentUser.name)[0],15);document.getElementById('userMenuName').title=currentUser.name;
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
const dmPasswordPolicy = p => typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9\s]/.test(p);
const dmPasswordHint = 'Use at least 8 characters, uppercase, lowercase, number and special character.';
// Account passwords and recovery tokens belong exclusively to Auth.
function dmWriteSession() {}
function dmAuthMessage(id,text='',info=false) {
  const node=dmAuthEl(id); node.textContent=text; node.hidden=!text; node.classList.toggle('info',info);
}
async function dmAuthBusy(id,errorId,work) {
  const btn=dmAuthEl(id); if(btn.disabled)return;
  const label=btn.textContent; btn.disabled=true; btn.setAttribute('aria-busy','true'); btn.textContent=btn.dataset.busyLabel||'Please wait…'; dmAuthMessage(errorId);
  try { await work(); }
  catch(error) { if(window.dmSupportError)window.dmSupportError(error,'authentication');else dmAuthMessage(errorId,'Unable to complete the request.'); }
  finally { btn.disabled=false; btn.removeAttribute('aria-busy'); btn.textContent=label; }
}

// 2. Screen navigation, sign in and sign up
const dmAuthPanes = {login:'loginFormBox',signup:'signupFormBox',forgot:'dmForgotPane',invite:'dmInviteAcceptPane',checkEmail:'dmCheckEmailPane',verifyLink:'dmVerifyLinkPane',verified:'dmVerifiedPane',resetDone:'dmResetDonePane'};
let dmLoginInProgress=false;
function dmLoginIdentifierValid() {
  const value=dmAuthEl('loginUser').value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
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
  document.documentElement.removeAttribute('data-dm-resuming');
  document.documentElement.removeAttribute('data-dm-auth-loading');
  for(const [key,id] of Object.entries(dmAuthPanes)) dmAuthEl(id).hidden=key!==name;
  for(const id of ['loginError','signupError','fp_error1','fp_error2','dmInviteError','dmCheckEmailMessage','dmVerifyLinkError','dmVerifiedError'])dmAuthMessage(id);
  for(const id of ['loginPass','su_pass','su_pass2','fp_newpass','fp_confirmpass','dmInvitePassword','dmInviteConfirm']) {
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
// Assigned by the authenticated backend adapter. Fail closed if it is unavailable.
async function doLogin(){dmAuthMessage('loginError','Backend unavailable.');}
async function doSignup(){dmAuthMessage('signupError','Backend unavailable.');}
function doLogout(){}
function openForgotPassword(){
 const login=dmAuthValue('loginUser');dmShowAuthPane('forgot');
 dmAuthEl('forgotStep1').hidden=false;dmAuthEl('forgotStep2').hidden=true;
 dmAuthEl('fp_username').value=login;
}
async function forgotStep1(){dmAuthMessage('fp_error1','Backend unavailable.');}
async function forgotStep2(){dmAuthMessage('fp_error2','Backend unavailable.');}
function dmStartSocial(){dmAuthMessage('loginError','Backend unavailable.');}

// 5. Events and session restoration
function dmBindAuth(){
  const handlers={dmLoginForm:doLogin,dmSignupForm:doSignup,dmRecoveryForm:forgotStep1,dmResetForm:forgotStep2};
  for(const [id,handler] of Object.entries(handlers))dmAuthEl(id).addEventListener('submit',e=>{e.preventDefault();handler();});
  document.querySelectorAll('[data-auth-view]').forEach(button=>button.addEventListener('click',e=>{if(button.tagName==='A')return;e.preventDefault();if(window.dmAuthNavigate)void window.dmAuthNavigate(button.dataset.authView);else button.dataset.authView==='forgot'?openForgotPassword():dmShowAuthPane(button.dataset.authView);}));
  document.querySelectorAll('[data-provider]').forEach(button=>button.addEventListener('click',()=>dmStartSocial(button.dataset.provider)));
  document.querySelectorAll('[data-password]').forEach(button=>button.addEventListener('click',()=>{
    const input=dmAuthEl(button.dataset.password), visible=input.type==='password';
    input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Hide password':'Show password');button.querySelector('i').className=visible?'bi bi-eye-slash':'bi bi-eye';
  }));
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
// Cloud adapter binds authentication and restores the verified session.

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
  document.getElementById('u_name').value = '';document.getElementById('u_lastname').value='';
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
  const [first,last]=dmSplitPersonName(u.name);document.getElementById('u_name').value=first;document.getElementById('u_lastname').value=last;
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

// Load the workbook parser only for an actual Excel import/export.
let dmExcelPromise=null;
window.dmLoadExcel=()=>{
 if(window.ExcelJS)return Promise.resolve();
 if(!dmExcelPromise)dmExcelPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=new URL('assets/vendor/exceljs.min.js',document.baseURI).href;
   script.onload=()=>resolve();script.onerror=()=>{dmExcelPromise=null;script.remove();reject(new Error('Unable to load the Excel reader. Try again.'));};
   document.head.append(script);
 });
 return dmExcelPromise;
};
