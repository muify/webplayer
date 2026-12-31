import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BootstrapData, CloudConfigureInput, DirectUrlInput, SettingsPatch } from '../../../shared/api';
import { planMissingDownloads } from '../../../shared/cloud';
import type { CloudStatus, StreamCacheStatus } from '../../../shared/cloud';
import type {
  AccountAuthResult,
  AccountCaptchaResult,
  AccountDeviceStartResult,
  AccountLoginInput,
  AccountRegisterInput,
  AccountStatus
} from '../../../shared/account';
import type { TelegramStatus } from '../../../shared/telegram';
import type { ImportResult, ImportStatus } from '../../../shared/spotify-import';
import type { HistoryState } from '../../../shared/history';
import type {
  AlbumTracklistResult,
  ArtistProfile,
  EnrichmentState,
  EnrichmentSummary
} from '../../../shared/enrichment';
import type { CatalogAlbum, CatalogArtist, CatalogTrackHit } from '../../../shared/catalog';
import { warmSearchIndex } from '../../../shared/search';
import {
  addTracksToPlaylist as addTracksPure,
  createPlaylist as createPlaylistPure,
  deletePlaylist as deletePlaylistPure,
  movePlaylistTrack as movePlaylistTrackPure,
  nextPlaylistName as nextPlaylistNamePure,
  removeTrackFromPlaylist as removeTrackPure,
  setPlaylistPinned as setPlaylistPinnedPure,
  setTrackLiked,
  sortPlaylistTracks,
  updatePlaylistDetails as updatePlaylistPure,
  validatePlaylistFields
} from '../../../shared/playlists';
import type { PlaylistSortMode } from '../../../shared/playlists';
import {
  getAlbums,
  getArtists,
  getGenres,
  getLibraryStats,
  getMixes,
  playlistCoverIds
} from '../../../shared/library';
import type {
  Album,
  Artist,
  LibraryData,
  LibraryTab,
  Playlist,
  PlaylistsData,
  Settings,
  Track
} from '../../../shared/types';
import { cleanErrorMessage } from '../utils';
import { useToast } from './toast';
import { useI18n } from '../i18n';
import { formatNumber } from '../i18n/format';
import { playlistValidationMessage } from '../i18n/helpers';
import { localizeBackendMessage } from '../i18n/backend';

interface PlaylistMutationResult {
  ok: boolean;
  data: PlaylistsData;
}

interface FormActionResult {
  ok: boolean;
  error?: string;
}

interface ImportActionResult {
  ok: boolean;
  canceled?: boolean;
  result?: ImportResult;
  error?: string;
}

