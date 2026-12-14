'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const query = new URLSearchParams(location.search);
  const preview = $('preview');
  const stage = $('stage-print');
  const sourceLists = {theme: [], lesson: []};
  const sourceIds = {theme: query.get('theme'), lesson: query.get('lesson')};
  const savedChoices = new Map();
  let source, data, cards = [], chosen = [];
  let generation = 0, loading = 0, pageIndex = 0, timer;
  let zoomed = false;
  const plural = (n, label) => n + ' ' + label + (n > 1 ? 's' : '');

  for (const button of document.querySelectorAll('#printing [data-icon]')) {
    if (!window.V24?.icon) break;
    if (button.hasAttribute('aria-label')) button.textContent = '';
    button.prepend(V24.icon(button.dataset.icon));
  }

  function fit() {
    const page = preview.firstElementChild;
    if (!page) return;
    const style = getComputedStyle(stage);
    const scale = zoomed ? 1 : Math.min(
      (stage.clientWidth - 2 * parseFloat(style.paddingLeft)) / page.offsetWidth,
      (stage.clientHeight - 2 * parseFloat(style.paddingTop)) / page.offsetHeight
    );
    preview.style.setProperty('--scale', scale);
    preview.style.width = page.offsetWidth * scale + 'px';
    preview.style.height = page.offsetHeight * scale + 'px';
  }
  new ResizeObserver(fit).observe(stage);
  function showPage(index) {
    const n = preview.childElementCount;
    pageIndex = Math.max(0, Math.min(index, n - 1));
    for (const [i, page] of Array.from(preview.children).entries()) {
      page.classList.toggle('current', i === pageIndex);
    }
    $('previous').disabled = pageIndex <= 0;
    $('next').disabled = pageIndex >= n - 1;
    $('zoom').disabled = !n;
    $('counter').textContent = n ? (pageIndex + 1) + ' / ' + n : '—';
    fit();
    stage.scrollTo(0, 0);
  }
  $('previous').onclick = () => showPage(pageIndex - 1);
  $('next').onclick = () => showPage(pageIndex + 1);
  $('zoom').onclick = () => {
    zoomed = !zoomed;
    const name = zoomed ? 'Voir la page entière' : 'Agrandir l’aperçu';
    $('zoom').setAttribute('aria-label', name);
    $('zoom').setAttribute('aria-pressed', zoomed);
    $('zoom').replaceChildren(window.V24?.icon(zoomed ? 'Minimize' : 'Maximize') || (zoomed ? '−' : '+'));
    showPage(pageIndex);
  };
  function reset(message, error = false) {
    clearTimeout(timer);
    generation++;
    $('print').disabled = true;
    $('status').textContent = message;
    $('status').classList.toggle('error', error);
    $('empty').hidden = false;
    $('empty').textContent = message;
    preview.replaceChildren();
    preview.style.width = preview.style.height = '0';
    showPage(0);
  }

  // The same pages are used for the scaled view and for actual printing.
  function sheet(cls = '') {
    const page = el('section', 'sheet ' + cls);
    const header = el('div', 'sheet-header');
    header.append(
      el('strong', '', cls === 'plan' ? 'English TBI  /  Fiche de préparation' : data.name || data.title),
      el('span', '', 'Page ' + (preview.childElementCount + 1))
    );
    page.append(header);
    preview.append(page);
    return page;
  }
  function grid(items, cols, rows) {
    const node = el('div', 'print-grid');
    node.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0,1fr))';
    node.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0,1fr))';
    for (const card of items) {
      const tile = el('div', 'tile');
      const picture = el('div', 'picture');
      const img = el('img');
      img.alt = card.label;
      img.src = card.image;
      picture.append(img);
      tile.append(picture);
      if ($('show-label').checked) {
        tile.append(el('div', card.label.length > 13 ? 'word long' : 'word', card.label));
      }
      node.append(tile);
    }
    return node;
  }
  function flashcards() {
    if ($('layout').value === 'large') {
      const n = Number($('per-page').value);
      const cols = n === 2 ? 1 : 2;
      for (let i = 0; i < chosen.length; i += n) {
        sheet().append(grid(chosen.slice(i, i + n), cols, n / cols));
      }
      return;
    }
    const copies = Number($('sets').value);
    if (!Number.isInteger(copies) || copies < 1 || copies > 40) throw Error('Choisissez de 1 à 40 exemplaires.');
    const cols = 6, maxRows = 9;
    let page, used = 0;
    function block(group) {
      const rows = Math.ceil(group.length / cols);
      if (!page || used + rows > maxRows) {
        page = sheet('economy');
        used = 0;
      }
      const section = el('section', 'pupil-set');
      section.style.height = rows * 27 + 'mm';
      section.append(grid(group, cols, rows));
      page.append(section);
      used += rows;
    }
    if ($('layout').value === 'image') {
      const only = $('image').value;
      for (const card of only === 'all' ? chosen : [cards[Number(only)]]) {
        page = null;
        block(Array(copies).fill(card));
      }
    } else {
      for (let i = 0; i < copies; i++) {
        for (let j = 0; j < chosen.length; j += cols * maxRows) {
          block(chosen.slice(j, j + cols * maxRows));
        }
      }
    }
  }

  function bingo() {
    const [cols, rows] = $('grid-size').value.split(',').map(Number);
    const cells = cols * rows;
    const quantity = Number($('quantity').value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 30) throw Error('Choisissez de 1 à 30 grilles.');
    if (chosen.length < cells) throw Error('Sélectionnez au moins ' + cells + ' cartes pour cette grille.');
    const seen = new Set();
    let boards;
    for (let i = 0; i < quantity; i++) {
      let items, key, tries = 0;
      do {
        const pool = chosen.slice();
        items = [];
        for (let j = 0; j < cells; j++) {
          const index = Math.floor(Math.random() * pool.length);
          items.push(pool.splice(index, 1)[0]);
        }
        key = items.map(c => c.id).join('|');
        tries++;
      } while (seen.has(key) && tries < 500);
      if (seen.has(key)) throw Error('Pas assez de combinaisons. Réduisez le nombre de grilles.');
      seen.add(key);
      if (i % 2 === 0) {
        boards = el('div', 'boards');
        sheet().append(boards);
      }
      const board = el('section', 'board');
      board.append(el('strong', 'board-title', 'Loto · Grille ' + (i + 1)), grid(items, cols, rows));
      boards.append(board);
    }
  }

  function plan() {
    const lesson = data;
    const seq = lesson.sequence;
    const steps = lesson.steps || [];
    const resources = new Map();
    for (const r of [...(seq?.resources || []), ...(lesson.resources || []), ...steps.map(s => s.resource)]) {
      if (r?.url) resources.set(r.url, r);
    }
    let body;
    function newPage() {
      const page = sheet('plan');
      body = el('div', 'plan-body');
      const meta = [seq?.title, seq?.level, lesson.duration + ' min'].filter(Boolean).join('   ·   ');
      page.append(el('div', 'plan-title', lesson.title), el('div', 'plan-meta', meta), body);
    }
    // Move whole activities to the next page. Split exceptionally long text only on an empty page.
    function item(title, value = '', url) {
      let rest = value;
      const link = /^https?:\/\//i.test(url || '');
      for (;;) {
        const line = el('section', 'plan-item');
        const text = el(link ? 'a' : 'div', '', rest);
        if (link) {
          text.href = url;
          text.target = '_blank';
          text.rel = 'noopener noreferrer';
        }
        line.append(el('strong', '', title), text);
        body.append(line);
        if (body.scrollHeight <= body.clientHeight) return;
        if (body.childElementCount > 1) {
          line.remove();
          newPage();
          continue;
        }
        let lo = 0, hi = rest.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          text.textContent = rest.slice(0, mid);
          if (body.scrollHeight <= body.clientHeight) lo = mid;
          else hi = mid - 1;
        }
        if (!lo) throw Error('Un titre est trop long pour tenir sur la page.');
        const sep = rest.lastIndexOf(' ', lo);
        if (sep > lo * .85) lo = sep;
        if (/[\uD800-\uDBFF]/.test(rest[lo - 1])) lo--;
        text.textContent = rest.slice(0, lo);
        rest = rest.slice(lo).trimStart();
        if (!rest) return;
        if (!title.endsWith(' (suite)')) title += ' (suite)';
        newPage();
      }
    }
    newPage();
    if (seq?.objective && seq.objective !== lesson.objective) item('Objectif de la séquence', seq.objective);
    item('Objectif de la séance', lesson.objective || 'À compléter');
    item('Consigne', lesson.instructions || 'À compléter');
    const material = [];
    if (cards.length) material.push(plural(cards.length, 'flashcard') + ' · ' + cards.map(c => c.label).join(', '));
    if (resources.size) material.push(Array.from(resources.values(), r => r.title).join(' · '));
    if (Array.from(resources.values()).some(r => !r.local)) material.push('Connexion Internet nécessaire pour les liens en ligne.');
    item('Matériel', material.join('\n') || 'Aucun support associé');
    if (!steps.length) item('Déroulement', 'Aucune étape enregistrée.');
    steps.forEach((s, i) => {
      const title = 'Étape ' + (i + 1) + '   ·   ' + s.title + '   ·   ' + s.minutes + ' min';
      const details = [s.resource?.title !== s.title && s.resource?.title, s.text];
      if (s.type === 'game' && s.settings) {
        details.push([s.settings.showLabel ? 'Mots visibles' : 'Mots masqués', s.settings.sound && 'Son', s.settings.shuffle && 'Mélange'].filter(Boolean).join(' · '));
      }
      item(title, details.filter(Boolean).join('\n'));
    });
    for (const r of resources.values()) {
      item(r.title + (r.local ? '   ·   Fichier local' : '   ·   En ligne'), r.local ? '' : r.url, r.url);
    }
    if ($('show-notes').checked && lesson.notes) item('Notes personnelles', lesson.notes);
  }

  async function bundle(run) {
    plan();
    if(chosen.length)flashcards();
    const resources=[...(data.sequence?.resources||[]),...data.resources,...(data.steps||[]).map(s=>s.resource)];
    const seen=new Set();
    const pdf=await import('/pdf.js');
    pdf.GlobalWorkerOptions.workerSrc='/pdf-worker.js';
    for(const r of resources){
      if(!r?.local||!r.url.endsWith('.pdf')||seen.has(r.url))continue;
      if(run!==generation)return;
      seen.add(r.url);
      const task=pdf.getDocument({url:r.url,isEvalSupported:false});
      try{
        const doc=await task.promise;
        for(let i=1;i<=doc.numPages;i++){
          if(run!==generation)return;
          $('status').textContent=r.title+' · '+i+' / '+doc.numPages;
          const page=await doc.getPage(i);
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(1440/base.width,2040/base.height)});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          if(run!==generation)return;
          const img=el('img','print-pdf');
          img.src=canvas.toDataURL('image/jpeg',.94);
          img.alt=r.title;
          sheet('attachment').replaceChildren(img);
          canvas.width=0;
        }
      }catch{throw Error('PDF inaccessible — '+r.title+'. Vérifiez ce support dans Thèmes.')}
      finally{await task.destroy()}
    }
  }
  async function render() {
    const run = generation;
    if (!data) return;
    try {
      await document.fonts.ready;
      if (run !== generation) return;
      if ($('kind').value === 'all') await bundle(run);
      else if ($('kind').value === 'plan') plan();
      else if (!chosen.length) throw Error('Sélectionnez au moins une carte.');
      else if ($('kind').value === 'bingo') bingo();
      else flashcards();
      const images = preview.querySelectorAll('img');
      if (images.length) {
        try {
          await Promise.all(Array.from(images, img => img.decode()));
        } catch {
          throw Error('Une image ne se charge pas. Vérifiez la sélection.');
        }
      }
      if (run !== generation) return;
      $('empty').hidden = true;
      showPage(0);
      $('status').textContent = plural(preview.childElementCount, 'feuille') + ' A4 · impression recto';
      $('print').disabled = false;
    } catch (e) {
      if (run === generation) reset(e.message, true);
    }
  }

  function update() {
    if (!data) return;
    const isBingo = $('kind').value === 'bingo';
    const isPlan = $('kind').value === 'plan';
    const all = $('kind').value==='all';
    $('all-note').hidden=!all;
    const isCards = $('kind').value === 'cards'||(all&&cards.length);
    const byImage = $('layout').value === 'image';
    const large = $('layout').value === 'large';
    $('layout-settings').hidden = !isCards;
    $('cards-settings').hidden = !isCards || !large;
    $('sets-settings').hidden = !isCards || large;
    $('image-settings').hidden = !isCards || !byImage;
    $('quantity-label').textContent = byImage ? 'Exemplaires par image' : 'Nombre d’élèves';
    $('bingo-settings').hidden = $('quantity-settings').hidden = $('generate').hidden = !isBingo;
    $('selection').hidden = $('words-settings').hidden = isPlan || (all && !cards.length);
    $('notes-settings').hidden = !isPlan || !data.notes;
    if (!isPlan) $('show-notes').checked = false;
    const params = new URLSearchParams({[source]: data.id, kind: $('kind').value});
    history.replaceState(null, '', '?' + params);
    reset('Actualisation de l’aperçu…');
    timer = setTimeout(render, 110);
  }
  function choose(indices) {
    const lastImage = $('image').value;
    $('image').replaceChildren(new Option('Toutes · une planche par image', 'all'));
    for (const i of indices) $('image').append(new Option(cards[i].label, String(i)));
    if (indices.some(i => String(i) === lastImage)) $('image').value = lastImage;
    chosen = indices.map(i => cards[i]);
    $('selection-note').textContent = chosen.length + ' / ' + plural(cards.length, 'carte');
    savedChoices.set(source + data.id, indices);
    update();
  }
  const checkboxes = () => Array.from($('pictures').querySelectorAll('input'));
  function tally() {
    const n = checkboxes().filter(cb => cb.checked).length;
    $('total').textContent = plural(n, 'carte');
    $('confirm').disabled = !n;
  }
  $('edit-selection').onclick = () => {
    $('pictures').replaceChildren();
    for (const c of cards) {
      const label = el('label');
      const img = el('img');
      img.src = c.image;
      img.alt = '';
      const check = el('input');
      check.type = 'checkbox';
      check.checked = chosen.includes(c);
      label.append(img, check, el('span', '', c.label));
      $('pictures').append(label);
    }
    tally();
    $('picker').returnValue = '';
    $('picker').showModal();
  };
  $('pictures').onchange = tally;
  for (const choice of ['all', 'none']) {
    $(choice).onclick = () => {
      checkboxes().forEach(cb => { cb.checked = choice === 'all'; });
      tally();
    };
  }
  $('picker').onclose = () => {
    if ($('picker').returnValue === 'confirm') {
      choose(checkboxes().flatMap((cb, i) => cb.checked ? [i] : []));
    }
  };
  $('options').oninput = update;
  $('generate').onclick = update;
  $('print').onclick = () => window.print();

  async function get(url) {
    const res = await fetch(url);
    if (!res.ok) throw Error('Support indisponible. Rechargez la page ou choisissez une autre source.');
    return res.json();
  }
  async function load() {
    const request = ++loading;
    const id = $('theme').value;
    sourceIds[source] = id;
    data = null;
    $('origin').hidden = true;
    $('show-notes').checked = false;
    $('options').disabled = true;
    reset('Chargement…');
    try {
      const isLesson = source === 'lesson';
      const [details, library] = isLesson
        ? [await get('/api/curriculum/lessons/' + id), null]
        : await Promise.all([get('/api/themes/' + id), get('/api/lesson/' + id)]);
      if (request !== loading) return;
      data = details;
      cards = data.cards || [];
      $('options').disabled = false;
      const options = $('kind').options;
      options[3].disabled = options[3].hidden = options[2].disabled = options[2].hidden = !isLesson;
      options[0].disabled = options[1].disabled = !cards.length;
      if (!isLesson && ['plan','all'].includes($('kind').value)) $('kind').value = 'cards';
      if (isLesson && !cards.length && $('kind').value!=='all') $('kind').value = 'plan';
      $('origin').href = (isLesson ? '/lesson.html?id=' : '/themes.html?theme=') + id;
      $('origin').textContent = isLesson ? '← Ouvrir la séance' : '← Ouvrir le thème';
      $('origin').hidden = false;
      window.dispatchEvent(new CustomEvent(isLesson ? 'lessonchange' : 'themechange', {
        detail: {id, key: data.key, name: data.name || data.title}
      }));
      $('image').replaceChildren();
      const selected = library?.selected;
      const all = cards.map((_, i) => i);
      const indices = selected ? all.filter(i => selected.includes(cards[i].file || cards[i].id)) : [];
      choose(savedChoices.get(source + id) || (indices.length >= 2 ? indices : all));
    } catch (e) {
      if (request === loading) reset(e.message, true);
    }
  }
  function activate(key) {
    source = key;
    for (const name of ['theme', 'lesson']) {
      $(name + '-source').setAttribute('aria-pressed', name === key);
    }
    const choices = sourceLists[key];
    $('theme').replaceChildren(...choices.map(c => new Option(c.label, c.id)));
    if (choices.some(c => c.id === sourceIds[key])) $('theme').value = sourceIds[key];
    if (!choices.length) {
      loading++;
      data = null;
      $('theme').disabled = $('options').disabled = true;
      $('origin').hidden = false;
      $('origin').href = key === 'theme' ? '/themes.html?new=1' : '/lesson.html';
      $('origin').textContent = key === 'theme' ? 'Créer un thème' : 'Préparer une séance';
      reset(key === 'theme' ? 'Aucun thème disponible.' : 'Aucune séance enregistrée.');
      return;
    }
    $('theme').disabled = false;
    load();
  }
  $('theme').onchange = load;
  try {
    const [catalog, course] = await Promise.all([get('/api/themes'), get('/api/curriculum')]);
    sourceLists.theme = catalog.themes.map(t => ({id: t.id, label: t.name}));
    const sequences = new Map(course.sequences.map(seq => [seq.id, seq.title]));
    sourceLists.lesson = course.lessons.map(l => ({
      id: l.id, label: [l.title, sequences.get(l.sequence_id)].filter(Boolean).join(' · ')
    }));
    $('theme-source').onclick = () => { if (source !== 'theme') activate('theme'); };
    $('lesson-source').onclick = () => { if (source !== 'lesson') activate('lesson'); };
    const mode = query.get('kind');
    if (['all','plan', 'bingo', 'cards'].includes(mode)) $('kind').value = mode;
    try { sourceIds.theme ||= sessionStorage.getItem('active-theme'); } catch {}
    activate(sourceIds.lesson || mode === 'plan' ? 'lesson' : 'theme');
  } catch (e) {
    reset(e.message, true);
  }
});
