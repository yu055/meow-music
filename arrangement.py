"""Phrase-level arranging and gentle mixing, shared by every musical style."""
import hashlib
import math
import random
import numpy as np
import librosa
from scipy.ndimage import uniform_filter1d
from phrase_timing import fit_to_beats, resize_phrase


def song_length(bpm, target_seconds=24):
    # Finish an even number of complete 4/4 bars, then let instruments decay.
    bars = max(4, int(math.floor(target_seconds * bpm / 240 / 2 + .5)) * 2)
    beats = bars * 4
    return beats, beats * 60 / bpm + 1.4


def source_seed(segments, genre, sr, variation=0):
    digest = hashlib.sha256(genre.encode())
    digest.update(str(int(variation)).encode())
    for segment in segments:
        clip = segment['audio'][int(segment['start'] * sr):int(segment['end'] * sr)]
        digest.update(np.asarray(clip, dtype=np.float32).tobytes())
    return int.from_bytes(digest.digest()[:8], 'little')


def preview_excerpt(mixed, voice, sr, seconds):
    """Take the opening of the same arrangement, ending in a gap after a full meow."""
    wanted = min(len(mixed), int(round(seconds*sr)))
    if wanted >= len(mixed):
        return mixed
    envelope = uniform_filter1d(np.abs(voice), max(1,int(.04*sr)))
    quiet = envelope < max(1e-7,float(envelope.max())*.001)
    # Only fade accompaniment in a quiet gap, never chop a currently sounding cat.
    edges = np.diff(np.pad(quiet.astype(np.int8),(1,1)))
    fade = max(1,int(.15*sr))
    for begin,end in zip(np.flatnonzero(edges==1),np.flatnonzero(edges==-1)):
        cut = max(wanted,int(begin)+fade)
        if cut <= end:
            excerpt = mixed[:cut].copy()
            excerpt[-fade:] *= np.linspace(1,0,fade)**2
            return excerpt
    return mixed


