import { useCallback } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { albumIdFor, artistIdFor } from '../../../shared/library';
import type { Album, Artist, Mix, Playlist, Track } from '../../../shared/types';
import { useLibrary } from '../state/library';
import { useNavigation, useSearch } from '../state/navigation';
import { usePlayer } from '../state/player';
import type { RecentInput } from '../state/player-logic';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { useI18n } from '../i18n';
import { localizePlaylist } from '../i18n/helpers';
import type { MenuItem } from '../state/ui';
import {
  AlbumIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  HeartIcon,
  InfoIcon,
  LinkIcon,
  ListPlusIcon,
  MicIcon,
  NextIcon,
  PinIcon,
  PlayIcon,
  QueueIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon
} from './Icons';

export interface TrackMenuOptions {
  /** List the track is being played from (playlist, album, search results…). */
  listIds?: string[];
  recent?: RecentInput;
  /** When set, the menu offers "Remove from this playlist". */
  playlistId?: string;
}

export function useTrackMenu() {
  const { t } = useI18n();
  const { playTrack, playNext, addToQueue } = usePlayer();
  const {
    isLiked,
    toggleLiked,
    removeTrackFromPlaylist,
    playlists,
    cloud,
    downloadCloudTrack,
    isTrackPlayable,
    hasLocalFile,
    smartDownload,
    enqueueTrackDownload,
    enrichTrack,
    settings
  } = useLibrary();
  const { openContextMenu, openContextMenuAtElement, openModal } = useUI();
  const { toast } = useToast();
  const { navigate } = useNavigation();
  const { openSearch } = useSearch();

  const buildItems = useCallback(
    (track: Track, options: TrackMenuOptions = {}): MenuItem[] => {
      const liked = isLiked(track.id);
      const playable = isTrackPlayable(track);
      const items: MenuItem[] = [];
      if (playable) {
        items.push(
          {
            label: t('menu.play'),
            icon: <PlayIcon size={18} />,
            onSelect: () => playTrack(track.id, { listIds: options.listIds, recent: options.recent })
          },
          {
            label: t('menu.playNext'),
            icon: <NextIcon size={18} />,
            onSelect: () => {
              if (playNext([track.id])) toast(t('menu.nextToast', { title: track.title }), 'success');
            }
          },
          {
            label: t('menu.addToQueue'),
            icon: <QueueIcon size={18} />,
            onSelect: () => {
              if (addToQueue([track.id])) toast(t('menu.queuedToast', { title: track.title }), 'success');
            }
          }
        );
      } else {
        items.push(
          {
            label: track.downloadUrl ? t('menu.downloadTrack') : t('menu.findBestSource'),
            icon: <DownloadIcon size={18} />,
            onSelect: () => {
              if (track.downloadUrl) void enqueueTrackDownload(track.id);
              else void smartDownload(track.id);
            }
          },
          {
            label: t('menu.findExactSource'),
            icon: <SearchIcon size={18} />,
            onSelect: () => openModal({ type: 'legalSources', trackId: track.id })
          }
        );
        if (settings.torrentsEnabled) {
          items.push({
            label: t('menu.searchTorrents'),
            icon: <SearchIcon size={18} />,
            onSelect: () => openModal({ type: 'torrents', query: `${track.artist} ${track.title}`.trim() })
          });
        }
        items.push(
          {
            label: t('menu.searchArchive'),
            icon: <SearchIcon size={18} />,
            onSelect: () => openSearch({ query: `${track.artist} ${track.title}`.trim(), focus: false })
          },
          {
            label: t('menu.attachAudio'),
            icon: <LinkIcon size={18} />,
            onSelect: () =>
              openModal({
                type: 'directUrl',
                attachTrackId: track.id,
                title: track.title,
                artist: track.artist,
                album: track.album
              })
          }
        );
      }
      items.push(
        { type: 'separator' },
        {
          label: liked ? t('menu.removeLiked') : t('menu.addLiked'),
          icon: <HeartIcon size={18} filled={liked} />,
          onSelect: () => {
            void toggleLiked(track.id);
          }
        },
        {
          label: t('menu.addToPlaylist'),
          icon: <ListPlusIcon size={18} />,
          onSelect: () => openModal({ type: 'addToPlaylist', trackId: track.id })
        }
      );
      if (cloud.enabled && cloud.hasToken && track.cloud?.trackId && !hasLocalFile(track)) {
        items.push({
          label: t('menu.download'),
          icon: <DownloadIcon size={18} />,
          onSelect: () => {
            void downloadCloudTrack(track.id);
          }
        });
      }
      if (options.playlistId) {
        const playlist = playlists.find((item) => item.id === options.playlistId);
        if (playlist && !playlist.system) {
          items.push({
            label: playlist ? t('menu.removeFromPlaylistNamed', { name: playlist.name }) : t('menu.removeFromPlaylist'),
            icon: <TrashIcon size={18} />,
            danger: true,
            onSelect: () => {
              void (async () => {
                const ok = await removeTrackFromPlaylist(options.playlistId!, track.id);
                if (ok) {
                  toast(playlist ? t('menu.removedFromPlaylistToast', { title: track.title, playlist: playlist.name }) : t('menu.removedToast', { title: track.title }), 'info');
                }
              })();
            }
          });
        }
      }
      items.push(
        { type: 'separator' },
        {
          label: t('menu.goToArtist'),
          icon: <MicIcon size={18} />,
          onSelect: () => navigate({ name: 'artist', id: artistIdFor(track.artist) })
        },
        {
          label: t('menu.goToAlbum'),
          icon: <AlbumIcon size={18} />,
          onSelect: () => navigate({ name: 'album', id: albumIdFor(track.albumArtist, track.album) })
        },
        {
          label: t('menu.refreshMetadata'),
          icon: <RefreshIcon size={18} />,
          onSelect: () => {
            void enrichTrack(track.id, true);
          }
        },
        {
          label: t('menu.copyTrackInfo'),
          icon: <CopyIcon size={18} />,
          onSelect: () => {
            void (async () => {
              const text = [`${track.title} — ${track.artist}`, track.album ? t('menu.albumLine', { album: track.album }) : '', track.sourceUrl ?? track.path]
                .filter(Boolean)
                .join('\n');
              const ok = await window.muify.copyText(text);
              toast(ok ? t('menu.trackCopied') : t('menu.trackCopyFailed'), ok ? 'success' : 'error');
            })();
          }
        },
        {
          label: t('menu.trackInfo'),
          icon: <InfoIcon size={18} />,
          onSelect: () => openModal({ type: 'trackInfo', trackId: track.id })
        }
      );
      return items;
    },
    [
      addToQueue,
      cloud.enabled,
      cloud.hasToken,
      downloadCloudTrack,
      enqueueTrackDownload,
      enrichTrack,
      hasLocalFile,
      isLiked,
      isTrackPlayable,
      navigate,
      openModal,
      openSearch,
      playTrack,
      playNext,
      playlists,
      removeTrackFromPlaylist,
      settings.torrentsEnabled,
      smartDownload,
      t,
      toast,
      toggleLiked
    ]
  );

  const openTrackMenuAt = useCallback(
    (event: ReactMouseEvent, track: Track, options: TrackMenuOptions = {}) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu({ x: event.clientX, y: event.clientY }, buildItems(track, options));
    },
    [buildItems, openContextMenu]
  );

  const openTrackMenuFromButton = useCallback(
    (button: HTMLElement, track: Track, options: TrackMenuOptions = {}) => {
      openContextMenuAtElement(button, buildItems(track, options));
    },
    [buildItems, openContextMenuAtElement]
  );

  return { buildItems, openTrackMenuAt, openTrackMenuFromButton };
}

