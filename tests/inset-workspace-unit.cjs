const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('frontend/assets/js/63-bank-reconciliation.js','utf8');
const css=fs.readFileSync('frontend/assets/css/47-universal-workspace.css','utf8');
class Node{
 constructor(tag){this.tagName=tag;this.children=[];this.attrs={};this.dataset={};this.className='';this.textContent='';}
 append(...children){this.children.push(...children)}
 replaceChildren(...children){this.children=[...children]}
 setAttribute(key,value){this.attrs[key]=value}
}
const calls=[];
let menuItems;
const box={window:{},console,document:{createElement:tag=>new Node(tag)},showToast:m=>{throw Error(m)},bookingPopup:(node,items)=>{menuItems=items;},DB_KEY:'hotel'};
vm.createContext(box);
const hook='window.__testRecoHeader=header;render=(root,ctx)=>{window.__testRender(ctx.state.tab,ctx.state.view,ctx.state.gstView)};upload=async()=>window.__testUpload();';
assert.ok(source.includes('window.dmRenderReconciliation='));
vm.runInContext(source.replace('window.dmRenderReconciliation=',hook+'\nwindow.dmRenderReconciliation='),box);
box.window.__testRender=(...a)=>calls.push(a);
box.window.__testUpload=()=>calls.push(['upload']);
const header=box.window.__testRecoHeader;
const labels=()=>Array.from(menuItems,a=>a[0]);
const find=(n,cls)=>[n,...n.children.flatMap(c=>typeof c==='object'?find(c,cls):[])].filter(x=>x.className?.split(' ').includes(cls));
(async()=>{
 const root=new Node('main'),ctx={owner:true,state:{tab:'gst',view:'all',gstView:'portal'}};
 const host=header(root,ctx);
 assert.equal(root.children[0].tagName,'header');assert.equal(root.children[1],host);
 assert.equal(find(root,'dm-reco-title-row')[0].children[0].textContent,'Reconciliation');
 const nav=find(root,'dm-reco-header-tabs')[0];
 assert.equal(nav.tagName,'nav');assert.equal(nav.attrs['aria-label'],'Reconciliation views');
 assert.equal(find(root,'dm-reco-current')[0].textContent,'All Transactions');
 const tabs=find(root,'dm-reco-header-tab'),menus=find(root,'dm-reco-tab-menu');
 assert.equal(tabs[0].attrs['aria-current'],'page');assert.equal(tabs[1].attrs['aria-current'],undefined);
 await tabs[1].onclick();assert.deepEqual(calls.pop(),['bank','all','portal']);
 await menus[1].onclick();assert.deepEqual(labels(),['Upload statement','All Transactions','Dashmize Records','Mismatched records']);
 await menuItems[0][1]();assert.deepEqual(calls.pop(),['upload']);
 await menuItems[2][1]();assert.deepEqual(calls.pop(),['bank','records','portal']);
 header(root,ctx);assert.equal(find(root,'dm-reco-current')[0].textContent,'Dashmize Records');
 assert.equal(find(root,'dm-reco-header-tab')[1].attrs['aria-current'],'page');
 await find(root,'dm-reco-tab-menu')[0].onclick();assert.deepEqual(labels(),['All Transactions','Dashmize Records']);
 await menuItems[1][1]();assert.deepEqual(calls.pop(),['gst','records','books']);
 const staff={owner:false,perms:{reconciliation:['view']},state:{tab:'bank',view:'all'}};
 header(root,staff);assert.equal(find(root,'dm-reco-header-tab').length,1);
 await find(root,'dm-reco-tab-menu')[0].onclick();assert.deepEqual(labels(),['All Transactions','Dashmize Records','Mismatched records']);
 const gstStaff={owner:false,perms:{gstReconciliation:['view']},state:{tab:'gst',gstView:'portal'}};
 header(root,gstStaff);assert.equal(find(root,'dm-reco-header-tab').length,1);
 assert.equal(find(root,'dm-reco-header-tab')[0].textContent,'GSTR-2B Reconciliation');
 // Static CSS contract: a shared outer inset, no nested toolbar inset, and a rounded bordered card.
 assert.match(css,/\.main:has\(\.page\.active:not\([^\n]+\)\) \{padding-inline:var\(--dm-workspace-inset\)!important\}/);
 assert.match(css,/\.dm-register-scroll,\.guest-table-wrap[^\n]+border-radius:8px!important[^\n]+width:100%!important/);
 assert.match(css,/\.dmv-toolbar,\.guest-toolbar,[^\n]+\{padding-inline:0!important\}/);
 assert.match(css,/\.dm-reco-tab-group\.active\{[^}]*border-bottom-color:var\(--dm-grid-blue\)/);
 assert.match(css,/--dm-grid-head:#fcfcfc/);
 assert.match(css,/\.dm-grid-action-cell,\.dm-grid-pin-action,\.dm-grid-actions\)\{position:static!important\}/);
 for(const path of ['frontend/index.html','frontend/login/index.html','frontend/signup/index.html']){
  const html=fs.readFileSync(path,'utf8');assert.ok(html.includes('47-universal-workspace.css?v=20261231-ui-hotfix1'));assert.ok(html.includes('63-bank-reconciliation.js?v=20261231-ui1'));
 }
 console.log('PASS: inset workspace CSS contract, owner and staff navigation, direct tabs, subview menus, bank upload permission and cache versions.');
})().catch(e=>{console.error(e);process.exitCode=1;});
