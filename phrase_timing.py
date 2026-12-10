"""Fit uploaded calls to a beat grid while preserving their attack and release."""
import math
import numpy as np
import librosa


def protected_regions(phrase, sr):
    length = len(phrase['clip'])
    head = min(length//3, max(phrase['onset']+round(.065*sr),round(.1*sr)))
    tail = min(length//4,round(.14*sr))
    overlap = min(round(.012*sr),head//3,tail//3)
    return head,tail,overlap


def fit_to_beats(phrase, sr, bpm, reference_bpm, lead_in):
    """Reserve half-beat multiples, including breath before the next attack.

    Stretch only the middle within 0.90–1.35x speed. If a call cannot fit,
    reserve more beats; never crop a tail to force a particular rhythm.
    """
    length,onset = len(phrase['clip']),phrase['onset']
    head,tail,overlap = protected_regions(phrase,sr)
    fixed = head+tail-2*overlap
    body = length-fixed
    editable = length>=round(.25*sr) and body>=1024 and head-overlap>onset
    minimum = fixed+math.ceil(body/1.35) if editable else length
    maximum = fixed+math.floor(body/.90) if editable else length
    margin = .025+lead_in
    natural_span = ((length-onset)/sr+margin)*reference_bpm/60
    beats = max(.5,math.floor(natural_span*2+.5)/2)
    required = ((minimum-onset)/sr+margin)*bpm/60
    beats = max(beats,math.ceil((required-1e-9)*2)/2)
    budget = round(onset+(beats*60/bpm-margin)*sr)
    # When there is extra room, silence is preferable to an unnaturally drawn-out call.
    samples = max(minimum,budget) if minimum<=budget<=maximum else length
    samples = min(maximum,max(minimum,samples))
    return {'samples':samples,'onset':onset,'beats':beats,
            'body_rate':body/(samples-fixed) if editable else 1.0}


def resize_phrase(phrase, sr, samples):
    """Pitch-preserving middle stretch with untouched attack/release ends."""
    clip = phrase['clip']
    if samples==len(clip):
        return clip.copy()
    head,tail,overlap = protected_regions(phrase,sr)
    prefix,suffix = clip[:head],clip[-tail:]
    middle = clip[head-overlap:len(clip)-tail+overlap]
    target = samples-head-tail+2*overlap
    rate = len(middle)/target
    if not .899 <= rate <= 1.351 or overlap<1 or target<512:
        raise ValueError('Phrase timing exceeds natural stretch bounds')
    stretched = librosa.effects.time_stretch(middle,rate=rate,n_fft=1024,hop_length=256)
    stretched = librosa.util.fix_length(stretched,size=target)
    # Cosine crossfades avoid discontinuities without changing the intact ends.
    fade = .5-.5*np.cos(np.linspace(0,np.pi,overlap))
    result = np.concatenate((prefix[:-overlap],
        prefix[-overlap:]*(1-fade)+stretched[:overlap]*fade,
        stretched[overlap:-overlap],
        stretched[-overlap:]*(1-fade)+suffix[:overlap]*fade,suffix[overlap:]))
    return result
