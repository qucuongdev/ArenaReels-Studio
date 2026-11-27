import { describe, expect, it } from 'vitest';
import { inspectWebmBuffer, patchWebmDurationBytes } from '../../src/recording/webmDuration.ts';

describe('WebM EBML Duration Patcher', () => {
  it('patches streaming WebM Info with finite float64 Duration without breaking tracks or clusters', () => {
    const sample = new Uint8Array([
      // EBML header
      0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01,
      // Segment (unknown size)
      0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      // Info (size = 7: TimecodeScale 2ad7b1 83 0f4240)
      0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
      // Tracks: Video (01) and Audio (02)
      0x16, 0x54, 0xae, 0x6b, 0x86, 0x83, 0x81, 0x01, 0x83, 0x81, 0x02,
      // Cluster 0 at 0ms + 1 SimpleBlock track 1 relTime=0ms
      0x1f, 0x43, 0xb6, 0x75, 0x8a,
      0xe7, 0x81, 0x00,
      0xa3, 0x85, 0x81, 0x00, 0x00, 0x80, 0xaa,
      // Cluster 1 at 2500ms (0x09c4) + 1 SimpleBlock track 1 relTime=16ms
      0x1f, 0x43, 0xb6, 0x75, 0x8b,
      0xe7, 0x82, 0x09, 0xc4,
      0xa3, 0x85, 0x81, 0x00, 0x10, 0x80, 0xaa,
    ]);

    const before = inspectWebmBuffer(sample);
    expect(before.hasVideoTrack).toBe(true);
    expect(before.hasAudioTrack).toBe(true);
    expect(before.videoBlockCount).toBe(2);
    expect(before.durationMs).toBe(2532);

    const patched = patchWebmDurationBytes(sample);
    expect(patched.length).toBeGreaterThan(sample.length);

    let foundDur = false;
    for (let i = 0; i < patched.length - 10; i++) {
      if (patched[i] === 0x44 && patched[i + 1] === 0x89 && patched[i + 2] === 0x88) {
        const val = new DataView(patched.buffer, patched.byteOffset + i + 3, 8).getFloat64(0, false);
        expect(val).toBeCloseTo(2532, 4);
        foundDur = true;
      }
    }
    expect(foundDur).toBe(true);

    const after = inspectWebmBuffer(patched);
    expect(after.hasVideoTrack).toBe(true);
    expect(after.hasAudioTrack).toBe(true);
    expect(after.durationMs).toBe(2532);
  });
});
