"""Portable English TBI data backups. Call export and restore under server.write_lock.

Only known application data is portable. The website, unrelated files and previous
restore points are never inputs. An archive includes a checksum index, not a proof of
authenticity. Only restore trusted backups. Neither operation runs any imported code.
"""
from datetime import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import zipfile
import zlib

from mutagen import MutagenError
from mutagen.mp3 import MP3
from PIL import Image


MIB = 1024 ** 2
MAX_BACKUP = 256 * MIB
MAX_FILES = 10000
INDEX = 'sauvegarde.json'
PREFIX = 'donnees_locales/'
FORMAT = 'english-tbi-backup-2.4'
ID = '[a-f0-9]{32}'
DIRECTORIES = {'originaux', 'avant_migration_187', 'seances', 'archives', 'retraits',
               'brouillons', 'progressions', 'ressources'}
PATH = re.compile('|'.join((
    rf'(?:(?:originaux|avant_migration_187)/)?{ID}\.zip',
    rf'(?:seances|archives|retraits)/{ID}\.json',
    rf'brouillons/(?:lesson|sequence)-(?:new|{ID})\.json',
    rf'ressources/{ID}/{ID}\.(?:mp3|mp4|ogg|webm|pdf)',
    rf'progressions/(?:deleted/)?(?:lessons|sequences)/{ID}\.json',
    rf'progressions/snapshots/{ID}\.zip',
    rf'progressions/suppressions/{ID}/(?:entry\.json|snapshot\.zip)',
    r'preferences\.json',
)))


def require(condition, message='Sauvegarde incomplète ou invalide.'):
    if not condition:
        raise ValueError(message)


def check_path(path):
    # Reject junctions as well as symlinks, including on Windows before Python 3.12.
    info = path.lstat()
    require(not stat.S_ISLNK(info.st_mode) and not
            (getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT),
            'Lien symbolique interdit dans les données.')
    return info


def managed(root):
    check_path(root)
    for path in sorted(root.iterdir()):
        if path.name in DIRECTORIES:
            require(stat.S_ISDIR(check_path(path).st_mode))
        elif PATH.fullmatch(path.name):
            require(stat.S_ISREG(check_path(path).st_mode))
        else:
            continue
        yield path


def data_files(root):
    for path in managed(root):
        if path.is_file():
            yield path
            continue
        for parent, directories, files in os.walk(path):
            for name in directories:
                check_path(Path(parent)/name)
            for name in files:
                file = Path(parent)/name
                if PATH.fullmatch(file.relative_to(root).as_posix()):
                    require(stat.S_ISREG(check_path(file).st_mode))
                    yield file


def transfer(src, dst):
    digest = hashlib.sha256()
    for chunk in iter(lambda: src.read(128 * 1024), b''):
        digest.update(chunk)
        dst.write(chunk)
    return digest.hexdigest()


def export(server):
    root = server.data_dir
    output = io.BytesIO()
    checksums = {}
    limit = 'Sauvegarde limitée à 256 Mo. Copiez le dossier donnees_locales en entier.'
    # The media and theme packs are already compressed. Store them once, in chunks.
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_STORED) as archive:
        for path in data_files(root):
            name = PREFIX + path.relative_to(root).as_posix()
            require(len(checksums) < MAX_FILES and output.tell() + path.stat().st_size <= MAX_BACKUP, limit)
            with path.open('rb') as src, archive.open(name, 'w') as dst:
                checksums[name] = transfer(src, dst)
        archive.writestr(INDEX, json.dumps({'format':FORMAT, 'sha256':checksums}))
    require(output.tell() <= MAX_BACKUP, limit)
    return output.getvalue()


