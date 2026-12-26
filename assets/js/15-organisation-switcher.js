/* Organisation switcher — local preview only; server-side authorisation is required for production. */
const dmRegistryKey = 'dm_org_registry_v1';
function dmRegistry() {
    let entries = JSON.parse(localStorage.getItem(dmRegistryKey) || '[]');
    if (!entries.some(e => e.key === DB_KEY)) entries.push({key:DB_KEY,name:DB.settings.legalName || 'Your Hotel'});
    const active = entries.find(e => e.key === DB_KEY);
    active.name = DB.settings.legalName || 'Your Hotel';
    localStorage.setItem(dmRegistryKey, JSON.stringify(entries));
    return entries;
}
function dmOwner() { return dmUserIsActive(currentUser)&&currentUser.role==='Owner'; }
function dmToggleOrg(force) {
    const panel = document.getElementById('dmOrgPanel');
    panel.hidden = force === undefined ? !panel.hidden : !force;
    document.getElementById('dmOrgButton').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) { dmRenderOrgs(); }
}
function dmRenderOrgs() {
    const list = document.getElementById('dmOrgList');
    list.replaceChildren();
    document.getElementById('dmAddOrg').hidden = !dmOwner();
    for (const org of dmRegistry().filter(o => dmOwner() || o.key === DB_KEY)) {
        const row = document.createElement('div'); row.className='dm-org-row'+(org.key===DB_KEY?' active':'');
        const select = document.createElement('button'); select.className='dm-org-select';
        const icon = document.createElement('i'); icon.className=org.key===DB_KEY?'bi bi-check-circle-fill text-primary':'bi bi-building';
        const name = document.createElement('span'); name.textContent=org.name;
        select.append(icon,name); select.onclick=()=>dmSwitchOrg(org.key); row.append(select);
        if (dmOwner()) {
            const more=document.createElement('button'); more.className='dm-org-actions'; more.setAttribute('aria-label','Organisation actions'); more.textContent='⋮';
            const actions=document.createElement('div'); actions.className='dm-org-actionbar'; actions.hidden=true; actions.style.display='none';
            const edit=document.createElement('button'); edit.textContent='Edit Name'; edit.onclick=()=>dmRenameOrg(org);
            const del=document.createElement('button'); del.textContent='Delete'; del.className='text-danger'; del.onclick=()=>dmDeleteOrg(org);
            actions.append(edit,del); more.onclick=()=>{actions.hidden=!actions.hidden;actions.style.display=actions.hidden?'none':'flex';}; row.append(more); list.append(row,actions);
        } else list.append(row);
    }
    if (!list.children.length) list.textContent='No organisations found.';
}
function dmSwitchOrg(key) {
    if (key===DB_KEY) return dmToggleOrg(false);
    if (!dmOwner() || !dmRegistry().some(o=>o.key===key)) return;
    const target=JSON.parse(localStorage.getItem(key)||'null');
    if (!target || !target.users.some(u=>u.username===currentUser.username && u.role==='Owner'&&dmUserIsActive(u))) return showToast('No access to this organisation.',true);
    saveDB(DB); localStorage.setItem('dm_active_org',key);
    dmWriteSession(target.users.find(u=>u.username===currentUser.username),key); location.reload();
}
function dmAddOrganisation() {
    if (!dmOwner()) return;
    dmToggleOrg(false);
    const dialog = document.getElementById('dmAddDialog');
    document.getElementById('dmNewOrgName').value = '';
    dialog.showModal();
    document.getElementById('dmNewOrgName').focus();
}
function dmSaveOrganisation(event) {
    event.preventDefault();
    if (!dmOwner()) return;
    const name = document.getElementById('dmNewOrgName').value;
    if (!name.trim()) return;
    const entries=dmRegistry(); if(entries.some(o=>o.name.toLowerCase()===name.trim().toLowerCase())) return showToast('Organisation already exists.',true);
    const key='dm_org_'+Date.now();
    const fresh={settings:{legalName:name.trim()},organizations:{},users:[JSON.parse(JSON.stringify(currentUser))],rooms:[],guests:[],bookings:[],invoices:[],payments:[],nextId:{room:1,guest:1,booking:1,invoice:1}};
    localStorage.setItem(key,JSON.stringify(fresh)); entries.push({key,name:name.trim()}); localStorage.setItem(dmRegistryKey,JSON.stringify(entries)); document.getElementById('dmAddDialog').close(); dmToggleOrg(true);
}
async function dmRenameOrg(org) {
    if (!dmOwner()) return;
    const name=(await dmReviewPrompt('Edit organisation name',org.name)); if (!name?.trim()) return;
    const entries=dmRegistry(); if(entries.some(o=>o.key!==org.key && o.name.toLowerCase()===name.trim().toLowerCase())) return showToast('Organisation already exists.',true);
    const data=org.key===DB_KEY?DB:JSON.parse(localStorage.getItem(org.key)||'null'); if(!data)return;
    const oldId=(data.settings.legalName||'DEFAULT_ORG').toUpperCase().replace(/\s+/g,'_');
    const newId=name.trim().toUpperCase().replace(/\s+/g,'_');
    if(oldId!==newId && data.organizations?.[oldId]) { if(data.organizations[newId]) return showToast('Name conflicts with existing records.',true); data.organizations[newId]=data.organizations[oldId]; delete data.organizations[oldId]; }
    data.settings.legalName=name.trim(); localStorage.setItem(org.key,JSON.stringify(data)); entries.find(o=>o.key===org.key).name=name.trim(); localStorage.setItem(dmRegistryKey,JSON.stringify(entries)); if(org.key===DB_KEY)applyHotelName(); dmRenderOrgs();
}
async function dmDeleteOrg(org) {
    if(!dmOwner())return;
    if(org.key===DB_KEY)return showToast('Switch to another organisation before deleting this one.',true);
    if(!(await dmReviewConfirm('Delete '+org.name+' and its records? This cannot be undone.')))return;
    localStorage.removeItem(org.key); localStorage.setItem(dmRegistryKey,JSON.stringify(dmRegistry().filter(o=>o.key!==org.key))); dmRenderOrgs();
}
document.addEventListener('click',e=>{if(!e.target.closest('.dm-org-wrap'))dmToggleOrg(false);});
document.addEventListener('keydown',e=>{if(!currentUser)return; if((e.ctrlKey||e.altKey)&&e.key.toLowerCase()==='h'){e.preventDefault();dmToggleOrg();} if(e.key==='Escape')dmToggleOrg(false);});
