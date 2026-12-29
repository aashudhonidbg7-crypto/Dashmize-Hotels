/* Account settings: all data comes from the verified Supabase identity.
   Passwords are only present in the edit form and never in the display model. */
(() => {
  'use strict';
  const make=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
  const btn=(text,fn,cls='btn btn-primary')=>{const e=make('button',text,cls);e.type='button';e.onclick=fn;return e;};
  const dlg=document.getElementById('dmProfileDialog');
  const labels={name:'Name',email:'Email address',mobile:'Phone number',password:'Password'};
  function header(title,close){const h=make('div','','dm-dialog-heading');h.append(make('h5',title),btn('×',close,'dm-profile-close'));h.lastChild.setAttribute('aria-label','Close');return h;}
  function overview(){
    const profile=window.dmAccountProfile?.();if(!profile)return;
    dlg.classList.add('dm-account-dialog');dlg.replaceChildren(header('My profile',()=>dlg.close()));
    const body=make('div','','dm-account-body'),summary=make('div','','dm-account-summary');
    const avatar=make('div',profile.name?.slice(0,1).toUpperCase()||'U','dm-account-avatar'),info=make('div');
    const name=make('div','','dm-account-name');name.append(make('strong',profile.name),make('span',profile.role,'dm-account-badge'));
    info.append(name,make('div','Manage your account details','text-muted small'));summary.append(avatar,info);body.append(summary);
    for(const [key,label] of Object.entries(labels)){
      const row=make('div','','dm-account-row');row.append(make('span',label),make('span',key==='password'?'••••••••••••':profile[key]||'Not added','dm-account-value'),btn('Edit ›',()=>edit(key,profile),'dm-account-edit'));
      body.append(row);
    }
    dlg.append(body);
    if(!dlg.open)dlg.showModal();
  }
  function edit(field,profile){
    dlg.replaceChildren(header('Edit '+labels[field].toLowerCase(),overview));
    const body=make('form','','dm-account-editor');const error=make('p','','dm-profile-error');error.setAttribute('role','alert');
    const controls={};
    const input=(key,label,type,value='',required=true)=>{
      const wrap=make('label',label,'dm-account-input');
      const e=make('input','','form-control');e.id='dmAccount-'+key;e.type=type;e.value=value;e.required=required;e.autocomplete=type==='password'?(key==='old'?'current-password':'new-password'):key==='mobile'?'tel':key==='email'?'email':'name';
      wrap.htmlFor=e.id;wrap.append(e);body.append(wrap);controls[key]=e;return e;
    };
    if(field==='name'){const [first,last]=dmSplitPersonName(profile.name);input('first','First name','text',first).maxLength=25;input('last','Last name','text',last,false).maxLength=35;controls.first.autocomplete='given-name';controls.last.autocomplete='family-name';}
    if(field==='mobile'){input(field,'Phone number','tel',profile.mobile||'',false).maxLength=25;body.append(make('p','Used as a contact number; SMS verification is not enabled.','text-muted small'));}
    if(field==='email'){input(field,'New email address','email',profile.email).maxLength=254;input('old','Current password','password');body.append(make('p','Your new email must be verified before it becomes active.','text-muted small'));}
    if(field==='password'){
      input('old','Current password','password');const password=input('password','New password','password');password.minLength=8;
      const meter=make('div','','dm-account-strength'),bars=make('div','','dm-account-bars'),hint=make('p',dmPasswordHint,'small');bars.append(make('span'),make('span'),make('span'));meter.append(bars,hint);body.append(meter);
      password.addEventListener('input',()=>{const v=password.value,strong=dmPasswordPolicy(v);meter.dataset.level=strong?'strong':v.length>=8?'fair':'weak';hint.textContent=strong?'Strong — your password meets the requirements.':dmPasswordHint;});
      input('confirm','Confirm new password','password').minLength=8;
      const show=make('label','','dm-account-show');const checkbox=make('input');checkbox.type='checkbox';show.append(checkbox,make('span','Show passwords'));checkbox.onchange=()=>Object.values(controls).forEach(e=>e.type=checkbox.checked?'text':'password');body.append(show);
    }
    const footer=make('div','','dm-dialog-footer'),save=make('button','Save changes','btn btn-primary');save.type='submit';footer.append(btn('Cancel',overview,'btn btn-light'),save);body.append(error,footer);dlg.append(body);
    body.onsubmit=async e=>{
      e.preventDefault();error.textContent='';
      if(field==='password'&&controls.password.value!==controls.confirm.value){error.textContent='Passwords do not match.';return;}
      if(field==='email'&&controls.email.value.trim().toLowerCase()===profile.email.toLowerCase()){error.textContent='Enter a different email address.';return;}
      save.disabled=true;save.textContent='Saving…';
      try{
        const result=await window.dmAccountUpdate(field,field==='name'?dmPersonName(controls.first.value,controls.last.value):field==='password'?controls[field].value:controls[field].value.trim(),controls.old?.value||'');
        overview();const notice=make('p',result,'dm-account-notice');notice.setAttribute('role','status');dlg.querySelector('.dm-account-body').prepend(notice);
      }catch(e){if(e.userSafe)error.textContent=e.message;else window.dmSupportError(e,'profile update');}
      finally{save.disabled=false;save.textContent='Save changes';}
    };
  }
  dmProfileOpen=overview;
  dlg.addEventListener('close',()=>dlg.replaceChildren());
  // Store only the selected module, scoped to the active hotel's UUID.
  const prior=showPage;
  showPage=page=>{const result=prior(page);if(DB_KEY&&document.getElementById('page-'+page)?.classList.contains('active'))try{sessionStorage.setItem('dm_page:'+DB_KEY,page);}catch(_){}return result;};
})();
