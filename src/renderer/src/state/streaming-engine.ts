import { isCloudRedirectStream, resolveAudioUrl, resolveAudioUrlSync } from '../../../web/media-resolver';
import type { EqualizerPreset, QueueEntry, Track } from '../../../shared/types';
import {
  FLAC_STREAMINFO_HEADER_BYTES,
  isValidSampleRate,
  parseFlacStreamInfo,
  resolvePlaybackSampleRate
} from '../../../shared/seamless-audio';
import type { FlacStreamInfo } from '../../../shared/seamless-audio';
import { createAudioChain } from './audio-chain';
import type { AudioChain } from './audio-chain';
import type { SeamlessEngineCallbacks } from './seamless-engine';

/**
 * Progressive streaming engine for cloud tracks on Linux.
 * Uses two HTMLAudioElements (active + preloaded next) routed once through
 * MediaElementAudioSourceNodes into the shared Web Audio output chain so
 * volume, EQ and normalize match the seamless local engine. Playback is driven
 * entirely by media events — there is no idle ticker — and the AudioContext is
 * suspended whenever nothing is playing to keep CPU/battery usage low.
 */

export interface StreamingEngineCallbacks extends SeamlessEngineCallbacks {
  onBufferingChange?(buffering: boolean): void;
}

export interface StreamingEngineOptions {
  createAudio?: () => HTMLAudioElement;
  /** Creates an AudioContext for the requested sample rate, or no args for the system default. */
  createContext?: (sampleRate?: number | null) => AudioContext;
  /** Fetch implementation used for FLAC header range sniffing (injectable for tests). */
  fetchAudio?: typeof fetch;
  /**
   * When true (player sets this from the "Lossless audio quality" setting), FLAC streams use a
   * context at their native sample rate. Defaults to false so callers that don't configure it
   * keep the original default-rate behavior.
   */
  losslessAudio?: boolean;
  /** Upper bound for a FLAC header sniff request before falling back (default 2500 ms). */
  sniffTimeoutMs?: number;
}

interface HandleListener {
  type: string;
  listener: EventListener;
}

interface AudioHandle {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  listeners: HandleListener[];
  entry: QueueEntry | null;
  track: Track | null;
  pendingSeekMs: number | null;
  errorReported: boolean;
  /** Generation counter for play() attempts; stale promise rejections must be ignored. */
  playToken: number;
}

const DEFAULT_VOLUME = 0.8;
const RANGE_SNIFF_BYTES = 64;
const SNIFF_TIMEOUT_MS = 2_500;

function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0.5, Math.min(2, value));
}

function clampVolume(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : DEFAULT_VOLUME));
}

function streamUrl(trackId: string, track?: Track | null): string {
  return resolveAudioUrlSync(trackId, track) ?? '';
}

function nextPlanKey(entry: QueueEntry): string {
  return `${entry.uid}|${entry.trackId}`;
}

function rateCacheKey(track: Track): string {
  return `${track.id}|${track.updatedAt ?? 0}|${track.cloud?.updatedAt ?? 0}`;
}

