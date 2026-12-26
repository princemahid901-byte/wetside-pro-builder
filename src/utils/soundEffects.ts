import {
  saveRingtoneDataToIdb,
  loadRingtoneDataFromIdb,
  clearRingtoneDataFromIdb,
} from './audioTrimmer';
import {
  ACTIVE_RINGTONE_ID_KEY,
  setActiveRingtoneId,
  clearActiveRingtoneId,
  loadActiveCallRingtoneRecord,
} from './audioLibraryIdb';

const SOUND_MUTED_KEY = 'oriolivecall_sound_muted';

let sharedAudioCtx: AudioContext | null = null;
let pendingChimeCleanup: (() => void) | null = null;
let incomingRingTimer: number | null = null;
let outgoingRingTimer: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function isNotificationSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(SOUND_MUTED_KEY) === 'true';
}

export function setNotificationSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SOUND_MUTED_KEY, muted ? 'true' : 'false');
  if (muted) {
    stopAllCallSounds();
    cancelPendingNotificationChime();
  }
  window.dispatchEvent(new CustomEvent('oriolivecall-sound-pref', { detail: { muted } }));
}

let ringtoneAudioUnlocked = false;
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function unlockAudioEngine(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (typeof window !== 'undefined' && !ringtoneAudioUnlocked && !isRinging) {
    try {
      if (!ringtoneAudio) ringtoneAudio = new Audio();
      const el = ringtoneAudio;
      if (el.paused) {
        const prevMuted = el.muted;
        el.muted = true;
        el.src = SILENT_AUDIO_DATA_URI;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            ringtoneAudioUnlocked = true;
            if (!isRinging) {
              try {
                el.pause();
                el.currentTime = 0;
              } catch {}
              el.muted = prevMuted;
            }
          }).catch(() => {
            if (!isRinging) {
              el.muted = prevMuted;
            }
          });
        } else {
          el.muted = prevMuted;
        }
      }
    } catch {}
  }
}

type ToneNote = {
  freq: number;
  delay: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
};

function playToneSequence(notes: ToneNote[]): boolean {
  if (isNotificationSoundMuted()) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (ctx.state === 'suspended') {
    return false;
  }

  const now = ctx.currentTime;
  for (const note of notes) {
    try {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = note.type || 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.delay);

      const peak = note.gain ?? 0.14;
      gainNode.gain.setValueAtTime(0.0001, now + note.delay);
      gainNode.gain.exponentialRampToValueAtTime(peak, now + note.delay + 0.014);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + note.duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + note.delay);
      osc.stop(now + note.delay + note.duration + 0.025);
    } catch {
      return false;
    }
  }
  return true;
}

export function cancelPendingNotificationChime(): void {
  if (pendingChimeCleanup) {
    pendingChimeCleanup();
    pendingChimeCleanup = null;
  }
}

/**
 * Plays a pleasant notification ding for Google Cookies & Auth consent.
 * Defers once to the first pointerdown/keydown if browser autoplay policy blocks it.
 */
export function playCookieNotificationChime(options?: { deferIfBlocked?: boolean }): boolean {
  cancelPendingNotificationChime();
  if (isNotificationSoundMuted()) return false;

  const chimeNotes: ToneNote[] = [
    { freq: 783.99, delay: 0, duration: 0.16, type: 'sine', gain: 0.12 },
    { freq: 1046.5, delay: 0.11, duration: 0.28, type: 'triangle', gain: 0.14 },
  ];

  const played = playToneSequence(chimeNotes);
  if (played || options?.deferIfBlocked === false || typeof window === 'undefined') {
    return played;
  }

  const unlockAndPlay = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    ctx
      .resume()
      .then(() => {
        playToneSequence(chimeNotes);
      })
      .catch(() => {});
    cancelPendingNotificationChime();
  };

  window.addEventListener('pointerdown', unlockAndPlay, { once: true });
  window.addEventListener('keydown', unlockAndPlay, { once: true });
  pendingChimeCleanup = () => {
    window.removeEventListener('pointerdown', unlockAndPlay);
    window.removeEventListener('keydown', unlockAndPlay);
  };
  return false;
}

