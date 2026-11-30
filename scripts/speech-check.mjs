// Speech check (offline): raw PCM from the speech model becomes a valid WAV file that a browser can play.
// It reads the file's header byte by byte and checks the structure, the sample rate, the channel count, the sample
// size and the data length, and that the samples come back unchanged. A mocked API reply alone is not enough.
//   node scripts/speech-check.mjs
import assert from 'node:assert/strict';
import { pcmToWav } from '../ai.mjs';

const RATE = 24000;
// One second of a 440 Hz tone at 16-bit mono, as the speech model would return it (little-endian PCM).
const samples = new Int16Array(RATE);
for (let i = 0; i < RATE; i++) samples[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / RATE) * 12000);
const pcm = Buffer.from(samples.buffer);

const wav = Buffer.from(pcmToWav(pcm.toString('base64'), `audio/L16;codec=pcm;rate=${RATE}`), 'base64');
const steps = [];
const step = (s) => steps.push(s);
try {
  // Container
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF', 'starts with RIFF');
  assert.equal(wav.readUInt32LE(4), wav.length - 8, 'RIFF size matches the file');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE', 'is a WAVE file');
  step('container: RIFF/WAVE, and the RIFF size matches the file length');

  // Format chunk
  assert.equal(wav.toString('ascii', 12, 16), 'fmt ', 'has a fmt chunk');
  assert.equal(wav.readUInt32LE(16), 16, 'PCM fmt chunk is 16 bytes');
  assert.equal(wav.readUInt16LE(20), 1, 'audio format is PCM (1)');
  assert.equal(wav.readUInt16LE(22), 1, 'mono');
  assert.equal(wav.readUInt32LE(24), RATE, 'sample rate is taken from the mime type (24000 Hz)');
  assert.equal(wav.readUInt32LE(28), RATE * 2, 'byte rate is rate x channels x 2 bytes');
  assert.equal(wav.readUInt16LE(32), 2, 'block align is 2 bytes');
  assert.equal(wav.readUInt16LE(34), 16, '16 bits per sample');
  step('format: PCM, mono, 16-bit, 24000 Hz, byte rate and block align consistent');

  // Data chunk
  assert.equal(wav.toString('ascii', 36, 40), 'data', 'has a data chunk');
  assert.equal(wav.readUInt32LE(40), pcm.length, 'data length matches the samples');
  assert.equal(wav.length, 44 + pcm.length, 'no bytes beyond the header and the samples');
  step('data: length matches the samples and the file has no extra bytes');

  // Samples come back unchanged
  assert.ok(wav.subarray(44).equals(pcm), 'the samples are copied exactly');
  const back = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
  assert.equal(back[RATE / 4], samples[RATE / 4], 'a sample in the middle of the tone is unchanged');
  step('samples: copied byte for byte, so the tone is not altered');

  // A different rate in the mime type is honoured
  const wav16 = Buffer.from(pcmToWav(pcm.toString('base64'), 'audio/L16;rate=16000'), 'base64');
  assert.equal(wav16.readUInt32LE(24), 16000, 'a 16 kHz mime type gives a 16 kHz file');
  step('rate: a different rate in the mime type is written into the header');

  // Without a rate, the default is used
  const wavDefault = Buffer.from(pcmToWav(pcm.toString('base64'), 'audio/L16'), 'base64');
  assert.equal(wavDefault.readUInt32LE(24), 24000, 'with no rate given, 24000 Hz is used');
  step('rate: with no rate in the mime type, 24000 Hz is used');

  console.log(steps.map((s) => `  ✓ ${s}`).join('\n'));
  console.log('\nspeech: all passed');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
}