function separator(): MenuItem {
  return { type: 'separator' };
}

function useQueueInsertActions() {
  const { t } = useI18n();
  const { playNext, addToQueue } = usePlayer();
  const { toast } = useToast();
  const insertNext = useCallback(
    (trackIds: string[], label: string) => {
      if (playNext(trackIds)) toast(t('menu.insertNextToast', { label }), 'success');
    },
    [playNext, t, toast]
  );
  const queueAll = useCallback(
    (trackIds: string[], label: string) => {
      if (addToQueue(trackIds)) toast(t('menu.queueAllToast', { label }), 'success');
    },
    [addToQueue, t, toast]
  );
  return { insertNext, queueAll };
}

export function usePlaylistMenu() {
  const { t } = useI18n();
  const { playlists, tracksById, isTrackPlayable, hasLocalFile, pinPlaylist, downloadMissingTracks } = useLibrary();
  const { playContext } = usePlayer();
  const { openContextMenu, openContextMenuAtElement, openModal } = useUI();
  const { toast } = useToast();
  const { insertNext, queueAll } = useQueueInsertActions();

  const buildItems = useCallback(
    (playlist: Playlist): MenuItem[] => {
      const ids = playlist.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && isTrackPlayable(track));
      });
      const missing = playlist.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && !hasLocalFile(track));
      });
      const display = localizePlaylist(playlist, t);
      const label = `“${display.name}”`;
      const items: MenuItem[] = [
        {
          label: t('menu.play'),
          icon: <PlayIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => playContext(ids, { recent: { type: 'playlist', id: playlist.id } })
        },
        {
          label: t('menu.playNext'),
          icon: <NextIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => insertNext(ids, label)
        },
        {
          label: t('menu.addToQueue'),
          icon: <QueueIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => queueAll(ids, label)
        },
        separator(),
        {
          label: missing.length > 0 ? t('menu.downloadMissingCount', { count: missing.length }) : t('menu.downloadMissing'),
          icon: <DownloadIcon size={18} />,
          disabled: missing.length === 0,
          onSelect: () => {
            void downloadMissingTracks(missing);
          }
        },
        {
          label: playlist.pinned ? t('menu.unpin') : t('menu.pin'),
          icon: <PinIcon size={18} />,
          onSelect: () => {
            void pinPlaylist(playlist.id, !playlist.pinned);
          }
        },
        {
          label: t('menu.copyPlaylist'),
          icon: <CopyIcon size={18} />,
          onSelect: () => {
            void (async () => {
              const text = `${display.name}\n${display.description}`.trim();
              const ok = await window.muify.copyText(text || display.name);
              toast(ok ? t('menu.playlistCopied') : t('menu.playlistCopyFailed'), ok ? 'success' : 'error');
            })();
          }
        }
      ];
      if (!playlist.system) {
        items.push(
          separator(),
          {
            label: t('menu.editDetails'),
            icon: <EditIcon size={18} />,
            onSelect: () => openModal({ type: 'editPlaylist', playlistId: playlist.id })
          },
          {
            label: t('menu.deletePlaylist'),
            icon: <TrashIcon size={18} />,
            danger: true,
            onSelect: () => openModal({ type: 'deletePlaylist', playlistId: playlist.id })
          }
        );
      }
      return items;
    },
    [downloadMissingTracks, hasLocalFile, insertNext, isTrackPlayable, openModal, pinPlaylist, playContext, queueAll, t, toast, tracksById]
  );

  const openAt = useCallback(
    (event: ReactMouseEvent, playlist: Playlist) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu({ x: event.clientX, y: event.clientY }, buildItems(playlist));
    },
    [buildItems, openContextMenu]
  );

  const openFromButton = useCallback(
    (button: HTMLElement, playlistId: string) => {
      const playlist = playlists.find((item) => item.id === playlistId);
      if (playlist) openContextMenuAtElement(button, buildItems(playlist));
    },
    [buildItems, openContextMenuAtElement, playlists]
  );

  return { buildItems, openAt, openFromButton };
}

