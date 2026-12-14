'use strict';

(async () => {
  const U = CurriculumUI;
  const $ = id => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const id = query.get('id');
  const key = 'sequence-'+(id || 'new');
  const fields = ['title', 'level', 'objective', 'notes'];
  const selector = $('sequence-theme');
  let timer, saving = false, revision = 0, pending = false;
  try {
    $('back').prepend(V24.icon('ArrowLeft'));
    $('save').prepend(V24.icon('Save'));
    if (id) {
      $('page-title').textContent = 'Modifier la séquence';
      $('back').href = '/?sequence='+id;
    }
    const [existing, draft, catalog, curriculum] = await Promise.all([
      id ? U.api('/api/curriculum/sequences/'+id) : {},
      V24.readDraft(key),
      U.api('/api/themes'),
      id ? U.api('/api/curriculum') : {lessons:[]}
    ]);
    const recover = draft && query.get('draft')===key;
    const initial = recover ? draft : existing;
    const {themes} = catalog;
    const state = U.sequenceState(curriculum.lessons.filter(l => l.sequence_id === id));
    $('status').value = state;
    $('status').dataset.state = state;
    for (const field of fields) if (initial[field] !== undefined) $(field).value = initial[field];
    for (const theme of themes) selector.append(U.el('option',theme.name,{value:theme.id}));
    const preferred = initial.theme_id || (!id && !recover ? query.get('theme') : '');
    if (preferred && !themes.some(t=>t.id===preferred) && initial.theme_id) {
      selector.append(U.el('option','Thème indisponible',{value:preferred}));
    }
    if (preferred && [...selector.options].some(o=>o.value===preferred)) selector.value = preferred;
    const resources = U.resources($('resources'),initial.resources || [],themes,selector.value);
    selector.onchange = () => resources.select(selector.value);

    function payload() {
      const current = {id,theme_id:selector.value || null,position:existing.position || 0,resources:resources()};
      for (const field of fields) current[field] = $(field).value;
      return current;
    }

    async function flush() {
      clearTimeout(timer);
      if (!pending || saving) return;
      const version = revision;
      try {
        await V24.draft(key,payload());
        if (version === revision) {
          pending = false;
          $('draft-note').textContent = 'Brouillon enregistré sur cet ordinateur';
        }
      } catch (error) {
        $('draft-note').textContent = 'Brouillon non enregistré. '+error.message;
      }
    }

    function changed() {
      pending = true;
      revision++;
      $('draft-note').textContent = 'Enregistrement du brouillon…';
      clearTimeout(timer);
      timer = setTimeout(flush,350);
    }

    $('editor').addEventListener('input',changed);
    $('editor').addEventListener('change',changed);
    document.addEventListener('click',async event => {
      const link = event.target.closest('a[href]');
      if (!link || link.target || link.origin !== location.origin || event.defaultPrevented ||
          event.ctrlKey || event.metaKey || event.shiftKey || (!pending && !saving)) return;
      event.preventDefault();
      if (saving) return;
      await flush();
      if (!pending && !saving) location.href = link.href;
    });
    document.addEventListener('visibilitychange',() => {
      if (document.hidden) flush();
    });
    window.addEventListener('beforeunload',event=>{
      if (pending || saving) {
        event.preventDefault();
        event.returnValue = '';
      }
    });

    $('editor').onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      saving = true;
      clearTimeout(timer);
      revision++;
      $('editor-fields').disabled = true;
      $('draft-note').textContent = 'Enregistrement de la séquence…';
      let saved;
      try {
        saved = await U.api('/api/curriculum/sequences', payload());
      } catch (error) {
        saving = false;
        $('editor-fields').disabled = false;
        $('message').textContent = error.message;
        $('message').scrollIntoView({block:'center'});
        changed();
        return;
      }
      pending = false;
      try {
        await V24.clearDraft(key);
      } catch (error) {
        alert('Séquence enregistrée. Le brouillon reste disponible. '+error.message);
      }
      saving = false;
      location.href = '/?sequence='+saved.id;
    };

    $('message').textContent = '';
    if (draft && !recover) {
      // There is one draft per existing sequence and one for a new sequence.
      // Let the teacher choose before writing over a previous draft.
      $('existing-draft').hidden = false;
      const params = new URLSearchParams(query);
      params.set('draft',key);
      $('recover').href = '/sequence.html?'+params;
      $('discard').onclick = async () => {
        if (!confirm('Supprimer ce brouillon définitivement ?')) return;
        try {
          await V24.clearDraft(key);
          $('existing-draft').hidden = true;
          $('editor-fields').disabled = false;
          $('title').focus();
        } catch (error) {
          $('message').textContent = error.message;
        }
      };
    } else {
      $('editor-fields').disabled = false;
      if (recover) $('draft-note').textContent = 'Brouillon repris';
    }
  } catch (error) {
    $('message').textContent = error.message;
  }
})();
