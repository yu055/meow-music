import unittest
from unittest.mock import patch
import subprocess
import numpy as np
import generate as gen
from arrangement import (prepare_phrases, plan_phrases, arrange_voice, song_length,
                         source_seed, mix_tracks, ExpressiveMidi)


class Notes:
    def __init__(self):
        self.notes, self.programs = [], []

    def addProgramChange(self, *args):
        self.programs.append(args)

    def addNote(self, *args):
        self.notes.append(args)


def recording(pitch=69, start=0, ident=0):
    sr = gen.SR
    duration = .8
    t = np.arange(int(duration * sr)) / sr
    clip = .22 * np.sin(2 * np.pi * 440 * t) * np.sin(np.pi * t / duration) ** 2
    audio = np.pad(clip, (int(start * sr), int(.1 * sr)))
    return {'id':ident, 'audio':audio, 'start':start, 'end':start+duration,
            'events':[{'start':start+.05,'end':start+.7,'midi':pitch}], 'pitch':pitch, 'confidence':1}


class ArrangingTest(unittest.TestCase):
    def setUp(self):
        gen.apply_genre('folk')

    def test_detector_keeps_soft_attack_and_decaying_tail(self):
        sr = gen.SR
        t = np.arange(sr * 3) / sr
        envelope = np.zeros_like(t)
        active = (t >= .5) & (t < 2.3)
        x = t[active] - .5
        envelope[active] = np.minimum(1, x/.15) * np.exp(-np.maximum(0,x-.4)*2.3)
        audio = .4 * envelope * np.sin(2*np.pi*680*t)
        segments = gen.detect_cat_segments(audio)
        self.assertEqual(len(segments), 1)
        start, end, _ = segments[0]
        self.assertLessEqual(start, .52)
        self.assertGreaterEqual(end, 2.3)
        self.assertLessEqual(end, len(audio)/sr)

    def test_detector_handles_silence_and_an_unfinished_recording(self):
        self.assertEqual(gen.detect_cat_segments(np.zeros(gen.SR)), [])
        t = np.arange(gen.SR*2)/gen.SR
        signal = np.where(t>.4, .3*np.sin(2*np.pi*600*t), 0)
        segments = gen.detect_cat_segments(signal)
        self.assertEqual(len(segments), 1)
        self.assertEqual(segments[0][1], 2)

    def test_short_syllable_gap_is_preserved_but_distinct_meows_stay_separate(self):
        t = np.arange(gen.SR*4)/gen.SR
        mask = ((t>.5)&(t<.9)) | ((t>.96)&(t<1.4)) | ((t>2.6)&(t<3.2))
        segments = gen.detect_cat_segments(.3*mask*np.sin(2*np.pi*700*t))
        self.assertEqual(len(segments), 2)
        self.assertLess(segments[0][0], .5)
        self.assertGreater(segments[0][1], 1.4)
        self.assertLess(segments[0][1], segments[1][0])

    def test_noise_cleanup_keeps_opening_call_and_reduces_background(self):
        t=np.arange(2*gen.SR)/gen.SR
        voice=np.where(t<.8,.12*np.sin(2*np.pi*620*t),0)
        audio=voice+np.random.default_rng(4).normal(0,.003,len(t))
        cleaned=gen.reduce_noise_gently(audio)
        self.assertGreater(np.corrcoef(cleaned[:gen.SR//2],voice[:gen.SR//2])[0,1],.99)
        quiet=t>1.2
        self.assertLess(np.linalg.norm(cleaned[quiet]),np.linalg.norm(audio[quiet])*.5)

    def test_equal_timestamps_from_separate_files_keep_own_pitch(self):
        phrases = prepare_phrases([recording(60,ident=0),recording(79,ident=1)],gen.SR)
        self.assertEqual([p['pitch'] for p in phrases],[60,79])
        self.assertEqual([p['source_id'] for p in phrases],[0,1])
        self.assertEqual(len(phrases[0]['clip']), int(.8*gen.SR))
        self.assertEqual(phrases[0]['clip'][0], 0)
        self.assertEqual(phrases[0]['clip'][-1], 0)

    def test_phrase_plan_preserves_tails_bounded_tuning_and_intro(self):
        phrases = prepare_phrases([recording(70),recording(72,ident=1)],gen.SR)
        args = (phrases, gen.SR, 118, 48, 'rock', gen.RHYTHM_PATTERNS['rock'],
                lambda beat:[60,67,72], [0,2,4,5,7,9,11], 7)
        plan = plan_phrases(*args)
        self.assertGreater(len(plan), 3)
        self.assertEqual(plan, plan_phrases(*args))
        self.assertGreaterEqual(plan[0]['time'], 4*60/118-.006)
        for event in plan:
            self.assertLessEqual(abs(event['shift']), 2)
        for before, after in zip(plan,plan[1:]):
            phrase = phrases[before['index']]
            end = before['time']+(before['samples']-before['onset'])/gen.SR
            next_start = after['time']-after['onset']/gen.SR
            self.assertGreaterEqual(next_start, end-.03)

    def test_recording_position_does_not_change_arrangement_length_or_seed(self):
        early, late = [recording(start=0)], [recording(start=120)]
        self.assertEqual(source_seed(early,'rock',gen.SR),source_seed(late,'rock',gen.SR))
        for bpm in [50,75,90,118,180]:
            beats, duration = song_length(bpm)
            self.assertEqual(beats%8,0)
            self.assertAlmostEqual(duration,beats*60/bpm+1.4)
            self.assertLessEqual(abs(duration - 1.4 - 24), 240/bpm + .001)

    def test_late_source_timestamp_does_not_make_a_two_minute_song(self):
        def silent_voice(segments, sr, bpm, beats, samples, *args, **kwargs):
            return np.zeros(samples)
        with patch('generate.arrange_voice',side_effect=silent_voice), \
             patch('generate.generate_backing',return_value=np.zeros(1)), \
             patch('generate.sf.write'), patch('generate.subprocess.run'):
            duration = gen.render_from_segments([recording(start=120)],'folk','unused.mp3')
        self.assertAlmostEqual(duration,song_length(90)[1])

    def test_rock_has_distinct_guitar_bass_drums_and_final_sustain(self):
        gen.apply_genre('rock')
        midi = Notes()
        gen._rock_backing(midi,32)
        self.assertIn((0,0,0,29),midi.programs)
        self.assertIn((1,1,0,33),midi.programs)
        self.assertEqual({note[1] for note in midi.notes},{0,1,9})
        drums = {note[2] for note in midi.notes if note[1]==9}
        self.assertTrue({36,38,42}.issubset(drums))
        self.assertTrue(any(note[1]==0 and note[3]>=28 and note[4]>3 for note in midi.notes))
        self.assertTrue(all(0<=note[3]<32 for note in midi.notes))

    def test_short_audition_keeps_complete_bars_and_tail_without_changing_full_song_length(self):
        with patch('generate.arrange_voice',side_effect=lambda segments,sr,bpm,beats,samples,*args,**kwargs: np.zeros(samples)), \
             patch('generate.generate_backing',return_value=np.zeros(1)), \
             patch('generate.sf.write'), patch('generate.subprocess.run'):
            preview = gen.render_from_segments([recording()],'rock','unused.mp3',target_duration=12)
            full = gen.render_from_segments([recording()],'rock','unused.mp3')
        self.assertAlmostEqual(preview,12)
        self.assertAlmostEqual(full,song_length(118,24)[1])
        self.assertLess(preview,full)

    def test_performance_is_repeatable_and_not_identical_every_bar(self):
        first, second = Notes(), Notes()
        for collector in [first,second]:
            expressive = ExpressiveMidi(collector,90,32,7)
            for beat in range(32):
                expressive.addNote(0,0,60,beat,.7,70)
        self.assertEqual(first.notes,second.notes)
        self.assertGreater(len({note[-1] for note in first.notes}),4)

    def test_volume_controls_silence_and_click_free_song_boundaries(self):
        t = np.arange(gen.SR*3)/gen.SR
        voice, backing = .4*np.sin(2*np.pi*500*t), .3*np.sin(2*np.pi*120*t)
        silent = mix_tracks(voice,backing,gen.SR,0,0)
        self.assertTrue(np.all(silent==0))
        mixed = mix_tracks(voice,backing,gen.SR,100,100)
        self.assertTrue(np.isfinite(mixed).all())
        self.assertLessEqual(np.max(np.abs(mixed)), .921)
        self.assertEqual(mixed[0],0)
        self.assertEqual(mixed[-1],0)
        self.assertTrue(np.any(mix_tracks(voice,backing,gen.SR,0,100)))
        self.assertTrue(np.any(mix_tracks(voice,backing,gen.SR,60,0)))

    def test_all_styles_including_rock_are_available(self):
        styles = gen.recommend_genres([recording()],n=len(gen.GENRES))
        self.assertEqual(len(styles),7)
        self.assertIn('rock',[key for key,score in styles])

    def test_backing_renderer_failure_is_not_silently_replaced_with_silence(self):
        with patch('generate.subprocess.run',side_effect=subprocess.CalledProcessError(1,'fluidsynth')):
            with self.assertRaises(subprocess.CalledProcessError):
                gen.generate_backing(5,gen.SR,music_beats=8)


if __name__ == '__main__':
    unittest.main()
