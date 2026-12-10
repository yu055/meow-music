#!/usr/bin/env python3
"""
Meow Music Generator - 猫叫乐句与分风格编曲
输入：包含猫叫声的音频/视频文件
输出：MP3（完整猫叫乐句 + 分风格乐器伴奏）
"""

import sys
import os
import subprocess
import tempfile
import threading
import numpy as np
import librosa
import soundfile as sf
from midiutil import MIDIFile
from scipy.ndimage import uniform_filter1d
from arrangement import (arrange_voice, song_length, source_seed, ExpressiveMidi, mix_tracks,
                         prepare_phrases, plan_phrases, phrase_slots, arrangement_fit, preview_excerpt)
from variations import progression_degrees, voice_patterns, backing_texture

# === 配置 ===
SOUNDFONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "GeneralUser-GS.sf2")
SR = 22050
OUTPUT_DURATION = 24  # 秒

# 风格配置表：每种风格定义完整的音乐参数
GENRES = {
    'rock': {
        'label': '摇滚',
        'bpm': 118,
        'beats_per_chord': 4,
        'chords': [[48,55,60],[57,64,69],[53,60,65],[55,62,67]],
    },
    'folk': {
        'label': '民谣',
        'bpm': 90,
        'beats_per_chord': 4,
        'chords': [[48,52,55],[55,59,62],[57,60,64],[53,57,60]],  # C G Am F
    },
    'lofi': {
        'label': 'Lo-fi',
        'bpm': 75,
        'beats_per_chord': 4,
        'chords': [[60,64,67,71],[57,60,64,67],[52,55,59,62],[53,57,60,64]],  # Cmaj7 Am7 Em7 Fmaj7
    },
    'rb': {
        'label': 'R&B',
        'bpm': 82,
        'beats_per_chord': 4,
        'chords': [[60,64,67,71],[57,60,64,67],[53,57,60,64],[55,59,62,65]],  # Cmaj7 Am7 Fmaj7 G7
    },
    'jazz': {
        'label': '爵士',
        'bpm': 108,
        'beats_per_chord': 4,
        'chords': [[50,53,57,60],[55,59,62,65],[48,52,55,59],[57,60,64,67]],  # Dm7 G7 Cmaj7 Am7
    },
    'classical': {
        'label': '古典小品',
        'bpm': 72,
        'beats_per_chord': 4,
        'chords': [[48,52,55],[57,60,64],[50,53,57],[55,59,62]],  # C Am Dm G
    },
    'march': {
        'label': '进行曲',
        'bpm': 112,
        'beats_per_chord': 2,
        'chords': [[48,52,55],[53,57,60],[55,59,62],[48,52,55]],  # C F G C
    },
}

# 运行时全局（由 apply_genre 更新）
BPM = 90
BEATS_PER_CHORD = 4
CHORD_PROGRESSION = GENRES['folk']['chords']
GENRE_KEY = 'folk'
ENDING_BEAT = None
ENDING_CHORD = None
BACKING_TEXTURE = 0


def apply_genre(key):
    global BPM, BEATS_PER_CHORD, CHORD_PROGRESSION, GENRE_KEY, ENDING_BEAT, ENDING_CHORD, BACKING_TEXTURE
    BACKING_TEXTURE = 0
    ENDING_BEAT = ENDING_CHORD = None
    g = GENRES[key]
    BPM, BEATS_PER_CHORD, CHORD_PROGRESSION, GENRE_KEY = g['bpm'], g['beats_per_chord'], g['chords'], key


def recommend_genres(segments, n=4):
    """试排全部模板，仅返回前四种；分数用于排序，不表示听感概率。"""
    ranked = rank_genre_arrangements(segments)
    return [(key, detail['score']) for key, detail in ranked[:max(0, n)]]


