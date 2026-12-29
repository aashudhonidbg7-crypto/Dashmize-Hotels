/* Minimal local-only document preview. PDF bytes remain in this browser. */
(()=>{
'use strict';
const viewers=new WeakMap();
let modulePromise;
const make=(tag,cls)=>{const el=document.createElement(tag);el.className=cls||'';return el;};
window.dmViewDocument=async(container,blob,name='Document')=>{
 if(!container?.isConnected||!blob)return;
 viewers.get(container)?.();let stopped=false,pdf=null,url=null,observer=null,renderVersion=0;
 const tasks=new Set(),remove=()=>{stopped=true;observer?.disconnect();for(const t of tasks)t.cancel();tasks.clear();if(pdf)void pdf.destroy().catch(()=>{});if(url)URL.revokeObjectURL(url);};
 viewers.set(container,remove);container.replaceChildren();
 const toolbar=make('div','dm-minimal-preview-toolbar'),viewport=make('div','dm-minimal-preview-viewport');
 toolbar.setAttribute('role','toolbar');toolbar.setAttribute('aria-label','Document preview');
 const buttons=[['dash-lg','Zoom out'],['plus-lg','Zoom in'],['arrow-clockwise','Rotate']];
 for(const [icon,title] of buttons){const b=make('button','btn btn-sm');b.type='button';b.setAttribute('aria-label',title);b.title=title;b.innerHTML='<i class="bi bi-'+icon+'" aria-hidden="true"></i>';toolbar.append(b);}
 container.append(toolbar,viewport);
 let zoom=1,rotation=0,img;
 const watching=new MutationObserver(()=>{if(!container.isConnected||!toolbar.isConnected){watching.disconnect();remove();}});
 watching.observe(document.body,{subtree:true,childList:true});
 const repaintImage=()=>{if(!img)return;const naturalW=img.naturalWidth||1,naturalH=img.naturalHeight||1,swap=rotation%180!==0,fit=Math.min(1,Math.max(100,viewport.clientWidth-24)/(swap?naturalH:naturalW)),width=naturalW*fit*zoom,height=naturalH*fit*zoom;const wrap=img.parentElement;wrap.style.width=(swap?height:width)+'px';wrap.style.height=(swap?width:height)+'px';img.style.width=width+'px';img.style.height=height+'px';img.style.transform='translate(-50%,-50%) rotate('+rotation+'deg)';};
 async function drawPdf(){
  const token=++renderVersion;observer?.disconnect();for(const t of tasks)t.cancel();tasks.clear();viewport.replaceChildren();
  const placeholders=[];
  // Render only pages close to the viewport; every page is accessible by scrolling.
  for(let i=1;i<=pdf.numPages;i++){const shell=make('div','dm-pdf-page');shell.dataset.page=String(i);shell.setAttribute('aria-label','Page '+i);shell.style.minHeight='260px';viewport.append(shell);placeholders.push(shell);}
  const draw=async shell=>{if(stopped||token!==renderVersion||shell.dataset.rendering)return;shell.dataset.rendering='1';try{
   const page=await pdf.getPage(Number(shell.dataset.page));if(stopped||token!==renderVersion)return;
   const angle=(page.rotate+rotation)%360,base=page.getViewport({scale:1,rotation:angle}),scale=Math.min(1.4,Math.max(100,viewport.clientWidth-24)/base.width)*zoom,view=page.getViewport({scale,rotation:angle}),ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(7000000/(view.width*view.height)));
   const canvas=make('canvas','dm-pdf-canvas');canvas.width=Math.ceil(view.width*ratio);canvas.height=Math.ceil(view.height*ratio);canvas.style.width=Math.ceil(view.width)+'px';canvas.style.height=Math.ceil(view.height)+'px';shell.style.minHeight='0';shell.replaceChildren(canvas);
   const task=page.render({canvasContext:canvas.getContext('2d'),viewport:view,transform:ratio===1?undefined:[ratio,0,0,ratio,0,0]});tasks.add(task);try{await task.promise;}finally{tasks.delete(task);}
  }catch(e){if(!stopped&&token===renderVersion&&e?.name!=='RenderingCancelledException')shell.textContent='Page could not be displayed.';}};
  if('IntersectionObserver' in window){observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){observer.unobserve(entry.target);void draw(entry.target);}}},{root:viewport,rootMargin:'400px'});placeholders.forEach(p=>observer.observe(p));}
  else for(const shell of placeholders){if(stopped||token!==renderVersion)break;await draw(shell);}
 }
 function repaint(){if(pdf)void drawPdf();else repaintImage();}
 toolbar.children[0].onclick=()=>{zoom=Math.max(.5,zoom-.2);repaint();};toolbar.children[1].onclick=()=>{zoom=Math.min(3,zoom+.2);repaint();};toolbar.children[2].onclick=()=>{rotation=(rotation+90)%360;repaint();};
 try{
  if(blob.type==='application/pdf'||/\.pdf$/i.test(name)){
   viewport.textContent='Loading document…';
   modulePromise??=import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
   const lib=await modulePromise;lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
   if(stopped)return;pdf=await lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false}).promise;if(stopped){await pdf.destroy();return;}await drawPdf();
  }else{url=URL.createObjectURL(blob);const wrap=make('div','dm-preview-image-wrap');img=make('img','dm-minimal-image');img.alt=name;img.onload=repaintImage;img.onerror=()=>{viewport.textContent='Document preview unavailable.';};img.src=url;wrap.append(img);viewport.append(wrap);}
 }catch{if(!stopped){viewport.textContent='Document preview unavailable. Use the document download action to open the original.';modulePromise=null;}}
};
})();
