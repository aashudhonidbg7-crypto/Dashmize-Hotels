/* Dashmize document intake: one modal, immediate transfer, acknowledged results.
   File imports and attachments retain their existing explicit record-save steps. */
(()=>{
'use strict';
const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;};
const typeOf=f=>f.type||(/\.pdf$/i.test(f.name)?'application/pdf':/\.png$/i.test(f.name)?'image/png':/\.webp$/i.test(f.name)?'image/webp':'image/jpeg');
const normalize=f=>f.type?f:new File([f],f.name,{type:typeOf(f)});
const valid=f=>erpValidDocument(f)&&f.name.length<=255;
async function runBatch(files,options){
 const result={uploaded:0,duplicates:0,failed:[],unconfirmed:[],processed:0};
 for(const file of files){
  if(!options.active()){result.failed.push({name:file.name,reason:'Workspace changed; file not sent.'});}
  else if(!valid(file)){result.failed.push({name:file.name,reason:'Unsupported file, invalid name or file exceeds 10 MB.'});}
  else{
   const id=crypto.randomUUID();
   try{await options.put(id,normalize(file));if(!options.active())throw Error('Workspace changed');const registered=await options.register(id,file,typeOf(file));if(registered?.duplicate){result.duplicates++;await options.removeDuplicate?.(id).catch(()=>{});}else result.uploaded++;}
   catch(e){
    // A timed-out registration might already have committed. Resolve by ID before
    // counting failure; do not issue a second registration or delete the object.
    let registered;
    try{if(options.active())registered=await options.exists(id);}catch{}
    if(registered===true)result.uploaded++;
    else if(registered===false&&e?.code&&/^(P0001|22023|23514|42501|23505)$/.test(e.code))result.failed.push({name:file.name,reason:'Server rejected the upload.'});
    else result.unconfirmed.push({name:file.name,reason:'Check upload history before trying again.'});
   }
  }
  result.processed++;options.progress(result,files.length);
 }
 return result;
}
window.dmRunUploadBatch=runBatch;
function configureZone(input,zone,onFiles,canStart=()=>true){
 input.dataset.dmUploadManaged='1';input.classList.add('dm-native-file');zone.classList.add('dm-browse-zone');
 const strong=zone.querySelector('strong');if(strong)strong.textContent='Drag your documents here';
 const browse=make('span','dm-browse-action','or browse files →');if(strong)strong.after(browse);else zone.append(browse);
 zone.setAttribute('aria-label','Drag documents here or browse files');
 zone.addEventListener('click',event=>{if(!canStart()){event.preventDefault();showToast('Select an occupied room or restaurant table first.',true);return;}if(zone.tagName!=='LABEL'&&event.target!==input)input.click();});
 input.removeAttribute('onchange');input.onchange=()=>{const files=[...input.files];input.value='';if(files.length)void onFiles(files);};
 zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('dm-dragging');});
 zone.addEventListener('dragleave',()=>zone.classList.remove('dm-dragging'));
 zone.addEventListener('drop',e=>{e.preventDefault();e.stopImmediatePropagation();zone.classList.remove('dm-dragging');if(e.dataTransfer?.files.length)void onFiles([...e.dataTransfer.files]);});
}
window.dmMountDocumentUpload=function(o){
 const input=o.input,zone=o.zone,original=o.original,body=document.getElementById('v2Body'),modal=document.getElementById('v2Modal'),title=document.getElementById('v2Title');
 if(!input||!zone||!original||!body||!modal)return;
 let busy=false,screen=null,originalTitle='',savedHidden=false;original.classList.add('dm-upload-original');modal.classList.add('dm-compact-upload-active');
 const canStart=()=>!busy&&(!o.canStart||o.canStart());
 const guard=e=>{if(busy)e.preventDefault();};
 modal.addEventListener('hide.bs.modal',guard);
 modal.addEventListener('hidden.bs.modal',()=>{modal.removeEventListener('hide.bs.modal',guard);modal.classList.remove('dm-compact-upload-active');},{once:true});
 function restore(){screen?.remove();screen=null;original.hidden=savedHidden;title.textContent=originalTitle;input.value='';}
 async function start(files){
  if(busy||screen||!files.length)return;
  if(!canStart())return showToast('Select an occupied room or restaurant table first.',true);
  if(files.length>o.limit)return showToast('Select up to '+o.limit+' documents at a time.',true);
  const hotel=o.hotel(),context=o.context?.();if(!hotel)return;
  busy=true;o.setBusy?.(true);savedHidden=original.hidden;originalTitle=title.textContent;original.hidden=true;
  title.textContent='Uploading documents…';modal.classList.add('dm-compact-upload-active');body.scrollTop=0;
  screen=make('section','dm-upload-result is-transferring');screen.setAttribute('aria-live','polite');
  const card=make('div','dm-upload-result-card'),illustration=make('div','dm-upload-visual');
  illustration.innerHTML='<i class="bi bi-file-earmark-text dm-upload-source" aria-hidden="true"></i><span class="dm-upload-dots" aria-hidden="true">· · ·</span><i class="bi bi-cloud-arrow-up dm-upload-destination" aria-hidden="true"></i>';
  const footer=make('div','dm-upload-counts'),count=make('div','dm-upload-count'),failed=make('span','dm-upload-failed'),percent=make('span','dm-upload-percent'),track=make('progress','dm-upload-track');
  track.max=files.length;track.value=0;track.setAttribute('aria-label','Documents processed');footer.append(count,failed,percent);card.append(illustration,footer,track);screen.append(card);body.append(screen);
  const paint=(r,total)=>{count.replaceChildren(make('strong','',r.uploaded),make('span','',' / '+total+' documents uploaded'));failed.textContent=(r.duplicates?r.duplicates+' already uploaded · ':'')+r.failed.length+' failed'+(r.unconfirmed.length?' · '+r.unconfirmed.length+' unconfirmed':'');percent.textContent=Math.floor(r.processed*100/total)+'%';track.value=r.processed;};
  paint({uploaded:0,duplicates:0,failed:[],unconfirmed:[],processed:0},files.length);
  let result={uploaded:0,duplicates:0,failed:[],unconfirmed:[],processed:0};
  try{
   result=await runBatch(files,{active:()=>o.hotel()===hotel,put:o.put,register:(id,f,type)=>o.register(hotel,context,id,f,type),exists:id=>o.exists(hotel,id),removeDuplicate:o.removeDuplicate,progress:paint});
   if(o.hotel()===hotel)try{await o.refresh?.(hotel);}catch{screen.append(make('p','dm-upload-note','Upload completed. Refresh the register to see updated entries.'));}
  }catch{result.unconfirmed.push({name:'Upload session',reason:'Check upload history before trying again.'});}finally{busy=false;o.setBusy?.(false);}
  if(!screen?.isConnected)return;
  const clean=result.uploaded+result.duplicates===files.length;
  screen.classList.remove('is-transferring');
  title.textContent=clean?(result.duplicates?'Documents checked':result.uploaded+' Upload'+(result.uploaded===1?'':'s')+' Successful'):result.uploaded?'Upload completed with issues':'No uploads confirmed';
  illustration.querySelector('.dm-upload-destination').className='bi '+(clean?'bi-check-circle-fill':'bi-exclamation-circle')+' dm-upload-destination '+(clean?'dm-upload-complete':'dm-upload-warning');
  screen.append(make('p','dm-upload-ack',clean?(result.duplicates?'New documents saved; duplicate files already exist in the shared register.':'All documents saved. Open Needs Review to verify the documents.'):result.uploaded?'Confirmed documents are available in the register. Check the remaining items below.':'No document was confirmed. Check upload history before retrying.'));
  if(result.failed.length||result.unconfirmed.length){const list=make('ul','dm-upload-errors');for(const x of [...result.failed,...result.unconfirmed])list.append(make('li','',x.name+' — '+x.reason));screen.append(list);}
  const actions=make('div','dm-upload-actions'),more=make('button','btn btn-outline-secondary','Upload More'),done=make('button','btn btn-primary','Done');
  more.type=done.type='button';more.disabled=o.hotel()!==hotel;more.onclick=()=>{restore();input.focus();};done.onclick=()=>{restore();o.done?.(result,hotel);};
  actions.append(more,done);screen.append(actions);done.focus();
 }
 configureZone(input,zone,start,canStart);
 return start;
};
// Attachments and import previews: consistent accessible browse/drop control.
// Their normal onchange handlers and record-save requirements stay intact.
function decorate(input){
 if(input.dataset.dmUploadManaged||input.dataset.dmBound||input.hidden||input.style.display==='none'||input.closest('[hidden]')&&input.id.startsWith('rc-file-'))return;
 const label=make('div','dm-inline-file-zone');label.dataset.dmFileZone='1';const button=make('button','dm-inline-file-browse','Browse files'),name=make('span','dm-inline-file-name','or drag files here');button.type='button';button.innerHTML='<i class="bi bi-cloud-arrow-up" aria-hidden="true"></i> Browse files';
 input.dataset.dmUploadManaged='1';input.classList.add('dm-native-file');
 // Keep the input in its existing form/label for existing selectors and resets.
 input.after(label);label.append(button,name);
 label.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(!input.disabled)input.click();});
 const draw=()=>{name.textContent=input.files.length?(input.files.length===1?input.files[0].name:input.files.length+' files selected'):'or drag files here';};
 input.addEventListener('change',draw);input.form?.addEventListener('reset',()=>queueMicrotask(draw));
 label.addEventListener('dragover',e=>{e.preventDefault();label.classList.add('dm-dragging');});
 label.addEventListener('dragleave',()=>label.classList.remove('dm-dragging'));
 label.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();label.classList.remove('dm-dragging');if(input.disabled||!e.dataTransfer?.files.length)return;const files=e.dataTransfer.files;if(!input.multiple&&files.length>1)return showToast('Select one file.',true);input.files=files;input.dispatchEvent(new Event('change',{bubbles:true}));});
}
const scan=root=>{if(root.nodeType!==1)return;if(root.matches('input[type=file]'))decorate(root);root.querySelectorAll('input[type=file]').forEach(decorate);};
if(typeof document!=='undefined'&&document.body){scan(document.body);new MutationObserver(records=>{for(const r of records)for(const el of r.addedNodes)scan(el);}).observe(document.body,{childList:true,subtree:true});}
})();
