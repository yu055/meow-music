import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch
import numpy
import soundfile
from fastapi.testclient import TestClient


class StylePreviewApiTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.gen = types.ModuleType('generate')
        self.gen.GENRES = {'rock':{'label':'摇滚','bpm':118},'rb':{'label':'R&B','bpm':82}}
        self.audio = b'ID3'+b'audio'*100
        self.gen.render_from_segments = Mock(side_effect=lambda segments,genre,path,**kwargs: Path(path).write_bytes(self.audio))
        spec = importlib.util.spec_from_file_location('preview_app',Path(__file__).resolve().parents[1]/'app.py')
        self.module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules,{'generate':self.gen}), \
             patch.dict(os.environ,{'MEOW_MUSIC_STORAGE_DIR':self.folder.name}):
            spec.loader.exec_module(self.module)
        self.segments = [{'id':0},{'id':1},{'id':2}]
        self.module.SESSIONS['abcdef123456'] = {'segments':self.segments}
        self.client = TestClient(self.module.app)
        self.addCleanup(self.client.close)

    def test_preview_uses_retained_calls_and_settings_without_publishing_and_cleans_temporary_files(self):
        with patch.object(self.module.MUSIC_STORAGE,'publish') as publish:
            response = self.client.post('/preview/abcdef123456?genre=rock&keep=0,2&bpm=123&accompaniment_volume=35&voice_volume=70&variation=7')
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.content,self.audio)
        self.assertEqual(response.headers['content-type'],'audio/mpeg')
        self.assertIn('no-store',response.headers['cache-control'])
        args,kwargs = self.gen.render_from_segments.call_args
        self.assertEqual(args[:2],([self.segments[0],self.segments[2]],'rock'))
        self.assertEqual(kwargs,{'bpm':123,'accompaniment_volume':35,'voice_volume':70,'target_duration':12,'variation':7})
        self.assertFalse(Path(args[2]).parent.exists())
        publish.assert_not_called()
        self.assertEqual(len(self.module.SESSIONS['abcdef123456']['segments']),3)

    def test_preview_is_available_without_persistent_storage_and_uses_genre_tempo(self):
        self.module.MUSIC_STORAGE = None
        response = self.client.post('/preview/abcdef123456?genre=rb&keep=1')
        self.assertEqual(response.status_code,200)
        self.assertEqual(self.gen.render_from_segments.call_args.kwargs['bpm'],82)

    def test_invalid_requests_cannot_render_all_clips_or_unsupported_settings(self):
        for params in ['genre=rock','genre=rock&keep=','genre=rock&keep=9','genre=rock&keep=0,9',
                       'genre=rock&keep=0&bpm=0','genre=rock&keep=0&voice_volume=101',
                       'genre=rock&keep=0&accompaniment_volume=-1']:
            with self.subTest(params=params):
                self.assertEqual(self.client.post('/preview/abcdef123456?'+params).status_code,422)
        self.assertEqual(self.client.post('/preview/abcdef123456?genre=unknown&keep=0').status_code,400)
        self.assertEqual(self.client.post('/preview/missing?genre=rock&keep=0').status_code,404)
        self.gen.render_from_segments.assert_not_called()

    def test_empty_render_is_an_error_instead_of_a_playable_response(self):
        self.gen.render_from_segments.side_effect = None
        response = self.client.post('/preview/abcdef123456?genre=rock&keep=0')
        self.assertEqual(response.status_code,500)

    def test_implicit_version_is_stable_until_a_work_is_successfully_saved(self):
        first=self.client.post('/preview/abcdef123456?genre=rock&keep=0')
        version=int(first.headers['x-arrangement-variation'])
        again=self.client.post('/preview/abcdef123456?genre=rock&keep=0&voice_volume=50')
        self.assertEqual(int(again.headers['x-arrangement-variation']),version)
        saved=self.client.post('/generate/abcdef123456?genre=rock&keep=0')
        self.assertEqual(saved.status_code,200)
        self.assertEqual(saved.json()['variation'],version)
        next_preview=self.client.post('/preview/abcdef123456?genre=rock&keep=0')
        self.assertEqual(int(next_preview.headers['x-arrangement-variation']),(version+1)%2147483648)

    def test_explicit_preview_and_generation_share_identity_and_failed_save_does_not_advance(self):
        self.client.post('/preview/abcdef123456?genre=rock&keep=0&variation=123')
        saved=self.client.post('/generate/abcdef123456?genre=rock&keep=0&variation=123')
        self.assertEqual(saved.json()['variation'],123)
        self.assertEqual(self.gen.render_from_segments.call_args.kwargs['variation'],123)
        before=dict(self.module.SESSIONS['abcdef123456']['arrangement_variants'])
        with patch.object(self.module.MUSIC_STORAGE,'publish',side_effect=OSError('disk full')):
            failed=self.client.post('/generate/abcdef123456?genre=rock&keep=0')
        self.assertEqual(failed.status_code,503)
        self.assertEqual(self.module.SESSIONS['abcdef123456']['arrangement_variants'],before)


if __name__ == '__main__':
    unittest.main()
