#!/usr/bin/env python3
"""
猫叫交响曲 - 本地开发后端（FastAPI，同步版）
流程：/upload → /analyze → （前端审核音符、选风格）→ /generate → 播放
分析会话暂存内存；完成的音乐独立写入持久化存储。
"""

import os
import uuid
import shutil
import tempfile
import re
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf
from fastapi import FastAPI, UploadFile, File, HTTPException, Query
from fastapi.responses import FileResponse, Response
from static_assets import FrontendStaticFiles
from music_storage import MusicStorage, valid_session
from preview_audio import level_review_clip

import generate as gen

app = FastAPI(title="Meow Symphony API")

# 临时工作目录：上传原始文件、预览和生成中的文件；成品保存到 MUSIC_STORAGE
WORK_DIR = os.path.join(tempfile.gettempdir(), "meow_sessions")
os.makedirs(WORK_DIR, exist_ok=True)

# 内存会话表：session_id -> {segments, uploads, previews, genre_label...}
SESSIONS = {}
MUSIC_STORAGE = MusicStorage.from_environment(Path(__file__).resolve().parent)


def _session_dir(sid):
    d = os.path.join(WORK_DIR, sid)
    os.makedirs(d, exist_ok=True)
    return d


@app.post("/upload")
async def upload(files: list[UploadFile] = File(...)):
    """上传一个或多个音频文件，返回 session_id"""
    sid = uuid.uuid4().hex[:12]
    sdir = _session_dir(sid)
    saved = []
    for f in files:
        dest = os.path.join(sdir, os.path.basename(f.filename))
        with open(dest, "wb") as out:
            shutil.copyfileobj(f.file, out)
        saved.append(dest)
    SESSIONS[sid] = {"uploads": saved}
    return {"session_id": sid, "files": [os.path.basename(p) for p in saved]}


@app.post("/analyze/{sid}")
def analyze(sid: str):
    """降噪 + 检测猫叫 + 提取音高，切出每段预览音频，返回片段列表 + 风格推荐"""
    sess = SESSIONS.get(sid)
    if not sess:
        raise HTTPException(404, "session 不存在，请先 /upload")

    segments, recs = gen.analyze_files(sess["uploads"])
    if not segments:
        raise HTTPException(422, "未检测到可用猫叫，请换一段更清晰的录音")

    sdir = _session_dir(sid)
    seg_out = []
    for x in segments:
        # 切出该段预览 WAV（检测时已保留较轻的起音和自然尾音）
        s, e = int(x["start"] * gen.SR), int(x["end"] * gen.SR)
        clip = x["audio"][s:min(e, len(x["audio"]))]
        wav_name = f"seg_{x['id']}.wav"
        sf.write(os.path.join(sdir, wav_name), level_review_clip(clip), gen.SR)
        seg_out.append({
            "id": x["id"],
            "start": round(x["start"], 2),
            "end": round(x["end"], 2),
            "confidence": round(x["confidence"], 2),
            "pitch": x["pitch"],                       # MIDI 音高（取第一个音）
            "pitch_name": gen.midi_to_name(x["pitch"]),
            "audio_url": f"/media/{sid}/{wav_name}",
        })

    sess["segments"] = segments      # 保留完整对象（含 audio/events）供渲染
    return {"segments": seg_out, "recommendations": _recommendation_output(recs)}


def _recommendation_output(recs):
    return [
        {"key": k, "label": gen.GENRES[k]["label"],
         "bpm": gen.GENRES[k]["bpm"], "fit": round(score, 2)}
        for k, score in recs
    ]


@app.post("/recommend/{sid}")
def recommend(sid: str, keep: str = Query(...)):
    """Re-rank the four choices using only the clips retained in review."""
    sess = SESSIONS.get(sid)
    if not sess or "segments" not in sess:
        raise HTTPException(404, "请先分析素材")
    if not re.fullmatch(r'[0-9]+(?:,[0-9]+)*', keep):
        raise HTTPException(422, "请选择有效的猫叫片段")
    ids = {int(value) for value in keep.split(',')}
    segments = [segment for segment in sess['segments'] if segment['id'] in ids]
    if not segments or ids != {segment['id'] for segment in segments}:
        raise HTTPException(422, "猫叫片段已失效，请重新分析")
    return {"recommendations": _recommendation_output(gen.recommend_genres(segments))}