export function playCookieAcceptSound(): void {
  cancelPendingNotificationChime();
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.14, type: 'sine', gain: 0.12 },
    { freq: 659.25, delay: 0.08, duration: 0.16, type: 'sine', gain: 0.13 },
    { freq: 783.99, delay: 0.16, duration: 0.26, type: 'triangle', gain: 0.15 },
  ]);
}

export function playCookieDeclineSound(): void {
  cancelPendingNotificationChime();
  playToneSequence([
    { freq: 440, delay: 0, duration: 0.14, type: 'sine', gain: 0.11 },
    { freq: 349.23, delay: 0.11, duration: 0.22, type: 'sine', gain: 0.1 },
  ]);
}

export const RINGTONE_NAME_KEY = 'ringtoneName';
export const RINGTONE_URL_KEY = 'ringtoneUrl';
export const RINGTONE_CLIP_START_KEY = 'ringtoneClipStart';
export const RINGTONE_CLIP_END_KEY = 'ringtoneClipEnd';
const RINGTONE_RESET_FLAG_KEY = 'ringtoneResetToDefault';
const RINGTONE_IDB_SENTINEL = '__idb_ringtone__';

let ringtoneAudio: HTMLAudioElement | null = null;
let fallbackBurstActive = false;
let isRinging = false;
let activeRingMode: 'incoming' | 'outgoing' | null = null;
let activeRingUrl = '';
let resumeOnInteractHandler: (() => void) | null = null;
let beforeUnloadBound = false;
let cachedIdbRingtoneUrl: string | null = null;
let cachedObjectUrl: string | null = null;
let ringtoneLoopCheckTimer: number | null = null;

function replaceCachedObjectUrl(nextBlob?: Blob | null): string | null {
  if (cachedObjectUrl) {
    try {
      URL.revokeObjectURL(cachedObjectUrl);
    } catch {}
    cachedObjectUrl = null;
  }
  if (!nextBlob) return null;
  const created = URL.createObjectURL(nextBlob);
  cachedObjectUrl = created;
  return created;
}

function cleanupResumeListener(): void {
  if (resumeOnInteractHandler && typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', resumeOnInteractHandler);
    resumeOnInteractHandler = null;
  }
}

function bindBeforeUnloadStop(): void {
  if (beforeUnloadBound || typeof window === 'undefined') return;
  beforeUnloadBound = true;
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) {
      stopIncomingCallRingtone();
    }
  });
}

export function getSavedCustomRingtone(): {
  name: string;
  url: string;
  clipStart?: number;
  clipEnd?: number;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const name = localStorage.getItem(RINGTONE_NAME_KEY);
    const url = localStorage.getItem(RINGTONE_URL_KEY);
    if (!name || !url) return null;
    const rawStart = Number(localStorage.getItem(RINGTONE_CLIP_START_KEY));
    const rawEnd = Number(localStorage.getItem(RINGTONE_CLIP_END_KEY));
    const clipStart = Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : undefined;
    const clipEnd =
      Number.isFinite(rawEnd) && clipStart !== undefined && rawEnd > clipStart ? rawEnd : undefined;
    return {
      name,
      url: url === RINGTONE_IDB_SENTINEL ? cachedIdbRingtoneUrl || url : url,
      clipStart,
      clipEnd,
    };
  } catch {}
  return null;
}