def rank_genre_arrangements(segments):
    """Use the real phrase planner without synthesizing seven audio tracks.

    All settings stay local: analysis must not change a concurrent render's
    global tempo/chords. Compare templates at their default tempos.
    """
    phrases = prepare_phrases(segments, SR)
    if not phrases:
        return []
    events = [event for segment in segments for event in segment['events']]
    tonic, mode = detect_key(events)
    scale = [(tonic + note) % 12 for note in (MAJOR_SCALE if mode == 'maj' else MINOR_SCALE)]
    longest = max(len(phrase['clip']) / SR for phrase in phrases)
    ranked = []
    for key, g in GENRES.items():
        bpm = g['bpm']
        beats, _ = song_length(bpm, max(OUTPUT_DURATION, longest + 8 * 60 / bpm))
        progression = build_generated_progression(key, events, announce=False, variation=0)
        ending = [48 + tonic, 48 + tonic + (4 if mode == 'maj' else 3), 55 + tonic]
        if key == 'rock':
            ending = [48 + tonic, 55 + tonic, 60 + tonic]

        def chord_at(beat):
            if beat >= beats - 4:
                return ending
            return progression[int(beat / g['beats_per_chord']) % len(progression)]

        patterns = voice_patterns(key, 0)
        plan = plan_phrases(phrases, SR, bpm, beats, key, patterns, chord_at, scale,
                            source_seed(segments, key, SR))
        slots = sum(1 for _ in phrase_slots(beats, key, patterns))
        ranked.append((key, arrangement_fit(phrases, plan, slots)))
    return sorted(ranked, key=lambda item: (-item[1]['score'], item[0]))


# === 根据猫叫音高生成和弦走向 ===
MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]  # natural minor

# 每个风格的和声走向用「级数」表达（0=I, 1=ii, ... 6=vii），移调到任意调都保持性格
GENRE_DEGREES = {
    'rock':      {'deg': [0, 5, 3, 4], 'seventh': False},
    'folk':      {'deg': [0, 4, 5, 3], 'seventh': False},  # I  V  vi IV
    'lofi':      {'deg': [0, 5, 2, 3], 'seventh': True},    # I  vi iii IV
    'rb':        {'deg': [0, 5, 3, 4], 'seventh': True},    # I  vi IV V
    'jazz':      {'deg': [1, 4, 0, 5], 'seventh': True},    # ii V  I  vi
    'classical': {'deg': [0, 5, 1, 4], 'seventh': False},   # I  vi ii V
    'march':     {'deg': [0, 3, 4, 0], 'seventh': False},   # I  IV V  I
}

PC_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']


def detect_key(note_events):
    """从猫叫音高分布侦测调性，返回 (tonic 0-11, mode 'maj'/'min')"""
    hist = [0.0] * 12
    for ev in note_events:
        hist[ev['midi'] % 12] += max(.02, ev['end'] - ev['start'])

    best = None
    for tonic in range(12):
        for mode, scale, triad in [('maj', MAJOR_SCALE, [0, 4, 7]),
                                    ('min', MINOR_SCALE, [0, 3, 7])]:
            scale_pcs = {(tonic + o) % 12 for o in scale}
            triad_pcs = {(tonic + o) % 12 for o in triad}
            score = 0.0
            for pc in range(12):
                if pc in scale_pcs:
                    score += hist[pc]
                if pc in triad_pcs:
                    score += hist[pc] * 0.5   # 主和弦音加权，稳住调式中心
            if best is None or score > best[0]:
                best = (score, tonic, mode)
    return best[1], best[2]


def build_generated_progression(genre_key, note_events, *, announce=True, variation=None):
    """按侦测出的调 + 风格级数模板，生成一条和弦走向（返回 MIDI 音符列表）"""
    tonic, mode = detect_key(note_events)
    scale = MAJOR_SCALE if mode == 'maj' else MINOR_SCALE
    base = 48 + tonic  # 根音八度：C3=48 起

    # 两个八度的音阶 MIDI，方便按级数堆三度
    scale_midi = ([base + o for o in scale] +
                  [base + 12 + o for o in scale] +
                  [base + 24 + o for o in scale])

    tmpl = GENRE_DEGREES[genre_key]
    progression, romans = [], []
    degrees = tmpl['deg'] if variation is None else progression_degrees(
        genre_key, variation, note_events, tonic, scale, tmpl['seventh'])
    for d in degrees:
        idxs = [d, d + 2, d + 4] + ([d + 6] if tmpl['seventh'] else [])
        chord = [scale_midi[i] for i in idxs]
        if genre_key == 'rock':
            chord = [chord[0], chord[0] + 7, chord[0] + 12]
        progression.append(chord)
        rn = ROMAN[d % 7]
        romans.append(rn if mode == 'maj' else rn.lower())

    key_name = f"{PC_NAMES[tonic]} {'大调' if mode == 'maj' else '小调'}"
    if announce:
        print(f"🎼 侦测调性：{key_name}　生成走向：{' - '.join(romans)}")
    return progression


