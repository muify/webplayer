import {
  appendToQueue,
  clearUpcoming,
  createQueue,
  insertPlayNext,
  moveUpcoming,
  pruneQueue,
  removeUpcoming,
  snapshotOf,
  withShuffle
} from '../../../shared/queue';
import type { PersistedPlaybackState, QueueEntry, QueueSnapshot, RecentItem, RecentItemType, RepeatMode, Track } from '../../../shared/types';
import { resolveCloudRowState } from '../../../shared/cloud';
import type { CloudStatus } from '../../../shared/cloud';
import type { DownloadStatus, SmartDownloadState } from '../../../shared/downloads';

/** Reducer state + action definitions for playback (kept UI-free so it is easy to reason about). */

export interface PlayerState extends QueueSnapshot {
  volume: number;
  muted: boolean;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  error: string | null;
  recentlyPlayed: RecentItem[];
}

export interface RecentInput {
  type: RecentItemType;
  id: string;
}

export type PlaybackEngineKind = 'local' | 'stream';

export interface PlaybackCloudAvailability {
  enabled: boolean;
  hasToken: boolean;
}

/**
 * Picks which playback engine handles a track: local files use the decoded
 * seamless engine; cloud-ready metadata-only tracks stream progressively;
 * anything else is not playable right now.
 */
export function playbackEngineKind(
  track: Track | null | undefined,
  cloud: PlaybackCloudAvailability
): PlaybackEngineKind | null {
  if (!track) return null;
  if (track.path) return 'local';
  if (track.cloud?.audioAvailable && cloud.enabled && cloud.hasToken) return 'stream';
  return null;
}

/**
 * True when the queue contains both downloaded/local tracks and playable cloud-streamed
 * tracks. Those queues run entirely on the decoded Web Audio engine so local↔cloud medley
 * boundaries share one timeline instead of stopping/restarting between two engines.
 */
export function queueNeedsUnifiedSeamlessEngine(
  _queue: readonly QueueEntry[],
  _tracksById: Record<string, Track>,
  _cloud: PlaybackCloudAvailability
): boolean {
  // On the web, keep cloud streams on StreamingAudioEngine so cross-origin S3 307
  // redirects play directly without CORS failures in fetch()/decodeAudioData().
  return false;
}

/**
 * Effective engine for one track under the unified-queue policy. In a mixed local/cloud queue
 * playable cloud-streamed tracks are decoded through the seamless engine as if local so that
 * medley boundaries (including cloud → downloaded) are scheduled sample-continuously.
 */
export function effectivePlaybackEngineKind(
  track: Track | null | undefined,
  cloud: PlaybackCloudAvailability,
  unifiedSeamless: boolean
): PlaybackEngineKind | null {
  const kind = playbackEngineKind(track, cloud);
  return kind === 'stream' && unifiedSeamless ? 'local' : kind;
}

export interface PlaybackTrackPlan {
  engineKind: PlaybackEngineKind | null;
  /** True when playback is requested for a track neither engine can play. */
  reportUnplayable: boolean;
  message: string | null;
}

export function unplayablePlaybackMessage(track: Track, cloud: PlaybackCloudAvailability): string {
  if (!track.path && track.cloud?.audioAvailable) {
    return `Couldn’t play “${track.title}”. Connect to the cloud archive to stream this track, or download it to this computer.`;
  }
  if (!track.path && track.cloud) {
    return `Couldn’t play “${track.title}”. This track has no audio in the cloud archive yet. Request it from the cloud archive or attach a file.`;
  }
  return `Couldn’t play “${track.title}”. This song is metadata-only right now. Add audio from a file, the cloud archive, or Telegram.`;
}

/**
 * Decides how the player sync effect handles the current entry. An unplayable
 * track while playback is requested is surfaced through onPlaybackError (toast,
 * fail-streak skip or paused error state) instead of silently stalling.
 */
