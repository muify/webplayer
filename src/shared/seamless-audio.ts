/** Pure PCM helpers mirroring the Android seamless playback pipeline. */

import type { Track } from './types';

export const SEAMLESS_TARGET_SAMPLE_RATE = 48_000;
export const SEAMLESS_TARGET_CHANNELS = 2;
export const SEAMLESS_MAX_INPUT_CHANNELS = 16;
export const SEAMLESS_EXPLICIT_LAYOUT_MAX_CHANNELS = 8;

/** Web Audio decodes to 32-bit float PCM: 4 bytes per sample per channel. */
export const PCM_FLOAT_BYTES_PER_SAMPLE = 4;

/** Protect the renderer from holding multiple huge decoded float32 buffers at once. */
export const SEAMLESS_PCM_MEMORY_LIMIT_BYTES = 512 * 1024 * 1024;

/** 4-byte `fLaC` magic + 4-byte metadata block header + 34-byte STREAMINFO block. */
export const FLAC_STREAMINFO_HEADER_BYTES = 42;

export interface FlacStreamInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  totalSamples: number;
}

/** A usable audio sample rate: positive integer within FLAC's 20-bit field range. */
export function isValidSampleRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 1_048_575;
}

/**
 * Parses the FLAC marker and first metadata block (STREAMINFO) from the start of a file.
 * Returns null for non-FLAC data, malformed/truncated headers, non-STREAMINFO first blocks,
 * or out-of-range fields so callers can fall back to track metadata or the system default rate.
 */
export function parseFlacStreamInfo(bytes: Uint8Array): FlacStreamInfo | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < FLAC_STREAMINFO_HEADER_BYTES) return null;
  if (bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) return null;
  const blockType = bytes[4] & 0x7f;
  const blockLength = (bytes[5] << 16) | (bytes[6] << 8) | bytes[7];
  if (blockType !== 0 || blockLength !== 34) return null;

  // STREAMINFO starts at byte 8; bytes 18..25 hold sample rate (20), channels-1 (3),
  // bits-per-sample-1 (5) and total samples (36).
  const sampleRate = ((bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >>> 4)) & 0xfffff;
  const channels = ((bytes[20] >>> 1) & 0x07) + 1;
  const bitsPerSample = (((bytes[20] & 0x01) << 4) | (bytes[21] >>> 4)) + 1;
  const highSamples = bytes[21] & 0x0f;
  const lowSamples = ((bytes[22] << 24) | (bytes[23] << 16) | (bytes[24] << 8) | bytes[25]) >>> 0;
  const totalSamples = highSamples * 2 ** 32 + lowSamples;

  if (!Number.isInteger(sampleRate) || sampleRate < 1 || sampleRate > 655_350) return null;
  if (channels < 1 || channels > 8) return null;
  if (bitsPerSample < 4 || bitsPerSample > 32) return null;
  return { sampleRate, channels, bitsPerSample, totalSamples };
}

/**
 * Chooses the AudioContext sample rate for lossless playback: the FLAC STREAMINFO rate when
 * available, otherwise the track's metadata rate, otherwise null (system default context).
 */
export function resolvePlaybackSampleRate(
  flacInfo: FlacStreamInfo | null | undefined,
  trackSampleRate: number | null | undefined
): number | null {
  if (flacInfo && isValidSampleRate(flacInfo.sampleRate)) return flacInfo.sampleRate;
  if (isValidSampleRate(trackSampleRate)) return trackSampleRate;
  return null;
}

function canonicalFormatToken(value: string): string {
  const lower = value.trim().toLowerCase();
  if (!lower || lower === 'cloud' || lower === 'audio' || lower === 'unknown') return '';
  switch (lower) {
    case 'm4b':
      return 'm4a';
    case 'oga':
      return 'ogg';
    case 'aif':
      return 'aiff';
    default:
      break;
  }
  if (lower.includes('flac')) return 'flac';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('aac')) return 'aac';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('opus')) return 'opus';
  if (lower.includes('ogg') || lower.includes('vorbis')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('aiff')) return 'aiff';
  return lower;
}

function normalizedPathExtension(path: string | null | undefined): string {
  if (!path) return '';
  const clean = path.split('?')[0]?.split('#')[0] ?? '';
  const name = clean.substring(clean.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot >= name.length - 1) return '';
  return canonicalFormatToken(name.slice(dot + 1));
}