interface LibraryContextValue {
  library: LibraryData;
  tracksById: Record<string, Track>;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  mixes: ReturnType<typeof getMixes>;
  genres: ReturnType<typeof getGenres>;
  stats: ReturnType<typeof getLibraryStats>;
  playlistsData: PlaylistsData;
  playlists: Playlist[];
  settings: Settings;
  isAddingFolder: boolean;
  isLiked: (trackId: string) => boolean;
  likedCount: number;
  cloud: CloudStatus;
  account: AccountStatus;
  telegram: TelegramStatus;
  imports: ImportStatus;
  history: HistoryState;
  enrichment: EnrichmentState;
  isTrackPlayable: (track: Track | null | undefined) => boolean;
  hasLocalFile: (track: Track | null | undefined) => boolean;
  updateSettings: (patch: SettingsPatch) => Promise<boolean>;
  pinPlaylist: (id: string, pinned: boolean) => Promise<boolean>;
  sortPlaylist: (id: string, mode: PlaylistSortMode) => Promise<boolean>;
  movePlaylistTrack: (id: string, fromIndex: number, toIndex: number) => Promise<boolean>;
  addRecentSearch: (query: string) => Promise<void>;
  removeRecentSearch: (query: string) => Promise<void>;
  clearRecentSearches: () => Promise<void>;
  verifyLibraryFiles: () => Promise<{ checked: number; missing: number; unreadable: number } | null>;
  ensureAlbumTracklist: (albumId: string, force?: boolean) => Promise<AlbumTracklistResult | null>;
  enrichArtist: (artistId: string, nameHint?: string | null, force?: boolean) => Promise<ArtistProfile | null>;
  enrichTrack: (trackId: string, force?: boolean) => Promise<boolean>;
  enrichLibraryMissing: (force?: boolean) => Promise<EnrichmentSummary | null>;
  cancelEnrichment: () => Promise<void>;
  materializeCatalogTrack: (hit: CatalogTrackHit) => Promise<string | null>;
  ensureCatalogAlbum: (album: CatalogAlbum) => Promise<string | null>;
  ensureCatalogArtist: (artist: CatalogArtist) => Promise<string | null>;
  smartDownload: (trackId: string) => Promise<boolean>;
  smartDownloadTracks: (trackIds: string[], limit?: number) => Promise<void>;
  downloadDirectUrl: (input: DirectUrlInput) => Promise<boolean>;
  enqueueTrackDownload: (trackId: string) => Promise<boolean>;
  addFolders: (paths?: string[]) => Promise<boolean>;
  removeFolder: (folderPath: string) => Promise<void>;
  rescan: () => Promise<void>;
  createPlaylist: (input: { name: string; description: string; addTrackId?: string }) => Promise<Playlist | null>;
  updatePlaylist: (id: string, input: { name: string; description: string }) => Promise<boolean>;
  deletePlaylist: (id: string) => Promise<boolean>;
  addTracksToPlaylist: (id: string, trackIds: string[]) => Promise<number>;
  removeTrackFromPlaylist: (id: string, trackId: string) => Promise<boolean>;
  toggleLiked: (trackId: string) => Promise<boolean>;
  setAutoCheckUpdates: (enabled: boolean) => Promise<boolean>;
  configureCloud: (input: CloudConfigureInput) => Promise<FormActionResult>;
  setCloudIncludeUnavailableTracks: (value: boolean) => Promise<boolean>;
  syncCloud: () => Promise<boolean>;
  cancelCloudSync: () => Promise<boolean>;
  disconnectCloud: () => Promise<boolean>;
  getAccountCaptcha: () => Promise<AccountCaptchaResult>;
  registerAccount: (input: AccountRegisterInput) => Promise<AccountAuthResult>;
  loginAccount: (input: AccountLoginInput) => Promise<AccountAuthResult>;
  startAccountDeviceFlow: () => Promise<AccountDeviceStartResult>;
  cancelAccountDeviceFlow: () => Promise<boolean>;
  openAccountDevicePage: () => Promise<boolean>;
  signOutAccount: () => Promise<boolean>;
  refreshAccount: () => Promise<boolean>;
  downloadCloudTrack: (trackId: string) => Promise<boolean>;
  downloadMissingTracks: (trackIds: string[]) => Promise<void>;
  requestCloudTrack: (trackId: string) => Promise<boolean>;
  requestCloudAlbum: (albumId: string) => Promise<boolean>;
  requestCloudArtist: (artistId: string) => Promise<boolean>;
  streamCacheStatus: () => Promise<StreamCacheStatus | null>;
  clearStreamCache: () => Promise<boolean>;
  connectTelegram: (token: string) => Promise<FormActionResult>;
  setTelegramServerUrl: (url: string) => Promise<FormActionResult>;
  setTelegramProxyUrl: (url: string) => Promise<FormActionResult>;
  syncTelegram: () => Promise<boolean>;
  disconnectTelegram: () => Promise<boolean>;
  importSpotifyBackups: (mode: 'files' | 'folder') => Promise<ImportActionResult>;
  suggestPlaylistName: () => string;
  coverIdsForPlaylist: (playlist: Playlist) => string[];
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function useLibrary(): LibraryContextValue {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibrary must be used inside LibraryProvider');
  return value;
}

function makePlaylistId(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function LibraryProvider({ initial, children }: { initial: BootstrapData; children: ReactNode }) {
  const { toast } = useToast();
  const { t, language, setLanguage } = useI18n();
  const [library, setLibrary] = useState<LibraryData>(initial.library);
  const [playlistsData, setPlaylistsData] = useState<PlaylistsData>(initial.playlists);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [cloud, setCloud] = useState<CloudStatus>(initial.cloud);
  const [account, setAccount] = useState<AccountStatus>(initial.account);
  const [telegram, setTelegram] = useState<TelegramStatus>(initial.telegram);
  const [imports, setImports] = useState<ImportStatus>(initial.imports);
  const [history, setHistory] = useState<HistoryState>(initial.history);
  const [enrichment, setEnrichment] = useState<EnrichmentState>(initial.enrichment);
  const [isAddingFolder, setIsAddingFolder] = useState(false);
  const playlistsRef = useRef(playlistsData);
  playlistsRef.current = playlistsData;
  const accountRef = useRef(account);
  accountRef.current = account;

  // Keep the renderer language (and <html lang dir>) in sync with the saved setting.
  useEffect(() => {
    setLanguage(settings.language);
  }, [settings.language, setLanguage]);

  useEffect(() => {
    const offLibrary = window.muify.onLibraryUpdated((updated) => {
      setLibrary(updated);
    });
    const offPlaylists = window.muify.onPlaylistsUpdated((updated) => {
      playlistsRef.current = updated;
      setPlaylistsData(updated);
    });
    const offCloud = window.muify.onCloudState((status) => {
      setCloud(status);
    });
    const offAccount = window.muify.onAccountState((status) => {
      setAccount(status);
    });
    const offTelegram = window.muify.onTelegramState((status) => {
      setTelegram(status);
    });
    const offImports = window.muify.onImportsState((status) => {
      setImports(status);
    });
    const offHistory = window.muify.onHistoryState((state) => {
      setHistory(state);
    });
    const offEnrichment = window.muify.onEnrichmentState((state) => {
      setEnrichment(state);
    });
    return () => {
      offLibrary();
      offPlaylists();
      offCloud();
      offAccount();
      offTelegram();
      offImports();
      offHistory();
      offEnrichment();
    };
  }, [toast]);


  const commitPlaylists = useCallback(
    async (updater: (current: PlaylistsData) => PlaylistsData): Promise<PlaylistMutationResult> => {
      const previous = playlistsRef.current;
      const next = updater(previous);
      if (next === previous) return { ok: true, data: previous };
      playlistsRef.current = next;
      setPlaylistsData(next);
      try {
        const saved = await window.muify.savePlaylists(next);
        if (playlistsRef.current === next) {
          playlistsRef.current = saved;
          setPlaylistsData(saved);
        }
        return { ok: true, data: saved };
      } catch (error) {
        if (playlistsRef.current === next) {
          playlistsRef.current = previous;
          setPlaylistsData(previous);
        }
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.playlistSaveError'))), 'error');
        return { ok: false, data: previous };
      }
    },
    [toast, t, language ]
  );

  const addFolders = useCallback(
    async (paths?: string[]): Promise<boolean> => {
      setIsAddingFolder(true);
      try {
        const updated = await window.muify.addFolders(paths);
        setLibrary(updated);
        const addedCount = updated.folders.length - library.folders.length;
        if (addedCount > 0) {
          toast(
            addedCount > 1
              ? t('state.foldersAdded', { count: formatNumber(language, addedCount) })
              : t('state.folderAdded'),
            'success'
          );
        }
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.folderAddError'))), 'error');
        return false;
      } finally {
        setIsAddingFolder(false);
      }
    },
    [library.folders.length, toast, t, language ]
  );

  const removeFolder = useCallback(
    async (folderPath: string): Promise<void> => {
      try {
        const updated = await window.muify.removeFolder(folderPath);
        setLibrary(updated);
        toast(t('state.folderRemoved'), 'info');
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.folderRemoveError'))), 'error');
      }
    },
    [toast, t, language ]
  );

  const rescan = useCallback(async (): Promise<void> => {
    try {
      await window.muify.rescan();
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.rescanError'))), 'error');
    }
  }, [toast, t, language ]);

  const createPlaylist = useCallback(
    async (input: { name: string; description: string; addTrackId?: string }): Promise<Playlist | null> => {
      const validation = validatePlaylistFields(input.name, input.description);
      const validationError = playlistValidationMessage(t, input.name, input.description);
      if (validationError) {
        toast(validationError, 'error');
        return null;
      }
      let created: Playlist | null = null;
      const result = await commitPlaylists((current) => {
        const createdResult = createPlaylistPure(current, {
          id: makePlaylistId(),
          name: input.name,
          description: input.description
        });
        created = createdResult.playlist;
        let next = createdResult.data;
        if (input.addTrackId) next = addTracksPure(next, createdResult.playlist.id, [input.addTrackId]);
        return next;
      });
      return result.ok ? created : null;
    },
    [commitPlaylists, toast, t, language ]
  );

  const updatePlaylist = useCallback(
    async (id: string, input: { name: string; description: string }): Promise<boolean> => {
      const validation = validatePlaylistFields(input.name, input.description);
      const validationError = playlistValidationMessage(t, input.name, input.description);
      if (validationError) {
        toast(validationError, 'error');
        return false;
      }
      const result = await commitPlaylists((current) => updatePlaylistPure(current, id, input));
      return result.ok;
    },
    [commitPlaylists, toast, t, language ]
  );

  const deletePlaylist = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await commitPlaylists((current) => deletePlaylistPure(current, id));
      return result.ok;
    },
    [commitPlaylists]
  );