export function planPlaybackTrack(
  track: Track | null | undefined,
  cloud: PlaybackCloudAvailability,
  isPlaying: boolean,
  unifiedSeamless = false
): PlaybackTrackPlan {
  if (!track) return { engineKind: null, reportUnplayable: false, message: null };
  const engineKind = effectivePlaybackEngineKind(track, cloud, unifiedSeamless);
  if (engineKind) return { engineKind, reportUnplayable: false, message: null };
  if (!isPlaying) return { engineKind: null, reportUnplayable: false, message: null };
  return {
    engineKind: null,
    reportUnplayable: true,
    message: unplayablePlaybackMessage(track, cloud)
  };
}

export type TrackActivationAction =
  | 'play'
  | 'download-in-progress'
  | 'smart-in-progress'
  | 'offline-downloading'
  | 'offline-queued'
  | 'cloud-acquiring'
  | 'cloud-queued'
  | 'queue-cloud'
  | 'use-download';

export interface TrackActivationInput {
  track: Track;
  cloud: CloudStatus;
  hasLocalFile: boolean;
  downloadStatus: DownloadStatus | null;
  smartPhase: SmartDownloadState['phase'] | null;
}

/**
 * Decides what activating (click / double-click) a track row does.
 * Already-running device downloads, smart searches and cloud offline/acquire
 * states win over issuing a new cloud request, so a second click only shows
 * the existing progress instead of re-queuing the track.
 */
export function resolveTrackActivation(input: TrackActivationInput): TrackActivationAction {
  const { track, cloud, hasLocalFile, downloadStatus, smartPhase } = input;
  const playable = hasLocalFile || Boolean(track.cloud?.audioAvailable && cloud.enabled && cloud.hasToken);
  if (playable) return 'play';
  if (downloadStatus === 'queued' || downloadStatus === 'downloading' || downloadStatus === 'paused') {
    return 'download-in-progress';
  }
  if (smartPhase === 'queued' || smartPhase === 'searching' || smartPhase === 'downloading') {
    return 'smart-in-progress';
  }
  const rowState = resolveCloudRowState(track, cloud, hasLocalFile);
  if (rowState === 'offline-downloading') return 'offline-downloading';
  if (rowState === 'offline-queued') return 'offline-queued';
  if (rowState === 'cloud-acquiring') return 'cloud-acquiring';
  if (rowState === 'cloud-queued') return 'cloud-queued';
  if (cloud.enabled && cloud.hasToken) return 'queue-cloud';
  return 'use-download';
}

export interface TrackActivationExecutionInput extends TrackActivationInput {
  isCurrentTrack: boolean;
  smartMessage?: string | null;
}

export interface TrackActivationHandlers {
  play: () => void;
  togglePlay: () => void;
  requestCloudTrack: () => void;
  info: (message: string) => void;
}

/**
 * Shared click/activation behavior for track rows and the search top-result card.
 * Resolves the action through `resolveTrackActivation` first so click sites can
 * never bypass in-progress guards and re-issue duplicate cloud requests.
 */
export interface ActivationMessages {
  paused: (title: string) => string;
  waiting: (title: string) => string;
  downloading: (title: string) => string;
  looking: () => string;
  offlineDownloading: (title: string) => string;
  offlineQueued: (title: string) => string;
  cloudAcquiring: (title: string) => string;
  cloudQueued: (title: string) => string;
  useDownload: () => string;
}

export const DEFAULT_ACTIVATION_MESSAGES: ActivationMessages = {
  paused: (title) => `“${title}” is paused in Downloads. Resume it there to continue.`,
  waiting: (title) => `“${title}” is waiting in Downloads.`,
  downloading: (title) => `“${title}” is downloading in Downloads.`,
  looking: () => 'Looking for a licensed source…',
  offlineDownloading: (title) => `“${title}” is downloading for offline use.`,
  offlineQueued: (title) => `“${title}” is queued for download.`,
  cloudAcquiring: (title) => `“${title}” is being acquired in the Cloud archive.`,
  cloudQueued: (title) => `“${title}” is already queued in the Cloud archive.`,
  useDownload: () => 'Use Download to save this track to this computer.'
};

