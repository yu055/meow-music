import copy
import unittest
from unittest.mock import patch
import numpy as np
import generate as gen
from arrangement import arrangement_fit


def clip(duration, pitch=69, ident=0):
    t = np.arange(round(duration * gen.SR)) / gen.SR
    audio = .2 * np.sin(2 * np.pi * 440 * t) * np.sin(np.pi * t / duration) ** 2
    return {'id': ident, 'start': 0, 'end': duration, 'audio': audio,
            'pitch': pitch, 'confidence': 1,
            'events': [{'start': 0, 'end': duration, 'midi': pitch}]}


class RecommendationTests(unittest.TestCase):
    def test_default_is_four_unique_styles_ranked_from_all_seven(self):
        segments = [clip(.3), clip(.6, 72, 1)]
        all_styles = gen.recommend_genres(segments, n=7)
        self.assertEqual(set(key for key, _ in all_styles), set(gen.GENRES))
        self.assertEqual(gen.recommend_genres(segments), all_styles[:4])
        self.assertTrue(all(np.isfinite(score) and 0 <= score <= 1 for _, score in all_styles))
        self.assertEqual(gen.recommend_genres([]), [])

    def test_same_mean_duration_does_not_discard_phrase_distribution(self):
        even = dict(gen.rank_genre_arrangements([clip(.8), clip(.8, ident=1)]))
        varied = dict(gen.rank_genre_arrangements([clip(.2), clip(1.4, ident=1)]))
        self.assertTrue(any(abs(even[k]['rhythm'] - varied[k]['rhythm']) > .05 for k in even))

    def test_long_calls_fit_spacious_template_better_than_dense_template(self):
        details = dict(gen.rank_genre_arrangements([clip(1.8)]))
        self.assertGreater(details['lofi']['rhythm'], details['march']['rhythm'])
        self.assertGreater(details['lofi']['score'], details['march']['score'])

    def test_pitch_correction_and_whole_contour_contribute_to_score(self):
        phrases = [{'pitch':60, 'pitch_events':[(60,.5),(66,.5)]}]
        event = {'index':0, 'shift':0, 'targets':(0,4,7)}
        contour = arrangement_fit(phrases, [event], 1)
        steady = arrangement_fit([{'pitch':60, 'pitch_events':[(60,1)]}], [event], 1)
        shifted = arrangement_fit([{'pitch':58, 'pitch_events':[(58,1)]}],
                                  [{**event,'shift':2}], 1)
        self.assertLess(contour['pitch'], steady['pitch'])
        self.assertLess(shifted['pitch'], steady['pitch'])

    def test_repeat_loop_scores_lower_than_use_of_available_sources(self):
        phrases = [{'pitch':60}, {'pitch':60}, {'pitch':60}]
        event = {'index':0,'shift':0,'targets':(0,4,7)}
        repeated = arrangement_fit(phrases, [event] * 6, 6)
        varied = arrangement_fit(phrases, [{**event,'index':i % 3} for i in range(6)], 6)
        self.assertGreater(varied['variety'], repeated['variety'])

    def test_ranking_is_repeatable_octave_invariant_and_does_not_mutate_renderer(self):
        segments = [clip(.4), clip(.7, 72, 1)]
        gen.apply_genre('rock')
        before = (gen.BPM, gen.GENRE_KEY, copy.deepcopy(gen.CHORD_PROGRESSION))
        first = gen.recommend_genres(segments, n=7)
        self.assertEqual(first, gen.recommend_genres(segments, n=7))
        raised = copy.deepcopy(segments)
        for segment in raised:
            segment['pitch'] += 12
            for event in segment['events']:
                event['midi'] += 12
        self.assertEqual(first, gen.recommend_genres(raised, n=7))
        self.assertEqual(before, (gen.BPM, gen.GENRE_KEY, gen.CHORD_PROGRESSION))

    def test_analysis_returns_four_and_passes_complete_source_features(self):
        source = clip(.4)
        with patch.object(gen.librosa, 'load', return_value=(source['audio'],gen.SR)), \
             patch.object(gen, 'reduce_noise_gently', side_effect=lambda audio: audio), \
             patch.object(gen, 'detect_cat_segments', return_value=[(0,.4,1)]), \
             patch.object(gen, 'extract_note_events', return_value=source['events']):
            segments, recommendations = gen.analyze_files(['fixture.wav'])
        self.assertEqual(len(recommendations), 4)
        self.assertEqual(recommendations, gen.recommend_genres(segments))


if __name__ == '__main__':
    unittest.main()