  const addTracksToPlaylist = useCallback(
    async (id: string, trackIds: string[]): Promise<number> => {
      const before = playlistsRef.current.playlists.find((playlist) => playlist.id === id);
      if (!before) return 0;
      const existing = new Set(before.trackIds);
      const newCount = trackIds.filter((trackId) => !existing.has(trackId)).length;
      if (newCount === 0) return 0;
      const result = await commitPlaylists((current) => addTracksPure(current, id, trackIds));
      return result.ok ? newCount : 0;
    },
    [commitPlaylists, t, language ]
  );

  const removeTrackFromPlaylist = useCallback(
    async (id: string, trackId: string): Promise<boolean> => {
      const result = await commitPlaylists((current) => removeTrackPure(current, id, trackId));
      return result.ok;
    },
    [commitPlaylists]
  );

  const toggleLiked = useCallback(
    async (trackId: string): Promise<boolean> => {
      const wasLiked = playlistsRef.current.likedTrackIds.includes(trackId);
      const result = await commitPlaylists((current) => setTrackLiked(current, trackId, !wasLiked));
      if (!result.ok) return wasLiked;
      const nowLiked = result.data.likedTrackIds.includes(trackId);
      toast(nowLiked ? t('state.likedAdded') : t('state.likedRemoved'), nowLiked ? 'success' : 'info');
      return nowLiked;
    },
    [commitPlaylists, toast, t, language ]
  );

