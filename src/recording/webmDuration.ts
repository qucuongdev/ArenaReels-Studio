/**
 * Minimal, pure-TypeScript EBML WebM duration inspector & patcher.
 * Chromium's MediaRecorder writes streaming WebM without Info.Duration (causing <video>.duration === Infinity).
 * When Segment has no SeekHead/Cues and Info lacks Duration (0x4489), this inserts Info.Duration
 * computed from the actual Cluster/SimpleBlock timestamps in the recorded bytes.
 */

function readVintLength(firstByte: number): number {
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && (firstByte & mask) === 0) {
    mask >>= 1;
    len += 1;
  }
  return len;
}

function readVintSize(bytes: Uint8Array, offset: number): { value: number; length: number; isUnknown: boolean } {
  const first = bytes[offset] ?? 0;
  const length = readVintLength(first);
  if (length > 8 || offset + length > bytes.length) {
    return { value: 0, length: 1, isUnknown: false };
  }
  const mask = 0x80 >> (length - 1);
  let value = first & ~mask;
  let allOnes = value === mask - 1;
  for (let i = 1; i < length; i++) {
    const b = bytes[offset + i] ?? 0;
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, isUnknown: allOnes };
}

function encodeVintSize4(size: number): Uint8Array {
  // 4-byte EBML VINT size (0x10000000 | size), supports up to 256 MB Info box cleanly
  const out = new Uint8Array(4);
  out[0] = 0x10 | ((size >>> 24) & 0x0f);
  out[1] = (size >>> 16) & 0xff;
  out[2] = (size >>> 8) & 0xff;
  out[3] = size & 0xff;
  return out;
}

export interface WebmInspection {
  readonly hasVideoTrack: boolean;
  readonly hasAudioTrack: boolean;
  readonly durationMs: number | null;
  readonly videoBlockCount: number;
}

export function inspectWebmBuffer(bytes: Uint8Array): WebmInspection {
  let hasVideoTrack = false;
  let hasAudioTrack = false;
  let firstClusterMs: number | null = null;
  let maxTimeMs = 0;
  let curClusterMs = 0;
  let videoBlockCount = 0;

  let p = 0;
  while (p < bytes.length - 8) {
    // Cluster ID: 0x1F 0x43 0xB6 0x75
    if (
      bytes[p] === 0x1f &&
      bytes[p + 1] === 0x43 &&
      bytes[p + 2] === 0xb6 &&
      bytes[p + 3] === 0x75
    ) {
      const sz = readVintSize(bytes, p + 4);
      let cp = p + 4 + sz.length;
      const cEnd = sz.isUnknown ? bytes.length : Math.min(bytes.length, cp + sz.value);
      while (cp < cEnd - 3) {
        if (bytes[cp] === 0xe7) {
          const tsz = readVintSize(bytes, cp + 1);
          let tc = 0;
          for (let i = 0; i < tsz.value && cp + 1 + tsz.length + i < cEnd; i++) {
            tc = tc * 256 + (bytes[cp + 1 + tsz.length + i] ?? 0);
          }
          curClusterMs = tc;
          if (firstClusterMs === null) firstClusterMs = tc;
          if (tc > maxTimeMs) maxTimeMs = tc;
          cp += 1 + tsz.length + tsz.value;
        } else if (bytes[cp] === 0xa3) {
          const bsz = readVintSize(bytes, cp + 1);
          const payloadStart = cp + 1 + bsz.length;
          if (payloadStart + 3 <= cEnd) {
            const trk = readVintSize(bytes, payloadStart);
            const relPos = payloadStart + trk.length;
            if (relPos + 1 < cEnd) {
              const rawRel = ((bytes[relPos] ?? 0) << 8) | (bytes[relPos + 1] ?? 0);
              const relTime = rawRel >= 0x8000 ? rawRel - 0x10000 : rawRel;
              const absTime = curClusterMs + relTime;
              if (absTime > maxTimeMs) maxTimeMs = absTime;
              if (trk.value === 1) videoBlockCount += 1;
            }
          }
          cp = payloadStart + Math.max(1, bsz.value);
        } else {
          cp += 1;
        }
      }
      p = cEnd;
      continue;
    }

    // TrackType element: 0x83 0x81 <01|02>
    if (bytes[p] === 0x83 && bytes[p + 1] === 0x81) {
      const t = bytes[p + 2];
      if (t === 1) hasVideoTrack = true;
      if (t === 2) hasAudioTrack = true;
      p += 3;
      continue;
    }
    p += 1;
  }

  const durationMs =
    firstClusterMs !== null && maxTimeMs >= firstClusterMs
      ? maxTimeMs - firstClusterMs + 16
      : null;

  return {
    hasVideoTrack,
    hasAudioTrack,
    durationMs,
    videoBlockCount,
  };
}