def hz_to_midi(hz):
    if hz is None or hz <= 0:
        return None
    return round(69 + 12 * np.log2(hz / 440))


def midi_to_name(midi):
    names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    return f"{names[midi % 12]}{midi // 12 - 1}"


def nearest_chord_tone(midi_note, chord):
    """把一个音符映射到当前和弦里最近的和弦音"""
    candidates = [note + offset for note in chord for offset in [-12, 0, 12, 24]]
    return min(candidates, key=lambda x: abs(x - midi_note))


def get_chord_at_time(t):
    return _chord_at(t * BPM / 60)


def detect_cat_segments(audio_clean, sr=SR):
    """Seed on strong cat-band energy; retain softer attacks and decaying tails."""
    if len(audio_clean) < 512 or not np.isfinite(audio_clean).all():
        return []
    hop, n_fft = 256, 1024
    spectrum = np.abs(librosa.stft(audio_clean, n_fft=n_fft, hop_length=hop))
    frequencies = librosa.fft_frequencies(sr=sr, n_fft=n_fft)
    energy = spectrum[(frequencies >= 250) & (frequencies <= 2500)].mean(axis=0)
    energy = uniform_filter1d(energy, size=3)
    floor, peak = float(np.percentile(energy, 15)), float(energy.max())
    span = peak - floor
    if peak < 1e-5 or span < max(1e-6, floor * .12):
        return []
    high = max(floor * 2.2, floor + .18 * span)
    low = max(floor * 1.3, floor + .025 * span)
    if high > peak:
        return []
    hold = max(1, int(.16 * sr / hop))
    total_duration = len(audio_clean) / sr
    intervals, cursor = [], 0
    while cursor < len(energy):
        if energy[cursor] < high:
            cursor += 1
            continue
        start = cursor
        while start > 0 and energy[start - 1] > low:
            start -= 1
        last_voice, quiet, end = cursor, 0, cursor
        while end + 1 < len(energy):
            end += 1
            if energy[end] > low:
                last_voice, quiet = end, 0
            else:
                quiet += 1
                if quiet >= hold:
                    break
        stop = min(total_duration, (last_voice + 1) * hop / sr + .18)
        begin = max(0, start * hop / sr - .08)
        confidence = min(1.0, float(energy[cursor:last_voice + 1].max() / high))
        if stop - begin >= .12:
            if intervals and begin <= intervals[-1][1] + .16:
                intervals[-1] = (intervals[-1][0], max(stop, intervals[-1][1]),
                                  max(confidence, intervals[-1][2]))
            else:
                intervals.append((begin, stop, confidence))
        cursor = end + 1
    return intervals


def extract_note_events(audio, sr, start, end):
    """从一段猫叫中提取多个音符事件（保留滑音轮廓）"""
    s, e = int(start * sr), int(end * sr)
    seg = audio[s:e]
    if len(seg) < 512:
        return []

    f0, voiced, _ = librosa.pyin(
        seg,
        fmin=librosa.note_to_hz('C3'),
        fmax=librosa.note_to_hz('C7'),
        sr=sr
    )
    times = librosa.times_like(f0, sr=sr, hop_length=512)

    events = []
    cur_pitch, cur_start = None, None
    SEMI_THRESH, MIN_DUR = 1.5, 0.15

    for t, pitch, v in zip(times, f0, voiced):
        if not v or pitch is None or np.isnan(pitch):
            if cur_pitch and (t - cur_start) >= MIN_DUR:
                m = hz_to_midi(cur_pitch)
                if m:
                    events.append({'start': start + cur_start, 'end': start + t,
                                   'midi': m, 'hz': cur_pitch})
            cur_pitch, cur_start = None, None
            continue
        if cur_pitch is None:
            cur_pitch, cur_start = pitch, t
        elif abs(hz_to_midi(pitch) - hz_to_midi(cur_pitch)) > SEMI_THRESH:
            if (t - cur_start) >= MIN_DUR:
                m = hz_to_midi(cur_pitch)
                if m:
                    events.append({'start': start + cur_start, 'end': start + t,
                                   'midi': m, 'hz': cur_pitch})
            cur_pitch, cur_start = pitch, t
        else:
            cur_pitch = (cur_pitch + pitch) / 2

    if cur_pitch and cur_start is not None:
        m = hz_to_midi(cur_pitch)
        if m:
            events.append({'start': start + cur_start, 'end': end,
                           'midi': m, 'hz': cur_pitch})
    return events


