'use strict';

window.CurriculumUI = {
  api:V24.api,
  sequenceState(lessons) {
    if (!lessons.length) return 'À préparer';
    if (lessons.every(l => l.status === 'Réalisée')) return 'Réalisée';
    if (lessons.some(l => l.status === 'À préparer')) return 'À préparer';
    if (lessons.some(l => l.status !== 'Prête')) return 'En cours';
    return 'Prête';
  },
  el(tag,text,attrs={}) {
    const node = document.createElement(tag);
    if (text !== null && text !== undefined) node.textContent = text;
    Object.entries(attrs).forEach(([name,value]) => node.setAttribute(name,value));
    return node;
  },
  link(text,href) {
    return CurriculumUI.el('a',text,{href,class:'button'});
  },

  // The sequence uses ordered copies, leaving files and theme catalogues unchanged.
  resources(host,initial=[],themes=[],preferred) {
    const U = CurriculumUI;
    const el = U.el;
    const items = initial.map(r => ({...r}));
    const read = () => items.map(r => ({...r}));
    const chosen = el('div',null,{class:'prep-picked'});
    const bank = el('select',null,{'aria-label':'Thème des ressources',id:'resource-bank'});
    for (const t of themes) bank.append(el('option',t.name,{value:t.id}));
    const available = el('div',null,{class:'prep-available'});
    const message = el('p','',{class:'prep-note',role:'status'});
    const labels = {song:'Chanson ou son',video:'Vidéo',game:'Jeu',prep:'Document',other:'Ressource'};
    let options = [];
    let request = 0;

    function command(icon,label,fn) {
      const button = el('button',null,{type:'button',title:label,'aria-label':label});
      button.append(V24.icon(icon));
      button.onclick = fn;
      return button;
    }

    function changed(focus) {
      draw();
      host.dispatchEvent(new Event('change',{bubbles:true}));
      if (focus) {
        const [i, command] = focus;
        const buttons = chosen.children[i]?.querySelectorAll('button');
        const next = buttons?.[command];
        if (next && !next.disabled) next.focus({preventScroll:true});
        else (buttons?.[2] || bank).focus({preventScroll:true});
      }
    }

    function caption(r,theme) {
      const info = el('div',null,{class:'prep-info'});
      const label = /\.pdf($|[?#])/i.test(r.url) ? 'PDF' : labels[r.kind];
      const link = el('a',r.title,{href:r.url,rel:'noopener noreferrer',target:'_blank',title:'Ouvrir dans un nouvel onglet'});
      info.append(link,el('small',[theme,label,r.local ? 'Fichier local' : 'En ligne'].filter(Boolean).join(' · ')));
      return info;
    }

    function draw() {
      chosen.replaceChildren();
      items.forEach((r, i) => {
        const row = el('div',null,{class:'prep-item'});
        const name = themes.find(t=>t.id===r.theme_id)?.name;
        row.append(caption(r,name));
        for (const [label,icon,delta] of [['Monter','ArrowUp',-1],['Descendre','ArrowDown',1]]) {
          const move = command(icon,label+' '+r.title,() => {
            [items[i],items[i+delta]] = [items[i+delta],items[i]];
            changed([i+delta,delta<0 ? 0 : 1]);
          });
          move.disabled = !items[i+delta];
          row.append(move);
        }
        row.append(command('X','Retirer '+r.title,() => {
          items.splice(i,1);
          changed([Math.min(i,items.length-1),2]);
        }));
        chosen.append(row);
      });

      available.replaceChildren();
      for (const r of options) {
        const row = el('div',null,{class:'prep-item'});
        const selected = items.some(item => item.url === r.url);
        const fav = command('Star','Favori · '+r.title,async e => {
          e.stopPropagation();
          try {
            await V24.toggleFav(r.url);
            fav.setAttribute('aria-pressed',String(V24.isFav(r.url)));
          } catch (error) {
            message.textContent = error.message;
          }
        });
        fav.setAttribute('aria-pressed',String(V24.isFav(r.url)));
        const add = command(selected ? 'Check' : 'Plus', (selected ? 'Déjà retenue · ' : 'Choisir ')+r.title,() => {
          items.push({...r, theme_id:bank.value});
          changed([items.length-1,2]);
        });
        add.disabled = selected;
        row.append(caption(r),fav,add);
        available.append(row);
      }
    }

    async function refresh() {
      const turn = ++request;
      const id = bank.value;
      options = [];
      available.replaceChildren();
      message.textContent = id ? 'Chargement…' : 'Créez un thème pour y déposer des ressources.';
      if (!id) return;
      try {
        const data = await U.api('/api/lesson/'+id);
        if (turn !== request) return;
        options = [...(data.resources || [])];
        options.sort((a,b) => Number(V24.isFav(b.url))-Number(V24.isFav(a.url)));
        message.textContent = options.length ? '' : 'Aucune ressource dans ce thème.';
        draw();
      } catch (error) {
        if (turn === request) message.textContent = error.message;
      }
    }
    bank.onchange = event => {event.stopPropagation();refresh();};
    bank.oninput = event => event.stopPropagation();
    read.select = id => {
      if (themes.some(t=>t.id===id)) bank.value = id;
      refresh();
    };
    host.append(chosen,el('label','Choisir dans le thème',{for:'resource-bank'}),bank,message,available);
    draw();
    read.select(preferred);
    return read;
  },

  showResources(host,items) {
    for (const r of items) {
      const box = CurriculumUI.el('article',null,{class:'resource'});
      box.append(CurriculumUI.el('h3',r.title));
      if (r.local && ['song','video'].includes(r.kind)) {
        const media = CurriculumUI.el(r.kind==='song'?'audio':'video',null,{src:r.url,controls:'',preload:'none'});
        box.append(media);
      }
      const link = CurriculumUI.link(r.local ? 'Ouvrir le fichier' : 'Ouvrir en ligne ↗',r.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      box.append(link);
      if (r.notes) box.append(CurriculumUI.el('p',r.notes));
      host.append(box);
    }
  }
};
