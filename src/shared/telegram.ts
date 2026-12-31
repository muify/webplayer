/** Telegram bot inbox policy, update parsing and pure sync planner (JVM-free port of the Android rules). */

export const MAX_CLOUD_DOWNLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_LOCAL_DOWNLOAD_BYTES = 2_000 * 1024 * 1024;
export const TELEGRAM_API_BASE = 'https://api.telegram.org';
export const TELEGRAM_FILE_BASE = 'https://api.telegram.org/file';

export interface TelegramBotInfo {
  id: number;
  username: string | null;
  firstName: string;
}

export interface TelegramChat {
  id: number;
  type: string;
  title: string;
  username: string | null;
}

export interface TelegramFileRef {
  fileId: string;
  fileUniqueId: string;
  fileSize: number;
  fileName: string | null;
  mimeType: string | null;
  durationSeconds: number;
  title: string | null;
  performer: string | null;
}

export interface TelegramRemoteFile {
  fileId: string;
  fileUniqueId: string;
  fileSize: number;
  filePath: string | null;
}

export interface TelegramMessage {
  chat: TelegramChat;
  messageId: number;
  /** Unix seconds. */
  date: number;
  isChannelPost?: boolean;
  audio?: TelegramFileRef | null;
  document?: TelegramFileRef | null;
  caption?: string | null;
}

export type TelegramMemberStatus = 'joined' | 'left' | 'other';

export interface TelegramChatMemberEvent {
  chat: TelegramChat;
  date: number;
  status: TelegramMemberStatus;
  oldStatus: TelegramMemberStatus | null;
  memberUserId: number;
  memberIsBot: boolean;
}

export interface TelegramUpdate {
  updateId: number;
  chatMember?: TelegramChatMemberEvent | null;
  message?: TelegramMessage | null;
}

export interface TelegramChatState {
  chatId: number;
  title: string;
  type: string;
  username: string;
  joinedAt: number;
  joinedAtConfirmed: boolean;
  active: boolean;
  lastMessageDate: number;
}

export interface TelegramPendingFile {
  dedupeKey: string;
  chatId: number;
  chatTitle: string;
  chatUsername: string;
  messageId: number;
  messageDate: number;
  fileId: string;
  fileUniqueId: string;
  fileSize: number;
  fileName: string;
  mimeType: string;
  durationSeconds: number;
  title: string;
  performer: string;
  messageLink: string;
  isChannelPost: boolean;
}

export interface TelegramState {
  version: 1;
  token: string;
  botId: number;
  botUsername: string;
  lastUpdateId: number;
  chats: Record<string, TelegramChatState>;
  processedFiles: string[];
  apiBaseUrl: string;
  /** Optional HTTP(S) proxy URL applied only to Telegram API/file requests. */
  proxyUrl: string;
  pendingLargeFiles: TelegramPendingFile[];
  lastSyncAt: number | null;
  lastSummary: string;
  lastError: string;
}

export interface TelegramPlannedDownload {
  dedupeKey: string;
  chatId: number;
  chatTitle: string;
  chatUsername: string | null;
  messageId: number;
  messageDate: number;
  file: TelegramFileRef;
  messageLink: string | null;
  isChannelPost: boolean;
}

export interface TelegramSyncPlan {
  state: TelegramState;
  downloads: TelegramPlannedDownload[];
  pendingLarge: TelegramPlannedDownload[];
  duplicates: number;
  ignoredBeforeJoin: number;
  ignoredInactive: number;
}

export const TELEGRAM_DEFAULT_UPDATE_LIMIT = 100;
export const TELEGRAM_MAX_UPDATE_BATCHES_PER_SYNC = 10;
export const TELEGRAM_MAX_PROCESSED_KEYS = 4000;
export const TELEGRAM_MAX_PENDING_LARGE_FILES = 1000;
export const TELEGRAM_MAX_TRACKED_CHATS = 300;

export function emptyTelegramState(apiBaseUrl = '', proxyUrl = ''): TelegramState {
  return {
    version: 1,
    token: '',
    botId: 0,
    botUsername: '',
    lastUpdateId: 0,
    chats: {},
    processedFiles: [],
    apiBaseUrl,
    proxyUrl,
    pendingLargeFiles: [],
    lastSyncAt: null,
    lastSummary: '',
    lastError: ''
  };
}