export function useAlbumMenu() {
  const { t } = useI18n();
  const {
    tracksById,
    cloud,
    requestCloudAlbum,
    isTrackPlayable,
    hasLocalFile,
    downloadMissingTracks,
    ensureAlbumTracklist
  } = useLibrary();
  const { playContext } = usePlayer();
  const { openContextMenu, openContextMenuAtElement } = useUI();
  const { toast } = useToast();
  const { navigate } = useNavigation();
  const { insertNext, queueAll } = useQueueInsertActions();

  const buildItems = useCallback(
    (album: Album): MenuItem[] => {
      const ids = album.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && isTrackPlayable(track));
      });
      const missing = album.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && !hasLocalFile(track));
      });
      const label = `“${album.title}”`;
      const items: MenuItem[] = [
        {
          label: t('menu.play'),
          icon: <PlayIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => playContext(ids, { recent: { type: 'album', id: album.id } })
        },
        {
          label: t('menu.playNext'),
          icon: <NextIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => insertNext(ids, label)
        },
        {
          label: t('menu.addToQueue'),
          icon: <QueueIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => queueAll(ids, label)
        },
        separator(),
        {
          label: missing.length > 0 ? t('menu.downloadMissingCount', { count: missing.length }) : t('menu.downloadMissing'),
          icon: <DownloadIcon size={18} />,
          disabled: missing.length === 0,
          onSelect: () => {
            void downloadMissingTracks(missing);
          }
        },
        {
          label: t('menu.refreshAlbum'),
          icon: <RefreshIcon size={18} />,
          onSelect: () => {
            void (async () => {
              const result = await ensureAlbumTracklist(album.id, true);
              if (result) toast(t('album.metadataRefreshed'), 'success');
            })();
          }
        },
        {
          label: t('menu.goToArtist'),
          icon: <MicIcon size={18} />,
          onSelect: () => navigate({ name: 'artist', id: artistIdFor(album.albumArtist) })
        }
      ];
      if (cloud.enabled && cloud.hasToken) {
        items.push(separator(), {
          label: t('menu.requestAlbum'),
          icon: <DownloadIcon size={18} />,
          onSelect: () => {
            void requestCloudAlbum(album.id);
          }
        });
      }
      return items;
    },
    [
      cloud.enabled,
      cloud.hasToken,
      downloadMissingTracks,
      ensureAlbumTracklist,
      hasLocalFile,
      insertNext,
      isTrackPlayable,
      navigate,
      playContext,
      queueAll,
      requestCloudAlbum,
      t,
      toast,
      tracksById
    ]
  );

  const openAt = useCallback(
    (event: ReactMouseEvent, album: Album) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu({ x: event.clientX, y: event.clientY }, buildItems(album));
    },
    [buildItems, openContextMenu]
  );

  const openFromButton = useCallback(
    (button: HTMLElement, album: Album) => openContextMenuAtElement(button, buildItems(album)),
    [buildItems, openContextMenuAtElement]
  );

  return { buildItems, openAt, openFromButton };
}

