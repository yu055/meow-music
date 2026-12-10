"""Conservative background cleanup for animal recordings, not speech separation."""
import numpy as np
import librosa
from scipy.ndimage import uniform_filter1d, maximum_filter1d
from scipy.signal import butter, sosfiltfilt


def clean_recording(audio, sr=22050):
    """Suppress rumble and measured noise without gating or trimming whole calls.

    Estimate changing background from several low-energy regions, excluding digital
    silence and call boundaries. Keep a nonzero, smoothed spectral gain floor to
    avoid hard cuts and isolated musical-noise bins. With no credible background
    reference, apply only the low-frequency filter.
    """
    source = np.asarray(audio, dtype=np.float64)
    if source.ndim != 1 or not np.isfinite(source).all():
        raise ValueError('Expected finite mono audio')
    if len(source) < 512 or not np.any(source):
        return source.copy()
    # Bound the FFT/mask working set for long phone videos. Overlapping windows
    # crossfade in place, preserving sample count and avoiding boundary clicks.
    if len(source) > 30*sr:
        result = np.zeros_like(source)
        previous_end = 0
        for start in range(0,len(source),22*sr):
            end = min(len(source),start+24*sr)
            chunk = clean_recording(source[start:end],sr)
            overlap = max(0,min(previous_end-start,len(chunk)))
            if overlap:
                fade = np.linspace(0,1,overlap)
                result[start:start+overlap] *= 1-fade
                result[start:start+overlap] += chunk[:overlap]*fade
            result[start+overlap:end] = chunk[overlap:]
            previous_end = end
            if end==len(source):
                break
        return result
    # Zero-phase filtering preserves timing. 70 Hz leaves the analyzed C3+
    # fundamentals intact, while reducing wind rumble and 50/60 Hz interference.
    cleaned = sosfiltfilt(butter(3, 70, btype='highpass', fs=sr, output='sos'), source)
    n_fft, hop = 1024, 256
    spectrum = librosa.stft(cleaned, n_fft=n_fft, hop_length=hop)
    power = np.abs(spectrum)**2
    frequencies = librosa.fft_frequencies(sr=sr,n_fft=n_fft)
    # Don't mistake a rise in low-frequency wind/hum for a cat call.
    call_band = (frequencies >= 200) & (frequencies <= 6000)
    energy = uniform_filter1d(power[call_band].mean(axis=0), size=max(1,round(.1*sr/hop)))
    peak = float(energy.max())
    # Zero-filled padding is not a recording of the microphone's noise floor.
    nonzero = energy > max(1e-16, peak*1e-8)
    if np.count_nonzero(nonzero) < 12:
        return cleaned
    floor = float(np.percentile(energy[nonzero], 20))
    loud = float(np.percentile(energy[nonzero], 90))
    if floor > loud*.3:
        return cleaned
    # Require a quiet neighborhood so soft attacks/tails do not become noise.
    neighborhood = maximum_filter1d(energy, size=max(3,round(.08*sr/hop)))
    quiet = nonzero & (neighborhood <= min(max(floor*1.6,loud*.035), loud*.25))
    if np.count_nonzero(quiet)*hop/sr < .2:
        return cleaned
    # Multiple local references follow slow fan/wind changes. Interpolate through
    # calls instead of learning their sustained harmonics as background noise.
    # A low percentile across all background candidates keeps occasional quiet
    # harmonics out of the reference. Correct the exponential noise-power bias.
    baseline = np.percentile(power[:,quiet],30,axis=1)/(-np.log(.7))
    centers, profiles = [], []
    radius = max(1,round(.55*sr/hop))
    step = max(1,round(.4*sr/hop))
    for center in range(0,power.shape[1],step):
        lo,hi = max(0,center-radius),min(power.shape[1],center+radius+1)
        selected = np.flatnonzero(quiet[lo:hi])+lo
        if len(selected)*hop/sr < .15:
            continue
        reference = power[:,selected]
        local = np.minimum(reference,np.percentile(reference,95,axis=1,keepdims=True)).mean(axis=1)
        # Allow broad changes in the noise floor, but don't let a decaying meow
        # inflate individual harmonic bins in a nearby reference window.
        ceiling = baseline.copy()
        for lower,upper in ((0,200),(200,2000),(2000,sr)):
            band = (frequencies>=lower)&(frequencies<upper)
            level = np.median(local[band]/np.maximum(baseline[band],1e-20))
            ceiling[band] *= max(.1,float(level))*2
        profiles.append(np.minimum(local,ceiling))
        centers.append(float(selected.mean()))
    if not profiles:
        return cleaned
    centers, unique = np.unique(centers,return_index=True)
    profiles = np.array(profiles)[unique]
    noise = np.array([np.interp(np.arange(power.shape[1]),centers,values) for values in profiles.T])
    if float(noise.mean()) < peak*1e-8:
        return cleaned
    smoothed_power = uniform_filter1d(power, size=5, axis=1)
    minimum_gain = np.where(frequencies<200,.035,.12)[:,None]
    gain = np.sqrt(np.minimum(1,np.maximum(1-1.5*noise/np.maximum(smoothed_power,1e-20),minimum_gain**2)))
    # Retain narrow harmonic peaks; only gently blend neighboring frequencies.
    gain = .8*gain + .2*uniform_filter1d(gain,size=3,axis=0)
    gain = uniform_filter1d(gain,size=5,axis=1)
    result = librosa.istft(spectrum*gain,hop_length=hop,length=len(source))
    peak_output = float(np.max(np.abs(result)))
    if peak_output > 1:
        result /= peak_output
    return result
