'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const {api,icon,preference}=V24;
 function notice(id,value,err=false){
  $(id).classList.toggle('error',err);
  $(id).textContent=value;
 }
 for(const node of document.querySelectorAll('[data-glyph]'))node.prepend(icon(node.dataset.glyph));
 $('voice').value=preference.accent||'co.uk';
 $('voice').onchange=async()=>{
  try{
   $('voice').disabled=true;
   await api('/api/preferences',{accent:$('voice').value});
   notice('voice-status','Voix enregistrée.');
  }catch(e){notice('voice-status',e.message,true);}
  finally{$('voice').disabled=false;}
 };
 async function transfer(file){
   if(file){
    if(file.size>256*1024**2)return notice('backup-status','Ce ZIP dépasse 256 Mo.',true);
    if(!confirm('Fermez les autres onglets English TBI avant de continuer.\n\nRestaurer « '+file.name+' » remplacera toutes les données actives. Une copie de sécurité sera conservée sur cet ordinateur.\n\nContinuer ?'))return;
   }
   $('import').disabled=$('backup').disabled=true;
   notice('backup-status',file?'Vérification de la sauvegarde…':'Création de la sauvegarde…');
   try{
    const {token}=await api('/api/session');
    const r=await fetch(file?'/api/restore-backup':'/api/backup',{
     method:'POST',headers:{'X-Local-Token':token},body:file||'{}'
    });
    if(!r.ok)throw Error((await r.json()).error);
    if(file){
     const result=await r.json();
     const destination=new URL('/settings.html',location.origin);
     destination.searchParams.set('restored',result.previous);
     location.replace(destination);
    }else{
     const a=document.createElement('a');
     a.href=URL.createObjectURL(await r.blob());
     a.download=r.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]||'English-TBI.zip';
     document.body.append(a);a.click();a.remove();
     setTimeout(()=>URL.revokeObjectURL(a.href),60000);
     notice('backup-status','Sauvegarde prête. Vérifiez le téléchargement de '+a.download+'.');
    }
   }catch(e){notice('backup-status',e.message,true);}
   finally{$('import').disabled=$('backup').disabled=false;}
 }
 $('backup').onclick=()=>transfer();
 $('import').onclick=()=>$('backup-input').click();
 $('backup-input').onchange=()=>{
   const file=$('backup-input').files[0];
   if(file)transfer(file);
   $('backup-input').value='';
 };
 const previous=new URLSearchParams(location.search).get('restored');
 if(previous){
   notice('backup-status','Restauration terminée. Copie précédente dans '+previous);
   history.replaceState(null,'','/settings.html');
 }
 const labels={themes:'Thème',resources:'Ressource',lessons:'Séance',sequences:'Séquence'};
 async function trash(){
  try{
   const {items}=await api('/api/trash');
   $('number').textContent=items.length;
   $('trash-list').replaceChildren();
   if(!items.length)$('trash-list').textContent='La corbeille est vide.';
   for(const item of items){
    const row=document.createElement('div'), pill=document.createElement('span'),title=document.createElement('strong'),btn=document.createElement('button');
    row.className='item';
    pill.textContent=labels[item.kind];title.textContent=item.title;
    btn.append(icon('RotateCcw',17),'Restaurer');
    btn.setAttribute('aria-label','Restaurer '+item.title);
    btn.onclick=async()=>{
     btn.disabled=true;
     try{
      await api('/api/restore',{kind:item.kind,trash_id:item.trash_id});
      notice('trash-status','« '+item.title+' » de nouveau disponible.');
      await trash();
     }catch(e){btn.disabled=false;notice('trash-status',e.message,true);}
    };
    row.append(pill,title,btn);$('trash-list').append(row);
   }
  }catch(e){notice('trash-status',e.message,true);}
 }
 trash().then(()=>{if(location.hash==='#trash')$('trash').scrollIntoView();});
})();