export function performTrackActivation(
  input: TrackActivationExecutionInput,
  handlers: TrackActivationHandlers,
  messages: ActivationMessages = DEFAULT_ACTIVATION_MESSAGES
): TrackActivationAction {
  const action = resolveTrackActivation(input);
  switch (action) {
    case 'play':
      if (input.isCurrentTrack) handlers.togglePlay();
      else handlers.play();
      return action;
    case 'download-in-progress':
      handlers.info(
        input.downloadStatus === 'paused'
          ? messages.paused(input.track.title)
          : input.downloadStatus === 'queued'
            ? messages.waiting(input.track.title)
            : messages.downloading(input.track.title)
      );
      return action;
    case 'smart-in-progress':
      handlers.info(input.smartMessage || messages.looking());
      return action;
    case 'offline-downloading':
      handlers.info(messages.offlineDownloading(input.track.title));
      return action;
    case 'offline-queued':
      handlers.info(messages.offlineQueued(input.track.title));
      return action;
    case 'cloud-acquiring':
      handlers.info(messages.cloudAcquiring(input.track.title));
      return action;
    case 'cloud-queued':
      handlers.info(messages.cloudQueued(input.track.title));
      return action;
    case 'queue-cloud':
      handlers.requestCloudTrack();
      return action;
    default:
      handlers.info(messages.useDownload());
      return action;
  }
}

export interface NextPreloadTarget {
  entry: QueueEntry;
  track: Track;
}

export interface NextPreloadSelection {
  streamNext: NextPreloadTarget | null;
  seamlessNext: NextPreloadTarget | null;
}

export interface NextPreloadInput {
  isPlaying: boolean;
  currentKind: PlaybackEngineKind | null;
  nextEntry: QueueEntry | null | undefined;
  nextTrack: Track | null | undefined;
  cloud: PlaybackCloudAvailability;
  /** When true, local and cloud-streamed tracks both preload on the seamless engine timeline. */
  unifiedSeamless?: boolean;
}

/**
 * Decides which engine (if any) should prefetch the next queued track.
 * - Streamable next tracks are preloaded by the streaming engine regardless of the
 *   current engine (local→stream included), so cross-engine turns start buffered.
 * - Local next tracks are only handed to the seamless engine when it is already the
 *   active engine; cross-engine transitions advance through onEnded → JUMP.
 * - In a mixed local/cloud queue (`unifiedSeamless`), both local and cloud-streamed next tracks
 *   are handed to the seamless engine so the boundary is sample-continuous instead of switching
 *   engines.
 * - Nothing is preloaded while paused/stopped (no network or audio work while idle).
 */
export function planNextPreload(input: NextPreloadInput): NextPreloadSelection {
  const none: NextPreloadSelection = { streamNext: null, seamlessNext: null };
  if (!input.isPlaying || input.currentKind === null) return none;
  if (!input.nextEntry || !input.nextTrack) return none;
  const unified = Boolean(input.unifiedSeamless);
  const currentKind = unified && input.currentKind === 'stream' ? 'local' : input.currentKind;
  const nextKind = effectivePlaybackEngineKind(input.nextTrack, input.cloud, unified);
  if (nextKind === 'stream') {
    return {
      streamNext: { entry: input.nextEntry, track: input.nextTrack },
      seamlessNext: null
    };
  }
  if (nextKind === 'local' && currentKind === 'local') {
    return {
      streamNext: null,
      seamlessNext: { entry: input.nextEntry, track: input.nextTrack }
    };
  }
  return none;
}

/**
 * Whether the engine that no longer matches the current track should be stopped.
 * An engine with no active playback (activeUid === null) may still hold a preloaded
 * next track; stopping it would abort that preload and force a duplicate fetch when
 * the sync pass immediately calls setNext for the same target again.
 */
export function shouldStopInactiveEngine(otherActiveUid: string | null): boolean {
  return otherActiveUid !== null;
}

