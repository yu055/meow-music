"""Verify real HTTP cache behavior without initializing the audio models."""
import tempfile
import unittest
from pathlib import Path
from starlette.applications import Starlette
from starlette.routing import Mount
from starlette.testclient import TestClient
from static_assets import FrontendStaticFiles


class StaticCacheTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        (self.root / 'images').mkdir()
        (self.root / 'images/cover-wall.012345abcdef.webp').write_bytes(b'fixture')
        (self.root / 'images/original.png').write_bytes(b'original')
        (self.root / 'index.html').write_text('<p>home</p>')
        (self.root / 'ui.js').write_text('/* current UI */')
        self.client = TestClient(Starlette(routes=[Mount('/', app=FrontendStaticFiles(directory=self.root, html=True))]))

    def tearDown(self):
        self.client.close()
        self.folder.cleanup()

    def test_hashed_atlas_is_immutable_and_conditional_requests_keep_cache_policy(self):
        first = self.client.get('/images/cover-wall.012345abcdef.webp')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.headers['cache-control'], 'public, max-age=31536000, immutable')
        self.assertEqual(first.headers['content-type'], 'image/webp')
        cached = self.client.get('/images/cover-wall.012345abcdef.webp', headers={'If-None-Match': first.headers['etag']})
        self.assertEqual(cached.status_code, 304)
        self.assertEqual(cached.headers['cache-control'], first.headers['cache-control'])

    def test_mutable_pages_and_missing_images_are_not_immutable(self):
        for url in ['/', '/ui.js', '/images/original.png', '/images/cover-wall.ffffffffffff.webp']:
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertNotIn('immutable', response.headers.get('cache-control', ''))


if __name__ == '__main__':
    unittest.main()
