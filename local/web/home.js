'use strict';

(async () => {
  const U = CurriculumUI;
  const $ = id => document.getElementById(id);
  const el = U.el;
  const query = new URLSearchParams(location.search);
  const wanted = query.get('sequence');
  const collapsed = new Set();

  function iconLink(label, href, icon, style = '') {
    const link = U.link(label, href);
    link.classList.add(...style.split(' ').filter(Boolean));
    link.prepend(V24.icon(icon));
    return link;
  }

  function action(label, icon, fn, ariaLabel = label) {
    const button = el('button', label, {type:'button', 'aria-label':ariaLabel});
    button.prepend(V24.icon(icon));
    button.onclick = async () => {
      button.disabled = true;
      try {
        await fn();
      } catch (error) {
        $('message').textContent = error.message;
        $('message').scrollIntoView({block:'center'});
      } finally {
        button.disabled = false;
      }
    };
    return button;
  }

  // Native disclosures keep keyboard focus and the action links accessible.
  function closeMenus(except) {
    for (const menu of document.querySelectorAll('.prep-menu[open]')) {
      if (menu !== except) menu.open = false;
    }
  }
  document.addEventListener('click', event => {
    closeMenus(event.target.closest('summary')?.closest('.prep-menu'));
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelector('.prep-menu[open] summary')?.focus();
    closeMenus();
  });

  function menuFor(kind, item, extra = []) {
    const sequence = kind === 'sequences';
    const name = sequence ? 'sequence' : 'lesson';
    const menu = el('details', null, {class:'prep-menu'});
    const summary = el('summary', null, {'aria-label':'Autres actions pour '+item.title});
    summary.append(V24.icon('EllipsisVertical'));
    const panel = el('div', null, {class:'prep-popup'});
    if (sequence) panel.append(iconLink('Modifier la séquence', '/sequence.html?id='+item.id, 'Pencil'));
    const duplicate = action('Dupliquer', 'Copy', async () => {
      let target;
      if (!sequence) {
        const choices=(await U.api('/api/curriculum')).sequences.filter(s=>s.id!==item.sequence_id);
        if(choices.length){
          const dialog=el('dialog',null,{class:'transfer'});
          const select=el('select',null,{'aria-label':'Séquence de destination'});
          select.append(new Option('Même emplacement',''));
          for(const s of choices)select.append(new Option(s.title,s.id));
          dialog.append(el('h2','Dupliquer la séance'),select,action('Annuler','X',()=>dialog.close()),action('Dupliquer','Copy',()=>dialog.close('ok')));
          document.body.append(dialog);
          const closed=new Promise(resolve=>dialog.onclose=resolve);
          dialog.showModal();await closed;dialog.remove();
          if(dialog.returnValue!=='ok')return;
          target=select.value;
        }
      }
      const copy = await U.api('/api/curriculum/duplicate', {kind, id:item.id,target});
      location.href = '/'+name+'.html?id='+copy.id;
    }, 'Dupliquer '+item.title);
    const remove = action('Supprimer', 'Trash2', async () => {
      const text = sequence
        ? 'Placer la séquence « '+item.title+' » dans la corbeille ? Ses séances restent disponibles comme séances indépendantes avec leurs ressources.'
        : 'Placer la séance « '+item.title+' » dans la corbeille ?';
      if (!confirm(text)) return;
      await U.api('/api/curriculum/delete', {kind, id:item.id});
      if (sequence && wanted) location.href = '/';
      else location.reload();
    }, 'Supprimer '+item.title);
    remove.classList.add('danger');
    panel.append(...extra, duplicate, remove);
    menu.append(summary, panel);
    menu.ontoggle = () => {
      if (!menu.open) return;
      const rect = summary.getBoundingClientRect();
      menu.classList.toggle('opens-up', rect.bottom + panel.offsetHeight + 10 > innerHeight && rect.top > panel.offsetHeight + 90);
    };
    return menu;
  }

  function draftRow(draft) {
    const [kind, id] = draft.key.split('-');
    const params = new URLSearchParams({draft:draft.key});
    if (id !== 'new') params.set('id', id);
    const row = el('div', null, {class:'prep-draft'});
    const info = el('div', null, {class:'prep-info'});
    const type = kind === 'sequence' ? 'Séquence' : 'Séance';
    const date = new Date(draft.updated);
    const when = isNaN(date.getTime()) ? '' : ' · '+date.toLocaleString('fr-FR', {dateStyle:'short',timeStyle:'short'});
    info.append(el('strong', draft.title?.trim() || 'Sans titre'), el('small', type+when));
    row.append(info, iconLink('Reprendre','/'+kind+'.html?'+params,'Pencil','subtle'));
    row.append(action('', 'X', async () => {
      if (!confirm('Supprimer définitivement ce brouillon ? La version enregistrée reste disponible.')) return;
      await V24.clearDraft(draft.key);
      row.remove();
      $('drafts').hidden = !$('draft-list').childElementCount;
    }, 'Supprimer le brouillon '+(draft.title || type)));
    return row;
  }

  document.addEventListener('play', event => {
    document.querySelectorAll('audio,video').forEach(media => {
      if (media !== event.target) media.pause();
    });
  },true);
  window.addEventListener('pagehide',() => document.querySelectorAll('audio,video').forEach(media => media.pause()));

  try {
    $('back').prepend(V24.icon('ArrowLeft'));
    $('back').hidden = !wanted;
    $('new-free').prepend(V24.icon('Plus'));
    $('new-sequence').prepend(V24.icon('Plus'));
    $('trash-link').prepend(V24.icon('Trash2'));
    document.querySelector('.prep-search').prepend(V24.icon('Search'));
    const [data, catalog, drafts] = await Promise.all([
      U.api('/api/curriculum'),
      U.api('/api/themes'),
      U.api('/api/drafts').catch(() => null)
    ]);
    const themes = new Map(catalog.themes.map(t => [t.id, t.name]));
    const activeTheme = themes.has(query.get('theme')) ? query.get('theme') : '';
    if (activeTheme) {
      $('new-free').href += '?theme='+activeTheme;
      $('new-sequence').href += '?theme='+activeTheme;
    }
    const warnings = [...(data.warnings || [])];
    if (!drafts) warnings.push('Les brouillons sont temporairement indisponibles.');
    $('message').textContent = warnings.join('\n');
    for (const draft of drafts?.drafts || []) {
      if (!/^(sequence|lesson)-(new|[a-f0-9]{32})$/.test(draft.key)) continue;
      $('draft-list').append(draftRow(draft));
      $('drafts').hidden = false;
    }

    function lessonRow(lesson, group, seq) {
      const row = el('article', null, {class:'lesson-card'});
      const info = el('div', null, {class:'prep-info'});
      const index = group.indexOf(lesson);
      const resume = Number.isInteger(lesson.progress);
      const meta = [lesson.duration+' min', lesson.card_count+' cartes'];
      const resourceCount = new Set([...(seq?.resources || []), ...lesson.resources].map(r => r.url)).size;
      if (resourceCount) meta.push(resourceCount+' ressource'+(resourceCount>1 ? 's' : ''));
      if (resume) meta.push('Étape '+(lesson.progress+1));
      info.append(el('h3',lesson.title),el('small',meta.join(' · ')));
      const links = el('div', null, {class:'prep-actions'});
      const edit = iconLink('Modifier','/lesson.html?id='+lesson.id,'Pencil');
      const run = iconLink(resume ? 'Reprendre' : 'Lancer','/run.html?lesson='+lesson.id,'Play');
      run.classList.add('primary');
      const extra = [iconLink('Imprimer les supports','/print.html?lesson='+lesson.id+'&kind=all','Printer')];
      if (group.length > 1) {
        for (const [label, delta, icon] of [['Monter',-1,'ArrowUp'],['Descendre',1,'ArrowDown']]) {
          const move = action(label, icon, async () => {
            const ids = group.map(item => item.id);
            [ids[index], ids[index+delta]] = [ids[index+delta], ids[index]];
            await U.api('/api/curriculum/reorder', {sequence_id:seq?.id || null, ids});
            const first = data.lessons.indexOf(lesson);
            const second = data.lessons.indexOf(group[index+delta]);
            [data.lessons[first],data.lessons[second]] = [data.lessons[second],data.lessons[first]];
            draw();
            document.getElementById('row-'+lesson.id)?.querySelector('summary')?.focus();
          }, label+' '+lesson.title);
          move.disabled = !group[index+delta];
          extra.push(move);
        }
      }
      links.append(edit, run, menuFor('lessons',lesson,extra));
      row.id = 'row-'+lesson.id;
      row.append(info,links);
      return row;
    }

    function groupView(seq, group, visible) {
      const key = seq?.id || 'free';
      const section = el('section',null,{class:'sequence-card'});
      const header = el('header',null,{class:'prep-group-heading'});
      const name = seq?.title || 'Séances libres';
      const title = el('h2',null);
      const toggle = el('button',name,{type:'button','aria-controls':'rows-'+key});
      toggle.prepend(V24.icon('ChevronDown'));
      title.append(toggle);
      const info = el('div',null,{class:'prep-info'});
      const count = visible.length===group.length ? String(group.length) : visible.length+' sur '+group.length;
      const meta = [seq?.level,themes.get(seq?.theme_id),count+' séance'+(group.length > 1 ? 's' : '')];
      info.append(title,el('small',meta.filter(Boolean).join(' · ')));
      header.append(info);
      if (seq) {
        const params = new URLSearchParams({sequence:seq.id});
        if (seq.theme_id || activeTheme) params.set('theme',seq.theme_id || activeTheme);
        header.append(iconLink('Ajouter une séance','/lesson.html?'+params,'Plus','subtle'),menuFor('sequences',seq));
      }
      const list = el('div',null,{class:'lesson-list',id:'rows-'+key});
      if (seq?.objective) list.append(el('p',seq.objective,{class:'prep-objective'}));
      if (seq?.resources?.length) {
        const shared = el('details',null,{class:'prep-shared'});
        shared.append(el('summary','Ressources communes ('+seq.resources.length+')'));
        U.showResources(shared, seq.resources);
        list.append(shared);
      }
      for (const lesson of visible) list.append(lessonRow(lesson,group,seq));
      if (!group.length) list.append(el('p','Ajoutez une première séance à cette séquence.',{class:'prep-empty'}));
      function expand(open) {
        toggle.setAttribute('aria-expanded',String(open));
        list.hidden = !open;
      }
      expand(!collapsed.has(key));
      toggle.onclick = () => {
        if (list.hidden) collapsed.delete(key);
        else collapsed.add(key);
        expand(list.hidden);
      };
      header.onclick = event => {
        if (!event.target.closest('button,a,details')) toggle.click();
      };
      section.append(header,list);
      return section;
    }

    const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const groups = data.sequences.filter(seq => !wanted || seq.id === wanted);
    if (!wanted && data.lessons.some(l => !l.sequence_id)) groups.push(null);
    const hasEntries = groups.length > 0;
    document.querySelector('.prep-filters').hidden = !hasEntries;

    function draw() {
      const content = $('content');
      content.replaceChildren();
      const search = fold($('search').value.trim());
      for (const seq of groups) {
        const group = data.lessons.filter(l => (l.sequence_id || null) === (seq?.id || null));
        const includeGroup = fold([seq?.title,seq?.level,themes.get(seq?.theme_id),seq?.objective].join(' ')).includes(search);
        const visible = group.filter(l => {
          return includeGroup || fold([l.title,l.objective,...(l.sources || []).map(s=>themes.get(s.theme_id))].join(' ')).includes(search);
        });
        if (!visible.length && !includeGroup) continue;
        content.append(groupView(seq,group,visible));
      }
      if (!content.childElementCount) {
        const empty = el('section',null,{class:'prep-empty-state'});
        empty.append(V24.icon('BookOpen'));
        if (hasEntries) {
          empty.append(el('h2','Aucun résultat'),action('Effacer la recherche','X',()=>{
            $('search').value = '';
            draw();
          }));
        } else if (wanted) {
          empty.append(el('h2','Séquence introuvable'),U.link('Toutes mes préparations','/'));
        } else {
          empty.append(el('h2','Préparez votre première séance'),el('p','Créez une séquence pour regrouper plusieurs séances ou commencez par une séance libre.'));
        }
        content.append(empty);
      }
    }

    $('search').oninput = () => { collapsed.clear(); draw(); };
    draw();
  } catch (e) {
    $('message').textContent = e.message;
  }
})();
