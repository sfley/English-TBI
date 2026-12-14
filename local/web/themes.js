'use strict';
// Partagé entre la galerie, les flashcards et les ressources d'un thème.
window.ThemeUI = (() => {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const quantity = (n, name) => n + ' ' + name + (n > 1 ? 's' : '');
  function icon(name) {
    const svg = window.V24?.icon(name) || el('span');
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }
  function link(label, href, glyph, cls) {
    const a = el('a', label, cls);
    a.href = href;
    if (glyph) a.prepend(icon(glyph));
    return a;
  }
  function button(label, fn, glyph, cls) {
    const b = el('button', label, cls);
    b.type = 'button';
    if (glyph) b.prepend(icon(glyph));
    b.onclick = fn;
    return b;
  }
  function compact(label, fn, glyph) {
    const b = button('', fn, glyph, 'th-icon');
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  }
  let token;
  async function api(url, body, type='application/json') {
    if (body !== undefined && !token) token = (await api('/api/session')).token;
    const r = await fetch(url, body === undefined ? {} : {
      method:'POST', headers:{'X-Local-Token':token, 'Content-Type':type},
      body:type === 'application/json' ? JSON.stringify(body) : body
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error || 'Action impossible.');
    return data;
  }

  const categories = {
    cards:['Flashcards','Images'], media:['Multimédia','Video'],
    prep:['Fiches et documents','FileText'], other:['Liens','Link'], usage:['Séquences et séances','BookOpen']
  };
  function section(r) {
    if (r.local && /\.pdf$/i.test(r.url)) return 'prep';
    if (['video','song'].includes(r.kind)) return 'media';
    if (r.kind === 'other' && /^chanson/i.test(r.title)) return 'media';
    if (r.kind === 'game') return 'other';
    return r.kind;
  }
  // Les séances et séquences contiennent des copies. Un lien partagé ne compte
  // qu'une fois, même si plusieurs étapes d'une séance y font appel.
  function usage(theme, catalog, resource) {
    const urls = new Set((resource ? [resource] : theme.resources || []).map(r => r.url));
    const matches = r => {
      if (!r) return false;
      if (r.theme_id) return r.theme_id === theme.id && (!resource || urls.has(r.url));
      return urls.has(r.url);
    };
    const uses = item => (item.resources || []).some(matches) ||
      (item.steps || []).some(step => matches(step.resource));
    const common = new Set(catalog.sequences.filter(uses).map(s => s.id));
    const lessons = catalog.lessons.filter(l => common.has(l.sequence_id) || uses(l) ||
      (!resource && l.sources?.some(s => s.theme_id === theme.id)));
    const ids = new Set(lessons.map(l => l.sequence_id));
    const sequences = catalog.sequences.filter(s => ids.has(s.id) || common.has(s.id) ||
      (!resource && s.theme_id === theme.id));
    return {lessons, sequences};
  }
  function describe({lessons, sequences}) {
    return quantity(sequences.length, 'séquence') + ' et ' + quantity(lessons.length, 'séance');
  }

  function detailHeader(t, tab, catalog) {
    const back = link('Mes thèmes', '/themes.html', 'ArrowLeft', 'th-back');
    const line = el('div', null, 'th-line th-heading');
    const h = el('h1', t?.name || 'Nouveau thème');
    const actions = el('div', null, 'th-actions');
    line.append(h, actions);
    const header = $('theme-head');
    header.replaceChildren(back, line);
    if (!t) return;
    document.title = t.name + ' · English TBI';
    const id = t.id;
    const teach = link('En classe','/class.html?theme='+id,'MonitorPlay','button');
    teach.id = 'play-theme';
    const print = link('Imprimer','/print.html?theme='+id,'Printer','button');
    print.id = 'print-link';
    actions.append(print, teach, link('Préparer une séance','/lesson.html?theme='+id,'Plus','button primary'));
    const tabs = el('nav', null, 'th-tabs');
    tabs.setAttribute('aria-label','Contenu du thème');
    const used = usage(t,catalog);
    for (const [k,[label,glyph]] of Object.entries(categories)) {
      const href = k === 'cards' ? '/themes.html?theme='+id : '/session.html?theme='+id+'&tab='+k;
      const a = link(label,href,glyph);
      if (tab === k) a.setAttribute('aria-current','page');
      const count = k === 'cards' ? t.count : k === 'usage' ? null :
        (t.resources || []).filter(r => section(r) === k).length;
      if (count) a.append(el('span',String(count),'th-amount'));
      if (k === 'usage') a.title = describe(used);
      tabs.append(a);
    }
    header.append(tabs);
    window.dispatchEvent(new CustomEvent('themechange',{detail:t}));
  }

  function menu(t, used, onCommand) {
    const more = el('details', null, 'th-more');
    const summary = el('summary');
    summary.setAttribute('aria-label','Actions du thème '+t.name);
    summary.title = 'Actions du thème';
    summary.append(icon('Ellipsis'));
    const items = el('div');
    const edit = link('Modifier','/themes.html?theme='+t.id+'&edit=1','Pencil');
    edit.dataset.editTheme = t.id;
    const exp = link('Exporter les cartes','/api/themes/'+t.id+'/export','Download');
    exp.download = 'theme.zip';
    exp.title = 'ZIP contenant les flashcards et leurs sons';
    items.append(edit, button('Dupliquer',()=>onCommand(t,used,'duplicate'),'Copy'));
    if (t.count) items.append(exp);
    items.append(button('Supprimer',()=>onCommand(t,used,'delete'),'Trash2','th-danger'));
    more.append(summary, items);
    more.addEventListener('click',e => {
      if (!summary.contains(e.target)) more.open = false;
    });
    return more;
  }
  function tile(t, used, i, onCommand) {
    const base = '/session.html?theme='+t.id+'&tab=';
    const edit = '/themes.html?theme='+t.id;
    const card = el('article', null, 'theme-item th-tile tone-'+(i%4));
    const art = link('',edit,null,'th-art');
    art.setAttribute('aria-label','Ouvrir le thème '+t.name);
    const imgs = (t.covers || []).slice(0,3);
    for (const url of imgs) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = url;
      art.append(img);
    }
    if (!imgs.length) art.append(icon('Images'));
    const body = el('div',null,'th-info');
    const title = el('h2');
    title.append(link(t.name,edit));
    const counts = el('div',null,'th-counts');
    counts.append(link(quantity(t.count,'flashcard'),edit,'Images'),
      link(quantity((t.resources||[]).length,'ressource'),base+'all','FolderOpen'));
    const stats = el('div',null,'th-counts th-usage');
    stats.append(link(quantity(used.sequences.length,'séquence'),base+'usage','BookOpen'),
      link(quantity(used.lessons.length,'séance'),base+'usage#lessons','Clock3'));
    const foot = el('div',null,'th-line');
    const open = link('Ouvrir',edit,'ArrowRight','button th-open');
    open.setAttribute('aria-label','Ouvrir '+t.name);
    foot.append(open,menu(t,used,onCommand));
    body.append(title,counts,stats);
    if(t.missing?.length) body.append(link(t.missing.length+(t.missing.length===1?' fichier manquant':' fichiers manquants'),base+'all','FolderOpen','th-missing'));
    body.append(foot);
    card.append(art,body);
    return card;
  }
  async function gallery() {
    const notify = (text,error=false) => {
      $('library-message').textContent = text;
      $('library-message').classList.toggle('error',error);
    };
    let rows = [], filter = false, busy = false;
    const fold = value => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    function show() {
      const query = fold($('search').value.trim());
      const shown = rows.filter(r => (!filter || !r.used.lessons.length && !r.used.sequences.length) &&
        fold(r.theme.name).includes(query));
      $('themes').replaceChildren(...shown.map(r => r.card));
      $('total').textContent = String(shown.length);
      $('empty').hidden = !!shown.length;
      $('empty').textContent = rows.length ? 'Aucun thème ne correspond à ce filtre.' :
        'Créez un thème ou importez vos flashcards pour commencer.';
      $('all').setAttribute('aria-pressed',String(!filter));
      $('unused').setAttribute('aria-pressed',String(filter));
    }
    async function load() {
      const [data, catalog] = await Promise.all([api('/api/themes'),api('/api/curriculum')]);
      rows = data.themes.map((theme,i) => {
        const used = usage(theme,catalog);
        return {theme,used,card:tile(theme,used,i,onCommand)};
      });
      const warnings = [...(data.warnings||[]), ...(catalog.warnings||[])];
      notify(warnings.join('\n'), !!warnings.length);
      show();
    }
    async function onCommand(t,used,action) {
      if (busy) return;
      if (action === 'delete' && !confirm('Déplacer « '+t.name+' » dans la corbeille ?\nUtilisation dans '+
        describe(used)+'. Les préparations enregistrées seront conservées.')) return;
      busy = true;
      try {
        const result = await api('/api/theme-action',{action,id:t.id});
        if (action === 'duplicate') location.assign('/themes.html?theme='+result.id+'&edit=1');
        else { await load(); notify('« '+t.name+' » a été placé dans la corbeille.'); }
      } catch (e) { notify(e.message,true); }
      finally { busy = false; }
    }
    $('search').oninput = show;
    $('all').onclick = () => { filter = false; show(); };
    $('unused').onclick = () => { filter = true; show(); };
    $('import').onclick = () => $('import-theme').click();
    $('import-theme').onchange = async e => {
      const file = e.target.files[0];
      if (!file || busy) return;
      busy = true;
      try {
        if (file.size > 50*1024*1024) throw Error('ZIP trop volumineux (50 Mo maximum).');
        notify('Import en cours…');
        const result = await api('/api/import',await file.arrayBuffer(),'application/zip');
        location.assign('/themes.html?theme='+result.id);
      } catch (err) { notify(err.message,true); }
      finally { busy = false; e.target.value = ''; }
    };
    document.addEventListener('click', e => {
      document.querySelectorAll('.th-more[open]').forEach(menu => {
        if (!menu.contains(e.target)) menu.open = false;
      });
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') document.querySelectorAll('.th-more[open]').forEach(menu => {
        menu.open = false; menu.querySelector('summary').focus();
      });
    });
    try { await load(); } catch(e) { notify(e.message,true); }
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-th-icon]').forEach(e => e.prepend(icon(e.dataset.thIcon)));
    if ($('themes')) gallery();
  });
  return { $, el, api, link, icon, button, compact, detailHeader, categories, section, usage, describe, quantity };
})();
