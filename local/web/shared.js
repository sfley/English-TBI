'use strict';
window.V24=(()=>{
 const ns='http://www.w3.org/2000/svg';
 function icon(name,size=20){
   const el=document.createElementNS(ns,'svg');
   const px=typeof size==='number'?size:20;
   for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:px,height:px,fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'v-icon'}))el.setAttribute(k,v);
   el.innerHTML=Object.hasOwn(window.EnglishIcons,name)?window.EnglishIcons[name]:window.EnglishIcons.Circle;
   return el;
 }
 const preference=window.EnglishPreferences||{};
 const favorites=new Set(preference.favorites||[]);
 let token;
 const tasks=new Map();
 async function api(url,body){
   if(body!==undefined&&!token)token=(await api('/api/session')).token;
   const response=await fetch(url,body===undefined?{}:{method:'POST',headers:{'X-Local-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:JSON.stringify(body).length<24000});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Enregistrement impossible.');
   return data;
 }
 // Order writes, including the final removal when saving a finished preparation.
 function enqueue(key,url,body){
   const next=(tasks.get(key)||Promise.resolve()).catch(()=>{}).then(()=>api(url,body));
   tasks.set(key,next);return next;
 }
 function toggleFav(url){
   const on=!favorites.has(url);
   if(on)favorites.add(url);else favorites.delete(url);
   enqueue('favorites','/api/preferences',{favorite:url,on}).catch(e=>alert(e.message));
   return on;
 }
 const draft=(key,payload)=>enqueue(key,'/api/drafts',{key,payload});
 return {icon,api,preference,toggleFav,isFav:url=>favorites.has(url),draft,
         readDraft:async key=>(await api('/api/drafts/'+encodeURIComponent(key))).payload,
         clearDraft:key=>draft(key,null)};
})();