export type PlayerAction =
  | { type: 'PLAY_CONTEXT'; trackIds: string[]; startIndex: number; recent?: RecentItem; forceShuffle?: boolean }
  | { type: 'JUMP'; index: number; play: boolean }
  | { type: 'SET_PLAYING'; playing: boolean }
  | { type: 'TOGGLE_PLAY' }
  | { type: 'SET_POSITION'; positionMs: number }
  | { type: 'SET_DURATION'; durationMs: number }
  | { type: 'SET_VOLUME'; volume: number }
  | { type: 'TOGGLE_MUTE' }
  | { type: 'TOGGLE_SHUFFLE' }
  | { type: 'CYCLE_REPEAT' }
  | { type: 'ADD_TO_QUEUE'; trackIds: string[] }
  | { type: 'PLAY_NEXT'; trackIds: string[] }
  | { type: 'REMOVE_UPCOMING'; uid: string }
  | { type: 'MOVE_UPCOMING'; fromIndex: number; toIndex: number }
  | { type: 'CLEAR_UPCOMING' }
  | { type: 'PRUNE'; validIds: Set<string> }
  | { type: 'ERROR'; message: string }
  | { type: 'CLEAR_ERROR' }
  | { type: 'ENDED' }
  | { type: 'RECORD_RECENT'; recent: RecentItem };

export const DEFAULT_VOLUME = 0.8;
const MAX_RECENT = 12;

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, value));
}

export function addRecent(list: readonly RecentItem[], recent: RecentItem): RecentItem[] {
  const filtered = list.filter((item) => !(item.type === recent.type && item.id === recent.id));
  return [recent, ...filtered].slice(0, MAX_RECENT);
}

function durationFor(trackId: string | undefined, tracks: Record<string, Track>): number {
  if (!trackId) return 0;
  const track = tracks[trackId];
  if (!track || !Number.isFinite(track.durationMs) || track.durationMs < 0) return 0;
  return Math.round(track.durationMs);
}

export function createInitialPlayerState(
  persisted: PersistedPlaybackState | null,
  tracksById: Record<string, Track>
): PlayerState {
  const base: PlayerState = {
    queue: [],
    currentIndex: -1,
    shuffle: false,
    repeat: 'off',
    volume: DEFAULT_VOLUME,
    muted: false,
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    error: null,
    recentlyPlayed: []
  };
  if (!persisted) return base;
  const validIds = new Set(Object.keys(tracksById));
  const snapshot = pruneQueue(snapshotOf(persisted), validIds);
  const entry = snapshot.queue[snapshot.currentIndex];
  const duration = durationFor(entry?.trackId, tracksById);
  let position = 0;
  if (entry) {
    const raw = Math.max(0, persisted.positionMs);
    // If playback was saved at the very end of a track, start it over rather than resuming "ended".
    position = duration > 0 ? Math.min(raw, Math.max(0, duration - 500)) : 0;
  }
  return {
    ...base,
    ...snapshot,
    volume: clampVolume(persisted.volume),
    muted: persisted.muted,
    positionMs: position,
    durationMs: entry ? duration : 0,
    recentlyPlayed: persisted.recentlyPlayed.slice(0, MAX_RECENT)
  };
}

function startIfEmpty(state: PlayerState, snapshot: QueueSnapshot, tracks: Record<string, Track>): PlayerState {
  const entry = snapshot.queue[snapshot.currentIndex];
  return {
    ...state,
    ...snapshot,
    isPlaying: true,
    positionMs: 0,
    durationMs: durationFor(entry?.trackId, tracks),
    error: null
  };
}

