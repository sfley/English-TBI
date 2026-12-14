'use strict';

const Classroom = (() => {
  const {el}=CurriculumUI, link=CurriculumUI.link.bind(CurriculumUI);
  const $ = id => document.getElementById(id);
  const icon = name => window.V24.icon(name);
  const games = {
    tableau:'Visual Board', listen:'Listen', mask:'What’s Hidden?', pairs:'Memory Match',
    order:'Sequence', missing:'What’s Missing?', vf:'True or False'
  };

  function button(label, action, symbol, cls='') {
    const control = el('button',label,{type:'button',class:cls});
    if (symbol) control.prepend(icon(symbol));
    control.onclick = action;
    return control;
  }

  function resourceIcon(r) {
    if (/\.pdf$/i.test(r.url)) return 'FileText';
    if (r.kind==='video' || /\.(webm|mp4)$/i.test(r.url)) return 'Video';
    if (r.kind==='song' || /\.(mp3|ogg)$/i.test(r.url) || /^chanson/i.test(r.title)) return 'Music';
    return r.kind==='game' ? 'Gamepad2' : 'Link';
  }

  function viewer(host,r) {
    const box=el('section',null,{class:'viewer'});
    const open=link(r.local?'Ouvrir le fichier':'Ouvrir en ligne',r.url);
    open.target='_blank';
    open.rel='noopener noreferrer';
    open.prepend(icon('ExternalLink'));
    if (r.local && /\.pdf$/i.test(r.url)) {
      box.classList.add('pdf-view');
      box.append(el('iframe',null,{title:r.title,src:r.url+'#view=FitH'}));
    } else if (r.local && resourceIcon(r)==='Video') {
      box.classList.add('video-view');
      box.append(el('video',null,{controls:'',src:r.url,preload:'metadata',playsinline:''}));
    } else {
      box.append(icon(resourceIcon(r)),el('h2',r.title));
      if (r.local && resourceIcon(r)==='Music') box.append(el('audio',null,{controls:'',src:r.url,preload:'metadata'}));
      if (!r.local) box.append(el('p',navigator.onLine?'Internet nécessaire · ouverture dans un autre onglet':'Connexion Internet indisponible'));
    }
    box.append(open);
    host.append(box);
  }

  function project(r) {
    const dialog=el('dialog',null,{class:'project-dialog class-dialog','aria-label':r.title});
    const heading=el('div',null,{class:'dialog-heading'});
    heading.append(el('h2',r.title),button('Fermer',()=>dialog.close(),'X'));
    dialog.append(heading);
    viewer(dialog,r);
    dialog.onclose=()=>{
      dialog.querySelectorAll('audio,video').forEach(m=>m.pause());
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  window.addEventListener('pagehide',()=>document.querySelectorAll('audio,video').forEach(m=>m.pause()));
  return {$,icon,button,games,resourceIcon,viewer,project};
})();

if (document.body.classList.contains('class-hub')) {
  document.addEventListener('DOMContentLoaded',async () => {
    const U=CurriculumUI, {el}=U, link=U.link.bind(U);
    const {$,icon,button,games,resourceIcon,project}=Classroom;
    const modes={
      games:['Gamepad2','Jeu libre','Jouer avec les cartes d’un thème'],
      lessons:['Presentation','Mes séances','Démarrer ou reprendre une séance'],
      resources:['FolderOpen','Ressources','Projeter un document ou un média']
    };
    const q=new URLSearchParams(location.search);
    const lesson=q.get('lesson'), target=q.get('sequence');
    let mode=Object.hasOwn(modes,q.get('mode'))?q.get('mode'):lesson||target?'lessons':'games';
    const result=$('hub-result'), select=$('class-theme'), sequence=$('class-sequence');
    const message=text=>$('hub-message').textContent=text;
    let themes, catalog, request=0, favourites=false;
    const selected=new Map();

    function drawLessons() {
      const current=catalog.lessons.find(l=>l.id===lesson);
      const group=sequence.value;
      const lessons=catalog.lessons.filter(l=>!group || group===(l.sequence_id||'independent'));
      if (!lessons.length) {
        result.append(el('p','Aucune séance enregistrée dans cette sélection.'),link('Préparer une séance','/lesson.html'+(group && group!=='independent'?'?sequence='+group:'')));
        return;
      }
      const rank=l=>l===current?0:l.status==='En cours'?1:2;
      for (const l of lessons.sort((a,b)=>rank(a)-rank(b))) {
        const row=el('article',null,{class:'hub-row'});
        const meta=el('div',null,{class:'hub-meta'});
        const parent=catalog.sequences.find(s=>s.id===l.sequence_id);
        const resume=Number.isInteger(l.progress);
        const online=[...l.resources,...(parent?.resources||[])].some(r=>!r.local);
        const info=[parent?.title||'Séance indépendante',l.duration+' min',resume?'En cours · étape '+(l.progress+1):l.status];
        meta.append(el('h3',l.title),el('span',info.join(' · ')));
        if (online) meta.append(el('small','Internet nécessaire',{class:'net-note'}));
        const start=link(resume?'Reprendre':l.status==='Réalisée'?'Rejouer':'Démarrer','/run.html?lesson='+l.id);
        start.classList.add('primary');
        start.prepend(icon('Play'));
        row.append(icon(resume?'Clock3':'BookOpen'),meta,start);
        result.append(row);
      }
    }

    async function drawResources(id,ticket) {
      const banks=favourites?themes:themes.filter(t=>t.id===id);
      const items=await Promise.all(banks.map(async t=>{
        const data=await U.api('/api/lesson/'+t.id);
        return (data.resources||[]).map(r=>({...r,theme:t.name}));
      }));
      if (ticket!==request) return;
      const filter=button('Mes favoris · tous les thèmes',()=>{
        favourites=!favourites; refresh();
      },'Star','fav-filter');
      filter.setAttribute('aria-pressed',String(favourites));
      result.append(filter);
      const resources=items.flat().filter(r=>!favourites||V24.isFav(r.url));
      if (!resources.length) {
        result.append(el('p',favourites?'Ajoutez une ressource à vos favoris avec son étoile.':'Aucune ressource dans ce thème.'));
        if (!favourites) result.append(link('Ouvrir le thème','/themes.html?theme='+id));
      }
      for (const r of resources) {
        const row=el('article',null,{class:'hub-row'});
        const fav=button('',()=>{V24.toggleFav(r.url); if(favourites) refresh(); else mark();},'Star','star');
        function mark(){
          const active=V24.isFav(r.url);
          fav.setAttribute('aria-pressed',String(active));
          fav.title=(active?'Retirer des favoris · ':'Ajouter aux favoris · ')+r.title;
          fav.setAttribute('aria-label',fav.title);
        }
        mark();
        const meta=el('div',null,{class:'hub-meta'});
        meta.append(el('h3',r.title),el('span',r.theme+' · '+(r.local?'Hors ligne':'Internet nécessaire')));
        const open=button('Projeter',()=>project(r),'MonitorPlay','primary');
        row.append(icon(resourceIcon(r)),meta,fav,open);
        result.append(row);
      }
    }

    async function drawGames(theme,ticket) {
      const [bank,stored]=await Promise.all([U.api('/api/themes/'+theme.id),U.api('/api/lesson/'+theme.id)]);
      if (ticket!==request) return;
      const cards=bank.cards;
      if (cards.length<2) {
        result.append(el('p','Il faut au moins deux cartes pour jouer.'),link('Compléter ce thème','/themes.html?theme='+theme.id));
        return;
      }
      const key=c=>c.file||c.id;
      const initial=cards.filter(c=>!stored.selected||stored.selected.includes(key(c)));
      if (!selected.has(theme.id)) selected.set(theme.id,new Set((initial.length>=2?initial:cards).map(key)));
      const chosen=selected.get(theme.id);
      const bar=el('div',null,{class:'game-picker'});
      const total=el('strong',null,{'aria-live':'polite'});
      const game=el('select',null,{'aria-label':'Choisir un jeu'});
      for (const [id,label] of Object.entries(games)) game.add(new Option(label,id));
      game.onchange=()=>q.set('game',game.value);
      if (Object.hasOwn(games,q.get('game'))) game.value=q.get('game');
      const launch=button('Jouer',async ()=>{
        launch.disabled=true;
        const requested=new URLSearchParams({game:game.value,theme:theme.key});
        try {
          await U.api('/api/lesson?theme='+theme.id,{selected:chosen.size===cards.length?null:[...chosen]});
          location.href='/app/?'+requested;
        } catch(e) {message(e.message); launch.disabled=false;}
      },'Play','primary');
      const grid=el('div',null,{class:'pick-grid'});
      function count() {
        total.textContent=chosen.size+' / '+cards.length+' cartes';
        launch.disabled=chosen.size<2;
        if(launch.disabled) total.textContent+=' · 2 minimum';
      }
      function group(all) {
        chosen.clear();
        if (all) cards.forEach(c=>chosen.add(key(c)));
        grid.querySelectorAll('input').forEach(cb=>cb.checked=all);
        count();
      }
      for (const c of cards) {
        const label=el('label',null);
        const check=el('input',null,{type:'checkbox'});
        check.checked=chosen.has(key(c));
        check.onchange=()=>{check.checked?chosen.add(key(c)):chosen.delete(key(c));count();};
        label.append(check,el('img',null,{src:c.image,alt:''}),el('span',c.label));
        grid.append(label);
      }
      bar.append(total,button('Toutes',()=>group(true)),button('Aucune',()=>group(false)),game,launch);
      count();
      result.append(bar,grid,el('p','« Jouer » mémorise ce choix pour le jeu libre et l’impression du thème.',{class:'selection-hint'}));
    }

    async function refresh() {
      const ticket=++request;
      for (const item of $('modes').children) item.setAttribute('aria-pressed',String(mode===item.dataset.mode));
      $('hub-heading').textContent={games:'Cartes et jeu',lessons:'Séances',resources:'Supports du thème'}[mode];
      $('theme-control').hidden=mode==='lessons'||(mode==='resources'&&favourites);
      $('sequence-control').hidden=mode!=='lessons';
      result.replaceChildren();
      message('');
      const theme=themes.find(t=>t.id===select.value);
      q.set('mode',mode);
      if(theme) q.set('theme',theme.id);
      if (sequence.value) q.set('sequence',sequence.value); else q.delete('sequence');
      history.replaceState(null,'','?'+q);
      try {
        if (mode==='lessons') drawLessons();
        else if (!theme) result.append(link('Créer un thème','/themes.html'));
        else if (mode==='resources') await drawResources(theme.id,ticket);
        else await drawGames(theme,ticket);
      } catch(e) {if (ticket===request) message(e.message);}
    }
    try {
      const [data,all]=await Promise.all([U.api('/api/themes'),U.api('/api/curriculum')]);
      themes=data.themes;
      catalog=all;
      for (const [id,[symbol,label,summary]] of Object.entries(modes)) {
        const choice=button('',()=>{mode=id;refresh();},symbol,'mode-choice');
        choice.dataset.mode=id;
        choice.append(el('strong',label),el('span',summary));
        $('modes').append(choice);
      }
      for (const t of themes) select.add(new Option(t.name,t.id));
      for (const s of catalog.sequences) sequence.add(new Option(s.title,s.id));
      const active=catalog.lessons.find(l=>l.id===lesson);
      let saved;
      try {saved=sessionStorage.getItem('active-theme');} catch {}
      const requested=q.get('theme')||active?.sources?.[0]?.theme_id||saved;
      const found=themes.find(t=>t.id===requested||t.key===requested);
      if (found) select.value=found.id;
      if (target && [...sequence.options].some(o=>o.value===target)) sequence.value=target;
      sequence.onchange=refresh;
      select.onchange=()=>{
        window.dispatchEvent(new CustomEvent('themechange',{detail:themes[select.selectedIndex]}));
        refresh();
      };
      refresh();
      window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
    } catch(e) { message(e.message); }
  });
}
