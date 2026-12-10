"""Comfortable review volume without changing the source used by the composer."""
import numpy as np


def level_review_clip(audio):
    clip = np.asarray(audio,dtype=np.float64)
    if clip.ndim!=1 or not np.isfinite(clip).all():
        raise ValueError('Expected finite mono review audio')
    if not len(clip):
        return clip.copy()
    peak = float(np.max(np.abs(clip)))
    if peak<1e-8:
        return clip.copy()
    active = clip[np.abs(clip)>peak*.04]
    rms = float(np.sqrt(np.mean(active*active)))
    gain = min(12.0,.12/max(rms,1e-8),.85/peak)
    return clip*gain
