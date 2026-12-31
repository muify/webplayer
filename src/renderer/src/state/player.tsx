import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { computeNext, computePrevious, snapshotOf, upcomingEntries } from '../../../shared/queue';
import { queueUsesUniformFormat } from '../../../shared/seamless-audio';
import type { PersistedPlaybackState, QueueEntry, Track } from '../../../shared/types';
import { useLibrary } from './library';
import { useToast } from './toast';
import { useI18n } from '../i18n';
import { localizePlaybackDetail, localizePlaybackError } from '../i18n/helpers';
import {
  createInitialPlayerState,
  effectivePlaybackEngineKind,
  planNextPreload,
  planPlaybackTrack,
  queueNeedsUnifiedSeamlessEngine,
  reducePlayer,
  shouldStopInactiveEngine
} from './player-logic';
import type {
  NextPreloadSelection,
  PlaybackEngineKind,
  PlayerAction,
  PlayerState,
  RecentInput
} from './player-logic';
import { SeamlessAudioEngine } from './seamless-engine';
import { StreamingAudioEngine } from './streaming-engine';
import type { StreamingEngineCallbacks } from './streaming-engine';

type PlaybackEngine = SeamlessAudioEngine | StreamingAudioEngine;

function applyNextPreload(
  selection: NextPreloadSelection,
  stream: StreamingAudioEngine,
  seamless: SeamlessAudioEngine
): void {
  if (selection.streamNext) stream.setNext(selection.streamNext.entry, selection.streamNext.track);
  else stream.setNext(null);
  if (selection.seamlessNext) seamless.setNext(selection.seamlessNext.entry, selection.seamlessNext.track);
  else seamless.setNext(null);
}

export interface PlayContextOptions {
  startIndex?: number;
  startTrackId?: string;
  recent?: RecentInput;
}