function normalizedContentType(contentType: string | null | undefined): string {
  const mime = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!mime) return '';
  switch (mime) {
    case 'audio/flac':
    case 'audio/x-flac':
      return 'flac';
    case 'audio/mpeg':
    case 'audio/mp3':
    case 'audio/mpeg3':
      return 'mp3';
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'audio/m4a':
      return 'm4a';
    case 'audio/aac':
    case 'audio/mp4a-latm':
      return 'aac';
    case 'audio/ogg':
    case 'application/ogg':
    case 'audio/vorbis':
      return 'ogg';
    case 'audio/opus':
      return 'opus';
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
      return 'wav';
    case 'audio/webm':
      return 'webm';
    case 'audio/aiff':
    case 'audio/x-aiff':
      return 'aiff';
    default:
      return mime.startsWith('audio/') ? canonicalFormatToken(mime.slice(6)) : '';
  }
}

/**
 * Canonical audio format + sample-rate signature for one queued track. Local extensions are
 * preferred, then cloud MIME content types, then metadata format labels; unknown metadata is
 * represented as `unknown` so it cannot silently look compatible with a known format.
 */
export function audioFormatSignature(track: Track): string {
  const format =
    normalizedPathExtension(track.path) ||
    normalizedContentType(track.cloud?.contentType ?? null) ||
    canonicalFormatToken(track.format ?? '') ||
    'unknown';
  const rate = isValidSampleRate(track.sampleRate) ? String(track.sampleRate) : 'unknown';
  return `${format}|${rate}`;
}

/**
 * True when every queued track shares one canonical format and sample rate. Uniform queues can
 * use native-rate lossless output; mixed-format/mixed-rate queues automatically use the
 * normalized 48 kHz seamless medley pipeline.
 */
export function queueUsesUniformFormat(tracks: readonly Track[]): boolean {
  if (tracks.length <= 1) return true;
  const first = audioFormatSignature(tracks[0]!);
  return tracks.every((track) => audioFormatSignature(track) === first);
}

/** Projected float32 PCM memory for a duration, as duration × sampleRate × channels × 4. */
export function estimatePcmBytes(
  durationMs: number,
  sampleRate: number,
  channels = SEAMLESS_TARGET_CHANNELS,
  bytesPerSample = PCM_FLOAT_BYTES_PER_SAMPLE
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  if (!Number.isFinite(channels) || channels <= 0) return 0;
  if (!Number.isFinite(bytesPerSample) || bytesPerSample <= 0) return 0;
  const frames = Math.ceil((durationMs / 1000) * sampleRate);
  return Math.ceil(frames * channels * bytesPerSample);
}

/** Projects a track's decoded float32 PCM using metadata rate, falling back to defaultSampleRate. */
export function estimateTrackPcmBytes(
  track: Pick<Track, 'durationMs' | 'sampleRate'>,
  defaultSampleRate = SEAMLESS_TARGET_SAMPLE_RATE,
  channels = SEAMLESS_TARGET_CHANNELS
): number {
  const sampleRate = isValidSampleRate(track.sampleRate) ? track.sampleRate : defaultSampleRate;
  return estimatePcmBytes(track.durationMs, sampleRate, channels);
}

/** True when one decoded track alone would exceed the memory budget and must stream instead. */
export function shouldUseStreamingFallback(
  estimatedBytes: number,
  limitBytes = SEAMLESS_PCM_MEMORY_LIMIT_BYTES
): boolean {
  return Number.isFinite(estimatedBytes) && estimatedBytes > limitBytes;
}

/** True when the active and next decoded tracks can both fit without exceeding the budget. */
export function shouldPrefetchNext(
  activeBytes: number,
  nextBytes: number,
  limitBytes = SEAMLESS_PCM_MEMORY_LIMIT_BYTES
): boolean {
  const active = Number.isFinite(activeBytes) && activeBytes > 0 ? activeBytes : 0;
  const next = Number.isFinite(nextBytes) && nextBytes > 0 ? nextBytes : 0;
  return active + next <= limitBytes;
}

/**
 * Keeps mono and stereo sources untouched; only folds >2-channel sources to stereo when the
 * output destination cannot expose all of their channels.
 */
