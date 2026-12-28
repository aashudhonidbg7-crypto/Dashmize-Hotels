/* Organisation switcher — local preview only; server-side authorisation is required for production. */
const dmRegistryKey = 'dm_org_registry_v1';
function dmRegistry(){return [];}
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
function dmSwitchOrg(){showToast("Backend unavailable.",true);}
function dmAddOrganisation() {
    if (!dmOwner()) return;
    dmToggleOrg(false);
    const dialog = document.getElementById('dmAddDialog');
    document.getElementById('dmNewOrgName').value = '';
    dialog.showModal();
    document.getElementById('dmNewOrgName').focus();
}
function dmSaveOrganisation(event){event.preventDefault();showToast('Backend unavailable.',true);}
async function dmRenameOrg(){showToast('Backend unavailable.',true);}
async function dmDeleteOrg(){showToast('Backend unavailable.',true);}
