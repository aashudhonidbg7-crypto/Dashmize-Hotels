const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('frontend/assets/js/58-grid-and-workflow.js','utf8');
const listeners={};
const classes=()=>{const s=new Set();return {add:(...x)=>x.forEach(v=>s.add(v)),remove:x=>s.delete(x),contains:x=>s.has(x)}};
const cell=(text,checkbox=false)=>({textContent:text,colSpan:1,classList:classes(),querySelector:()=>checkbox?{}:null,removeAttribute(attr){delete this[attr]},focus(){this.focused=true},scrollIntoView(){this.scrolled=true}});
const header={cells:[cell('',true),cell('Guest'),cell('Amount'),cell('Actions')]};
const body={rows:[]};
const table={matches:()=>true,tHead:{rows:[header]},tBodies:[body],classList:classes(),rows:[header]};
for(let r=0;r<2;r++){const row={cells:[cell('',true),cell('Test guest'),cell('₹250.00'),cell('')]};row.cells.forEach((c,i)=>{c.cellIndex=i;c.parentElement=row;c.closest=q=>q==='td'||q==='td.dm-cell-active'&&c.classList.contains('dm-cell-active')?c:q==='table'?table:q==='tbody'?body:null;});body.rows.push(row);table.rows.push(row);}
const ctx={document:{getElementById:()=>null,querySelectorAll:()=>[table],addEventListener:(type,fn)=>listeners[type]=fn,body:{}},window:{getSelection:()=>({toString:()=>''})},MutationObserver:class{observe(){}},requestAnimationFrame:()=>{},dmBusinessHub:()=>{}};
vm.createContext(ctx);vm.runInContext(src,ctx);
assert.ok(table.classList.contains('dm-interactive-grid'));assert.ok(body.rows[0].cells[0].classList.contains('dm-grid-gutter'));assert.ok(header.cells[2].classList.contains('dm-grid-numeric'));assert.ok(body.rows[0].cells[3].classList.contains('dm-grid-pin-action'));
const first=body.rows[0].cells[1],next=body.rows[0].cells[2],down=body.rows[1].cells[2];
listeners.click({target:first});assert.ok(first.classList.contains('dm-cell-active'));assert.equal(first.tabIndex,-1);
let prevented=false;listeners.keydown({target:first,key:'ArrowRight',preventDefault(){prevented=true}});assert.ok(prevented);assert.ok(!first.classList.contains('dm-cell-active'));assert.ok(next.classList.contains('dm-cell-active'));assert.ok(next.scrolled);
listeners.keydown({target:next,key:'ArrowDown',preventDefault(){}});assert.ok(down.classList.contains('dm-cell-active'));assert.ok(!next.classList.contains('dm-cell-active'));
listeners.click({target:{closest:q=>q==='td'?first:{}}});assert.ok(down.classList.contains('dm-cell-active'));
console.log('PASS: per-cell selection (not row edit), keyboard navigation, checkbox gutter, numeric header/body alignment, pinned actions and control isolation.');

// Bookings actions remain accessible controls but do not attach the pinned class.
const attributes=new Map(),scrollListeners={};
let scrollLeft=0,addCount=0;
const scroller={classList:classes(),clientWidth:400,scrollWidth:1000,
 get scrollLeft(){return scrollLeft},set scrollLeft(v){scrollLeft=Math.max(0,Math.min(600,v))},
 hasAttribute:k=>attributes.has(k),setAttribute:(k,v)=>attributes.set(k,v),
 addEventListener:(type,fn)=>{addCount++;scrollListeners[type]=fn}};
table.closest=q=>q.startsWith('#page-bookings,')?table:q.startsWith('.dm-register-scroll')?scroller:null;
ctx.window.dmEnhanceRegister({querySelector:()=>table});
assert.ok(!body.rows[0].cells[3].classList.contains('dm-grid-pin-action'));
assert.ok(body.rows[0].cells[3].classList.contains('dm-grid-action-cell'));
assert.ok(scroller.classList.contains('dm-grid-scroll'));assert.equal(scroller.tabIndex,0);
assert.equal(attributes.get('role'),'region');
ctx.window.dmEnhanceRegister({querySelector:()=>table});assert.equal(addCount,2);
let wheelPrevented=false;
scrollListeners.wheel({shiftKey:true,deltaX:0,deltaY:70,deltaMode:0,target:{closest:()=>null},preventDefault(){wheelPrevented=true}});
assert.equal(scrollLeft,70);assert.ok(wheelPrevented);
scrollListeners.wheel({shiftKey:false,deltaX:0,deltaY:70,deltaMode:0,target:{closest:()=>null},preventDefault(){throw Error('ordinary wheel intercepted')}});
assert.equal(scrollLeft,70);
scrollListeners.keydown({key:'ArrowRight',target:scroller,preventDefault(){}});
assert.ok(scrollLeft>70);
let actionPrevented=false;
listeners.keydown({target:down,key:'ArrowRight',preventDefault(){actionPrevented=true}});
assert.equal(actionPrevented,false);assert.ok(down.classList.contains('dm-cell-active'));
console.log('PASS: booking actions unpinned; scroll container keyboard and Shift+wheel navigation; no duplicate listeners or accidental action focus.');
