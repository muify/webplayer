import { useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { MAX_PLAYLIST_DESCRIPTION, MAX_PLAYLIST_NAME, validatePlaylistFields } from '../../../shared/playlists';
import { compareText, countTracks, formatDuration, normalizeText, playlistDurationMs } from '../../../shared/library';
import { useI18n } from '../i18n';
import { formatLocalLongDuration, formatNumber, songCountLabel } from '../i18n/format';
import { localizePlaylist, playlistValidationMessage } from '../i18n/helpers';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { CoverArt } from './CoverArt';
import { CheckIcon, FolderIcon, PlusIcon, SearchIcon, TrashIcon } from './Icons';
import { DirectUrlModal, LegalSourcesModal, TorrentsModal, TrackInfoModal } from './AcquisitionModals';
import { Modal } from './Modal';
import { cx } from '../utils';

export function ModalHost() {
  const { modal, closeModal } = useUI();
  if (!modal) return null;
  switch (modal.type) {
    case 'createPlaylist':
      return <PlaylistFormModal mode="create" addTrackId={modal.addTrackId} onClose={closeModal} />;
    case 'editPlaylist':
      return <PlaylistFormModal mode="edit" playlistId={modal.playlistId} onClose={closeModal} />;
    case 'deletePlaylist':
      return <DeletePlaylistModal playlistId={modal.playlistId} onClose={closeModal} />;
    case 'addToPlaylist':
      return <AddToPlaylistModal trackId={modal.trackId} onClose={closeModal} />;
    case 'addTracks':
      return <AddTracksModal playlistId={modal.playlistId} onClose={closeModal} />;
    case 'removeFolder':
      return <RemoveFolderModal folderPath={modal.folderPath} onClose={closeModal} />;
    case 'directUrl':
      return (
        <DirectUrlModal
          attachTrackId={modal.attachTrackId}
          initialTitle={modal.title}
          initialArtist={modal.artist}
          initialAlbum={modal.album}
          onClose={closeModal}
        />
      );
    case 'legalSources':
      return <LegalSourcesModal trackId={modal.trackId} onClose={closeModal} />;
    case 'torrents':
      return <TorrentsModal initialQuery={modal.query} onClose={closeModal} />;
    case 'trackInfo':
      return <TrackInfoModal trackId={modal.trackId} onClose={closeModal} />;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Create / edit playlist
// ---------------------------------------------------------------------------

interface PlaylistFormProps {
  mode: 'create' | 'edit';
  playlistId?: string;
  addTrackId?: string;
  onClose: () => void;
}

function PlaylistFormModal({ mode, playlistId, addTrackId, onClose }: PlaylistFormProps) {
  const { t } = useI18n();
  const { playlists, createPlaylist, updatePlaylist, suggestPlaylistName } = useLibrary();
  const { navigate } = useNavigation();
  const { toast } = useToast();
  const formId = useId();
  const existing = mode === 'edit' ? playlists.find((playlist) => playlist.id === playlistId) : undefined;
  const [name, setName] = useState(existing?.name ?? suggestPlaylistName());
  const [description, setDescription] = useState(existing?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (mode === 'edit' && !existing) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const validation = validatePlaylistFields(name, description);
    const validationError = playlistValidationMessage(t, name, description);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setBusy(true);
    if (mode === 'create') {
      const created = await createPlaylist({ name, description, addTrackId });
      setBusy(false);
      if (created) {
        onClose();
        navigate({ name: 'playlist', id: created.id });
        toast(addTrackId ? t('modal.createdWithTrack', { name: created.name }) : t('modal.created', { name: created.name }), 'success');
      }
      return;
    }
    if (existing) {
      const ok = await updatePlaylist(existing.id, { name, description });
      setBusy(false);
      if (ok) {
        onClose();
        toast(t('modal.updated'), 'success');
      }
    }
  };

  return (
    <Modal
      title={mode === 'create' ? t('modal.createPlaylistTitle') : t('modal.editPlaylistTitle')}
      description={mode === 'create' ? t('modal.createPlaylistDesc') : t('modal.editPlaylistDesc')}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={formId} className="btn btn--primary" disabled={busy || name.trim().length === 0}>
            {busy ? t('common.saving') : mode === 'create' ? t('modal.createPlaylistTitle') : t('modal.saveChanges')}
          </button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field__label">{t('modal.name')}</span>
          <input
            className={cx('input', error && 'input--invalid')}
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            maxLength={MAX_PLAYLIST_NAME + 20}
            placeholder={t('modal.playlistNamePlaceholder')}
            autoComplete="off"
            spellCheck={false}
            data-autofocus
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${formId}-error` : undefined}
          />
        </label>
        <label className="field">
          <span className="field__label">
            {t('modal.description')} <span className="field__optional">{t('modal.optional')}</span>
          </span>
          <textarea
            className="input textarea"
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              if (error) setError(null);
            }}
            rows={3}
            maxLength={MAX_PLAYLIST_DESCRIPTION + 40}
            placeholder={t('modal.playlistDescPlaceholder')}
          />
          <span className="field__hint">
            {description.trim().length}/{MAX_PLAYLIST_DESCRIPTION}
          </span>
        </label>
        {error ? (
          <p id={`${formId}-error`} className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Delete playlist
// ---------------------------------------------------------------------------

function DeletePlaylistModal({ playlistId, onClose }: { playlistId: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { playlists, tracksById, deletePlaylist } = useLibrary();
  const { route, navigate } = useNavigation();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const playlist = playlists.find((item) => item.id === playlistId);
  if (!playlist) return null;
  const count = countTracks(playlist.trackIds, tracksById);

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await deletePlaylist(playlist.id);
    setBusy(false);
    if (!ok) return;
    onClose();
    if (route.name === 'playlist' && route.id === playlist.id) navigate({ name: 'home' });
    toast(t('modal.deleted', { name: playlist.name }), 'info');
  };

  return (
    <Modal
      title={t('modal.deletePlaylistTitle')}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy} data-autofocus>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--danger" onClick={handleDelete} disabled={busy}>
            <TrashIcon size={16} />
            {busy ? t('modal.deleting') : t('modal.deletePlaylistButton')}
          </button>
        </>
      }
    >
      <div className="confirm-box">
        <span className="confirm-box__icon confirm-box__icon--danger" aria-hidden="true">
          <TrashIcon size={22} />
        </span>
        <p>{t('modal.deletePlaylistBody', { name: localizePlaylist(playlist, t).name, songs: songCountLabel(t, language, count) })}</p>
      </div>
      <p className="modal-note">{t('modal.deletePlaylistNote')}</p>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Add a track to a playlist
// ---------------------------------------------------------------------------

function AddToPlaylistModal({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { tracksById, playlists, addTracksToPlaylist, coverIdsForPlaylist } = useLibrary();
  const { openModal } = useUI();
  const { toast } = useToast();
  const [filter, setFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const track = tracksById[trackId];
  if (!track) return null;
  const normalizedFilter = normalizeText(filter);
  const visible = playlists.filter((playlist) =>
    normalizedFilter.length === 0 ? true : normalizeText(playlist.name).includes(normalizedFilter)
  );

  const handleChoose = async (playlistId: string) => {
    const playlist = playlists.find((item) => item.id === playlistId);
    if (!playlist || busyId) return;
    const shown = localizePlaylist(playlist, t);
    setBusyId(playlistId);
    const added = await addTracksToPlaylist(playlistId, [track.id]);
    setBusyId(null);
    onClose();
    toast(
      added > 0
        ? t('modal.addedToPlaylist', { title: track.title, playlist: shown.name })
        : t('modal.alreadyInPlaylist', { title: track.title, playlist: shown.name }),
      added > 0 ? 'success' : 'info'
    );
  };

  return (
    <Modal
      title={t('modal.addToPlaylistTitle')}
      description={t('modal.addToPlaylistDesc')}
      onClose={onClose}
      size="sm"
      footer={
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          {t('common.done')}
        </button>
      }
    >
      <div className="picker-context">
        <CoverArt kind="track" coverId={track.coverId} seed={track.album} className="picker-context__art" />
        <div className="picker-context__text">
          <span className="picker-context__title">{track.title}</span>
          <span className="picker-context__sub">
            {track.artist} · {track.album}
          </span>
        </div>
      </div>
      <button
        type="button"
        className="picker-new"
        data-autofocus
        onClick={() => openModal({ type: 'createPlaylist', addTrackId: track.id })}
      >
        <span className="picker-new__icon" aria-hidden="true">
          <PlusIcon size={20} />
        </span>
        <span className="picker-new__text">
          <span className="picker-new__title">{t('modal.newPlaylist')}</span>
          <span className="picker-new__sub">{t('modal.newPlaylistSub')}</span>
        </span>
      </button>
      {playlists.length > 5 ? (
        <div className="picker-search">
          <SearchIcon size={18} className="picker-search__icon" />
          <input
            className="picker-search__input"
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t('modal.findPlaylist')}
            aria-label={t('modal.findPlaylist')}
            spellCheck={false}
          />
        </div>
      ) : null}
      {playlists.length === 0 ? (
        <p className="picker-empty">{t('modal.noPlaylistsYet')}</p>
      ) : visible.length === 0 ? (
        <p className="picker-empty">{t('modal.noPlaylistsMatch', { query: filter.trim() })}</p>
      ) : (
        <ul className="picker-list" aria-label={t('modal.yourPlaylists')}>
          {visible.map((playlist) => {
            const includes = playlist.trackIds.includes(track.id);
            const count = countTracks(playlist.trackIds, tracksById);
            return (
              <li key={playlist.id}>
                <button
                  type="button"
                  className="picker-row"
                  onClick={() => handleChoose(playlist.id)}
                  disabled={busyId !== null}
                >
                  <CoverArt
                    kind="playlist"
                    coverIds={coverIdsForPlaylist(playlist)}
                    seed={playlist.id}
                    className="picker-row__art"
                  />
                  <span className="picker-row__text">
                    <span className="picker-row__title">{localizePlaylist(playlist, t).name}</span>
                    <span className="picker-row__sub">{songCountLabel(t, language, count)}</span>
                  </span>
                  <span className={cx('picker-row__mark', includes && 'picker-row__mark--on')} aria-hidden="true">
                    {includes ? <CheckIcon size={18} /> : <PlusIcon size={18} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Add / remove tracks on a playlist
// ---------------------------------------------------------------------------

function AddTracksModal({ playlistId, onClose }: { playlistId: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { playlists, tracks, tracksById, addTracksToPlaylist, removeTrackFromPlaylist } = useLibrary();
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const sortedTracks = useMemo(
    () => tracks.slice().sort((a, b) => compareText(a.title, b.title)),
    [tracks]
  );
  const normalizedQuery = normalizeText(query);
  const visible = useMemo(() => {
    if (normalizedQuery.length === 0) return sortedTracks;
    const tokens = normalizedQuery.split(' ').filter(Boolean);
    return sortedTracks.filter((track) => {
      const haystack = normalizeText(`${track.title} ${track.artist} ${track.album} ${track.genre ?? ''}`);
      return tokens.every((token) => haystack.includes(token));
    });
  }, [normalizedQuery, sortedTracks]);

  const playlist = playlists.find((item) => item.id === playlistId);
  if (!playlist) return null;
  const inPlaylist = new Set(playlist.trackIds);
  const count = countTracks(playlist.trackIds, tracksById);
  const duration = playlistDurationMs(playlist.trackIds, tracksById);
  const shown = visible.slice(0, 200);

  const toggle = async (trackId: string, title: string) => {
    if (busyId) return;
    setBusyId(trackId);
    if (inPlaylist.has(trackId)) {
      const ok = await removeTrackFromPlaylist(playlist.id, trackId);
      if (ok) setStatus(t('modal.removedTrack', { title }));
    } else {
      const added = await addTracksToPlaylist(playlist.id, [trackId]);
      if (added > 0) setStatus(t('modal.addedTrack', { title }));
    }
    setBusyId(null);
  };

  return (
    <Modal
      title={t('modal.addTracksTitle')}
      description={`${localizePlaylist(playlist, t).name} · ${songCountLabel(t, language, count)}${count > 0 && duration > 0 ? ` · ${formatLocalLongDuration(t, language, duration)}` : ''}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <span className="modal__footer-note" aria-live="polite">
            {status || t('modal.addTracksStatus')}
          </span>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            {t('common.done')}
          </button>
        </>
      }
    >
      <div className="picker-search picker-search--sticky">
        <SearchIcon size={18} className="picker-search__icon" />
        <input
          className="picker-search__input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('modal.addTracksSearch')}
          aria-label={t('modal.addTracksSearchAria')}
          spellCheck={false}
          data-autofocus
        />
      </div>
      {tracks.length === 0 ? (
        <p className="picker-empty">{t('modal.addTracksEmptyLibrary')}</p>
      ) : shown.length === 0 ? (
        <p className="picker-empty">{t('modal.addTracksNoMatch', { query: query.trim() })}</p>
      ) : (
        <>
          <ul className="picker-list picker-list--tracks" aria-label={t('modal.librarySongsAria')}>
            {shown.map((track) => {
              const selected = inPlaylist.has(track.id);
              return (
                <li key={track.id}>
                  <button
                    type="button"
                    className={cx('picker-row picker-row--track', selected && 'picker-row--selected')}
                    aria-pressed={selected}
                    aria-label={selected ? t('modal.removeTrackAria', { title: track.title, artist: track.artist }) : t('modal.addTrackAria', { title: track.title, artist: track.artist })}
                    onClick={() => void toggle(track.id, track.title)}
                    disabled={busyId === track.id}
                  >
                    <CoverArt kind="track" coverId={track.coverId} seed={track.album} className="picker-row__art" />
                    <span className="picker-row__text">
                      <span className="picker-row__title">{track.title}</span>
                      <span className="picker-row__sub">
                        {track.artist} · {track.album}
                      </span>
                    </span>
                    <span className="picker-row__duration">{formatDuration(track.durationMs)}</span>
                    <span className={cx('picker-row__check', selected && 'picker-row__check--on')} aria-hidden="true">
                      {selected ? <CheckIcon size={16} /> : <PlusIcon size={16} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {visible.length > shown.length ? (
            <p className="picker-more">
              {t('modal.showingFirst', {
                shown: formatNumber(language, shown.length),
                total: formatNumber(language, visible.length)
              })}
            </p>
          ) : null}
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Remove a music folder
// ---------------------------------------------------------------------------

function RemoveFolderModal({ folderPath, onClose }: { folderPath: string; onClose: () => void }) {
  const { t, language } = useI18n();
  const { removeFolder, library } = useLibrary();
  const [busy, setBusy] = useState(false);
  const folder = library.folders.find((item) => item.path === folderPath);
  const prefix = folderPath.endsWith('/') ? folderPath : `${folderPath}/`;
  const trackCount = Object.values(library.tracks).filter((track) => track.path === folderPath || track.path.startsWith(prefix)).length;

  const handleRemove = async () => {
    if (busy) return;
    setBusy(true);
    await removeFolder(folderPath);
    setBusy(false);
    onClose();
  };

  return (
    <Modal
      title={t('modal.removeFolderTitle')}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy} data-autofocus>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--danger" onClick={handleRemove} disabled={busy}>
            <FolderIcon size={16} />
            {busy ? t('modal.removing') : t('modal.removeFolderButton')}
          </button>
        </>
      }
    >
      <div className="folder-chip folder-chip--wrap">
        <FolderIcon size={18} />
        <span className="selectable">{folder?.path ?? folderPath}</span>
      </div>
      <p className="modal-paragraph">
        {t('modal.removeFolderBody', { songs: songCountLabel(t, language, trackCount) })}
      </p>
      <p className="modal-note">{t('modal.removeFolderNote')}</p>
    </Modal>
  );
}
