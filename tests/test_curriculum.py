import base64
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'local'))
import server

class CurriculumTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.app=server.WorkshopServer(data_dir=self.temp.name)
        self.c=self.app.curriculum
        self.theme=next(m for m in self.app.manifests() if m['name']=='fruits')
    def tearDown(self):
        self.app.server_close();self.temp.cleanup()
    def payload(self,n=6):
        return {'title':'Découverte','sources':[{'theme_id':self.theme['id'],'cards':[c['file'] for c in self.theme['cards'][:n]]}], 'resources':[]}
    def test_sequences_lessons_order_duplicate_and_restart(self):
        seq=self.c.save('sequences',{'title':'Feelings','level':'CP','objective':'Exprimer une émotion'})
        p=self.payload();p.update(sequence_id=seq['id'],position=2)
        lesson=self.c.save('lessons',p)
        p=self.payload(4);p.update(title='Avant',sequence_id=seq['id'],position=1)
        earlier=self.c.save('lessons',p)
        self.assertEqual([x['id'] for x in self.c.listing()['lessons']],[earlier['id'],lesson['id']])
        copied=self.c.duplicate(lesson['id'])
        self.assertNotEqual(copied['id'],lesson['id']);self.assertEqual(copied['card_count'],6)
        restored=server.WorkshopServer(data_dir=self.temp.name)
        try:
            detail=restored.curriculum.detail(lesson['id'])
            self.assertEqual(len(detail['cards']),6)
            self.assertEqual(detail['sequence']['title'],'Feelings')
        finally:restored.server_close()
    def test_snapshot_survives_theme_edit_and_metadata_edit(self):
        p=self.payload();lesson=self.c.save('lessons',p);before=self.c.detail(lesson['id'])['cards']
        # Replace the theme archive without one of the selected cards.
        theme_file=self.app.path_for(self.theme['id'])
        with zipfile.ZipFile(theme_file) as z:
            manifest=json.loads(z.read('manifest.json'));manifest['cards']=manifest['cards'][1:]
            out=io.BytesIO()
            with zipfile.ZipFile(out,'w') as dest:
                for name in z.namelist():dest.writestr(name,json.dumps(manifest) if name=='manifest.json' else z.read(name))
        theme_file.write_bytes(out.getvalue())
        edited={**lesson,'title':'Mon nouveau titre'}
        self.c.save('lessons',edited)
        self.assertEqual(self.c.detail(lesson['id'])['cards'],before)
        with self.assertRaisesRegex(ValueError,'retirée'):self.c.save('lessons',{**edited,'refresh':True})
        self.assertEqual(self.c.get('lessons',lesson['id'])['title'],'Mon nouveau titre')
    def test_multiple_themes_and_independent_selections(self):
        animal=next(m for m in self.app.manifests() if m['name']=='wild animals')
        p=self.payload(3);p['sources'].append({'theme_id':animal['id'],'cards':[c['file'] for c in animal['cards'][:3]]})
        first=self.c.save('lessons',p);second=self.c.save('lessons',self.payload(2))
        self.assertEqual(len(self.c.detail(first['id'])['cards']),6)
        self.assertEqual(len(self.c.detail(second['id'])['cards']),2)
        self.assertIsNone(second['sequence_id'])
    def test_reorder_and_legacy_migration(self):
        one=self.c.save('lessons',self.payload(3));two=self.c.save('lessons',self.payload(4))
        self.c.reorder(None,[two['id'],one['id']])
        self.assertEqual([l['id'] for l in self.c.listing()['lessons']],[two['id'],one['id']])
        legacy=self.app.data_dir/'seances'/(self.theme['id']+'.json')
        legacy.parent.mkdir(parents=True,exist_ok=True)
        legacy.write_text(json.dumps({'selected':[c['file'] for c in self.theme['cards'][:6]],'resources':[]}))
        self.c.migrate_legacy();self.c.migrate_legacy()
        recovered=[l for l in self.c.listing()['lessons'] if 'récupérée' in l['title']]
        self.assertEqual(len(recovered),1);self.assertEqual(recovered[0]['card_count'],6)
        self.assertTrue(legacy.exists())

    def test_delete_lesson_keeps_other_lessons_and_themes(self):
        first=self.c.save('lessons',self.payload(3));second=self.c.save('lessons',self.payload(4))
        self.c.delete('lessons',first['id'])
        self.assertFalse(self.c.path('lessons',first['id']).exists())
        self.assertFalse((self.c.root/'snapshots'/(first['id']+'.zip')).exists())
        self.assertEqual(self.c.detail(second['id'])['card_count'],4)
        self.assertTrue(self.app.path_for(self.theme['id']).exists())

    def test_delete_sequence_detaches_sessions_and_preserves_resources(self):
        resource={'title':'Chanson commune','kind':'song','url':'https://example.org/song'}
        sequence=self.c.save('sequences',{'title':'Ma séquence','resources':[resource]})
        payload=self.payload();payload['sequence_id']=sequence['id']
        lesson=self.c.save('lessons',payload)
        cards=self.c.detail(lesson['id'])['cards']
        self.c.delete('sequences',sequence['id'])
        detail=self.c.detail(lesson['id'])
        self.assertIsNone(detail['sequence_id'])
        self.assertIsNone(detail['sequence'])
        self.assertEqual(detail['cards'],cards)
        self.assertEqual(detail['resources'][0]['title'],'Chanson commune')

    def test_deleted_recovered_lesson_does_not_reappear(self):
        legacy=self.app.data_dir/'seances'/(self.theme['id']+'.json')
        legacy.parent.mkdir(parents=True,exist_ok=True)
        legacy.write_text(json.dumps({'selected':[c['file'] for c in self.theme['cards'][:6]],'resources':[]}))
        self.c.migrate_legacy()
        lesson=self.c.listing()['lessons'][0]
        self.c.delete('lessons',lesson['id'])
        self.c.migrate_legacy()
        self.assertEqual(self.c.listing()['lessons'],[])
        self.assertTrue(legacy.exists())

    def test_failed_delete_rolls_back(self):
        from unittest.mock import patch
        lesson=self.c.save('lessons',self.payload())
        target=self.c.path('lessons',lesson['id'])
        unlink=Path.unlink
        failed=False
        def fail_once(path,*args,**kwargs):
            nonlocal failed
            if path==target and not failed:
                failed=True
                raise OSError('Simulated disk failure')
            return unlink(path,*args,**kwargs)
        with patch.object(Path,'unlink',fail_once):
            with self.assertRaises(OSError):self.c.delete('lessons',lesson['id'])
        self.assertEqual(self.c.detail(lesson['id'])['card_count'],6)
        self.assertFalse((self.c.root/'deleted'/'lessons'/(lesson['id']+'.json')).exists())

    def test_validation_is_non_destructive(self):
        lesson=self.c.save('lessons',self.payload())
        for update in [{'resources':[{'title':'Bad','url':'javascript:alert(1)'}]},{'duration':0},{'sources':[]},{'sequence_id':'../bad'}]:
            with self.assertRaises((ValueError,OSError)):self.c.save('lessons',{**lesson,**update})
        self.assertEqual(self.c.get('lessons',lesson['id'])['card_count'],6)

    def test_timeline_preserves_order_settings_and_shared_resource(self):
        song = {'kind':'song','url':'https://example.org/song','title':'Song','theme_id':self.theme['id']}
        doc = {'kind':'prep','url':'https://example.org/doc','title':'Worksheet','theme_id':self.theme['id']}
        seq = self.c.save('sequences', {'title':'Fruits','theme_id':self.theme['id'],'resources':[song]})
        settings = {'sound':True, 'showLabel':False, 'shuffle':True}
        steps = [
            {'type':'resource','minutes':2,'title':'Sing','resource':song},
            {'type':'cards','minutes':4,'title':'Listen'},
            {'type':'game','minutes':3,'title':'Memory','game':'pairs','settings':settings},
            {'type':'resource','minutes':7,'title':'Draw','resource':doc},
            {'type':'resource','minutes':4,'title':'Review','resource':doc},
        ]
        data = self.c.save('lessons', {**self.payload(2),'duration':99,'sequence_id':seq['id'],
                                       'objective':'Écouter','instructions':'Listen','steps':steps})
        lesson = self.c.detail(data['id'])
        self.assertEqual(lesson['status'], 'Prête')
        self.assertEqual(lesson['duration'], 20)
        self.assertEqual(lesson['sequence']['theme_id'], self.theme['id'])
        self.assertEqual([s['title'] for s in lesson['steps']], [s['title'] for s in steps])
        self.assertEqual(lesson['steps'][2]['settings'], settings)
        self.assertEqual([r['url'] for r in lesson['resources']], [doc['url']])
        self.assertEqual(lesson['resources'][0]['theme_id'], self.theme['id'])

    def test_activities_without_flashcards_and_conversion(self):
        steps = [{'type':'oral','title':'Listen','text':'Simon says…','minutes':4},
                 {'type':'timer','title':'Think','minutes':2},
                 {'type':'writing','title':'Write','minutes':3}]
        lesson = self.c.save('lessons', {'title':'Simon','objective':'Écouter','instructions':'Listen','steps':steps})
        self.assertEqual(lesson['status'], 'Prête')
        self.assertEqual(lesson['duration'], 9)
        self.assertEqual(self.c.detail(lesson['id'])['cards'], [])
        self.assertEqual(self.c.detail(self.c.duplicate(lesson['id'])['id'])['steps'], steps)
        trash = self.c.delete('lessons', lesson['id'])
        self.c.restore(trash['trash_id'])
        self.assertEqual(self.c.detail(lesson['id'])['cards'], [])
        changed = self.c.save('lessons', {**self.payload(2),'id':lesson['id']})
        self.assertEqual(len(self.c.detail(changed['id'])['cards']), 2)
        self.c.save('lessons', lesson)
        self.assertFalse((self.c.root/'snapshots'/(lesson['id']+'.zip')).exists())

    def test_timeline_validation_does_not_replace_previous_data(self):
        lesson = self.c.save('lessons', self.payload(2))
        game = {'type':'game','title':'Listen','minutes':1,'game':'listen'}
        for steps in [[{**game,'minutes':0}], [{**game,'minutes':True}], [{**game,'minutes':180},game],
                      [{**game,'game':'unknown'}], [{**game,'settings':{'sound':'false'}}],
                      [{**game,'type':'resource','resource':{'title':'Oops','url':'javascript:alert(1)'}}],
                      [{'type':'unknown','title':'?','minutes':1}], None]:
            with self.subTest(steps=steps), self.assertRaises(ValueError):
                self.c.save('lessons', {**lesson,'steps':steps})
        with self.assertRaises(ValueError):
            self.c.save('lessons', {**lesson,'sources':[],'steps':[game]})
        self.assertEqual(self.c.get('lessons', lesson['id']), lesson)

    def test_progress_at_first_step_resume_and_done(self):
        steps = [{'type':'cards','title':'Listen','minutes':2},
                 {'type':'oral','title':'Repeat','minutes':5}]
        data = self.c.save('lessons', {**self.payload(2),'steps':steps})
        ident = data['id']
        self.assertEqual(data['status'], 'À préparer')
        self.assertEqual(self.c.progress(ident, 0)['status'], 'En cours')
        self.assertEqual(self.c.listing()['lessons'][0]['progress'], 0)
        self.c.progress(ident, 1)
        edited = self.c.save('lessons', {**self.payload(2),'id':ident,'steps':steps,'notes':'Test'})
        self.assertEqual(edited['progress'], 1)
        for invalid in [True, -1, 2, '0', 0.1]:
            with self.assertRaises(ValueError):
                self.c.progress(ident, invalid)
        self.assertEqual(self.c.detail(ident)['progress'], 1)
        finished = self.c.progress(ident, 1, True)
        self.assertIsNone(finished['progress'])
        self.assertEqual(finished['status'], 'Réalisée')
        self.assertEqual(self.c.progress(ident, None)['status'], 'À préparer')
        self.assertEqual(len(self.c.detail(ident)['cards']), 2)

    def test_duplicate_sequence_keeps_snapshots_and_resets_progress(self):
        sequence = self.c.save('sequences', {'title':'Fruits','level':'CP','theme_id':self.theme['id']})
        first = self.c.save('lessons', {**self.payload(2),'sequence_id':sequence['id'],'position':1})
        first_cards = self.c.detail(first['id'])['cards']
        self.c.progress(first['id'], 0)
        self.c.save('lessons', {'title':'Test','sequence_id':sequence['id'],'position':2,
                                'steps':[{'type':'timer','minutes':1,'title':'Fin'}]})
        copied = self.c.duplicate_sequence(sequence['id'])
        children = [x for x in self.c.listing()['lessons'] if x['sequence_id'] == copied['id']]
        self.assertNotEqual(copied['id'], sequence['id'])
        self.assertEqual(copied['theme_id'], sequence['theme_id'])
        self.assertEqual([x['position'] for x in children], [1, 2])
        self.assertNotEqual(children[0]['id'], first['id'])
        self.assertIsNone(children[0]['progress'])
        self.assertEqual(self.c.detail(children[0]['id'])['cards'], first_cards)
        self.assertEqual(self.c.detail(children[1]['id'])['cards'], [])
        self.assertEqual(self.c.detail(first['id'])['progress'], 0)

    def test_restore_separate_activities_without_overwriting_changes(self):
        song = {'title':'Song','kind':'song','url':'https://example.org/song'}
        sequence = self.c.save('sequences', {'title':'Fruits','resources':[song]})
        payload = {**self.payload(2),'sequence_id':sequence['id']}
        first, second = [self.c.save('lessons', payload) for _ in range(2)]
        trash = self.c.delete('sequences', sequence['id'])
        self.assertEqual(self.c.trash(), [{'kind':'sequences','trash_id':trash['trash_id'],'title':'Fruits'}])
        self.c.progress(second['id'], 0)
        self.c.restore(trash['trash_id'])
        self.assertEqual(self.c.trash(), [])
        self.assertEqual(self.c.detail(first['id'])['sequence_id'], sequence['id'])
        self.assertEqual(self.c.detail(first['id'])['resources'], [])
        self.assertIsNone(self.c.detail(second['id'])['sequence_id'])
        self.assertEqual(self.c.detail(second['id'])['progress'], 0)
        self.assertEqual(self.c.detail(second['id'])['resources'][0]['url'], song['url'])

    def test_restore_child_after_parent_deleted_and_handle_conflict(self):
        seq = self.c.save('sequences', {'title':'Fruits','resources':[{'title':'Song','url':'https://example.org'}]})
        first = self.c.save('lessons', {**self.payload(2),'sequence_id':seq['id']})
        snapshot = self.c.detail(first['id'])['cards']
        trash = self.c.delete('lessons', first['id'])['trash_id']
        self.c.delete('sequences', seq['id'])
        self.c.restore(trash)
        restored = self.c.detail(first['id'])
        self.assertEqual(restored['cards'], snapshot)
        self.assertIsNone(restored['sequence_id'])
        self.assertEqual(restored['resources'][0]['title'], 'Song')
        trash = self.c.delete('lessons', first['id'])['trash_id']
        self.c.save('lessons', {**self.payload(3),'id':first['id']})
        with self.assertRaises(ValueError):
            self.c.restore(trash)
        self.assertEqual(self.c.detail(first['id'])['card_count'], 3)

if __name__=='__main__':unittest.main()
