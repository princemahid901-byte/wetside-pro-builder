export const STRICT_RINGTONE_SECONDS = 30;
export const ACTIVE_RINGTONE_ID_KEY = 'activeRingtoneId';
export const PENDING_CALL_TUNE_GATE_KEY = 'pendingCallTuneGate';

export interface MyMusicTrackRecord {
  id: string;
  title: string;
  durationSec: number;
  blob: Blob;
  mimeType: string;
  fileSize: number;
  createdAt: number;
}

export interface CallRingtoneRecord {
  id: string;
  name: string;
  sourceTitle: string;
  sourceType: 'upload' | 'my-music' | 'online-preview' | 'direct-url';
  startSec: number;
  endSec: number;
  durationSec: number;
  maxDurationSec: number;
  blob?: Blob;
  streamUrl?: string;
  createdAt: number;
}

export interface PendingCallTuneGate {
  trackId: string;
  title: string;
  previewUrl: string;
  sourceType: 'upload' | 'my-music' | 'online-preview' | 'direct-url';
  createdAt: number;
  returnRoute: string;
  startSec?: number;
  endSec?: number;
  durationSec?: number;
  artist?: string;
  targetUserId?: string;
  targetName?: string;
}

const DB_NAME = 'orio_audio_library_db';
const DB_VERSION = 2;
export const MY_MUSIC_STORE = 'orio_my_music_tracks';
export const CALL_RINGTONES_STORE = 'orio_call_ringtones';
export const AUDIO_META_STORE = 'orio_audio_meta';
const PENDING_GATE_MAX_AGE_MS = 30 * 60 * 1000;

function openAudioLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MY_MUSIC_STORE)) {
        db.createObjectStore(MY_MUSIC_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CALL_RINGTONES_STORE)) {
        db.createObjectStore(CALL_RINGTONES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(AUDIO_META_STORE)) {
        db.createObjectStore(AUDIO_META_STORE, { keyPath: 'key' });
      }
    };
    req.onblocked = () => {
      reject(new Error('IndexedDB upgrade blocked by another open tab.'));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open audio database.'));
  });
}

function dispatchLibraryEvent(name: 'orio-my-music-changed' | 'orio-call-ringtones-changed'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(name));
  }
}

// --- Atomic Post-Ad Call Tune Handoff (sessionStorage: pendingCallTuneGate) ---
export function savePendingCallTuneGate(gate: PendingCallTuneGate): boolean {
  if (typeof window === 'undefined') return false;
  try {
    sessionStorage.setItem(PENDING_CALL_TUNE_GATE_KEY, JSON.stringify(gate));
    return true;
  } catch {
    return false;
  }
}

export function readPendingCallTuneGate(): PendingCallTuneGate | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PENDING_CALL_TUNE_GATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCallTuneGate>;
    if (!parsed || !parsed.trackId || !parsed.title || !parsed.createdAt) {
      sessionStorage.removeItem(PENDING_CALL_TUNE_GATE_KEY);
      return null;
    }
    if (Date.now() - Number(parsed.createdAt) > PENDING_GATE_MAX_AGE_MS) {
      sessionStorage.removeItem(PENDING_CALL_TUNE_GATE_KEY);
      return null;
    }
    return {
      trackId: String(parsed.trackId),
      title: String(parsed.title),
      previewUrl: String(parsed.previewUrl || ''),
      sourceType: (parsed.sourceType || 'online-preview') as PendingCallTuneGate['sourceType'],
      createdAt: Number(parsed.createdAt),
      returnRoute: String(parsed.returnRoute || 'settings'),
      startSec: typeof parsed.startSec === 'number' ? parsed.startSec : undefined,
      endSec: typeof parsed.endSec === 'number' ? parsed.endSec : undefined,
      durationSec: typeof parsed.durationSec === 'number' ? parsed.durationSec : undefined,
      artist: parsed.artist ? String(parsed.artist) : undefined,
      targetUserId: parsed.targetUserId ? String(parsed.targetUserId) : undefined,
      targetName: parsed.targetName ? String(parsed.targetName) : undefined,
    };
  } catch {
    return null;
  }
}

export function consumePendingCallTuneGate(): PendingCallTuneGate | null {
  const gate = readPendingCallTuneGate();
  clearPendingCallTuneGate();
  return gate;
}

export function clearPendingCallTuneGate(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(PENDING_CALL_TUNE_GATE_KEY);
  } catch {}
}

