import type { QueueEntry, QueueSnapshot, RepeatMode } from './types';

/**
 * Pure playback-queue logic. The renderer reducer and the unit tests both use
 * these functions; nothing here touches the DOM, Audio or Electron.
 */

export type UidFactory = () => string;
export type Rng = () => number;

let fallbackUidCounter = 0;

export function createUid(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `q_${cryptoObj.randomUUID()}`;
  }
  fallbackUidCounter += 1;
  return `q_${Date.now().toString(36)}_${fallbackUidCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export function shuffleItems<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function snapshotOf(state: QueueSnapshot): QueueSnapshot {
  return {
    queue: state.queue,
    currentIndex: state.currentIndex,
    shuffle: state.shuffle,
    repeat: state.repeat
  };
}

function clampStartIndex(length: number, startIndex: number): number {
  if (length <= 0) return -1;
  if (!Number.isFinite(startIndex)) return 0;
  return Math.max(0, Math.min(length - 1, Math.trunc(startIndex)));
}

function entriesFor(trackIds: readonly string[], makeUid: UidFactory): QueueEntry[] {
  return trackIds.filter((id) => typeof id === 'string' && id.length > 0).map((trackId) => ({
    uid: makeUid(),
    trackId
  }));
}

export interface CreateQueueOptions {
  shuffle?: boolean;
  repeat?: RepeatMode;
  makeUid?: UidFactory;
  rng?: Rng;
}

/**
 * Build a fresh queue from an ordered list of track ids. With shuffle enabled
 * the chosen track stays first and the remaining tracks are randomized.
 */
export function createQueue(
  trackIds: readonly string[],
  startIndex = 0,
  options: CreateQueueOptions = {}
): QueueSnapshot {
  const makeUid = options.makeUid ?? createUid;
  const repeat = options.repeat ?? 'off';
  const shuffle = Boolean(options.shuffle);
  const entries = entriesFor(trackIds, makeUid);
  if (entries.length === 0) {
    return { queue: [], currentIndex: -1, shuffle, repeat };
  }
  const start = clampStartIndex(entries.length, startIndex);
  if (!shuffle) {
    return { queue: entries, currentIndex: start, shuffle: false, repeat };
  }
  const selected = entries[start];
  const rest = entries.filter((_, index) => index !== start);
  return {
    queue: [selected, ...shuffleItems(rest, options.rng)],
    currentIndex: 0,
    shuffle: true,
    repeat
  };
}

/**
 * Index that should play next. When `automatic` is true, repeat-one replays
 * the current entry. Returns null when playback should stop.
 */
export function computeNext(state: QueueSnapshot, options: { automatic: boolean }): number | null {
  const { queue, currentIndex, repeat } = state;
  if (queue.length === 0 || currentIndex < 0 || currentIndex >= queue.length) return null;
  if (options.automatic && repeat === 'one') return currentIndex;
  if (currentIndex + 1 < queue.length) return currentIndex + 1;
  if (repeat === 'all') return 0;
  return null;
}

/** Index the "previous" button should jump to (or the current index to restart). */
export function computePrevious(state: QueueSnapshot): number {
  const { queue, currentIndex, repeat } = state;
  if (queue.length === 0 || currentIndex < 0 || currentIndex >= queue.length) return -1;
  if (currentIndex > 0) return currentIndex - 1;
  if (repeat === 'all') return queue.length - 1;
  return currentIndex;
}

/** Toggle shuffle. Turning it on randomizes everything after the current entry. */
export function withShuffle(state: QueueSnapshot, enabled: boolean, rng: Rng = Math.random): QueueSnapshot {
  if (state.shuffle === enabled) return state;
  if (!enabled) return { ...state, shuffle: false };
  if (state.queue.length === 0 || state.currentIndex < 0) {
    return { ...state, shuffle: true };
  }
  const beforeAndCurrent = state.queue.slice(0, state.currentIndex + 1);
  const upcoming = state.queue.slice(state.currentIndex + 1);
  return {
    ...state,
    shuffle: true,
    queue: [...beforeAndCurrent, ...shuffleItems(upcoming, rng)]
  };
}

export function appendToQueue(
  state: QueueSnapshot,
  trackIds: readonly string[],
  makeUid: UidFactory = createUid
): QueueSnapshot {
  const added = entriesFor(trackIds, makeUid);
  if (added.length === 0) return state;
  const queue = [...state.queue, ...added];
  return {
    ...state,
    queue,
    currentIndex: state.currentIndex < 0 ? 0 : state.currentIndex
  };
}

/** Insert tracks right after the current entry. Falls back to starting a queue. */
export function insertPlayNext(
  state: QueueSnapshot,
  trackIds: readonly string[],
  makeUid: UidFactory = createUid
): QueueSnapshot {
  const added = entriesFor(trackIds, makeUid);
  if (added.length === 0) return state;
  if (state.queue.length === 0 || state.currentIndex < 0) {
    return { ...state, queue: added, currentIndex: 0 };
  }
  const insertAt = state.currentIndex + 1;
  return {
    ...state,
    queue: [...state.queue.slice(0, insertAt), ...added, ...state.queue.slice(insertAt)]
  };
}

/** Remove an upcoming entry. Entries at or before the current index are ignored. */
export function removeUpcomingAt(state: QueueSnapshot, index: number): QueueSnapshot {
  if (!Number.isInteger(index) || index <= state.currentIndex || index >= state.queue.length) {
    return state;
  }
  return { ...state, queue: state.queue.filter((_, i) => i !== index) };
}

export function removeUpcoming(state: QueueSnapshot, uid: string): QueueSnapshot {
  const index = state.queue.findIndex((entry) => entry.uid === uid);
  return removeUpcomingAt(state, index);
}

/** Move an upcoming entry to another absolute queue index. */
export function moveUpcoming(state: QueueSnapshot, fromIndex: number, toIndex: number): QueueSnapshot {
  const { queue, currentIndex } = state;
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex <= currentIndex ||
    toIndex <= currentIndex ||
    fromIndex >= queue.length ||
    toIndex >= queue.length ||
    fromIndex === toIndex
  ) {
    return state;
  }
  const next = queue.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return { ...state, queue: next };
}

/** Move an upcoming entry by `delta` positions (used by the up/down buttons). */
export function moveUpcomingBy(state: QueueSnapshot, uid: string, delta: number): QueueSnapshot {
  const fromIndex = state.queue.findIndex((entry) => entry.uid === uid);
  if (fromIndex < 0) return state;
  return moveUpcoming(state, fromIndex, fromIndex + delta);
}

export function clearUpcoming(state: QueueSnapshot): QueueSnapshot {
  if (state.currentIndex < 0) return state;
  if (state.currentIndex >= state.queue.length - 1) return state;
  return { ...state, queue: state.queue.slice(0, state.currentIndex + 1) };
}

/**
 * Drop queue entries whose tracks no longer exist in the library. If the
 * currently playing entry disappeared, playback queue is cleared so the player
 * can stop cleanly instead of pointing at a missing file.
 */
export function pruneQueue(state: QueueSnapshot, validTrackIds: ReadonlySet<string>): QueueSnapshot {
  const current = state.queue[state.currentIndex];
  if (current && !validTrackIds.has(current.trackId)) {
    return { ...state, queue: [], currentIndex: -1 };
  }
  const queue = state.queue.filter((entry) => validTrackIds.has(entry.trackId));
  if (queue.length === state.queue.length) return state;
  if (current) {
    const newIndex = queue.findIndex((entry) => entry.uid === current.uid);
    return { ...state, queue, currentIndex: newIndex };
  }
  return { ...state, queue };
}

export function upcomingEntries(state: QueueSnapshot): QueueEntry[] {
  if (state.currentIndex < 0) return state.queue.slice();
  return state.queue.slice(state.currentIndex + 1);
}

export function currentEntry(state: QueueSnapshot): QueueEntry | null {
  if (state.currentIndex < 0) return null;
  return state.queue[state.currentIndex] ?? null;
}
