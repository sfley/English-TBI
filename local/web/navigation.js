'use strict';
document.addEventListener('DOMContentLoaded',()=>{
 const path=location.pathname,query=new URLSearchParams(location.search);
 const isGame=path.startsWith('/app/'), embedded=isGame&&query.get('embed')==='1';
 const page=isGame||['/class.html','/run.html'].includes(path)?'play':
  ['/themes.html','/session.html'].includes(path)?'themes':path==='/print.html'?'print':path==='/settings.html'?'settings':'prepare';
 document.documentElement.dataset.section=page;
 if(path==='/reader.html'||path==='/run.html')return;
 const lessonId=query.get('lesson')||(path==='/lesson.html'?query.get('id'):null);
 const lesson=lessonId?{id:lessonId}:null;
 const nav=document.createElement('header');
 nav.id='app-navigation';
 const brand=document.createElement('a');
 brand.className='app-brand';brand.href='/themes.html';
 brand.innerHTML='<svg viewBox="0 0 42 42" width="38" height="38" aria-hidden="true"><rect x="2" y="6" width="29" height="29" rx="8" fill="#ffc14b" transform="rotate(-10 16 21)"/><path d="M17 3h16a8 8 0 018 8v14a8 8 0 01-8 8h-8l-9 7v-7a8 8 0 01-8-8V12a9 9 0 019-9Z" fill="#3c57ce"/><path d="M17 21q7 8 15 0" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round"/><g fill="white"><circle cx="18" cy="14" r="2"/><circle cx="31" cy="14" r="2"/></g></svg><span>English <b>TBI</b></span>';
 const modules=document.createElement('nav');modules.setAttribute('aria-label','Navigation principale');
 const links={};
 for(const [id,title,glyph,url] of [
  ['themes','Thèmes','Layers','/themes.html'],['prepare','Préparer','NotebookPen','/'],
  ['print','Imprimer','Printer','/print.html'],['play','En classe','Presentation','/class.html'],
  ['settings','Paramètres','Settings','/settings.html']
 ]){
  const a=document.createElement('a');a.dataset.module=id;a.href=url;
  a.append(V24.icon(glyph,21));
  if(id==='settings'){a.title=title;a.setAttribute('aria-label',title);}
  else a.append(document.createTextNode(title));
  if(id===page)a.setAttribute('aria-current','page');
  links[id]=a; if(id!=='settings')modules.append(a);
 }
 nav.append(brand,modules,links.settings);
 if(!embedded)document.body.prepend(nav);
 const valid=value=>/^[a-f0-9]{32}$/.test(value||'');
 function context(key,id){
  const params=valid(id)?'?'+key+'='+id:'';
  links.play.href='/class.html'+params;
  links.print.href='/print.html'+(key==='sequence'?'':params);
  if(key==='theme'&&valid(id)){
   if(page!=='prepare')links.prepare.href='/?theme='+id;
   try{sessionStorage.setItem('active-theme',id);}catch{}
  }
 }
 if(lesson)context('lesson',lesson.id);
 else if(path==='/sequence.html'&&query.get('id'))context('sequence',query.get('id'));
 else if(query.get('sequence'))context('sequence',query.get('sequence'));
 else if(query.has('theme'))context('theme',query.get('theme'));
 window.addEventListener('themechange',e=>context('theme',e.detail.id));
 window.addEventListener('lessonchange',e=>context('lesson',e.detail.id));
 if(!isGame)return;
 if(!lesson){
  const select=document.createElement('select');
  select.setAttribute('aria-label','Thème du jeu');select.id='navigation-theme';
  const owner=document.querySelector('#globalTheme select');
  if(owner){
   for(const option of owner.options)select.append(new Option(option.textContent,option.value));
   function sync(){select.value=owner.value;context('theme',window.THEME_IDS?.[owner.value]);}
   select.onchange=()=>{owner.value=select.value;owner.dispatchEvent(new Event('change',{bubbles:true}));};
   owner.addEventListener('change',sync);sync();nav.insertBefore(select,links.settings);
  }
 }
 document.body.classList.add('play-mode');
 const layout=document.querySelector('.layout');const sidebar=document.querySelector('.sidebar');
 const bar=document.createElement('div');bar.className='play-toolbar';
 const activity=document.createElement('details');activity.id='activity-menu';const activityLabel=document.createElement('summary');activityLabel.textContent='Choisir une activité';activity.append(activityLabel,document.querySelector('.games'));
 const settings=document.createElement('details');settings.id='game-settings';const summary=document.createElement('summary');summary.textContent='Réglages';const panel=document.createElement('div');panel.className='settings-panel';panel.append(document.getElementById('controls'),document.querySelector('.global-controls'));settings.append(summary,panel);
 const menu=document.createElement('button');menu.textContent='Menu';menu.className='fullscreen-menu';menu.onclick=()=>document.body.classList.toggle('show-navigation');
 const full=document.createElement('button');full.textContent='Plein écran';full.onclick=()=>{const operation=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();operation?.catch(()=>{});};
 const ritual=document.createElement('a');ritual.textContent=lesson?'Retour à ma séance':'Préparer une séance';
 if(embedded)bar.append(activity,settings);else bar.append(menu,activity,settings,ritual,full);layout.prepend(bar);
 const footer=document.createElement('footer');footer.className='play-actions';const action=document.createElement('div');action.id='game-actions';const restart=document.createElement('button');restart.textContent='Recommencer';restart.id='restart-game';restart.onclick=()=>window.dispatchEvent(new Event('restartgame'));footer.append(action,restart);layout.append(footer);
 // Retain the theme selector as the application state owner, without displaying a second menu.
 sidebar.hidden=true;
 let automatic=true;
 function fit(){const grid=document.querySelector('#stage .grid');if(!grid)return;const count=grid.children.length;if(!count)return;const stage=document.getElementById('stage');const w=stage.clientWidth-32,h=stage.clientHeight-32;let cols=1,best=0;for(let c=1;c<=Math.min(8,count);c++){const size=Math.min(w/c-36,h/Math.ceil(count/c)-80);if(size>best){best=size;cols=c;}}if(automatic)grid.style.gridTemplateColumns=`repeat(${cols}, minmax(0, 1fr))`;else cols=Number(getComputedStyle(grid).gridTemplateColumns.split(' ').length)||cols;const size=Math.max(45,Math.min(320,w/cols-36,h/Math.ceil(count/cols)-80));grid.style.setProperty('--play-card-size',size+'px');}
 function controls(){action.replaceChildren();const play=document.querySelector('#controls [id$="-play-btn"]');if(play)action.append(play.closest('.row'));fit();}
 function rendered(){const selected=document.querySelector('#gameList button.active');activityLabel.textContent=selected?.textContent||'Choisir une activité';const tid=window.THEME_IDS?.[document.querySelector('#globalTheme select')?.value];ritual.href=lesson?'/run.html?lesson='+lesson.id:'/lesson.html?theme='+tid;fit();}
 document.getElementById('gameList').addEventListener('click',()=>{activity.open=false;rendered();});
 function positionSettings(){if(settings.open){const top=Math.max(12,Math.min(bar.getBoundingClientRect().bottom+8,innerHeight-160));panel.style.top=top+'px';panel.style.maxHeight=Math.max(100,innerHeight-top-12)+'px';}}settings.addEventListener('toggle',positionSettings);window.addEventListener('resize',positionSettings);new ResizeObserver(positionSettings).observe(bar);
 settings.addEventListener('change',e=>{const row=e.target.closest('.row');if(row?.textContent.includes('Colonnes')){automatic=false;fit();}});
 document.addEventListener('click',e=>{if(!activity.contains(e.target))activity.open=false;if(!settings.contains(e.target))settings.open=false;});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){activity.open=false;settings.open=false;}});
 window.addEventListener('localcontrols',controls);window.addEventListener('localrender',rendered);
 new MutationObserver(rendered).observe(document.getElementById('cardContainer'),{childList:true,subtree:true});
 new ResizeObserver(fit).observe(document.getElementById('stage'));
 controls();rendered();
});