// --- Active Ringtone ID Persistence (localStorage + IndexedDB) ---
export async function setActiveRingtoneId(id: string): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(ACTIVE_RINGTONE_ID_KEY, id);
    } catch {}
  }
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_META_STORE, 'readwrite');
      tx.objectStore(AUDIO_META_STORE).put({ key: ACTIVE_RINGTONE_ID_KEY, value: id });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function getActiveRingtoneId(): Promise<string | null> {
  if (typeof window !== 'undefined') {
    try {
      const localId = localStorage.getItem(ACTIVE_RINGTONE_ID_KEY);
      if (localId) return localId;
    } catch {}
  }
  try {
    const db = await openAudioLibraryDb();
    const record = await new Promise<{ key: string; value?: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(AUDIO_META_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_META_STORE).get(ACTIVE_RINGTONE_ID_KEY);
      req.onsuccess = () => resolve(req.result as { key: string; value?: string } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record?.value || null;
  } catch {
    return null;
  }
}

export async function clearActiveRingtoneId(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(ACTIVE_RINGTONE_ID_KEY);
    } catch {}
  }
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_META_STORE, 'readwrite');
      tx.objectStore(AUDIO_META_STORE).delete(ACTIVE_RINGTONE_ID_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function listMyMusicTracks(): Promise<MyMusicTrackRecord[]> {
  try {
    const db = await openAudioLibraryDb();
    const items = await new Promise<MyMusicTrackRecord[]>((resolve, reject) => {
      const tx = db.transaction(MY_MUSIC_STORE, 'readonly');
      const req = tx.objectStore(MY_MUSIC_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function saveMyMusicTrack(track: MyMusicTrackRecord): Promise<boolean> {
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MY_MUSIC_STORE, 'readwrite');
      tx.objectStore(MY_MUSIC_STORE).put(track);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    dispatchLibraryEvent('orio-my-music-changed');
    return true;
  } catch {
    return false;
  }
}

export async function renameMyMusicTrack(id: string, nextTitle: string): Promise<boolean> {
  const cleanTitle = nextTitle.trim();
  if (!cleanTitle) return false;
  try {
    const db = await openAudioLibraryDb();
    const existing = await new Promise<MyMusicTrackRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(MY_MUSIC_STORE, 'readonly');
      const req = tx.objectStore(MY_MUSIC_STORE).get(id);
      req.onsuccess = () => resolve(req.result as MyMusicTrackRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!existing) {
      db.close();
      return false;
    }
    const updated: MyMusicTrackRecord = { ...existing, title: cleanTitle.slice(0, 120) };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MY_MUSIC_STORE, 'readwrite');
      tx.objectStore(MY_MUSIC_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    dispatchLibraryEvent('orio-my-music-changed');
    return true;
  } catch {
    return false;
  }
}

export async function deleteMyMusicTrack(id: string): Promise<boolean> {
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MY_MUSIC_STORE, 'readwrite');
      tx.objectStore(MY_MUSIC_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    dispatchLibraryEvent('orio-my-music-changed');
    return true;
  } catch {
    return false;
  }
}

export async function listCallRingtones15s(): Promise<CallRingtoneRecord[]> {
  try {
    const db = await openAudioLibraryDb();
    const items = await new Promise<CallRingtoneRecord[]>((resolve, reject) => {
      const tx = db.transaction(CALL_RINGTONES_STORE, 'readonly');
      const req = tx.objectStore(CALL_RINGTONES_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function getCallRingtoneById(id: string): Promise<CallRingtoneRecord | null> {
  if (!id) return null;
  try {
    const db = await openAudioLibraryDb();
    const item = await new Promise<CallRingtoneRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(CALL_RINGTONES_STORE, 'readonly');
      const req = tx.objectStore(CALL_RINGTONES_STORE).get(id);
      req.onsuccess = () => resolve(req.result as CallRingtoneRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return item || null;
  } catch {
    return null;
  }
}

export async function loadActiveCallRingtoneRecord(): Promise<CallRingtoneRecord | null> {
  const activeId = await getActiveRingtoneId();
  if (activeId) {
    const matched = await getCallRingtoneById(activeId);
    if (matched) return matched;
  }
  // Fallback to the most recently saved 15s ringtone if active ID wasn't persisted yet
  const all = await listCallRingtones15s();
  return all.length > 0 ? all[0] : null;
}

export async function saveCallRingtone15s(record: CallRingtoneRecord): Promise<boolean> {
  const safeStart = Math.max(0, Number.isFinite(record.startSec) ? record.startSec : 0);
  const safeDuration = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, record.durationSec));
  const normalized: CallRingtoneRecord = {
    ...record,
    startSec: safeStart,
    durationSec: safeDuration,
    endSec: Math.max(safeStart + 0.5, Math.min(safeStart + STRICT_RINGTONE_SECONDS, record.endSec)),
    maxDurationSec: STRICT_RINGTONE_SECONDS,
  };
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CALL_RINGTONES_STORE, 'readwrite');
      tx.objectStore(CALL_RINGTONES_STORE).put(normalized);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    // Explicit read-back verification before declaring save successful
    const verified = await new Promise<CallRingtoneRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(CALL_RINGTONES_STORE, 'readonly');
      const req = tx.objectStore(CALL_RINGTONES_STORE).get(normalized.id);
      req.onsuccess = () => resolve(req.result as CallRingtoneRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!verified || verified.id !== normalized.id) {
      return false;
    }
    dispatchLibraryEvent('orio-call-ringtones-changed');
    return true;
  } catch {
    return false;
  }
}

export async function deleteCallRingtone15s(id: string): Promise<boolean> {
  try {
    const db = await openAudioLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CALL_RINGTONES_STORE, 'readwrite');
      tx.objectStore(CALL_RINGTONES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    const currentActiveId = await getActiveRingtoneId();
    if (currentActiveId === id) {
      await clearActiveRingtoneId();
    }
    dispatchLibraryEvent('orio-call-ringtones-changed');
    return true;
  } catch {
    return false;
  }
}

export function probeAudioBlobDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (dur: number) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
      try {
        URL.revokeObjectURL(url);
      } catch {}
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };
    const timer = window.setTimeout(() => done(0), 6000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    audio.src = url;
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Encode failed'));
    reader.onerror = () => reject(new Error('Read failed'));
    reader.readAsDataURL(blob);
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
