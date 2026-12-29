const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('frontend/assets/js/56-approved-ui.js','utf8');
const script=source.slice(source.indexOf('/* Restaurant GST: persisted'));
(async()=>{
 const calls=[],elements=[],state={currentYear:2026,registration:'regular',policies:[{year:2026,classification:'ordinary'}],currentRateBps:500};
 let save,fields,scope;
 const element=()=>({value:'',checked:false,children:[],append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;}});
 const year=element(),classification=element(),grid=element(),dialog={querySelector(s){return s==='.dmv-form-grid'?grid:s==='[name=year]'?year:classification;}};
 const sandbox={DB_KEY:'hotel-1',window:{dmFoodGstCache:new Map(),dmCoreQuery:async(name,params)=>{calls.push([name,params]);if(name==='dm_food_gst_settings')return state;if(name==='dm_set_food_gst_settings')return {...state,currentRateBps:1800,policies:[{year:2026,classification:'specified'}]};throw Error(name);},dmReloadFnb:async()=>{}},dmFoodFY:()=> '2026-27',dmCanFoodTax:()=>true,dmvForm:(title,f,onSave)=>{fields=f;save=onSave;year.value=f[0].value;classification.value=f[1].value;return dialog;},document:{createElement(tag){const e=element();elements.push(e);if(tag==='input')scope=e;return e;},createTextNode:x=>x},Option:function(text,value){this.text=text;this.value=value;},byId:()=>({classList:{contains:()=>false}}),fbRender:()=>{},showToast:()=>{},fbMenu:()=>{},fbBulkAddRow:()=>{}};
 vm.createContext(sandbox);vm.runInContext(script,sandbox);await sandbox.dmFoodTaxSettings();
 assert.equal(fields[0].value,'2026');assert.equal(classification.value,'ordinary');assert.equal(sandbox.dmFoodRate(),5);
 assert.equal(await save({year:'2026',classification:'specified'}),'Confirm that the classification and menu scope are correct.');
 assert.equal(calls.length,1);scope.checked=true;await save({year:'2026',classification:'specified'});
 assert.equal(calls[1][0],'dm_set_food_gst_settings');assert.equal(calls[1][1].p_confirm_scope,true);
 assert.equal(sandbox.dmFoodRate(),18);
 console.log('PASS: F&B settings load, explicit owner confirmation, authoritative save and refresh.');
})().catch(e=>{console.error(e);process.exit(1)});