export function shouldDownmixToStereo(
  channelCount: number,
  maxOutputChannels: number | null | undefined
): boolean {
  if (!Number.isFinite(channelCount) || channelCount <= SEAMLESS_TARGET_CHANNELS) return false;
  const output =
    typeof maxOutputChannels === 'number' && Number.isFinite(maxOutputChannels) && maxOutputChannels >= 1
      ? Math.floor(maxOutputChannels)
      : SEAMLESS_TARGET_CHANNELS;
  return channelCount > output;
}

/** ~-45 dBFS in signed 16-bit PCM: conservative so quiet musical edges are kept. */
export const SEAMLESS_THRESHOLD_LEVEL = 184;

/** No leading pre-roll: even 25 ms would insert a gap between adjacent medley tracks. */
export const SEAMLESS_KEEP_LEADING_MS = 0;
export const SEAMLESS_KEEP_TRAILING_MS = 35;
export const SEAMLESS_MIN_TRAILING_TRIM_MS = 120;

const OUTPUT_LEFT = 0;
const OUTPUT_RIGHT = 1;
const CENTER_GAIN = 0.70710677;
const SURROUND_GAIN = 0.70710677;
const LFE_GAIN = 0.5;
const SPLIT_GAIN = 0.5;
const FRONT_GAIN = 1;

/**
 * Stereo fold-down coefficients in `[inputChannel * 2 + outputChannel]` layout.
 * Channel orders follow the common WAVE/FLAC/FFmpeg layout used by the Android client.
 */
export function stereoDownmixCoefficients(channelCount: number): Float32Array {
  if (!Number.isInteger(channelCount) || channelCount < 1 || channelCount > SEAMLESS_MAX_INPUT_CHANNELS) {
    throw new RangeError(`Unsupported input channel count: ${channelCount}`);
  }
  const coefficients = new Float32Array(channelCount * SEAMLESS_TARGET_CHANNELS);
  const feed = (input: number, left: number, right: number): void => {
    coefficients[input * 2 + OUTPUT_LEFT] = left;
    coefficients[input * 2 + OUTPUT_RIGHT] = right;
  };
  switch (channelCount) {
    case 1:
      feed(0, FRONT_GAIN, FRONT_GAIN);
      break;
    case 2:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      break;
    case 3:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, CENTER_GAIN, CENTER_GAIN);
      break;
    case 4:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, SURROUND_GAIN, 0);
      feed(3, 0, SURROUND_GAIN);
      break;
    case 5:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, CENTER_GAIN, CENTER_GAIN);
      feed(3, SURROUND_GAIN, 0);
      feed(4, 0, SURROUND_GAIN);
      break;
    case 6:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, CENTER_GAIN, CENTER_GAIN);
      feed(3, LFE_GAIN, LFE_GAIN);
      feed(4, SURROUND_GAIN, 0);
      feed(5, 0, SURROUND_GAIN);
      break;
    case 7:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, CENTER_GAIN, CENTER_GAIN);
      feed(3, LFE_GAIN, LFE_GAIN);
      feed(4, SPLIT_GAIN, SPLIT_GAIN);
      feed(5, SURROUND_GAIN, 0);
      feed(6, 0, SURROUND_GAIN);
      break;
    case 8:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      feed(2, CENTER_GAIN, CENTER_GAIN);
      feed(3, LFE_GAIN, LFE_GAIN);
      feed(4, SURROUND_GAIN, 0);
      feed(5, 0, SURROUND_GAIN);
      feed(6, SURROUND_GAIN, 0);
      feed(7, 0, SURROUND_GAIN);
      break;
    default:
      feed(0, FRONT_GAIN, 0);
      feed(1, 0, FRONT_GAIN);
      for (let input = 2; input < channelCount; input += 1) {
        const gain = input === 3 ? LFE_GAIN : SPLIT_GAIN;
        feed(input, gain, gain);
      }
      break;
  }
  return coefficients;
}

export interface SeamlessPcmChannels {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

/** Fold any 1..16 channel PCM layout into stereo with the Android downmix matrices. */
export function mixToStereo(
  channels: readonly Float32Array[],
  frameCount: number,
  outLeft: Float32Array,
  outRight: Float32Array
): void {
  const count = channels.length;
  if (count === 0) throw new RangeError('At least one channel is required');
  const coefficients = stereoDownmixCoefficients(count);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let left = 0;
    let right = 0;
    for (let channel = 0; channel < count; channel += 1) {
      const sample = channels[channel][frame] ?? 0;
      left += sample * coefficients[channel * 2 + OUTPUT_LEFT];
      right += sample * coefficients[channel * 2 + OUTPUT_RIGHT];
    }
    outLeft[frame] = left > 1 ? 1 : left < -1 ? -1 : left;
    outRight[frame] = right > 1 ? 1 : right < -1 ? -1 : right;
  }
}

