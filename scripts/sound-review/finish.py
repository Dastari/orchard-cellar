"""Encode stereo review MP3s. Match A/B loudness with fixed gain only. Keep scene levels intact."""
from pathlib import Path
import json
import os
import subprocess
import sys
import numpy as np

directory = Path(sys.argv[1])
ffmpeg = os.environ.get('FFMPEG', 'ffmpeg')


def measure(args):
    result = subprocess.run([ffmpeg, '-hide_banner', '-nostats', '-threads', '1', *args,
                             '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
                            stderr=subprocess.PIPE, text=True, check=True)
    stats, _ = json.JSONDecoder().raw_decode(result.stderr[result.stderr.rindex('{'):])
    return float(stats['input_i']), float(stats['input_tp'])


def db(value):
    return round(20 * np.log10(max(value, 1e-8)), 2)


rows = []
for job in json.loads((directory / 'events.json').read_text()):
    name = job['name']
    pcm = directory / ('.' + name + '.f32')
    args = ['-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', str(pcm)]
    raw, peak = measure(args)
    if not np.isfinite(raw) or peak > -1:
        raise ValueError(name)
    gain = 0 if 'seed' in job else min(-4 - peak, -39 - raw)
    output = directory / (name + '.mp3')
    subprocess.run([ffmpeg, '-v', 'error', '-threads', '1', *args, '-af', f'volume={gain}dB',
                    '-b:a', '192k', '-y', str(output)], check=True)
    integrated, true_peak = measure(['-i', str(output)])
    decoded = subprocess.check_output([ffmpeg, '-v', 'error', '-threads', '1', '-i', str(output), '-f', 'f32le', '-'])
    x = np.frombuffer(decoded, '<f4').reshape(-1, 2)
    if len(x) != job['seconds'] * 44100 or true_peak >= -1 or np.max(abs(x[-441:])) > .0001:
        raise ValueError(f'Length, peak or tail of {name}')
    mono = x.mean(axis=1).reshape(-1, 4410)
    power = abs(np.fft.rfft(mono * np.hanning(4410), axis=-1)) ** 2
    # 10 Hz bins, 100 ms frames. Quiet percentile includes the intentional gaps.
    rms = np.sqrt(np.mean(mono ** 2, axis=1))
    rows.append(dict(name=name, seconds=job['seconds'], bytes=output.stat().st_size,
                     mixLUFS=raw, reviewGainDb=round(gain, 2), encodedLUFS=integrated,
                     truePeakDb=true_peak, quietP10Db=db(np.percentile(rms, 10)),
                     endPeakDb=db(np.max(abs(x[-441:]))), maxStep=db(np.max(abs(np.diff(x, axis=0)))),
                     above150HzPercent=round(100 * power[:, 15:].sum() / power.sum(), 2)))
    print(name, integrated, true_peak)
(directory / 'measurements.json').write_text(json.dumps(rows, indent=2, default=float) + '\n')
for left, right in zip(rows, rows[1:]):
    if left['name'].endswith('-a') and abs(left['encodedLUFS'] - right['encodedLUFS']) > .5:
        raise ValueError('Unmatched pair ' + left['name'])