def prepare_phrases(segments, sr):
    phrases = []
    for segment in segments:
        # Events belong to this recording; equal timestamps in another upload
        # must never change the pitch assigned to this cat's sample.
        events = segment['events']
        if not events:
            continue
        start, end = int(segment['start'] * sr), int(segment['end'] * sr)
        clip = np.asarray(segment['audio'][start:end], dtype=np.float64).copy()
        if len(clip) < 64 or not np.isfinite(clip).all():
            continue
        clip -= np.mean(clip)
        rms = float(np.sqrt(np.mean(clip * clip)))
        if rms < 1e-7:
            continue
        # Balance samples without forcing every quiet breath to full volume.
        clip *= min(2.0, .16 / rms, .85 / max(np.max(np.abs(clip)), 1e-8))
        ordered = sorted(events, key=lambda event: event['midi'])
        weights = np.array([max(.01, event['end'] - event['start']) for event in ordered])
        median = int(np.searchsorted(np.cumsum(weights), weights.sum() / 2))
        pitch = int(ordered[median]['midi'])
        envelope = uniform_filter1d(np.abs(clip), max(1, int(.008 * sr)))
        onset = int(np.argmax(envelope > envelope.max() * .12))
        # Keep the whole meow and natural glide. Only the waveform boundaries
        # receive short anti-click ramps, instead of an 80 ms attack fade.
        attack = min(int(.008 * sr), len(clip) // 4)
        release = min(int(.035 * sr), len(clip) // 4)
        clip[:attack] *= np.linspace(0, 1, attack) ** 2
        clip[-release:] *= np.linspace(1, 0, release) ** 2
        phrases.append({'clip': clip, 'pitch': pitch, 'onset': onset, 'source_id': segment['id'],
                        'pitch_events': [(event['midi'], max(0, event['end'] - event['start']))
                                         for event in events]})
    return phrases


def pitch_distance(note, pitch_classes):
    return min(min((note - pc) % 12, (pc - note) % 12) for pc in pitch_classes)


def gentle_shift(pitch, targets):
    pcs = {note % 12 for note in targets}
    # A whole-phrase shift preserves slides and vowels; keep it within a tone.
    return min(range(-2, 3), key=lambda shift: (pitch_distance(pitch + shift, pcs), abs(shift)))


def phrase_slots(music_beats, genre, patterns):
    """Shared rhythmic opportunities for rendering and recommendation dry runs."""
    bars = music_beats // 4
    for bar in range(1, bars):  # one bar of instrumental introduction
        ending = bar == bars - 1
        pattern_index = (bar - 1) % len(patterns)
        offsets = [0] if ending else list(patterns[pattern_index])
        if not ending and bar % 4 == 0:
            offsets = [offset for offset in offsets if offset < 2.5]
        for slot, offset in enumerate(offsets):
            swing = .17 if genre == 'jazz' else .14 if genre == 'lofi' else 0
            swung = offset + (swing if abs(offset % 1 - .5) < .01 else 0)
            beat = bar * 4 + swung
            yield pattern_index, slot, offset, beat, ending


def plan_phrases(phrases, sr, bpm, music_beats, genre, patterns, chord_at, scale, seed, *, reference_bpm=None):
    rng = random.Random(seed)
    beat_seconds = 60 / bpm
    lead_in = max((phrase['onset']/sr for phrase in phrases),default=0)
    timings = [fit_to_beats(p,sr,bpm,reference_bpm or bpm,lead_in) for p in phrases]
    motif, plan = {}, []
    next_beat, previous_end, last_index, last_pitch = 0.0, 0.0, None, None
    for pattern_index, slot, offset, beat, ending in phrase_slots(music_beats, genre, patterns):
        time = beat * beat_seconds
        # Groove offsets are already in phrase_slots. Align the audible onset
        # to that grid and keep its allocation in beats when tempo changes.
        if beat < next_beat-1e-8:
            continue
        targets = chord_at(beat) if ending or offset % 1 == 0 else scale
        pcs = {note % 12 for note in targets}
        choices = []
        for index, phrase in enumerate(phrases):
            timing = timings[index]
            shift = gentle_shift(phrase['pitch'], targets)
            pitch = phrase['pitch'] + shift
            remaining = (timing['samples'] - timing['onset']) / sr
            if time-timing['onset']/sr < previous_end+.02:
                continue
            if time + remaining > music_beats * beat_seconds:
                continue
            score = pitch_distance(pitch, pcs) * 3 + abs(shift) * .2
            score += abs(math.log(timing['body_rate']))*.4
            score += .9 if index == last_index and len(phrases) > 1 else 0
            score += min(abs(pitch - last_pitch), 12) * .06 if last_pitch is not None else 0
            if motif.get((pattern_index, slot)) == index:
                score -= .8  # repeat a recognizable motif, with room for answers
            choices.append((score + rng.uniform(0, .08), index, shift))
        if not choices:
            continue
        _, index, shift = min(choices)
        phrase = phrases[index]
        timing = timings[index]
        motif.setdefault((pattern_index, slot), index)
        accent = 1.0 if offset % 2 == 0 else .88
        gain = accent * rng.uniform(.94, 1.02) * (.9 if ending else 1)
        plan.append({'time': time, 'index': index, 'shift': shift, 'gain': gain,
                     'targets': tuple(sorted(pcs)), 'beat':beat, **timing})
        next_beat = beat+timing['beats']
        previous_end = time+(timing['samples']-timing['onset'])/sr
        last_index, last_pitch = index, phrase['pitch'] + shift
    return plan


def arrangement_fit(phrases, plan, slot_count):
    """Heuristic template compatibility, never a probability of sounding good.

    Prefer retaining the template's rhythm without cutting tails, needing less
    pitch correction, and using the available recordings instead of one loop.
    Weights are product heuristics pending listening feedback, not learned data.
    """
    if not plan or not phrases or not slot_count:
        return {'rhythm': 0.0, 'pitch': 0.0, 'variety': 0.0, 'score': 0.0}
    rhythm = min(1.0, len(plan) / slot_count)
    pitch_fits = []
    for event in plan:
        phrase = phrases[event['index']]
        notes = phrase.get('pitch_events', [(phrase['pitch'], 1.0)])
        weight = sum(duration for _, duration in notes)
        distance = sum(pitch_distance(pitch + event['shift'], event['targets']) * duration
                       for pitch, duration in notes) / max(weight, 1e-9)
        pitch_fits.append(.7 * math.exp(-distance / 1.5)
                          + .3 * math.exp(-abs(event['shift']) / 2))
    pitch = float(np.mean(pitch_fits))
    coverage = len({event['index'] for event in plan}) / min(len(phrases), len(plan))
    # With a single source, repeating it is unavoidable and style-independent.
    repeats = (sum(a['index'] == b['index'] for a, b in zip(plan, plan[1:]))
               / max(1, len(plan) - 1)) if len(phrases) > 1 else 0.0
    variety = .5 * coverage + .5 * (1 - repeats)
    return {'rhythm': rhythm, 'pitch': pitch, 'variety': variety,
            'score': .5 * rhythm + .35 * pitch + .15 * variety}


def arrange_voice(segments, sr, bpm, music_beats, total_samples, genre, patterns, chord_at, scale, seed, *, reference_bpm=None):
    phrases = prepare_phrases(segments, sr)
    track = np.zeros(total_samples)
    if not phrases:
        return track
    plan = plan_phrases(phrases, sr, bpm, music_beats, genre, patterns, chord_at, scale, seed,reference_bpm=reference_bpm)
    cache = {}
    for event in plan:
        phrase = phrases[event['index']]
        key = event['index'], event['shift'], event['samples']
        if key not in cache:
            clip = resize_phrase(phrase,sr,event['samples'])
            if event['shift'] and len(clip) >= 1024:
                clip = librosa.effects.pitch_shift(clip, sr=sr, n_steps=event['shift'],
                                                  n_fft=1024, hop_length=256)
            cache[key] = clip
        clip = cache[key]
        start = round(event['time'] * sr) - event['onset']
        source_start = max(0, -start)
        start = max(0, start)
        count = min(len(clip) - source_start, total_samples - start)
        if count > 0:
            track[start:start + count] += clip[source_start:source_start + count] * event['gain']
    return track


class ExpressiveMidi:
    """Small repeatable timing/velocity variations, with phrase-level dynamics."""
    def __init__(self, midi, bpm, music_beats, seed):
        self.midi, self.bpm, self.music_beats = midi, bpm, music_beats
        self.rng = random.Random(seed)

    def addProgramChange(self, *args):
        self.midi.addProgramChange(*args)

    def addNote(self, track, channel, pitch, time, duration, volume):
        if time >= self.music_beats:
            return
        phrase = int(time // 4) % 4
        dynamic = [.94, 1.0, 1.035, .91][phrase]
        if time < 4:
            dynamic *= .78
        if time >= self.music_beats - 4:
            dynamic *= .9
        jitter = self.rng.uniform(-.006, .006) * self.bpm / 60
        start = max(0, time + jitter)
        length = min(duration * self.rng.uniform(.97, 1.035), self.music_beats - start + .5)
        velocity = int(np.clip(round(volume * dynamic) + self.rng.randint(-3, 3), 1, 120))
        self.midi.addNote(track, channel, int(np.clip(pitch, 0, 127)), start, max(.02, length), velocity)


def _level(audio, target, ceiling):
    if not np.isfinite(audio).all():
        raise ValueError('Non-finite audio')
    active = audio[np.abs(audio) > max(1e-6, np.max(np.abs(audio)) * .04)]
    if not len(active):
        return audio.copy()
    rms = np.sqrt(np.mean(active * active))
    return audio * min(target / max(rms, 1e-8), ceiling / max(np.max(np.abs(audio)), 1e-8))


def mix_tracks(voice, backing, sr, accompaniment_volume, voice_volume):
    voice = _level(voice, .16, .78) * voice_volume / 100
    backing = _level(backing, .095, .65) * accompaniment_volume / 60
    # Gently make room for the cat, rather than keeping both stems equally loud.
    envelope = uniform_filter1d(np.abs(voice), max(1, int(.09 * sr)))
    backing *= 1 - .22 * np.clip(envelope / .10, 0, 1)
    # Very short room reflections glue the otherwise dry sample to the instruments.
    mixed = voice + backing
    room = mixed.copy()
    for seconds, amount in [(0.047, .065), (0.083, .045), (0.131, .025)]:
        delay = int(seconds * sr)
        if delay < len(room):
            room[delay:] += mixed[:-delay] * amount
    room *= min(1.0, .92 / max(float(np.max(np.abs(room))), 1e-8))
    attack = min(int(.012 * sr), len(room) // 4)
    release = min(int(.65 * sr), len(room) // 4)
    room[:attack] *= np.linspace(0, 1, attack)
    room[-release:] *= np.linspace(1, 0, release) ** 2
    return room
