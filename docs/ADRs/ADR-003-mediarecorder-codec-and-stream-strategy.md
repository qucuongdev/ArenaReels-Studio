# ADR-003: MediaRecorder Codec Probing, Audio Routing, and Stream Ownership

## Status
Accepted

## Context
Desktop Chromium/Edge supports `MediaRecorder` with `canvas.captureStream(fps)` + Web Audio `MediaStreamAudioDestinationNode`, whereas MP4 H.264/AAC vs WebM VP9/VP8/Opus availability varies by OS, GPU driver, and browser version.

## Decision
1. **Runtime Probe Order:** Probe candidate MIME types in preference order:
   1. `video/webm;codecs=vp9,opus`
   2. `video/webm;codecs=vp8,opus`
   3. `video/webm`
   4. `video/mp4;codecs=avc1.42E01E,mp4a.40.2` / `video/mp4;codecs=h264,aac` / `video/mp4`
   *Empirical Finding (Gate G1 verification on Windows Chrome):* Chromium's `MediaRecorder` `video/mp4` fMP4 muxer dropped the `soun` audio track when `MediaStreamAudioDestinationNode` started near-silent and compressed a 20.03s real-time match to 12.94s under software H.264 1080×1920@60fps load. `video/webm;codecs=vp9,opus` reliably preserves both Video (`vp9`, 1080×1920) and Audio (`opus`, 48 kHz stereo) with accurate 19.9–20.0s duration.
   Streaming WebM exports are post-processed by `ensureFiniteWebmDuration()` (`src/recording/webmDuration.ts`) so `Segment.Info.Duration` is finite instead of `Infinity`.
   Also verify `new MediaRecorder(stream, opts)` + `start()` actually succeed during `PREPARING`, falling back to the next candidate before declaring error. Never rename WebM bytes to `.mp4`.
2. **Independent Monitor vs Capture Gain:** Web Audio routes `sfxBus -> compressor -> captureGain -> MediaStreamAudioDestinationNode` and `compressor -> monitorGain -> AudioContext.destination`. Muting speaker monitor keeps captured video audio intact.
3. **Strict Session Ownership:** `SessionController` assigns a monotonic `sessionId` generation token. Late async callbacks from canceled/old sessions are ignored, and `stop()` waits for `final dataavailable` + `stop` event with a finite timeout before tearing down tracks.

## Consequences
- Clean exports with real audio and valid file extensions; graceful error/preview-only mode when `MediaRecorder` is unavailable.
