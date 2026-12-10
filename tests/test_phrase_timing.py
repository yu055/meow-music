import unittest
import numpy as np
import librosa
from phrase_timing import fit_to_beats,resize_phrase,protected_regions
from arrangement import prepare_phrases,plan_phrases,arrange_voice,song_length
from test_recommendations import clip
from variations import voice_patterns

SR=22050

def plan(duration,bpm,reference=100,seconds=24):
    phrases=prepare_phrases([clip(duration)],SR)
    beats,_=song_length(bpm,seconds)
    events=plan_phrases(phrases,SR,bpm,beats,'march',voice_patterns('march',0),lambda beat:[57,60,64],[0,2,4,5,7,9,11],8,reference_bpm=reference)
    return phrases,events,beats

class PhraseTimingTests(unittest.TestCase):
    def test_tempo_changes_duration_and_keeps_actual_onsets_on_the_beat_grid(self):
        counts=[];lengths=[]
        for bpm in (80,100,120,140,160):
            phrases,events,beats=plan(.8,bpm)
            self.assertGreater(len(events),4)
            lengths.append(np.mean([e['samples'] for e in events]))
            counts.append(len(events)/(beats*60/bpm))
            for e in events:
                self.assertAlmostEqual(e['time']*bpm/60,e['beat'])
                self.assertAlmostEqual(e['beats']*2,round(e['beats']*2))
                self.assertGreaterEqual(e['body_rate'],.90-1e-6)
                self.assertLessEqual(e['body_rate'],1.35+1e-6)
            for a,b in zip(events,events[1:]):
                tail=a['time']+(a['samples']-a['onset'])/SR
                attack=b['time']-b['onset']/SR
                self.assertGreaterEqual(attack-tail,.019)
                self.assertGreaterEqual(b['beat']+1e-8,a['beat']+a['beats'])
        self.assertLess(lengths[-1],lengths[0])
        self.assertGreater(counts[-1],counts[0])

    def test_middle_resize_preserves_pitch_and_untouched_attack_and_tail(self):
        phrases=prepare_phrases([clip(.9)],SR);phrase=phrases[0]
        head,tail,overlap=protected_regions(phrase,SR)
        fixed=head+tail-2*overlap
        for rate in (.91,1.12,1.30):
            samples=fixed+round((len(phrase['clip'])-fixed)/rate)
            out=resize_phrase(phrase,SR,samples)
            self.assertEqual(len(out),samples);self.assertTrue(np.isfinite(out).all())
            np.testing.assert_array_equal(out[:head-overlap],phrase['clip'][:head-overlap])
            np.testing.assert_array_equal(out[-tail+overlap:],phrase['clip'][-tail+overlap:])
            self.assertEqual(out[0],0);self.assertEqual(out[-1],0)
            f0=librosa.yin(out[head:-tail],fmin=300,fmax=650,sr=SR,frame_length=1024)
            self.assertLess(abs(float(np.median(f0))-440),5)
            for boundary in (head, len(out)-tail):
                self.assertLess(float(np.max(np.abs(np.diff(out[boundary-32:boundary+32])))),.08)

    def test_long_calls_reserve_more_beats_instead_of_losing_their_tail(self):
        phrases,events,beats=plan(3.6,180)
        self.assertTrue(events)
        for e in events:
            self.assertGreater(e['beats'],4)
            self.assertGreater(e['samples'],len(phrases[0]['clip'])*.70)
            self.assertLessEqual(e['time']+(e['samples']-e['onset'])/SR,beats*60/180)

    def test_short_calls_are_not_stretched_and_inputs_remain_unchanged(self):
        phrases=prepare_phrases([clip(.18)],SR);phrase=phrases[0];before=phrase['clip'].copy()
        timing=fit_to_beats(phrase,SR,160,100,phrase['onset']/SR)
        self.assertEqual(timing['samples'],len(before))
        out=resize_phrase(phrase,SR,timing['samples']);np.testing.assert_array_equal(out,before)
        np.testing.assert_array_equal(phrase['clip'],before)

    def test_full_render_uses_planned_lengths_and_remains_repeatable(self):
        segments=[clip(.8)];phrases,events,beats=plan(.8,140)
        samples=round((beats*60/140+1.4)*SR)
        args=(segments,SR,140,beats,samples,'march',voice_patterns('march',0),lambda beat:[57,60,64],[0,2,4,5,7,9,11],8)
        first=arrange_voice(*args,reference_bpm=100);second=arrange_voice(*args,reference_bpm=100)
        np.testing.assert_array_equal(first,second)
        for a,b in zip(events,events[1:]):
            end=round(a['time']*SR)-a['onset']+a['samples']
            start=round(b['time']*SR)-b['onset']
            self.assertLess(end,start)
            self.assertLess(float(np.max(np.abs(first[end:start]))),1e-10)

if __name__=='__main__':unittest.main()