# 每个风格的落点节奏型（4拍小节内的拍偏移）。
# 每项是 (乐句A, 乐句B)，奇偶小节交替 → 呼应/呼吸感；含切分(.5/.25/.75)与留白
RHYTHM_PATTERNS = {
    'rock':      ([0, 1.5, 2.5],     [0, 2, 3]),
    'jazz':      ([0, 1.5, 2.5, 3],  [0.5, 1, 2, 3.5]),   # swing 切分，密
    'folk':      ([0, 1, 2.5],       [0, 2, 3]),           # 中等，带一点弱拍
    'rb':        ([0, 1.75, 2.5],    [0.5, 2, 3.25]),      # 强切分
    'march':     ([0, 1, 2, 3],      [0, 1.5, 2]),         # 稳健 + 偶尔附点
    'lofi':      ([0, 2.5],          [1.5]),               # 稀疏慵懒
    'classical': ([0, 1, 2, 3],      [0, 1.5, 2.5]),       # 流动
}


def _chord_at(beat):
    if ENDING_BEAT is not None and beat >= ENDING_BEAT:
        return ENDING_CHORD
    ci = int(beat / BEATS_PER_CHORD) % len(CHORD_PROGRESSION)
    return CHORD_PROGRESSION[ci]


def _piano_voicing(chord):
    # Compact voicings avoid parallel octave jumps when chord roots change.
    notes = sorted(55 + (note - 55) % 12 for note in chord)
    if BACKING_TEXTURE == 1:
        notes = notes[1:] + [notes[0]+12]
    return notes


def _jazz_backing(midi, total_beats):
    """Light piano comping, upright bass and quiet swung ride cymbal."""
    midi.addProgramChange(0, 0, 0, 0)
    midi.addProgramChange(1, 1, 0, 32)
    for bar in range(0, total_beats, 4):
        chord = _chord_at(bar)
        ending = bar >= total_beats - 4
        grooves = ([(.67,.75,48),(2,1.0,57),(3.67,.25,42)],
                   [(0,1.2,53),(1.67,.65,44),(3,.75,50)],
                   [(.5,.5,46),(1.67,.5,52),(2.67,.8,48)])
        hits = [(0, 3.6, 56)] if ending else grooves[BACKING_TEXTURE]
        for offset, length, velocity in hits:
            for i, note in enumerate(_piano_voicing(chord)):
                midi.addNote(0, 0, note, bar + offset + i * .008, length, velocity - i * 2)
        bass = chord[0] - 12
        bass_hits = [(0, bass)] if ending else ([(0,bass),(1,chord[1]-12),(2,bass+7),(3,bass+12)]
                    if BACKING_TEXTURE == 1 else [(0,bass), (1,bass+7), (2,bass+12), (3,bass+7)])
        for offset, note in bass_hits:
            midi.addNote(1, 1, note, bar + offset, 3.6 if ending else .87, 59 if offset == 0 else 48)
        if not ending:
            for offset, velocity in [(0,35),(1,43),(1.67,28),(2,34),(3,43),(3.67,28)]:
                midi.addNote(2, 9, 51, bar + offset, .12, velocity)


