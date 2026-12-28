/* All workspace confirmations use the existing Dashmize dialog, never browser prompts. */
function dashmizeDeleteConfirm(title,message){
 const dialog=byId('dmDeleteDialog');if(dialog.open)return Promise.resolve(false);
 byId('dmDeleteTitle').textContent=title;byId('dmDeleteBody').textContent=message;
 const positive=/^(generate|import|reload|submit|approve|receive|record|confirm|match|unmatch)/i.test(title);
 const verb=/^(revoke|archive|delete|discard|cancel|generate|import|reload|submit|approve|reject|receive|record|match|unmatch)/i.exec(title)?.[0];
 const action=dialog.querySelector('button[value="delete"]');action.textContent=verb?verb.charAt(0).toUpperCase()+verb.slice(1):'Confirm';
 action.className='btn '+(positive?'btn-primary':'btn-danger');
 const icon=dialog.querySelector('.delete-icon');icon.innerHTML='<i class="bi '+(positive?'bi-check-circle':'bi-exclamation-triangle')+'"></i>';icon.style.color=positive?'#315ca8':'';icon.style.background=positive?'#e8f0ff':'';
 dialog.returnValue='cancel';
 return new Promise(resolve=>{dialog.addEventListener('close',()=>resolve(dialog.returnValue==='delete'),{once:true});dialog.showModal();});
}