function looksLikeFlac(track: Track): boolean {
  if (track.format && /flac/i.test(track.format)) return true;
  if (track.path && /\.flac(?:$|[?#])/i.test(track.path)) return true;
  return Boolean(track.cloud?.contentType && /flac/i.test(track.cloud.contentType));
}

/** Formats that are definitely not FLAC, so an unknown-rate track of this type needs no sniff. */
function isKnownNonFlac(track: Track): boolean {
  const hints = [track.format, track.path, track.cloud?.contentType ?? ''];
  for (const hint of hints) {
    if (!hint) continue;
    const lower = hint.toLowerCase();
    if (/flac/.test(lower)) return false;
    if (/(mp3|mpeg|m4a|mp4|aac|ogg|oga|opus|wav|webm|matroska)/.test(lower)) return true;
  }
  return false;
}

async function readResponsePrefix(response: Response, maxBytes: number): Promise<Uint8Array> {
  const body = response.body as (ReadableStream<Uint8Array> & { getReader?: () => ReadableStreamDefaultReader<Uint8Array> }) | null;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const remaining = maxBytes - total;
        const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(chunk);
        total += chunk.byteLength;
        if (chunk.byteLength < value.byteLength) break;
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer, 0, Math.min(buffer.byteLength, maxBytes));
}

async function cancelSniffBody(response: Response): Promise<void> {
  try {
    const body = response.body as (ReadableStream<Uint8Array> & { cancel?: () => Promise<void> }) | null;
    if (body && typeof body.cancel === 'function') await body.cancel();
  } catch {
    // Best-effort cleanup of an ignored range response.
  }
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

function defaultCreateAudio(): HTMLAudioElement {
  return new Audio();
}

function defaultCreateContext(sampleRate?: number | null): AudioContext {
  const AudioCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtor) throw new Error('Web Audio is unavailable on this system.');
  if (sampleRate === null || sampleRate === undefined) return new AudioCtor();
  return new AudioCtor({ sampleRate, latencyHint: 'playback' });
}

export class StreamingAudioEngine {
  private ctx: AudioContext | null = null;
  private chain: AudioChain | null = null;
  private ctxRateKey: number | null = null;
  private handles: AudioHandle[] = [];
  private activeHandle: AudioHandle | null = null;
  private nextHandle: AudioHandle | null = null;
  private nextKey: string | null = null;
  private volume = DEFAULT_VOLUME;
  private muted = false;
  private equalizerPreset: EqualizerPreset = 'flat';
  private normalizeVolume = false;
  private playbackRate = 1;
  private stopAtTrackEnd = false;
  private playRequested = false;
  private buffering = false;
  private disposed = false;
  private losslessAudio = false;
  private rateCache = new Map<string, number | null>();
  private rateSniffs = new Map<string, Promise<number | null>>();
  private pendingStart: {
    entry: QueueEntry;
    track: Track;
    positionMs: number;
    token: number;
    abort: AbortController;
  } | null = null;
  private startToken = 0;
  private readonly sniffTimeoutMs: number;
  private readonly audioFactory: () => HTMLAudioElement;
  private readonly contextFactory: (sampleRate?: number | null) => AudioContext;
  private readonly fetchAudio: typeof fetch;

  constructor(
    private readonly callbacks: StreamingEngineCallbacks,
    options: StreamingEngineOptions = {}
  ) {
    this.audioFactory = options.createAudio ?? defaultCreateAudio;
    this.contextFactory = options.createContext ?? defaultCreateContext;
    this.fetchAudio =
      options.fetchAudio ??
      ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    this.losslessAudio = options.losslessAudio ?? false;
    this.sniffTimeoutMs = options.sniffTimeoutMs ?? SNIFF_TIMEOUT_MS;
  }

  get activeUid(): string | null {
    return this.activeHandle?.entry?.uid ?? this.pendingStart?.entry.uid ?? null;
  }

  get isPlaying(): boolean {
    return this.playRequested && !this.pendingStart && this.ctx?.state === 'running';
  }

  /** Best available live position for a clean pipeline restart (e.g. lossless toggle). */
  getPositionMs(): number {
    if (this.pendingStart) return Math.max(0, Math.round(this.pendingStart.positionMs));
    const handle = this.activeHandle;
    if (!handle) return 0;
    if (handle.audio.readyState >= 1) {
      return Math.max(0, Math.round(handle.audio.currentTime * 1000));
    }
    return Math.max(0, Math.round(handle.pendingSeekMs ?? 0));
  }

  /** Enables native-rate FLAC streaming for subsequent starts; restart active playback to apply. */
  setLosslessAudio(lossless: boolean): void {
    if (this.losslessAudio === lossless) return;
    this.losslessAudio = lossless;
    this.clearNext();
  }

  setVolume(volume: number, muted: boolean): void {
    if (this.disposed) return;
    this.volume = clampVolume(volume);
    this.muted = muted;
    if (this.chain) this.chain.setVolume(this.volume, this.muted);
    // Elements bypassing Web Audio (cross-origin S3 cloud streams) use native element volume.
    for (const handle of this.handles) {
      if (!handle.source) {
        try {
          handle.audio.volume = this.muted ? 0 : this.volume;
          handle.audio.muted = this.muted;
        } catch {
          // ignore
        }
      }
    }
  }

  setAudioChain(equalizerPreset: EqualizerPreset, normalizeVolume: boolean): void {
    if (this.disposed) return;
    if (this.equalizerPreset === equalizerPreset && this.normalizeVolume === normalizeVolume) return;
    this.equalizerPreset = equalizerPreset;
    this.normalizeVolume = normalizeVolume;
    if (this.chain) this.chain.setAudioChain(this.equalizerPreset, this.normalizeVolume);
  }

  setStopAtTrackEnd(stop: boolean): void {
    if (this.disposed) return;
    this.stopAtTrackEnd = stop;
  }

  setPlaybackRate(rawSpeed: number): void {
    if (this.disposed) return;
    const speed = clampSpeed(rawSpeed);
    if (speed === this.playbackRate) return;
    this.playbackRate = speed;
    for (const handle of this.handles) {
      if (!handle.entry) continue;
      try {
        handle.audio.playbackRate = speed;
      } catch {
        // ignore
      }
    }
  }

  start(entry: QueueEntry, track: Track, positionMs: number): void {
    if (this.disposed) return;
    this.clearPendingStart();
    const safePositionMs = Math.max(0, Number.isFinite(positionMs) ? positionMs : 0);
    const immediateRate = this.cachedOrStaticRate(track);
    if (immediateRate === undefined) {
      this.beginPendingStart(entry, track, safePositionMs);
      return;
    }
    this.startResolved(entry, track, safePositionMs, immediateRate);
  }

  private beginPendingStart(entry: QueueEntry, track: Track, positionMs: number): void {
    this.clearActive();
    this.clearNext();
    this.suspendContextQuietly();
    this.playRequested = true;
    this.setBuffering(false);
    const token = ++this.startToken;
    const abort = new AbortController();
    this.pendingStart = { entry, track, positionMs, token, abort };
    void this.sniffTrackRate(track, abort.signal).then((rate) => {
      if (this.disposed || !this.pendingStart || this.pendingStart.token !== token) return;
      const pending = this.pendingStart;
      this.pendingStart = null;
      if (!this.playRequested) return;
      this.startResolved(pending.entry, pending.track, pending.positionMs, rate, true);
    });
  }

  private startResolved(
    entry: QueueEntry,
    track: Track,
    positionMs: number,
    rate: number | null,
    preserveNextPreload = false
  ): void {
    this.playRequested = true;
    const ctx = this.ensureContext(rate);
    if (!ctx) {
      this.clearNext();
      this.clearActive();
      this.playRequested = false;
      this.setBuffering(false);
      this.callbacks.onPlaybackError(entry, track, 'Web Audio is unavailable on this system.');
      return;
    }
    // A pending async start must not discard a preload the player scheduled while the sniff was
    // in flight (including repeat-one); synchronous starts still consume a matching preload.
    const preloaded = preserveNextPreload ? null : this.takeMatchingPreload(entry, track);
    if (!preloaded && !preserveNextPreload) this.clearNext();
    this.clearActive();
    const handle = preloaded ?? this.acquireHandle();
    if (!handle) {
      this.playRequested = false;
      this.setBuffering(false);
      this.callbacks.onPlaybackError(entry, track, 'Audio playback could not be initialized.');
      return;
    }
    this.attachListeners(handle);
    const directCloudBypass = isCloudRedirectStream(track);
    if (!directCloudBypass) {
      if (!this.ensureHandleSource(handle)) {
        this.playRequested = false;
        this.resetHandle(handle);
        this.setBuffering(false);
        this.callbacks.onPlaybackError(entry, track, 'Audio playback could not be initialized.');
        return;
      }
      this.resumeContextQuietly();
    }
    handle.entry = entry;
    handle.track = track;
    handle.pendingSeekMs = positionMs;
    handle.errorReported = false;
    this.activeHandle = handle;
    this.setBuffering(false);
    const audio = handle.audio;
    const applyVolume = () => {
      audio.volume = this.muted ? 0 : this.volume;
      audio.muted = this.muted;
    };
    if (directCloudBypass) {
      try {
        audio.removeAttribute('crossorigin');
      } catch {
        // ignore
      }
      applyVolume();
    }
    const startWithUrl = (src: string) => {
      if (this.disposed || this.activeHandle !== handle || handle.entry?.uid !== entry.uid) return;
      try {
        audio.preload = 'auto';
        audio.playbackRate = this.playbackRate;
        if (!preloaded || audio.src !== src) {
          audio.src = src;
          audio.load();
        }
      } catch (error) {
        this.reportPlaybackError(handle, error);
        return;
      }
      if (audio.readyState >= 1) {
        this.applyPendingSeek(handle);
      }
      this.emitDuration(handle);
      this.callbacks.onStarted(entry);
      this.emitPosition(handle);
      this.playHandle(handle);
    };
    if (preloaded && audio.src) {
      startWithUrl(audio.src);
      return;
    }
    void resolveAudioUrl(track.id, track)
      .then((resolved) => {
        if (!resolved) {
          this.reportPlaybackError(handle, new Error('Audio is not available for this track.'));
          return;
        }
        if (resolved.isCrossOriginStream) {
          try {
            audio.removeAttribute('crossorigin');
          } catch {
            // ignore
          }
          applyVolume();
        }
        startWithUrl(resolved.url);
      })
      .catch((error) => {
        this.reportPlaybackError(handle, error);
      });
  }

  private clearPendingStart(): void {
    const pending = this.pendingStart;
    this.pendingStart = null;
    this.startToken += 1;
    if (pending && !pending.abort.signal.aborted) pending.abort.abort();
  }

  private cachedOrStaticRate(track: Track): number | null | undefined {
    if (!this.losslessAudio) return null;
    const key = rateCacheKey(track);
    if (this.rateCache.has(key)) return this.rateCache.get(key) ?? null;
    if (looksLikeFlac(track)) return undefined;
    if (!isValidSampleRate(track.sampleRate) && !isKnownNonFlac(track)) return undefined;
    return isValidSampleRate(track.sampleRate) ? track.sampleRate : null;
  }

  private sniffTrackRate(track: Track, signal?: AbortSignal): Promise<number | null> {
    const key = rateCacheKey(track);
    if (this.rateCache.has(key)) return Promise.resolve(this.rateCache.get(key) ?? null);
    const inFlight = this.rateSniffs.get(key);
    if (inFlight) return inFlight;
    const promise = this.fetchFlacStreamInfo(track, signal).then(
      (info) => {
        const rate = resolvePlaybackSampleRate(info, track.sampleRate);
        this.rateCache.set(key, rate);
        this.rateSniffs.delete(key);
        return rate;
      },
      () => {
        // Transport errors/timeouts are not cached so a later start can retry the sniff.
        this.rateSniffs.delete(key);
        return resolvePlaybackSampleRate(null, track.sampleRate);
      }
    );
    this.rateSniffs.set(key, promise);
    return promise;
  }

  private async fetchFlacStreamInfo(track: Track, signal?: AbortSignal): Promise<FlacStreamInfo | null> {
    const controller = new AbortController();
    const onExternalAbort = (): void => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), this.sniffTimeoutMs);
    try {
      const { isCloudRedirectStream } = await import('../../../web/media-resolver');
      if (isCloudRedirectStream(track)) return null;
      const response = await this.fetchAudio(streamUrl(track.id, track), {
        headers: { Range: `bytes=0-${RANGE_SNIFF_BYTES - 1}` },
        signal: controller.signal
      });
      if (!response.ok) {
        await cancelSniffBody(response);
        throw new Error(`FLAC header sniff failed (${response.status}).`);
      }
      const bytes = await readResponsePrefix(response, RANGE_SNIFF_BYTES);
      if (bytes.byteLength < FLAC_STREAMINFO_HEADER_BYTES) {
        throw new Error('FLAC header sniff returned too few bytes.');
      }
      return parseFlacStreamInfo(bytes);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  resume(): void {
    if (this.disposed) return;
    if (this.pendingStart) {
      this.playRequested = true;
      return;
    }
    const ctx = this.ensureContext(this.ctxRateKey);
    if (!ctx) return;
    this.playRequested = true;
    this.resumeContextQuietly();
    const handle = this.activeHandle;
    if (!handle) return;
    if (handle.audio.readyState >= 1 && handle.pendingSeekMs !== null) {
      this.applyPendingSeek(handle);
    }
    if (!handle.audio.paused) return;
    this.playHandle(handle);
  }

  pause(): void {
    if (this.disposed) return;
    this.playRequested = false;
    const handle = this.activeHandle;
    if (handle) {
      try {
        handle.audio.pause();
      } catch {
        // ignore
      }
      const positionMs =
        handle.audio.readyState >= 1
          ? Math.round(handle.audio.currentTime * 1000)
          : Math.round(handle.pendingSeekMs ?? 0);
      this.callbacks.onPosition(Math.max(0, positionMs), this.durationMs(handle));
    }
    this.clearNext();
    this.setBuffering(false);
    this.suspendContextQuietly();
  }

  stop(): void {
    if (this.disposed) return;
    this.clearPendingStart();
    this.playRequested = false;
    this.clearActive();
    this.clearNext();
    this.setBuffering(false);
    this.suspendContextQuietly();
  }

  seek(positionMs: number): void {
    if (this.disposed) return;
    const target = Math.max(0, Number.isFinite(positionMs) ? positionMs : 0);
    if (this.pendingStart) {
      this.pendingStart.positionMs = target;
      const duration = Math.max(0, Math.round(this.pendingStart.track.durationMs || 0));
      this.callbacks.onPosition(Math.round(duration > 0 ? Math.min(target, duration) : target), duration);
      return;
    }
    const handle = this.activeHandle;
    if (!handle) return;
    const durationMs = this.durationMs(handle);
    const clamped = durationMs > 0 ? Math.min(target, durationMs) : target;
    if (handle.audio.readyState >= 1) {
      handle.pendingSeekMs = null;
      try {
        handle.audio.currentTime = clamped / 1000;
      } catch {
        handle.pendingSeekMs = clamped;
      }
    } else {
      handle.pendingSeekMs = clamped;
    }
    this.callbacks.onPosition(Math.round(clamped), durationMs);
  }

  setNext(entry: QueueEntry | null, track?: Track | null): void {
    if (this.disposed) return;
    if (!entry || !track) {
      this.clearNext();
      return;
    }
    const key = nextPlanKey(entry);
    if (this.nextHandle && this.nextKey === key) return;
    this.clearNext();
    if (this.losslessAudio) {
      const desired = this.cachedOrStaticRate(track);
      if (desired !== undefined) {
        if (this.ctx && desired !== this.ctxRateKey) return;
      } else {
        void this.sniffTrackRate(track);
      }
    }
    // Preloading deliberately does not create or resume an AudioContext: the element
    // buffers in the background and its MediaElementSource is attached only on start/promotion.
    const handle = this.acquireHandle();
    if (!handle) return;
    this.attachListeners(handle);
    handle.entry = entry;
    handle.track = track;
    handle.pendingSeekMs = null;
    handle.errorReported = false;
    this.nextHandle = handle;
    this.nextKey = key;
    try {
      const nextUrl = streamUrl(track.id, track);
      if (!nextUrl) return;
      handle.audio.preload = 'auto';
      handle.audio.playbackRate = this.playbackRate;
      if (isCloudRedirectStream(track)) {
        try {
          handle.audio.removeAttribute('crossorigin');
        } catch {
          // ignore
        }
      }
      handle.audio.src = nextUrl;
      handle.audio.load();
    } catch {
      this.clearNext();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearPendingStart();
    this.playRequested = false;
    this.buffering = false;
    this.activeHandle = null;
    this.nextHandle = null;
    this.nextKey = null;
    for (const handle of this.handles) {
      this.resetHandle(handle);
      if (handle.source) {
        try {
          handle.source.disconnect();
        } catch {
          // ignore
        }
        handle.source = null;
      }
    }
    this.handles = [];
    const chain = this.chain;
    this.chain = null;
    if (chain) {
      try {
        chain.dispose();
      } catch {
        // ignore
      }
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.ctxRateKey = null;
    if (ctx) {
      try {
        const result = ctx.close();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => undefined);
        }
      } catch {
        // ignore
      }
    }
  }

  private ensureContext(rate: number | null = null): AudioContext | null {
    const requested = this.losslessAudio ? rate : null;
    if (this.ctx && this.ctxRateKey === requested) return this.ctx;
    if (this.ctx) this.resetContextForRateChange();
    let ctx: AudioContext;
    let actualKey: number | null = requested;
    try {
      ctx = requested === null ? this.contextFactory() : this.contextFactory(requested);
    } catch {
      if (requested !== null) {
        try {
          ctx = this.contextFactory();
          actualKey = null;
        } catch {
          this.ctx = null;
          this.chain = null;
          this.ctxRateKey = null;
          return null;
        }
      } else {
        this.ctx = null;
        this.chain = null;
        this.ctxRateKey = null;
        return null;
      }
    }
    let chain: AudioChain;
    try {
      chain = createAudioChain(ctx);
    } catch {
      try {
        const result = ctx.close();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => undefined);
        }
      } catch {
        // ignore
      }
      this.ctx = null;
      this.chain = null;
      this.ctxRateKey = null;
      return null;
    }
    this.ctx = ctx;
    this.chain = chain;
    this.ctxRateKey = actualKey;
    chain.setVolume(this.volume, this.muted);
    chain.setAudioChain(this.equalizerPreset, this.normalizeVolume);
    if (!this.playRequested) this.suspendContextQuietly();
    return ctx;
  }

  private resetContextForRateChange(): void {
    this.resetAllHandles(/* preserveNextPreload= */ true);
    const chain = this.chain;
    this.chain = null;
    if (chain) {
      try {
        chain.dispose();
      } catch {
        // ignore
      }
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.ctxRateKey = null;
    if (ctx) {
      try {
        const result = ctx.close();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => undefined);
        }
      } catch {
        // ignore
      }
    }
  }

  private resetAllHandles(preserveNextPreload = false): void {
    // A preloaded next element whose MediaElementSource was never attached is independent of the
    // old AudioContext and can be reused after the rate change without reloading its media.
    const preservedNext =
      preserveNextPreload && this.nextHandle?.source === null ? this.nextHandle : null;
    const preservedKey = preservedNext ? this.nextKey : null;
    if (preservedNext) {
      this.nextHandle = null;
      this.nextKey = null;
    }
    this.clearActive();
    this.clearNext();
    for (const handle of this.handles) {
      if (handle === preservedNext) continue;
      this.resetHandle(handle);
      if (handle.source) {
        try {
          handle.source.disconnect();
        } catch {
          // ignore
        }
        handle.source = null;
      }
    }
    this.handles = preservedNext ? [preservedNext] : [];
    if (preservedNext) {
      this.nextHandle = preservedNext;
      this.nextKey = preservedKey;
    }
  }

  private acquireHandle(): AudioHandle | null {
    for (const handle of this.handles) {
      if (handle === this.activeHandle || handle === this.nextHandle) continue;
      return handle;
    }
    if (this.handles.length >= 2) return null;
    return this.createHandle();
  }

  private createHandle(): AudioHandle | null {
    let audio: HTMLAudioElement;
    try {
      audio = this.audioFactory();
    } catch {
      return null;
    }
    // Renderer is file:// and audio is served from muify://; CORS mode is required so
    // MediaElementAudioSourceNode is not tainted (tainted media outputs silence).
    try {
      audio.crossOrigin = 'anonymous';
    } catch {
      // ignore
    }
    const handle: AudioHandle = {
      audio,
      source: null,
      listeners: [],
      entry: null,
      track: null,
      pendingSeekMs: null,
      errorReported: false,
      playToken: 0
    };
    this.handles.push(handle);
    this.attachListeners(handle);
    return handle;
  }

  /** Routes the element through the shared Web Audio chain once it is actually used for playback. */
  private ensureHandleSource(handle: AudioHandle): boolean {
    if (handle.source) return true;
    const ctx = this.ctx;
    const chain = this.chain;
    if (!ctx || !chain) return false;
    try {
      const source = ctx.createMediaElementSource(handle.audio);
      source.connect(chain.input);
      handle.source = source;
      return true;
    } catch {
      return false;
    }
  }

  private attachListeners(handle: AudioHandle): void {
    if (handle.listeners.length > 0) return;
    const audio = handle.audio;
    const on = (type: string, fn: () => void): void => {
      const listener = fn as EventListener;
      audio.addEventListener(type, listener);
      handle.listeners.push({ type, listener });
    };
    on('loadedmetadata', () => this.onLoadedMetadata(handle));
    on('durationchange', () => this.onDurationChange(handle));
    on('timeupdate', () => this.onTimeUpdate(handle));
    on('waiting', () => this.onBufferingSignal(handle, true));
    on('stalled', () => this.onBufferingSignal(handle, true));
    on('canplay', () => this.onBufferingSignal(handle, false));
    on('playing', () => this.onBufferingSignal(handle, false));
    on('ended', () => this.onAudioEnded(handle));
    on('error', () => this.onAudioError(handle));
  }

  private detachListeners(handle: AudioHandle): void {
    const audio = handle.audio;
    for (const { type, listener } of handle.listeners) {
      try {
        audio.removeEventListener(type, listener);
      } catch {
        // ignore
      }
    }
    handle.listeners = [];
  }

  private takeMatchingPreload(entry: QueueEntry, track: Track): AudioHandle | null {
    const handle = this.nextHandle;
    if (!handle || !handle.entry || !handle.track) return null;
    if (handle.entry.uid !== entry.uid || handle.track.id !== track.id) return null;
    this.nextHandle = null;
    this.nextKey = null;
    return handle;
  }

  private resetHandle(handle: AudioHandle): void {
    const audio = handle.audio;
    const hadSource = Boolean(handle.entry) || Boolean(audio.src);
    handle.playToken += 1;
    this.detachListeners(handle);
    try {
      audio.pause();
    } catch {
      // ignore
    }
    if (hadSource) {
      try {
        audio.removeAttribute('src');
      } catch {
        try {
          audio.src = '';
        } catch {
          // ignore
        }
      }
      try {
        audio.load();
      } catch {
        // ignore
      }
    }
    try {
      audio.currentTime = 0;
    } catch {
      // ignore
    }
    handle.entry = null;
    handle.track = null;
    handle.pendingSeekMs = null;
    handle.errorReported = false;
  }

  private clearActive(): void {
    const handle = this.activeHandle;
    this.activeHandle = null;
    if (handle) this.resetHandle(handle);
  }

  private clearNext(): void {
    const handle = this.nextHandle;
    this.nextHandle = null;
    this.nextKey = null;
    if (handle) this.resetHandle(handle);
  }

  private onLoadedMetadata(handle: AudioHandle): void {
    if (this.disposed || this.activeHandle !== handle) return;
    this.applyPendingSeek(handle);
    this.emitDuration(handle);
    this.emitPosition(handle);
  }

  private onDurationChange(handle: AudioHandle): void {
    if (this.disposed || this.activeHandle !== handle) return;
    const applied =
      handle.pendingSeekMs !== null && handle.audio.readyState >= 1 ? this.applyPendingSeek(handle) : false;
    this.emitDuration(handle);
    if (applied) this.emitPosition(handle);
  }

  private onTimeUpdate(handle: AudioHandle): void {
    if (this.disposed || this.activeHandle !== handle) return;
    this.emitPosition(handle);
  }

  private onBufferingSignal(handle: AudioHandle, buffering: boolean): void {
    if (this.disposed || this.activeHandle !== handle) return;
    this.setBuffering(buffering);
  }

  private onAudioEnded(handle: AudioHandle): void {
    if (this.disposed || this.activeHandle !== handle) return;
    const fromEntry = handle.entry;
    if (!fromEntry) return;
    const next = this.nextHandle;
    this.setBuffering(false);
    if (
      next?.entry &&
      next.track &&
      !this.stopAtTrackEnd &&
      this.canPromotePreloaded(next.track) &&
      this.ensureHandleSource(next)
    ) {
      const nextEntry = next.entry;
      this.nextHandle = null;
      this.nextKey = null;
      this.activeHandle = null;
      this.resetHandle(handle);
      this.attachListeners(next);
      this.activeHandle = next;
      next.pendingSeekMs = null;
      next.errorReported = false;
      this.playRequested = true;
      this.resumeContextQuietly();
      try {
        next.audio.preload = 'auto';
        next.audio.playbackRate = this.playbackRate;
      } catch {
        // ignore
      }
      this.emitDuration(next);
      this.callbacks.onStarted(nextEntry);
      this.callbacks.onBoundary(fromEntry, nextEntry);
      this.emitPosition(next);
      this.playHandle(next);
      return;
    }
    this.clearNext();
    this.activeHandle = null;
    this.resetHandle(handle);
    this.playRequested = false;
    this.suspendContextQuietly();
    this.callbacks.onEnded();
  }

  private canPromotePreloaded(track: Track): boolean {
    if (!this.losslessAudio) return true;
    const desired = this.cachedOrStaticRate(track);
    if (desired === undefined) return false;
    return desired === this.ctxRateKey;
  }

  private onAudioError(handle: AudioHandle): void {
    if (this.disposed || this.activeHandle !== handle) return;
    const mediaError = handle.audio.error as { message?: string } | null;
    const message = mediaError?.message || 'The audio could not be loaded.';
    this.reportPlaybackError(handle, new Error(message));
  }

  private playHandle(handle: AudioHandle): void {
    const token = (handle.playToken += 1);
    let result: Promise<void> | void;
    try {
      result = handle.audio.play();
    } catch (error) {
      this.reportPlaybackError(handle, error);
      return;
    }
    if (result && typeof (result as Promise<void>).then === 'function') {
      (result as Promise<void>).then(
        () => undefined,
        (error: unknown) => {
          if (this.disposed || this.activeHandle !== handle || handle.playToken !== token) return;
          if (!this.playRequested && (error as { name?: string } | null)?.name === 'AbortError') return;
          this.reportPlaybackError(handle, error);
        }
      );
    }
  }

  private reportPlaybackError(handle: AudioHandle, error: unknown): void {
    if (this.disposed || this.activeHandle !== handle || handle.errorReported) return;
    handle.errorReported = true;
    const entry = handle.entry;
    const track = handle.track;
    this.playRequested = false;
    this.setBuffering(false);
    this.clearNext();
    this.activeHandle = null;
    this.resetHandle(handle);
    this.suspendContextQuietly();
    if (entry && track) {
      this.callbacks.onPlaybackError(entry, track, this.playbackErrorMessage(track, error));
    }
  }

  private applyPendingSeek(handle: AudioHandle): boolean {
    if (handle.pendingSeekMs === null) return false;
    const pending = handle.pendingSeekMs;
    handle.pendingSeekMs = null;
    const durationMs = this.durationMs(handle);
    const clamped = durationMs > 0 ? Math.max(0, Math.min(durationMs, pending)) : Math.max(0, pending);
    try {
      handle.audio.currentTime = clamped / 1000;
    } catch {
      handle.pendingSeekMs = clamped;
      return false;
    }
    return true;
  }

  private durationMs(handle: AudioHandle): number {
    const duration = handle.audio.duration;
    if (Number.isFinite(duration) && duration > 0) return Math.round(duration * 1000);
    const trackDuration = handle.track?.durationMs ?? 0;
    return Number.isFinite(trackDuration) && trackDuration > 0 ? Math.round(trackDuration) : 0;
  }

  private emitDuration(handle: AudioHandle): void {
    this.callbacks.onDuration(this.durationMs(handle));
  }

  private emitPosition(handle: AudioHandle): void {
    const audio = handle.audio;
    const positionMs =
      audio.readyState >= 1 ? Math.round(audio.currentTime * 1000) : Math.round(handle.pendingSeekMs ?? 0);
    this.callbacks.onPosition(Math.max(0, positionMs), this.durationMs(handle));
  }

  private setBuffering(buffering: boolean): void {
    if (this.buffering === buffering) return;
    this.buffering = buffering;
    this.callbacks.onBufferingChange?.(buffering);
  }

  private resumeContextQuietly(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const result = ctx.resume();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // ignore
    }
  }

  private suspendContextQuietly(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const result = ctx.suspend();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // ignore
    }
  }

  private playbackErrorMessage(track: Track, error: unknown): string {
    const raw = errorMessage(error, '');
    const codecLike = /decode|encoding|unsupported|audible|empty|not supported|no supported source/i.test(raw);
    const detail = track.path
      ? codecLike
        ? 'The file may be missing, damaged or in a format this system can’t play.'
        : 'The file may have moved or become unavailable.'
      : codecLike
        ? 'The file may be missing, damaged or in a format this system can’t play.'
        : 'This track could not be streamed from the cloud archive. Check your connection and try again.';
    return `Couldn’t play “${track.title}”. ${detail}`;
  }
}
