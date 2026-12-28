/* Ribbon notification adapter — only simulated events until authenticated OTA backend is connected. */
var dmUnreadOnly=false;
function dmNoticeKey(){return 'dm_notice_v1:'+DB_KEY+':'+(currentUser?.username||'');}
function dmNotices(){return [];}
function dmNoticeSave(rows){dmNoticeRender(dmUnreadOnly);}
function dmNoticeToggle(){const p=document.getElementById('dmNoticePanel');p.hidden=!p.hidden;document.getElementById('dmBell').setAttribute('aria-expanded',String(!p.hidden));if(!p.hidden){dmToggleOrg(false);document.getElementById('dmSound').checked=localStorage.getItem('dm_sound')==='yes';dmNoticeRender(false);}}
function dmNoticeRender(unread){dmUnreadOnly=unread;const rows=dmNotices(), count=rows.filter(x=>!x.read).length,badge=document.getElementById('dmNoticeCount');badge.hidden=!count;badge.textContent=count;const list=document.getElementById('dmNoticeList');list.replaceChildren();document.querySelectorAll('.dm-notice-tabs button').forEach((b,i)=>b.classList.toggle('active',i===Number(unread)));for(const n of rows.filter(x=>!unread||!x.read)){const b=document.createElement('button');b.className='dm-notice-row'+(n.read?'':' unread');const title=document.createElement('strong');title.textContent=n.title;const details=document.createElement('small');details.textContent=n.source+' · '+new Date(n.at).toLocaleString();b.append(title,details);b.onclick=()=>{n.read=true;dmNoticeSave(rows);if(Object.hasOwn(bookingChannelLogos,n.source)){document.getElementById('dmNoticePanel').hidden=true;openChannels();}};list.append(b);}if(!list.children.length)list.textContent='No notifications yet.';}
function dmNoticeReadAll(){dmNoticeSave(dmNotices().map(n=>({...n,read:true})));}
let dmAudio;
async function dmSoundPlay(){try{dmAudio ||= new (window.AudioContext||window.webkitAudioContext)();await dmAudio.resume();[660,880].forEach((f,i)=>{const o=dmAudio.createOscillator(),g=dmAudio.createGain(),t=dmAudio.currentTime+i*.13;o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.09,t+.025);g.gain.exponentialRampToValueAtTime(.0001,t+.23);o.connect(g);g.connect(dmAudio.destination);o.start(t);o.stop(t+.24);});}catch(e){showToast('Sound unavailable in this browser.',true);}}
function dmSoundChange(){const enabled=document.getElementById('dmSound').checked;localStorage.setItem('dm_sound',enabled?'yes':'no');if(enabled)dmSoundPlay();}
document.addEventListener('click',e=>{if(!e.target.closest('#dmNoticePanel,#dmBell')){document.getElementById('dmNoticePanel').hidden=true;document.getElementById('dmBell').setAttribute('aria-expanded','false');}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){document.getElementById('dmNoticePanel').hidden=true;document.getElementById('dmBell').setAttribute('aria-expanded','false');}});
/* Local demo profile editor. Production must use Supabase Auth, not local password storage. */
function dmProfileOpen(){
  if(!currentUser)return;
  dmAuthEl('dmProfileName').value=currentUser.name;
  dmAuthEl('dmProfileMobile').value=currentUser.mobile||'';
  for(const id of ['dmProfileOld','dmProfileNew','dmProfileConfirm'])dmAuthEl(id).value='';
  dmAuthEl('dmProfileError').textContent='';
  dmAuthEl('dmProfileRecoveryCode').hidden=true;dmAuthEl('dmProfileRecoveryCode').textContent='';
  dmAuthEl('dmProfileDialog').showModal();
}
async function dmProfileRecovery(){showToast('Backend unavailable.',true);}
async function dmProfileSave(e){e.preventDefault();showToast('Backend unavailable.',true);}
