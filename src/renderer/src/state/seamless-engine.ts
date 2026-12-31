import {
  PCM_FLOAT_BYTES_PER_SAMPLE,
  SEAMLESS_PCM_MEMORY_LIMIT_BYTES,
  SEAMLESS_TARGET_CHANNELS,
  SEAMLESS_TARGET_SAMPLE_RATE,
  estimatePcmBytes,
  estimateTrackPcmBytes,
  findSeamlessTrimRange,
  findSeamlessTrimRangeForChannels,
  isValidSampleRate,
  mixToStereo,
  parseFlacStreamInfo,
  resolvePlaybackSampleRate,
  shouldDownmixToStereo,
  shouldPrefetchNext,
  shouldUseStreamingFallback
} from '../../../shared/seamless-audio';
import type { FlacStreamInfo } from '../../../shared/seamless-audio';
import type { EqualizerPreset, QueueEntry, Track } from '../../../shared/types';
import { createAudioChain } from './audio-chain';
import type { AudioChain } from './audio-chain';
import { StreamingAudioEngine } from './streaming-engine';
import type { StreamingEngineCallbacks } from './streaming-engine';

/**
 * Gapless Web Audio engine for local playback.
 *
 * In lossless mode (default) each track is decoded in an AudioContext whose sample rate matches
 * the source (FLAC STREAMINFO first, then track metadata, else the system default context). Mono
 * and stereo layouts are left untouched, >2-channel sources are only folded to stereo when the
 * output cannot expose all channels, and edge-only near-silence is trimmed at the buffer's native
 * rate (zero leading pre-roll, internal pauses preserved) so medleys join without dead air. No
 * resampling or channel-layout changes are applied. Same-rate consecutive tracks share one
 * context and are scheduled sample-continuously; a rate change swaps contexts at the boundary (a
 * brief, expected reconfiguration).
 *
 * In normalized mode ([SEAMLESS_TARGET_SAMPLE_RATE], stereo, edge-trimmed) every track is decoded
 * into the same 48 kHz context and scheduled gaplessly, preserving the legacy medley behavior.
 *
 * Long tracks that would exceed the projected PCM memory budget switch to an HTMLAudioElement
 * fallback routed through the same Web Audio chain; a single over-budget track is never decoded
 * into a giant AudioBuffer, and the next track is not prefetched when both would exceed the cap.
 */

export interface SeamlessEngineCallbacks {
  onPosition(positionMs: number, durationMs: number): void;
  onDuration(durationMs: number): void;
  onStarted(entry: QueueEntry): void;
  onBoundary(from: QueueEntry, to: QueueEntry): void;
  onEnded(): void;
  onPlaybackError(entry: QueueEntry, track: Track, message: string): void;
}

export interface SeamlessEngineOptions {
  /** Default true: native-rate lossless path. False: normalized 48 kHz stereo seamless path. */
  losslessAudio?: boolean;
  /** Projected decoded PCM budget in bytes (defaults to 512 MB). */
  memoryLimitBytes?: number;
  /** Creates an AudioContext for a requested sample rate, or null for the system default rate. */
  createContext?: (sampleRate: number | null) => AudioContext;
  /** Used by the HTMLAudioElement streaming fallback. */
  createAudio?: () => HTMLAudioElement;
  /** Fetch implementation for audio bytes (injectable for tests). */
  fetchAudio?: typeof fetch;
}

const START_LEAD_SEC = 0.04;
const TICK_MS = 250;
const NEXT_DECODE_LEAD_MS = 30_000;
const RANGE_SNIFF_BYTES = 64;
const MAX_SNIFF_RESPONSE_BYTES = 4096;

interface DecodedTrack {
  buffer: AudioBuffer;
  /** Start offset into the decoded buffer (leading-edge trim; 0 when no silence was trimmed). */
  offsetSec: number;
  /** End of the trimmed buffer in buffer time (exclusive). */
  endSec: number;
  keptDurationSec: number;
  sourceDurationSec: number;
}

interface ScheduledTrack {
  entry: QueueEntry;
  decoded: DecodedTrack;
  node: AudioBufferSourceNode;
  when: number;
  endWhen: number;
  timelineStartMs: number;
  durationMs: number;
  cancelled: boolean;
}

interface ActiveState {
  entry: QueueEntry;
  track: Track;
  token: number;
  decoded: DecodedTrack | null;
  scheduled: ScheduledTrack | null;
  pendingPositionMs: number;
  abort: AbortController | null;
}

interface NextState {
  entry: QueueEntry;
  track: Track;
  key: string;
  decoded: DecodedTrack | null;
  scheduled: ScheduledTrack | null;
  abort: AbortController | null;
  decodeStarted: boolean;
  cancelled: boolean;
  error: string | null;
}

class ContextMismatchError extends Error {
  constructor() {
    super('The next track requires a different sample rate.');
    this.name = 'ContextMismatchError';
  }
}

class PrefetchBudgetError extends Error {
  constructor() {
    super('The next track would exceed the decoded PCM memory budget.');
    this.name = 'PrefetchBudgetError';
  }
}

function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0.5, Math.min(2, value));
}