export interface TelegramProgress {
  running: boolean;
  phase: string;
  message: string;
  chats: number;
  found: number;
  imported: number;
  pendingLarge: number;
  failed: number;
  currentFile: string;
  error: string | null;
}

export interface TelegramStatus {
  connected: boolean;
  botId: number;
  botUsername: string;
  apiBaseUrl: string;
  proxyUrl: string;
  lastSyncAt: number | null;
  lastSummary: string;
  lastError: string;
  chatsActive: number;
  processedCount: number;
  pendingLarge: number;
  syncing: boolean;
  progress: TelegramProgress;
}

export interface TelegramSyncResult {
  summary: string;
  imported: number;
  pendingLarge: number;
  failed: number;
  morePending: boolean;
}

export const TELEGRAM_FILES_PLAYLIST_ID = 'pl_telegram_files';
export const TELEGRAM_FILES_PLAYLIST_NAME = 'Telegram Files';
export const TELEGRAM_FILES_PLAYLIST_DESCRIPTION = 'Audio synced from Telegram';

export function idleTelegramProgress(): TelegramProgress {
  return {
    running: false,
    phase: '',
    message: '',
    chats: 0,
    found: 0,
    imported: 0,
    pendingLarge: 0,
    failed: 0,
    currentFile: '',
    error: null
  };
}

export function sanitizeTelegramState(raw: unknown): TelegramState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== 1) return null;
  if (typeof value.lastUpdateId !== 'number' || !Number.isFinite(value.lastUpdateId) || value.lastUpdateId < 0) return null;
  const apiBaseUrl = normalizeTelegramServerUrl(typeof value.apiBaseUrl === 'string' ? value.apiBaseUrl : '');
  if (apiBaseUrl === null) return null;
  const proxyUrl =
    typeof value.proxyUrl === 'string'
      ? normalizeTelegramProxyUrl(value.proxyUrl)
      : value.proxyUrl === undefined || value.proxyUrl === null
        ? ''
        : null;
  if (proxyUrl === null) return null;
  const chats: Record<string, TelegramChatState> = {};
  if (value.chats && typeof value.chats === 'object' && !Array.isArray(value.chats)) {
    for (const [key, entry] of Object.entries(value.chats as Record<string, unknown>).slice(0, TELEGRAM_MAX_TRACKED_CHATS)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const chat = entry as Record<string, unknown>;
      const chatId = typeof chat.chatId === 'number' && Number.isFinite(chat.chatId) ? chat.chatId : Number(key);
      if (!Number.isFinite(chatId)) continue;
      chats[String(chatId)] = {
        chatId,
        title: typeof chat.title === 'string' ? chat.title.slice(0, 200) : 'Telegram chat',
        type: typeof chat.type === 'string' ? chat.type.slice(0, 40) : '',
        username: typeof chat.username === 'string' ? chat.username.slice(0, 100) : '',
        joinedAt: typeof chat.joinedAt === 'number' && Number.isFinite(chat.joinedAt) ? chat.joinedAt : 0,
        joinedAtConfirmed: chat.joinedAtConfirmed === true,
        active: chat.active === true,
        lastMessageDate:
          typeof chat.lastMessageDate === 'number' && Number.isFinite(chat.lastMessageDate) ? chat.lastMessageDate : 0
      };
    }
  }
  const processedFiles = Array.isArray(value.processedFiles)
    ? value.processedFiles.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(-TELEGRAM_MAX_PROCESSED_KEYS)
    : [];
  const pendingLargeFiles: TelegramPendingFile[] = [];
  if (Array.isArray(value.pendingLargeFiles)) {
    for (const entry of value.pendingLargeFiles.slice(-TELEGRAM_MAX_PENDING_LARGE_FILES)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.dedupeKey !== 'string' || !item.dedupeKey || typeof item.fileId !== 'string' || !item.fileId) continue;
      const str = (key: string): string => (typeof item[key] === 'string' ? (item[key] as string).slice(0, 500) : '');
      const int = (key: string): number =>
        typeof item[key] === 'number' && Number.isFinite(item[key]) ? Math.trunc(item[key] as number) : 0;
      pendingLargeFiles.push({
        dedupeKey: item.dedupeKey,
        chatId: int('chatId'),
        chatTitle: str('chatTitle'),
        chatUsername: str('chatUsername'),
        messageId: int('messageId'),
        messageDate: int('messageDate'),
        fileId: item.fileId,
        fileUniqueId: str('fileUniqueId'),
        fileSize: int('fileSize'),
        fileName: str('fileName'),
        mimeType: str('mimeType'),
        durationSeconds: int('durationSeconds'),
        title: str('title'),
        performer: str('performer'),
        messageLink: str('messageLink'),
        isChannelPost: item.isChannelPost === true
      });
    }
  }
  const lastSyncAt =
    value.lastSyncAt === null || value.lastSyncAt === undefined
      ? null
      : typeof value.lastSyncAt === 'number' && Number.isFinite(value.lastSyncAt)
        ? value.lastSyncAt
        : null;
  const token = typeof value.token === 'string' && value.token.length <= 512 ? value.token : '';
  return {
    version: 1,
    token,
    botId: typeof value.botId === 'number' && Number.isFinite(value.botId) ? Math.trunc(value.botId) : 0,
    botUsername: typeof value.botUsername === 'string' ? value.botUsername.replace(/^@+/, '').slice(0, 100) : '',
    lastUpdateId: Math.trunc(value.lastUpdateId),
    chats,
    processedFiles,
    apiBaseUrl,
    proxyUrl,
    pendingLargeFiles,
    lastSyncAt,
    lastSummary: typeof value.lastSummary === 'string' ? value.lastSummary.slice(0, 500) : '',
    lastError: typeof value.lastError === 'string' ? value.lastError.slice(0, 600) : ''
  };
}

