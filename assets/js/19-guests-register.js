/* V12 — Guest module: directory, validation, register and shared booking workflow. */
const guestStates = 'Andaman and Nicobar Islands|Andhra Pradesh|Arunachal Pradesh|Assam|Bihar|Chandigarh|Chhattisgarh|Dadra and Nagar Haveli and Daman and Diu|Delhi|Goa|Gujarat|Haryana|Himachal Pradesh|Jammu and Kashmir|Jharkhand|Karnataka|Kerala|Ladakh|Lakshadweep|Madhya Pradesh|Maharashtra|Manipur|Meghalaya|Mizoram|Nagaland|Odisha|Puducherry|Punjab|Rajasthan|Sikkim|Tamil Nadu|Telangana|Tripura|Uttar Pradesh|Uttarakhand|West Bengal'.split('|').sort((a,b)=>a.localeCompare(b));
for(const id of ['g_state']) for(const state of guestStates) byId(id).add(new Option(state,state));
// The local postal directory is loaded once and shared by the guest forms.
window.dashmizeDistrictDirectory = window.dashmizeDistrictDirectory || {};
// Use standard select controls, dependent on state and district. Existing entered
// locations remain selectable when missing from the postal directory.
const stateInput=byId('g_state'),cityInput=byId('g_city'),districtInput=byId('g_district');