export interface PlayerContextValue {
  state: PlayerState;
  currentTrack: Track | null;
  currentEntry: QueueEntry | null;
  upcoming: QueueEntry[];
  canNext: boolean;
  playContext: (trackIds: string[], options?: PlayContextOptions) => void;
  shufflePlay: (trackIds: string[], options?: { recent?: RecentInput }) => void;
  playTrack: (trackId: string, options?: { listIds?: string[]; recent?: RecentInput }) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (positionMs: number) => void;
  seekBy: (deltaMs: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  playNext: (trackIds: string[]) => boolean;
  addToQueue: (trackIds: string[]) => boolean;
  removeFromQueue: (uid: string) => void;
  moveUpcoming: (fromIndex: number, toIndex: number) => void;
  clearUpcoming: () => void;
  playQueueIndex: (index: number) => void;
  clearError: () => void;
  sleepTimerEndsAt: number | null;
  sleepTimerAtTrackEnd: boolean;
  setSleepTimer: (minutes: number | null, atTrackEnd?: boolean) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayer(): PlayerContextValue {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayer must be used inside PlayerProvider');
  return value;
}

const PERSIST_POSITION_INTERVAL_MS = 2500;
const PERSIST_DEBOUNCE_MS = 150;

export function PlayerProvider({ initial, children }: { initial: PersistedPlaybackState | null; children: ReactNode }) {
  const { tracksById, settings, cloud } = useLibrary();
  const { toast } = useToast();
  const { t, language } = useI18n();
  const tracksRef = useRef(tracksById);
  tracksRef.current = tracksById;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const cloudRef = useRef(cloud);
  cloudRef.current = cloud;

  const [state, dispatch] = useReducer(
    (current: PlayerState, action: PlayerAction) => reducePlayer(current, action, tracksRef.current),
    initial,
    (persisted) => createInitialPlayerState(persisted, tracksRef.current)
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const currentEntry = state.queue[state.currentIndex] ?? null;
  const currentTrack = currentEntry ? tracksById[currentEntry.trackId] ?? null : null;
  const currentUid = currentEntry?.uid ?? null;
  const currentTrackId = currentTrack?.id ?? null;
  const queueTracks = useMemo(
    () =>
      state.queue
        .map((entry) => tracksById[entry.trackId])
        .filter((track): track is Track => Boolean(track)),
    [state.queue, tracksById]
  );
  // Uniform-format queues keep native-rate lossless output; mixed-format or mixed-rate
  // queues automatically use the normalized 48 kHz seamless medley pipeline.
  const effectiveLosslessAudio = useMemo(
    () => settings.losslessAudio && queueUsesUniformFormat(queueTracks),
    [settings.losslessAudio, queueTracks]
  );
  const effectiveLosslessAudioRef = useRef(effectiveLosslessAudio);
  effectiveLosslessAudioRef.current = effectiveLosslessAudio;
  // A queue with both downloaded and cloud-streamed tracks runs entirely on the decoded
  // Web Audio engine so cloud → downloaded and downloaded → cloud medley boundaries stay on
  // one sample-continuous timeline instead of switching engines at the boundary.
  const unifiedSeamlessQueue = useMemo(
    () => queueNeedsUnifiedSeamlessEngine(state.queue, tracksById, cloud),
    [state.queue, tracksById, cloud]
  );
  const unifiedSeamlessRef = useRef(unifiedSeamlessQueue);
  unifiedSeamlessRef.current = unifiedSeamlessQueue;

  const seamlessEngineRef = useRef<SeamlessAudioEngine | null>(null);
  const streamEngineRef = useRef<StreamingAudioEngine | null>(null);
  const engineCallbacksRef = useRef<StreamingEngineCallbacks>({
    onPosition: () => undefined,
    onDuration: () => undefined,
    onStarted: () => undefined,
    onBoundary: () => undefined,
    onEnded: () => undefined,
    onPlaybackError: () => undefined,
    onBufferingChange: () => undefined
  });
  const sharedEngineCallbacks = useCallback((): StreamingEngineCallbacks => {
    return {
      onPosition: (positionMs, durationMs) => engineCallbacksRef.current.onPosition(positionMs, durationMs),
      onDuration: (durationMs) => engineCallbacksRef.current.onDuration(durationMs),
      onStarted: (entry) => engineCallbacksRef.current.onStarted(entry),
      onBoundary: (from, to) => engineCallbacksRef.current.onBoundary(from, to),
      onEnded: () => engineCallbacksRef.current.onEnded(),
      onPlaybackError: (entry, track, message) =>
        engineCallbacksRef.current.onPlaybackError(entry, track, message),
      onBufferingChange: (buffering) => engineCallbacksRef.current.onBufferingChange?.(buffering)
    };
  }, []);
  const getSeamlessEngine = useCallback((): SeamlessAudioEngine => {
    if (!seamlessEngineRef.current) {
      seamlessEngineRef.current = new SeamlessAudioEngine(sharedEngineCallbacks());
    }
    return seamlessEngineRef.current;
  }, [sharedEngineCallbacks]);
  const getStreamEngine = useCallback((): StreamingAudioEngine => {
    if (!streamEngineRef.current) {
      streamEngineRef.current = new StreamingAudioEngine(sharedEngineCallbacks());
    }
    return streamEngineRef.current;
  }, [sharedEngineCallbacks]);
  const engineForKind = useCallback(
    (kind: PlaybackEngineKind | null): PlaybackEngine | null => {
      if (kind === 'stream') return getStreamEngine();
      if (kind === 'local') return getSeamlessEngine();
      return null;
    },
    [getSeamlessEngine, getStreamEngine]
  );

  const failStreakRef = useRef(0);
  const recordedUidRef = useRef<string | null>(null);
  const mediaPositionTickRef = useRef(0);
  const [engineRevision, setEngineRevision] = useState(0);

  const [sleepTimer, setSleepTimerState] = useState<{ endsAt: number | null; atTrackEnd: boolean } | null>(null);
  const sleepTimerRef = useRef(sleepTimer);
  sleepTimerRef.current = sleepTimer;

  const updateMediaPosition = useCallback((positionMs: number, durationMs: number) => {
    const ms = navigator.mediaSession;
    if (!ms || typeof ms.setPositionState !== 'function') return;
    try {
      if (durationMs <= 0) return;
      const stateDuration = durationMs / 1000;
      const statePosition = Math.max(0, Math.min(stateDuration, positionMs / 1000));
      ms.setPositionState({
        duration: stateDuration,
        playbackRate: Math.max(0.5, Math.min(2, settingsRef.current.playbackSpeed || 1)),
        position: statePosition
      });
    } catch {
      // Some Chromium builds reject setting position without active metadata.
    }
  }, []);

  engineCallbacksRef.current = {
    onPosition: (positionMs, durationMs) => {
      dispatch({ type: 'SET_POSITION', positionMs });
      if (mediaPositionTickRef.current !== positionMs) {
        mediaPositionTickRef.current = positionMs;
        updateMediaPosition(positionMs, durationMs);
      }
    },
    onDuration: (durationMs) => {
      dispatch({ type: 'SET_DURATION', durationMs });
    },
    onStarted: () => {
      failStreakRef.current = 0;
      if (stateRef.current.error) dispatch({ type: 'CLEAR_ERROR' });
    },
    onBoundary: (_from, to) => {
      const s = stateRef.current;
      const index = s.queue.findIndex((entry) => entry.uid === to.uid);
      if (index < 0) return;
      failStreakRef.current = 0;
      const toTrack = tracksRef.current[to.trackId];
      const kind = effectivePlaybackEngineKind(toTrack, cloudRef.current, unifiedSeamlessRef.current);
      const stream = getStreamEngine();
      const seamless = getSeamlessEngine();
      dispatch({ type: 'JUMP', index, play: true });
      const virtual = { ...s, currentIndex: index } as PlayerState;
      const nextIndex = computeNext(snapshotOf(virtual), { automatic: true });
      const nextEntry = nextIndex !== null ? s.queue[nextIndex] ?? null : null;
      const nextTrack = nextEntry ? tracksRef.current[nextEntry.trackId] : undefined;
      const preload = planNextPreload({
        isPlaying: true,
        currentKind: kind,
        nextEntry,
        nextTrack,
        cloud: cloudRef.current,
        unifiedSeamless: unifiedSeamlessRef.current
      });
      applyNextPreload(preload, stream, seamless);
    },
    onEnded: () => {
      const s = stateRef.current;
      if (sleepTimerRef.current?.atTrackEnd) {
        setSleepTimerState(null);
        sleepTimerRef.current = null;
        dispatch({ type: 'SET_PLAYING', playing: false });
        dispatch({ type: 'SET_POSITION', positionMs: s.durationMs });
        toast(t('player.sleepEnded'), 'info');
        return;
      }
      const nextIndex = computeNext(snapshotOf(s), { automatic: true });
      if (nextIndex !== null && s.queue[nextIndex]) {
        dispatch({ type: 'JUMP', index: nextIndex, play: true });
        setEngineRevision((value) => value + 1);
      } else {
        dispatch({ type: 'ENDED' });
      }
    },
    onPlaybackError: (_entry, track, message) => {
      const s = stateRef.current;
      const streak = failStreakRef.current + 1;
      failStreakRef.current = streak;
      const nextIndex = computeNext(snapshotOf(s), { automatic: true });
      const canSkip =
        s.isPlaying && nextIndex !== null && nextIndex !== s.currentIndex && streak < s.queue.length;
      if (canSkip && nextIndex !== null) {
        let detail = localizePlaybackDetail(t, message);
        if (language === 'en' && detail.length > 0) {
          detail = detail.charAt(0).toLowerCase() + detail.slice(1);
        }
        toast(t('player.skipped', { title: track.title, detail }), 'error');
        dispatch({ type: 'JUMP', index: nextIndex, play: true });
      } else {
        dispatch({ type: 'ERROR', message });
        toast(localizePlaybackError(t, message), 'error');
      }
    }
  };

  // Create both audio engines once and push initial persisted settings into them.
  useEffect(() => {
    const seamless = getSeamlessEngine();
    const stream = getStreamEngine();
    seamless.setLosslessAudio(effectiveLosslessAudioRef.current);
    stream.setLosslessAudio(effectiveLosslessAudioRef.current);
    for (const engine of [seamless, stream]) {
      engine.setVolume(stateRef.current.volume, stateRef.current.muted);
      engine.setAudioChain(settingsRef.current.equalizerPreset, settingsRef.current.normalizeVolume);
      engine.setPlaybackRate(settingsRef.current.playbackSpeed);
    }
    return () => {
      seamless.dispose();
      stream.dispose();
      if (seamlessEngineRef.current === seamless) seamlessEngineRef.current = null;
      if (streamEngineRef.current === stream) streamEngineRef.current = null;
    };
  }, [getSeamlessEngine, getStreamEngine]);

  const appliedLosslessAudioRef = useRef(effectiveLosslessAudio);
  const restartPositionRef = useRef<number | null>(null);

  // Toggling "Lossless audio quality" or moving between uniform and mixed-format queues updates
  // both engines and restarts the current track from its live position so the newly selected
  // pipeline takes effect immediately.
  useEffect(() => {
    if (appliedLosslessAudioRef.current === effectiveLosslessAudio) return;
    appliedLosslessAudioRef.current = effectiveLosslessAudio;
    const seamless = getSeamlessEngine();
    const stream = getStreamEngine();
    seamless.setLosslessAudio(effectiveLosslessAudio);
    stream.setLosslessAudio(effectiveLosslessAudio);
    const s = stateRef.current;
    const entry = s.queue[s.currentIndex];
    const track = entry ? tracksRef.current[entry.trackId] : undefined;
    const kind = entry && track
        ? effectivePlaybackEngineKind(track, cloudRef.current, unifiedSeamlessRef.current)
        : null;
    if (!entry || !track || !kind) return;
    const activeEngine = kind === 'local' ? seamless : stream;
    const livePositionMs =
      activeEngine.activeUid === entry.uid ? activeEngine.getPositionMs() : s.positionMs;
    const restartPositionMs = Math.max(0, Math.round(livePositionMs));
    dispatch({ type: 'SET_POSITION', positionMs: restartPositionMs });
    activeEngine.stop();
    // The sync effect runs on the revision render (or in this same commit if the queue also
    // changed), so hand it the live position instead of the possibly stale state position.
    restartPositionRef.current = restartPositionMs;
    failStreakRef.current = 0;
    setEngineRevision((value) => value + 1);
  }, [effectiveLosslessAudio, getSeamlessEngine, getStreamEngine]);

  // Synchronise the active engine with queue/playback state (one engine per track kind).
  useEffect(() => {
    const restartPositionMs = restartPositionRef.current;
    restartPositionRef.current = null;
    const seamless = getSeamlessEngine();
    const stream = getStreamEngine();
    const s = stateRef.current;
    const entry = s.queue[s.currentIndex] ?? null;
    const track = entry ? tracksRef.current[entry.trackId] : undefined;
    const plan = planPlaybackTrack(track, cloudRef.current, s.isPlaying, unifiedSeamlessRef.current);
    const kind = plan.engineKind;
    if (!entry || !track || !kind) {
      seamless.stop();
      stream.stop();
      if (entry && track && plan.reportUnplayable && plan.message) {
        engineCallbacksRef.current.onPlaybackError(entry, track, plan.message);
      }
      return;
    }
    const engine = kind === 'stream' ? stream : seamless;
    const other = kind === 'stream' ? seamless : stream;
    // Preload-only engines (activeUid === null) must not be stopped here: doing so aborts
    // and re-fetches the next stream track on every sync re-run while a local track plays.
    if (shouldStopInactiveEngine(other.activeUid)) other.stop();
    const active = engine.activeUid === entry.uid;
    if (s.isPlaying) {
      if (active) engine.resume();
      else engine.start(entry, track, restartPositionMs ?? s.positionMs);
    } else if (active) {
      engine.pause();
    } else {
      engine.stop();
    }
    const nextIndex = computeNext(snapshotOf(s), { automatic: true });
    const nextEntry = nextIndex !== null ? s.queue[nextIndex] ?? null : null;
    const nextTrack = nextEntry ? tracksRef.current[nextEntry.trackId] : undefined;
    const preload = planNextPreload({
      isPlaying: s.isPlaying,
      currentKind: kind,
      nextEntry,
      nextTrack,
      cloud: cloudRef.current,
      unifiedSeamless: unifiedSeamlessRef.current
    });
    applyNextPreload(preload, stream, seamless);
  }, [
    state.queue,
    state.currentIndex,
    state.repeat,
    state.shuffle,
    state.isPlaying,
    engineRevision,
    tracksById,
    cloud,
    unifiedSeamlessQueue,
    getSeamlessEngine,
    getStreamEngine
  ]);

  useEffect(() => {
    getSeamlessEngine().setVolume(state.volume, state.muted);
    getStreamEngine().setVolume(state.volume, state.muted);
  }, [state.volume, state.muted, getSeamlessEngine, getStreamEngine]);

  useEffect(() => {
    getSeamlessEngine().setAudioChain(settings.equalizerPreset, settings.normalizeVolume);
    getStreamEngine().setAudioChain(settings.equalizerPreset, settings.normalizeVolume);
  }, [settings.equalizerPreset, settings.normalizeVolume, getSeamlessEngine, getStreamEngine]);

  useEffect(() => {
    getSeamlessEngine().setPlaybackRate(settings.playbackSpeed);
    getStreamEngine().setPlaybackRate(settings.playbackSpeed);
  }, [settings.playbackSpeed, getSeamlessEngine, getStreamEngine]);

  useEffect(() => {
    const stop = Boolean(sleepTimer?.atTrackEnd);
    getSeamlessEngine().setStopAtTrackEnd(stop);
    getStreamEngine().setStopAtTrackEnd(stop);
  }, [sleepTimer?.atTrackEnd, getSeamlessEngine, getStreamEngine]);

  // Remove queue entries whose tracks vanished after a library rescan.
  useEffect(() => {
    const validIds = new Set(Object.keys(tracksById));
    const current = stateRef.current;
    if (current.queue.some((entry) => !validIds.has(entry.trackId))) {
      dispatch({ type: 'PRUNE', validIds });
    }
  }, [tracksById]);

  // Record one recent-play entry when a track becomes the active playing track.
  useEffect(() => {
    if (!currentUid || !currentTrackId || !state.isPlaying) return;
    if (recordedUidRef.current === currentUid) return;
    recordedUidRef.current = currentUid;
    try {
      window.muify.historyRecordPlay(currentTrackId);
    } catch {
      // history is non-critical
    }
  }, [currentUid, currentTrackId, state.isPlaying]);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  const playContext = useCallback((trackIds: string[], options?: PlayContextOptions) => {
    const validIds = trackIds.filter((id) => Boolean(tracksRef.current[id]));
    if (validIds.length === 0) return;
    let startIndex = options?.startIndex ?? 0;
    if (options?.startTrackId) {
      const index = validIds.indexOf(options.startTrackId);
      if (index >= 0) startIndex = index;
    }
    failStreakRef.current = 0;
    dispatch({
      type: 'PLAY_CONTEXT',
      trackIds: validIds,
      startIndex,
      recent: options?.recent ? { ...options.recent, playedAt: Date.now() } : undefined
    });
  }, []);

  const shufflePlay = useCallback((trackIds: string[], options?: { recent?: RecentInput }) => {
    const validIds = trackIds.filter((id) => Boolean(tracksRef.current[id]));
    if (validIds.length === 0) return;
    const startIndex = Math.floor(Math.random() * validIds.length);
    failStreakRef.current = 0;
    dispatch({
      type: 'PLAY_CONTEXT',
      trackIds: validIds,
      startIndex,
      forceShuffle: true,
      recent: options?.recent ? { ...options.recent, playedAt: Date.now() } : undefined
    });
  }, []);

  const playTrack = useCallback(
    (trackId: string, options?: { listIds?: string[]; recent?: RecentInput }) => {
      if (!tracksRef.current[trackId]) return;
      const list = options?.listIds && options.listIds.includes(trackId) ? options.listIds : [trackId];
      playContext(list, { startTrackId: trackId, recent: options?.recent });
    },
    [playContext]
  );

  const restartCurrent = useCallback(() => {
    const s = stateRef.current;
    const entry = s.queue[s.currentIndex];
    if (!entry) return;
    const track = tracksRef.current[entry.trackId];
    const engine = engineForKind(
      effectivePlaybackEngineKind(track, cloudRef.current, unifiedSeamlessRef.current)
    );
    if (engine) {
      if (s.isPlaying) {
        engine.seek(0);
      } else if (engine.activeUid === entry.uid) {
        engine.stop();
      }
    }
    dispatch({ type: 'SET_POSITION', positionMs: 0 });
    updateMediaPosition(0, s.durationMs);
  }, [engineForKind, updateMediaPosition]);

  const togglePlay = useCallback(() => {
    const s = stateRef.current;
    const entry = s.queue[s.currentIndex];
    if (!entry) return;
    if (!s.isPlaying) {
      failStreakRef.current = 0;
      if (s.durationMs > 0 && s.positionMs >= s.durationMs - 500) {
        dispatch({ type: 'SET_POSITION', positionMs: 0 });
      }
      dispatch({ type: 'SET_PLAYING', playing: true });
    } else {
      dispatch({ type: 'SET_PLAYING', playing: false });
    }
  }, []);

  const play = useCallback(() => {
    if (!stateRef.current.isPlaying) togglePlay();
  }, [togglePlay]);

  const pause = useCallback(() => {
    if (stateRef.current.isPlaying) dispatch({ type: 'SET_PLAYING', playing: false });
  }, []);

  const next = useCallback(() => {
    const s = stateRef.current;
    if (!s.queue[s.currentIndex]) return;
    const nextIndex = computeNext(snapshotOf(s), { automatic: false });
    if (nextIndex === null) return;
    if (nextIndex === s.currentIndex) {
      restartCurrent();
      return;
    }
    failStreakRef.current = 0;
    dispatch({ type: 'JUMP', index: nextIndex, play: s.isPlaying });
  }, [restartCurrent]);

  const prev = useCallback(() => {
    const s = stateRef.current;
    if (!s.queue[s.currentIndex]) return;
    if (s.positionMs > 3000) {
      restartCurrent();
      return;
    }
    const prevIndex = computePrevious(snapshotOf(s));
    if (prevIndex < 0 || prevIndex === s.currentIndex) {
      restartCurrent();
      return;
    }
    failStreakRef.current = 0;
    dispatch({ type: 'JUMP', index: prevIndex, play: s.isPlaying });
  }, [restartCurrent]);

  const seek = useCallback(
    (positionMs: number) => {
      const s = stateRef.current;
      const entry = s.queue[s.currentIndex];
      if (!entry) return;
      const max = s.durationMs > 0 ? s.durationMs : Math.max(0, positionMs);
      const target = Math.max(0, Math.min(max, Math.round(positionMs)));
      const track = tracksRef.current[entry.trackId];
      const engine = engineForKind(
      effectivePlaybackEngineKind(track, cloudRef.current, unifiedSeamlessRef.current)
    );
      if (engine && engine.activeUid === entry.uid) {
        if (s.isPlaying) engine.seek(target);
        else engine.stop();
      }
      dispatch({ type: 'SET_POSITION', positionMs: target });
      updateMediaPosition(target, s.durationMs);
    },
    [engineForKind, updateMediaPosition]
  );

  const seekBy = useCallback(
    (deltaMs: number) => {
      seek(stateRef.current.positionMs + deltaMs);
    },
    [seek]
  );

  const setVolume = useCallback((volume: number) => {
    if (!Number.isFinite(volume)) return;
    dispatch({ type: 'SET_VOLUME', volume });
  }, []);

  const toggleMute = useCallback(() => dispatch({ type: 'TOGGLE_MUTE' }), []);
  const toggleShuffle = useCallback(() => dispatch({ type: 'TOGGLE_SHUFFLE' }), []);
  const cycleRepeat = useCallback(() => dispatch({ type: 'CYCLE_REPEAT' }), []);

  const playNext = useCallback((trackIds: string[]): boolean => {
    const valid = trackIds.filter((id) => Boolean(tracksRef.current[id]));
    if (valid.length === 0) return false;
    failStreakRef.current = 0;
    dispatch({ type: 'PLAY_NEXT', trackIds: valid });
    return true;
  }, []);

  const addToQueue = useCallback((trackIds: string[]): boolean => {
    const valid = trackIds.filter((id) => Boolean(tracksRef.current[id]));
    if (valid.length === 0) return false;
    failStreakRef.current = 0;
    dispatch({ type: 'ADD_TO_QUEUE', trackIds: valid });
    return true;
  }, []);

  const removeFromQueue = useCallback((uid: string) => dispatch({ type: 'REMOVE_UPCOMING', uid }), []);
  const moveUpcoming = useCallback(
    (fromIndex: number, toIndex: number) => dispatch({ type: 'MOVE_UPCOMING', fromIndex, toIndex }),
    []
  );
  const clearUpcoming = useCallback(() => dispatch({ type: 'CLEAR_UPCOMING' }), []);
  const clearError = useCallback(() => dispatch({ type: 'CLEAR_ERROR' }), []);

  const playQueueIndex = useCallback(
    (index: number) => {
      const s = stateRef.current;
      if (index < 0 || index >= s.queue.length) return;
      if (index === s.currentIndex) {
        togglePlay();
        return;
      }
      failStreakRef.current = 0;
      dispatch({ type: 'JUMP', index, play: true });
    },
    [togglePlay]
  );

  const setSleepTimer = useCallback(
    (minutes: number | null, atTrackEnd = false) => {
      if (atTrackEnd) {
        setSleepTimerState({ endsAt: null, atTrackEnd: true });
        sleepTimerRef.current = { endsAt: null, atTrackEnd: true };
        toast(t('player.sleepTrackEnd'), 'info');
        return;
      }
      if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) {
        setSleepTimerState(null);
        sleepTimerRef.current = null;
        toast(t('player.sleepCancelled'), 'info');
        return;
      }
      const endsAt = Date.now() + Math.min(12 * 60, Math.max(1, minutes)) * 60 * 1000;
      const next = { endsAt, atTrackEnd: false };
      setSleepTimerState(next);
      sleepTimerRef.current = next;
      toast(t('player.sleepSet', { minutes }), 'info');
    },
    [toast, t]
  );

  // End the sleep timer when its countdown reaches zero.
  useEffect(() => {
    if (!sleepTimer?.endsAt) return;
    const delay = Math.max(0, sleepTimer.endsAt - Date.now());
    const timer = window.setTimeout(() => {
      dispatch({ type: 'SET_PLAYING', playing: false });
      setSleepTimerState(null);
      sleepTimerRef.current = null;
      toast(t('player.sleepEnded'), 'info');
    }, delay);
    return () => window.clearTimeout(timer);
  }, [sleepTimer, toast]);

  // Publish now-playing metadata and actions to the OS media session.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    if (!currentTrack) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album
        });
      }
      ms.playbackState = state.isPlaying ? 'playing' : 'paused';
      ms.setActionHandler('play', () => play());
      ms.setActionHandler('pause', () => pause());
      ms.setActionHandler('nexttrack', () => next());
      ms.setActionHandler('previoustrack', () => prev());
      ms.setActionHandler('stop', () => {
        dispatch({ type: 'SET_PLAYING', playing: false });
        seek(0);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') seek(details.seekTime * 1000);
      });
      updateMediaPosition(stateRef.current.positionMs, stateRef.current.durationMs);
    } catch {
      // mediaSession is best-effort and differs across Chromium builds.
    }
  }, [currentTrack, state.isPlaying, play, pause, next, prev, seek, updateMediaPosition]);

  // Keep the OS media-session artwork as a fetchable blob URL.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !currentTrack?.coverId || typeof MediaMetadata === 'undefined') return;
    let cancelled = false;
    let objectUrl: string | null = null;
    const track = currentTrack;
    const coverId = track.coverId;
    if (!coverId) return;
    void import('../../../web/media-resolver')
      .then(({ resolveCoverUrlAsync }) => resolveCoverUrlAsync(coverId))
      .then((resolved) => {
        if (!resolved || cancelled) return null;
        if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
          if (navigator.mediaSession.metadata) {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: track.title,
              artist: track.artist,
              album: track.album,
              artwork: [{ src: resolved }]
            });
          }
          return null;
        }
        return fetch(resolved).then((response) => (response.ok ? response.blob() : null));
      })
      .then((blob) => {
        if (cancelled || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        if (navigator.mediaSession.metadata) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title,
            artist: track.artist,
            album: track.album,
            artwork: [{ src: objectUrl }]
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [currentTrack]);

  // -------------------------------------------------------------------------
  // Timers, persistence and media keys
  // -------------------------------------------------------------------------

  const buildPersisted = useCallback((): PersistedPlaybackState => {
    const s = stateRef.current;
    return {
      version: 1,
      queue: s.queue,
      currentIndex: s.currentIndex,
      shuffle: s.shuffle,
      repeat: s.repeat,
      volume: s.volume,
      muted: s.muted,
      positionMs: s.positionMs,
      recentlyPlayed: s.recentlyPlayed
    };
  }, []);

  const saveTimerRef = useRef<number | null>(null);
  const saveDueAtRef = useRef(0);
  const lastSaveAtRef = useRef(0);

  const scheduleSave = useCallback(
    (delayMs: number) => {
      const dueAt = Date.now() + Math.max(0, delayMs);
      if (saveTimerRef.current !== null) {
        if (saveDueAtRef.current <= dueAt + 5) return;
        window.clearTimeout(saveTimerRef.current);
      }
      saveDueAtRef.current = dueAt;
      saveTimerRef.current = window.setTimeout(
        () => {
          saveTimerRef.current = null;
          saveDueAtRef.current = 0;
          lastSaveAtRef.current = Date.now();
          try {
            window.muify.savePlaybackState(buildPersisted());
          } catch {
            // Persistence is best-effort; playback keeps working even if it fails.
          }
        },
        Math.max(0, delayMs)
      );
    },
    [buildPersisted]
  );

  useEffect(() => {
    scheduleSave(PERSIST_DEBOUNCE_MS);
  }, [
    state.queue,
    state.currentIndex,
    state.shuffle,
    state.repeat,
    state.volume,
    state.muted,
    state.recentlyPlayed,
    state.isPlaying,
    scheduleSave
  ]);

  useEffect(() => {
    const elapsed = Date.now() - lastSaveAtRef.current;
    scheduleSave(Math.max(250, PERSIST_POSITION_INTERVAL_MS - elapsed));
  }, [state.positionMs, scheduleSave]);

  useEffect(() => {
    const flush = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        saveDueAtRef.current = 0;
      }
      lastSaveAtRef.current = Date.now();
      try {
        window.muify.savePlaybackState(buildPersisted());
      } catch {
        // ignore
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        saveDueAtRef.current = 0;
      }
      flush();
    };
  }, [buildPersisted]);

  useEffect(() => {
    const unsubscribe = window.muify.onMediaKey((key) => {
      if (key === 'playpause') togglePlay();
      else if (key === 'next') next();
      else if (key === 'prev') prev();
      else if (key === 'stop') {
        dispatch({ type: 'SET_PLAYING', playing: false });
        seek(0);
      }
    });
    return unsubscribe;
  }, [togglePlay, next, prev, seek]);

  const upcoming = useMemo(() => upcomingEntries(state), [state.queue, state.currentIndex]);
  const canNext = computeNext(snapshotOf(state), { automatic: false }) !== null;

  const value = useMemo<PlayerContextValue>(
    () => ({
      state,
      currentTrack,
      currentEntry,
      upcoming,
      canNext,
      playContext,
      shufflePlay,
      playTrack,
      togglePlay,
      play,
      pause,
      next,
      prev,
      seek,
      seekBy,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      playNext,
      addToQueue,
      removeFromQueue,
      moveUpcoming,
      clearUpcoming,
      playQueueIndex,
      clearError,
      sleepTimerEndsAt: sleepTimer?.endsAt ?? null,
      sleepTimerAtTrackEnd: sleepTimer?.atTrackEnd ?? false,
      setSleepTimer
    }),
    [
      state,
      currentTrack,
      currentEntry,
      upcoming,
      canNext,
      playContext,
      shufflePlay,
      playTrack,
      togglePlay,
      play,
      pause,
      next,
      prev,
      seek,
      seekBy,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      playNext,
      addToQueue,
      removeFromQueue,
      moveUpcoming,
      clearUpcoming,
      playQueueIndex,
      clearError,
      sleepTimer,
      setSleepTimer
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