export function reducePlayer(state: PlayerState, action: PlayerAction, tracks: Record<string, Track>): PlayerState {
  switch (action.type) {
    case 'PLAY_CONTEXT': {
      if (action.trackIds.length === 0) return state;
      const snapshot = createQueue(action.trackIds, action.startIndex, {
        shuffle: action.forceShuffle ?? state.shuffle,
        repeat: state.repeat
      });
      const entry = snapshot.queue[snapshot.currentIndex];
      if (!entry) return state;
      return {
        ...state,
        ...snapshot,
        isPlaying: true,
        positionMs: 0,
        durationMs: durationFor(entry.trackId, tracks),
        error: null,
        recentlyPlayed: action.recent ? addRecent(state.recentlyPlayed, action.recent) : state.recentlyPlayed
      };
    }
    case 'JUMP': {
      const entry = state.queue[action.index];
      if (!entry) return state;
      return {
        ...state,
        currentIndex: action.index,
        isPlaying: action.play,
        positionMs: 0,
        durationMs: durationFor(entry.trackId, tracks),
        error: null
      };
    }
    case 'SET_PLAYING': {
      if (!state.queue[state.currentIndex]) return state;
      if (!action.playing) return { ...state, isPlaying: false };
      return { ...state, isPlaying: true, error: null };
    }
    case 'TOGGLE_PLAY': {
      if (!state.queue[state.currentIndex]) return state;
      const next = !state.isPlaying;
      return { ...state, isPlaying: next, error: next ? null : state.error };
    }
    case 'SET_POSITION': {
      const max = state.durationMs > 0 ? state.durationMs : Number.MAX_SAFE_INTEGER;
      const positionMs = Math.max(0, Math.min(max, Math.round(action.positionMs)));
      if (positionMs === state.positionMs) return state;
      return { ...state, positionMs };
    }
    case 'SET_DURATION': {
      if (!Number.isFinite(action.durationMs) || action.durationMs <= 0) return state;
      const durationMs = Math.round(action.durationMs);
      if (durationMs === state.durationMs) return state;
      return { ...state, durationMs, positionMs: Math.min(state.positionMs, durationMs) };
    }
    case 'SET_VOLUME':
      return { ...state, volume: clampVolume(action.volume), muted: false };
    case 'TOGGLE_MUTE':
      return { ...state, muted: !state.muted };
    case 'TOGGLE_SHUFFLE': {
      const snapshot = withShuffle(snapshotOf(state), !state.shuffle);
      return { ...state, ...snapshot };
    }
    case 'CYCLE_REPEAT': {
      const order: RepeatMode[] = ['off', 'all', 'one'];
      const next = order[(order.indexOf(state.repeat) + 1) % order.length];
      return { ...state, repeat: next };
    }
    case 'ADD_TO_QUEUE':
    case 'PLAY_NEXT': {
      const wasEmpty = state.queue.length === 0 || state.currentIndex < 0;
      const base = snapshotOf(state);
      const snapshot = action.type === 'ADD_TO_QUEUE' ? appendToQueue(base, action.trackIds) : insertPlayNext(base, action.trackIds);
      if (snapshot === base) return state;
      if (wasEmpty) return startIfEmpty(state, snapshot, tracks);
      return { ...state, ...snapshot };
    }
    case 'REMOVE_UPCOMING': {
      const base = snapshotOf(state);
      const snapshot = removeUpcoming(base, action.uid);
      return snapshot === base ? state : { ...state, ...snapshot };
    }
    case 'MOVE_UPCOMING': {
      const base = snapshotOf(state);
      const snapshot = moveUpcoming(base, action.fromIndex, action.toIndex);
      return snapshot === base ? state : { ...state, ...snapshot };
    }
    case 'CLEAR_UPCOMING': {
      const base = snapshotOf(state);
      const snapshot = clearUpcoming(base);
      return snapshot === base ? state : { ...state, ...snapshot };
    }
    case 'PRUNE': {
      const base = snapshotOf(state);
      const snapshot = pruneQueue(base, action.validIds);
      if (snapshot === base) return state;
      if (snapshot.currentIndex < 0) {
        return { ...state, ...snapshot, isPlaying: false, positionMs: 0, durationMs: 0, error: null };
      }
      return { ...state, ...snapshot };
    }
    case 'ERROR':
      return { ...state, isPlaying: false, error: action.message };
    case 'CLEAR_ERROR':
      return state.error === null ? state : { ...state, error: null };
    case 'ENDED':
      return {
        ...state,
        isPlaying: false,
        positionMs: state.durationMs > 0 ? state.durationMs : state.positionMs
      };
    case 'RECORD_RECENT':
      return { ...state, recentlyPlayed: addRecent(state.recentlyPlayed, action.recent) };
    default:
      return state;
  }
}
