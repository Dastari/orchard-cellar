"""Build the listening study from already credited game recordings. Requires NumPy and ffmpeg."""
from pathlib import Path
import json
import os
import subprocess
import sys
import numpy as np

RATE = 44100
SOURCE = Path(__file__).resolve().parents[2] / 'packages/assets/sfx/recordings'
RIGHTS = {row['file']: row for row in json.loads((SOURCE / 'rights.json').read_text())}
FFMPEG = os.environ.get('FFMPEG', 'ffmpeg')

# Each layer names a family, a start in the mix, a playback rate, a level in dB
# relative to the loudest 50 ms, a duration, and optionally a start in the source.
# First the weight of a foot or tool, then the material moving under it.
CUTS = {
    'grass': [('cloth', 0, .92, -2, .19), ('leaves', .024, 1.1, -6, .24)],
    'low': [('cloth', 0, .81, -5, .16), ('sand', .038, .93, -8, .16)],
    'moss': [('snow', 0, .63, -5, .23), ('cloth', .012, .77, -2, .20)],
    'blacksand': [('sand', 0, .91, -2, .31), ('stone', .034, .71, -10, .18)],
    'snowpack': [('snow', 0, .95, -2, .39), ('snow', .083, .70, -8, .26, .12)],
    'boards': [('wood_hit', 0, .70, -3, .24), ('cloth', .023, .94, -4, .16)],
    'oak': [('wood_hit', 0, .51, -2, .32), ('wood_cracking', .063, .81, -9, .16)],
    'slab': [('stone', 0, .88, -2, .29), ('sand', .032, 1.07, -8, .20)],
    'throw': [('sweep', 0, .83, -4, .32), ('cloth', .19, .66, -3, .29), ('wood_hit', .37, .66, -6, .22)],
    'haul': [('leaves', 0, .71, -4, .35), ('cloth', .21, .65, -2, .28), ('bough', .12, 1.18, -10, .45)],
    'climb': [('sand', 0, .81, -5, .23), ('stone', .08, .86, -3, .24), ('cloth', .23, 1.05, -9, .16)],
    'sail': [('sweep', 0, .54, -8, .48), ('page', .035, .61, -3, .74), ('cloth', .29, .63, -5, .32)],
    'anchor': [('keys', 0, .65, -4, .48), ('metal_hit', .31, .48, -7, .29), ('splash', .41, .71, -2, .86)],
    'moor': [('bough', 0, .82, -6, .93), ('wood_hit', .17, .57, -3, .35), ('cloth', .33, .62, -6, .32)],
    'glass': [('cloth', 0, .83, -5, .22), ('keys', .062, 1.09, -11, .13), ('click', .124, .84, -3, .17)],
    'seat': [('cloth', 0, .73, -2, .29), ('wood_cracking', .104, .68, -8, .23)],
    'gate': [('click', 0, .72, -4, .19), ('bough', .045, 1.16, -6, .65), ('wood_hit', .54, .83, -4, .18)],
    'iron': [('door', 0, .68, -4, .76), ('keys', .065, .62, -6, .45), ('metal_hit', .52, .59, -5, .27)],
    'flower': [('leaves', 0, 1.19, -5, .28), ('wood_cracking', .099, 1.26, -9, .10), ('cloth', .16, 1.08, -6, .14)],
    'oven': [('stone', 0, .62, -4, .38), ('coals', .08, .91, -8, 1.6), ('wood_hit', 1.04, .81, -6, .2)],
    'drive': [('bough', 0, .76, -5, 1.3), ('cloth', .12, .60, -7, .36), ('cloth', .73, .58, -9, .41)],
    'lift': [('keys', 0, .77, -6, .4), ('wood_hit', .23, .57, -4, .28), ('splash', .38, .81, -8, .57)],
    'cart': [('stone', 0, .65, -5, .39), ('metal_hit', .07, .52, -8, .28), ('wood_hit', .25, .71, -5, .26), ('keys', .31, .62, -10, .42)],
    'brake': [('bough', 0, 1.07, -6, .56), ('stone', .26, .59, -5, .35), ('metal_hit', .49, .46, -4, .31)],
    'move': [('cloth', 0, 1.07, -4, .13), ('click', .047, .76, -7, .11)],
    'refuse': [('wood_hit', 0, .61, -4, .15), ('cloth', .075, .74, -5, .14)],
    'roof': [('rain', 0, .89, -2, 6.7), ('wood_hit', .89, 1.05, -18, .12), ('wood_hit', 1.02, .9, -20, .11), ('rain', 1.8, 1.11, -9, 4.6, 1.5)],
    'stream': [('river', 0, .79, -3, 7.6), ('drip', .7, .91, -9, 4.7), ('river', 3.3, 1.08, -10, 4.2, 2.2)],
    'surf': [('shore', 0, .83, -3, 4.1), ('sand', 1.73, .54, -14, .61), ('shore', 2.31, .71, -6, 4.7)],
    'evening': [('crickets', 0, .91, -6, 5.1), ('gust', .3, .94, -12, 6.2), ('birds', .84, .88, -9, 3.6)],
}