export function useArtistMenu() {
  const { t } = useI18n();
  const { cloud, requestCloudArtist, isTrackPlayable, hasLocalFile, downloadMissingTracks, enrichArtist, tracksById } = useLibrary();
  const { playContext } = usePlayer();
  const { openContextMenu, openContextMenuAtElement } = useUI();
  const { toast } = useToast();
  const { insertNext, queueAll } = useQueueInsertActions();

  const buildItems = useCallback(
    (artist: Artist): MenuItem[] => {
      const ids = artist.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && isTrackPlayable(track));
      });
      const missing = artist.trackIds.filter((id) => {
        const track = tracksById[id];
        return Boolean(track && !hasLocalFile(track));
      });
      const label = artist.name;
      const items: MenuItem[] = [
        {
          label: t('menu.play'),
          icon: <PlayIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => playContext(ids, { recent: { type: 'artist', id: artist.id } })
        },
        {
          label: t('menu.playNext'),
          icon: <NextIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => insertNext(ids, label)
        },
        {
          label: t('menu.addToQueue'),
          icon: <QueueIcon size={18} />,
          disabled: ids.length === 0,
          onSelect: () => queueAll(ids, label)
        },
        separator(),
        {
          label: t('menu.downloadBest'),
          icon: <DownloadIcon size={18} />,
          disabled: missing.length === 0,
          onSelect: () => {
            void downloadMissingTracks(missing.length > 0 ? missing : artist.trackIds);
          }
        },
        {
          label: t('menu.refreshArtist'),
          icon: <RefreshIcon size={18} />,
          onSelect: () => {
            void (async () => {
              await enrichArtist(artist.id, artist.name, true);
            })();
          }
        }
      ];
      if (cloud.enabled && cloud.hasToken) {
        items.push(separator(), {
          label: t('menu.requestArtist'),
          icon: <DownloadIcon size={18} />,
          onSelect: () => {
            void requestCloudArtist(artist.id);
          }
        });
      }
      return items;
    },
    [
      cloud.enabled,
      cloud.hasToken,
      downloadMissingTracks,
      enrichArtist,
      hasLocalFile,
      insertNext,
      isTrackPlayable,
      playContext,
      queueAll,
      requestCloudArtist,
      t,
      toast,
      tracksById
    ]
  );

  const openAt = useCallback(
    (event: ReactMouseEvent, artist: Artist) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu({ x: event.clientX, y: event.clientY }, buildItems(artist));
    },
    [buildItems, openContextMenu]
  );

  const openFromButton = useCallback(
    (button: HTMLElement, artist: Artist) => openContextMenuAtElement(button, buildItems(artist)),
    [buildItems, openContextMenuAtElement]
  );

  return { buildItems, openAt, openFromButton };
}

export function useMixMenu() {
  const { t } = useI18n();
  const { playContext } = usePlayer();
  const { openContextMenu, openContextMenuAtElement } = useUI();
  const { insertNext, queueAll } = useQueueInsertActions();

  const buildItems = useCallback(
    (mix: Mix): MenuItem[] => [
      {
        label: t('menu.play'),
        icon: <PlayIcon size={18} />,
        disabled: mix.trackIds.length === 0,
        onSelect: () => playContext(mix.trackIds, { recent: { type: 'mix', id: mix.id } })
      },
      {
        label: t('menu.playNext'),
        icon: <NextIcon size={18} />,
        disabled: mix.trackIds.length === 0,
        onSelect: () => insertNext(mix.trackIds, `“${mix.title}”`)
      },
      {
        label: t('menu.addToQueue'),
        icon: <QueueIcon size={18} />,
        disabled: mix.trackIds.length === 0,
        onSelect: () => queueAll(mix.trackIds, `“${mix.title}”`)
      }
    ],
    [insertNext, playContext, queueAll, t]
  );

  const openAt = useCallback(
    (event: ReactMouseEvent, mix: Mix) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu({ x: event.clientX, y: event.clientY }, buildItems(mix));
    },
    [buildItems, openContextMenu]
  );

  const openFromButton = useCallback(
    (button: HTMLElement, mix: Mix) => openContextMenuAtElement(button, buildItems(mix)),
    [buildItems, openContextMenuAtElement]
  );

  return { buildItems, openAt, openFromButton };
}
