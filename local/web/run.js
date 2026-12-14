'use strict';

document.addEventListener('DOMContentLoaded',async () => {
  const U=CurriculumUI, {el}=U, link=U.link.bind(U);
  const {$,icon,button,games,resourceIcon,viewer,project}=Classroom;
  const id=new URLSearchParams(location.search).get('lesson');
  let lesson, steps, index=0, cleanup=()=>{}, submitting=false;
  const area=$('projection-area');
  const message=text=>$('message').textContent=text;

  const uniqueResources=resources=>[...new Map(resources.map(r=>[r.url,r])).values()];
  function legacySteps(resources) {
    const plan=[];
    if (lesson.instructions) plan.push({type:'oral',title:'Consigne',text:lesson.instructions});
    if (lesson.cards.length) plan.push({type:'cards',title:'Flashcards'});
    for (const resource of resources) plan.push({type:'resource',title:resource.title,resource});
    if (!plan.length) plan.push({type:'oral',title:lesson.title,text:lesson.objective});
    return plan;
  }

  // A step change is acknowledged before enabling another one. Keep the current
  // screen usable if a local write fails, with an explicit warning.
  async function saveProgress(done=false) {
    if (submitting) return false;
    submitting=true;
    $('next').disabled=$('previous').disabled=$('done').disabled=true;
    try {
      await U.api('/api/curriculum/progress',{id,index,done});
      message('');
      return true;
    } catch (e) {
      message('Progression non enregistrée. '+e.message);
      return false;
    } finally {
      submitting=false;
      $('next').disabled=$('done').disabled=false;
      $('previous').disabled=index===0;
    }
  }
  function stop() {
    cleanup();
    cleanup=()=>{};
    area.querySelectorAll('audio,video').forEach(m=>m.pause());
    area.replaceChildren();
    $('word-toggle').hidden=true;
  }

  function buildCards(settings={}) {
    const grid=el('div',null,{id:'cards'});
    const cards=lesson.cards.slice();
    if (settings.shuffle) {
      for (let i=cards.length-1;i>0;i--) {
        const j=Math.floor(Math.random()*(i+1));
        [cards[i],cards[j]]=[cards[j],cards[i]];
      }
    }
    let showLabels=!!settings.showLabel;
    const toggle=$('word-toggle');
    toggle.hidden=false;
    const layout=()=>{
      const n=cards.length;
      const w=grid.clientWidth;
      const h=grid.clientHeight;
      const caption=showLabels?44:0;
      let cols=1,best=0;
      for(let c=1;c<=Math.min(10,n);c++){
        const size=Math.min((w+12)/c-12,(h+12)/Math.ceil(n/c)-12-caption);
        if(size>best){best=size;cols=c;}
      }
      const width=Math.min(w,Math.max(92,best));
      if(best<92) cols=Math.max(1,Math.floor((w+12)/(width+12)));
      grid.style.gridTemplateColumns='repeat('+cols+', '+width+'px)';
    };
    function words(){
      grid.classList.toggle('show-words',showLabels);
      toggle.replaceChildren(icon(showLabels?'EyeOff':'Eye'),el('span',showLabels?'Masquer les mots':'Afficher les mots'));
      toggle.setAttribute('aria-label',toggle.textContent);
      toggle.setAttribute('aria-pressed',String(showLabels));
      layout();
    }
    toggle.onclick=()=>{showLabels=!showLabels;words();};
    const sound=new Audio();
    let active;
    const clear=()=>active?.classList.remove('listening');
    sound.onended=clear;
    for(const c of cards) {
      const tile=el(settings.sound===false?'div':'button',null,{class:'project-card','aria-label':c.label});
      tile.append(el('img',null,{src:c.image,alt:c.label}),el('span',c.label));
      if (settings.sound!==false) {
        tile.onclick=async ()=>{
          clear();
          sound.pause();
          sound.src=c.audio;
          active=tile;
          tile.classList.add('listening');
          try {await sound.play();}
          catch(e){
            if(e.name!=='AbortError' && tile.isConnected){clear();message('Impossible de lire ce son.');}
          }
        };
      }
      grid.append(tile);
    }
    area.append(grid);
    words();
    const observer=new ResizeObserver(layout);
    observer.observe(grid);
    cleanup=()=>{observer.disconnect();sound.pause();sound.removeAttribute('src');toggle.onclick=null;};
  }

  function playGame(game,settings={}) {
    const args=new URLSearchParams({lesson:id,game,embed:'1'});
    if (settings.showLabel!==undefined) args.set('showLabel',settings.showLabel?'1':'0');
    const frame=el('iframe',null,{src:'/app/?'+args,title:games[game]||'Jeu',class:'project-game'});
    area.append(frame);
    cleanup=()=>frame.contentWindow?.Utils?.cancelGameWork?.();
  }

  function timer(host,minutes) {
    const total=minutes*60*1000;
    let remaining=total,interval=null,end;
    const face=el('div',null,{class:'time-left',role:'timer'});
    const toggle=button('',switchTimer,null,'primary');
    const controls=el('div',null,{class:'button-line'});
    function draw(){
      const seconds=Math.ceil(remaining/1000);
      face.textContent=seconds?[Math.floor(seconds/60),seconds%60].map(v=>String(v).padStart(2,'0')).join(':'):'Temps écoulé';
      face.classList.toggle('time-up',seconds===0);
    }
    function pause() {
      clearInterval(interval);
      interval=null;
      toggle.textContent=remaining>0 && remaining<total?'Reprendre':'Démarrer';
    }
    function tick(){
      remaining=Math.max(0,end-Date.now());
      draw();
      if(!remaining) pause();
    }
    function switchTimer(){
      if(interval!==null){tick();pause();return;}
      if(!remaining) remaining=total;
      end=Date.now()+remaining;
      toggle.textContent='Pause';
      interval=setInterval(tick,200);
      tick();
    }
    controls.append(toggle,button('Réinitialiser',()=>{remaining=total;pause();draw();},'RotateCcw'));
    host.append(face,controls);
    pause();
    draw();
    cleanup=pause;
  }

  function showStep() {
    stop();
    const step=steps[index];
    $('current').textContent=step.title+(step.minutes?' · '+step.minutes+' min':'');
    $('counter').textContent=(index+1)+' / '+steps.length;
    $('step-progress').value=index+1;
    $('previous').disabled=!index;
    const last=index===steps.length-1;
    $('next').replaceChildren(last?'Terminer':'Suivant',icon(last?'Check':'ChevronRight'));
    for(const [i,entry] of [...$('steps').children].entries()) entry.setAttribute('aria-current',i===index?'step':'false');
    $('instructions').textContent=step.text||lesson.instructions||'';
    $('guide').hidden=!$('instructions').textContent;
    if (step.type==='cards' || step.type==='game') {
      if(step.text) area.append(el('div',step.text,{class:'short-prompt'}));
      if(step.type==='cards') buildCards(step.settings);
      else playGame(step.game,step.settings);
    } else if (step.type==='resource' && step.resource) {
      if(step.text) area.append(el('div',step.text,{class:'short-prompt'}));
      viewer(area,step.resource);
    } else {
      const slide=el('article',null,{class:'instruction-slide'});
      if(step.type!=='timer') slide.append(icon(step.type==='writing'?'Pencil':'Headphones'));
      const text=step.text||step.title;
      slide.append(el('p',text,{class:text.length>130?'long-text':''}));
      if (step.type==='timer') timer(slide,step.minutes);
      area.append(slide);
    }
  }

  function go(destination) {
    if(submitting || destination<0 || destination>steps.length) return;
    if(destination===steps.length) return $('finish').showModal();
    index=destination;
    showStep();
    saveProgress();
  }

  function outline(resources) {
    for(const [i,step] of steps.entries()){
      const type={game:'Gamepad2',cards:'Images',oral:'Headphones',writing:'Pencil',timer:'Clock3'}[step.type]||resourceIcon(step.resource);
      const entry=button(step.title,()=>{$('plan-dialog').close();go(i);},type);
      if(step.minutes) entry.append(el('small',step.minutes+' min'));
      $('steps').append(entry);
    }
    const extras=resources.filter(r=>!steps.some(s=>s.resource?.url===r.url));
    if(extras.length) {
      $('extras').append(el('h3','Autres supports'));
      for(const r of extras) $('extras').append(button(r.title+(r.local?'':' · Internet nécessaire'),()=>project(r),resourceIcon(r)));
    }
    if(lesson.cards.length>1){
      $('games').append(el('h3','Jeux avec les cartes de la séance'));
      for(const [name,title] of Object.entries(games)){
        $('games').append(button(title,()=>{
          $('plan-dialog').close();
          stop();
          $('current').textContent=title;
          area.append(button('Retour à l’étape',showStep,'ArrowLeft','resume-step'));
          playGame(name);
        }));
      }
    }
    $('actions').append(link('Modifier la séance','/lesson.html?id='+id),link('Imprimer','/print.html?lesson='+id));
  }

  $('full').append(icon('Maximize'));
  $('full').hidden=!document.fullscreenEnabled;
  $('full').onclick=async ()=>{
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { message('Le navigateur refuse le plein écran.'); }
  };
  document.addEventListener('fullscreenchange',()=>{
    const full=!!document.fullscreenElement;
    const label=full?'Quitter le plein écran':'Plein écran';
    $('full').setAttribute('aria-label',label);
    $('full').title=label;
    $('full').replaceChildren(icon(full?'Minimize':'Maximize'));
  });
  for (const close of document.querySelectorAll('.close-dialog')) {
    if (!close.textContent) close.append(icon('X'));
    close.onclick=()=>close.closest('dialog').close();
  }
  $('exit').prepend(icon('ArrowLeft'));
  $('previous').prepend(icon('ChevronLeft'));
  $('plan').prepend(icon('ListOrdered'));
  $('guide').prepend(icon('BookOpen'));
  $('guide').onclick=()=>$('guide-dialog').showModal();
  $('plan').onclick=()=>$('plan-dialog').showModal();
  $('done').onclick=async ()=>{
    if(await saveProgress(true)) location.replace('/class.html?mode=lessons&lesson='+id);
    else $('finish').close();
  };

  try {
    if(!id) throw Error('Sélectionnez une séance dans « En classe ».');
    lesson=await U.api('/api/curriculum/lessons/'+encodeURIComponent(id));
    const resources=uniqueResources([...(lesson.sequence?.resources||[]),...lesson.resources]);
    steps=lesson.steps?.length?lesson.steps:legacySteps(resources);
    $('title').textContent=lesson.title;
    $('exit').href='/class.html?mode=lessons&lesson='+id;
    $('step-bar').hidden=$('step-progress').hidden=false;
    $('step-progress').max=steps.length;
    outline(resources);
    index=Number.isInteger(lesson.progress)?Math.max(0,Math.min(lesson.progress,steps.length-1)):0;
    showStep();
    saveProgress();
    $('previous').onclick=()=>go(index-1);
    $('next').onclick=()=>go(index+1);
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented || e.repeat || document.querySelector('dialog[open]') || e.target.matches('video,audio')) return;
      if(e.key==='ArrowRight') go(index+1);
      if(e.key==='ArrowLeft') go(index-1);
    });
    window.addEventListener('pagehide',stop);
    window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
  } catch(e) { $('current').textContent='Séance indisponible';message(e.message); }
});

document.addEventListener('DOMContentLoaded',()=>{
 const toggle=document.createElement('button');
 toggle.id='tools-toggle';
 document.body.append(toggle);
 function fold(value){
   document.body.classList.toggle('folded',value);
   toggle.textContent=value?'Afficher les commandes':'Masquer les commandes';
   toggle.hidden=!document.fullscreenElement;
 }
 toggle.onclick=()=>fold(!document.body.classList.contains('folded'));
 document.addEventListener('fullscreenchange',()=>fold(!!document.fullscreenElement));
 fold(false);
});