def _rock_backing(midi, total_beats):
    """Classic light rock: restrained overdrive power chords, bass, backbeat."""
    midi.addProgramChange(0, 0, 0, 27 if BACKING_TEXTURE == 1 else 29)
    midi.addProgramChange(1, 1, 0, 33)  # Fingered electric bass
    for bar in range(0, total_beats, 4):
        chord = _chord_at(bar)
        root = 45 + (chord[0] - 45) % 12
        ending = bar >= total_beats - 4
        grooves = ([(0,.72,65),(.75,.23,45),(1.5,.4,53),(2,.7,63),(3.5,.38,49)],
                   [(0,1.35,63),(1.5,.3,48),(2,1.3,61),(3.5,.3,46)],
                   [(0,.38,62),(.5,.3,46),(1.5,.4,54),(2.5,.4,59),(3,.65,50)])
        hits = [(0,3.6,65)] if ending else grooves[BACKING_TEXTURE]
        for offset, length, velocity in hits:
            for i, note in enumerate([root, root+7, root+12]):
                midi.addNote(0, 0, note, bar + offset + i * .012, length, velocity - i * 5)
        bass_hits = [(0,3.6)] if ending else ([(0,1.5),(2,1.5)] if BACKING_TEXTURE == 1
                    else [(0,.85),(1,.7),(2,.85),(2.75,.3),(3.5,.4)])
        for offset, length in bass_hits:
            midi.addNote(1, 1, root-12, bar + offset, length, 72 if offset % 2 == 0 else 61)
        if ending:
            midi.addNote(2, 9, 36, bar, .15, 80)
            midi.addNote(2, 9, 49, bar, .5, 51)
            continue
        for offset in ((0,2,2.5),(0,1.5,2.5),(0,.75,2,3.5))[BACKING_TEXTURE]:
            midi.addNote(2, 9, 36, bar+offset, .13, 82 if offset % 2 == 0 else 59)
        for offset in (1,3):
            midi.addNote(2, 9, 38, bar+offset, .15, 76)
        for step in range(8):
            midi.addNote(2, 9, 42, bar+step*.5, .12, 42 if step % 2 == 0 else 29)
        if bar and bar // 4 % 4 == 3:
            midi.addNote(2, 9, 45, bar+3.5, .16, 51)
            midi.addNote(2, 9, 47, bar+3.75, .16, 54)


def _folk_backing(midi, total_beats):
    """Folk: 木吉他交替低音（1&3拍）+ 扫弦（2&4拍），单吉他"""
    midi.addProgramChange(0, 0, 0, 25)  # Steel Acoustic Guitar

    def strum(chord_notes, time, vel_base):
        for i, n in enumerate(chord_notes):
            if time + i * 0.02 < total_beats:
                midi.addNote(0, 0, n, time + i * 0.02, 0.5, max(32, vel_base - i * 5))

    t = 0
    while t < total_beats:
        chord = _chord_at(t)
        root = chord[0]
        fifth = chord[2] if len(chord) > 2 else root + 7
        bass_root = max(40, root - 12)
        bass_fifth = max(40, fifth - 12)

        if ENDING_BEAT is not None and t >= ENDING_BEAT:
            for i,note in enumerate(chord):
                midi.addNote(0,0,note,t+i*.02,3.5,55-i*4)
            break
        if BACKING_TEXTURE == 1:
            picked = [bass_root,chord[1],fifth,chord[-1],bass_fifth,chord[1],fifth,chord[-1]]
            for i,note in enumerate(picked):
                midi.addNote(0,0,note,t+i*.5,.8,58 if i%4==0 else 43)
            t += BEATS_PER_CHORD
            continue
        if BACKING_TEXTURE == 2:
            midi.addNote(0,0,bass_root,t,1.1,62)
            for offset,velocity in [(.5,44),(1.5,55),(2.5,45),(3,51)]:
                strum(list(reversed(chord)) if offset%1 else chord,t+offset,velocity)
            t += BEATS_PER_CHORD
            continue

        if t < total_beats:
            midi.addNote(0, 0, bass_root, t, 0.72, 66)         # 1拍: 低音根音
        if t + 1.5 < total_beats:
            strum(chord, t + 1.5, 55)                           # 1.5拍: 扫弦
        if t + 2.5 < total_beats:
            strum(chord, t + 2.5, 46)                           # 2.5拍: 轻扫
        if t + 3 < total_beats:
            midi.addNote(0, 0, bass_fifth, t + 3, 0.72, 62)    # 3拍: 低音5度
        if t + 3.5 < total_beats:
            strum(chord, t + 3.5, 52)                           # 3.5拍: 扫弦

        t += BEATS_PER_CHORD


