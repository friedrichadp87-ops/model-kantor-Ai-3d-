import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProductionPackageZip } from './productionPackage';

test('production package builder creates a ZIP with the supplied production artifacts', async () => {
  const blob = await buildProductionPackageZip([
    { name: 'video.webm', blob: new Blob(['video-test'], { type: 'video/webm' }) },
    { name: 'narration.mp3', blob: new Blob(['audio-test'], { type: 'audio/mpeg' }) },
    { name: 'ID.srt', blob: new Blob(['1\n00:00:00,000 --> 00:00:01,000\nHalo'], { type: 'text/plain' }) },
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(blob.type, 'application/zip');
  assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('video.webm'));
  assert.ok(text.includes('narration.mp3'));
  assert.ok(text.includes('ID.srt'));
  assert.deepEqual(Array.from(bytes.slice(-22, -18)), [0x50, 0x4b, 0x05, 0x06]);
});

test('production package builder rejects an empty artifact list', async () => {
  await assert.rejects(() => buildProductionPackageZip([]), /belum memiliki file/i);
});
