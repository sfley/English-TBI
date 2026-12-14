'use strict';
window.CurriculumUI={
 token:null,
 async api(url,body){if(body!==undefined&&!this.token)this.token=(await this.api('/api/session')).token;const r=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Local-Token':this.token},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Action impossible.');return d;},
 el(tag,text,attrs={}){const e=document.createElement(tag);if(text!==null)e.textContent=text;Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));return e;},
 link(text,href){return this.el('a',text,{href,class:'button'});},
 resources(host,initial=[],themes=[],preferred){
  const self=this;const items=initial.map(x=>({...x}));
  const list=this.el('div',null);host.append(list);
  function draw(){list.replaceChildren();items.forEach((r,i)=>{const row=self.el('div',null,{class:'resource-row'});row.append(self.el('strong',r.title),self.el('small',r.local?'Fichier local':'Internet nécessaire'));for(const [label,action] of [['↑',()=>{if(i)[items[i-1],items[i]]=[items[i],items[i-1]];}],['↓',()=>{if(i<items.length-1)[items[i+1],items[i]]=[items[i],items[i+1]];}],['Retirer',()=>items.splice(i,1)]]){const b=self.el('button',label,{type:'button','aria-label':label+' '+r.title});b.onclick=()=>{action();draw();host.dispatchEvent(new Event('change',{bubbles:true}));};row.append(b);}list.append(row);});}
  const bank=this.el('select',null,{'aria-label':'Thème des ressources'});
  themes.forEach(t=>bank.append(this.el('option',t.name,{value:t.id})));
  const options=this.el('div',null,{class:'lesson-actions'});
  const message=this.el('p','',{role:'status'});
  const read=()=>items.map(x=>({...x}));
  async function refresh(){
   const id=bank.value;
   options.replaceChildren();
   message.textContent=id?'Chargement…':'Créez un thème pour disposer de ressources.';
   if(!id)return;
   try{
    const data=await self.api('/api/lesson/'+id);
    if(bank.value!==id)return;
    options.replaceChildren();
    message.textContent=data.resources.length?'':'Aucune ressource dans ce thème. Utilisez « Préparer un thème » pour en créer.';
    for(const r of data.resources){
     const b=self.el('button',r.title,{type:'button'});
     b.onclick=()=>{
      if(items.some(x=>x.url===r.url)){message.textContent='Cette ressource est déjà sélectionnée.';return;}
      items.push({...r}); draw(); message.textContent=r.title+' sélectionné(e).';
      host.dispatchEvent(new Event('change',{bubbles:true}));
     };
     options.append(b);
    }
   }catch(e){if(bank.value===id)message.textContent=e.message;}
  }
  bank.onchange=e=>{e.stopPropagation();refresh();};
  bank.oninput=e=>e.stopPropagation();
  read.select=id=>{if(id)bank.value=id;refresh();};
  host.append(this.el('label','Choisir dans le thème'),bank,options,message);
  read.select(preferred);draw();return read;
 },
 showResources(host,items){const self=this;for(const r of items){const box=this.el('article',null,{class:'resource'});box.append(this.el('h3',r.title));if(r.local&&['song','video'].includes(r.kind)){const m=this.el(r.kind==='song'?'audio':'video',null,{src:r.url,controls:'',preload:'none'});box.append(m);}box.append(this.link(r.local?'Ouvrir le fichier':'Ouvrir en ligne ↗',r.url));const a=box.querySelector('a');a.target='_blank';a.rel='noopener noreferrer';if(r.notes)box.append(this.el('p',r.notes));host.append(box);}document.addEventListener('play',e=>document.querySelectorAll('audio,video').forEach(m=>{if(m!==e.target)m.pause();}),true);window.addEventListener('pagehide',()=>document.querySelectorAll('audio,video').forEach(m=>m.pause()));}
};
