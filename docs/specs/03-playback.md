# 03 — Playback, Queue, Lyrics and Media Integration

## Playable source resolution

- **PLAY-01** Before playing a track, resolve audio in this order:
  1. Local file at `track.path` (exists and readable) → serve via app media protocol with
     HTTP Range support.
  2. Downloaded copy belonging to a cloud/remote track (local path already stored) → local.
  3. Cloud-linked track with `audioAvailable` and connected cloud provider → stream with
     provider auth and Range support.
  4. Otherwise the track is **not playable**. Do not pass metadata-only rows to the audio
     engine. UI shows the track's status and offers the relevant acquisition action
     (download, smart download, attach file, open source).
- **PLAY-02** Playable state MUST update reactively when settings change (cloud
  connected/disconnected, downloads complete, files deleted/missing).
- **PLAY-03** Local/remote media is addressed by validated IDs through app-owned URLs
  (`muify://audio/<trackId>` etc.), never by exposing arbitrary filesystem paths or tokens
  to renderer URLs. Range requests (`bytes=…`) return 206 with correct
  `Content-Range`/`Accept-Ranges` and support HEAD.
- **PLAY-04** On decode/read/network failure: show a clear error, mark the track failed for
  this attempt and **auto-skip to the next playable track**; stop after consecutive failures
  (guard against loops, e.g. entire queue broken). Never crash or hang the queue.

## Queue model

- Queue entries are `{ uid, trackId }`; `uid` makes duplicate tracks in the queue
  independent. State persists `{ queue, currentIndex, shuffle, repeat, volume, muted,
  positionMs, recentlyPlayed }` (`PersistedPlaybackState v1`).

- **PLAY-05** Queue operations: play now (single track/list with context), Play next (insert
  after current), Add to queue (append), remove entry, move/reorder entry, jump to entry,
  replace queue, clear queue/manual-added section.
- **PLAY-06** **Shuffle** is deterministic given a seed/order: toggling on randomises
  upcoming order while keeping the current track; toggling off restores original queue
  order (or documented consistent order) and preserves current position. Next/previous in
  shuffle follow the shuffled order and history.
- **PLAY-07** **Repeat** modes `off`, `all`, `one`: `one` repeats current track; `all`
  wraps at end; `off` stops at end (queue remains). Previous after >3 s seeks to start,
  otherwise goes to previous track.
- **PLAY-08** Queue must show the source context (album/playlist/mix/artist/search) and
  keep context metadata so "up next" can be rebuilt where applicable.
- **PLAY-09** Volume 0–1 with mute toggle; persist; media keys and OS volume changes update
  UI. Persist playback position and restore on next launch in a safe paused state.
- **PLAY-10** Queue size limit accommodates very large libraries (at least 100,000
  entries) with bounded render cost in UI.

## Gapless playback and lossless audio quality

- **PLAY-11** Gapless playback is on by default and has no crossfade, fade-in/out or overlap
  option. **Lossless audio quality** (Settings → Playback & downloads, default on) decodes
  each track at its native sample rate, preserving channels and bit depth when the queue shares
  one format and sample rate; consecutive tracks trim edge near-silence at the native format and
  transition sample-continuously so medleys join without dead air. A mixed-format or mixed-rate
  queue automatically uses the normalized seamless medley pipeline below so every transition
  stays sample-continuous. A queue that mixes downloaded tracks with cloud-streamed tracks runs
  all tracks through the same decoded Web Audio timeline (cloud tracks are fetched/decoded and
  prefetched immediately) so cloud → downloaded and downloaded → cloud boundaries are not cut by
  an engine switch; cloud-only queues keep progressive media-element streaming. Turning Lossless
  audio quality off uses the normalized pipeline for every queue.
- **PLAY-12** In normalized mode (Lossless audio quality off or mixed-format queue), fold mono to both channels
  and fold 3–16 channel layouts down to stereo with the Android matrix (front L/R at 1.0,
  center and surrounds at −3 dB 0.70710677, LFE at 0.5, extra channels split 0.5/0.5),
  clamping to full scale. Source decoder gapless metadata (LAME/Xing/Opus) trims encoder
  delay/padding first. In lossless mode, mono and stereo stay untouched; >2-channel sources
  are folded to stereo only when the destination cannot expose all channels.
- **PLAY-13** Trim only edge near-silence at each track boundary in both modes
  (threshold −45 dBFS / 184 in signed 16-bit, checked across every channel): remove leading
  near-silence completely with **no** pre-roll (0 ms); shorten trailing near-silence only when
  the run is at least 120 ms, keeping a 35 ms tail; preserve every internal silence unchanged.
  In lossless mode trimming is applied to the native decoded buffer so sample rate, channel
  layout and bit depth are never changed; an entirely silent lossless stream keeps its full
  duration. In normalized mode all-silent streams report no playable frames.