// ---------------------------------------------------------------------------
// Token + server policy
// ---------------------------------------------------------------------------

const TOKEN_RE = /^\d{1,20}:[A-Za-z0-9_-]{20,}$/;

export function normalizeTelegramToken(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return TOKEN_RE.test(trimmed) ? trimmed : null;
}

export function isValidTelegramToken(raw: string): boolean {
  return normalizeTelegramToken(raw) !== null;
}

export function invalidTelegramTokenMessage(raw: string): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return 'Paste your BotFather bot token first.';
  }
  return "That doesn't look like a BotFather token. It should be digits, a colon and the secret (for example 123456789:AA…).";
}

/** `''` = official cloud API; null = invalid; otherwise a canonical `scheme://host[:port][/path]`. */
export function normalizeTelegramServerUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return '';
  if (/\s/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (!url.hostname) return null;
  const path = url.pathname.replace(/\/+$/, '');
  if (url.hostname.toLowerCase() === 'api.telegram.org') {
    return path === '' ? '' : null;
  }
  return `${scheme}//${url.host}${path}`;
}

/**
 * `''` = direct connection; null = invalid; otherwise a canonical HTTP(S) proxy URL.
 * This proxy is intentionally separate from system/cloud/archive settings and is only
 * used by the Telegram bot client (API calls and file downloads).
 */
export function normalizeTelegramProxyUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return '';
  if (trimmed.length > 2048 || /\s/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') return null;
  if (!url.hostname || url.search || url.hash) return null;
  if (url.pathname.replace(/\/+$/, '') !== '') return null;
  const auth = url.username || url.password ? `${url.username}${url.password ? `:${url.password}` : ''}@` : '';
  return `${scheme}//${auth}${url.host}`;
}

export interface TelegramServerConfig {
  apiBase: string;
  fileBase: string;
  isLocal: boolean;
  maxDownloadBytes: number;
}

export function telegramServerConfig(apiBaseUrl: string): TelegramServerConfig {
  const local = typeof apiBaseUrl === 'string' && apiBaseUrl.trim().length > 0;
  if (!local) {
    return {
      apiBase: TELEGRAM_API_BASE,
      fileBase: TELEGRAM_FILE_BASE,
      isLocal: false,
      maxDownloadBytes: MAX_CLOUD_DOWNLOAD_BYTES
    };
  }
  const base = apiBaseUrl.trim().replace(/\/+$/, '');
  return {
    apiBase: base,
    fileBase: `${base}/file`,
    isLocal: true,
    maxDownloadBytes: MAX_LOCAL_DOWNLOAD_BYTES
  };
}