@app.post("/generate/{sid}")
def generate(sid: str, genre: str, keep: str = "",
             bpm: Optional[float] = Query(None, ge=50, le=180),
             accompaniment_volume: float = Query(60, ge=0, le=100),
             voice_volume: float = Query(100, ge=0, le=100),
             variation: Optional[int] = Query(None, ge=0, le=2147483647)):
    """按选定风格生成成品。keep：保留的片段 id（逗号分隔），空=全部"""
    if MUSIC_STORAGE is None:
        raise HTTPException(503, "作品存储尚未配置，请稍后再试")
    sess = SESSIONS.get(sid)
    if not sess or "segments" not in sess:
        raise HTTPException(404, "请先 /analyze")
    if genre not in gen.GENRES:
        raise HTTPException(400, f"未知风格 {genre}")

    segments = sess["segments"]
    if keep.strip():
        keep_ids = {int(i) for i in keep.split(",") if i.strip().isdigit()}
        segments = [x for x in segments if x["id"] in keep_ids]
    if not segments:
        raise HTTPException(422, "没有保留任何片段")

    effective_bpm = gen.GENRES[genre]['bpm'] if bpm is None else bpm
    chosen_variation = _resolve_variation(sess, genre, variation)
    # Isolated render directory avoids overwriting files or sharing partial MP3s.
    with tempfile.TemporaryDirectory(prefix="meow_render_") as render_dir:
        out_path = os.path.join(render_dir, "render.mp3")
        duration = gen.render_from_segments(segments, genre, out_path, bpm=effective_bpm,
                                            accompaniment_volume=accompaniment_volume,
                                            voice_volume=voice_volume, variation=chosen_variation)
        if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
            raise HTTPException(500, "生成失败")
        result = {
            "duration": round(duration, 1),
            "genre": genre,
            "genre_label": gen.GENRES[genre]["label"],
            "bpm": effective_bpm,
            "accompaniment_volume": accompaniment_volume,
            "voice_volume": voice_volume,
            "variation": chosen_variation,
        }
        try:
            out_name = MUSIC_STORAGE.publish(out_path, sid, genre, result)
        except OSError as error:
            raise HTTPException(503, "作品保存失败，请稍后重试") from error
    sess.setdefault('arrangement_variants', {})[genre] = (chosen_variation + 1) % 2147483648
    return {**result, "mp3_url": f"/media/{sid}/{out_name}"}


def _resolve_variation(sess, genre, requested):
    if requested is not None:
        return requested
    versions = sess.setdefault('arrangement_variants', {})
    if genre not in versions:
        versions[genre] = uuid.uuid4().int & 2147483647
    return versions[genre]


@app.post("/preview/{sid}")
def style_preview(sid: str, genre: str, keep: str = Query(...),
                  bpm: Optional[float] = Query(None, ge=50, le=180),
                  accompaniment_volume: float = Query(60, ge=0, le=100),
                  voice_volume: float = Query(100, ge=0, le=100),
                  variation: Optional[int] = Query(None, ge=0, le=2147483647)):
    """Short real arrangement for audition; never publish it as a saved work."""
    sess = SESSIONS.get(sid)
    if not sess or 'segments' not in sess:
        raise HTTPException(404, "请先分析素材")
    if genre not in gen.GENRES:
        raise HTTPException(400, "未知风格")
    if not re.fullmatch(r'[0-9]+(?:,[0-9]+)*', keep):
        raise HTTPException(422, "请选择有效的猫叫片段")
    ids = {int(value) for value in keep.split(',')}
    segments = [segment for segment in sess['segments'] if segment['id'] in ids]
    if not segments or ids != {segment['id'] for segment in segments}:
        raise HTTPException(422, "猫叫片段已失效，请重新分析")
    chosen_variation = _resolve_variation(sess, genre, variation)
    with tempfile.TemporaryDirectory(prefix='meow_preview_') as folder:
        output = Path(folder)/'preview.mp3'
        gen.render_from_segments(segments, genre, str(output),
                                 bpm=gen.GENRES[genre]['bpm'] if bpm is None else bpm,
                                 accompaniment_volume=accompaniment_volume,
                                 voice_volume=voice_volume, target_duration=12, variation=chosen_variation)
        if not output.is_file() or output.stat().st_size == 0:
            raise HTTPException(500, "试听生成失败，请重试")
        audio = output.read_bytes()
    return Response(audio, media_type='audio/mpeg', headers={'Cache-Control':'private, no-store',
                    'X-Arrangement-Variation':str(chosen_variation)})



@app.get("/media/{sid}/{name}")
def media(sid: str, name: str):
    """分享的成品不依赖内存会话；预览和仍存在的旧作品走临时目录。"""
    if not valid_session(sid) or not re.fullmatch(r'(?:seg_[0-9]+\.wav|output_[a-z0-9_-]+\.mp3)', name):
        raise HTTPException(404, "文件不存在")
    saved = MUSIC_STORAGE.find(sid, name) if MUSIC_STORAGE else None
    if saved:
        return FileResponse(saved, media_type="audio/mpeg", headers={
            "Cache-Control": "public, max-age=31536000, immutable"
        })
    path = os.path.join(WORK_DIR, sid, name)
    if not os.path.isfile(path):
        raise HTTPException(404, "音乐已失效或不存在")
    return FileResponse(path)


@app.get("/health/storage")
def storage_status():
    return {"configured": MUSIC_STORAGE is not None}



# 前端静态页面（/ → frontend/index.html）
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")
if os.path.isdir(FRONTEND_DIR):
    app.mount("/", FrontendStaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
