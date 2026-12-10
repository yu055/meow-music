import unittest
from unittest.mock import patch
import numpy as np
import generate as gen
from arrangement import source_seed,preview_excerpt
from variations import voice_patterns,backing_texture
from test_arrangement import recording,Notes


class VariationTests(unittest.TestCase):
    def test_each_style_has_distinct_adjacent_harmonies_and_voice_motifs(self):
        segments=[recording(69),recording(72,ident=1)]
        events=[e for segment in segments for e in segment['events']]
        for genre in gen.GENRES:
            with self.subTest(genre=genre):
                chords=[gen.build_generated_progression(genre,events,variation=v,announce=False) for v in range(3)]
                self.assertEqual(len({str(c) for c in chords}),3)
                self.assertEqual(len({voice_patterns(genre,v) for v in range(3)}),3)
                self.assertEqual(chords[1],gen.build_generated_progression(genre,events,variation=1,announce=False))

    def test_accompaniment_patterns_change_beyond_timing_humanization(self):
        for genre in gen.GENRES:
            signatures=[]
            for version in range(3):
                gen.apply_genre(genre);gen.BACKING_TEXTURE=backing_texture(version)
                gen.ENDING_BEAT=28;gen.ENDING_CHORD=gen.CHORD_PROGRESSION[0]
                midi=Notes();getattr(gen,'_'+genre+'_backing')(midi,32)
                signatures.append(str(midi.notes))
                self.assertTrue(all(0<=note[3]<32 for note in midi.notes))
            self.assertEqual(len(set(signatures)),3,genre)

    def test_preview_and_full_use_identical_composition_before_the_excerpt_fade(self):
        snapshots=[]
        def voice(segments,sr,bpm,beats,samples,genre,patterns,chord_at,scale,seed,**kwargs):
            snapshots.append((beats,patterns,[chord_at(b)[:] for b in range(0,beats,4)],seed))
            return .1*np.sin(np.arange(samples)*.1)
        with patch('generate.arrange_voice',side_effect=voice), \
             patch('generate.generate_backing',return_value=np.zeros(1)), \
             patch('generate.sf.write'),patch('generate.subprocess.run'):
            gen.render_from_segments([recording()],'march','unused.mp3',variation=5,target_duration=12)
            gen.render_from_segments([recording()],'march','unused.mp3',variation=5)
        self.assertEqual(snapshots[0],snapshots[1])

    def test_excerpt_waits_for_meow_end_and_keeps_the_full_song_prefix(self):
        sr=1000;voice=np.zeros(24000);voice[11000:13400]=.2
        mixed=voice+np.sin(np.arange(24000)*.05)*.1
        excerpt=preview_excerpt(mixed,voice,sr,12)
        self.assertGreater(len(excerpt),13400+150)
        self.assertLess(len(excerpt),14000)
        self.assertTrue(np.array_equal(excerpt[:-150],mixed[:len(excerpt)-150]))
        self.assertEqual(excerpt[-1],0)
        self.assertTrue(np.array_equal(preview_excerpt(mixed,np.ones(24000),sr,12),mixed))

    def test_version_seed_is_repeatable_and_independent_of_mix_parameters(self):
        sources=[recording()]
        self.assertEqual(source_seed(sources,'march',gen.SR,8),source_seed(sources,'march',gen.SR,8))
        self.assertNotEqual(source_seed(sources,'march',gen.SR,8),source_seed(sources,'march',gen.SR,9))


if __name__=='__main__':unittest.main()