// ---------------------------------------------------------------------------
// File policy
// ---------------------------------------------------------------------------

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'webm', 'wma']);
const LOCAL_AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wav', 'webm', 'm4b', 'wma']);
const MIME_EXTENSIONS: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/opus': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/x-ms-wma': 'wma',
  'audio/wma': 'wma'
};

function extensionOf(name: string | null | undefined): string {
  if (typeof name !== 'string') return '';
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot < 0) return '';
  return trimmed.slice(dot + 1).toLowerCase();
}

export function isAudioDocument(file: TelegramFileRef): boolean {
  const mime = (file.mimeType ?? '').trim().toLowerCase().split(';')[0];
  if (mime.startsWith('audio/')) return true;
  return AUDIO_EXTENSIONS.has(extensionOf(file.fileName));
}

export function eligibleTelegramAudio(message: TelegramMessage): TelegramFileRef | null {
  if (message.audio) return message.audio;
  const doc = message.document;
  if (doc && isAudioDocument(doc)) return doc;
  return null;
}

export function telegramDedupeKey(
  message: { chat: TelegramChat; messageId: number },
  file: TelegramFileRef
): string {
  const unique = file.fileUniqueId.trim();
  if (unique) return unique;
  return `chat:${message.chat.id}:message:${message.messageId}`;
}

export function messageLinkFor(chat: TelegramChat, messageId: number): string | null {
  if (!Number.isFinite(messageId) || messageId <= 0) return null;
  const username = (chat.username ?? '').trim().replace(/^@+/, '');
  if (username) return `https://t.me/${username}/${messageId}`;
  if (chat.id < 0 && (chat.type === 'channel' || chat.type === 'supergroup')) {
    const raw = String(chat.id);
    if (raw.startsWith('-100') && raw.length > 4) {
      const internal = raw.slice(4);
      if (/^\d+$/.test(internal) && /[1-9]/.test(internal)) {
        return `https://t.me/c/${internal}/${messageId}`;
      }
    }
  }
  return null;
}

function extensionFromName(name: string | null | undefined): string | null {
  const raw = extensionOf(name);
  if (raw === 'oga') return 'ogg';
  return LOCAL_AUDIO_EXTENSIONS.has(raw) ? raw : null;
}

function extensionFromMime(mimeType: string | null | undefined): string | null {
  const mime = (mimeType ?? '').trim().toLowerCase().split(';')[0].trim();
  if (!mime) return null;
  if (MIME_EXTENSIONS[mime]) return MIME_EXTENSIONS[mime];
  if (!mime.startsWith('audio/')) return null;
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('wma')) return 'wma';
  return null;
}

export function safeTelegramFileName(file: TelegramFileRef, remotePath?: string | null): string {
  const candidate =
    (file.fileName ?? '').trim() ||
    (file.title ?? '').trim() ||
    (remotePath ?? '').split('/').pop()?.trim() ||
    'telegram-audio';
  const cleaned = candidate
    .split('/')
    .pop()!
    .split('\\')
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 100)
    .trim() || 'telegram-audio';
  const currentExtension = extensionOf(cleaned);
  const normalizedCurrent = currentExtension === 'oga' ? 'ogg' : currentExtension;
  const extension = LOCAL_AUDIO_EXTENSIONS.has(normalizedCurrent)
    ? normalizedCurrent
    : extensionFromName(remotePath) ?? extensionFromMime(file.mimeType) ?? 'mp3';
  const keepsExtension = currentExtension.length > 0 && LOCAL_AUDIO_EXTENSIONS.has(normalizedCurrent);
  const dot = cleaned.lastIndexOf('.');
  const base = (keepsExtension && dot > 0 ? cleaned.slice(0, dot) : cleaned).trim().replace(/^\.+|\.+$/g, '');
  return `${base || 'telegram-audio'}.${extension}`;
}

