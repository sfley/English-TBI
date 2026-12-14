"""Named sequences and lessons, with independent immutable card snapshots."""
import base64
import hashlib
import io
import json
import re
import uuid
import zipfile
from urllib.parse import urlsplit


STEP_TYPES = {'cards', 'game', 'resource', 'oral', 'writing', 'timer'}
GAMES = {'tableau', 'listen', 'mask', 'pairs', 'order', 'missing', 'vf'}


def encoded(data):
    return json.dumps(data, ensure_ascii=False, indent=2).encode()


def cards_required(steps):
    # Version 2.3 and earlier always used an activity deck.
    return not steps or any(s['type'] in ('cards', 'game') for s in steps)


class Curriculum:
    def __init__(self, workshop, build_pack, atomic_files):
        self.workshop=workshop
        self.root=workshop.data_dir/'progressions'
        self.build_pack=build_pack
        self.atomic_files=atomic_files

    def path(self,kind,ident):
        if kind not in ['sequences','lessons'] or not isinstance(ident,str) or not re.fullmatch('[a-f0-9]{32}',ident):
            raise ValueError('Identifiant invalide.')
        return self.root/kind/(ident+'.json')

    @staticmethod
    def readiness(kind, data):
        if kind != 'lessons':
            return data
        data.setdefault('progress', None)
        if data.get('status') == 'Réalisée':
            data['progress'] = None
        elif data['progress'] is not None:
            data['status'] = 'En cours'
        else:
            complete = all(str(data.get(k) or '').strip() for k in ('title', 'objective', 'instructions'))
            count = data.get('card_count', 0)
            valid = 2 <= count <= 60 or (count == 0 and not cards_required(data.get('steps')))
            data['status'] = 'Prête' if complete and valid and 1 <= data.get('duration', 0) <= 180 else 'À préparer'
        return data

    def get(self,kind,ident):
        return self.readiness(kind,json.loads(self.path(kind,ident).read_text(encoding='utf-8')))

    def listing(self):
        result={'sequences':[],'lessons':[],'warnings':[]}
        for kind in ['sequences','lessons']:
            for file in sorted((self.root/kind).glob('*.json')):
                try:
                    value=json.loads(file.read_text(encoding='utf-8'))
                    if not isinstance(value,dict) or not isinstance(value.get('title'),str) or not isinstance(value.get('position'),int):
                        raise ValueError('Métadonnées invalides.')
                    result[kind].append(self.readiness(kind,value))
                except (OSError,ValueError,TypeError,KeyError):result['warnings'].append(file.name+' : fichier illisible, conservé.')
        for kind in ['sequences','lessons']:
            result[kind].sort(key=lambda x:(x.get('position',0),x.get('title','').casefold()))
        return result

    def string(self,payload,key,limit=2000,required=False):
        value=payload.get(key,'')
        if not isinstance(value,str) or len(value)>limit or (required and not value.strip()):
            raise ValueError(f'Champ {key} invalide (maximum {limit} caractères).')
        return value.strip()

    def resources(self,items):
        if not isinstance(items,list) or len(items)>100:raise ValueError('100 ressources maximum.')
        result=[]
        for item in items:
            if not isinstance(item,dict):raise ValueError('Ressource invalide.')
            title=self.string(item,'title',120,True)
            url=self.string(item,'url',3000,True)
            local=bool(re.fullmatch(r'/resource/[a-f0-9]{32}/[a-f0-9]{32}\.(mp3|mp4|ogg|webm|pdf)',url))
            parsed=urlsplit(url)
            if not local and (parsed.scheme not in ['https','http'] or not parsed.hostname or parsed.username or parsed.password):
                raise ValueError('Lien de ressource invalide.')
            kind=item.get('kind','other')
            if kind not in ['song','video','game','prep','other']:raise ValueError('Type de ressource invalide.')
            resource={'title':title,'url':url,'kind':kind,'local':local,'notes':self.string(item,'notes',2000)}
            if item.get('theme_id'):
                self.workshop.path_for(self.string(item,'theme_id',32,True))
                resource['theme_id']=item['theme_id']
            result.append(resource)
        return result

    def steps(self, items, resources, shared):
        if not isinstance(items, list) or len(items) > 180:
            raise ValueError('Déroulé invalide.')
        steps = []
        known_urls = {r['url'] for r in resources + shared}
        for item in items:
            if not isinstance(item, dict):
                raise ValueError('Étape invalide.')
            kind = self.string(item, 'type', 20, True)
            if kind not in STEP_TYPES:
                raise ValueError('Type d’étape inconnu.')
            minutes = item.get('minutes')
            if type(minutes) is not int or not 1 <= minutes <= 180:
                raise ValueError('Chaque étape doit durer de 1 à 180 minutes.')
            step = {'type': kind, 'title': self.string(item, 'title', 120, True), 'minutes': minutes}
            if 'text' in item:
                step['text'] = self.string(item, 'text', 5000)
            if kind == 'game':
                game = self.string(item, 'game', 20, True)
                if game not in GAMES:
                    raise ValueError('Jeu inconnu.')
                step['game'] = game
            if kind in ('game', 'cards') and 'settings' in item:
                settings = item['settings']
                if not isinstance(settings, dict) or any(
                    key not in ('showLabel', 'shuffle', 'sound') or not isinstance(value, bool)
                    for key, value in settings.items()
                ):
                    raise ValueError('Réglages du jeu invalides.')
                step['settings'] = settings.copy()
            if kind == 'resource':
                resource = self.resources([item.get('resource')])[0]
                step['resource'] = resource
                # Keep the compatibility list distinct even when an activity is repeated.
                if resource['url'] not in known_urls:
                    resources.append(resource)
                    known_urls.add(resource['url'])
            steps.append(step)
        if len(resources) > 100:
            raise ValueError('100 ressources maximum.')
        return steps

    def check_progress(self, lesson, index):
        if index is None:
            return
        count = len(lesson.get('steps', []))
        if not count:
            # Legacy classroom view: instructions, cards, then shared and individual resources.
            count = 2 + len(lesson['resources'])
            if lesson.get('sequence_id'):
                count += len(self.get('sequences', lesson['sequence_id'])['resources'])
        if type(index) is not int or not 0 <= index < count:
            raise ValueError('Étape de reprise invalide.')

    def progress(self, ident, index, done=False):
        lesson = self.get('lessons', ident)
        self.check_progress(lesson, index)
        if not isinstance(done, bool):
            raise ValueError('Confirmation de fin invalide.')
        lesson['progress'] = None if done else index
        lesson['status'] = 'Réalisée' if done else 'À préparer'
        self.readiness('lessons', lesson)
        self.atomic_files({self.path('lessons', ident): encoded(lesson)})
        return lesson

    def save(self,kind,payload):
        ident=payload.get('id') or uuid.uuid4().hex
        target=self.path(kind,ident)
        old=self.get(kind,ident) if target.exists() else None
        status=payload.get('status',old['status'] if old else 'À préparer')
        if status not in ['À préparer','Prête','Réalisée'] and not (kind == 'lessons' and status == 'En cours'):
            raise ValueError('État invalide.')
        position=payload.get('position',0)
        if not isinstance(position,int) or not 0<=position<=999:raise ValueError('Ordre invalide.')
        data={'id':ident,'title':self.string(payload,'title',120,True),'status':status,
              'position':position,'objective':self.string(payload,'objective'),
              'notes':self.string(payload,'notes',10000),'resources':self.resources(payload.get('resources',[]))}
        updates={}
        remove=[]
        if kind=='sequences':
            data['level']=self.string(payload,'level',80)
            theme_id=payload.get('theme_id')
            if theme_id:
                self.workshop.path_for(self.string(payload, 'theme_id', 32, True))
            data['theme_id']=theme_id or None
        else:
            sequence=payload.get('sequence_id') or None
            shared=self.get('sequences',sequence)['resources'] if sequence else []
            steps=self.steps(payload.get('steps',[]),data['resources'],shared)
            if steps:
                data['steps']=steps
                duration=sum(step['minutes'] for step in steps)
            else:
                duration=payload.get('duration',20)
            if type(duration) is not int or not 1<=duration<=180:raise ValueError('Durée totale de 1 à 180 minutes.')
            sources=payload.get('sources',[])
            if not isinstance(sources,list) or len(sources)>10:raise ValueError('Choisissez au maximum dix thèmes.')
            cleaned=[]
            for source in sources:
                if not isinstance(source, dict):raise ValueError('Thème invalide.')
                tid=self.string(source,'theme_id',32,True)
                self.workshop.path_for(tid)
                selected=source.get('cards')
                if not isinstance(selected,list) or any(not isinstance(x,str) for x in selected):raise ValueError('Sélection invalide.')
                cleaned.append({'theme_id':tid,'cards':list(dict.fromkeys(selected))})
            if len({s['theme_id'] for s in cleaned})!=len(cleaned):raise ValueError('Un thème ne peut être ajouté qu’une fois.')
            count=sum(len(x['cards']) for x in cleaned)
            if not 2<=count<=60 and (count or cards_required(steps)):
                raise ValueError('Sélectionnez de 2 à 60 cartes au total.')
            data.update(sequence_id=sequence,duration=duration,sources=cleaned,instructions=self.string(payload,'instructions',5000))
            previous = old.get('progress') if old and old.get('steps', []) == steps else None
            data['progress'] = payload.get('progress', previous)
            self.check_progress(data, data['progress'])
            snapshot = self.root/'snapshots'/(ident+'.zip')
            if not count:
                data.update(card_count=0, snapshot_sources=[])
                if old and old['card_count']:
                    remove.append(snapshot)
            elif old and old['sources']==cleaned and not payload.get('refresh'):
                data['card_count']=old['card_count']
                data['snapshot_sources']=old.get('snapshot_sources',[])
            else:
                cards=[]
                for source in cleaned:
                    if not source['cards']:continue
                    with zipfile.ZipFile(self.workshop.path_for(source['theme_id'])) as z:
                        m=json.loads(z.read('manifest.json'))
                        bank={c.get('file',c['id']):c for c in m['cards']}
                        for key in source['cards']:
                            if key not in bank:raise ValueError('Une carte a été retirée du thème. Modifiez la sélection avant d’actualiser la séance.')
                            c=bank[key]
                            cards.append({'label':c['label'],'image':'data:image/png;base64,'+base64.b64encode(z.read(c['image'])).decode(),
                                          'audio':'data:audio/mpeg;base64,'+base64.b64encode(z.read(c['audio'])).decode()})
                _,pack=self.build_pack({'id':ident,'name':data['title'][:80],'cards':cards})
                updates[snapshot]=pack
                data['card_count']=len(cards)
                data['snapshot_sources']=[c['label'] for c in cards]
        self.readiness(kind,data)
        updates[target]=encoded(data)
        self.atomic_files(updates,remove=remove)
        return data

    def reorder(self,sequence,identifiers):
        if sequence:self.get('sequences',sequence)
        group=[l for l in self.listing()['lessons'] if l.get('sequence_id')==(sequence or None)]
        if not isinstance(identifiers,list) or len(identifiers)!=len(group) or set(identifiers)!={l['id'] for l in group}:
            raise ValueError('L’ordre doit contenir exactement les séances de cette séquence.')
        by_id={l['id']:l for l in group}
        updates={}
        for index,ident in enumerate(identifiers,1):
            lesson=by_id[ident];lesson['position']=index
            updates[self.path('lessons',ident)]=json.dumps(lesson,ensure_ascii=False).encode()
        self.atomic_files(updates)
        return {'saved':True}

    def deletion_backup_path(self,ident):
        if not isinstance(ident,str) or not re.fullmatch('[a-f0-9]{32}',ident):
            raise ValueError('Identifiant de suppression invalide.')
        return self.root/'suppressions'/ident

    def delete(self,kind,ident):
        target=self.path(kind,ident)
        original=self.get(kind,ident)
        trash_id=uuid.uuid4().hex
        trash=self.deletion_backup_path(trash_id)
        entry={'kind':kind,'metadata':original,'children':[]}
        updates={}
        remove=[target]
        if kind=='lessons':
            if original['card_count']:
                snapshot=self.root/'snapshots'/(ident+'.zip')
                updates[trash/'snapshot.zip']=snapshot.read_bytes()
                remove.append(snapshot)
            if original.get('sequence_id'):
                entry['shared']=self.get('sequences',original['sequence_id'])['resources']
        else:
            listing=self.listing()
            if listing['warnings']:raise ValueError('Un fichier de préparation est illisible. Récupérez-le avant de supprimer la séquence.')
            for child in listing['lessons']:
                if child.get('sequence_id')!=ident:continue
                inherited=[r for r in original['resources'] if r not in child['resources']]
                child['sequence_id']=None
                child['resources']=inherited+child['resources']
                content=encoded(child)
                updates[self.path('lessons',child['id'])]=content
                entry['children'].append({'id':child['id'],'inherited':inherited,
                                          'detached_hash':hashlib.sha256(content).hexdigest()})
        updates[trash/'entry.json']=json.dumps(entry,ensure_ascii=False).encode()
        updates[self.root/'deleted'/kind/(ident+'.json')]=json.dumps({'trash_id':trash_id}).encode()
        self.atomic_files(updates,remove=remove)
        return {'deleted':True,'trash_id':trash_id}

    def trash(self):
        entries = []
        for marker in sorted((self.root/'deleted').glob('*/*.json')):
            try:
                trash_id = json.loads(marker.read_text(encoding='utf-8'))['trash_id']
                file = self.deletion_backup_path(trash_id)/'entry.json'
                entry = json.loads(file.read_text(encoding='utf-8'))
                metadata = entry['metadata']
                if marker.parent.name != entry['kind'] or marker.stem != metadata['id']:
                    continue
                entries.append({'trash_id':trash_id, 'kind':entry['kind'], 'title':metadata['title']})
            except (OSError, KeyError, TypeError, ValueError):
                # Retain damaged backups on disk instead of hiding all other entries.
                continue
        return entries

    def restore(self, trash_id):
        trash = self.deletion_backup_path(trash_id)
        entry = json.loads((trash/'entry.json').read_text(encoding='utf-8'))
        kind, data = entry['kind'], entry['metadata']
        ident = data['id']
        target = self.path(kind, ident)
        marker = self.root/'deleted'/kind/target.name
        if target.exists() or json.loads(marker.read_text(encoding='utf-8')).get('trash_id') != trash_id:
            raise ValueError('Impossible de restaurer sans écraser une préparation existante.')
        updates = {}
        remove = [marker, trash/'entry.json']
        if kind == 'lessons':
            if data['card_count']:
                snapshot = self.root/'snapshots'/(ident+'.zip')
                if snapshot.exists():
                    raise ValueError('Des cartes sont déjà enregistrées avec cet identifiant.')
                backup = trash/'snapshot.zip'
                updates[snapshot] = backup.read_bytes()
                remove.append(backup)
            if data.get('sequence_id') and not self.path('sequences', data['sequence_id']).exists():
                data['sequence_id'] = None
                inherited = [r for r in entry.get('shared', []) if r not in data['resources']]
                data['resources'] = inherited + data['resources']
        else:
            # Only reattach a child when it is still identical to the detached copy.
            # Older archives (2.3) did not fingerprint it, so leave those lessons untouched.
            for record in entry.get('children', []):
                child = self.path('lessons', record['id'])
                if not child.is_file() or 'detached_hash' not in record:
                    continue
                content = child.read_bytes()
                if hashlib.sha256(content).hexdigest() != record['detached_hash']:
                    continue
                lesson = json.loads(content)
                lesson['sequence_id'] = ident
                lesson['resources'] = lesson['resources'][len(record['inherited']):]
                updates[child] = encoded(lesson)
        updates[target] = encoded(data)
        self.atomic_files(updates, remove=remove)
        return {'restored':True, 'kind':kind, 'id':ident}

    def migrate_legacy(self):
        for file in sorted((self.workshop.data_dir/'seances').glob('*.json')):
            try:
                data=json.loads(file.read_text(encoding='utf-8'))
                if data.get('theme_library'):continue
                if data.get('selected') is None and not data.get('resources'):continue
                ident=uuid.uuid5(uuid.NAMESPACE_URL,'english-tbi-recovered:'+file.stem).hex
                if self.path('lessons',ident).exists() or (self.root/'deleted'/'lessons'/(ident+'.json')).exists():continue
                with zipfile.ZipFile(self.workshop.path_for(file.stem)) as archive:
                    theme=json.loads(archive.read('manifest.json'))
                selected=data.get('selected')
                valid=[c.get('file',c['id']) for c in theme['cards']]
                selected=valid if selected is None else [key for key in selected if key in valid]
                if len(selected)<2:continue
                self.save('lessons',{'id':ident,'title':theme['name']+' — Séance récupérée',
                    'sources':[{'theme_id':file.stem,'cards':selected}],
                    'resources':data.get('resources',[]),'notes':'Récupérée automatiquement de la préparation par thème. Les fichiers d’origine sont conservés.'})
            except (OSError,ValueError,KeyError,AttributeError,zipfile.BadZipFile):
                self.workshop.migration_warnings.append(file.name+' : ancienne préparation conservée, récupération impossible.')

    def detail(self,ident):
        data=self.get('lessons',ident)
        data['cards']=[]
        if data['card_count']:
            with zipfile.ZipFile(self.root/'snapshots'/(ident+'.zip')) as z:
                data['cards']=json.loads(z.read('manifest.json'))['cards']
                for c in data['cards']:
                    for key,mime in [('image','image/png'),('audio','audio/mpeg')]:
                        c[key]='data:'+mime+';base64,'+base64.b64encode(z.read(c[key])).decode()
        data['key']='lesson-'+ident
        data['sequence']=self.get('sequences',data['sequence_id']) if data['sequence_id'] else None
        return data

    @staticmethod
    def copy_title(title):
        suffix = ' — copie'
        return title[:120-len(suffix)].rstrip() + suffix

    def copy_lesson(self, lesson, updates, sequence_id=None):
        new = uuid.uuid4().hex
        copy = dict(lesson, id=new, progress=None, status='À préparer')
        if sequence_id:
            copy['sequence_id'] = sequence_id
        else:
            copy.update(title=self.copy_title(lesson['title']), position=min(999, lesson['position'] + 1))
        self.readiness('lessons', copy)
        updates[self.path('lessons', new)] = encoded(copy)
        if lesson['card_count']:
            src = self.root/'snapshots'/(lesson['id']+'.zip')
            updates[self.root/'snapshots'/(new+'.zip')] = src.read_bytes()
        return copy

    def duplicate(self, ident):
        updates = {}
        copy = self.copy_lesson(self.get('lessons', ident), updates)
        self.atomic_files(updates)
        return copy

    def duplicate_sequence(self, ident):
        sequence = self.get('sequences', ident)
        listing = self.listing()
        if listing['warnings']:
            raise ValueError('Une préparation est illisible. Corrigez-la avant de dupliquer la séquence.')
        new = uuid.uuid4().hex
        copy = dict(sequence, id=new, title=self.copy_title(sequence['title']), status='À préparer',
                    position=min(999, sequence['position'] + 1))
        updates = {self.path('sequences', new): encoded(copy)}
        for lesson in listing['lessons']:
            if lesson.get('sequence_id') == ident:
                self.copy_lesson(lesson, updates, new)
        self.atomic_files(updates)
        return copy
