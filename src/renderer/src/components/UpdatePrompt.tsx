import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { shouldDismissUpdateSwipe, shouldShowUpdatePrompt } from '../../../shared/update-core';
import { useNavigation } from '../state/navigation';
import { useUpdates } from '../state/updates';
import { useT } from '../i18n';
import { cx } from '../utils';
import { CloseIcon, DownloadIcon } from './Icons';

const SWIPE_DISTANCE = 56;
const SWIPE_VELOCITY = 520;
const CAPTURE_THRESHOLD = 5;
const VELOCITY_WINDOW_MS = 120;
const LEAVE_DURATION_MS = 180;
const SETTLE_DURATION_MS = 240;
const TOAST_LIFT_GAP = 12;
const DISMISSED_STORAGE_KEY = 'muify.updatePrompt.dismissedVersion';

function readDismissedVersion(): string | null {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function rememberDismissedVersion(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, version);
  } catch {
    // Dismissal is still honored for this session if storage is unavailable.
  }
}

type SwipeDirection = 'down' | 'left' | 'right';

interface DragOffset {
  x: number;
  y: number;
}

interface PointerSample {
  x: number;
  y: number;
  time: number;
}

interface PointerTrack {
  pointerId: number;
  startX: number;
  startY: number;
  samples: PointerSample[];
  captured: boolean;
  moved: boolean;
}