def convert(args, data=None):
    return subprocess.run([FFMPEG, '-v', 'error', '-threads', '1', *args], input=data,
                          stdout=subprocess.PIPE, check=True).stdout


def loudest(x):
    block = RATE // 20
    frames = np.pad(x, (0, -len(x) % block)).reshape(-1, block)
    return np.sqrt(np.max(np.mean(frames ** 2, axis=1)))


def cut(layers, variant):
    mix = np.zeros(round(max(t + duration for _, t, _, _, duration, *_ in layers) * RATE) + 1)
    sources = []
    for i, (family, t, rate, db, duration, *start) in enumerate(layers):
        take = 1 + (variant + i) % len(list(SOURCE.glob(f'{family}_*.mp3')))
        name = f'{family}_{take}.mp3'
        credit = RIGHTS[name]
        if credit['licence'] != 'CC0-1.0':
            raise ValueError(name)
        x = np.frombuffer(convert(['-i', str(SOURCE / name), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-']), '<f4')
        offset = start[0] if start else (.51 if family == 'leaves' and take == 1 else 0)
        rate *= 1.016 if variant else .984
        y = np.interp(offset * RATE + np.arange(round(duration * RATE)) * rate, np.arange(len(x)), x, right=0)
        fade = min(len(y) // 3, round(RATE * (.45 if duration > 2 else .06)))
        attack = fade if duration > 2 else round(RATE * .004)
        y[:attack] *= np.sin(np.linspace(0, np.pi / 2, attack)) ** 2
        y[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
        pos = round(t * RATE)
        mix[pos:pos + len(y)] += y * 10 ** (db / 20) / max(loudest(y), .0001)
        sources.append(dict(original=credit, at=t, offset=offset, rate=rate, levelDb=db, seconds=duration))
    # A common soft high end. Preserve headroom even in short transient-rich takes.
    kernel = np.hanning(9)
    mix = np.convolve(mix, kernel / kernel.sum(), mode='same')
    mix *= min(.58 / np.max(np.abs(mix)), .135 / loudest(mix))
    return mix.astype('<f4'), sources


if __name__ == '__main__':
    target = Path(sys.argv[1])
    target.mkdir(exist_ok=True, parents=True)
    manifest = []
    for key, layers in CUTS.items():
        for variant in range(2):
            mix, sources = cut(layers, variant)
            filename = f'{key}_{variant+1}.mp3'
            convert(['-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-b:a', '112k', '-y', str(target / filename)], mix.tobytes())
            manifest.append(dict(file=filename, licence='CC0-1.0', layers=sources,
                                 changes='Cropped, speed adjusted, faded, layered, Hann smoothed, level matched, MP3 mono 112k'))
    (target / 'rights.json').write_text(json.dumps(manifest, indent=2) + '\n')
