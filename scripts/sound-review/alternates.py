"""Prepare candidate takes from a private review directory. Nothing here installs them."""
from pathlib import Path
import json
import sys
import numpy as np
from cut import RATE, convert, loudest

root = Path(sys.argv[1])
folder = root / 'takes'
manifest = json.loads((folder / 'rights.json').read_text())
prompts = json.loads((root / '.originals/prompts.json').read_text())
# Start points measured in seconds on the raw takes. The timeline supplied to
# the generator is a request. The actual transients determine the cuts below.
# Two independent contacts or extracts from a longer field recording.
cuts = {
    'moss': ('moss', 3.04, 4.01, .38),
    'snowpack': ('snow', .02, 3.95, .38),
    'slab': ('slab', 2.05, 3.52, .34),
    'glass': ('glass', .55, 2.81, .68),
    'flower': ('flower', .72, 2.70, .35),
    'seat': ('seat', .36, 3.67, 1.05),
    'cart': ('cart', .33, 3.31, 1.34),
    'grass': ('turf', .97, 2.02, .48),
    'low': ('turf', 3.07, 4.04, .34),
    'blacksand': ('grit', .95, 2.79, .38),
    'boards': ('foot1', 18.055, 18.815, .33),
    'oak': ('oak', .10, 2.09, .42),
    'throw': ('foley0', .075, 4.56, .45),
    'haul': ('rope', .54, 3.30, .74),
    'climb': ('foley0', 9.25, 10.69, .62),
    'sail': ('canvas', 2.77, 4.36, .7),
    'anchor': ('chain', .19, 3.78, 1.09),
    'moor': ('foley0', 18.19, 23.22, 1.6),
    'gate': ('foley1', 4.91, 9.36, .86),
    'iron': ('foley1', 6.35, 10.88, .65),
    'oven': ('foley1', 18.22, 22.65, 1.48),
    'drive': ('foley2', .04, 2.30, 1.48),
    'lift': ('foley2', 4.79, 9.32, .57),
    'brake': ('foley2', 13.68, 18.18, 1.61),
    'move': ('foley1', 20.79, 24.84, .31),
    'refuse': ('foley2', 22.48, 24.75, .27),
    'roof': ('bed0', 3, 12, 6.7),
    'stream': ('bed1', .6, 12.4, 7.6),
    'surf': ('bed2', .4, 15.6, 7),
    'evening': ('bed3', .3, 14.9, 6.5),
}


def decode(path):
    return np.frombuffer(convert(['-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-']), '<f4')


def write(name, raw, start, duration, reference, credit):
    x = raw[round(start * RATE):round((start + duration) * RATE)].copy()
    if len(x) < RATE * duration - 1 or loudest(x) < .00001:
        raise ValueError(name)
    x -= np.mean(x)
    fade = round(RATE * (.42 if duration > 2 else .046))
    attack = fade if duration > 2 else 176
    x[:attack] *= np.sin(np.linspace(0, np.pi / 2, attack)) ** 2
    x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    kernel = np.hanning(17 if name.startswith(('new_glass', 'new_flower')) else 9)
    x = np.convolve(x, kernel / kernel.sum(), mode='same')
    level = (lambda y: np.sqrt(np.mean(y ** 2))) if duration > 2 else loudest
    gain = min(.67 / np.max(abs(x)), level(reference) / level(x))
    convert(['-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-b:a', '112k', '-y', str(folder / name)],
            (x * gain).astype('<f4').tobytes())
    manifest[:] = [r for r in manifest if r['file'] != name]
    manifest.append(dict(credit, file=name, offset=start, seconds=duration, gain=float(gain),
                         changes='Mono, remove DC, fade edges, Hann smooth, match recorded level, 44.1 kHz 112k MP3'))


# Optional licensed workshop alternates. Keep the library outside this checkout.
for key, stem, a, b, duration in [('boards', 'wood on wood 2', .13, .64, .33),
                                  ('drive', 'ratchet2', .08, 1.02, .89)]:
    member = 'workshop/workshop - ' + stem + '.wav'
    path = root / '.free' / member
    if path.exists():
        for i, start in enumerate([a, b], 1):
            name = f'{key}_{i}.mp3'
            write(name, decode(path), start, duration, decode(folder / name),
                  dict(author='bart', licence='CC0-1.0', checked='2026-12-25', member=member,
                       source='https://opengameart.org/sites/default/files/workshop.7z',
                       licenceUrl='https://opengameart.org/content/68-workshop-sounds'))

for key, (stem, a, b, duration) in cuts.items():
    raw = decode(root / '.originals' / (stem + '.wav'))
    for i, start in enumerate([a, b], 1):
        name = f'{key}_{i}.mp3'
        write('new_' + name, raw, start, duration, decode(folder / name),
              dict(source='generated', tool='OpenAI Sound', model='AudioGen (version unspecified)',
                   date='2026-12-25', prompt=prompts[stem], original=stem,
                   licence='OpenAI output terms', licenceUrl='https://openai.com/policies/terms-of-use/'))
(folder / 'rights.json').write_text(json.dumps(manifest, indent=2) + '\n')
(root / 'variants.json').write_text(json.dumps(list(cuts)) + '\n')