export interface SeamlessTrimOptions {
  thresholdLevel?: number;
  keepLeadingMs?: number;
  keepTrailingMs?: number;
  minTrailingTrimMs?: number;
}

export interface SeamlessTrimRange {
  /** First kept frame in the source buffer. */
  startFrame: number;
  /** Exclusive last kept frame in the source buffer. */
  endFrame: number;
  keptFrames: number;
  skippedLeadingFrames: number;
  skippedTrailingFrames: number;
  started: boolean;
}

function int16Sample(sample: number): number {
  const scaled = Math.round(sample * 32768);
  return scaled > 32767 ? 32767 : scaled < -32768 ? -32768 : scaled;
}

function isAudible(left: number, right: number, thresholdLevel: number): boolean {
  return Math.abs(int16Sample(left)) > thresholdLevel || Math.abs(int16Sample(right)) > thresholdLevel;
}

function msToFrames(ms: number, sampleRate: number): number {
  return Math.max(0, Math.floor((ms * sampleRate) / 1000));
}

/**
 * Trim only near-silent leading/trailing edges of an arbitrary channel layout, preserving the
 * native sample rate, bit depth and channel layout (used by both normalized and lossless modes).
 * A frame is audible when any channel exceeds the threshold. Leading frames below the threshold
 * are dropped with no pre-roll; internal pauses are untouched; trailing silence at or above the
 * minimum is shortened to the tail.
 */
export function findSeamlessTrimRangeForChannels(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: SeamlessTrimOptions = {}
): SeamlessTrimRange {
  const frames = channels.reduce((min, channel) => Math.min(min, channel.length), channels.length > 0 ? Infinity : 0);
  const thresholdLevel = Math.max(0, Math.min(32767, Math.round(options.thresholdLevel ?? SEAMLESS_THRESHOLD_LEVEL)));
  const keepLeadingFrames = msToFrames(Math.max(0, options.keepLeadingMs ?? SEAMLESS_KEEP_LEADING_MS), sampleRate);
  const keepTrailingFrames = msToFrames(Math.max(0, options.keepTrailingMs ?? SEAMLESS_KEEP_TRAILING_MS), sampleRate);
  const minTrailingFrames = msToFrames(Math.max(0, options.minTrailingTrimMs ?? SEAMLESS_MIN_TRAILING_TRIM_MS), sampleRate);
  const frameAudible = (frame: number): boolean => {
    for (let channel = 0; channel < channels.length; channel += 1) {
      if (isAudible(channels[channel]![frame]!, 0, thresholdLevel)) return true;
    }
    return false;
  };

  let firstAudible = -1;
  for (let frame = 0; frame < frames; frame += 1) {
    if (frameAudible(frame)) {
      firstAudible = frame;
      break;
    }
  }
  if (firstAudible < 0) {
    return {
      startFrame: frames,
      endFrame: frames,
      keptFrames: 0,
      skippedLeadingFrames: frames,
      skippedTrailingFrames: 0,
      started: false
    };
  }
  let lastAudible = firstAudible;
  for (let frame = frames - 1; frame >= firstAudible; frame -= 1) {
    if (frameAudible(frame)) {
      lastAudible = frame;
      break;
    }
  }
  const startFrame = Math.max(0, firstAudible - keepLeadingFrames);
  const trailingSilentFrames = frames - 1 - lastAudible;
  let endFrame = frames;
  if (trailingSilentFrames >= minTrailingFrames) {
    endFrame = lastAudible + 1 + Math.min(trailingSilentFrames, keepTrailingFrames);
  }
  return {
    startFrame,
    endFrame,
    keptFrames: Math.max(0, endFrame - startFrame),
    skippedLeadingFrames: startFrame,
    skippedTrailingFrames: frames - endFrame,
    started: true
  };
}

/** Stereo convenience wrapper around [findSeamlessTrimRangeForChannels]. */
export function findSeamlessTrimRange(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  options: SeamlessTrimOptions = {}
): SeamlessTrimRange {
  return findSeamlessTrimRangeForChannels([left, right], sampleRate, options);
}