interface LeavingState {
  version: string;
  targetX: number;
  targetY: number;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function opacityForDrag(offset: DragOffset): number {
  const distance = Math.hypot(offset.x, offset.y);
  return 1 - Math.min(0.28, distance / 420);
}

function leavingTarget(direction: SwipeDirection, from: DragOffset): DragOffset {
  if (direction === 'left') return { x: Math.min(from.x - 56, -72), y: from.y + 10 };
  if (direction === 'right') return { x: Math.max(from.x + 56, 72), y: from.y + 10 };
  return { x: from.x * 0.4, y: Math.max(from.y + 48, 64) };
}

function directionFor(dx: number, dy: number, velocityX: number, velocityY: number): SwipeDirection {
  const horizontalPull = Math.abs(dx) + Math.abs(velocityX) * 0.06;
  const downwardPull = dy + Math.max(0, velocityY) * 0.06;
  if (downwardPull >= horizontalPull) return 'down';
  const horizontal = dx !== 0 ? dx : velocityX;
  return horizontal < 0 ? 'left' : 'right';
}

function releaseVelocity(track: PointerTrack, x: number, y: number, now: number): { x: number; y: number } {
  const samples = track.samples;
  samples.push({ x, y, time: now });
  const cutoff = now - VELOCITY_WINDOW_MS;
  let firstIndex = 0;
  while (firstIndex < samples.length - 2 && samples[firstIndex].time < cutoff) firstIndex += 1;
  const first = samples[firstIndex];
  const last = samples[samples.length - 1];
  const elapsed = last.time - first.time;
  if (elapsed < 4) return { x: 0, y: 0 };
  return { x: ((last.x - first.x) / elapsed) * 1000, y: ((last.y - first.y) / elapsed) * 1000 };
}

export function UpdatePrompt() {
  const t = useT();
  const { updateState } = useUpdates();
  const { route, navigate } = useNavigation();
  const result = updateState.result;
  const availableVersion =
    result?.status === 'available' && result.latestVersion && result.asset ? result.latestVersion : null;

  const [dismissedVersion, setDismissedVersion] = useState<string | null>(() => readDismissedVersion());
  const [drag, setDrag] = useState<DragOffset | null>(null);
  const [settling, setSettling] = useState(false);
  const [leaving, setLeaving] = useState<LeavingState | null>(null);
  const [entered, setEntered] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<PointerTrack | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const activeVersion = shouldShowUpdatePrompt(availableVersion, dismissedVersion) ? availableVersion : null;
  const visible = activeVersion !== null;

  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const dismissForVersion = useCallback((version: string) => {
    rememberDismissedVersion(version);
    setDismissedVersion(version);
  }, []);

  // Reset transient gesture state whenever the announced version changes or
  // the update is no longer available, so the prompt never sticks mid-drag or
  // mid-exit.
  useEffect(() => {
    clearLeaveTimer();
    clearSettleTimer();
    dragRef.current = null;
    setLeaving(null);
    setSettling(false);
    setDrag(null);
    setEntered(false);
  }, [activeVersion, clearLeaveTimer, clearSettleTimer]);

  useEffect(() => {
    return () => {
      clearLeaveTimer();
      clearSettleTimer();
    };
  }, [clearLeaveTimer, clearSettleTimer]);

  // Lift the toast viewport above the card while it is on screen.
  useEffect(() => {
    if (!visible) return;
    const node = cardRef.current;
    if (!node) return;
    const root = document.documentElement;
    const measure = () => {
      const height = node.offsetHeight;
      if (height > 0) root.style.setProperty('--update-prompt-lift', `${Math.ceil(height) + TOAST_LIFT_GAP}px`);
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(node);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--update-prompt-lift');
    };
  }, [visible]);

  const settleBack = useCallback(() => {
    clearSettleTimer();
    setDrag(null);
    if (prefersReducedMotion()) {
      setSettling(false);
      return;
    }
    setSettling(true);
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      setSettling(false);
    }, SETTLE_DURATION_MS);
  }, [clearSettleTimer]);

  const beginDismiss = useCallback(
    (direction: SwipeDirection, from: DragOffset = { x: 0, y: 0 }) => {
      if (!activeVersion || leaving) return;
      clearSettleTimer();
      setEntered(true);
      setSettling(false);
      setDrag(null);
      if (prefersReducedMotion()) {
        setLeaving(null);
        dismissForVersion(activeVersion);
        return;
      }
      const target = leavingTarget(direction, from);
      setLeaving({ version: activeVersion, targetX: target.x, targetY: target.y });
      clearLeaveTimer();
      leaveTimerRef.current = window.setTimeout(() => {
        leaveTimerRef.current = null;
        dismissForVersion(activeVersion);
        setLeaving(null);
      }, LEAVE_DURATION_MS);
    },
    [activeVersion, leaving, clearLeaveTimer, clearSettleTimer, dismissForVersion]
  );

  const handleUpdate = () => {
    if (leaving) return;
    if (route.name === 'settings' && route.section === 'updates') {
      document.getElementById('settings-updates')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      navigate({ name: 'settings', section: 'updates' });
    }
    beginDismiss('down');
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (leaving || !activeVersion) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest('button, a, input, select, textarea, [role="button"]')) return;
    clearSettleTimer();
    setSettling(false);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      samples: [{ x: event.clientX, y: event.clientY, time: performance.now() }],
      captured: false,
      moved: false
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = dragRef.current;
    if (!track || track.pointerId !== event.pointerId || leaving) return;
    const dx = event.clientX - track.startX;
    const dy = event.clientY - track.startY;
    if (!track.captured) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < CAPTURE_THRESHOLD) return;
      track.captured = true;
      track.moved = true;
      setEntered(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort; dragging still works over the card.
      }
    }
    const now = performance.now();
    track.samples.push({ x: event.clientX, y: event.clientY, time: now });
    while (track.samples.length > 2 && now - track.samples[0].time > VELOCITY_WINDOW_MS * 2) {
      track.samples.shift();
    }
    setDrag({ x: dx, y: Math.max(0, dy) });
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = dragRef.current;
    if (!track || track.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }
    if (!track.moved) {
      setDrag(null);
      return;
    }
    if (leaving) {
      setDrag(null);
      return;
    }
    const dx = event.clientX - track.startX;
    const dy = Math.max(0, event.clientY - track.startY);
    const velocity = releaseVelocity(track, event.clientX, event.clientY, performance.now());
    if (shouldDismissUpdateSwipe(dx, dy, velocity.x, velocity.y, SWIPE_DISTANCE, SWIPE_VELOCITY)) {
      beginDismiss(directionFor(dx, dy, velocity.x, velocity.y), { x: dx, y: dy });
      return;
    }
    settleBack();
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = dragRef.current;
    if (!track || track.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }
    if (track.moved) settleBack();
  };

  const handleLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = dragRef.current;
    if (!track || track.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (track.moved) settleBack();
  };

  if (!visible || !activeVersion) return null;

  const leavingNow = leaving && leaving.version === activeVersion ? leaving : null;
  const dragging = drag !== null && !leavingNow;
  const transform = leavingNow
    ? `translate3d(${leavingNow.targetX}px, ${leavingNow.targetY}px, 0)`
    : drag
      ? `translate3d(${drag.x}px, ${drag.y}px, 0)`
      : undefined;
  const opacity = leavingNow ? 0 : drag ? opacityForDrag(drag) : undefined;
  const style: CSSProperties = { transform, opacity };
  const className = cx(
    'update-prompt',
    entered && 'update-prompt--entered',
    dragging && 'update-prompt--dragging',
    settling && !dragging && !leavingNow && 'update-prompt--settling',
    leavingNow && 'update-prompt--leaving'
  );

  return (
    <div className="update-prompt-layer">
      <div
        ref={cardRef}
        className={className}
        style={style}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setEntered(true);
        }}
      >
        <span className="update-prompt__icon" aria-hidden="true">
          <DownloadIcon size={19} />
        </span>
        <div className="update-prompt__copy" role="status" aria-live="polite" aria-atomic="true">
          <strong className="update-prompt__title">{t('updatePrompt.title')}</strong>
          <span className="update-prompt__detail">{t('updatePrompt.detail', { version: activeVersion })}</span>
        </div>
        <button type="button" className="btn btn--primary btn--sm update-prompt__action" onClick={handleUpdate}>
          {t('updatePrompt.update')}
        </button>
        <button
          type="button"
          className="update-prompt__dismiss"
          aria-label={t('updatePrompt.dismiss')}
          title={t('updatePrompt.dismissTitle')}
          onClick={() => beginDismiss('down')}
        >
          <CloseIcon size={16} />
        </button>
      </div>
    </div>
  );
}
