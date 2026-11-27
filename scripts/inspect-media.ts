import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { inspectWebmBuffer } from '../src/recording/webmDuration.ts';

const FFMPEG_CANDIDATES = [
  'ffmpeg',
  path.join(
    process.env['LOCALAPPDATA'] ?? '',
    'ms-playwright',
    'ffmpeg-1013',
    'ffmpeg-win64.exe'
  ),
  path.join(
    process.env['LOCALAPPDATA'] ?? '',
    'ms-playwright',
    'ffmpeg-1011',
    'ffmpeg-win64.exe'
  ),
];

export function findFfmpegBinary(): string | null {
  for (const cand of FFMPEG_CANDIDATES) {
    if (cand === 'ffmpeg') {
      try {
        execFileSync('ffmpeg', ['-version'], { stdio: 'pipe' });
        return 'ffmpeg';
      } catch {
        continue;
      }
    }
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }
  return null;
}

export interface MediaInspectionResult {
  readonly filePath: string;
  readonly byteLength: number;
  readonly ffmpegBinary: string | null;
  readonly headerParsed: boolean;
  readonly durationSec: number | null;
  readonly videoCodec: string | null;
  readonly resolution: string | null;
  readonly videoFrames: number | null;
  readonly avgEncodedFps: number | null;
  readonly audioCodec: string | null;
  readonly audioSampleRate: number | null;
  readonly rawStderr: string;
}

export function inspectMediaFile(filePath: string): MediaInspectionResult {
  const stat = fs.statSync(filePath);
  const ffmpeg = findFfmpegBinary();
  if (!ffmpeg) {
    return {
      filePath,
      byteLength: stat.size,
      ffmpegBinary: null,
      headerParsed: false,
      durationSec: null,
      videoCodec: null,
      resolution: null,
      videoFrames: null,
      avgEncodedFps: null,
      audioCodec: null,
      audioSampleRate: null,
      rawStderr: 'ffmpeg binary not found',
    };
  }

  return parseFfmpegInspection(filePath, stat.size, ffmpeg);
}

function parseFfmpegInspection(
  filePath: string,
  byteLength: number,
  ffmpeg: string
): MediaInspectionResult {
  const run = spawnSync(ffmpeg, ['-hide_banner', '-i', filePath], { encoding: 'utf8' });
  const stderr = run.stderr;

  let durationSec: number | null = null;
  const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (durMatch) {
    const h = Number(durMatch[1]);
    const m = Number(durMatch[2]);
    const s = Number(durMatch[3]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      durationSec = Math.round((h * 3600 + m * 60 + s) * 1000) / 1000;
    }
  }

  const videoMatch = /Stream #0:\d+.*Video:\s*([^,\s]+).*?,\s*(\d+x\d+)/i.exec(stderr);
  const audioMatch = /Stream #0:\d+.*Audio:\s*([^,\s]+).*?,\s*(\d+)\s*Hz/i.exec(stderr);

  let videoFrames: number | null = null;
  let avgEncodedFps: number | null = null;
  if (filePath.toLowerCase().endsWith('.webm')) {
    const ebml = inspectWebmBuffer(fs.readFileSync(filePath));
    videoFrames = ebml.videoBlockCount;
    const dur = durationSec ?? (ebml.durationMs !== null ? ebml.durationMs / 1000 : null);
    if (dur && dur > 0) {
      avgEncodedFps = Math.round((ebml.videoBlockCount / dur) * 10) / 10;
    }
    if (durationSec === null && dur !== null) {
      durationSec = Math.round(dur * 1000) / 1000;
    }
  }

  return {
    filePath,
    byteLength,
    ffmpegBinary: ffmpeg,
    headerParsed: Boolean(videoMatch),
    durationSec,
    videoCodec: videoMatch?.[1] ?? null,
    resolution: videoMatch?.[2] ?? null,
    videoFrames,
    avgEncodedFps,
    audioCodec: audioMatch?.[1] ?? null,
    audioSampleRate: audioMatch?.[2] ? Number(audioMatch[2]) : null,
    rawStderr: stderr,
  };
}

if (process.argv[1] && process.argv[1].endsWith('inspect-media.ts')) {
  const targetDir = process.argv[2] ?? 'artifacts/g1';
  if (!fs.existsSync(targetDir)) {
    console.error(`Directory not found: ${targetDir}`);
    process.exit(1);
  }
  const files = fs
    .readdirSync(targetDir)
    .filter((f) => f.endsWith('.webm') || f.endsWith('.mp4'))
    .map((f) => path.join(targetDir, f));

  const results = files.map((f) => inspectMediaFile(f));
  console.log(
    JSON.stringify(
      results.map(({ rawStderr: _raw, ...rest }) => rest),
      null,
      2
    )
  );
}
