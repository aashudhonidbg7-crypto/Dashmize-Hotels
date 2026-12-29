const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../frontend/assets/js/38-resource-management.js'),'utf8');
const data={restaurants:[],tables:[],reservations:[],banquets:[],restaurantMasterConnected:true,resourcesInitialised:true};let form,calls=[],toasts=[],committed=true;
const noop=()=>{},ctx={DB:{rooms:[],settings:{legalName:'Test Hotel'}},dmvToday:()=> '2026-12-29',dmvData:()=>data,dmIsHotelRoom:()=>true,can:()=>true,dmvForm:(title,fields,save)=>{form={title,fields,save}},byId:()=>null,document:{querySelectorAll:()=>[]},fbBookingOptions:noop,fbOpen:noop,fbRefresh:noop,renderRoomMaster:noop,dmCoreView:f=>f(),dmCoreCommand:async(action,input)=>{calls.push([action,input]);if(!committed){const e=Error('Table already exists.');e.userSafe=true;throw e;}return {id:'table-id'}},showToast:t=>toasts.push(t),console};
ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);
(async()=>{
 ctx.dmResEdit(2);assert.equal(form.title,'Add table');assert.ok(form.fields.some(f=>f.name==='restaurantName'));assert.ok(form.fields.some(f=>f.name==='capacity'));assert.equal(calls.length,0);
 await form.save({name:'T01',capacity:'4',active:'yes',notes:'',restaurantName:'Main Restaurant',restaurantFloor:'Ground'});assert.equal(calls[0][0],'table.create');assert.equal(calls[0][1].restaurantName,'Main Restaurant');assert.equal(toasts[0],'Table added successfully.');
 data.restaurants.push({id:'rest-id',name:'Main Restaurant',floor:'Ground'});ctx.dmResEdit(2);assert.equal(form.fields.find(f=>f.name==='restaurantId').value,'rest-id');assert.ok(!form.fields.some(f=>f.name==='restaurantName'));
 committed=false;assert.equal(await form.save({name:'T01',capacity:'4',active:'yes',notes:'',restaurantId:'rest-id'}),'Table already exists.');assert.equal(toasts.length,1);
 committed=true;data.tables.push({id:'table-id',name:'T01',restaurantId:'rest-id',capacity:4,active:true});ctx.dmResEdit(2,'table-id');assert.equal(form.title,'Edit table');await form.save({name:'T01',capacity:'6',active:'yes',notes:'',restaurantId:'rest-id'});assert.equal(calls.at(-1)[0],'table.edit');assert.equal(toasts.at(-1),'Table updated successfully.');
 ctx.dmResOutlet();assert.equal(form.title,'Add restaurant');await form.save({name:'Roof',floor:'4',notes:''});assert.equal(calls.at(-1)[0],'restaurant.create');assert.equal(toasts.at(-1),'Restaurant added successfully.');
 console.log('PASS: Add Table first outlet, existing outlet, edit table, separate restaurant, and no success toast on rejected save.');
})().catch(e=>{console.error(e);process.exitCode=1});