def _rb_backing(midi, total_beats):
    """R&B: Rhodes 切分打点（1 / 1.75 / 2.5 / 3.75拍），单电钢"""
    midi.addProgramChange(0, 0, 0, 4)  # Electric Piano 1 (Rhodes)
    midi.addProgramChange(1, 1, 0, 33)

    t = 0
    while t < total_beats:
        chord = _chord_at(t)
        ending = ENDING_BEAT is not None and t >= ENDING_BEAT
        grooves = ([(0,65),(1.75,53),(2.5,58),(3.75,48)],
                   [(.5,56),(2,63),(3.25,48)],[(0,62),(1.5,52),(2.75,57)])
        for off, vel in ([(0,60)] if ending else grooves[BACKING_TEXTURE]):
            if t + off < total_beats:
                for i, n in enumerate(_piano_voicing(chord)):
                    midi.addNote(0, 0, n, t + off + i*.006, 3.5 if ending else .8, max(32, vel - i * 6))
        midi.addNote(1,1,chord[0]-12,t,3.5 if ending else 1.3,48)
        if not ending:
            midi.addNote(1,1,chord[0]-12,t+(2.5 if BACKING_TEXTURE == 1 else 2),1.0,42)
        t += BEATS_PER_CHORD


def _march_backing(midi, total_beats):
    """进行曲: 钢琴附点节奏（♩. ♪），强拍重音，单钢琴"""
    midi.addProgramChange(0, 0, 0, 0)  # Acoustic Grand Piano

    t = 0
    while t < total_beats:
        chord = _chord_at(t)
        ending = ENDING_BEAT is not None and t >= ENDING_BEAT
        if ending:
            for i,note in enumerate(chord):
                midi.addNote(0,0,note,t,3.6,70-i*5)
            break
        dotted = ((1.45,1.5,.42),(.9,1,.85),(1.2,1.5,.42))[BACKING_TEXTURE]
        for i, n in enumerate(chord):
            if t < total_beats:
                midi.addNote(0, 0, n, t, dotted[0], max(48, 80 - i * 7))
            if t + dotted[1] < total_beats:
                midi.addNote(0, 0, n, t + dotted[1], dotted[2], max(38, 62 - i * 7))
        if BACKING_TEXTURE == 2:
            midi.addNote(0,0,max(28,chord[0]-12),t,1.7,65)
        t += BEATS_PER_CHORD


def _lofi_backing(midi, total_beats):
    """Lo-fi: 懒散 swing Rhodes 琶音，前半小节弹后半留白，单电钢"""
    midi.addProgramChange(0, 0, 0, 4)  # Electric Piano 1 (Rhodes)
    SW = 0.14

    t = 0
    while t < total_beats:
        chord = _chord_at(t)
        if ENDING_BEAT is not None and t >= ENDING_BEAT:
            for i,note in enumerate(_piano_voicing(chord)):
                midi.addNote(0,0,note,t+i*.015,3.5,47-i*3)
            break
        if BACKING_TEXTURE == 1:
            for offset,velocity in [(.5+SW,46),(2.5+SW,40)]:
                for i,note in enumerate(_piano_voicing(chord)):
                    midi.addNote(0,0,note,t+offset+i*.015,1.1,velocity-i*3)
            t += BEATS_PER_CHORD
            continue
        offsets = [0, .5+SW, 1, 1.5+SW] if BACKING_TEXTURE == 0 else [.5+SW,1.5+SW,2,3]
        notes = chord[:4] if BACKING_TEXTURE == 0 else list(reversed(chord[:4]))
        for i, n in enumerate(notes):
            if t + offsets[i] < total_beats:
                midi.addNote(0, 0, n, t + offsets[i], 0.45, 52 if i % 2 == 0 else 40)
        t += BEATS_PER_CHORD


def _classical_backing(midi, total_beats):
    """古典: 钢琴 Alberti 低音（root-5th-3rd-5th 16分音符组），单钢琴"""
    midi.addProgramChange(0, 0, 0, 0)  # Acoustic Grand Piano

    t = 0
    while t < total_beats:
        chord = _chord_at(t)
        root = chord[0]
        third = chord[1] if len(chord) > 1 else root + 4
        fifth = chord[2] if len(chord) > 2 else root + 7
        if ENDING_BEAT is not None and t >= ENDING_BEAT:
            for i,note in enumerate(chord):
                midi.addNote(0,0,note,t+i*.012,3.6,55-i*4)
            break
        alberti = ([root-12,fifth-12,third-12,fifth-12],
                   [root-12,third-12,fifth-12,root],
                   [root,fifth-12,third-12,fifth-12])[BACKING_TEXTURE]
        for beat_off in range(min(BEATS_PER_CHORD, total_beats - t)):
            for j, note in enumerate(alberti):
                nt = t + beat_off + j * 0.25
                if nt < total_beats:
                    midi.addNote(0, 0, max(28, note), nt, 0.22, 62 if j == 0 else 44)

        t += BEATS_PER_CHORD


