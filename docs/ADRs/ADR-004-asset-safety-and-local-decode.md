# ADR-004: Local Asset Safety, Avatar Decoding, and Sanitization

## Status
Accepted

## Context
ArenaReels Studio renders user-provided names, hooks, emojis, and fighter avatars onto HTML5 Canvas 2D and records via `captureStream()`. Remote images or unsanitized SVGs can taint the canvas (breaking `captureStream()` / `toDataURL()`) or pose XSS/resource risks.

## Decision
1. **Local Decode Only:** Accept only local `File` inputs (`PNG`, `JPEG`, `WebP`) via file picker or drag-and-drop. Reject SVG, HTML, animated GIF, and remote URLs.
2. **Resource Caps:** Reject files > 10 MB or decoded dimensions exceeding `4096x4096` / `16 MP`. Downsample center-cropped circular textures onto an offscreen `512x512` canvas via `createImageBitmap` (with `Image` fallback) and immediately release source bitmaps and object URLs.
3. **DOM & Text Safety:** Render all user-supplied text in DOM via `textContent` (never `innerHTML`). Limit fighter names to 24 graphemes and hooks/titles to 48 graphemes using `Intl.Segmenter` when available.

## Consequences
- Canvas remains origin-clean at all times; memory remains bounded across repeated avatar swaps.
