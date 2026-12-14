'use strict';
document.addEventListener('DOMContentLoaded', async () => {
  const { $, el, api, link, icon, compact, detailHeader, categories, section, usage, describe, quantity } = ThemeUI;
  const query = new URLSearchParams(location.search);
  const tab = ['video','song','prep','other','usage','selection'].includes(query.get('tab')) ? query.get('tab') : 'all';
  const form = $('resource-form');
  const dialog = $('resource-dialog');
  let theme, catalog, editing, favorites = false, busy = false;
  function message(text,error=false) {
    $('message').textContent = text;
    $('message').classList.toggle('error',error);
  }
  function stop(except=null) {
    document.querySelectorAll('audio,video').forEach(m => { if (m !== except) m.pause(); });
  }
  document.addEventListener('play',e=>stop(e.target),true);
  window.addEventListener('pagehide',()=>stop());

  function references(used, target) {
    function lessonLink(l) {
      const row = link(l.title,'/lesson.html?id='+l.id,'Clock3','th-lesson');
      row.append(el('small',l.duration+' min · '+l.status),icon('ChevronRight'));
      return row;
    }
    for (const s of used.sequences) {
      const block = el('details',null,'th-group');
      const items = used.lessons.filter(l => l.sequence_id === s.id);
      block.open = used.sequences.length <= 2;
      const title = el('summary',s.title);
      title.append(el('small',quantity(items.length,'séance')));
      block.append(title,link('Modifier la séquence','/sequence.html?id='+s.id,'Pencil','th-back'));
      items.forEach(item=>block.append(lessonLink(item)));
      target.append(block);
    }
    const independent = used.lessons.filter(l => !l.sequence_id);
    if (independent.length) {
      const block = el('section',null,'th-group');
      block.append(el('h3','Séances indépendantes'));
      independent.forEach(item=>block.append(lessonLink(item)));
      target.append(block);
    }
    if (!used.sequences.length && !used.lessons.length) {
      target.append(el('p','Ce thème n’est associé à aucune préparation.','th-blank'));
    }
  }

  function showForm(item=null) {
    stop();
    editing = item;
    form.reset();
    $('modal-title').textContent = item ? 'Modifier la ressource' : 'Ajouter une ressource';
    $('kind').value = item ? (item.kind === 'game' ? 'game' : section(item)) : tab === 'all' ? 'other' : tab;
    $('mode').value = $('kind').value === 'prep' ? 'file' : 'link';
    $('title').value = item?.title || '';
    $('notes').value = item?.notes || '';
    $('resource-status').textContent = '';
    $('mode-row').hidden = !!item;
    syncMode();
    dialog.showModal();
    $('title').focus();
  }
  function syncMode() {
    const file = $('mode').value === 'file';
    $('url-row').hidden = $('url').disabled = !!editing || file;
    $('file-row').hidden = $('file').disabled = !!editing || !file;
  }
  $('mode').onchange = syncMode;
  $('close').onclick = $('cancel').onclick = () => { if (!busy) dialog.close(); };
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  $('file').onchange = () => {
    const f = $('file').files[0];
    if (!f) return;
    if (!$('title').value.trim()) $('title').value = f.name.replace(/\.[^.]*$/,'').slice(0,120);
    const kind = {mp3:'song',ogg:'song',webm:'video',mp4:'video',pdf:'prep'}[f.name.split('.').pop().toLowerCase()];
    if (kind) $('kind').value = kind;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const values = {theme:theme.id, title:$('title').value.trim(), kind:$('kind').value, notes:$('notes').value};
    $('submit-resource').disabled = true;
    $('resource-status').textContent = 'Enregistrement…';
    try {
      let result;
      if (editing) {
        result = await api('/api/resource-action',{...values,action:'edit',url:editing.url});
      } else {
        const mode = $('mode').value;
        let data = $('url').value.trim(), ext = '';
        if (mode === 'file') {
          const file = $('file').files[0];
          if (!file || !file.size || file.size > 64*1024*1024) throw Error('Choisissez un fichier non vide de 64 Mo maximum.');
          ext = file.name.split('.').pop().toLowerCase();
          data = await file.arrayBuffer();
        } else if (theme.resources.some(item=>item.url===data)) {
          throw Error('Cette adresse est déjà dans le thème.');
        }
        const params = new URLSearchParams({...values,mode,ext});
        result = await api('/api/resource?'+params,data,'application/octet-stream');
      }
      theme.resources = result.resources;
      dialog.close();
      favorites = false;
      const saved = editing ? result.resources.find(r=>r.url===editing.url) : result.resources.at(-1);
      const group = section(saved || values);
      if (tab !== 'all' && tab !== group) {
        location.assign('/session.html?theme='+theme.id+'&tab='+group);
        return;
      }
      render();
      message('Ressource enregistrée.');
    } catch (err) { $('resource-status').textContent = err.message; }
    finally { busy = false; $('submit-resource').disabled = false; }
  };

  async function remove(item, used) {
    if (busy || !confirm('Retirer « '+item.title+' » du thème ?\nUtilisation dans '+describe(used)+'. Les préparations enregistrées conserveront leur copie.')) return;
    busy = true;
    try {
      const result = await api('/api/resource-action',{theme:theme.id,action:'delete',url:item.url});
      theme.resources = result.resources;
      render();
      message('Ressource retirée du thème.');
    } catch (e) { message(e.message,true); }
    finally { busy = false; }
  }

  function resourceRow(item) {
    const used = usage(theme,catalog,item);
    const type = section(item);
    const box = el('article',null,'th-resource');
    const row = el('div',null,'th-line');
    const info = el('div',null,'th-summary');
    const badge = el('span',null,'th-badge');
    badge.append(icon(categories[type]?.[1] || 'Link'));
    const caption = el('div');
    caption.append(el('h3',item.title));
    const label = item.local ? item.url.split('.').pop().toUpperCase()+' · Sur cet ordinateur' :
      'Internet nécessaire · '+new URL(item.url).hostname;
    caption.append(el('small',label));
    info.append(badge,caption);
    const fav = compact('Ajouter aux favoris',async () => {
      await V24.toggleFav(item.url);
      if (favorites) render(); else state();
    },'Star');
    function state() {
      const active = V24.isFav(item.url);
      fav.setAttribute('aria-pressed',String(active));
      fav.title = active ? 'Retirer des favoris' : 'Ajouter aux favoris';
      fav.setAttribute('aria-label',fav.title);
    }
    state();
    const actions = el('div',null,'th-actions');
    const open = link(item.local ? 'Ouvrir' : 'Voir en ligne',item.url,'ExternalLink','button');
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    const del = compact('Retirer du thème',()=>remove(item,used),'Trash2');
    del.classList.add('th-danger');
    actions.append(open,fav,compact('Modifier la ressource',()=>showForm(item),'Pencil'),del);
    row.append(info,actions);
    box.append(row);
    if (item.local && /\.(mp3|mp4|ogg|webm)$/i.test(item.url)) {
      const media = el(/\.(mp4|webm)$/i.test(item.url) ? 'video' : 'audio');
      media.controls = true;
      media.preload = 'none';
      media.src = item.url;
      box.append(media);
    }
    if (item.notes) box.append(el('p',item.notes,'th-help'));
    if (used.sequences.length || used.lessons.length) {
      const details = el('details',null,'th-uses');
      details.append(el('summary',describe(used)));
      references(used,details);
      box.append(details);
    } else box.append(el('small','Aucune préparation associée','th-uses'));
    return box;
  }
  function render() {
    stop();
    detailHeader(theme,tab,catalog);
    $('library').hidden = false;
    $('heading').textContent = categories[tab]?.[0] || 'Toutes les ressources';
    $('favorites').setAttribute('aria-pressed',String(favorites));
    const items = theme.resources.filter(r => (tab === 'all' || section(r) === tab) &&
      (!favorites || V24.isFav(r.url)));
    $('resources').replaceChildren(...items.map(resourceRow));
    if (!items.length) $('resources').append(el('p', favorites ? 'Aucun favori dans cette rubrique.' :
      'Aucune ressource dans cette rubrique. Utilisez « Ajouter » pour commencer.','th-blank'));
  }

  async function quick() {
    const [data,lesson] = await Promise.all([api('/api/themes/'+theme.id),api('/api/lesson/'+theme.id)]);
    const cards = data.cards;
    if (cards.length < 2) { message('Ajoutez au moins deux flashcards avant de préparer une sélection.'); return; }
    $('quick').hidden = false;
    $('games').href = '/app/?theme='+encodeURIComponent(data.key);
    $('number').max = cards.length;
    $('number').value = Math.min(6,cards.length);
    const inputs = [];
    function count() {
      const n = inputs.filter(cb=>cb.checked).length;
      $('count').textContent = n+' / '+cards.length+' cartes';
      $('apply').disabled = n < 2;
    }
    for (const c of cards) {
      const label = el('label');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.value = c.file || c.id;
      cb.checked = !lesson.selected || lesson.selected.includes(cb.value);
      cb.onchange = () => {count(); message('Validez pour appliquer la sélection.');};
      inputs.push(cb);
      const img = el('img');
      img.src = c.image;
      img.alt = '';
      label.append(cb,img,el('span',c.label));
      $('choices').append(label);
    }
    count();
    function pick(n) {
      const shuffled = inputs.slice();
      for (let i=shuffled.length-1;i>0;i--) {
        const j = Math.floor(Math.random()*(i+1));
        [shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]];
      }
      shuffled.forEach((cb,i)=>cb.checked = i<n);
      count();
      message('Validez pour appliquer la sélection.');
    }
    $('all').onclick = () => pick(cards.length);
    $('none').onclick = () => pick(0);
    $('choose').onclick = () => {
      const n = Number($('number').value);
      if (!Number.isInteger(n) || n<2 || n>cards.length) return message('Choisissez entre 2 et '+cards.length+' cartes.',true);
      pick(n);
    };
    $('apply').onclick = async () => {
      const selected = inputs.filter(cb=>cb.checked).map(cb=>cb.value);
      try {
        await api('/api/lesson?theme='+theme.id,{selected:selected.length===cards.length?null:selected});
        message('Sélection enregistrée pour les jeux et l’impression.');
      } catch (e) { message(e.message,true); }
    };
  }
  $('add').onclick = () => showForm();
  $('favorites').onclick = () => { favorites = !favorites; render(); };
  try {
    const [themes,plans] = await Promise.all([api('/api/themes'),api('/api/curriculum')]);
    catalog = plans;
    theme = themes.themes.find(t=>t.id===query.get('theme'));
    if (!theme) throw Error('Choisissez un thème dans « Mes thèmes ».');
    if (!theme.resources) theme.resources = (await api('/api/lesson/'+theme.id)).resources || [];
    if (tab === 'usage') {
      detailHeader(theme,tab,catalog);
      $('references').hidden = false;
      $('sequence').href = '/sequence.html?theme='+theme.id;
      references(usage(theme,catalog),$('linked'));
    } else if (tab === 'selection') {
      detailHeader(theme,'cards',catalog);
      await quick();
    } else render();
  } catch (e) { message(e.message,true); }
});
