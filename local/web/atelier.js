'use strict';
document.addEventListener('DOMContentLoaded', async () => {
  const { $, el, api, compact, icon, detailHeader, quantity } = ThemeUI;
  const model = {id:null, cards:[], dirty:false, busy:false};
  const query = new URLSearchParams(location.search);
  const limit = 8*1024*1024;
  let playing = null;
  $('accent').value=V24.preference.accent || 'co.uk';

  function message(text, error=false) {
    $('message').textContent = text;
    $('message').classList.toggle('error',error);
  }
  function dirty() {
    model.dirty = true;
    $('saved-state').textContent = 'Modifications à enregistrer';
    $('export').hidden = true;
    message('');
  }
  function stop() {
    if (playing) playing.pause();
    playing = null;
  }
  window.addEventListener('pagehide',stop);
  window.addEventListener('beforeunload', e => {
    if (model.dirty) { e.preventDefault(); e.returnValue = ''; }
  });
  async function operation(fn) {
    if (model.busy) return;
    model.busy = true;
    $('editor-fields').disabled = true;
    try { await fn(); }
    catch (e) { message(e.message,true); }
    finally { model.busy = false; $('editor-fields').disabled = false; }
  }
  function dataURL(file) {
    return new Promise((resolve,reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(Error('Lecture du fichier impossible.'));
      r.readAsDataURL(file);
    });
  }
  async function addImages(files) {
    if (!files.length) return;
    if (model.cards.length + files.length > 60) throw Error('60 cartes maximum par thème.');
    const added = [];
    for (const file of files) {
      if (file.size > limit) throw Error(file.name+' dépasse 8 Mo.');
      if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Choisissez une image PNG, JPEG ou WebP.');
      const image = await dataURL(file);
      const probe = new Image();
      probe.src = image;
      await probe.decode();
      if (probe.naturalWidth*probe.naturalHeight > 20000000) throw Error('Image trop grande. Limite de 20 mégapixels.');
      const label = file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim().slice(0,100);
      added.push({label, image, audio:null, audioLabel:null});
    }
    model.cards.push(...added);
    dirty();
    render();
    message('Vérifiez les mots, puis préparez leurs sons.');
  }
  async function generate(card) {
    if (!card.label.trim()) throw Error('Renseignez le mot anglais avant de générer sa voix.');
    message('Génération de « '+card.label+' »…');
    const result = await api('/api/tts',{label:card.label.trim(),accent:$('accent').value});
    card.audio = result.audio;
    card.audioLabel = card.label.trim();
    dirty();
  }
  function soundReady(c) {
    return c.audio && c.audioLabel === c.label.trim();
  }
  function render() {
    stop();
    $('cards').replaceChildren();
    $('empty-images').hidden = !!model.cards.length;
    $('card-count').textContent = quantity(model.cards.length,'flashcard');
    for (const card of model.cards) {
      const box = el('article',null,'th-flash card');
      const image = el('img');
      image.src = card.image;
      image.alt = card.label;
      const word = el('input');
      word.maxLength = 100;
      word.setAttribute('aria-label','Mot anglais');
      word.placeholder = 'Mot anglais';
      word.value = card.label;
      const sound = el('audio');
      sound.preload = 'none';
      if (card.audio) sound.src = card.audio;
      const play = compact('Écouter '+card.label, async () => {
        if (playing === sound && !sound.paused) { stop(); return; }
        stop(); playing = sound; sound.currentTime = 0;
        try { await sound.play(); } catch(err) { if (err.name !== 'AbortError') message('Ce son ne peut pas être lu.',true); }
      },'Volume2');
      sound.onplay = () => play.classList.add('th-active');
      sound.onpause = () => play.classList.remove('th-active');
      const replace = compact('Remplacer l’image',()=>newImage.click(),'Images');
      const newImage = el('input');
      newImage.type = 'file';
      newImage.hidden = true;
      newImage.accept = 'image/png,image/jpeg,image/webp';
      newImage.onchange = () => operation(async () => {
        const f = newImage.files[0];
        if (!f) return;
        if (f.size > limit || !['image/png','image/jpeg','image/webp'].includes(f.type)) throw Error('Image PNG, JPEG ou WebP de 8 Mo maximum.');
        const src = await dataURL(f);
        const probe = new Image();
        probe.src = src;
        await probe.decode();
        if (probe.naturalWidth*probe.naturalHeight > 20000000) throw Error('Image trop grande. Limite de 20 mégapixels.');
        card.image = src;
        dirty(); render();
      });
      const gen = compact('Générer la voix avec Google',()=>operation(async () => {
        await generate(card); render(); message('Écoutez le résultat avant d’enregistrer.');
      }),'AudioLines');
      const mp3 = el('input');
      mp3.type = 'file';
      mp3.accept = '.mp3,audio/mpeg';
      mp3.hidden = true;
      mp3.onchange = () => operation(async () => {
        const file = mp3.files[0];
        if (!file) return;
        if (file.size > limit) throw Error('MP3 trop volumineux (8 Mo maximum).');
        card.audio = await dataURL(file);
        card.audioLabel = card.label.trim();
        dirty(); render(); message('MP3 chargé. Vérifiez le son avant d’enregistrer.');
      });
      const upload = compact('Importer un MP3',()=>mp3.click(),'Upload');
      const remove = compact('Retirer '+card.label,() => {
        if (!confirm('Retirer la carte « '+card.label+' » de ce thème ?')) return;
        model.cards = model.cards.filter(c => c !== card);
        dirty(); render();
      },'Trash2');
      remove.classList.add('th-danger');
      const controls = el('div',null,'th-flash-actions');
      controls.append(play,replace,gen,upload,remove);
      const pending = el('small','Son manquant','th-missing');
      function updateSound() {
        play.disabled = !soundReady(card);
        pending.hidden = !!soundReady(card);
        const missing=model.cards.filter(c=>!soundReady(c)).length;
        $('card-count').textContent=quantity(model.cards.length,'flashcard')+(missing?' · '+missing+' sans son':'');
      }
      word.oninput = () => { card.label = word.value; dirty(); updateSound(); };
      word.onchange = () => {
        image.alt = word.value;
        if (!soundReady(card)) message('Générez ou importez le son du nouveau mot.');
      };
      updateSound();
      box.append(image,word,controls,pending,sound,mp3,newImage);
      $('cards').append(box);
    }
  }

  async function header() {
    const [catalog, data] = await Promise.all([api('/api/curriculum'),api('/api/themes')]);
    const theme = data.themes.find(t => t.id === model.id);
    detailHeader(theme,'cards',catalog);
    $('media').hidden = !theme;
    $('media').href = '/session.html?theme='+model.id+'&tab=all';
    $('selection').hidden = !theme || model.cards.length < 2;
    $('selection').href = '/session.html?theme='+model.id+'&tab=selection';
    $('export').href = '/api/themes/'+model.id+'/export';
    $('export').hidden = !theme || !model.cards.length;
    $('start').hidden = !!theme;
    $('saved-state').textContent = 'Enregistré sur cet ordinateur';
  }
  async function save() {
    if (!$('theme-name').value.trim()) {
      $('settings').open = true;
      throw Error('Indiquez le nom du thème.');
    }
    const result = await api('/api/save',{
      id:model.id, name:$('theme-name').value, credit:$('credit').value, allow_partial:true,
      cards:model.cards.map(c => ({image:c.image, label:c.label.trim(), audio:soundReady(c) ? c.audio : null}))
    });
    model.id = result.id;
    model.dirty = false;
    history.replaceState(null,'','/themes.html?theme='+model.id);
    $('settings').open = false;
    await header();
    render();
    message('Thème enregistré.');
  }
  $('save').onclick = () => operation(save);
  $('theme-name').oninput = dirty;
  $('credit').oninput = dirty;
  $('theme-name').onkeydown = e => { if (e.key === 'Enter') {e.preventDefault(); operation(save);} };
  $('pick-images').onclick = $('empty-images').onclick = () => $('add-images').click();
  $('add-images').onchange = () => operation(async () => {
    try { await addImages([...$('add-images').files]); } finally { $('add-images').value = ''; }
  });
  const zone = $('drop-zone');
  zone.ondragover = e => {e.preventDefault(); zone.classList.add('over');};
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = e => {
    e.preventDefault(); zone.classList.remove('over');
    const files = [...e.dataTransfer.files];
    if (!$('editor-fields').disabled) operation(()=>addImages(files));
  };
  $('generate-all').onclick = () => operation(async () => {
    let count = 0;
    try {
      for (const c of model.cards) if (!soundReady(c)) { await generate(c); count++; }
    } finally { render(); }
    message(count ? quantity(count,'son')+' · Vérifiez le résultat avant d’enregistrer.' : 'Aucun son manquant.');
  });
  try {
    if (query.has('theme')) {
      const data = await api('/api/themes/'+query.get('theme'));
      model.id = data.id;
      model.cards = data.cards.map(c => ({label:c.label, image:c.image, audio:c.audio, audioLabel:c.label}));
      $('theme-name').value = data.name;
      $('credit').value = data.credit || '';
      $('settings').open = query.has('edit');
      await header();
    } else {
      detailHeader(null);
      $('settings').open = true;
      $('start').hidden = false;
    }
    render();
    $('editor-fields').disabled = false;
    if ($('settings').open) $('theme-name').focus();
  } catch (e) { message(e.message,true); }
});
