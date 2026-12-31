(()=>{
'use strict';
const $=id=>document.getElementById(id);
let policy=null,loading=false,failed=false,seq=0,hotel=null;
function preview(){
 if(!policy)return;
 const num=Math.max(1,Number($('b_numguests').value)||1),n=Math.max(0,(Date.parse($('b_checkout').value)-Date.parse($('b_checkin').value))/86400000)||0,arrival=$('b_arrivalTime').value;
 $('b_extraPersonCharge').value=((Math.max(0,num-policy.included_guests)*policy.extra_paise*(policy.extra_basis==='night'?n:1))/100).toFixed(2);
 $('b_earlyMorningCharge').value=(arrival&&arrival<policy.cutoff?policy.early_paise/100:0).toFixed(2);
}
window.dmBookingChargeInput=()=>{
 if(loading||failed)throw Error('Booking charge settings could not be loaded. Wait or reopen the booking before saving.');
 return policy?{chargePolicyVersion:policy.version,arrivalTime:$('b_arrivalTime').value}:{};
};
async function load(id=null){
 const token=++seq;hotel=DB_KEY;const currentHotel=hotel;policy=null;loading=true;failed=false;$('b_arrivalTime').value='';
 $('b_extraPersonCharge').readOnly=$('b_earlyMorningCharge').readOnly=true;$('b_arrivalTime').closest('label').hidden=true;
 try{const result=await dmCoreQuery('dm_booking_charge_policy',{p_hotel:hotel,p_booking:id});if(token!==seq||DB_KEY!==currentHotel)return;policy=result;loading=false;
  if(policy){$('b_arrivalTime').closest('label').hidden=false;$('b_arrivalTime').value=policy.arrivalTime||'';preview();}
  else $('b_extraPersonCharge').readOnly=$('b_earlyMorningCharge').readOnly=false;
 }catch{if(token===seq&&DB_KEY===currentHotel){loading=false;failed=true;showToast('Booking charge settings could not be loaded. Reopen the booking.',true);}}
}
const reset=resetBookingForm;resetBookingForm=()=>{reset();void load();};
const edit=openEditBookingModal;openEditBookingModal=id=>{edit(id);void load(Number(id));};
for(const id of ['b_numguests','b_checkin','b_checkout','b_arrivalTime'])$(id).addEventListener('input',preview);
const oldHub=dmBusinessHub;dmBusinessHub=()=>{
 oldHub();if(currentUser?.role!=='Owner')return;
 const grid=$('page-business')?.querySelector('.dmv-settings-grid');if(!grid)return;
 const b=document.createElement('button');b.className='dmv-settings-card';b.innerHTML='<i class="bi bi-cash-coin"></i><span><b>Booking charges</b><small>Extra guests and early arrival</small></span><i class="bi bi-chevron-right"></i>';grid.append(b);b.onclick=async()=>{
  const h=DB_KEY;try{const p=await dmCoreQuery('dm_booking_charge_policy',{p_hotel:h,p_booking:null});
   if(DB_KEY!==h)return;
   dmOpsHelpers.modal('Booking charges',[
    {key:'included',label:'Guests included per room',type:'number',min:1,value:p?.included_guests??2},
    {key:'extra',label:'Extra person rate (₹)',type:'number',step:'0.01',value:(p?.extra_paise??0)/100},
    {key:'basis',label:'Charge applies',type:'select',options:[['stay','Per stay'],['night','Per night']],value:p?.extra_basis??'stay'},
    {key:'early',label:'Early arrival charge (₹)',type:'number',step:'0.01',value:(p?.early_paise??0)/100},
    {key:'cutoff',label:'Early arrival before (hotel local time)',type:'time',value:p?.cutoff??'08:00'}
   ],async v=>{
    if(DB_KEY!==h||currentUser?.role!=='Owner')throw Error('Workspace changed.');
    if(!/^\d+$/.test(v.included)||Number(v.included)<1||Number(v.included)>30)throw Object.assign(Error('Choose 1–30 included guests.'),{userSafe:true});
    if(!/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(v.cutoff))throw Object.assign(Error('Choose a valid early arrival cutoff.'),{userSafe:true});
    await dmCoreQuery('dm_booking_charge_policy_save',{p_hotel:h,p:{includedGuests:Number(v.included),extraPaise:dmBulkScalar(v.extra,2,0,1000000000),extraBasis:v.basis,earlyPaise:dmBulkScalar(v.early,2,0,1000000000),cutoff:v.cutoff}});showToast('Booking charge settings saved. Existing charge snapshots remain unchanged.');
   });
  }catch(e){window.dmSupportError(e,'booking.charge_policy');}
 };
};
})();
