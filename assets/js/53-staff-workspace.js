/* Staff use the existing Dashmize workspace shell. No owner snapshot is loaded. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const prior=showPage;
let staff=null;
const names={dashboard:'Dashboard',rooms:'Rooms',guests:'Guests',bookings:'Bookings',fnb:'Food & Beverage',billing:'Billing',expenses:'Expenses',inventory:'Inventory',procurement:'Procurement',reconciliation:'Reconciliation',gstReconciliation:'Reconciliation',reports:'Reports',paymentManagement:'Payments'};
function permits(key){return !!staff&&(staff.hotel.permissions?.[key]||[]).includes('view');}
function resolve(page){if(page==='reconciliation'&&!permits('reconciliation')&&permits('gstReconciliation'))return 'gstReconciliation';return page;}
function show(page){
 if(!staff)return prior(page);const mod=resolve(page);if(!permits(mod))return;
 const host=$('dmStaffPage');document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));for(const link of document.querySelectorAll('.sidebar .nav-link'))link.classList.toggle('active',link.dataset.page===page);host.classList.add('active');host.dataset.dmStaffModule=mod;host.replaceChildren();
 if(!['fnb','expenses','inventory','procurement','reconciliation','gstReconciliation','reports'].includes(mod)){const title=document.createElement('h4');title.textContent=names[mod];title.className='mb-3';host.append(title);}
 window.dmCoreStaffPanel(host,staff.hotel,staff.rpc,()=>{},staff.logout,mod);
 sessionStorage.setItem('dm_staff_page:'+staff.hotel.id,page);host.scrollTop=0;
}
showPage=show;
window.dmOpenStaffWorkspace=(hotel,profile,rpc,hotels,choose,logout,pendingInvitations,acceptInvitation)=>{
 staff={hotel,profile,rpc,logout};window.dmStaffHotelId=hotel.id;window.dmStaffUserId=profile.id;document.documentElement.removeAttribute('data-dm-staff');
 $('loginScreen').style.display='none';$('appShell').style.display='block';
 const main=document.querySelector('#appShell .main'),p=document.createElement('div');p.className='page';p.id='dmStaffPage';$('dmStaffPage')?.remove();main.append(p);
 dmRibbonName($('dmOrgName'),hotel.name,22);$('dmBell').hidden=true;$('dmNoticePanel').hidden=true;
 const fy=document.createElement('button');fy.className='dropdown-item';fy.id='dmStaffFy';fy.innerHTML='<i class="bi bi-calendar3 me-2"></i>Financial year';fy.onclick=async()=>{try{const y=dmCurrentFy(),selected=await window.dmCoreQuery('dm_financial_year',{p_hotel:hotel.id});dmvForm('Financial year',[{name:'year',label:'Your reporting financial year',value:String(selected),options:[y,y-1].map(n=>[String(n),n+'–'+String(n+1).slice(2)])}],async v=>{await window.dmCoreQuery('dm_set_financial_year',{p_hotel:hotel.id,p_year:Number(v.year)});showToast('Financial year updated successfully.');},{width:'370px'});}catch(e){window.dmSupportError(e,'Financial year');}};$('dmStaffFy')?.remove();document.querySelector('.user-dropdown-menu').append(fy);
 dmRibbonName($('userMenuName'),dmSplitPersonName(profile.name||'Member')[0],15);$('userMenuName').title=profile.name||'Member';$('udName').textContent=profile.name||'Member';$('udEmail').textContent=profile.email||'';$('userMenuAvatar').textContent=(profile.name||'Member').split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
 const nav=$('dmSidebar');
 for(const link of nav.querySelectorAll('.nav-link')){const key=link.dataset.page;link.style.display=key&&permits(resolve(key))?'':'none';}
 // Expense submodules stay accessible independently of the Expenses permission.
 $('dmExpenseSubnav').hidden=true;$('dmExpExpand').hidden=true;
 for(const [key,icon] of [['inventory','boxes'],['procurement','cart'],['paymentManagement','credit-card']])if(permits(key)){
   const link=document.createElement('div');link.className='nav-link';link.dataset.page=key;link.innerHTML='<i class="bi bi-'+icon+'"></i><span class="dm-nav-label">'+names[key]+'</span>';link.onclick=()=>show(key);nav.insertBefore(link,nav.querySelector('.sidebar-footer'));
 }
 $('dmOrgButton').onclick=()=>{const d=document.createElement('dialog');d.className='dm-add-dialog';const title=document.createElement('h5');title.textContent='Choose hotel';d.append(title);for(const item of hotels){const b=document.createElement('button');b.className='btn btn-outline-primary d-block w-100 my-2';b.textContent=item.name+' · '+item.role;b.onclick=()=>choose(item.id);d.append(b);}const close=document.createElement('button');close.className='btn btn-light mt-2';close.textContent='Close';close.onclick=()=>d.close();d.append(close);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();if(pendingInvitations)pendingInvitations().then(invites=>{if(!d.open||!invites.length)return;const label=document.createElement('small');label.textContent='Pending invitations';label.className='text-muted d-block mt-3';close.before(label);for(const inv of invites){const b=document.createElement('button');b.type='button';b.className='btn btn-outline-primary btn-sm d-block w-100 my-2';b.textContent='Join '+inv.hotel+' · '+inv.role;b.onclick=()=>{d.close();acceptInvitation(inv);};close.before(b);}}).catch(()=>{});};
 const saved=sessionStorage.getItem('dm_staff_page:'+hotel.id),first=Object.keys(names).find(permits);
 if(saved&&permits(resolve(saved)))show(saved);else if(first)show(first==='gstReconciliation'?'reconciliation':first);else {p.classList.add('active');p.textContent='No modules assigned. Contact your hotel owner.';}
};
})();