// ---------------------------------------------------------------------------
// Update parser (raw Telegram Bot API `result` JSON -> normalized models)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function parseChat(value: unknown): TelegramChat | null {
  if (!isRecord(value)) return null;
  const id = num(value.id);
  if (id === null) return null;
  const username = str(value.username)?.replace(/^@+/, '') ?? null;
  const title = str(value.title) ?? '';
  const first = str(value.first_name) ?? '';
  const last = str(value.last_name) ?? '';
  const fallback = [first, last].filter(Boolean).join(' ') || (username ? `@${username}` : 'Telegram chat');
  return {
    id: Math.trunc(id),
    type: str(value.type) ?? '',
    title: title || fallback,
    username
  };
}

function parseFileRef(value: unknown): TelegramFileRef | null {
  if (!isRecord(value)) return null;
  const fileId = str(value.file_id);
  if (!fileId) return null;
  return {
    fileId,
    fileUniqueId: str(value.file_unique_id) ?? '',
    fileSize: Math.max(0, Math.trunc(num(value.file_size) ?? 0)),
    fileName: str(value.file_name),
    mimeType: str(value.mime_type),
    durationSeconds: Math.max(0, Math.trunc(num(value.duration) ?? 0)),
    title: str(value.title),
    performer: str(value.performer)
  };
}

function parseMessage(value: unknown, isChannelPost: boolean): TelegramMessage | null {
  if (!isRecord(value)) return null;
  const chat = parseChat(value.chat);
  const messageId = num(value.message_id);
  if (!chat || messageId === null) return null;
  return {
    chat,
    messageId: Math.trunc(messageId),
    date: Math.trunc(num(value.date) ?? 0),
    isChannelPost,
    audio: parseFileRef(value.audio),
    document: parseFileRef(value.document),
    caption: str(value.caption)
  };
}

function parseMemberStatus(raw: string | null, isMember: boolean | null): TelegramMemberStatus {
  switch ((raw ?? '').trim().toLowerCase()) {
    case 'creator':
    case 'administrator':
    case 'member':
      return 'joined';
    case 'restricted':
      return isMember === true ? 'joined' : 'left';
    case 'left':
    case 'kicked':
      return 'left';
    default:
      return 'other';
  }
}

function parseChatMember(value: unknown): TelegramChatMemberEvent | null {
  if (!isRecord(value)) return null;
  const chat = parseChat(value.chat);
  if (!chat) return null;
  const newMember = isRecord(value.new_chat_member) ? value.new_chat_member : null;
  const oldMember = isRecord(value.old_chat_member) ? value.old_chat_member : null;
  const user = newMember && isRecord(newMember.user) ? newMember.user : null;
  return {
    chat,
    date: Math.trunc(num(value.date) ?? 0),
    status: parseMemberStatus(str(newMember?.status), typeof newMember?.is_member === 'boolean' ? newMember.is_member : null),
    oldStatus: oldMember
      ? parseMemberStatus(str(oldMember.status), typeof oldMember.is_member === 'boolean' ? oldMember.is_member : null)
      : null,
    memberUserId: Math.trunc(num(user?.id) ?? 0),
    memberIsBot: user?.is_bot === true
  };
}

export function parseTelegramUpdates(result: unknown): TelegramUpdate[] {
  if (!Array.isArray(result)) return [];
  const out: TelegramUpdate[] = [];
  for (const entry of result) {
    if (!isRecord(entry)) continue;
    const updateId = num(entry.update_id);
    if (updateId === null) continue;
    const chatMember = parseChatMember(entry.my_chat_member);
    let message: TelegramMessage | null = null;
    if (entry.channel_post !== undefined) message = parseMessage(entry.channel_post, true);
    else if (entry.message !== undefined) message = parseMessage(entry.message, false);
    out.push({ updateId: Math.trunc(updateId), chatMember, message });
  }
  return out;
}

export function parseTelegramBotInfo(result: unknown): TelegramBotInfo | null {
  if (!isRecord(result)) return null;
  const id = num(result.id);
  if (id === null) return null;
  return {
    id: Math.trunc(id),
    username: str(result.username)?.replace(/^@+/, '') ?? null,
    firstName: str(result.first_name) ?? ''
  };
}

