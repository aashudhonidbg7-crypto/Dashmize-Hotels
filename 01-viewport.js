function dmCompactViewportWidth(){return document.documentElement.clientWidth||window.innerWidth;}
function dmCompactViewportHeight(){return window.innerHeight||document.documentElement.clientHeight;}
function dmCompactAnchorRect(el){return el.getBoundingClientRect();}
function dmCompactLayout(){
 document.documentElement.style.setProperty('--dm-viewport-height',dmCompactViewportHeight()+'px');
}
window.addEventListener('resize',dmCompactLayout,{passive:true});
window.addEventListener('DOMContentLoaded',dmCompactLayout,{once:true});
dmCompactLayout();
