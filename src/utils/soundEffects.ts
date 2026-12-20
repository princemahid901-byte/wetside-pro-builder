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

export function unlockAudioEngine(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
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

/**
 * Looping pleasant ringtone for incoming video/audio calls.
 */
export function playIncomingCallRingtone(): void {
  if (typeof window === 'undefined' || isNotificationSoundMuted()) return;
  stopIncomingCallRingtone();
  stopOutgoingCallRingback();

  const playBurst = () => {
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

export function stopIncomingCallRingtone(): void {
  if (incomingRingTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(incomingRingTimer);
    incomingRingTimer = null;
  }
}

/**
 * Subtle classic ringback tone while dialing an outgoing call.
 */
export function playOutgoingCallRingback(): void {
  if (typeof window === 'undefined' || isNotificationSoundMuted()) return;
  stopOutgoingCallRingback();
  stopIncomingCallRingtone();

  const playBurst = () => {
    playToneSequence([
      { freq: 440, delay: 0, duration: 0.55, type: 'sine', gain: 0.065 },
      { freq: 480, delay: 0, duration: 0.55, type: 'sine', gain: 0.065 },
    ]);
  };

  playBurst();
  outgoingRingTimer = window.setInterval(playBurst, 2800);
}

export function stopOutgoingCallRingback(): void {
  if (outgoingRingTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(outgoingRingTimer);
    outgoingRingTimer = null;
  }
}

export function stopAllCallSounds(): void {
  stopIncomingCallRingtone();
  stopOutgoingCallRingback();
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
