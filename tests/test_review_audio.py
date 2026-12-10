import unittest
import numpy as np
from preview_audio import level_review_clip


class ReviewAudioTests(unittest.TestCase):
    def test_quiet_note_is_audible_without_changing_shape_or_composition_source(self):
        t=np.arange(22050)/22050
        voice=.01*np.sin(2*np.pi*440*t)
        original=voice.copy();out=level_review_clip(voice)
        self.assertGreater(np.sqrt(np.mean(out*out)),.05)
        self.assertLessEqual(np.max(np.abs(out)),.85)
        np.testing.assert_array_equal(voice,original)
        self.assertGreater(np.corrcoef(voice,out)[0,1],.999999)
        self.assertEqual(len(out),len(voice))

    def test_silent_padding_does_not_affect_note_volume_and_peaks_stay_safe(self):
        voice=.4*np.sin(np.arange(4000)*.3);voice[100]=1
        out=level_review_clip(voice)
        padded=level_review_clip(np.pad(voice,(2000,6000)))
        np.testing.assert_array_equal(out,padded[2000:6000])
        self.assertLessEqual(np.max(np.abs(out)),.85)

    def test_silence_stays_silent_and_extremely_quiet_noise_is_not_amplified_without_limit(self):
        for size in (0,1,22050):
            np.testing.assert_array_equal(level_review_clip(np.zeros(size)),np.zeros(size))
        quiet=np.ones(100)*1e-6
        self.assertLessEqual(np.max(level_review_clip(quiet)),12e-6)
        with self.assertRaises(ValueError):level_review_clip(np.array([np.nan]))

if __name__=='__main__':unittest.main()
