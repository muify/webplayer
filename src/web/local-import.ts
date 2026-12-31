import { sha1Hex } from '../shared/covers';
import { audioPut } from './idb';
import { setCachedAudioBlobUrl } from './media-resolver';
import type { Track } from '../shared/types';

/**
 * Client-side local audio file & folder importer.
 * Stores selected audio Blobs inside IndexedDB (`audioBlobs`) so users can play
 * their own MP3/FLAC/M4A/OGG/WAV files completely offline with zero server uploads.
 */

const AUDIO_FILE_RE = /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav|webm)$/i;

function parseFilenameMetadata(name: string): { artist: string; title: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]+/, '').trim();
  const parts = base.split(/\s+-\s+/);
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || 'Unknown artist',
      title: parts.slice(1).join(' - ').trim() || base
    };
  }
  return { artist: 'Local File', title: base || 'Untitled' };
}

function readAudioDurationMs(blob: Blob): Promise<number> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(0);
  }
  return new Promise<number>((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    const done = (ms: number) => {
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0);
    };
    const timer = window.setTimeout(() => done(0), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(audio.duration * 1000);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    audio.src = url;
  });
}

function stableLocalId(file: File): string {
  return `t_${sha1Hex(`local:${file.name}|${file.size}|${file.lastModified}`).slice(0, 16)}`;
}

export async function pickLocalAudioFiles(mode: 'files' | 'folder' = 'files'): Promise<File[]> {
  if (typeof document === 'undefined') return [];
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'audio/*,.mp3,.flac,.m4a,.ogg,.opus,.wav,.webm';
    if (mode === 'folder') {
      input.setAttribute('webkitdirectory', '');
    }
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.onchange = () => {
      const list = Array.from(input.files ?? []).filter((f) => AUDIO_FILE_RE.test(f.name) || f.type.startsWith('audio/'));
      finish(list);
    };
    input.oncancel = () => finish([]);
    input.style.display = 'none';
    document.body.appendChild(input);
    input.click();
  });
}

export async function importAudioFilesToIdb(files: File[]): Promise<Track[]> {
  const imported: Track[] = [];
  const now = Date.now();
  for (const file of files) {
    if (!AUDIO_FILE_RE.test(file.name) && !file.type.startsWith('audio/')) continue;
    const id = stableLocalId(file);
    const { artist, title } = parseFilenameMetadata(file.name);
    const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const folderParts = relPath.split('/').filter(Boolean);
    const album = folderParts.length >= 2 ? folderParts[folderParts.length - 2] : 'Local Imports';
    const durationMs = await readAudioDurationMs(file);
    const contentType = file.type || (ext === 'FLAC' ? 'audio/flac' : ext === 'MP3' ? 'audio/mpeg' : 'audio/mp4');

    await audioPut({
      trackId: id,
      blob: file,
      sizeBytes: file.size,
      contentType,
      fileName: file.name,
      savedAt: now
    });
    const objectUrl = setCachedAudioBlobUrl(id, file);
    imported.push({
      id,
      path: objectUrl,
      title,
      artist,
      album,
      albumArtist: artist,
      trackNumber: null,
      discNumber: 1,
      year: null,
      genre: null,
      durationMs,
      coverId: null,
      format: ext,
      bitrate: null,
      sampleRate: null,
      lyrics: null,
      size: file.size,
      mtimeMs: file.lastModified || now,
      addedAt: now,
      updatedAt: now,
      source: 'local'
    });
  }
  return imported;
}

export async function pickJsonOrZipFile(): Promise<File | null> {
  if (typeof document === 'undefined') return null;
  return new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.onchange = () => finish(input.files?.[0] ?? null);
    input.oncancel = () => finish(null);
    input.style.display = 'none';
    document.body.appendChild(input);
    input.click();
  });
}