- **PLAY-14** Schedule consecutive same-format tracks on one shared output timeline: decode/
  preload the next queue entry ahead of time and start its audio source at the exact context
  time the current source ends, with no pause/prepare/flush or gain fade between items. Mono
  and stereo sibling tracks share the stereo destination and are scheduled back-to-back; a
  different sample rate or multichannel layout starts a fresh context/timeline at the boundary.
  The next item stays pre-scheduled until its boundary; seek, queue edits, pause/resume and
  speed changes cancel and reschedule without breaking position/state. Repeat-one and
  repeat-all transitions remain seamless within the same format. Cloud-streamed tracks in a
  mixed downloaded/cloud queue are fetched in full and prefetched immediately when they are the
  next item, so a streamed track → downloaded track boundary uses the same pre-scheduled
  timeline; a cloud-only queue or an over-budget track may use progressive media-element
  streaming instead. If the next entry is unplayable, report the error and skip it with a
  bounded loop guard.
- **PLAY-15** Gapless scheduling MUST NOT break seeking, accurate position display, queue
  skip/previous, sleep-timer end-of-track pause, or track-end history recording. Position
  resets for the newly active track at the boundary. One audio-engine abstraction owns
  current/next sources, shared volume/equalizer/normalisation chain, speed and output;
  the UI binds to it, not raw media elements. Media protocol responses used by Web Audio
  MUST include CORS headers so decoded playback is never silenced as cross-origin tainted.
- **PLAY-15a** Track projected decoded float32 PCM (duration × sample rate × channels × 4).
  When the active plus next track would exceed the 512 MB budget, skip early next-track
  prefetch; when one track alone exceeds it, stream that track through an HTMLAudioElement
  routed into the same Web Audio chain instead of materializing a full decoded buffer.

## Sound controls

- **PLAY-16** Playback speed 0.5×–2× (step 0.05 or presets) persisted as default preference
  and adjustable in Now Playing; preserve pitch where the platform's audio API supports
  time-stretching (otherwise document that pitch follows speed).
- **PLAY-17** Normalize volume (loudness/ReplayGain-style leveling or compressor fallback)
  toggle applies consistently to all tracks and persists.
- **PLAY-18** Equalizer presets: `flat`, `bass`, `rock`, `pop`, `vocal`, `electronic`;
  applied via Web Audio Biquad filters on supported platforms, with bypass fallback when
  unavailable. Preset persists in settings.
- **PLAY-19** Sleep timer (15/30/45/60 min or end-of-track) pauses playback when expired and
  is cancellable; not persisted across restart unless explicitly stated.
- **PLAY-20** Output device selection: desktop shows current/system default output info;
  browser/Electron uses system default unless platform API supports sink selection. Never
  claim device switching that is not implemented.

## Lyrics

- **LYR-01** Lyrics resolution order: embedded track lyrics (when present) → online provider
  (LRCLIB) lookup by artist/title/album/duration → "no lyrics" state. Online lookup is
  cached in memory (bounded LRU, e.g. 32 entries) and may be persisted.
- **LYR-02** Parse LRC timestamps into ordered lines; support multiple timestamps, metadata
  tags, optional translation/plain text. Choose the best candidate by artist/title match
  and closest duration (±2 s preferred, then ±5 s), rejecting instrumentals for normal
  tracks unless marked.
- **LYR-03** Synced mode highlights current line based on playback time, auto-scrolls
  smoothly, and lets the user tap a line to seek. Plain mode shows readable text. Show
  provider attribution and retry on error; handle instrumental (`instrumental: true`) with
  an explanatory empty state.
- **LYR-04** Lyrics panel MUST keep working offline for embedded lyrics; online fetch
  failures never interrupt playback.

## Media keys, OS integration and metadata

- **PLAY-21** Play/pause, next, previous and stop MUST work from hardware media keys and
  system media controls. Register global shortcuts where platform permits and add a
  focused-window key fallback (e.g. Electron `before-input-event`) so keys work even when
  registration is denied; skip standard inputs/text fields.
- **PLAY-22** Publish now-playing metadata to the OS media session/MPRIS/Now Playing:
  title, artist, album, artwork, duration, playback state, position; handle play, pause,
  next, previous, seek, stop actions from OS controls. Clear metadata on stop/close.
- **PLAY-23** Update OS taskbar/dock badge/progress only where supported and tied to the
  installed desktop identity (see platform spec).
- **PLAY-24** Handle audio output interruption/focus loss gracefully on mobile; resume
  per platform policy.
- **PLAY-25** Media keys/actions MUST not fire while a modal text field/dialog owns the
  key where it would conflict with text editing.

## Player UI state contract

- **PLAY-25** UI state exposes: current entry/track, isPlaying, isBuffering/isLoading,
  durationMs, positionMs, volume, muted, shuffle, repeat, queue, queue source, error.
- **PLAY-26** Recording history happens once when a track becomes the active playing track
  (not on every resume). Downloaded audio updates the downloaded state and playlists
  immediately after the download is imported into the library.
- **PLAY-27** Keyboard/mouse on seek slider updates position optimistically (scrubbing)
  and commits accurately on release; range slider supports keyboard arrows and has
  accessible current/max labels.
- **PLAY-28** On app quit, persist queue/current/position and flush audio state; on restart
  restore queue and position paused, never autoplay unexpectedly without user action.
