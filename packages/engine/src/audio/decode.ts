/**
 * Our LAME MP3s carry the original length in Xing/Info. Some WebKit builds
 * decode every complete MP3 frame, including encoder look-ahead. Trim only
 * when the buffer matches that *padded* length. Other decoders already trim.
 */
export function gaplessRange(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  for (let i = 13; i <= Math.min(1024, bytes.byteLength - 144); i++) {
    const tag = view.getUint32(i);
    if ((tag !== 0x58696e67 && tag !== 0x496e666f) || view.getUint32(i + 4) !== 15) continue;
    // MPEG Layer III without CRC, followed by mono/stereo side information.
    for (const side of [9, 17, 32]) {
      const head = i - side - 4;
      if (head < 0 || (view.getUint16(head) & 0xffe7) !== 0xffe3) continue;
      const version = (view.getUint8(head + 1) >> 3) & 3;
      const mono = (view.getUint8(head + 3) >> 6) === 3;
      if (version === 1 || side !== (version === 3 ? mono ? 17 : 32 : mono ? 9 : 17)) continue;
      const base = [44100, 48000, 32000][(view.getUint8(head + 2) >> 2) & 3];
      if (!base) continue;
      const rate = base / (version === 3 ? 1 : version === 2 ? 2 : 4);
      const padded = view.getUint32(i + 8) * (version === 3 ? 1152 : 576);
      const delay = view.getUint16(i + 141) >> 4;
      const pad = view.getUint16(i + 142) & 4095;
      if (delay && pad >= 529 && padded > delay + pad) {
        return { rate, padded, offset: delay + 529, frames: padded - delay - pad };
      }
    }
  }
  return null;
}

export async function decodeClip(context: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  const range = gaplessRange(bytes); // decodeAudioData detaches bytes.
  const raw = await context.decodeAudioData(bytes);
  if (!range) return raw;
  const ratio = raw.sampleRate / range.rate;
  if (Math.abs(raw.length - range.padded * ratio) > 2) return raw;
  const start = Math.round(range.offset * ratio);
  const out = context.createBuffer(raw.numberOfChannels, Math.round(range.frames * ratio), raw.sampleRate);
  for (let c = 0; c < raw.numberOfChannels; c++) {
    out.copyToChannel(raw.getChannelData(c).subarray(start, start + out.length), c);
  }
  return out;
}
