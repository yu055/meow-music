"""Publish immutable MP3s on a configured persistent filesystem.

Uploads and analysis stay temporary. Completed music never expires automatically.
"""
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
from datetime import datetime, timezone
import uuid


def valid_session(sid):
    return bool(re.fullmatch(r'[0-9a-f]{12}', sid))


class MusicStorage:
    def __init__(self, root):
        self.root = Path(root).expanduser().resolve()
        self.tracks = self.root / 'tracks'
        self.tracks.mkdir(parents=True, exist_ok=True)

    @classmethod
    def from_environment(cls, project_root):
        directory = os.environ.get('MEOW_MUSIC_STORAGE_DIR', '').strip()
        if directory:
            if not Path(directory).is_absolute():
                raise ValueError('MEOW_MUSIC_STORAGE_DIR must be an absolute persistent path')
            return cls(directory)
        # A cloud deployment must not silently claim an ephemeral directory is durable.
        if os.environ.get('RAILWAY_PROJECT_ID') or os.environ.get('RAILWAY_ENVIRONMENT_ID'):
            return None
        return cls(Path(project_root) / '.meow-data')

    def publish(self, source, sid, genre, metadata):
        if not valid_session(sid) or not re.fullmatch(r'[a-z0-9_-]{1,32}', genre):
            raise ValueError('Invalid music identity')
        source = Path(source)
        if not source.is_file() or source.stat().st_size == 0:
            raise ValueError('Rendered music is empty')
        folder = self.tracks / sid
        folder.mkdir(parents=True, exist_ok=True)
        if folder.resolve().parent != self.tracks.resolve():
            raise ValueError('Invalid storage directory')
        # Each generation gets a new URL, including repeated generations of one style.
        name = f'output_{genre}_{uuid.uuid4().hex}.mp3'
        target = folder / name
        info = target.with_suffix('.json')
        fd, temporary = tempfile.mkstemp(prefix='.publishing-', dir=folder)
        try:
            with os.fdopen(fd, 'wb') as output, source.open('rb') as input_file:
                shutil.copyfileobj(input_file, output)
                output.flush()
                os.fsync(output.fileno())
            with info.open('x', encoding='utf-8') as output:
                json.dump({**metadata, 'created_at': datetime.now(timezone.utc).isoformat(),
                           'filename': name, 'bytes': source.stat().st_size}, output,
                          ensure_ascii=False)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, target)
            directory_fd = os.open(folder, os.O_RDONLY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
        except Exception:
            Path(temporary).unlink(missing_ok=True)
            info.unlink(missing_ok=True)
            target.unlink(missing_ok=True)
            raise
        return name

    def find(self, sid, name):
        if not valid_session(sid) or not re.fullmatch(r'output_[a-z0-9_-]+\.mp3', name):
            return None
        folder = self.tracks / sid
        path = folder / name
        if folder.resolve().parent != self.tracks.resolve() or path.resolve().parent != folder.resolve():
            return None
        return path if path.is_file() else None