export function parseTelegramRemoteFile(result: unknown): TelegramRemoteFile | null {
  if (!isRecord(result)) return null;
  return {
    fileId: str(result.file_id) ?? '',
    fileUniqueId: str(result.file_unique_id) ?? '',
    fileSize: Math.max(0, Math.trunc(num(result.file_size) ?? 0)),
    filePath: str(result.file_path)
  };
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export function requestOffset(lastUpdateId: number): number | null {
  return Number.isFinite(lastUpdateId) && lastUpdateId > 0 ? lastUpdateId + 1 : null;
}

function mergeChat(existing: TelegramChatState, chat: TelegramChat): TelegramChatState {
  return {
    ...existing,
    title: chat.title.trim() || existing.title || 'Telegram chat',
    type: chat.type.trim() || existing.type,
    username: chat.username?.trim() || existing.username || ''
  };
}

export function plannedToPendingFile(planned: TelegramPlannedDownload): TelegramPendingFile {
  return {
    dedupeKey: planned.dedupeKey,
    chatId: planned.chatId,
    chatTitle: planned.chatTitle,
    chatUsername: planned.chatUsername ?? '',
    messageId: planned.messageId,
    messageDate: planned.messageDate,
    fileId: planned.file.fileId,
    fileUniqueId: planned.file.fileUniqueId,
    fileSize: planned.file.fileSize,
    fileName: planned.file.fileName ?? '',
    mimeType: planned.file.mimeType ?? '',
    durationSeconds: planned.file.durationSeconds,
    title: planned.file.title ?? '',
    performer: planned.file.performer ?? '',
    messageLink: planned.messageLink ?? '',
    isChannelPost: planned.isChannelPost
  };
}

export function pendingFileToPlanned(entry: TelegramPendingFile): TelegramPlannedDownload {
  return {
    dedupeKey: entry.dedupeKey,
    chatId: entry.chatId,
    chatTitle: entry.chatTitle,
    chatUsername: entry.chatUsername || null,
    messageId: entry.messageId,
    messageDate: entry.messageDate,
    file: {
      fileId: entry.fileId,
      fileUniqueId: entry.fileUniqueId,
      fileSize: entry.fileSize,
      fileName: entry.fileName || null,
      mimeType: entry.mimeType || null,
      durationSeconds: entry.durationSeconds,
      title: entry.title || null,
      performer: entry.performer || null
    },
    messageLink: entry.messageLink || null,
    isChannelPost: entry.isChannelPost
  };
}

export function planTelegramUpdates(
  current: TelegramState,
  incoming: TelegramUpdate[],
  botId = 0,
  maxDownloadBytes = MAX_CLOUD_DOWNLOAD_BYTES
): TelegramSyncPlan {
  const updates = incoming.filter((update) => update.updateId > current.lastUpdateId).sort((a, b) => a.updateId - b.updateId);
  if (updates.length === 0) {
    return {
      state: current,
      downloads: [],
      pendingLarge: [],
      duplicates: 0,
      ignoredBeforeJoin: 0,
      ignoredInactive: 0
    };
  }

  const earliestByChat = new Map<number, number>();
  for (const update of updates) {
    const message = update.message;
    if (!message || message.date <= 0) continue;
    const previous = earliestByChat.get(message.chat.id);
    if (previous === undefined || message.date < previous) earliestByChat.set(message.chat.id, message.date);
  }

  const chats: Record<string, TelegramChatState> = { ...current.chats };
  const processed = new Set<string>(current.processedFiles);
  const pending = new Map<string, TelegramPendingFile>();
  for (const entry of current.pendingLargeFiles) {
    if (entry.dedupeKey) pending.set(entry.dedupeKey, entry);
  }
  const downloads: TelegramPlannedDownload[] = [];
  const pendingLarge: TelegramPlannedDownload[] = [];
  let duplicates = 0;
  let ignoredBeforeJoin = 0;
  let ignoredInactive = 0;

  for (const update of updates) {
    const event = update.chatMember;
    if (event) {
      if (botId > 0 && event.memberUserId > 0 && event.memberUserId !== botId) continue;
      const key = String(event.chat.id);
      const existing = chats[key];
      const base = existing
        ? mergeChat(existing, event.chat)
        : {
            chatId: event.chat.id,
            title: event.chat.title || 'Telegram chat',
            type: event.chat.type,
            username: event.chat.username ?? '',
            joinedAt: 0,
            joinedAtConfirmed: false,
            active: false,
            lastMessageDate: 0
          };
      if (event.status === 'joined') {
        const keepsJoin =
          Boolean(existing && existing.active && existing.joinedAt > 0 && event.oldStatus === 'joined');
        const joinedAt = keepsJoin ? existing!.joinedAt : event.date > 0 ? event.date : 0;
        chats[key] = {
          ...base,
          joinedAt,
          joinedAtConfirmed: joinedAt > 0,
          active: true
        };
      } else if (event.status === 'left') {
        chats[key] = { ...base, active: false };
      } else {
        chats[key] = base;
      }
      continue;
    }

    const message = update.message;
    if (!message || message.date <= 0) continue;
    const key = String(message.chat.id);
    const fallbackJoinedAt = earliestByChat.get(message.chat.id) ?? message.date;
    const existing = chats[key];
    let chatState: TelegramChatState;
    if (!existing) {
      chatState = {
        chatId: message.chat.id,
        title: message.chat.title || 'Telegram chat',
        type: message.chat.type,
        username: message.chat.username ?? '',
        joinedAt: fallbackJoinedAt,
        joinedAtConfirmed: false,
        active: true,
        lastMessageDate: message.date
      };
    } else {
      const merged = mergeChat(existing, message.chat);
      chatState = {
        ...merged,
        lastMessageDate: Math.max(existing.lastMessageDate, message.date),
        joinedAt: merged.joinedAt <= 0 ? fallbackJoinedAt : merged.joinedAt,
        joinedAtConfirmed: merged.joinedAt <= 0 ? false : merged.joinedAtConfirmed
      };
    }
    chats[key] = chatState;

    if (!chatState.active) {
      ignoredInactive += 1;
      continue;
    }
    if (chatState.joinedAt <= 0 || message.date < chatState.joinedAt) {
      ignoredBeforeJoin += 1;
      continue;
    }
    const file = eligibleTelegramAudio(message);
    if (!file) continue;
    const dedupeKey = telegramDedupeKey(message, file);
    if (processed.has(dedupeKey) || pending.has(dedupeKey)) {
      duplicates += 1;
      continue;
    }
    const planned: TelegramPlannedDownload = {
      dedupeKey,
      chatId: message.chat.id,
      chatTitle: chatState.title || 'Telegram',
      chatUsername: message.chat.username?.trim() || chatState.username || null,
      messageId: message.messageId,
      messageDate: message.date,
      file,
      messageLink: messageLinkFor(message.chat, message.messageId),
      isChannelPost: Boolean(message.isChannelPost)
    };
    if (file.fileSize > maxDownloadBytes) {
      pending.set(dedupeKey, plannedToPendingFile(planned));
      pendingLarge.push(planned);
    } else {
      processed.add(dedupeKey);
      downloads.push(planned);
    }
  }

  const chatEntries = Object.entries(chats);
  const boundedChats: Record<string, TelegramChatState> =
    chatEntries.length > TELEGRAM_MAX_TRACKED_CHATS
      ? Object.fromEntries(
          chatEntries
            .sort(
              (a, b) =>
                Math.max(b[1].lastMessageDate, b[1].joinedAt) - Math.max(a[1].lastMessageDate, a[1].joinedAt)
            )
            .slice(0, TELEGRAM_MAX_TRACKED_CHATS)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
        )
      : chats;
  const processedList = [...processed];
  const boundedProcessed =
    processedList.length > TELEGRAM_MAX_PROCESSED_KEYS
      ? processedList.slice(-TELEGRAM_MAX_PROCESSED_KEYS)
      : processedList;
  const pendingList = [...pending.values()];
  const boundedPending =
    pendingList.length > TELEGRAM_MAX_PENDING_LARGE_FILES
      ? pendingList.slice(-TELEGRAM_MAX_PENDING_LARGE_FILES)
      : pendingList;

  return {
    state: {
      ...current,
      lastUpdateId: updates.reduce((max, update) => Math.max(max, update.updateId), current.lastUpdateId),
      chats: boundedChats,
      processedFiles: boundedProcessed,
      pendingLargeFiles: boundedPending
    },
    downloads,
    pendingLarge,
    duplicates,
    ignoredBeforeJoin,
    ignoredInactive
  };
}