const guestLocationSelect=(input,label)=>{const select=document.createElement('select');select.className='form-select';select.setAttribute('aria-label',label);input.removeAttribute('list');input.placeholder='Enter '+label.toLowerCase();input.hidden=true;select.id=input.id+'_select';input.before(select);return select;};
const districtSelect=guestLocationSelect(districtInput,'District'),citySelect=guestLocationSelect(cityInput,'City');
function guestLocationFill(select,input,options,value=''){
 const list=[...new Set(options.map(x=>String(x||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 if(value&&!list.includes(value))list.push(value);
 select.replaceChildren(new Option('Select '+select.getAttribute('aria-label').toLowerCase(),''),...list.map(x=>new Option(x,x)));
 select.value=value||'';input.value=value||'';input.hidden=true;
}
function guestCities(value=''){
 const state=stateInput.value,district=districtInput.value,existing=(DB.guests||[]).filter(g=>g.state===state&&district&&g.district===district).map(g=>g.city);
 const directory=window.dashmizeCityDirectory?.[state]?.[district]||[];
 guestLocationFill(citySelect,cityInput,[...existing,...directory],value);
}
function guestDistricts(value='',city=''){
 resetGuestPin();
 const state=stateInput.value,existing=(DB.guests||[]).filter(g=>g.state===state).map(g=>g.district),directory=window.dashmizeDistrictDirectory[state]||[];
 guestLocationFill(districtSelect,districtInput,[...existing,...directory],value);guestCities(city);
}
districtSelect.onchange=()=>{resetGuestPin();districtInput.value=districtSelect.value;guestCities();};
citySelect.onchange=()=>{cityInput.value=citySelect.value;};
stateInput.onchange=()=>guestDistricts();
const guestPinSearch=document.createElement('input'),guestPinList=document.createElement('select');
guestPinSearch.className='form-control form-control-sm mt-2';
guestPinSearch.placeholder='Find locality by PIN code';
guestPinSearch.setAttribute('aria-label',guestPinSearch.placeholder);
guestPinSearch.inputMode='numeric';guestPinSearch.maxLength=6;
guestPinList.className='form-select form-select-sm mt-2';guestPinList.hidden=true;
guestPinList.setAttribute('aria-label','Matching localities');
cityInput.after(guestPinSearch,guestPinList);
let guestPinDirectory;
function resetGuestPin(){guestPinSearch.value='';guestPinList.hidden=true;guestPinList.replaceChildren();}
guestPinSearch.oninput=async()=>{
 const pin=guestPinSearch.value.trim();guestPinList.hidden=true;
 if(!/^[0-9]{6}$/.test(pin))return;
 try{
  guestPinDirectory??=await fetch('/assets/india-pins.json').then(r=>r.json());
  if(guestPinSearch.value.trim()!==pin)return;
  guestPinList.replaceChildren(new Option('Choose locality',''));
  for(const [key,places] of Object.entries(guestPinDirectory[pin]||{})){
   const [state,district]=key.split('|');
   for(const city of new Set(places))guestPinList.append(new Option([city,district,state].join(' · '),JSON.stringify([state,district,city])));
  }
  if(guestPinList.length===1)guestPinList.options[0].text='No match for this PIN code';
 }catch{guestPinList.replaceChildren(new Option('Directory unavailable. Retry PIN lookup.',''));}
 if(guestPinSearch.value.trim()===pin)guestPinList.hidden=false;
};
guestPinList.onchange=()=>{
 if(!guestPinList.value)return;
 const [state,district,city]=JSON.parse(guestPinList.value);
 stateInput.value=state;guestDistricts(district,city);
};

citySelect.setAttribute('aria-label','City / locality');
async function loadGuestPlaces(){
 try{
  const res=await fetch('/assets/india-locations.json?v=2');
  if(!res.ok)throw Error();
  const places=await res.json();
  window.dashmizeCityDirectory=places;
  window.dashmizeDistrictDirectory=Object.fromEntries(Object.entries(places).map(([state,items])=>[state,Object.keys(items)]));
  guestLocationFill(districtSelect,districtInput,window.dashmizeDistrictDirectory[stateInput.value]||[],districtInput.value);
  guestCities(cityInput.value);
 }catch{districtSelect.title='Location directory unavailable. Reload to retry.';}
}
void loadGuestPlaces();
const guestCreateBase=openCreateGuestModal,guestEditBase=openEditGuestModal,guestPlaceholderBase=updateIdPlaceholder;
openCreateGuestModal=function(){guestCreateBase();guestDistricts();};
openEditGuestModal=function(id){guestEditBase(id);const g=DB.guests.find(g=>g.id===id);guestDistricts(g?.district||'',g?.city||'');};
updateIdPlaceholder=function(){guestPlaceholderBase();const el=byId('g_idnum'),type=byId('g_idtype').value;el.maxLength=({'Aadhaar':12,'PAN':10,'Passport':8,'Driving License':16})[type]||16;el.inputMode=type==='Aadhaar'?'numeric':'text';};
byId('g_idnum').addEventListener('input',e=>{const el=e.target;el.value=el.value.toUpperCase().replace(byId('g_idtype').value==='Aadhaar'?/[^0-9]/g:/[^A-Z0-9]/g,'').slice(0,el.maxLength);});
let guestPage=0;function guestReset(){guestPage=0;renderGuests();}function guestClear(){byId('guestSearch').value='';Object.values(guestFilters).forEach(set=>set.clear());guestCloseFilter();guestReset();}
function guestCloseMenu(){document.querySelector('.guest-action-menu')?.remove();}
function guestMenu(button,id){guestCloseMenu();const menu=document.createElement('div');menu.className='guest-action-menu';for(const [label,allowed,fn] of [['Edit',can('guests','edit'),()=>openEditGuestModal(id)],['Delete',can('guests','delete'),()=>deleteGuest(id)],['View document',guestDemoDocs.has(DB_KEY+':'+id),()=>guestViewDoc(id)]]){if(!allowed)continue;const b=document.createElement('button');b.textContent=label;if(label==='Delete')b.className='text-danger';b.onclick=()=>{guestCloseMenu();fn();};menu.append(b);}document.body.append(menu);const r=dmCompactAnchorRect(button);menu.style.left=Math.max(8,Math.min(r.right+5,dmCompactViewportWidth()-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(r.top,dmCompactViewportHeight()-menu.offsetHeight-8))+'px';}
document.addEventListener('click',e=>{if(!e.target.closest('.guest-action-menu,.guest-action-trigger'))guestCloseMenu();});document.addEventListener('scroll',guestCloseMenu,true);document.addEventListener('keydown',e=>{if(e.key==='Escape')guestCloseMenu();});
const guestDemoDocs=new Map();
function guestViewDoc(id){const file=guestDemoDocs.get(DB_KEY+':'+id);if(!file)return;const url=URL.createObjectURL(file);window.open(url,'_blank','noopener');setTimeout(()=>URL.revokeObjectURL(url),60000);}
const guestSaveBase=saveGuest;
saveGuest=function(){const file=byId('guestDocument').files[0];if(file&&(file.size>2*1024*1024||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)))return showToast('Use a JPG, PNG, WEBP or PDF under 2 MB.',true);const edit=Number(byId('g_edit_id').value),before=DB.guests.length;guestSaveBase();if(file&&(DB.guests.length>before||(edit&&!byId('guestModal').classList.contains('show')))){const g=DB.guests.find(x=>x.id===edit)||DB.guests.at(-1);const key=DB_KEY+':'+g.id;const prior=guestDemoDocs.get(key);if(prior){const list=bookingGuestDocs.get(key)||[];if(!list.includes(prior))list.push(prior);bookingGuestDocs.set(key,list);}guestDemoDocs.set(key,file);renderGuests();}};
renderGuests=function(){guestCloseMenu();guestUpdateFilterIndicators();const q=byId('guestSearch').value.trim().toLowerCase();const list=DB.guests.filter(g=>!g.archived).filter(g=>(!q||[g.name,g.mobile,g.city,g.district,g.state,g.gstin,String(g.idNum||'').slice(-4)].some(v=>String(v||'').toLowerCase().includes(q)))&&guestMatchesFilters(g));const size=Number(byId('guestPageSize').value);guestPage=Math.max(0,Math.min(guestPage,Math.ceil(list.length/size)-1));const start=guestPage*size;byId('guestTableBody').innerHTML=list.slice(start,start+size).map(g=>`<tr><td><button class="guest-name-link" onclick="guestOpenDetails(${Number(g.id)})">${safeText(g.name)}</button></td><td>${safeText(g.mobile)}</td><td>${safeText([g.city,g.district,g.state].filter(Boolean).join(', '))}</td><td>${safeText(g.idType)} · •••• ${safeText(String(g.idNum||'').slice(-4))}</td><td>${safeText(g.gstin||'Unregistered')}</td><td>${safeText(g.creator_label||'Unknown')}</td><td>${dmCreated(g.createdAt)}</td><td><button class="btn btn-sm btn-light guest-action-trigger" aria-label="Guest actions" onclick="guestMenu(this,${Number(g.id)})">⋮</button></td></tr>`).join('')||'<tr><td colspan="7" class="text-center text-muted py-4">No matching guests</td></tr>';byId('guestRange').textContent=list.length+' records';byId('guestPrev').disabled=guestPage===0;byId('guestNext').disabled=start+size>=list.length;};

// V13 — Column filters: independent multi-select state and viewport-positioned popovers.
const guestFilters = {name:new Set(),creator:new Set()};
const guestFilterValue = {creator:g=>g.creator_label||'Unknown',name:g=>g.name||'Not specified'};
function guestMatchesFilters(g) {
    return Object.keys(guestFilters).every(key=>!guestFilters[key].size||guestFilters[key].has(guestFilterValue[key](g)));
}
function guestUpdateFilterIndicators() {
    document.querySelectorAll('.guest-filter-trigger').forEach(b=>{const active=guestFilters[b.dataset.filter].size>0;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    byId('guestClearFilters').hidden=!byId('guestSearch').value.trim()&&!Object.values(guestFilters).some(set=>set.size);
    const clear=document.querySelector('.guest-filter-popup .guest-filter-clear');if(clear)clear.hidden=!guestFilters[clear.closest('.guest-filter-popup').dataset.filter].size;
}
function guestCloseFilter(){document.querySelector('.guest-filter-popup')?.remove();}
function guestOpenFilter(button) {
    const key=button.dataset.filter, existing=document.querySelector('.guest-filter-popup');
    if(existing?.dataset.filter===key){guestCloseFilter();return;}
    guestCloseFilter();guestCloseMenu();
    const popup=document.createElement('div');popup.className='guest-filter-popup';popup.dataset.filter=key;
    const search=document.createElement('input');search.className='form-control';search.placeholder='Search…';search.setAttribute('aria-label','Search filter options');
    const options=document.createElement('div');options.className='guest-filter-options';
    const values=[...new Set([...DB.guests.map(guestFilterValue[key]),...guestFilters[key]])].sort((a,b)=>a.localeCompare(b));
    function draw(){options.replaceChildren();for(const value of values.filter(v=>v.toLowerCase().includes(search.value.toLowerCase()))){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=guestFilters[key].has(value);check.onchange=()=>{if(check.checked)guestFilters[key].add(value);else guestFilters[key].delete(value);guestReset();};label.append(check,document.createTextNode(value));options.append(label);}if(!options.children.length)options.textContent='No matching options';}
    search.oninput=draw;const footer=document.createElement('div');footer.className='guest-filter-footer';const clear=document.createElement('button');clear.type='button';clear.className='guest-filter-clear';clear.hidden=!guestFilters[key].size;clear.textContent='Clear';clear.onclick=()=>{guestFilters[key].clear();draw();guestReset();};const done=document.createElement('button');done.type='button';done.textContent='Done';done.onclick=guestCloseFilter;footer.append(clear,done);popup.append(search,options,footer);document.body.append(popup);draw();const r=dmCompactAnchorRect(button);popup.style.left=Math.max(8,Math.min(r.right-popup.offsetWidth,dmCompactViewportWidth()-popup.offsetWidth-8))+'px';popup.style.top=Math.max(8,Math.min(r.bottom+6,dmCompactViewportHeight()-popup.offsetHeight-8))+'px';search.focus();
}
document.addEventListener('click',e=>{if(!e.target.closest('.guest-filter-popup,.guest-filter-trigger'))guestCloseFilter();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')guestCloseFilter();});
window.addEventListener('resize',guestCloseFilter);
document.addEventListener('scroll',e=>{if(!e.target.closest?.('.guest-filter-popup'))guestCloseFilter();},true);

if(currentUser)renderGuests();
