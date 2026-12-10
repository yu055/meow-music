"""Style-preserving composition choices, independent of volume and playback."""

# Scale degrees are zero-based; triads/sevenths are built in the detected key.
PROGRESSIONS = {
    'rock': ((0,5,3,4),(0,3,5,4),(5,3,0,4)),
    'folk': ((0,4,5,3),(0,5,3,4),(0,3,0,4)),
    'lofi': ((0,5,2,3),(1,4,0,5),(3,2,1,4)),
    'rb': ((0,5,3,4),(3,4,2,5),(1,4,0,5)),
    'jazz': ((1,4,0,5),(0,5,1,4),(2,5,1,4)),
    'classical': ((0,5,1,4),(0,3,1,4),(0,2,5,4)),
    'march': ((0,3,4,0),(0,4,3,4),(0,5,3,4)),
}

# Two-bar call/answer motifs. Variations preserve each style's rhythmic idiom.
VOICE_PATTERNS = {
    'rock': (((0,1.5,2.5),(0,2,3)),((0,2),(1,2.5,3.5)),((.5,2,3),(0,1.5))),
    'folk': (((0,1,2.5),(0,2,3)),((0,2),(1,2.5)),((.5,1.5,3),(0,2))),
    'lofi': (((0,2.5),(1.5,)),((.5,),(0,2.5)),((0,2),(1.5,3))),
    'rb': (((0,1.75,2.5),(.5,2,3.25)),((.75,2.5),(0,1.75)),((0,2.75),(1,2.5,3.5))),
    'jazz': (((0,1.5,2.5,3),(.5,1,2,3.5)),((0,2.5),(.5,2,3.5)),((.5,1.5,3),(0,2))),
    'classical': (((0,1,2,3),(0,1.5,2.5)),((0,2),(1,2,3)),((0,1.5,3),(0,2.5))),
    'march': (((0,1,2,3),(0,1.5,2)),((0,2),(0,1.5,3)),((0,1.5,2),(0,2,3))),
}


def progression_degrees(genre, variation, events, tonic, scale, seventh):
    """Rank curated alternatives by available pitches; cycle without an immediate repeat.

    Choosing a variant doesn't claim to know a cat's intended key. The source
    pitches guide compatibility and full phrases still get bounded tuning later.
    """
    def compatibility(degrees):
        costs = []
        for degree in degrees:
            offsets = (0,2,4,6) if seventh else (0,2,4)
            pcs = {(tonic+scale[(degree+i)%7])%12 for i in offsets}
            if genre == 'rock':
                root = (tonic+scale[degree])%12
                pcs = {root,(root+7)%12}
            total = sum(max(.01,e['end']-e['start']) for e in events)
            cost = sum(min(min((e['midi']-pc)%12,(pc-e['midi'])%12) for pc in pcs)
                       * max(.01,e['end']-e['start']) for e in events) / max(.01,total)
            costs.append(cost)
        return sum(costs)/len(costs)
    choices = sorted(PROGRESSIONS[genre],key=lambda degrees:(compatibility(degrees),degrees))
    return choices[int(variation)%len(choices)]


def voice_patterns(genre, variation):
    patterns = VOICE_PATTERNS[genre]
    theme, answer = patterns[int(variation)%len(patterns)]
    # Theme, answer, recognizable return, then a shorter response with breathing room.
    return (theme, answer, theme, tuple(offset for offset in answer if offset < 2.5))


def backing_texture(variation):
    # Consecutive versions change both their harmony and accompaniment pattern.
    return (int(variation)+int(variation)//3)%3
