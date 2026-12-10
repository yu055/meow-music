import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch
import numpy  # Load native dependencies before isolating application imports.
import soundfile
from fastapi.testclient import TestClient


class RecommendationApiTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.gen = types.ModuleType('generate')
        self.gen.GENRES = {key:{'label':key,'bpm':100} for key in ['rock','rb','lofi','folk']}
        self.gen.recommend_genres = Mock(return_value=[(key,.8) for key in self.gen.GENRES])
        spec = importlib.util.spec_from_file_location('recommendation_app', Path(__file__).resolve().parents[1]/'app.py')
        self.module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {'generate':self.gen}), \
             patch.dict(os.environ, {'MEOW_MUSIC_STORAGE_DIR':self.folder.name}):
            spec.loader.exec_module(self.module)
        self.segments = [{'id':0}, {'id':1}, {'id':2}]
        self.module.SESSIONS['abcdef123456'] = {'segments':self.segments}
        self.client = TestClient(self.module.app)
        self.addCleanup(self.client.close)

    def test_only_retained_clips_are_ranked_without_removing_session_data(self):
        response = self.client.post('/recommend/abcdef123456?keep=0,2')
        self.assertEqual(response.status_code,200)
        self.gen.recommend_genres.assert_called_once_with([self.segments[0],self.segments[2]])
        self.assertEqual(len(response.json()['recommendations']),4)
        self.assertEqual(len(self.module.SESSIONS['abcdef123456']['segments']),3)

    def test_empty_unknown_or_malformed_selection_never_falls_back_to_all_clips(self):
        for query in ['', '?keep=', '?keep=7', '?keep=0,2,7', '?keep=x', '?keep=0,,2']:
            with self.subTest(query=query):
                self.assertEqual(self.client.post('/recommend/abcdef123456'+query).status_code,422)
        self.gen.recommend_genres.assert_not_called()

    def test_expired_analysis_requests_new_upload(self):
        self.module.SESSIONS.clear()
        self.assertEqual(self.client.post('/recommend/abcdef123456?keep=0').status_code,404)
        self.gen.recommend_genres.assert_not_called()


if __name__ == '__main__':
    unittest.main()