function nextPlanKey(entry: QueueEntry, track: Track): string {
  return `${entry.uid}|${entry.trackId}|${track.path}|${track.updatedAt ?? 0}|${track.cloud?.updatedAt ?? 0}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isAbortError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}

import { resolveAudioUrlSync } from '../../../web/media-resolver';

function audioSrcFor(trackId: string): string {
  return resolveAudioUrlSync(trackId) ?? '';
}

function defaultCreateContext(sampleRate: number | null): AudioContext {
  const scope = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!AudioCtor) throw new Error('AudioContext unavailable');
  if (sampleRate === null) {
    try {
      return new AudioCtor({ latencyHint: 'playback' });
    } catch {
      return new AudioCtor();
    }
  }
  return new AudioCtor({ sampleRate, latencyHint: 'playback' });
}

function defaultCreateAudio(): HTMLAudioElement {
  return new Audio();
}

function defaultFetchAudio(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, init);
}

async function cancelResponseBody(response: Response): Promise<void> {
  try {
    const body = response.body as (ReadableStream<Uint8Array> & { cancel?: () => Promise<void> }) | null;
    if (body && typeof body.cancel === 'function') await body.cancel();
  } catch {
    // Best-effort: we only want to release an ignored range response body.
  }
}

function destinationMaxChannels(ctx: AudioContext): number {
  const destination = ctx.destination as AudioDestinationNode & { maxChannelCount?: number };
  if (
    typeof destination.maxChannelCount === 'number' &&
    Number.isFinite(destination.maxChannelCount) &&
    destination.maxChannelCount >= 1
  ) {
    return Math.floor(destination.maxChannelCount);
  }
  return SEAMLESS_TARGET_CHANNELS;
}

function trySetDestinationChannels(ctx: AudioContext, channels: number): boolean {
  const destination = ctx.destination;
  try {
    if (destination.channelCount === channels) return true;
    destination.channelCount = channels;
    return typeof destination.channelCount !== 'number' || destination.channelCount === channels;
  } catch {
    return false;
  }
}

export class SeamlessAudioEngine {
  private ctx: AudioContext | null = null;
  private chain: AudioChain | null = null;
  private ctxUsesDefaultRate = false;
  private active: ActiveState | null = null;
  private nextPlan: NextState | null = null;
  private tokenCounter = 0;
  private playbackRate = 1;
  private volume = 0.8;
  private muted = false;
  private equalizerPreset: EqualizerPreset = 'flat';
  private normalizeVolume = false;
  private playRequested = false;
  private stopAtTrackEnd = false;
  private tickerId: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private losslessAudio: boolean;
  private readonly memoryLimitBytes: number;
  private readonly createContextFn: (sampleRate: number | null) => AudioContext;
  private readonly createAudioFn: () => HTMLAudioElement;
  private readonly fetchAudioFn: typeof fetch;

  private fallback: StreamingAudioEngine | null = null;
  private fallbackEntry: QueueEntry | null = null;
  private fallbackTrack: Track | null = null;
  private fallbackAbort: AbortController | null = null;
  private fallbackToken = 0;
  private fallbackPendingPositionMs = 0;

  constructor(
    private readonly callbacks: SeamlessEngineCallbacks,
    options: SeamlessEngineOptions = {}
  ) {
    this.losslessAudio = options.losslessAudio ?? true;
    this.memoryLimitBytes = options.memoryLimitBytes ?? SEAMLESS_PCM_MEMORY_LIMIT_BYTES;
    this.createContextFn = options.createContext ?? defaultCreateContext;
    this.createAudioFn = options.createAudio ?? defaultCreateAudio;
    this.fetchAudioFn = options.fetchAudio ?? (defaultFetchAudio as typeof fetch);
  }

  get activeUid(): string | null {
    return this.fallbackEntry?.uid ?? this.active?.entry.uid ?? null;
  }

  get isPlaying(): boolean {
    if (this.fallbackEntry) {
      return this.playRequested && Boolean(this.fallback?.isPlaying);
    }
    return this.playRequested && Boolean(this.active) && this.ctx?.state === 'running';
  }

  /** Live playback position used to restart cleanly when the quality mode changes. */
  getPositionMs(): number {
    if (this.fallbackEntry) {
      const delegatePosition = this.fallback?.getPositionMs();
      return Math.max(0, Math.round(delegatePosition ?? this.fallbackPendingPositionMs));
    }
    return this.active ? Math.max(0, Math.round(this.currentPositionMs())) : 0;
  }

  /** Selects the lossless or normalized pipeline for subsequent starts. Restart active playback to apply now. */
  setLosslessAudio(losslessAudio: boolean): void {
    if (this.losslessAudio === losslessAudio) return;
    this.losslessAudio = losslessAudio;
    this.cancelNextPlan();
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
    this.muted = muted;
    if (this.chain) {
      this.chain.setVolume(this.volume, this.muted);
    }
    this.fallback?.setVolume(this.volume, this.muted);
  }

  setAudioChain(equalizerPreset: EqualizerPreset, normalizeVolume: boolean): void {
    if (this.equalizerPreset === equalizerPreset && this.normalizeVolume === normalizeVolume) return;
    this.equalizerPreset = equalizerPreset;
    this.normalizeVolume = normalizeVolume;
    if (this.chain) this.chain.setAudioChain(this.equalizerPreset, this.normalizeVolume);
    this.fallback?.setAudioChain(this.equalizerPreset, this.normalizeVolume);
  }

  setStopAtTrackEnd(stop: boolean): void {
    if (this.stopAtTrackEnd === stop) return;
    this.stopAtTrackEnd = stop;
    this.fallback?.setStopAtTrackEnd(stop);
    if (stop) {
      if (this.nextPlan?.scheduled) {
        this.cancelScheduled(this.nextPlan.scheduled);
        this.nextPlan.scheduled = null;
      }
    } else {
      this.maybeStartNextDecode();
      this.scheduleNextIfReady();
    }
  }

  setPlaybackRate(rawSpeed: number): void {
    const speed = clampSpeed(rawSpeed);
    if (speed === this.playbackRate) return;
    const previous = this.playbackRate;
    this.playbackRate = speed;
    if (this.fallbackEntry) {
      this.fallback?.setPlaybackRate(speed);
      return;
    }
    const ctx = this.ctx;
    const active = this.active;
    if (!ctx || !active) return;
    if (!active.decoded) return;
    if (!active.scheduled) {
      void ctx.suspend().catch(() => undefined);
      return;
    }
    const positionMs = this.currentPositionMs(previous);
    active.pendingPositionMs = positionMs;
    this.cancelScheduled(active.scheduled);
    active.scheduled = null;
    if (this.nextPlan?.scheduled) {
      this.cancelScheduled(this.nextPlan.scheduled);
      this.nextPlan.scheduled = null;
    }
    if (this.playRequested) {
      this.scheduleActiveFromPosition(positionMs);
    } else {
      this.callbacks.onPosition(Math.round(positionMs), this.activeDurationMs());
    }
  }

  /** Start (or switch to) a queue entry. The callback lifecycle follows state transitions. */
  start(entry: QueueEntry, track: Track, positionMs: number): void {
    if (this.disposed) return;
    this.cancelNextPlan();
    if (this.active?.scheduled) this.cancelScheduled(this.active.scheduled);
    if (this.active?.abort) this.active.abort.abort();
    this.stopTicker();
    this.active = null;
    this.disposeFallback();
    this.playRequested = true;

    const safePositionMs = Math.max(0, Number.isFinite(positionMs) ? positionMs : 0);
    const projectedBytes = this.estimateTrackMemory(track);
    if (shouldUseStreamingFallback(projectedBytes, this.memoryLimitBytes)) {
      this.startFallback(entry, track, safePositionMs);
      return;
    }

    const token = ++this.tokenCounter;
    const abort = new AbortController();
    const active: ActiveState = {
      entry,
      track,
      token,
      decoded: null,
      scheduled: null,
      pendingPositionMs: safePositionMs,
      abort
    };
    this.active = active;
    void this.loadBufferedTrack(active);
  }

  resume(): void {
    if (this.disposed) return;
    this.playRequested = true;
    if (this.fallbackEntry) {
      this.fallback?.resume();
      return;
    }
    const ctx = this.ctx;
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const active = this.active;
    if (!active) return;
    if (active.decoded && !active.scheduled) {
      this.scheduleActiveFromPosition(active.pendingPositionMs);
    } else if (active.scheduled) {
      this.startTicker();
    }
  }

  pause(): void {
    this.playRequested = false;
    if (this.fallbackEntry) {
      this.fallback?.pause();
      this.stopTicker();
      return;
    }
    const active = this.active;
    if (active) {
      const positionMs = this.currentPositionMs();
      active.pendingPositionMs = positionMs;
      this.callbacks.onPosition(Math.round(positionMs), this.activeDurationMs());
    }
    this.stopTicker();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  stop(): void {
    this.playRequested = false;
    if (this.active?.scheduled) this.cancelScheduled(this.active.scheduled);
    if (this.active?.abort) this.active.abort.abort();
    this.active = null;
    this.cancelNextPlan();
    this.disposeFallback();
    this.stopTicker();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  seek(positionMs: number): void {
    const target = Math.max(0, Number.isFinite(positionMs) ? positionMs : 0);
    if (this.fallbackEntry) {
      this.fallbackPendingPositionMs = target;
      this.fallback?.seek(target);
      return;
    }
    const active = this.active;
    if (!active) return;
    active.pendingPositionMs = target;
    if (!this.ctx || !active.decoded) {
      this.callbacks.onPosition(Math.round(target), this.activeDurationMs());
      return;
    }
    if (active.scheduled) {
      this.cancelScheduled(active.scheduled);
      active.scheduled = null;
    }
    if (this.nextPlan?.scheduled) {
      this.cancelScheduled(this.nextPlan.scheduled);
      this.nextPlan.scheduled = null;
    }
    if (this.playRequested) {
      this.scheduleActiveFromPosition(target);
    } else {
      this.callbacks.onPosition(Math.round(target), this.activeDurationMs());
    }
  }

  setNext(entry: QueueEntry | null, track?: Track | null): void {
    if (!entry || !track) {
      this.cancelNextPlan();
      return;
    }
    if (this.fallbackEntry) {
      // The long-track streaming fallback is single-track oriented; advance through onEnded.
      this.cancelNextPlan();
      return;
    }
    const key = nextPlanKey(entry, track);
    if (this.nextPlan && this.nextPlan.key === key && !this.nextPlan.cancelled) return;
    this.cancelNextPlan();
    if (this.disposed) return;
    const plan: NextState = {
      entry,
      track,
      key,
      decoded: null,
      scheduled: null,
      abort: null,
      decodeStarted: false,
      cancelled: false,
      error: null
    };
    this.nextPlan = plan;

    // Repeat-one (or the same queue entry twice) shares the already-decoded active buffer.
    if (this.active && this.active.entry.uid === entry.uid && this.active.decoded) {
      plan.decoded = this.active.decoded;
      this.scheduleNextIfReady();
      return;
    }
    this.maybeStartNextDecode();
  }

  dispose(): void {
    this.disposed = true;
    this.playRequested = false;
    if (this.active?.scheduled) this.cancelScheduled(this.active.scheduled);
    if (this.active?.abort) this.active.abort.abort();
    this.active = null;
    this.cancelNextPlan();
    this.stopTicker();
    this.disposeFallback();
    this.teardownContext();
  }

  // -------------------------------------------------------------------------
  // Context management
  // -------------------------------------------------------------------------

  private ensureContext(requestedSampleRate: number | null): AudioContext | null {
    const existing = this.ctx;
    if (existing) {
      const reusable =
        requestedSampleRate === null
          ? this.ctxUsesDefaultRate
          : existing.sampleRate === requestedSampleRate;
      if (reusable) return existing;
      this.teardownContext();
    }

    let created: AudioContext;
    let usesDefault = requestedSampleRate === null;
    try {
      if (requestedSampleRate === null) {
        created = this.createContextFn(null);
      } else {
        try {
          created = this.createContextFn(requestedSampleRate);
        } catch {
          usesDefault = true;
          created = this.createContextFn(null);
        }
        if (!usesDefault && Number.isFinite(created.sampleRate) && created.sampleRate !== requestedSampleRate) {
          usesDefault = true;
        }
      }
    } catch {
      this.ctx = null;
      this.chain = null;
      this.ctxUsesDefaultRate = false;
      return null;
    }

    let chain: AudioChain;
    try {
      chain = createAudioChain(created);
    } catch {
      try {
        void created.close().catch(() => undefined);
      } catch {
        // ignore
      }
      this.ctx = null;
      this.chain = null;
      this.ctxUsesDefaultRate = false;
      return null;
    }
    chain.setVolume(this.volume, this.muted);
    chain.setAudioChain(this.equalizerPreset, this.normalizeVolume);
    this.ctx = created;
    this.chain = chain;
    this.ctxUsesDefaultRate = usesDefault;
    return created;
  }

  private teardownContext(): void {
    const ctx = this.ctx;
    const chain = this.chain;
    this.ctx = null;
    this.chain = null;
    this.ctxUsesDefaultRate = false;
    if (chain) {
      try {
        chain.dispose();
      } catch {
        // ignore
      }
    }
    if (ctx) {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  }

  private createFallbackContext(rate: number | null): AudioContext {
    if (rate !== null) {
      try {
        const ctx = this.createContextFn(rate);
        if (!Number.isFinite(ctx.sampleRate) || ctx.sampleRate === rate) return ctx;
        try {
          void ctx.close().catch(() => undefined);
        } catch {
          // ignore
        }
      } catch {
        // fall through to the default context
      }
    }
    return this.createContextFn(null);
  }

  private shouldResumeWithPlaybackHint(ctx: AudioContext): void {
    if (!this.playRequested) return;
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  }

  // -------------------------------------------------------------------------
  // Buffered lossless / normalized decoding
  // -------------------------------------------------------------------------

  private async loadBufferedTrack(active: ActiveState): Promise<void> {
    const { track } = active;
    try {
      const signal = active.abort?.signal;
      if (!signal) return;
      const bytes = await this.fetchTrackBytes(track, signal);
      if (this.disposed || this.active !== active) return;
      const flacInfo = parseFlacStreamInfo(new Uint8Array(bytes));
      const maxOutput = this.ctx ? destinationMaxChannels(this.ctx) : SEAMLESS_TARGET_CHANNELS;
      if (
        shouldUseStreamingFallback(
          this.estimateDecodedMemory(track, flacInfo, maxOutput),
          this.memoryLimitBytes
        )
      ) {
        active.abort = null;
        if (this.active === active) this.active = null;
        this.stopTicker();
        this.startFallback(
          active.entry,
          track,
          active.pendingPositionMs,
          resolvePlaybackSampleRate(flacInfo, track.sampleRate)
        );
        return;
      }
      const requestedRate = this.losslessAudio
        ? resolvePlaybackSampleRate(flacInfo, track.sampleRate)
        : SEAMLESS_TARGET_SAMPLE_RATE;
      const ctx = this.ensureContext(requestedRate);
      if (!ctx) {
        active.abort = null;
        if (this.active === active) this.active = null;
        this.cancelNextPlan();
        this.callbacks.onPlaybackError(active.entry, track, 'Web Audio is unavailable on this system.');
        return;
      }
      const decoded = await this.decodeBytes(ctx, bytes);
      if (this.disposed || this.active !== active) return;
      active.abort = null;
      active.decoded = decoded;
      active.pendingPositionMs = Math.max(
        0,
        Math.min(decoded.sourceDurationSec * 1000, active.pendingPositionMs)
      );
      this.callbacks.onDuration(Math.round(decoded.sourceDurationSec * 1000));
      if (this.playRequested) {
        this.scheduleActiveFromPosition(active.pendingPositionMs);
      } else {
        this.callbacks.onPosition(Math.round(active.pendingPositionMs), this.activeDurationMs());
      }
    } catch (error) {
      if (this.disposed || this.active !== active) return;
      if (isAbortError(error)) return;
      active.abort = null;
      this.active = null;
      this.stopTicker();
      this.cancelNextPlan();
      const message = this.playbackErrorMessage(track, error);
      this.callbacks.onPlaybackError(active.entry, track, message);
    }
  }

  private async fetchTrackBytes(track: Track, signal: AbortSignal): Promise<ArrayBuffer> {
    const response = await this.fetchAudioFn(audioSrcFor(track.id), { signal });
    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? 'The audio file was not found.'
          : `Audio fetch failed (${response.status}).`
      );
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength === 0) throw new Error('The audio file was empty.');
    return bytes;
  }

  private async decodeBytes(ctx: AudioContext, bytes: ArrayBuffer): Promise<DecodedTrack> {
    const decoded = await ctx.decodeAudioData(bytes);
    if (decoded.length <= 0 || decoded.numberOfChannels <= 0) {
      throw new Error('The audio file contained no decodable audio.');
    }
    return this.losslessAudio ? this.buildLosslessDecoded(ctx, decoded) : this.buildLegacyDecoded(ctx, decoded);
  }

  private buildLosslessDecoded(ctx: AudioContext, decoded: AudioBuffer): DecodedTrack {
    let buffer = decoded;
    const sourceChannels = decoded.numberOfChannels;
    if (
      sourceChannels > SEAMLESS_TARGET_CHANNELS &&
      shouldDownmixToStereo(sourceChannels, destinationMaxChannels(ctx))
    ) {
      buffer = this.downmixToStereo(ctx, decoded);
    }
    const durationSec = buffer.duration;
    const channels: Float32Array[] = [];
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      channels.push(buffer.getChannelData(channel));
    }
    const trim = findSeamlessTrimRangeForChannels(channels, buffer.sampleRate);
    if (trim.keptFrames <= 0) {
      // Do not slice an entirely silent lossless track down to zero frames.
      return {
        buffer,
        offsetSec: 0,
        endSec: durationSec,
        keptDurationSec: durationSec,
        sourceDurationSec: decoded.duration
      };
    }
    return {
      buffer,
      offsetSec: trim.startFrame / buffer.sampleRate,
      endSec: trim.endFrame / buffer.sampleRate,
      keptDurationSec: trim.keptFrames / buffer.sampleRate,
      sourceDurationSec: decoded.duration
    };
  }

  /**
   * Applies a buffer's channel layout to the destination only when that track actually starts,
   * so decoding/prefetching a surround track cannot change the layout of the active stereo track.
   * Normalized/legacy playback always returns to a stereo destination and a stereo-safe chain.
   */
  private outputChannelTarget(buffer: AudioBuffer): number {
    return this.losslessAudio && buffer.numberOfChannels > SEAMLESS_TARGET_CHANNELS
      ? buffer.numberOfChannels
      : SEAMLESS_TARGET_CHANNELS;
  }

  private applyOutputChannelLayout(ctx: AudioContext, buffer: AudioBuffer): void {
    const channels = buffer.numberOfChannels;
    trySetDestinationChannels(ctx, this.outputChannelTarget(buffer));
    this.chain?.setSourceChannels(channels);
  }

  private buildLegacyDecoded(ctx: AudioContext, decoded: AudioBuffer): DecodedTrack {
    const normalized = this.normalizeBuffer(ctx, decoded);
    const left = normalized.getChannelData(0);
    const right = normalized.getChannelData(1);
    const trim = findSeamlessTrimRange(left, right, normalized.sampleRate);
    if (trim.keptFrames <= 0) throw new Error('This track contains no audible audio.');
    return {
      buffer: normalized,
      offsetSec: trim.startFrame / normalized.sampleRate,
      endSec: trim.endFrame / normalized.sampleRate,
      keptDurationSec: trim.keptFrames / normalized.sampleRate,
      sourceDurationSec: decoded.duration
    };
  }

  private normalizeBuffer(ctx: AudioContext, decoded: AudioBuffer): AudioBuffer {
    if (decoded.numberOfChannels === SEAMLESS_TARGET_CHANNELS) return decoded;
    return this.downmixToStereo(ctx, decoded);
  }

  private downmixToStereo(ctx: AudioContext, decoded: AudioBuffer): AudioBuffer {
    const frames = decoded.length;
    const channels: Float32Array[] = [];
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      channels.push(decoded.getChannelData(channel));
    }
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    mixToStereo(channels, frames, left, right);
    const out = ctx.createBuffer(SEAMLESS_TARGET_CHANNELS, frames, decoded.sampleRate);
    out.copyToChannel(left, 0);
    out.copyToChannel(right, 1);
    return out;
  }

  // -------------------------------------------------------------------------
  // Next-track prefetch
  // -------------------------------------------------------------------------

  private maybeStartNextDecode(): void {
    const ctx = this.ctx;
    const active = this.active;
    const plan = this.nextPlan;
    if (!ctx || !active?.scheduled || !plan || plan.cancelled || plan.decoded || plan.decodeStarted) return;
    if (this.stopAtTrackEnd || this.fallbackEntry) return;
    if (!this.canPrefetchOnCurrentContext(plan.track)) return;
    if (!this.canAffordPrefetch(plan.track)) return;
    const remainingMs = (active.scheduled.endWhen - ctx.currentTime) * 1000;
    // Cloud tracks must be fetched in full before decoding; start their prefetch right away so a
    // slow network cannot delay the boundary (local files stay in the 30 s lead window).
    if (plan.track.path && remainingMs > NEXT_DECODE_LEAD_MS) return;

    plan.decodeStarted = true;
    const abort = new AbortController();
    plan.abort = abort;
    void this.decodeNextOnContext(ctx, plan.track, abort.signal)
      .then((decoded) => {
        if (this.disposed || this.nextPlan !== plan || plan.cancelled) return;
        plan.abort = null;
        plan.decoded = decoded;
        this.scheduleNextIfReady();
      })
      .catch((error: unknown) => {
        if (this.disposed || this.nextPlan !== plan || plan.cancelled) return;
        if (
          isAbortError(error) ||
          error instanceof ContextMismatchError ||
          error instanceof PrefetchBudgetError
        ) {
          return;
        }
        plan.abort = null;
        plan.error = errorMessage(error, 'Could not decode the next track.');
      });
  }

  private async decodeNextOnContext(ctx: AudioContext, track: Track, signal: AbortSignal): Promise<DecodedTrack> {
    const bytes = await this.fetchTrackBytes(track, signal);
    const flacInfo = parseFlacStreamInfo(new Uint8Array(bytes));
    if (this.losslessAudio) {
      if (flacInfo) {
        if (flacInfo.sampleRate !== ctx.sampleRate) throw new ContextMismatchError();
      } else if (!isValidSampleRate(track.sampleRate)) {
        // Preserve the existing default-context behavior for unknown-rate non-FLAC audio, but
        // never silently resample it on an explicit-rate context.
        if (!this.ctxUsesDefaultRate) throw new ContextMismatchError();
      } else if (track.sampleRate !== ctx.sampleRate) {
        throw new ContextMismatchError();
      }
    }
    if (!this.canAffordDecodedPrefetch(track, flacInfo)) {
      throw new PrefetchBudgetError();
    }
    return this.decodeBytes(ctx, bytes);
  }

  private canAffordDecodedPrefetch(track: Track, flacInfo: FlacStreamInfo | null): boolean {
    const active = this.active;
    if (!active?.decoded) return false;
    const activeBytes =
      active.decoded.buffer.length *
      active.decoded.buffer.numberOfChannels *
      PCM_FLOAT_BYTES_PER_SAMPLE;
    const maxOutput = this.ctx ? destinationMaxChannels(this.ctx) : SEAMLESS_TARGET_CHANNELS;
    return shouldPrefetchNext(
      activeBytes,
      this.estimateDecodedMemory(track, flacInfo, maxOutput),
      this.memoryLimitBytes
    );
  }

  private estimateDecodedMemory(
    track: Track,
    flacInfo: FlacStreamInfo | null,
    maxOutputChannels = SEAMLESS_TARGET_CHANNELS
  ): number {
    const sourceChannels = flacInfo?.channels ?? SEAMLESS_TARGET_CHANNELS;
    const sampleRate = this.losslessAudio
      ? flacInfo?.sampleRate ??
        (isValidSampleRate(track.sampleRate) ? track.sampleRate : SEAMLESS_TARGET_SAMPLE_RATE)
      : SEAMLESS_TARGET_SAMPLE_RATE;
    let durationMs = track.durationMs;
    if (
      (!Number.isFinite(durationMs) || durationMs <= 0) &&
      flacInfo &&
      flacInfo.sampleRate > 0 &&
      flacInfo.totalSamples > 0
    ) {
      durationMs = (flacInfo.totalSamples / flacInfo.sampleRate) * 1000;
    }
    const sourceBytes = estimatePcmBytes(durationMs, sampleRate, sourceChannels);
    const needsDownmixCopy =
      sourceChannels > SEAMLESS_TARGET_CHANNELS &&
      (!this.losslessAudio || shouldDownmixToStereo(sourceChannels, maxOutputChannels));
    if (!needsDownmixCopy) return sourceBytes;
    return sourceBytes + estimatePcmBytes(durationMs, sampleRate, SEAMLESS_TARGET_CHANNELS);
  }

  private canPrefetchOnCurrentContext(track: Track): boolean {
    if (!this.losslessAudio) return true;
    const ctx = this.ctx;
    if (!ctx) return false;
    if (!isValidSampleRate(track.sampleRate)) {
      // Missing metadata is common for local files. Let decodeNextOnContext inspect the actual
      // FLAC STREAMINFO (or reject non-FLAC unknown-rate audio) instead of skipping prefetch,
      // which would leave a gap at every medley boundary.
      return true;
    }
    return track.sampleRate === ctx.sampleRate;
  }

  private canAffordPrefetch(track: Track): boolean {
    const active = this.active;
    if (!active) return false;
    const activeBytes = active.decoded
      ? active.decoded.buffer.length * active.decoded.buffer.numberOfChannels * PCM_FLOAT_BYTES_PER_SAMPLE
      : this.estimateTrackMemory(active.track);
    const nextBytes = this.estimateTrackMemory(track);
    return shouldPrefetchNext(activeBytes, nextBytes, this.memoryLimitBytes);
  }

  private estimateTrackMemory(track: Track): number {
    if (this.losslessAudio) {
      return estimateTrackPcmBytes(track, SEAMLESS_TARGET_SAMPLE_RATE);
    }
    return estimatePcmBytes(track.durationMs, SEAMLESS_TARGET_SAMPLE_RATE, SEAMLESS_TARGET_CHANNELS);
  }

  // -------------------------------------------------------------------------
  // Scheduling and position
  // -------------------------------------------------------------------------

  private createScheduled(
    entry: QueueEntry,
    decoded: DecodedTrack,
    positionMs: number,
    when: number
  ): ScheduledTrack | null {
    const ctx = this.ctx;
    const bus = this.chain?.input;
    if (!ctx || !bus) return null;
    const requestedSec = Math.max(0, positionMs / 1000);
    let sourceOffset: number;
    if (requestedSec <= decoded.offsetSec) {
      sourceOffset = decoded.offsetSec;
    } else if (requestedSec >= decoded.endSec) {
      const fallbackWindow = Math.min(0.05, decoded.keptDurationSec);
      sourceOffset = Math.max(decoded.offsetSec, decoded.endSec - fallbackWindow);
    } else {
      sourceOffset = requestedSec;
    }
    const remaining = decoded.endSec - sourceOffset;
    if (remaining <= 0) return null;
    const node = ctx.createBufferSource();
    node.buffer = decoded.buffer;
    node.playbackRate.value = this.playbackRate;
    node.connect(bus);
    const scheduled: ScheduledTrack = {
      entry,
      decoded,
      node,
      when,
      endWhen: when + remaining / this.playbackRate,
      timelineStartMs: sourceOffset * 1000,
      durationMs: decoded.sourceDurationSec * 1000,
      cancelled: false
    };
    node.onended = () => this.handleNodeEnded(scheduled);
    node.start(when, sourceOffset, remaining);
    return scheduled;
  }

  private scheduleActiveFromPosition(positionMs: number): void {
    const ctx = this.ctx;
    const active = this.active;
    if (!ctx || !active?.decoded) return;
    if (active.scheduled) {
      this.cancelScheduled(active.scheduled);
      active.scheduled = null;
    }
    this.shouldResumeWithPlaybackHint(ctx);
    this.applyOutputChannelLayout(ctx, active.decoded.buffer);
    const when = ctx.currentTime + START_LEAD_SEC;
    const scheduled = this.createScheduled(active.entry, active.decoded, positionMs, when);
    if (!scheduled) {
      active.pendingPositionMs = active.decoded.sourceDurationSec * 1000;
      this.callbacks.onPlaybackError(active.entry, active.track, 'This track contains no playable audio.');
      return;
    }
    active.scheduled = scheduled;
    active.pendingPositionMs = scheduled.timelineStartMs;
    this.callbacks.onDuration(Math.round(scheduled.durationMs));
    this.callbacks.onStarted(active.entry);
    this.startTicker();
    this.emitPosition();
    this.maybeStartNextDecode();
    this.scheduleNextIfReady();
  }

  private scheduleNextIfReady(): void {
    const ctx = this.ctx;
    const active = this.active;
    const plan = this.nextPlan;
    if (!ctx || !active?.scheduled || !plan || plan.cancelled || plan.scheduled || !plan.decoded) return;
    if (this.stopAtTrackEnd) return;
    if (
      this.losslessAudio &&
      active.decoded &&
      this.outputChannelTarget(plan.decoded.buffer) !== this.outputChannelTarget(active.decoded.buffer)
    ) {
      // Mono and stereo share the standard stereo destination and can be scheduled back-to-back;
      // only a genuinely different multichannel layout must stop at the boundary so the
      // destination layout is applied when the next track begins.
      return;
    }
    const when = active.scheduled.endWhen;
    const scheduled = this.createScheduled(plan.entry, plan.decoded, 0, when);
    if (!scheduled) {
      plan.error = 'The next track contains no audible audio.';
      return;
    }
    plan.scheduled = scheduled;
  }

  private handleNodeEnded(scheduled: ScheduledTrack): void {
    if (scheduled.cancelled) return;
    const active = this.active;
    if (!active || active.scheduled !== scheduled) return;
    const fromEntry = active.entry;
    const plan = this.nextPlan;
    if (plan && !plan.cancelled && plan.scheduled && plan.decoded) {
      this.nextPlan = null;
      const nextScheduled = plan.scheduled;
      const nextDecoded = plan.decoded;
      active.scheduled = null;
      const promoted: ActiveState = {
        entry: plan.entry,
        track: plan.track,
        token: active.token,
        decoded: nextDecoded,
        scheduled: nextScheduled,
        pendingPositionMs: nextScheduled.timelineStartMs,
        abort: null
      };
      this.active = promoted;
      // Keep chain source-channel state in sync when a mono/stereo sibling was pre-scheduled.
      const ctx = this.ctx;
      if (ctx) this.applyOutputChannelLayout(ctx, nextDecoded.buffer);
      this.callbacks.onDuration(Math.round(nextScheduled.durationMs));
      this.callbacks.onStarted(promoted.entry);
      this.startTicker();
      this.callbacks.onBoundary(fromEntry, promoted.entry);
      return;
    }
    this.cancelNextPlan();
    this.active = null;
    this.stopTicker();
    this.callbacks.onEnded();
  }

  private cancelScheduled(scheduled: ScheduledTrack): void {
    scheduled.cancelled = true;
    scheduled.node.onended = null;
    try {
      scheduled.node.stop();
    } catch {
      // node may not have started yet
    }
    try {
      scheduled.node.disconnect();
    } catch {
      // ignore
    }
  }

  private cancelNextPlan(): void {
    const plan = this.nextPlan;
    if (!plan) return;
    plan.cancelled = true;
    if (plan.abort) plan.abort.abort();
    if (plan.scheduled) this.cancelScheduled(plan.scheduled);
    this.nextPlan = null;
  }

  private currentPositionMs(rate = this.playbackRate): number {
    const active = this.active;
    if (!active) return 0;
    if (!active.scheduled || !this.ctx) return active.pendingPositionMs;
    const elapsed = Math.max(0, this.ctx.currentTime - active.scheduled.when);
    const position = active.scheduled.timelineStartMs + elapsed * 1000 * rate;
    return Math.max(0, Math.min(active.scheduled.durationMs, position));
  }

  private activeDurationMs(): number {
    const active = this.active;
    if (!active) return 0;
    if (active.decoded) return Math.round(active.decoded.sourceDurationSec * 1000);
    return Math.max(0, Math.round(active.track.durationMs));
  }

  private startTicker(): void {
    if (this.tickerId !== null) return;
    this.tickerId = globalThis.setInterval(() => this.emitPosition(), TICK_MS);
  }

  private stopTicker(): void {
    if (this.tickerId === null) return;
    globalThis.clearInterval(this.tickerId);
    this.tickerId = null;
  }

  private emitPosition(): void {
    if (this.fallbackEntry) return;
    const active = this.active;
    if (!active) return;
    this.maybeStartNextDecode();
    this.callbacks.onPosition(Math.round(this.currentPositionMs()), this.activeDurationMs());
  }

  // -------------------------------------------------------------------------
  // Streaming fallback for over-budget tracks
  // -------------------------------------------------------------------------

  private startFallback(
    entry: QueueEntry,
    track: Track,
    positionMs: number,
    resolvedRate?: number | null
  ): void {
    this.teardownContext();
    this.fallbackEntry = entry;
    this.fallbackTrack = track;
    this.fallbackPendingPositionMs = positionMs;
    const token = ++this.fallbackToken;

    if (!this.losslessAudio) {
      this.fallbackAbort = null;
      this.startFallbackDelegate(entry, track, SEAMLESS_TARGET_SAMPLE_RATE, token);
      return;
    }

    if (resolvedRate !== undefined) {
      this.fallbackAbort = null;
      this.startFallbackDelegate(entry, track, resolvedRate, token);
      return;
    }

    const abort = new AbortController();
    this.fallbackAbort = abort;
    void this.resolveFallbackRate(track, abort.signal)
      .then((rate) => {
        if (this.disposed || this.fallbackToken !== token || this.fallbackEntry !== entry) return;
        this.fallbackAbort = null;
        this.startFallbackDelegate(entry, track, rate, token);
      })
      .catch((error: unknown) => {
        if (this.disposed || this.fallbackToken !== token || this.fallbackEntry !== entry) return;
        if (isAbortError(error)) return;
        this.disposeFallback();
        this.callbacks.onPlaybackError(entry, track, this.playbackErrorMessage(track, error));
      });
  }

  private async resolveFallbackRate(track: Track, signal: AbortSignal): Promise<number | null> {
    const flacInfo = await this.sniffFlacInfo(track, signal);
    return resolvePlaybackSampleRate(flacInfo, track.sampleRate);
  }

  private async sniffFlacInfo(track: Track, signal: AbortSignal): Promise<FlacStreamInfo | null> {
    try {
      const response = await this.fetchAudioFn(audioSrcFor(track.id), {
        headers: { Range: `bytes=0-${RANGE_SNIFF_BYTES - 1}` },
        signal
      });
      if (!response.ok || response.status !== 206) {
        await cancelResponseBody(response);
        return null;
      }
      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_SNIFF_RESPONSE_BYTES) {
        await cancelResponseBody(response);
        return null;
      }
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > MAX_SNIFF_RESPONSE_BYTES) return null;
      return parseFlacStreamInfo(new Uint8Array(bytes));
    } catch (error) {
      if (isAbortError(error)) throw error;
      return null;
    }
  }

  private startFallbackDelegate(
    entry: QueueEntry,
    track: Track,
    rate: number | null,
    token: number
  ): void {
    if (this.disposed || this.fallbackToken !== token || this.fallbackEntry !== entry) return;
    const delegate = new StreamingAudioEngine(this.fallbackCallbacks(entry, track), {
      createAudio: this.createAudioFn,
      createContext: () => this.createFallbackContext(rate)
    });
    this.fallback = delegate;
    delegate.setVolume(this.volume, this.muted);
    delegate.setAudioChain(this.equalizerPreset, this.normalizeVolume);
    delegate.setPlaybackRate(this.playbackRate);
    delegate.setStopAtTrackEnd(this.stopAtTrackEnd);
    delegate.start(entry, track, this.fallbackPendingPositionMs);
    if (!this.playRequested) delegate.pause();
  }

  private fallbackCallbacks(entry: QueueEntry, track: Track): StreamingEngineCallbacks {
    return {
      onPosition: (positionMs, durationMs) => {
        if (this.fallbackEntry?.uid === entry.uid) this.callbacks.onPosition(positionMs, durationMs);
      },
      onDuration: (durationMs) => {
        if (this.fallbackEntry?.uid === entry.uid) this.callbacks.onDuration(durationMs);
      },
      onStarted: (startedEntry) => {
        if (this.fallbackEntry?.uid === startedEntry.uid) this.callbacks.onStarted(startedEntry);
      },
      onBoundary: (from, to) => this.callbacks.onBoundary(from, to),
      onEnded: () => this.handleFallbackEnded(entry),
      onPlaybackError: (failedEntry, failedTrack, message) =>
        this.handleFallbackError(entry, failedEntry, failedTrack, message)
    };
  }

  private handleFallbackEnded(entry: QueueEntry): void {
    if (this.fallbackEntry?.uid !== entry.uid) return;
    this.disposeFallback();
    this.stopTicker();
    this.callbacks.onEnded();
  }

  private handleFallbackError(entry: QueueEntry, failedEntry: QueueEntry, failedTrack: Track, message: string): void {
    if (this.fallbackEntry?.uid !== entry.uid) return;
    this.disposeFallback();
    this.stopTicker();
    this.callbacks.onPlaybackError(failedEntry, failedTrack, message);
  }

  private disposeFallback(): void {
    this.fallbackToken += 1;
    const abort = this.fallbackAbort;
    this.fallbackAbort = null;
    if (abort && !abort.signal.aborted) abort.abort();
    const delegate = this.fallback;
    this.fallback = null;
    this.fallbackEntry = null;
    this.fallbackTrack = null;
    this.fallbackPendingPositionMs = 0;
    if (delegate) {
      try {
        delegate.dispose();
      } catch {
        // ignore
      }
    }
  }

  private playbackErrorMessage(track: Track, error: unknown): string {
    const raw = errorMessage(error, '');
    const detail = !track.path
      ? track.cloud
        ? 'This track has no audio in the cloud archive yet. Request it from the cloud archive or attach a file.'
        : 'This song is metadata-only right now. Add audio from a file, the cloud archive, or Telegram.'
      : /decode|encoding|unsupported|audible|empty/i.test(raw)
        ? 'The file may be missing, damaged or in a format this system can’t play.'
        : 'The file may have moved or become unavailable.';
    return `Couldn’t play “${track.title}”. ${detail}`;
  }
}