export function setSavedCustomRingtone(
  name: string,
  url: string,
  clip?: { startSec: number; endSec: number },
  activeRingtoneId?: string
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(RINGTONE_NAME_KEY, name);
    try {
      localStorage.removeItem(RINGTONE_RESET_FLAG_KEY);
    } catch {}
    if (activeRingtoneId) {
      try {
        localStorage.setItem(ACTIVE_RINGTONE_ID_KEY, activeRingtoneId);
      } catch {}
      void setActiveRingtoneId(activeRingtoneId);
    }
    if (clip && Number.isFinite(clip.startSec) && Number.isFinite(clip.endSec) && clip.endSec > clip.startSec) {
      localStorage.setItem(RINGTONE_CLIP_START_KEY, String(clip.startSec));
      localStorage.setItem(RINGTONE_CLIP_END_KEY, String(clip.endSec));
    } else {
      localStorage.removeItem(RINGTONE_CLIP_START_KEY);
      localStorage.removeItem(RINGTONE_CLIP_END_KEY);
    }

    // Revoke any stale blob objectURL only when replacing
    if (cachedObjectUrl && url !== cachedObjectUrl) {
      replaceCachedObjectUrl(null);
    }

    try {
      localStorage.setItem(RINGTONE_URL_KEY, url);
      if (url.startsWith('data:')) {
        cachedIdbRingtoneUrl = url;
        void saveRingtoneDataToIdb(url);
      } else {
        cachedIdbRingtoneUrl = null;
        void clearRingtoneDataFromIdb();
      }
    } catch {
      // localStorage quota full (e.g. large custom theme photo) — store safely in IndexedDB!
      cachedIdbRingtoneUrl = url;
      localStorage.setItem(RINGTONE_URL_KEY, RINGTONE_IDB_SENTINEL);
      void saveRingtoneDataToIdb(url);
    }

    window.dispatchEvent(
      new CustomEvent('oriolivecall-ringtone-changed', {
        detail: { name, url, activeRingtoneId },
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearSavedCustomRingtone(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(RINGTONE_NAME_KEY);
    localStorage.removeItem(RINGTONE_URL_KEY);
    localStorage.removeItem(RINGTONE_CLIP_START_KEY);
    localStorage.removeItem(RINGTONE_CLIP_END_KEY);
    localStorage.removeItem(ACTIVE_RINGTONE_ID_KEY);
    localStorage.setItem(RINGTONE_RESET_FLAG_KEY, '1');
  } catch {}
  cachedIdbRingtoneUrl = null;
  replaceCachedObjectUrl(null);
  void clearActiveRingtoneId();
  void clearRingtoneDataFromIdb();
  stopAllCallSounds();
  window.dispatchEvent(new CustomEvent('oriolivecall-ringtone-changed', { detail: null }));
}

export interface FriendRingtoneMeta {
  url: string;
  title: string;
  artist?: string;
  clipStart?: number;
  clipEnd?: number;
}

function getFriendRingtoneStorageKey(targetUserId: string): string {
  const cleanId = String(targetUserId || 'default').trim().toLowerCase().replace(/[^a-z0-9._@-]+/g, '_');
  return `orio_friend_ringtone_${cleanId || 'default'}`;
}

export function getSavedFriendRingtone(targetUserId: string): FriendRingtoneMeta | null {
  if (typeof window === 'undefined' || !targetUserId) return null;
  try {
    const raw = localStorage.getItem(getFriendRingtoneStorageKey(targetUserId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FriendRingtoneMeta>;
    if (!parsed?.url || !parsed?.title) return null;
    return {
      url: String(parsed.url),
      title: String(parsed.title),
      artist: parsed.artist ? String(parsed.artist) : undefined,
      clipStart: typeof parsed.clipStart === 'number' ? parsed.clipStart : undefined,
      clipEnd: typeof parsed.clipEnd === 'number' ? parsed.clipEnd : undefined,
    };
  } catch {
    return null;
  }
}

export function setSavedFriendRingtone(targetUserId: string, meta: FriendRingtoneMeta): boolean {
  if (typeof window === 'undefined' || !targetUserId || !meta?.url || !meta?.title) return false;
  try {
    localStorage.setItem(getFriendRingtoneStorageKey(targetUserId), JSON.stringify(meta));
    window.dispatchEvent(
      new CustomEvent('oriolivecall-friend-ringtone-changed', {
        detail: { targetUserId, meta },
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearSavedFriendRingtone(targetUserId: string): void {
  if (typeof window === 'undefined' || !targetUserId) return;
  try {
    localStorage.removeItem(getFriendRingtoneStorageKey(targetUserId));
    window.dispatchEvent(
      new CustomEvent('oriolivecall-friend-ringtone-changed', {
        detail: { targetUserId, meta: null },
      })
    );
  } catch {}
}

function startSynthesizedIncomingRingtone(): void {
  if (fallbackBurstActive || !isRinging || typeof window === 'undefined' || isNotificationSoundMuted()) return;
  fallbackBurstActive = true;
  const playBurst = () => {
    if (!isRinging || isNotificationSoundMuted()) return;
    playToneSequence([
      { freq: 523.25, delay: 0, duration: 0.18, type: 'sine', gain: 0.13 },
      { freq: 659.25, delay: 0.16, duration: 0.18, type: 'sine', gain: 0.13 },
      { freq: 783.99, delay: 0.32, duration: 0.28, type: 'triangle', gain: 0.14 },
      { freq: 659.25, delay: 0.68, duration: 0.18, type: 'sine', gain: 0.11 },
      { freq: 783.99, delay: 0.84, duration: 0.34, type: 'triangle', gain: 0.13 },
    ]);
  };
  playBurst();
  incomingRingTimer = window.setInterval(playBurst, 2600);
}

function startSynthesizedOutgoingRingback(): void {
  if (fallbackBurstActive || !isRinging || typeof window === 'undefined' || isNotificationSoundMuted()) return;
  fallbackBurstActive = true;
  const playBurst = () => {
    if (!isRinging || isNotificationSoundMuted()) return;
    playToneSequence([
      // Soft harmonic ring pulse 1
      { freq: 440, delay: 0, duration: 0.42, type: 'sine', gain: 0.095 },
      { freq: 480, delay: 0, duration: 0.42, type: 'sine', gain: 0.075 },
      { freq: 880, delay: 0.01, duration: 0.24, type: 'triangle', gain: 0.028 },
      // Soft harmonic ring pulse 2
      { freq: 440, delay: 0.56, duration: 0.46, type: 'sine', gain: 0.1 },
      { freq: 480, delay: 0.56, duration: 0.46, type: 'sine', gain: 0.08 },
      { freq: 880, delay: 0.57, duration: 0.28, type: 'triangle', gain: 0.03 },
    ]);
  };
  playBurst();
  outgoingRingTimer = window.setInterval(playBurst, 2200);
}

function playSynthesizedFallbackForMode(mode: 'incoming' | 'outgoing' | null): void {
  if (mode === 'outgoing') {
    startSynthesizedOutgoingRingback();
  } else {
    startSynthesizedIncomingRingtone();
  }
}

function isRingtoneExplicitlyReset(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(RINGTONE_RESET_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function safeSeekAndPlayAudio(
  audio: HTMLAudioElement,
  resolvedUrl: string,
  clipStart?: number,
  clipEnd?: number,
  onDecodeError?: () => void
): void {
  const hasClip =
    clipStart !== undefined && clipEnd !== undefined && Number.isFinite(clipStart) && Number.isFinite(clipEnd) && clipEnd > clipStart;

  audio.loop = !hasClip;
  audio.volume = 0.85;
  audio.preload = 'auto';

  if (ringtoneLoopCheckTimer !== null) {
    window.clearInterval(ringtoneLoopCheckTimer);
    ringtoneLoopCheckTimer = null;
  }

  const startPlayback = () => {
    if (!isRinging || isNotificationSoundMuted()) return;
    if (hasClip && clipStart !== undefined && clipStart > 0) {
      try {
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;
        audio.currentTime = dur !== undefined ? Math.min(clipStart, Math.max(0, dur - 0.5)) : clipStart;
      } catch {}
    } else {
      try {
        audio.currentTime = 0;
      } catch {}
    }

    if (hasClip && clipStart !== undefined && clipEnd !== undefined) {
      ringtoneLoopCheckTimer = window.setInterval(() => {
        if (!isRinging || !ringtoneAudio) return;
        if (ringtoneAudio.currentTime >= clipEnd) {
          try {
            ringtoneAudio.currentTime = clipStart;
          } catch {}
        }
      }, 150);
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: any) => {
        if (!isRinging || isNotificationSoundMuted()) return;
        if (err?.name === 'NotSupportedError' && onDecodeError) {
          onDecodeError();
          return;
        }
        cleanupResumeListener();
        resumeOnInteractHandler = () => {
          resumeOnInteractHandler = null;
          if (isRinging && !isNotificationSoundMuted() && ringtoneAudio) {
            ringtoneAudio.play().catch(() => {
              if (!isRinging || isNotificationSoundMuted()) return;
              if (onDecodeError) onDecodeError();
              else playSynthesizedFallbackForMode(activeRingMode);
            });
          }
        };
        document.addEventListener('pointerdown', resumeOnInteractHandler, { once: true });
      });
    }
  };

  audio.onerror = () => {
    if (!isRinging || isNotificationSoundMuted()) return;
    if (onDecodeError) onDecodeError();
    else playSynthesizedFallbackForMode(activeRingMode);
  };

  // Clear old listeners and load cleanly before seeking
  audio.onloadedmetadata = null;
  try {
    audio.pause();
  } catch {}
  audio.muted = false;
  audio.src = resolvedUrl;
  activeRingUrl = resolvedUrl;
  audio.load();

  if (audio.readyState >= 1) {
    startPlayback();
  } else {
    let triggered = false;
    const onMeta = () => {
      if (triggered) return;
      triggered = true;
      audio.onloadedmetadata = null;
      startPlayback();
    };
    audio.onloadedmetadata = onMeta;
    // Fallback kick in case data/blob URL fires play cleanly without waiting on metadata event
    window.setTimeout(() => {
      if (!triggered && isRinging && !isNotificationSoundMuted()) {
        onMeta();
      }
    }, 450);
  }
}

async function tryPlayActiveRingtoneFromIdb(mode: 'incoming' | 'outgoing'): Promise<boolean> {
  if (!isRinging || activeRingMode !== mode || isNotificationSoundMuted()) return false;
  if (isRingtoneExplicitlyReset()) return false;
  try {
    const idbRecord = await loadActiveCallRingtoneRecord();
    if (!isRinging || activeRingMode !== mode || isNotificationSoundMuted()) return false;
    if (idbRecord?.blob) {
      const objUrl = replaceCachedObjectUrl(idbRecord.blob);
      if (objUrl) {
        cachedIdbRingtoneUrl = objUrl;
        if (!ringtoneAudio) ringtoneAudio = new Audio();
        safeSeekAndPlayAudio(ringtoneAudio, objUrl, undefined, undefined, () => {
          if (idbRecord.streamUrl && isRinging && activeRingMode === mode && !isNotificationSoundMuted() && ringtoneAudio) {
            safeSeekAndPlayAudio(ringtoneAudio, idbRecord.streamUrl, idbRecord.startSec, idbRecord.endSec);
          } else {
            playSynthesizedFallbackForMode(mode);
          }
        });
        return true;
      }
    }
    if (idbRecord?.streamUrl) {
      if (!ringtoneAudio) ringtoneAudio = new Audio();
      safeSeekAndPlayAudio(ringtoneAudio, idbRecord.streamUrl, idbRecord.startSec, idbRecord.endSec);
      return true;
    }
    const idbUrl = await loadRingtoneDataFromIdb();
    if (!isRinging || activeRingMode !== mode || isNotificationSoundMuted()) return false;
    if (idbUrl) {
      cachedIdbRingtoneUrl = idbUrl;
      if (!ringtoneAudio) ringtoneAudio = new Audio();
      const saved = getSavedCustomRingtone();
      safeSeekAndPlayAudio(ringtoneAudio, idbUrl, saved?.clipStart, saved?.clipEnd);
      return true;
    }
  } catch {}
  return false;
}

function playResolvedRingtoneUrl(
  resolvedUrl: string,
  mode: 'incoming' | 'outgoing',
  clipStart?: number,
  clipEnd?: number,
  allowIdbFallback = true
): void {
  if (!isRinging || activeRingMode !== mode || isNotificationSoundMuted()) return;
  try {
    if (!ringtoneAudio) {
      ringtoneAudio = new Audio();
    }
    safeSeekAndPlayAudio(
      ringtoneAudio,
      resolvedUrl,
      clipStart,
      clipEnd,
      allowIdbFallback
        ? () => {
            void tryPlayActiveRingtoneFromIdb(mode).then((ok) => {
              if (!ok && isRinging && activeRingMode === mode && !isNotificationSoundMuted()) {
                playSynthesizedFallbackForMode(mode);
              }
            });
          }
        : undefined
    );
  } catch {
    if (allowIdbFallback) {
      void tryPlayActiveRingtoneFromIdb(mode).then((ok) => {
        if (!ok && isRinging && activeRingMode === mode && !isNotificationSoundMuted()) {
          playSynthesizedFallbackForMode(mode);
        }
      });
    } else {
      playSynthesizedFallbackForMode(mode);
    }
  }
}

export interface CallRingtoneOverride {
  url?: string;
  title?: string;
  artist?: string;
  clipStart?: number;
  clipEnd?: number;
}

function startCallRingAudio(mode: 'incoming' | 'outgoing', override?: CallRingtoneOverride | null): void {
  if (typeof window === 'undefined' || isNotificationSoundMuted()) return;
  bindBeforeUnloadStop();

  const overrideUrl = override?.url && String(override.url).trim() ? String(override.url).trim() : '';
  const saved = overrideUrl
    ? {
        name: override?.title || 'Call Ringtone',
        url: overrideUrl,
        clipStart: override?.clipStart,
        clipEnd: override?.clipEnd,
      }
    : isRingtoneExplicitlyReset()
    ? null
    : getSavedCustomRingtone();

  // Do not restart mid-clip if the exact same ringtone is already active in this mode
  if (
    isRinging &&
    activeRingMode === mode &&
    saved?.url &&
    saved.url !== RINGTONE_IDB_SENTINEL &&
    activeRingUrl === saved.url &&
    ringtoneAudio
  ) {
    return;
  }

  stopAllCallSounds();
  isRinging = true;
  activeRingMode = mode;

  if (saved?.url) {
    if (saved.url === RINGTONE_IDB_SENTINEL) {
      void tryPlayActiveRingtoneFromIdb(mode).then((ok) => {
        if (!ok && isRinging && activeRingMode === mode && !isNotificationSoundMuted()) {
          playSynthesizedFallbackForMode(mode);
        }
      });
      return;
    }
    playResolvedRingtoneUrl(saved.url, mode, saved.clipStart, saved.clipEnd, true);
    return;
  }

  if (isRingtoneExplicitlyReset()) {
    playSynthesizedFallbackForMode(mode);
    return;
  }

  // Fallback check: restore active/latest saved ringtone from IndexedDB orio_call_ringtones
  void tryPlayActiveRingtoneFromIdb(mode).then((ok) => {
    if (!ok && isRinging && activeRingMode === mode && !isNotificationSoundMuted()) {
      playSynthesizedFallbackForMode(mode);
    }
  });
}

/**
 * Starts the incoming call ringtone loop.
 * Uses the caller's shared ringtone override if provided in signaling metadata,
 * otherwise falls back to the callee's saved custom ringtone (localStorage or IndexedDB Blob) or synthesized chime.
 * Always loops until answered or declined.
 */
export function startIncomingCall(
  _callerName = 'Incoming Call',
  override?: CallRingtoneOverride | null
): void {
  startCallRingAudio('incoming', override);
}

/**
 * Looping pleasant ringtone for incoming video/audio calls.
 */
export function playIncomingCallRingtone(): void {
  startIncomingCall();
}

function stopSharedRingAudio(): void {
  isRinging = false;
  activeRingMode = null;
  activeRingUrl = '';
  fallbackBurstActive = false;
  cleanupResumeListener();
  if (incomingRingTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(incomingRingTimer);
    incomingRingTimer = null;
  }
  if (outgoingRingTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(outgoingRingTimer);
    outgoingRingTimer = null;
  }
  if (ringtoneLoopCheckTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(ringtoneLoopCheckTimer);
    ringtoneLoopCheckTimer = null;
  }
  if (ringtoneAudio) {
    try {
      ringtoneAudio.onloadedmetadata = null;
      ringtoneAudio.onerror = null;
      ringtoneAudio.pause();
      ringtoneAudio.currentTime = 0;
    } catch {}
  }
}

export function stopIncomingCallRingtone(): void {
  if (activeRingMode === 'outgoing') return;
  stopSharedRingAudio();
}

/**
 * Plays the user's saved custom/friend/IndexedDB call ringtone while dialing/ringing an outgoing call,
 * falling back to a pleasant harmonic ringback tone when no custom ringtone is saved.
 */
export function playOutgoingCallRingback(override?: CallRingtoneOverride | null): void {
  if (typeof window === 'undefined' || isNotificationSoundMuted()) return;
  startCallRingAudio('outgoing', override);
}

export function stopOutgoingCallRingback(): void {
  if (outgoingRingTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(outgoingRingTimer);
    outgoingRingTimer = null;
  }
  if (activeRingMode === 'outgoing') {
    stopSharedRingAudio();
  }
}

export function stopAllCallSounds(): void {
  stopSharedRingAudio();
}

export function playCallConnectedSound(): void {
  stopAllCallSounds();
  playToneSequence([
    { freq: 587.33, delay: 0, duration: 0.11, type: 'sine', gain: 0.12 },
    { freq: 880, delay: 0.09, duration: 0.24, type: 'triangle', gain: 0.14 },
  ]);
}

export function playCallEndedSound(): void {
  stopAllCallSounds();
  playToneSequence([
    { freq: 440, delay: 0, duration: 0.13, type: 'sine', gain: 0.11 },
    { freq: 329.63, delay: 0.11, duration: 0.22, type: 'sine', gain: 0.1 },
  ]);
}

export function playMatchFoundSound(): void {
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.12, type: 'triangle', gain: 0.13 },
    { freq: 659.25, delay: 0.08, duration: 0.14, type: 'triangle', gain: 0.13 },
    { freq: 783.99, delay: 0.16, duration: 0.16, type: 'triangle', gain: 0.14 },
    { freq: 1046.5, delay: 0.25, duration: 0.3, type: 'sine', gain: 0.14 },
  ]);
}

let lastIncomingMsgSoundAt = 0;

/**
 * Throttled gentle chime for incoming chat messages so rapid bursts stay pleasant.
 */
export function playMessageReceivedSound(): void {
  const now = Date.now();
  if (now - lastIncomingMsgSoundAt < 900) return;
  lastIncomingMsgSoundAt = now;
  playToneSequence([
    { freq: 659.25, delay: 0, duration: 0.09, type: 'sine', gain: 0.1 },
    { freq: 987.77, delay: 0.07, duration: 0.16, type: 'sine', gain: 0.11 },
  ]);
}

export function playMessageSentSound(): void {
  playToneSequence([
    { freq: 587.33, delay: 0, duration: 0.06, type: 'sine', gain: 0.07 },
    { freq: 783.99, delay: 0.04, duration: 0.09, type: 'sine', gain: 0.065 },
  ]);
}

export function playNotificationSound(): void {
  playToneSequence([
    { freq: 880, delay: 0, duration: 0.12, type: 'sine', gain: 0.11 },
    { freq: 1174.66, delay: 0.1, duration: 0.22, type: 'triangle', gain: 0.11 },
  ]);
}

export function playCameraShutterSound(): void {
  playToneSequence([
    { freq: 1100, delay: 0, duration: 0.035, type: 'triangle', gain: 0.12 },
    { freq: 520, delay: 0.03, duration: 0.055, type: 'square', gain: 0.04 },
  ]);
}