def generate_backing(duration, sr, music_beats=None, seed=0):
    """Render complete musical bars, reserving the remaining output for decay."""
    total_beats = music_beats or max(4, int(duration * BPM / 60 / 4) * 4)
    midi = MIDIFile(3)
    midi.addTempo(0, 0, BPM)
    performance = ExpressiveMidi(midi, BPM, total_beats, seed)
    backing_fns = {
        'rock': _rock_backing, 'jazz': _jazz_backing, 'folk': _folk_backing,
        'rb': _rb_backing, 'march': _march_backing, 'lofi': _lofi_backing,
        'classical': _classical_backing,
    }
    backing_fns[GENRE_KEY](performance, total_beats)
    with tempfile.TemporaryDirectory(prefix='meow_backing_') as folder:
        midi_path, wav_path = os.path.join(folder, 'backing.mid'), os.path.join(folder, 'backing.wav')
        with open(midi_path, 'wb') as output:
            midi.writeFile(output)
        subprocess.run(
            ['fluidsynth', '-ni', '-F', wav_path, '-r', str(sr), SOUNDFONT, midi_path],
            capture_output=True, check=True, timeout=90,
        )
        backing, _ = librosa.load(wav_path, sr=sr, mono=True)
    return backing


def reduce_noise_gently(audio):
    """Use an actually quiet interval, never assume the first second is noise."""
    import noisereduce as nr
    window = min(len(audio), int(.25 * SR))
    if window < 512:
        return audio
    energy = uniform_filter1d(np.asarray(audio, dtype=float) ** 2, window)
    valid = energy[window//2:len(audio)-window//2] if len(audio) > window else energy
    if not len(valid) or np.max(energy) < 1e-10:
        return audio
    index = int(np.argmin(valid))
    # With no quiet stretch, retain the sample instead of stripping its voice.
    if float(valid[index]) > max(1e-10, float(np.percentile(energy, 85)) * .18):
        return audio
    noise = audio[index:index+window]
    return nr.reduce_noise(y=audio, sr=SR, y_noise=noise, stationary=True, prop_decrease=.45)


def analyze_files(input_paths):
    """加载 + 降噪 + 检测猫叫 + 提取音高，返回 (segments, recommendations)。
    segments: [{id, start, end, confidence, pitch, events, audio}, ...]（audio 为降噪后整段）"""
    if isinstance(input_paths, str):
        input_paths = [input_paths]

    segments, sid = [], 0
    for path in input_paths:
        audio, _ = librosa.load(path, sr=SR, mono=True)
        audio_clean = reduce_noise_gently(audio)
        for s, e, c in detect_cat_segments(audio_clean):
            evs = extract_note_events(audio_clean, SR, s, e)
            if not evs:
                continue
            segments.append({
                'id': sid, 'start': float(s), 'end': float(e), 'confidence': float(c),
                'pitch': evs[0]['midi'], 'events': evs, 'audio': audio_clean,
            })
            sid += 1
        print(f"降噪完成")

    recs = []
    if segments:
        recs = recommend_genres(segments)
    return segments, recs


_RENDER_LOCK = threading.Lock()


def render_from_segments(segments, genre_key, out_path, *, bpm=None,
                         accompaniment_volume=60, voice_volume=100, target_duration=OUTPUT_DURATION, variation=0):
    # The arranger uses global tempo/chords; keep each render's settings together.
    with _RENDER_LOCK:
        return _render_from_segments(segments, genre_key, out_path, bpm=bpm,
                                     accompaniment_volume=accompaniment_volume,
                                     voice_volume=voice_volume, target_duration=target_duration, variation=variation)


def _render_from_segments(segments, genre_key, out_path, *, bpm=None,
                          accompaniment_volume=60, voice_volume=100, target_duration=OUTPUT_DURATION, variation=0):
    """用（已筛选的）segments 渲染一首 MP3 到 out_path，返回时长（秒）"""
    global BPM, CHORD_PROGRESSION, ENDING_BEAT, ENDING_CHORD, BACKING_TEXTURE
    if not segments or genre_key not in GENRES:
        raise ValueError('A supported style and at least one meow are required')
    apply_genre(genre_key)
    BACKING_TEXTURE = backing_texture(variation)
    if bpm is not None:
        BPM = float(bpm)
    all_events = [event for segment in segments for event in segment['events']]
    CHORD_PROGRESSION = build_generated_progression(genre_key, all_events, variation=variation)
    tonic, mode = detect_key(all_events)
    scale = [(tonic + note) % 12 for note in (MAJOR_SCALE if mode == 'maj' else MINOR_SCALE)]
    ENDING_CHORD = [48 + tonic, 48 + tonic + (4 if mode == 'maj' else 3), 55 + tonic]
    if genre_key == 'rock':
        ENDING_CHORD = [48 + tonic, 55 + tonic, 60 + tonic]
    longest_phrase = max(segment['end'] - segment['start'] for segment in segments)
    # Auditions use the same full arrangement and ending as the saved track.
    music_beats, out_dur = song_length(BPM, max(OUTPUT_DURATION, target_duration, longest_phrase + 8 * 60 / BPM))
    ENDING_BEAT = music_beats - 4
    out_samples = int(round(out_dur * SR))
    seed = source_seed(segments, genre_key, SR, variation)
    cat_track = arrange_voice(segments, SR, BPM, music_beats, out_samples, genre_key,
                              voice_patterns(genre_key, variation), _chord_at, scale, seed)
    backing = generate_backing(out_dur, SR, music_beats, seed)
    backing = np.pad(backing, (0, max(0, out_samples - len(backing))))[:out_samples]
    mixed = mix_tracks(cat_track, backing, SR, accompaniment_volume, voice_volume)
    if target_duration < OUTPUT_DURATION:
        mixed = preview_excerpt(mixed, cat_track, SR, target_duration)
        out_dur = len(mixed)/SR
    with tempfile.TemporaryDirectory(prefix='meow_mix_') as folder:
        wav_path = os.path.join(folder, 'mix.wav')
        sf.write(wav_path, mixed, SR)
        subprocess.run(
            ['ffmpeg', '-y', '-i', wav_path, '-codec:a', 'libmp3lame', '-b:a', '192k', out_path],
            capture_output=True, text=True, check=True, timeout=90,
        )
    return out_dur


def generate(input_paths, genre_key=None):
    """CLI 入口：分析 + 渲染，输出 output_<genre>.mp3"""
    if isinstance(input_paths, str):
        input_paths = [input_paths]

    print(f"\n{'='*50}")
    print(f"素材：{', '.join(os.path.basename(p) for p in input_paths)}")
    print(f"{'='*50}\n")
    print("分析中（加载 / 降噪 / 检测 / 提取音高）...")

    segments, recommendations = analyze_files(input_paths)
    if not segments:
        print("❌ 所有素材中均未检测到可用猫叫，请换一段更清晰的录音")
        return

    print(f"\n✅ 共 {len(segments)} 段可用猫叫：")
    for x in segments:
        print(f"   #{x['id']}  {x['start']:.2f}s-{x['end']:.2f}s  "
              f"{midi_to_name(x['pitch'])}（置信度 {x['confidence']:.2f}）")

    print(f"\n🎵 风格推荐（按编排适配排序）：")
    for rank, (k, score) in enumerate(recommendations):
        print(f"   {rank+1}. {GENRES[k]['label']}")

    if genre_key is None:
        genre_key = recommendations[0][0]
    print(f"\n→ 使用风格：{GENRES[genre_key]['label']}（BPM {GENRES[genre_key]['bpm']}）")

    output_dir = os.path.dirname(os.path.abspath(input_paths[0]))
    out_path = os.path.join(output_dir, f'output_{genre_key}.mp3')
    render_from_segments(segments, genre_key, out_path)

    if os.path.exists(out_path):
        print(f"\n✅ 完成！输出：{out_path}")
    else:
        print(f"❌ 输出失败")


if __name__ == '__main__':
    if len(sys.argv) < 2:
        keys = ' | '.join(GENRES.keys())
        print(f"用法：python generate.py <录音1> [录音2 ...] [风格]")
        print(f"风格可选：{keys}（不填则自动推荐最适合的）")
        print(f"例如：python generate.py ~/Desktop/cat.mp3 ~/Desktop/cat2.mp3 jazz")
        sys.exit(1)
    args = sys.argv[1:]
    genre = args[-1] if args[-1] in GENRES else None
    paths = [a for a in args if a not in GENRES]
    generate(paths, genre)
