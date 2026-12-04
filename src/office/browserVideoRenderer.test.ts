import test from 'node:test';
import assert from 'node:assert/strict';
import { pickSupportedVideoMimeType, VIDEO_MIME_CANDIDATES } from './browserVideoRenderer';

test('browser renderer prefers MP4 when available and falls back to WebM', () => {
  assert.equal(pickSupportedVideoMimeType((type) => type.startsWith('video/mp4')), VIDEO_MIME_CANDIDATES[0]);
  assert.equal(pickSupportedVideoMimeType((type) => type === 'video/webm;codecs=vp8,opus'), 'video/webm;codecs=vp8,opus');
});

test('browser renderer reports unsupported recording formats without guessing', () => {
  assert.equal(pickSupportedVideoMimeType(() => false), null);
});