def members(archive, count, size):
    files = archive.infolist()
    require(len(files) <= count and sum(f.file_size for f in files) <= size)
    require(len({f.filename for f in files}) == len(files))
    for f in files:
        require(f.orig_filename == f.filename and not f.is_dir() and not f.flag_bits & 1)
        require(stat.S_IFMT(f.external_attr >> 16) in (0, stat.S_IFREG))
        require(f.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
    return files


def unpack(raw, staging):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        files = members(archive, MAX_FILES + 1, MAX_BACKUP)
        require(archive.getinfo(INDEX).file_size <= 3 * MIB)
        index = json.loads(archive.read(INDEX))
        require(index['format'] == FORMAT, 'Utilisez une sauvegarde complète English TBI 2.4.')
        checksums = index['sha256']
        require(isinstance(checksums, dict) and set(checksums) == set(archive.namelist()) - {INDEX})
        for item in files:
            if item.filename == INDEX:
                continue
            name = item.filename.removeprefix(PREFIX)
            require(item.filename == PREFIX + name and PATH.fullmatch(name),
                    'Fichier inattendu dans la sauvegarde.')
            limit = 50 if name.endswith('.zip') else 4 if name.endswith('.json') else 64
            require(0 < item.file_size <= limit * MIB)
            path = staging/name
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as src, path.open('xb') as dst:
                require(transfer(src, dst) == checksums[item.filename], 'Une donnée de la sauvegarde a été altérée.')


def audio_valid(src):
    require(MP3(src).info.length > 0)


def pack_count(path, active):
    # Keep the original ZIP and identifiers. Rebuilding the pack breaks saved selections.
    with zipfile.ZipFile(path) as archive:
        files = members(archive, 121, 50 * MIB)
        require(all(f.file_size <= 8 * MIB for f in files))
        m = json.loads(archive.read('manifest.json'))
        require(m['format'] == 'english-tbi-theme' and m['version'] == 1 and re.fullmatch(ID, m['id']))
        require(isinstance(m['name'], str) and m['name'].strip())
        require(isinstance(m['cards'], list) and len(m['cards']) <= 60)
        if active:
            require(path.stem == m['id'] and m['layout'] == 2)
            require(re.fullmatch('[a-z0-9][a-z0-9 -]{0,99}', m['folder']))
            if 'builtin_key' in m:
                require(m['builtin_key'] in ('fruits', 'wild animals'))
            require(len(m['cards']) >= 2 or m.get('allow_partial') is True)
        expected = {'manifest.json'}
        for card in m['cards']:
            require(isinstance(card['label'], str) and card['label'].strip())
            require(re.fullmatch('[a-z0-9-]+', card['id']))
            if active:
                require(re.fullmatch('[a-z0-9-]{1,100}', card['file']))
            require(re.fullmatch(r'images/[a-z0-9-]+\.png', card['image']))
            require(re.fullmatch(r'audio/[a-z0-9-]+\.mp3', card['audio']))
            expected.update([card['image'], card['audio']])
            with Image.open(io.BytesIO(archive.read(card['image'])), formats=['PNG']) as img:
                require(img.width * img.height <= 20000000)
                img.verify()
            audio_valid(io.BytesIO(archive.read(card['audio'])))
        require(expected == set(archive.namelist()))
        return len(m['cards'])


def check_media(path):
    with path.open('rb') as stream:
        if path.suffix == '.mp3':
            return audio_valid(stream)
        header = stream.read(12)
        if path.suffix == '.mp4':
            require(header[4:8] == b'ftyp')
        else:
            require(header.startswith({'.pdf':b'%PDF-', '.ogg':b'OggS', '.webm':b'\x1aE\xdf\xa3'}[path.suffix]))


def validate(server, root):
    packs = {}
    for path in data_files(root):
        if path.suffix == '.zip':
            packs[path] = pack_count(path, path.parent == root)
        elif path.suffix != '.json':
            check_media(path)
    require(any(p.parent == root for p in packs), 'La sauvegarde ne contient aucun thème.')

    def validate_resources(data):
        resources = data.get('resources', [])
        require(isinstance(resources, list))
        for resource in resources:
            item = server.curriculum.resources([resource])[0]
            if item['local']:
                require((root/'ressources'/item['url'].removeprefix('/resource/')).is_file())

    for path in root.rglob('*.json'):
        data = json.loads(path.read_text(encoding='utf-8'))
        require(isinstance(data, dict))
        parts = path.relative_to(root).parts
        if parts[0] == 'seances':
            require(root/(path.stem+'.zip') in packs)
            validate_resources(data)
        elif parts[0] == 'archives':
            require(root/(path.stem+'.zip') in packs and isinstance(data['title'], str))
        elif parts[0] == 'retraits':
            require(re.fullmatch(ID, data['theme']) and isinstance(data['index'], int))
            validate_resources({'resources':[data['resource']]})
        elif parts[0] == 'progressions':
            if parts[1] == 'deleted':
                require(re.fullmatch(ID, data['trash_id']))
                require((root/'progressions'/'suppressions'/data['trash_id']/'entry.json').is_file())
                continue
            deleted = parts[1] == 'suppressions'
            kind = data['kind'] if deleted else parts[1]
            if deleted:
                require(kind in ('lessons','sequences'))
                data = data['metadata']
            require(re.fullmatch(ID, data['id']) and (deleted or path.stem == data['id']))
            require(isinstance(data['title'], str) and type(data['position']) is int)
            validate_resources(data)
            if kind == 'lessons':
                snapshot = path.parent/'snapshot.zip' if deleted else root/'progressions'/'snapshots'/(path.stem+'.zip')
                require(packs.get(snapshot, 0) == data['card_count'])
                if data.get('sequence_id'):
                    require(re.fullmatch(ID, data['sequence_id']))
                    if not deleted:
                        require((root/'progressions'/'sequences'/(data['sequence_id']+'.json')).is_file())
                for source in data['sources']:
                    require(re.fullmatch(ID, source['theme_id']) and isinstance(source['cards'], list))
                if data.get('steps'):
                    steps = server.curriculum.steps(data['steps'], [], [])
                    require(sum(s['minutes'] for s in steps) == data['duration'])
                    validate_resources({'resources':[s['resource'] for s in steps if s['type'] == 'resource']})


def restore(server, raw):
    require(0 < len(raw) <= MAX_BACKUP, 'Sauvegarde vide ou supérieure à 256 Mo.')
    root = server.data_dir
    current = list(managed(root))
    with tempfile.TemporaryDirectory(dir=root, prefix='.restauration-') as name:
        staging = Path(name)
        try:
            unpack(raw, staging)
            validate(server, staging)
        except (KeyError, TypeError, AttributeError, IndexError, UnicodeError, RuntimeError,
                zipfile.BadZipFile, zlib.error, MutagenError, Image.DecompressionBombError,
                SyntaxError, OSError) as exc:
            raise ValueError('Sauvegarde illisible ou incomplète. Les données actuelles sont conservées.') from exc
        # Same-filesystem renames keep the original tree intact without copying it in memory.
        prefix = datetime.now().strftime('avant-restauration-%Y%m%d-%H%M%S-')
        previous = Path(tempfile.mkdtemp(dir=root, prefix=prefix))
        moves = []
        try:
            for src in current + list(managed(staging)):
                dst = (previous if src.parent == root else root)/src.name
                os.replace(src, dst)
                moves.append((src, dst))
        except OSError:
            for src, dst in reversed(moves):
                os.replace(dst, src)
            previous.rmdir()
            raise
    server.migration_warnings.clear()
    return {'restored': True, 'previous': str(previous)}
