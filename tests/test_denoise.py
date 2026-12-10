import unittest
import numpy as np
from scipy.signal import butter, sosfiltfilt
from denoise import clean_recording

SR=22050

def fixture():
    t=np.arange(SR*5)/SR
    envelope=np.zeros_like(t)
    for start in (.15,2.8):
        mask=(t>=start)&(t<start+1.35)
        x=t[mask]-start
        envelope[mask]=np.minimum(1,x/.08)*np.exp(-np.maximum(0,x-.35)*3.5)
    phase=2*np.pi*(610*t+24*np.sin(2*np.pi*.7*t))
    voice=.15*envelope*(np.sin(phase)+.3*np.sin(phase*2)+.1*np.sin(phase*3))
    quiet=((t>1.8)&(t<2.5))|((t>4.55)&(t<4.9))
    active=envelope>.08
    return t,voice,quiet,active

def snr(reference,processed,mask):
    return 10*np.log10(np.sum(reference[mask]**2)/max(1e-20,np.sum((processed[mask]-reference[mask])**2)))

class DenoiseTests(unittest.TestCase):
    def test_hiss_hum_and_changing_wind_are_suppressed_without_mutating_source(self):
        t,voice,quiet,active=fixture();rng=np.random.default_rng(204)
        hiss=rng.normal(0,.006,len(t))
        hum=.025*np.sin(2*np.pi*50*t)+.012*np.sin(2*np.pi*100*t)+.008*np.sin(2*np.pi*150*t)
        wind=sosfiltfilt(butter(2,150,fs=SR,output='sos'),rng.normal(size=len(t)))
        wind=wind/np.std(wind)*.014*(.6+.4*np.sin(2*np.pi*.35*t))
        for name,noise in [('hiss',hiss),('hum',hum),('wind',wind),('mixed',hiss+hum+wind)]:
            with self.subTest(noise=name):
                source=voice+noise;copy=source.copy();out=clean_recording(source,SR)
                reduction=20*np.log10(np.linalg.norm(source[quiet])/np.linalg.norm(out[quiet]))
                self.assertGreater(reduction,7,name)
                self.assertGreater(snr(voice,out,active)-snr(voice,source,active),3,name)
                self.assertEqual(len(out),len(source));self.assertTrue(np.isfinite(out).all())
                np.testing.assert_array_equal(source,copy)

    def test_soft_attack_tail_and_pitch_remain_in_place(self):
        t,voice,_,_=fixture();rng=np.random.default_rng(79)
        out=clean_recording(voice+rng.normal(0,.003,len(t)),SR)
        for start,end in [(.18,.24),(.35,.65),(1.1,1.35),(3.8,4.05)]:
            region=(t>=start)&(t<end)
            gain=np.dot(out[region],voice[region])/np.dot(voice[region],voice[region])
            self.assertGreater(gain,.80,(start,gain));self.assertLess(gain,1.1)
        active=(t>.2)&(t<1.4)
        self.assertGreater(np.corrcoef(out[active],voice[active])[0,1],.995)

    def test_clean_recording_is_not_made_thin_or_gated(self):
        _,voice,_,active=fixture();out=clean_recording(voice,SR)
        self.assertGreater(snr(voice,out,active),30)
        self.assertEqual(len(out),len(voice))

    def test_continuous_call_without_background_reference_is_preserved(self):
        t=np.arange(SR*2)/SR
        for hz in (131,620,1800):
            voice=.1*np.sin(2*np.pi*hz*t)
            out=clean_recording(voice,SR)
            central=slice(SR//5,-SR//5)
            gain=np.dot(out[central],voice[central])/np.dot(voice[central],voice[central])
            self.assertGreater(gain,.95,hz)

    def test_a_call_at_start_does_not_become_the_noise_profile(self):
        t,voice,_,_=fixture();source=voice+np.random.default_rng(42).normal(0,.003,len(t))
        source=source[int(.2*SR):];voice=voice[int(.2*SR):]
        out=clean_recording(source,SR);region=slice(0,SR//3)
        gain=np.dot(out[region],voice[region])/np.dot(voice[region],voice[region])
        self.assertGreater(gain,.95)

    def test_digital_silence_does_not_hide_the_later_noise_floor(self):
        t,voice,quiet,_=fixture();source=voice+np.random.default_rng(7).normal(0,.006,len(t))
        padded=np.pad(source,(SR*2,SR*2));out=clean_recording(padded,SR)[SR*2:-SR*2]
        reduction=20*np.log10(np.linalg.norm(source[quiet])/np.linalg.norm(out[quiet]))
        self.assertGreater(reduction,7)

    def test_silence_short_recordings_and_invalid_audio(self):
        for length in (0,1,255,511,1024,SR):
            source=np.zeros(length);np.testing.assert_array_equal(clean_recording(source,SR),source)
        self.assertEqual(len(clean_recording(np.ones(256)*.01)),256)
        with self.assertRaises(ValueError):clean_recording(np.array([np.nan]))
        with self.assertRaises(ValueError):clean_recording(np.zeros((2,3)))

    def test_long_recording_keeps_calls_and_has_no_chunk_boundary_clicks(self):
        t=np.arange(45*SR)/SR
        envelope=np.zeros_like(t)
        for start in (1,10,21.5,31,43):
            mask=(t>=start)&(t<start+1.5)
            envelope[mask]=np.sin(np.pi*(t[mask]-start)/1.5)**2
        voice=.1*envelope*np.sin(2*np.pi*620*t)
        out=clean_recording(voice+np.random.default_rng(22).normal(0,.003,len(t)),SR)
        self.assertEqual(len(out),len(voice))
        self.assertTrue(np.isfinite(out).all())
        self.assertGreater(np.corrcoef(out[envelope>.1],voice[envelope>.1])[0,1],.995)
        for second in (22,24,44):
            region=out[second*SR-10:second*SR+10]
            self.assertLess(np.max(np.abs(np.diff(region))),.05)

if __name__=='__main__':unittest.main()
