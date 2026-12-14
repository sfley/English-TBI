'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const { el } = CurriculumUI;
  const { api, icon } = V24;
  const $ = id => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const id = query.get('id') || null;
  const key = 'lesson-' + (id || 'new');
  const games = {
    tableau: ['Visual Board', 'Présenter les mots'],
    listen: ['Listen', 'Écouter et retrouver la carte'],
    mask: ["What’s Hidden?", 'Deviner les cartes cachées'],
    pairs: ['Memory Match', 'Retrouver les paires'],
    order: ['Sequence', 'Reconstituer la suite'],
    missing: ["What’s Missing?", 'Trouver la carte manquante'],
    vf: ['True or False', 'Choisir vrai ou faux']
  };
  const labels = {
    cards:'Flashcards', game:'Jeu', resource:'Support', oral:'Activité orale',
    writing:'Trace écrite', timer:'Travail autonome'
  };
  const icons = {
    cards:'Images',game:'Gamepad2',oral:'MessagesSquare',writing:'PencilLine',timer:'Timer',
    song:'Music',video:'Video',prep:'FileText',other:'Link',resource:'FolderOpen'
  };
  const isCards = step => step.type === 'game' || step.type === 'cards';
  const themeData = new Map(), picks = new Map(), inEdit = new Set();
  const snapshots = new Map(); // Images encore disponibles dans la séance si une carte disparaît du thème.
  let existing, catalog, themes, steps, active, selectedTab = 'sources';
  let dirty = false, saving = false, revision = 0, pending, dragging, restored;
  let completed = false, legacy = false, cardsChosen = false;
  const count = () => [...picks.values()].reduce((n, cards) => n + cards.size, 0);
  const duration = () => steps.reduce((n, s) => n + Number(s.minutes), 0);
  const sequence = () => catalog.sequences.find(s => s.id === $('sequence').value);
  const shared = () => sequence()?.resources || [];
  const cardsOf = bank => bank.cards.map(c => c.file || c.id);
  const sources = () => [...picks].filter(([, cards]) => cards.size)
    .map(([theme_id, cards]) => ({theme_id, cards:[...cards]}));
  const cardSelectionUnchanged = () => JSON.stringify(existing.sources) === JSON.stringify(sources());
  const stepOrderUnchanged = () => JSON.stringify(existing.steps) === JSON.stringify(steps);
  const label = (n, singular, plural = singular + 's') => n + ' ' + (n > 1 ? plural : singular);

  function alertUser(text) {
    $('message').textContent = text;
    if (text) $('message').scrollIntoView({block:'center'});
  }
  function button(text, glyph, click, description) {
    const b = el('button', text, { type:'button' });
    if (glyph) b.prepend(icon(glyph));
    if (description) {
      b.setAttribute('aria-label', description);
      b.title = description;
    }
    b.onclick = click;
    return b;
  }
  function chip(type, symbol) {
    const tag = el('span', null, {class:'ls-icon', 'data-kind':type});
    tag.append(icon(icons[symbol] || icons[type]));
    return tag;
  }
  function safeLink(resource) {
    if (/^\/resource\/[0-9a-f]{32}\/[0-9a-f]{32}\.(mp3|mp4|ogg|webm|pdf)$/.test(resource.url)) return resource.url;
    try {
      const url = new URL(resource.url);
      if (['https:', 'http:'].includes(url.protocol)) return url.href;
    } catch { /* Référence indisponible. */ }
    return '';
  }

  // Les fiches antérieures à la 2.4 n'ont pas encore d'étapes. On conserve
  // leur ordre et leur durée totale, avec une minute au moins par étape.
  function defaultSteps(lesson) {
    if (lesson.steps?.length) return lesson.steps;
    const items = (lesson.resources || []).map(resource => ({type:'resource',title:resource.title,resource}));
    if (count() >= 2) items.unshift(cardsStep());
    const total = Math.max(lesson.duration || 5, items.length);
    items.forEach((s, i) => { s.minutes = Math.floor(total / items.length) + (i < total % items.length ? 1 : 0); });
    return items;
  }
  function cardsStep() {
    return {type:'cards', title:labels.cards, minutes:5, settings:{showLabel:false, sound:true, shuffle:false}};
  }
  function reasonToBlock() {
    if (!$('title').value.trim()) return 'Donnez un nom à la séance.';
    if (!steps.length) return 'Ajoutez une étape au déroulé.';
    if (steps.some(s => !s.title.trim())) return 'Complétez le nom de chaque étape.';
    if (steps.some(s => !Number.isInteger(s.minutes) || s.minutes < 1)) return 'Prévoyez au moins une minute entière par étape.';
    if (duration() > 180) return 'Réduisez la durée totale à 180 minutes maximum.';
    if (!$('position').validity.valid) return 'Choisissez un ordre entre 0 et 999.';
    if (sources().length > 10) return 'Choisissez au maximum dix thèmes.';
    if (count() < 2 && steps.some(isCards)) return 'Choisissez au moins 2 cartes pour les flashcards et les jeux.';
    if (count() === 1) return 'Choisissez une deuxième carte ou décochez la première.';
    if (count() > 60) return 'Gardez au maximum 60 cartes.';
    if ($('refresh').checked || !cardSelectionUnchanged()) {
      for (const [tid, selection] of picks) {
        const available = cardsOf(themeData.get(tid));
        if ([...selection].some(k => !available.includes(k))) {
          return 'Retirez les cartes manquantes ou gardez la sélection d’origine sans actualiser.';
        }
      }
    }
    return '';
  }
  function showState() {
    const n = count(), total = duration();
    $('duration').value = total + ' min';
    $('duration').parentElement.classList.toggle('error',total > 180);
    $('count').textContent = label(n, 'carte retenue', 'cartes retenues');
    $('position-box').hidden = !$('sequence').value;
    $('back').href = sequence() ? '/?sequence=' + sequence().id : '/';
    const issue = reasonToBlock();
    const missing = [];
    if (!$('objective').value.trim()) missing.push('objectif');
    if (!$('instructions').value.trim()) missing.push('consigne');
    const running = Number.isInteger(existing.progress) && stepOrderUnchanged();
    const state = completed ? 'Réalisée' : running ? 'En cours' : issue || missing.length ? 'À préparer' : 'Prête';
    $('progress').textContent = state;
    $('progress').dataset.status = state;
    $('guidance').classList.toggle('error', Boolean(issue && dirty));
    $('guidance').textContent = issue || (missing.length ? 'À compléter — ' + missing.join(' et ') :
      label(steps.length,'étape') + ' · ' + total + ' min · ' + label(n,'carte'));
    const online = new Set([...steps.map(s => s.resource), ...shared()].filter(r => r && !r.local).map(r => r.url));
    $('web-hint').hidden = !online.size;
    $('web-hint').textContent = 'Internet nécessaire pour ' + label(online.size, 'ressource') + '.';
    $('shared-hint').hidden = !shared().length;
    $('shared-hint').textContent = 'Supports communs à la séquence — ' + shared().map(r => r.title).join(', ');
    for (const node of $('steps').querySelectorAll('[data-card-count]')) {
      node.textContent = label(n, 'carte');
    }
  }

  function payload() {
    // Les supports figurent également dans la liste historique pour les anciens lecteurs.
    const resources = new Map();
    for (const s of steps) if (s.resource) resources.set(s.resource.url,s.resource);
    return {
      id, title:$('title').value, objective:$('objective').value, instructions:$('instructions').value,
      sequence_id:$('sequence').value || null, position:Number($('position').value),
      duration:duration(), sources:sources(), resources:[...resources.values()], steps,
      status:$('progress').dataset.status, notes:$('notes').value, refresh:$('refresh').checked
    };
  }
  async function saveDraft() {
    clearTimeout(pending);
    if (!dirty || saving) return;
    const last = revision;
    try {
      // La copie n'inclut ni les images ni les sons des thèmes.
      await V24.draft(key, structuredClone({...payload(), bank:active}));
      if (revision === last && !saving) $('autosave').textContent = 'Brouillon enregistré';
    } catch {
      $('autosave').textContent = 'Brouillon non enregistré';
    }
  }
  function changed() {
    if (saving) return;
    dirty = true;
    revision++;
    $('message').textContent = '';
    $('autosave').textContent = 'Enregistrement du brouillon…';
    clearTimeout(pending);
    pending = setTimeout(saveDraft, 500);
    showState();
  }
  window.addEventListener('beforeunload', e => {
    if (dirty || saving) {
      if (dirty && !saving) saveDraft();
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dirty) saveDraft();
  });
  async function save(e) {
    e.preventDefault();
    if (saving) return;
    const destination = e.submitter?.dataset.route;
    const problem = reasonToBlock();
    if (problem) {
      alertUser(problem);
      if (!$('title').value.trim()) $('title').focus();
      return;
    }
    const body = payload();
    if (id && dirty && Number.isInteger(existing.progress) && !stepOrderUnchanged() &&
        !confirm('Le déroulé a changé. La prochaine projection reprendra au début. Enregistrer ?')) return;
    saving = true;
    clearTimeout(pending);
    $('editor-fields').disabled = true;
    $('autosave').textContent = 'Enregistrement…';
    try {
      const result = id && !dirty && !legacy ? existing : await api('/api/curriculum/lessons',body);
      try { await V24.clearDraft(key); } catch { alert('Séance enregistrée. Le brouillon reste disponible.'); }
      dirty = false;
      saving = false;
      if (destination) {
        location.assign('/' + destination + '.html?lesson=' + result.id + (destination === 'print' ? '&kind=plan' : ''));
      } else location.assign(result.sequence_id ? '/?sequence=' + result.sequence_id : '/');
    } catch (error) {
      saving = false;
      $('editor-fields').disabled = false;
      alertUser(error.message);
      await saveDraft();
    }
  }

  // La présélection suit le thème jusqu’au premier choix de cartes ou d’activité.
  async function loadBank(tid) {
    if (!tid || themeData.has(tid)) return;
    const [theme, info] = await Promise.all([api('/api/themes/' + tid), api('/api/lesson/' + tid)]);
    themeData.set(tid, {...theme, resources:(info.resources || []).map(r => ({...r,theme_id:tid}))});
    if (!picks.has(tid)) picks.set(tid, new Set());
  }
  async function switchTheme(tid) {
    $('bank').disabled = true;
    try {
      await loadBank(tid);
      const replaceDefault = !id && !restored && !cardsChosen && steps.length <= 1 &&
        (!steps.length || steps[0].type === 'cards');
      if (replaceDefault && picks.has(active)) picks.get(active).clear();
      active = tid;
      $('bank').value = tid;
      if (replaceDefault) {
        selectAll();
        if (count() && !steps.length) steps.push(cardsStep());
        else if (!count()) steps = [];
        renderSteps();
        if (dirty) changed();
      }
      renderLibrary();
      showState();
    } catch (err) {
      $('bank').value = active;
      alertUser(err.message);
    } finally { $('bank').disabled = false; }
  }
  function selectAll() {
    if (!active) return;
    const keys=cardsOf(themeData.get(active));
    picks.set(active, new Set(keys.length>=2?keys.slice(0,60):[]));
  }
  function changeCards() {
    cardsChosen = true;
    $('card-grid').querySelectorAll('input').forEach(input => input.checked = picks.get(active).has(input.value));
    renderSelection();
    changed();
  }
  function drawCards() {
    const bank = themeData.get(active);
    const keys = cardsOf(bank);
    const number = $('number');
    if (!number.reportValidity()) return;
    for (let i=keys.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [keys[i],keys[j]] = [keys[j],keys[i]];
    }
    picks.set(active,new Set(keys.slice(0,Number(number.value))));
    changeCards();
  }
  function renderSelection() {
    const selected = $('selected-themes');
    selected.replaceChildren();
    for (const [tid, cards] of picks) {
      if (!cards.size || tid === active) continue;
      const name = themeData.get(tid).name;
      selected.append(button(name + ' · ' + cards.size,'Images',() => switchTheme(tid),'Voir les cartes de ' + name));
    }
  }
  function renderCards() {
    const grid = $('card-grid'), bank = themeData.get(active);
    grid.replaceChildren();
    const count = Math.min(60,bank?.cards.length || 0);
    $('number').value = Math.min(6,count);
    $('number').disabled = count < 2;
    $('number').max = count;
    $('number').required = true;
    $('number').min = count > 1 ? 2 : 1;
    $('number').parentElement.hidden = count < 2;
    $('all').disabled = !count;
    $('none').disabled = !active;
    if (!bank) {
      grid.append(el('p','Créez un thème pour choisir des flashcards.',{class:'ls-empty'}));
      return;
    }
    const options = new Map(bank.cards.map(c => [c.file || c.id,c]));
    const retained = picks.get(active);
    for (const key of retained) if (!options.has(key)) {
      options.set(key, {label:key, ...snapshots.get(active + ':' + key), missing:true});
    }
    if (!options.size) grid.append(el('p','Ce thème ne contient pas encore de flashcards.',{class:'ls-empty'}));
    for (const [key, c] of options) {
      const item = el('label',null,{class:'ls-flash'});
      const check = el('input',null,{type:'checkbox',value:key});
      check.checked = retained.has(key);
      check.onchange = () => {
        cardsChosen = true;
        if (check.checked) retained.add(key);
        else retained.delete(key);
        renderSelection();
        changed();
      };
      item.append(check);
      if (c.image) item.append(el('img',null,{src:c.image, alt:''}));
      item.append(el('span',c.label));
      if (c.missing) item.append(el('small','Retirée du thème'));
      grid.append(item);
    }
    renderSelection();
  }
  function renderLibrary() {
    $('manage').href = active ? '/themes.html?theme=' + active : '/themes.html';
    renderCards();
    renderResources();
  }
  function resourceKind(r) {
    if (/\.pdf($|[?#])/i.test(r.url)) return 'prep';
    if (r.kind === 'other' && /chanson/i.test(r.title)) return 'song';
    return r.kind;
  }
  function renderResources() {
    const holder = $('resources');
    holder.replaceChildren();
    const available = themeData.get(active)?.resources || [];
    const sequenceLinks = shared();
    const groups = [
      ['Séquence commune',sequenceLinks],
      ['Chansons et sons',available.filter(r => resourceKind(r) === 'song')],
      ['Vidéos',available.filter(r => resourceKind(r) === 'video')],
      ['Fiches et documents',available.filter(r => resourceKind(r) === 'prep')],
      ['Autres liens et jeux',available.filter(r => ['other','game'].includes(resourceKind(r)))]
    ];
    const shown = new Set();
    for (const [name, resources] of groups) {
      const group = resources.filter(r => !shown.has(r.url)).sort((a,b) => +V24.isFav(b.url)- +V24.isFav(a.url));
      if (!group.length) continue;
      holder.append(el('h3',name));
      for (const r of group) {
        shown.add(r.url);
        const row = el('div',null,{class:'ls-support'});
        const text = el('div',r.title);
        const link = safeLink(r);
        if (link) {
          const caption = el('small',null);
          caption.append(el('a',r.local ? 'Aperçu ↗' : 'Ouvrir en ligne ↗',{href:link,target:'_blank',rel:'noopener noreferrer'}));
          if (!r.local) caption.append(' · Internet');
          text.append(caption);
        }
        const fav = button(null,'Star',() => {
          V24.toggleFav(r.url);
          fav.setAttribute('aria-pressed',String(V24.isFav(r.url)));
        },'Favori · ' + r.title);
        fav.className = 'ls-quiet';
        fav.setAttribute('aria-pressed',String(V24.isFav(r.url)));
        const add = button('Ajouter','Plus',() => appendStep({type:'resource',title:r.title,minutes:3,resource:r}), 'Ajouter ' + r.title);
        row.append(chip('resource',resourceKind(r)),text,fav,add);
        holder.append(row);
      }
    }
    if (!shown.size) holder.append(el('p','Ce thème ne contient pas encore de supports.',{class:'ls-empty'}));
  }
  function renderGames() {
    for (const [game, [title,subtitle]] of Object.entries(games)) {
      const row = el('div',null,{class:'ls-support'});
      const text = el('div',title);
      text.append(el('small',subtitle));
      row.append(chip('game'),text,button('Ajouter','Plus',() => {
        appendStep({type:'game',title,game,minutes:5,settings:{showLabel:false}});
      },'Ajouter ' + title));
      $('games').append(row);
    }
  }
  function showTab(tab) {
    selectedTab = tab;
    for (const b of document.querySelectorAll('#library-tabs button')) {
      const current = b.dataset.tab === tab;
      b.setAttribute('aria-pressed', String(current));
      $(b.dataset.tab).hidden = !current;
    }
  }

  function appendStep(step) {
    steps.push(step);
    if (!isCards(step) && !step.resource) inEdit.add(step);
    renderSteps();
    changed();
    $('announce').textContent = step.title + ' ajouté au déroulé.';
    const item = $('steps').lastElementChild;
    item.scrollIntoView({block:'nearest'});
    if (inEdit.has(step)) item.querySelector('textarea').focus({preventScroll:true});
  }
  function moveStep(from, to) {
    if (to < 0 || from < 0 || to === from || to >= steps.length) return;
    const [item] = steps.splice(from,1);
    steps.splice(to,0,item);
    renderSteps();
    changed();
    $('announce').textContent = item.title + ' déplacé en position ' + (to+1);
    $('steps').children[to].querySelector('button').focus({preventScroll:true});
  }
  function buildOptions(step, title) {
    const box = el('div',null,{class:'ls-options'});
    box.hidden = !inEdit.has(step);
    if (isCards(step)) {
      const row = el('div',null,{class:'ls-row'});
      const settings = {showLabel:'Afficher les mots'};
      if (step.type === 'cards') Object.assign(settings,{sound:'Son au toucher',shuffle:'Mélanger'});
      for (const [k,v] of Object.entries(settings)) {
        const check = el('input',null,{type:'checkbox'});
        check.checked = step.settings?.[k] ?? (k === 'sound');
        check.onchange = () => {
          step.settings = {...step.settings, [k]:check.checked};
          changed();
        };
        const item = el('label',null,{class:'ls-check'});
        item.append(check,v);
        row.append(item);
      }
      box.append(row);
    } else if (step.type !== 'resource') {
      const field = el('label','Nom de l’étape');
      const name = el('input',null,{maxlength:120});
      name.value = step.title;
      name.oninput = () => {
        step.title = name.value;
        title.textContent = step.title || labels[step.type];
        changed();
      };
      field.append(name);
      box.append(field);
    }
    const field = el('label','Consigne de l’étape');
    const text = el('textarea',null,{rows:2,maxlength:5000,placeholder:'Texte à montrer aux élèves (facultatif)'});
    text.value = step.text || '';
    text.oninput = () => { step.text = text.value; changed(); };
    field.append(text);
    box.append(field);
    return box;
  }
  function renderSteps() {
    const list = $('steps');
    list.replaceChildren();
    if (!steps.length) list.append(el('li','Choisissez une ressource, un jeu ou une activité pour commencer.',{class:'ls-empty'}));
    steps.forEach((s,i) => {
      const row = el('li',null,{class:'ls-step'});
      const top = el('div',null,{class:'ls-step-top'});
      const handle = el('span',null,{class:'ls-grip',draggable:true,title:'Glisser pour déplacer'});
      handle.append(icon('GripVertical'));
      handle.ondragstart = e => {
        dragging = i;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain',String(i));
        e.dataTransfer.setDragImage(row,10,20);
        row.classList.add('dragging');
      };
      row.ondragover = e => {
        if (!Number.isInteger(dragging)) return;
        e.preventDefault();
        if (dragging !== i) row.classList.add('drop-target');
      };
      row.ondragleave = e => { if (!row.contains(e.relatedTarget)) row.classList.remove('drop-target'); };
      row.ondrop = e => {
        if (!Number.isInteger(dragging)) return;
        e.preventDefault();
        moveStep(dragging,i);
        dragging = undefined;
      };
      handle.ondragend = () => {
        dragging = undefined;
        for (const n of list.children) n.classList.remove('dragging','drop-target');
      };

      const caption = el('div',null,{class:'ls-step-name'});
      const title = el('span',s.title || labels[s.type]);
      caption.append(title);
      if (isCards(s)) caption.append(el('small',label(count(),'carte'),{'data-card-count':''}));
      else if (s.resource) caption.append(el('small',s.resource.local ? 'Fichier local' : 'Internet nécessaire'));
      const time = el('label',null,{class:'ls-minutes'});
      const minutes = el('input',null,{type:'number',min:1,max:180,required:'','aria-label':'Minutes · ' + s.title});
      minutes.value = s.minutes;
      minutes.oninput = () => { s.minutes = Number(minutes.value); changed(); };
      time.append(minutes,'min');
      top.append(handle,chip(s.type,s.resource && resourceKind(s.resource)),caption,time);

      const options = buildOptions(s,title);
      const controls = el('div',null,{class:'ls-controls'});
      const config = button(isCards(s)?'Réglages':'Consigne',isCards(s)?'SlidersHorizontal':'Pencil',() => {
        options.hidden = !options.hidden;
        if (options.hidden) inEdit.delete(s);
        else inEdit.add(s);
        config.setAttribute('aria-expanded',String(!options.hidden));
      });
      config.setAttribute('aria-expanded',String(!options.hidden));
      const up = button(null,'ArrowUp',() => moveStep(i,i-1),'Monter ' + s.title);
      const down = button(null,'ArrowDown',() => moveStep(i,i+1),'Descendre ' + s.title);
      up.disabled = !i;
      down.disabled = i === steps.length - 1;
      const remove = button(null,'X',() => {
        steps.splice(i,1);
        inEdit.delete(s);
        renderSteps();
        changed();
      },'Retirer ' + s.title);
      controls.append(config,up,down,remove);
      row.append(top,controls,options);
      list.append(row);
    });
  }

  function bind() {
    $('editor').onsubmit = save;
    $('editor').onkeydown = event => {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault();
    };
    $('bank').onchange = () => switchTheme($('bank').value);
    $('sequence').onchange = async () => {
      const current = sequence();
      $('position').value = current ? catalog.lessons.filter(l => l.sequence_id === current.id && l.id !== id).length+1 : 1;
      if (current?.theme_id && themes.some(t => t.id === current.theme_id) && !id && !restored && !cardsChosen) {
        await switchTheme(current.theme_id);
      }
      renderResources();
      changed();
    };
    for (const field of ['title','position','objective','instructions','notes','refresh']) $(field).oninput = changed;
    for (const b of document.querySelectorAll('#library-tabs button')) b.onclick = () => showTab(b.dataset.tab);
    for (const b of document.querySelectorAll('[data-extra]')) {
      const type = b.dataset.extra;
      b.onclick = () => appendStep({type,title:labels[type],minutes:5});
    }
    $('choose').onclick = drawCards;
    $('all').onclick = () => { selectAll(); changeCards(); };
    $('none').onclick = () => { picks.get(active).clear(); changeCards(); };
    $('add-cards').onclick = () => appendStep(cardsStep());
    window.addEventListener('focus', async () => {
      // Un support a pu être ajouté dans l'onglet « Thèmes ».
      const tid = active;
      if (!tid) return;
      try {
        const data = await api('/api/lesson/' + tid);
        if (tid !== active) return;
        themeData.get(tid).resources = (data.resources || []).map(r => ({...r,theme_id:tid}));
        if (selectedTab === 'resources') renderResources();
      } catch { /* La sélection courante reste utilisable. */ }
    });
  }

  try {
    document.querySelectorAll('#lesson-page [data-icon]').forEach(n => n.append(icon(n.dataset.icon)));
    const [prior, groups, banks, draft] = await Promise.all([
      id ? api('/api/curriculum/lessons/' + id) : {},
      api('/api/curriculum'),
      api('/api/themes'),
      V24.readDraft(key)
    ]);
    existing = prior;
    catalog = groups;
    themes = banks.themes;
    restored = draft && (query.get('draft') === key ||
      confirm('Un brouillon existe pour « ' + (draft.title || 'Nouvelle séance') +
        ' ». Reprendre ce brouillon ? Sinon, la prochaine modification le remplacera.'));
    const lesson = restored ? draft : existing;
    for (const seq of catalog.sequences) $('sequence').append(new Option(seq.title,seq.id));
    $('sequence').value = lesson.sequence_id || (!id && !restored && query.get('sequence')) || '';
    if (!$('sequence').value) $('sequence').value = '';
    for (const f of ['title','objective','instructions','notes','position']) {
      if (lesson[f] !== undefined) $(f).value = lesson[f];
    }
    if (!id && !restored && sequence()) {
      $('position').value = catalog.lessons.filter(l => l.sequence_id === sequence().id).length + 1;
    }
    $('refresh').checked = lesson.refresh !== false;
    completed = existing.status === 'Réalisée';
    legacy = Boolean(id && !restored && !existing.steps?.length);
    if (lesson.title) document.title = lesson.title + ' · English TBI';

    let index = 0;
    for (const source of existing.sources || []) {
      for (const card of source.cards) snapshots.set(source.theme_id + ':' + card,existing.cards?.[index++]);
    }
    for (const source of lesson.sources || []) picks.set(source.theme_id, new Set(source.cards));
    const requested = [lesson.bank,lesson.sources?.[0]?.theme_id,query.get('theme'),sequence()?.theme_id,
      lesson.resources?.find(r => r.theme_id)?.theme_id,sessionStorage.getItem('active-theme')];
    active = requested.find(tid => tid && (picks.has(tid) || themes.some(t => t.id === tid))) || themes[0]?.id;
    const initial = new Set(picks.keys());
    if (active) initial.add(active);
    for (const tid of initial) {
      if (!themes.some(t => t.id === tid)) {
        const missing = {id:tid,name:'Thème retiré',cards:[],resources:[]};
        themes.push(missing);
        themeData.set(tid,missing);
      }
    }
    for (const theme of themes) $('bank').append(new Option(theme.name,theme.id));
    $('bank').value = active || '';
    await Promise.all([...initial].map(loadBank));
    if (!id && !restored) selectAll();
    steps = restored ? (draft.steps || []) : defaultSteps(existing);
    bind();
    renderLibrary();
    renderGames();
    renderSteps();
    showState();
    $('editor-fields').disabled = false;
    if (restored) {
      dirty = true;
      $('autosave').textContent = 'Brouillon repris';
    } else if (legacy) {
      $('autosave').textContent = 'Déroulé proposé à partir de la séance';
    }
  } catch (e) {
    alertUser(e.message);
    $('progress').textContent = 'Ouverture impossible';
  }
});