export function patchWebmDurationBytes(
  bytes: Uint8Array,
  fallbackDurationMs?: number
): Uint8Array {
  // Locate Segment (18 53 80 67)
  let segOffset = -1;
  const searchLimit = Math.min(bytes.length - 12, 256);
  for (let i = 0; i < searchLimit; i++) {
    if (
      bytes[i] === 0x18 &&
      bytes[i + 1] === 0x53 &&
      bytes[i + 2] === 0x80 &&
      bytes[i + 3] === 0x67
    ) {
      segOffset = i;
      break;
    }
  }
  if (segOffset < 0) return bytes;

  const segSize = readVintSize(bytes, segOffset + 4);
  if (!segSize.isUnknown) {
    // Bounded Segment might have SeekHead/Cues offsets; do not shift offsets blindly
    return bytes;
  }

  const segBodyStart = segOffset + 4 + segSize.length;
  // Expect Info element (15 49 A9 66) directly or near Segment start; abort if SeekHead (11 4D 9B 74) exists
  if (
    bytes[segBodyStart] === 0x11 &&
    bytes[segBodyStart + 1] === 0x4d &&
    bytes[segBodyStart + 2] === 0x9b &&
    bytes[segBodyStart + 3] === 0x74
  ) {
    return bytes;
  }

  if (
    bytes[segBodyStart] !== 0x15 ||
    bytes[segBodyStart + 1] !== 0x49 ||
    bytes[segBodyStart + 2] !== 0xa9 ||
    bytes[segBodyStart + 3] !== 0x66
  ) {
    return bytes;
  }

  const infoSize = readVintSize(bytes, segBodyStart + 4);
  if (infoSize.isUnknown || infoSize.value <= 0 || infoSize.value > 4096) {
    return bytes;
  }

  const infoBodyStart = segBodyStart + 4 + infoSize.length;
  const infoBodyEnd = infoBodyStart + infoSize.value;
  if (infoBodyEnd > bytes.length) return bytes;

  // Check if Duration element (44 89) already exists inside Info
  for (let i = infoBodyStart; i < infoBodyEnd - 2; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      return bytes;
    }
  }

  const inspected = inspectWebmBuffer(bytes);
  const durationMs = inspected.durationMs ?? fallbackDurationMs ?? 0;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return bytes;
  }

  // Build 11-byte Duration element: 0x44 0x89 0x88 + IEEE-754 float64
  const durEl = new Uint8Array(11);
  durEl[0] = 0x44;
  durEl[1] = 0x89;
  durEl[2] = 0x88;
  new DataView(durEl.buffer).setFloat64(3, durationMs, false);

  const newInfoBodySize = infoSize.value + durEl.length;
  const encodedInfoSize = encodeVintSize4(newInfoBodySize);

  const outLen =
    bytes.length - infoSize.length + encodedInfoSize.length + durEl.length;
  const out = new Uint8Array(outLen);

  // Copy up to Info ID
  out.set(bytes.subarray(0, segBodyStart + 4), 0);
  let cursor = segBodyStart + 4;
  // Write 4-byte Info size
  out.set(encodedInfoSize, cursor);
  cursor += encodedInfoSize.length;
  // Copy existing Info body
  out.set(bytes.subarray(infoBodyStart, infoBodyEnd), cursor);
  cursor += infoSize.value;
  // Append Duration element
  out.set(durEl, cursor);
  cursor += durEl.length;
  // Copy remainder of file (Tracks + Clusters)
  out.set(bytes.subarray(infoBodyEnd), cursor);

  return out;
}

export async function ensureFiniteWebmDuration(
  blob: Blob,
  fallbackDurationMs?: number
): Promise<Blob> {
  if (!blob.type.toLowerCase().includes('webm')) {
    return blob;
  }
  const buf = new Uint8Array(await blob.arrayBuffer());
  const patched = patchWebmDurationBytes(buf, fallbackDurationMs);
  if (patched === buf) {
    return blob;
  }
  const copy = new Uint8Array(patched.byteLength);
  copy.set(patched);
  return new Blob([copy.buffer], { type: blob.type });
}