  const updateSettings = useCallback(
    async (patch: SettingsPatch): Promise<boolean> => {
      try {
        const saved = await window.muify.saveSettings(patch);
        setSettings(saved);
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.settingSaveError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const setAutoCheckUpdates = useCallback(
    async (enabled: boolean): Promise<boolean> => updateSettings({ autoCheckUpdates: enabled }),
    [updateSettings]
  );

  const pinPlaylist = useCallback(
    async (id: string, pinned: boolean): Promise<boolean> => {
      const current = playlistsRef.current.playlists;
      const pinnedOthers = current.filter((playlist) => playlist.pinned && playlist.id !== id).length;
      if (pinned && pinnedOthers >= 4) {
        toast(t('state.pinLimit'), 'error');
        return false;
      }
      const result = await commitPlaylists((data) => setPlaylistPinnedPure(data, id, pinned));
      if (result.ok) {
        toast(pinned ? t('state.pinned') : t('state.unpinned'), 'info');
      }
      return result.ok;
    },
    [commitPlaylists, toast, t, language ]
  );

  const sortPlaylist = useCallback(
    async (id: string, mode: PlaylistSortMode): Promise<boolean> => {
      const result = await commitPlaylists((data) => sortPlaylistTracks(data, id, mode, library.tracks));
      if (result.ok) toast(t('state.playlistSorted'), 'success');
      return result.ok;
    },
    [commitPlaylists, library.tracks, toast, t, language ]
  );

  const movePlaylistTrack = useCallback(
    async (id: string, fromIndex: number, toIndex: number): Promise<boolean> => {
      const result = await commitPlaylists((data) => movePlaylistTrackPure(data, id, fromIndex, toIndex));
      return result.ok;
    },
    [commitPlaylists]
  );

  const addRecentSearch = useCallback(async (query: string): Promise<void> => {
    try {
      const state = await window.muify.addRecentSearch(query);
      setHistory(state);
    } catch {
      // Search history is a convenience; failures never block searching.
    }
  }, []);

  const removeRecentSearch = useCallback(async (query: string): Promise<void> => {
    try {
      const state = await window.muify.removeRecentSearch(query);
      setHistory(state);
    } catch {
      // ignore
    }
  }, []);

  const clearRecentSearches = useCallback(async (): Promise<void> => {
    try {
      const state = await window.muify.clearRecentSearches();
      setHistory(state);
    } catch {
      // ignore
    }
  }, []);

  const verifyLibraryFiles = useCallback(async (): Promise<{ checked: number; missing: number; unreadable: number } | null> => {
    try {
      const result = await window.muify.verifyLibraryFiles();
      if (result.missing === 0 && result.unreadable === 0) {
        toast(t('state.verifyClean', { count: formatNumber(language, result.checked) }), 'success');
      } else {
        toast(
          t('state.verifyIssues', {
            count: formatNumber(language, result.checked),
            missing: formatNumber(language, result.missing),
            unreadable: formatNumber(language, result.unreadable)
          }),
          result.missing > 0 || result.unreadable > 0 ? 'info' : 'success'
        );
      }
      return result;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.verifyError'))), 'error');
      return null;
    }
  }, [toast, t, language ]);

  const ensureAlbumTracklist = useCallback(
    async (albumId: string, force = false): Promise<AlbumTracklistResult | null> => {
      try {
        return await window.muify.ensureAlbumTracklist(albumId, force);
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.tracklistError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const enrichArtist = useCallback(
    async (artistId: string, nameHint?: string | null, force = false): Promise<ArtistProfile | null> => {
      try {
        const profile = await window.muify.enrichArtist(artistId, nameHint ?? null, force);
        if (force) toast(t('state.artistRefreshed'), 'success');
        return profile;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.artistError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const enrichTrack = useCallback(
    async (trackId: string, force = false): Promise<boolean> => {
      try {
        await window.muify.enrichTrack(trackId, force);
        toast(t('state.trackUpdated'), 'success');
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.trackUpdateError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const enrichLibraryMissing = useCallback(
    async (force = false): Promise<EnrichmentSummary | null> => {
      try {
        const summary = await window.muify.enrichLibraryMissing(force);
        toast(localizeBackendMessage(t, language, summary.note) || t('state.enriched', { updated: formatNumber(language, summary.tracksUpdated), requested: formatNumber(language, summary.requested) }), summary.failures > 0 ? 'info' : 'success');
        return summary;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.enrichError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const cancelEnrichment = useCallback(async (): Promise<void> => {
    try {
      await window.muify.cancelEnrichment();
      toast(t('state.stoppingEnrichment'), 'info');
    } catch {
      // ignore
    }
  }, [toast, t, language ]);

  const materializeCatalogTrack = useCallback(
    async (hit: CatalogTrackHit): Promise<string | null> => {
      try {
        return await window.muify.materializeCatalogTrack(hit);
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.catalogueTrackError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const ensureCatalogAlbum = useCallback(
    async (album: CatalogAlbum): Promise<string | null> => {
      try {
        return await window.muify.ensureCatalogAlbum(album);
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.catalogueAlbumError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const ensureCatalogArtist = useCallback(
    async (artist: CatalogArtist): Promise<string | null> => {
      try {
        return await window.muify.ensureCatalogArtist(artist);
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.catalogueArtistError'))), 'error');
        return null;
      }
    },
    [toast, t, language ]
  );

  const hasLocalFile = useCallback((track: Track | null | undefined): boolean => Boolean(track?.path), []);

  const isTrackPlayable = useCallback(
    (track: Track | null | undefined): boolean => {
      if (!track) return false;
      if (hasLocalFile(track)) return true;
      return Boolean(track.cloud?.audioAvailable && cloud.enabled && cloud.hasToken);
    },
    [cloud.enabled, cloud.hasToken, hasLocalFile]
  );

  const smartDownload = useCallback(
    async (trackId: string): Promise<boolean> => {
      try {
        const result = await window.muify.smartDownload(trackId);
        if (result.status === 'queued') {
          toast(localizeBackendMessage(t, language, result.message), 'success');
          return true;
        }
        if (result.status === 'failed') {
          toast(localizeBackendMessage(t, language, result.message), result.message.includes('Cloud archive') ? 'error' : 'info');
          return false;
        }
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.trackDownloadError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const smartDownloadTracks = useCallback(
    async (trackIds: string[], limit = 25): Promise<void> => {
      const missing = trackIds.filter((id) => {
        const track = library.tracks[id];
        return track && !hasLocalFile(track);
      });
      if (missing.length === 0) {
        toast(t('state.alreadyLocal'), 'info');
        return;
      }
      try {
        toast(t(missing.length === 1 ? 'state.lookingSources.one' : 'state.lookingSources.other', { count: formatNumber(language, missing.length) }), 'info');
        await window.muify.smartDownloadTracks(missing, limit);
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.tracksDownloadError'))), 'error');
      }
    },
    [hasLocalFile, library.tracks, toast, t, language ]
  );

  const downloadDirectUrl = useCallback(
    async (input: DirectUrlInput): Promise<boolean> => {
      try {
        await window.muify.downloadDirectUrl(input);
        toast(t('state.downloadStarted'), 'success');
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.linkDownloadError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const enqueueTrackDownload = useCallback(
    async (trackId: string): Promise<boolean> => {
      try {
        const task = await window.muify.enqueueTrackDownload(trackId);
        toast(t('state.downloadingTrack', { title: task.title || task.artist || t('downloads.task.trackFallback') }), 'success');
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.trackDownloadError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const configureCloud = useCallback(async (input: CloudConfigureInput): Promise<FormActionResult> => {
    try {
      const status = await window.muify.cloudConfigure(input);
      setCloud(status);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudConnectError'))) };
    }
  }, [, t, language ]);

  const setCloudIncludeUnavailableTracks = useCallback(
    async (value: boolean): Promise<boolean> => {
      try {
        const status = await window.muify.cloudSetIncludeUnavailableTracks(value);
        setCloud(status);
        toast(value ? t('state.cloudIncludeOn') : t('state.cloudIncludeOff'), 'info');
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.settingSaveError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const refreshAccountState = useCallback(async (): Promise<AccountStatus | null> => {
    try {
      const status = await window.muify.accountRefresh();
      setAccount(status);
      return status;
    } catch {
      return null;
    }
  }, [, t, language ]);

  const syncCloud = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.muify.cloudSync();
      toast(localizeBackendMessage(t, language, result.summary), result.failed > 0 ? 'info' : 'success');
      void refreshAccountState();
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudSyncError'))), 'error');
      void refreshAccountState();
      return false;
    }
  }, [toast, refreshAccountState, t, language ]);

  const cancelCloudSync = useCallback(async (): Promise<boolean> => {
    try {
      const stopped = await window.muify.cloudCancelSync();
      if (stopped) toast(t('state.cloudStoppingSync'), 'info');
      return stopped;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudStopError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const disconnectCloud = useCallback(async (): Promise<boolean> => {
    try {
      const status = await window.muify.cloudDisconnect();
      setCloud(status);
      toast(t('state.cloudDisconnected'), 'info');
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudDisconnectError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const getAccountCaptcha = useCallback(async (): Promise<AccountCaptchaResult> => {
    try {
      const result = await window.muify.accountGetCaptcha();
      setAccount(result.status);
      return result;
    } catch (error) {
      return {
        ok: false,
        status: accountRef.current,
        error: { code: 'network', message: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.captchaError'))) }
      };
    }
  }, [, t, language ]);

  const registerAccount = useCallback(async (input: AccountRegisterInput): Promise<AccountAuthResult> => {
    try {
      const result = await window.muify.accountRegister(input);
      setAccount(result.status);
      return result;
    } catch (error) {
      return {
        ok: false,
        status: accountRef.current,
        error: { code: 'network', message: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.createAccountError'))) }
      };
    }
  }, [, t, language ]);

  const loginAccount = useCallback(async (input: AccountLoginInput): Promise<AccountAuthResult> => {
    try {
      const result = await window.muify.accountLogin(input);
      setAccount(result.status);
      return result;
    } catch (error) {
      return {
        ok: false,
        status: accountRef.current,
        error: { code: 'network', message: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.signInError'))) }
      };
    }
  }, [, t, language ]);

  const startAccountDeviceFlow = useCallback(async (): Promise<AccountDeviceStartResult> => {
    try {
      const result = await window.muify.accountDeviceStart();
      setAccount(result.status);
      return result;
    } catch (error) {
      return {
        ok: false,
        status: accountRef.current,
        error: { code: 'network', message: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.startSignInError'))) }
      };
    }
  }, [, t, language ]);

  const cancelAccountDeviceFlow = useCallback(async (): Promise<boolean> => {
    try {
      const status = await window.muify.accountDeviceCancel();
      setAccount(status);
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cancelSignInError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const openAccountDevicePage = useCallback(async (): Promise<boolean> => {
    try {
      return await window.muify.accountOpenDevicePage();
    } catch {
      return false;
    }
  }, []);

  const signOutAccount = useCallback(async (): Promise<boolean> => {
    try {
      const status = await window.muify.accountSignOut();
      setAccount(status);
      toast(t('state.signedOut'), 'info');
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.signOutError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const refreshAccount = useCallback(async (): Promise<boolean> => {
    const status = await refreshAccountState();
    return status !== null;
  }, [refreshAccountState]);

  const downloadCloudTrack = useCallback(
    async (trackId: string): Promise<boolean> => {
      try {
        const result = await window.muify.cloudDownloadTrack(trackId);
        if (result.status === 'already') {
          toast(t('state.downloadAlready'), 'info');
        } else if (result.status === 'queued') {
          toast(t('state.downloadQueued'), 'success');
        } else {
          toast(t('state.downloadSaved'), 'success');
        }
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudAudioError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const downloadMissingTracks = useCallback(
    async (trackIds: string[]): Promise<void> => {
      const plan = planMissingDownloads(
        trackIds.map((id) => library.tracks[id]),
        cloud
      );
      if (plan.cloudTrackIds.length === 0 && plan.smartTrackIds.length === 0) {
        toast(t('state.alreadyLocal'), 'info');
        return;
      }
      if (plan.smartTrackIds.length > 0) {
        const count = plan.smartTrackIds.length;
        toast(
          t(count === 1 ? 'state.lookingSources.one' : 'state.lookingSources.other', {
            count: formatNumber(language, count)
          }),
          'info'
        );
        void window.muify.smartDownloadTracks(plan.smartTrackIds, 25).catch((error: unknown) => {
          toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.tracksDownloadError'))), 'error');
        });
      }
      for (const trackId of plan.cloudTrackIds) {
        try {
          await window.muify.cloudDownloadTrack(trackId);
        } catch (error) {
          toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cloudAudioError'))), 'error');
        }
      }
    },
    [cloud, library.tracks, toast, t, language ]
  );

  const requestCloudTrack = useCallback(
    async (trackId: string): Promise<boolean> => {
      try {
        await window.muify.cloudRequestTrack(trackId);
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.requestError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const requestCloudAlbum = useCallback(
    async (albumId: string): Promise<boolean> => {
      try {
        const result = await window.muify.cloudRequestAlbum(albumId);
        toast(
          result.queued > 0 || result.alreadyQueued > 0 ? t('state.albumQueued') : t('state.albumAlready'),
          'success'
        );
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.albumRequestError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const requestCloudArtist = useCallback(
    async (artistId: string): Promise<boolean> => {
      try {
        const result = await window.muify.cloudRequestArtist(artistId);
        toast(
          result.queued > 0 || result.alreadyQueued > 0 ? t('state.artistQueued') : t('state.artistAlready'),
          'success'
        );
        return true;
      } catch (error) {
        toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.artistRequestError'))), 'error');
        return false;
      }
    },
    [toast, t, language ]
  );

  const streamCacheStatus = useCallback(async (): Promise<StreamCacheStatus | null> => {
    try {
      return await window.muify.cloudStreamCacheStatus();
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cacheStatusError'))), 'error');
      return null;
    }
  }, [toast, t, language ]);

  const clearStreamCache = useCallback(async (): Promise<boolean> => {
    try {
      const cleared = await window.muify.cloudClearStreamCache();
      if (!cleared) {
        toast(t('state.cacheClearError'), 'error');
        return false;
      }
      toast(t('state.cacheCleared'), 'success');
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.cacheClearError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const connectTelegram = useCallback(async (token: string): Promise<FormActionResult> => {
    try {
      const status = await window.muify.telegramConnect(token);
      setTelegram(status);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.telegramConnectError'))) };
    }
  }, [, t, language ]);

  const setTelegramServerUrl = useCallback(async (url: string): Promise<FormActionResult> => {
    try {
      const status = await window.muify.telegramSetServerUrl(url);
      setTelegram(status);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.telegramServerError'))) };
    }
  }, [, t, language ]);

  const setTelegramProxyUrl = useCallback(async (url: string): Promise<FormActionResult> => {
    try {
      const status = await window.muify.telegramSetProxyUrl(url);
      setTelegram(status);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.telegramProxyError'))) };
    }
  }, [, t, language ]);

  const syncTelegram = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.muify.telegramSync();
      const needsAttention = result.failed > 0 || result.pendingLarge > 0;
      toast(localizeBackendMessage(t, language, result.summary), needsAttention ? 'info' : 'success');
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.telegramSyncError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const disconnectTelegram = useCallback(async (): Promise<boolean> => {
    try {
      const status = await window.muify.telegramDisconnect();
      setTelegram(status);
      toast(t('state.telegramDisconnected'), 'info');
      return true;
    } catch (error) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.telegramDisconnectError'))), 'error');
      return false;
    }
  }, [toast, t, language ]);

  const importSpotifyBackups = useCallback(
    async (mode: 'files' | 'folder'): Promise<ImportActionResult> => {
      try {
        const result = await window.muify.importPick(mode);
        if (!result) return { ok: true, canceled: true };
        const parts = result.backups.map((backup) =>
          t('state.spotifyPartBackup', {
            name: backup.backupName,
            added: formatNumber(language, backup.tracksAdded),
            updated: backup.tracksUpdated
              ? t('state.spotifyPartUpdated', { count: formatNumber(language, backup.tracksUpdated) })
              : '',
            playlists:
              backup.playlistsCreated + backup.playlistsUpdated
                ? t('state.spotifyPartPlaylists', { count: formatNumber(language, backup.playlistsCreated) })
                : ''
          })
        );
        toast(parts.length > 0 ? t('state.spotifyImported', { parts: parts.join(' · ') }) : t('state.spotifyNothingNew'), 'success');
        return { ok: true, result };
      } catch (error) {
        return { ok: false, error: localizeBackendMessage(t, language, cleanErrorMessage(error, t('state.spotifyImportError'))) };
      }
    },
    [toast, t, language ]
  );

  const isLiked = useCallback((trackId: string) => playlistsData.likedTrackIds.includes(trackId), [playlistsData.likedTrackIds]);

  const sortedPlaylists = useMemo(
    () =>
      playlistsData.playlists.slice().sort((a, b) => {
        const pinnedDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinnedDiff !== 0) return pinnedDiff;
        return b.updatedAt - a.updatedAt;
      }),
    [playlistsData.playlists]
  );

  const albums = useMemo(() => getAlbums(library), [library]);
  const artists = useMemo(() => getArtists(library, albums), [library, albums]);

  // Warm the local search index during idle time so the first keystroke is instant.
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (!cancelled) warmSearchIndex(library, playlistsData, albums, artists);
    };
    const idle = window.requestIdleCallback;
    if (typeof idle === 'function') {
      const id = idle(run, { timeout: 2500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(run, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [library, playlistsData, albums, artists]);
  const mixes = useMemo(() => getMixes(library, playlistsData), [library, playlistsData]);
  const genres = useMemo(() => getGenres(library), [library]);
  const stats = useMemo(() => getLibraryStats(library), [library]);
  const tracks = useMemo(() => Object.values(library.tracks), [library.tracks]);
  const suggestPlaylistName = useCallback(() => nextPlaylistNamePure(playlistsRef.current), []);
  const coverIdsForPlaylist = useCallback((playlist: Playlist) => playlistCoverIds(playlist, library.tracks), [library.tracks]);

  const value = useMemo<LibraryContextValue>(
    () => ({
      library,
      tracksById: library.tracks,
      tracks,
      albums,
      artists,
      mixes,
      genres,
      stats,
      playlistsData,
      playlists: sortedPlaylists,
      settings,
      isAddingFolder,
      isLiked,
      likedCount: playlistsData.likedTrackIds.filter((id) => Boolean(library.tracks[id])).length,
      cloud,
      account,
      telegram,
      imports,
      history,
      enrichment,
      isTrackPlayable,
      hasLocalFile,
      updateSettings,
      pinPlaylist,
      sortPlaylist,
      movePlaylistTrack,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      verifyLibraryFiles,
      ensureAlbumTracklist,
      enrichArtist,
      enrichTrack,
      enrichLibraryMissing,
      cancelEnrichment,
      materializeCatalogTrack,
      ensureCatalogAlbum,
      ensureCatalogArtist,
      smartDownload,
      smartDownloadTracks,
      downloadDirectUrl,
      enqueueTrackDownload,
      addFolders,
      removeFolder,
      rescan,
      createPlaylist,
      updatePlaylist,
      deletePlaylist,
      addTracksToPlaylist,
      removeTrackFromPlaylist,
      toggleLiked,
      setAutoCheckUpdates,
      configureCloud,
      setCloudIncludeUnavailableTracks,
      syncCloud,
      cancelCloudSync,
      disconnectCloud,
      getAccountCaptcha,
      registerAccount,
      loginAccount,
      startAccountDeviceFlow,
      cancelAccountDeviceFlow,
      openAccountDevicePage,
      signOutAccount,
      refreshAccount,
      downloadCloudTrack,
      downloadMissingTracks,
      requestCloudTrack,
      requestCloudAlbum,
      requestCloudArtist,
      streamCacheStatus,
      clearStreamCache,
      connectTelegram,
      setTelegramServerUrl,
      setTelegramProxyUrl,
      syncTelegram,
      disconnectTelegram,
      importSpotifyBackups,
      suggestPlaylistName,
      coverIdsForPlaylist
    }),
    [
      library,
      tracks,
      albums,
      artists,
      mixes,
      genres,
      stats,
      playlistsData,
      sortedPlaylists,
      settings,
      isAddingFolder,
      isLiked,
      cloud,
      account,
      telegram,
      imports,
      history,
      enrichment,
      isTrackPlayable,
      hasLocalFile,
      updateSettings,
      pinPlaylist,
      sortPlaylist,
      movePlaylistTrack,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      verifyLibraryFiles,
      ensureAlbumTracklist,
      enrichArtist,
      enrichTrack,
      enrichLibraryMissing,
      cancelEnrichment,
      materializeCatalogTrack,
      ensureCatalogAlbum,
      ensureCatalogArtist,
      smartDownload,
      smartDownloadTracks,
      downloadDirectUrl,
      enqueueTrackDownload,
      addFolders,
      removeFolder,
      rescan,
      createPlaylist,
      updatePlaylist,
      deletePlaylist,
      addTracksToPlaylist,
      removeTrackFromPlaylist,
      toggleLiked,
      setAutoCheckUpdates,
      configureCloud,
      setCloudIncludeUnavailableTracks,
      syncCloud,
      cancelCloudSync,
      disconnectCloud,
      getAccountCaptcha,
      registerAccount,
      loginAccount,
      startAccountDeviceFlow,
      cancelAccountDeviceFlow,
      openAccountDevicePage,
      signOutAccount,
      refreshAccount,
      downloadCloudTrack,
      downloadMissingTracks,
      requestCloudTrack,
      requestCloudAlbum,
      requestCloudArtist,
      streamCacheStatus,
      clearStreamCache,
      connectTelegram,
      setTelegramServerUrl,
      setTelegramProxyUrl,
      syncTelegram,
      disconnectTelegram,
      importSpotifyBackups,
      suggestPlaylistName,
      coverIdsForPlaylist
    ]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export type { LibraryTab };
