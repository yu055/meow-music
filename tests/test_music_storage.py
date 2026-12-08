import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
import numpy  # Load dependencies before isolating app imports.
import soundfile
from unittest.mock import patch
from fastapi.testclient import TestClient
from music_storage import MusicStorage


class PersistentMusicTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.source = self.root / 'render.mp3'
        # Storage/HTTP tests use deterministic bytes, without invoking audio models.
        self.source.write_bytes(b'ID3' + b'music' * 100)
        self.sid = 'abcdef123456'
        self.store = MusicStorage(self.root / 'volume')

    def tearDown(self):
        self.directory.cleanup()

    def load_app(self):
        stub = types.ModuleType('generate')
        stub.GENRES = {'march': {'bpm': 120, 'label': '进行曲'}}
        def render(segments, genre, destination, **kwargs):
            Path(destination).write_bytes(self.source.read_bytes())
            return 24
        stub.render_from_segments = render
        path = Path(__file__).resolve().parents[1] / 'app.py'
        spec = importlib.util.spec_from_file_location('storage_test_app', path)
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {'generate': stub}), patch.dict(os.environ, {'MEOW_MUSIC_STORAGE_DIR': str(self.root / 'volume')}):
            spec.loader.exec_module(module)
        module.WORK_DIR = str(self.root / 'temporary')
        Path(module.WORK_DIR).mkdir(exist_ok=True)
        return module

    def test_same_genre_uses_unique_urls_and_preserves_old_bytes(self):
        first = self.store.publish(self.source, self.sid, 'march', {'duration': 24})
        old_bytes = self.source.read_bytes()
        self.source.write_bytes(b'ID3second music')
        second = self.store.publish(self.source, self.sid, 'march', {'duration': 24})
        self.assertNotEqual(first, second)
        self.assertEqual(self.store.find(self.sid, first).read_bytes(), old_bytes)

    def test_generation_survives_new_app_instance_and_empty_sessions(self):
        before = self.load_app()
        before.SESSIONS[self.sid] = {'segments': [{'id': 1}]}
        with TestClient(before.app) as client:
            response = client.post(f'/generate/{self.sid}?genre=march&bpm=112')
        self.assertEqual(response.status_code, 200)
        url = response.json()['mp3_url']
        after = self.load_app()
        self.assertEqual(after.SESSIONS, {})
        with TestClient(after.app) as client:
            music = client.get(url)
            self.assertEqual(music.status_code, 200)
            self.assertEqual(music.content, self.source.read_bytes())
            self.assertIn('immutable', music.headers['cache-control'])
            excerpt = client.get(url, headers={'Range': 'bytes=0-9'})
            self.assertEqual(excerpt.status_code, 206)
            self.assertEqual(excerpt.content, self.source.read_bytes()[:10])

    def test_storage_failure_never_returns_success_or_leaves_partial_track(self):
        module = self.load_app()
        module.SESSIONS[self.sid] = {'segments': [{'id': 1}]}
        with patch('music_storage.os.replace', side_effect=OSError('disk full')), TestClient(module.app) as client:
            result = client.post(f'/generate/{self.sid}?genre=march')
        self.assertEqual(result.status_code, 503)
        self.assertEqual(list((self.store.tracks / self.sid).iterdir()), [])

    def test_cloud_has_no_ephemeral_fallback_and_requires_absolute_directory(self):
        with patch.dict(os.environ, {'RAILWAY_PROJECT_ID': 'project', 'MEOW_MUSIC_STORAGE_DIR': ''}, clear=True):
            self.assertIsNone(MusicStorage.from_environment(self.root))
        with patch.dict(os.environ, {'MEOW_MUSIC_STORAGE_DIR': 'relative'}, clear=True):
            with self.assertRaises(ValueError):
                MusicStorage.from_environment(self.root)
        module = self.load_app()
        module.MUSIC_STORAGE = None
        with TestClient(module.app) as client:
            self.assertEqual(client.post(f'/generate/{self.sid}?genre=march').status_code, 503)
            self.assertEqual(client.get('/health/storage').json(), {'configured': False})

    def test_missing_invalid_and_symlinked_files_are_not_exposed(self):
        self.assertIsNone(self.store.find(self.sid, '../render.mp3'))
        self.assertIsNone(self.store.find('..', 'output_march.mp3'))
        (self.store.tracks / self.sid).mkdir()
        (self.store.tracks / self.sid / 'output_march.mp3').symlink_to(self.source)
        self.assertIsNone(self.store.find(self.sid, 'output_march.mp3'))
        module = self.load_app()
        with TestClient(module.app) as client:
            self.assertEqual(client.get(f'/media/{self.sid}/output_missing.mp3').status_code, 404)
            self.assertEqual(client.get(f'/media/{self.sid}/uploads.json').status_code, 404)

    def test_local_preview_and_imported_legacy_urls_remain_readable(self):
        module = self.load_app()
        folder = Path(module.WORK_DIR) / self.sid
        folder.mkdir()
        (folder / 'seg_1.wav').write_bytes(b'preview')
        (self.store.tracks / self.sid).mkdir()
        (self.store.tracks / self.sid / 'output_march.mp3').write_bytes(self.source.read_bytes())
        with TestClient(module.app) as client:
            self.assertEqual(client.get(f'/media/{self.sid}/seg_1.wav').content, b'preview')
            self.assertEqual(client.get(f'/media/{self.sid}/output_march.mp3').content, self.source.read_bytes())


if __name__ == '__main__':
    unittest.main()
