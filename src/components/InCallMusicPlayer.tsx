import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Music,
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  Volume2,
  Volume1,
  VolumeX,
  Upload,
  X,
  Minus,
  Plus,
  Loader2,
  Trash2,
  AlertCircle,
  Repeat,
  ExternalLink,
  HardDrive,
  GripHorizontal,
  Maximize2,
  Pencil,
  Phone,
  Bell,
  Check,
  Scissors,
} from 'lucide-react';
import {
  STRICT_RINGTONE_SECONDS,
  MyMusicTrackRecord,
  CallRingtoneRecord,
  listMyMusicTracks,
  saveMyMusicTrack,
  renameMyMusicTrack,
  deleteMyMusicTrack,
  listCallRingtones15s,
  saveCallRingtone15s,
  deleteCallRingtone15s,
  setActiveRingtoneId,
  savePendingCallTuneGate,
  consumePendingCallTuneGate,
  blobToDataUrl,
  probeAudioBlobDuration,
  formatFileSize,
} from '../utils/audioLibraryIdb';
import {
  decodeAudioFromFile,
  computeWaveformPeaks,
  generateFallbackWaveformPeaks,
  trimAudioBufferToWav,
  formatAudioTime,
} from '../utils/audioTrimmer';
import {
  getSavedCustomRingtone,
  setSavedCustomRingtone,
  stopIncomingCallRingtone,
  unlockAudioEngine,
  isNotificationSoundMuted,
  setNotificationSoundMuted,
} from '../utils/soundEffects';
import { openExternalAdSafely } from '../utils/fullscreen';
import { recordAdRuntimeEvent } from '../utils/adAudit';
import { TimelineAudioTrimmer } from './TimelineAudioTrimmer';

const SMART_LINK_URL = 'https://asiafilm.org/4/3563f59438415f09872717b4f2677d02';

export interface CallMusicTrack {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  previewUrl: string;
  source: 'my-music' | 'full-upload' | 'full-url' | 'full-library' | 'itunes-preview';
  isFullSong: boolean;
  durationHint?: number;
  fileSize?: string;
  blob?: Blob;
}

interface InCallMusicPlayerProps {
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  onOpenDrawer: () => void;
  stopSignal: number;
  onPlaybackChange?: (state: { isPlaying: boolean; hasTrack: boolean; title?: string }) => void;
  lang: 'en' | 'bn';
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const VOLUME_STORAGE_KEY = 'orio_call_music_volume';
const STOP_ON_END_STORAGE_KEY = 'orio_call_music_stop_on_end';
const LOOP_STORAGE_KEY = 'orio_call_music_loop';
const ACTIVE_TAB_STORAGE_KEY = 'orio_call_music_tab';
const BAR_POS_STORAGE_KEY = 'orio_music_bar_pos';
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;

function isMp3File(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return /\.mp3$/i.test(file.name) || mime === 'audio/mpeg' || mime === 'audio/mp3';
}

export const CURATED_FULL_TRACKS: CallMusicTrack[] = [
  {
    id: 'full-lib-1',
    title: 'Electro Chill Horizon',
    artist: 'SoundHelix (Royalty-Free Full)',
    previewUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
    source: 'full-library',
    isFullSong: true,
    durationHint: 372,
  },
  {
    id: 'full-lib-2',
    title: 'Smooth Jazz & Sunset Breeze',
    artist: 'SoundHelix (Royalty-Free Full)',
    previewUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
    source: 'full-library',
    isFullSong: true,
    durationHint: 425,
  },
  {
    id: 'full-lib-3',
    title: 'Ambient Piano & Synth Echoes',
    artist: 'SoundHelix (Royalty-Free Full)',
    previewUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3',
    source: 'full-library',
    isFullSong: true,
    durationHint: 314,
  },
  {
    id: 'full-lib-4',
    title: 'Deep Focus Acoustic Beat',
    artist: 'SoundHelix (Royalty-Free Full)',
    previewUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3',
    source: 'full-library',
    isFullSong: true,
    durationHint: 388,
  },
];

interface PendingMusicRingtoneSave {
  name: string;
  sourceTitle: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  blob?: Blob;
  dataUrl: string;
  streamUrl?: string;
}

type PendingMusicAdAction =
  | { type: 'change-song'; track: CallMusicTrack }
  | { type: 'change-ringtone'; record: CallRingtoneRecord }
  | { type: 'save-ringtone'; payload: PendingMusicRingtoneSave }
  | { type: 'upload' }
  | null;

interface BarPos {
  x: number;
  y: number;
}

function loadInitialVolume(): number {
  try {
    const raw = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 0 && raw <= 100) return Math.round(raw);
  } catch {}
  return 70;
}

function loadInitialLoop(): boolean {
  try {
    return localStorage.getItem(LOOP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function loadInitialStopOnEnd(): boolean {
  try {
    return localStorage.getItem(STOP_ON_END_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function loadInitialTab(): 'my-music' | 'ringtones' {
  try {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (saved === 'my-music' || saved === 'ringtones') {
      return saved;
    }
  } catch {}
  return 'my-music';
}

function loadInitialBarPos(): BarPos | null {
  try {
    const raw = sessionStorage.getItem(BAR_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {}
  return null;
}

function formatTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? Math.floor(sec) : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const InCallMusicPlayer: React.FC<InCallMusicPlayerProps> = ({
  drawerOpen,
  onCloseDrawer,
  onOpenDrawer,
  stopSignal,
  onPlaybackChange,
  lang,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<'my-music' | 'ringtones'>(() => loadInitialTab());

  // IndexedDB My Music full songs & Saved 15s Call Ringtones
  const [myMusicTracks, setMyMusicTracks] = useState<MyMusicTrackRecord[]>([]);
  const [savedRingtones, setSavedRingtones] = useState<CallRingtoneRecord[]>([]);
  const [activeRingtoneName, setActiveRingtoneName] = useState<string>(
    () => getSavedCustomRingtone()?.name || ''
  );
  const [playingRingtoneId, setPlayingRingtoneId] = useState<string | null>(null);
  const [testRingingId, setTestRingingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  // Playback state
  const [activeTrack, setActiveTrack] = useState<CallMusicTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const [volume, setVolume] = useState<number>(() => loadInitialVolume());
  const [isMuted, setIsMuted] = useState(false);
  const [isLooping, setIsLooping] = useState<boolean>(() => loadInitialLoop());
  const [stopOnCallEnd, setStopOnCallEnd] = useState<boolean>(() => loadInitialStopOnEnd());

  // Any-Point / A-B Loop state (zero ads!)
  const [loopStartSec, setLoopStartSec] = useState<number | null>(null);
  const [loopEndSec, setLoopEndSec] = useState<number | null>(null);

  // Floating Notification-Style Bar draggable position (sessionStorage: orio_music_bar_pos)
  const [barPos, setBarPos] = useState<BarPos | null>(() => loadInitialBarPos());
  const [isDraggingBar, setIsDraggingBar] = useState(false);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const floatingBarRef = useRef<HTMLDivElement | null>(null);

  // Mandatory Light Mode Sponsored Ad Gate
  const [pendingAdAction, setPendingAdAction] = useState<PendingMusicAdAction>(null);

  // Built-in 30s Draggable Box Trimmer (accessible from ANY page via Music Center)
  const [trimLoading, setTrimLoading] = useState(false);
  const [trimProcessing, setTrimProcessing] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimSourceName, setTrimSourceName] = useState('');
  const [trimBuffer, setTrimBuffer] = useState<AudioBuffer | null>(null);
  const [trimFallbackUrl, setTrimFallbackUrl] = useState<string | null>(null);
  const [trimDuration, setTrimDuration] = useState(30);
  const [trimPeaks, setTrimPeaks] = useState<number[]>([]);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(STRICT_RINGTONE_SECONDS);
  const [trimPreviewPlaying, setTrimPreviewPlaying] = useState(false);
  const [trimPlayheadSec, setTrimPlayheadSec] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ringtonePreviewRef = useRef<HTMLAudioElement | null>(null);
  const ringtoneBlobUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const trimAudioCtxRef = useRef<AudioContext | null>(null);
  const trimSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const trimFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const trimPlayheadRafRef = useRef<number | null>(null);
  const trimPlayheadOriginRef = useRef<{ ctxStart: number; clipStart: number; clipEnd: number } | null>(null);
  const lastNonZeroVolumeRef = useRef<number>(loadInitialVolume() || 70);
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const pendingRingtoneFallbackTimerRef = useRef<number | null>(null);
  const pendingRingtoneHandoffRef = useRef<CallRingtoneRecord | null>(null);
  const pendingTrimSaveRef = useRef<PendingMusicRingtoneSave | null>(null);
  const prevStopSignalRef = useRef<number>(stopSignal);
  const stopOnCallEndRef = useRef(stopOnCallEnd);
  stopOnCallEndRef.current = stopOnCallEnd;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const loopStartRef = useRef<number | null>(loopStartSec);
  const loopEndRef = useRef<number | null>(loopEndSec);
  loopStartRef.current = loopStartSec;
  loopEndRef.current = loopEndSec;

  const getOrCreateBlobUrl = useCallback((id: string, blob: Blob): string => {
    const existing = objectUrlsRef.current.get(id);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    objectUrlsRef.current.set(id, url);
    return url;
  }, []);

  // Load & live-sync BOTH IndexedDB My Music library & Saved 15s Call Ringtones
  const refreshLibraries = useCallback(async () => {
    const [music, rings] = await Promise.all([
      listMyMusicTracks(),
      listCallRingtones15s(),
    ]);
    setMyMusicTracks(music);
    setSavedRingtones(rings);
    setActiveRingtoneName(getSavedCustomRingtone()?.name || '');
  }, []);

  useEffect(() => {
    void refreshLibraries();
    const onMyMusic = () => void listMyMusicTracks().then(setMyMusicTracks);
    const onRings = () => void listCallRingtones15s().then(setSavedRingtones);
    const onRingPref = () => setActiveRingtoneName(getSavedCustomRingtone()?.name || '');
    window.addEventListener('orio-my-music-changed', onMyMusic);
    window.addEventListener('orio-call-ringtones-changed', onRings);
    window.addEventListener('oriolivecall-ringtone-changed', onRingPref);
    return () => {
      window.removeEventListener('orio-my-music-changed', onMyMusic);
      window.removeEventListener('orio-call-ringtones-changed', onRings);
      window.removeEventListener('oriolivecall-ringtone-changed', onRingPref);
    };
  }, [refreshLibraries]);

  // Always refresh saved music & ringtones whenever the Music Center popup opens
  useEffect(() => {
    if (drawerOpen) {
      void refreshLibraries();
    }
  }, [drawerOpen, refreshLibraries]);

  const stopRingtonePreview = useCallback(() => {
    if (ringtonePreviewRef.current) {
      try {
        ringtonePreviewRef.current.onloadedmetadata = null;
        ringtonePreviewRef.current.ontimeupdate = null;
        ringtonePreviewRef.current.onerror = null;
        ringtonePreviewRef.current.pause();
        ringtonePreviewRef.current.currentTime = 0;
      } catch {}
    }
    if (ringtoneBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(ringtoneBlobUrlRef.current);
      } catch {}
      ringtoneBlobUrlRef.current = null;
    }
    setPlayingRingtoneId(null);
  }, []);

  const playRingtoneUrlSafely = useCallback(
    (
      recId: string,
      src: string,
      startSec?: number,
      endSec?: number,
      onFallback?: () => void,
      options?: { loop?: boolean; isTestRing?: boolean }
    ) => {
      if (!ringtonePreviewRef.current) {
        ringtonePreviewRef.current = new Audio();
      }
      const audio = ringtonePreviewRef.current;
      audio.onloadedmetadata = null;
      audio.ontimeupdate = null;
      audio.onended = null;
      audio.onerror = null;

      try {
        audio.pause();
      } catch {}
      audio.loop = Boolean(options?.loop);
      audio.src = src;
      audio.load();

      let triggered = false;
      const safeStart = typeof startSec === 'number' && Number.isFinite(startSec) && startSec > 0 ? startSec : 0;
      const safeEnd = typeof endSec === 'number' && Number.isFinite(endSec) && endSec > safeStart ? endSec : 0;

      audio.onended = () => {
        if (options?.loop) {
          try {
            audio.currentTime = safeStart;
            void audio.play();
          } catch {
            stopRingtonePreview();
            setTestRingingId(null);
          }
          return;
        }
        stopRingtonePreview();
        setTestRingingId(null);
      };
      audio.ontimeupdate = () => {
        if (safeEnd > 0 && audio.currentTime >= safeEnd) {
          if (options?.loop) {
            try {
              audio.currentTime = safeStart;
            } catch {}
          } else {
            stopRingtonePreview();
            setTestRingingId(null);
          }
        }
      };
      audio.onerror = () => {
        if (onFallback) {
          onFallback();
        } else {
          stopRingtonePreview();
          setTestRingingId(null);
          showToast(
            lang === 'bn' ? 'রিংটোন প্লে করা যায়নি।' : 'Could not play saved ringtone.',
            'error'
          );
        }
      };

      const startPlayback = () => {
        if (triggered) return;
        triggered = true;
        audio.onloadedmetadata = null;
        if (safeStart > 0) {
          try {
            const maxSeek =
              Number.isFinite(audio.duration) && audio.duration > 0
                ? Math.max(0, audio.duration - 0.5)
                : safeStart;
            audio.currentTime = Math.min(safeStart, maxSeek);
          } catch {}
        }
        audio
          .play()
          .then(() => {
            if (options?.isTestRing) {
              setTestRingingId(recId);
              setPlayingRingtoneId(null);
            } else {
              setPlayingRingtoneId(recId);
              setTestRingingId(null);
            }
          })
          .catch(() => {
            if (onFallback) {
              onFallback();
            } else {
              stopRingtonePreview();
              setTestRingingId(null);
              showToast(
                lang === 'bn' ? 'রিংটোন চালাতে আবার Play চাপুন।' : 'Tap Play again to preview ringtone.',
                'info'
              );
            }
          });
      };

      if (audio.readyState >= 1) {
        startPlayback();
      } else {
        audio.onloadedmetadata = startPlayback;
        window.setTimeout(() => {
          if (!triggered) startPlayback();
        }, 450);
      }
    },
    [lang, showToast, stopRingtonePreview]
  );

  const handleTogglePlayRingtone = useCallback(
    (rec: CallRingtoneRecord) => {
      if (playingRingtoneId === rec.id) {
        stopRingtonePreview();
        return;
      }
      stopRingtonePreview();
      stopIncomingCallRingtone();
      setTestRingingId(null);
      unlockAudioEngine();

      if (rec.blob) {
        const objUrl = URL.createObjectURL(rec.blob);
        ringtoneBlobUrlRef.current = objUrl;
        playRingtoneUrlSafely(
          rec.id,
          objUrl,
          undefined,
          undefined,
          rec.streamUrl
            ? () => {
                if (ringtoneBlobUrlRef.current) {
                  try { URL.revokeObjectURL(ringtoneBlobUrlRef.current); } catch {}
                  ringtoneBlobUrlRef.current = null;
                }
                playRingtoneUrlSafely(rec.id, rec.streamUrl!, rec.startSec, rec.endSec);
              }
            : undefined
        );
        return;
      }
      if (rec.streamUrl) {
        playRingtoneUrlSafely(rec.id, rec.streamUrl, rec.startSec, rec.endSec);
        return;
      }
      showToast(
        lang === 'bn' ? 'এই রিংটোনের অডিও ফাইল পাওয়া যায়নি।' : 'Audio file missing for this ringtone.',
        'error'
      );
    },
    [lang, playRingtoneUrlSafely, playingRingtoneId, showToast, stopRingtonePreview]
  );

  const handleActivateRingtone = useCallback(
    async (rec: CallRingtoneRecord, silent = false): Promise<boolean> => {
      let url = rec.streamUrl || '';
      const clip = rec.streamUrl && !rec.blob ? { startSec: rec.startSec, endSec: rec.endSec } : undefined;
      if (rec.blob) {
        try {
          url = await blobToDataUrl(rec.blob);
        } catch {
          url = rec.streamUrl || '';
        }
      }
      if (!url) {
        showToast(
          lang === 'bn' ? 'রিংটোন অ্যাক্টিভ করা যায়নি।' : 'Could not activate ringtone.',
          'error'
        );
        return false;
      }
      await setActiveRingtoneId(rec.id);
      setSavedCustomRingtone(rec.name, url, clip, rec.id);
      setActiveRingtoneName(rec.name);
      if (!silent) {
        showToast(
          lang === 'bn'
            ? `কল রিংটোন সেট হয়েছে: ${rec.name}`
            : `Active call ringtone set: ${rec.name}`,
          'success'
        );
      }
      return true;
    },
    [lang, showToast]
  );

  const handleTestRingtone = useCallback(
    (rec: CallRingtoneRecord) => {
      if (testRingingId === rec.id) {
        stopRingtonePreview();
        stopIncomingCallRingtone();
        setTestRingingId(null);
        return;
      }
      stopRingtonePreview();
      stopIncomingCallRingtone();
      unlockAudioEngine();
      if (isNotificationSoundMuted()) {
        setNotificationSoundMuted(false);
      }
      // Preview clip in a loop without overwriting the active call ringtone (ad-free preview)
      if (rec.blob) {
        const objUrl = URL.createObjectURL(rec.blob);
        ringtoneBlobUrlRef.current = objUrl;
        playRingtoneUrlSafely(
          rec.id,
          objUrl,
          undefined,
          undefined,
          rec.streamUrl
            ? () => {
                if (ringtoneBlobUrlRef.current) {
                  try { URL.revokeObjectURL(ringtoneBlobUrlRef.current); } catch {}
                  ringtoneBlobUrlRef.current = null;
                }
                playRingtoneUrlSafely(rec.id, rec.streamUrl!, rec.startSec, rec.endSec, undefined, {
                  loop: true,
                  isTestRing: true,
                });
              }
            : undefined,
          { loop: true, isTestRing: true }
        );
      } else if (rec.streamUrl) {
        playRingtoneUrlSafely(rec.id, rec.streamUrl, rec.startSec, rec.endSec, undefined, {
          loop: true,
          isTestRing: true,
        });
      } else {
        showToast(
          lang === 'bn' ? 'এই রিংটোনের অডিও ফাইল পাওয়া যায়নি।' : 'Audio file missing for this ringtone.',
          'error'
        );
        return;
      }
      showToast(
        lang === 'bn' ? `টেস্ট রিং চলছে: ${rec.name}` : `Testing call ring: ${rec.name}`,
        'info'
      );
    },
    [lang, playRingtoneUrlSafely, showToast, stopRingtonePreview, testRingingId]
  );

  const handleDeleteRingtone = useCallback(
    async (rec: CallRingtoneRecord) => {
      if (playingRingtoneId === rec.id) stopRingtonePreview();
      if (testRingingId === rec.id) {
        stopIncomingCallRingtone();
        setTestRingingId(null);
      }
      await deleteCallRingtone15s(rec.id);
      showToast(
        lang === 'bn' ? `রিংটোন মুছে ফেলা হয়েছে: ${rec.name}` : `Deleted ringtone: ${rec.name}`,
        'info'
      );
    },
    [lang, playingRingtoneId, showToast, stopRingtonePreview, testRingingId]
  );

  // Build unified playlists
  const myMusicPlaylist: CallMusicTrack[] = myMusicTracks.map((rec) => ({
    id: `mm-${rec.id}`,
    title: rec.title,
    artist: `${formatFileSize(rec.fileSize)} · My Music (Full)`,
    previewUrl: '',
    source: 'my-music',
    isFullSong: true,
    durationHint: rec.durationSec || 180,
    fileSize: formatFileSize(rec.fileSize),
    blob: rec.blob,
  }));

  const currentPlaylist: CallMusicTrack[] = myMusicPlaylist;

  useEffect(() => {
    onPlaybackChange?.({
      isPlaying,
      hasTrack: Boolean(activeTrack),
      title: activeTrack?.title,
    });
  }, [isPlaying, activeTrack, onPlaybackChange]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    if (clamped > 0) lastNonZeroVolumeRef.current = clamped;
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    } catch {}
    const audio = audioRef.current;
    if (audio) {
      audio.volume = isMuted ? 0 : clamped / 100;
      audio.muted = isMuted || clamped === 0;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    try {
      localStorage.setItem(LOOP_STORAGE_KEY, isLooping ? '1' : '0');
    } catch {}
    if (audioRef.current) {
      audioRef.current.loop = isLooping && loopStartSec === null;
    }
  }, [isLooping, loopStartSec]);

  useEffect(() => {
    try {
      localStorage.setItem(STOP_ON_END_STORAGE_KEY, stopOnCallEnd ? '1' : '0');
    } catch {}
  }, [stopOnCallEnd]);

  // Persist floating bar position
  useEffect(() => {
    if (!barPos) return;
    try {
      sessionStorage.setItem(BAR_POS_STORAGE_KEY, JSON.stringify(barPos));
    } catch {}
  }, [barPos]);

  // Cleanup object URLs strictly on full unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      const audio = audioRef.current;
      if (audio) {
        try {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
        } catch {}
      }
      urls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
      urls.clear();
      if (ringtonePreviewRef.current) {
        try {
          ringtonePreviewRef.current.pause();
          ringtonePreviewRef.current.removeAttribute('src');
        } catch {}
      }
      if (ringtoneBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(ringtoneBlobUrlRef.current);
        } catch {}
        ringtoneBlobUrlRef.current = null;
      }
      if (pendingRingtoneFallbackTimerRef.current !== null) {
        window.clearTimeout(pendingRingtoneFallbackTimerRef.current);
        pendingRingtoneFallbackTimerRef.current = null;
      }
      stopIncomingCallRingtone();
    };
  }, []);

  const clearAbLoop = useCallback(() => {
    setLoopStartSec(null);
    setLoopEndSec(null);
  }, []);

  const stopPlayback = useCallback((clearTrack = false) => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {}
    }
    setIsPlaying(false);
    setIsLoadingAudio(false);
    setCurrentTime(0);
    setPlaybackError(null);
    if (clearTrack) {
      setActiveTrack(null);
      clearAbLoop();
    }
  }, [clearAbLoop]);

  const playTrack = useCallback(
    async (track: CallMusicTrack) => {
      const audio = audioRef.current;
      if (!audio) return;

      const resolvedSrc = track.blob
        ? getOrCreateBlobUrl(track.id, track.blob)
        : track.previewUrl;
      if (!resolvedSrc) return;

      setPlaybackError(null);
      setActiveTrack({ ...track, previewUrl: resolvedSrc });
      clearAbLoop();
      setCurrentTime(0);
      setDuration(track.isFullSong ? track.durationHint || 180 : 30);

      try {
        if (audio.src !== resolvedSrc) {
          audio.pause();
          audio.src = resolvedSrc;
          audio.loop = isLoopingRef.current;
          audio.load();
        }
        audio.volume = isMuted ? 0 : Math.max(0, Math.min(1, volume / 100));
        audio.muted = isMuted || volume === 0;
        setIsLoadingAudio(true);
        await audio.play();
        setIsPlaying(true);
        setIsLoadingAudio(false);
      } catch (err: any) {
        setIsPlaying(false);
        setIsLoadingAudio(false);
        setPlaybackError(
          err?.name === 'NotAllowedError'
            ? lang === 'bn'
              ? 'আবার Play চাপুন (ব্রাউজার অটোপ্লে রুল)।'
              : 'Tap Play again to start audio (browser autoplay rule).'
            : lang === 'bn'
            ? 'গানটি চালানো যায়নি। অন্য গান বা MP3 চেষ্টা করুন।'
            : 'Could not play this track. Try another song or upload an MP3.'
        );
      }
    },
    [clearAbLoop, getOrCreateBlobUrl, isMuted, lang, volume]
  );

  // Listen to "Send to Video Call" event from My Music library inside Settings
  useEffect(() => {
    const onSendToCall = (ev: Event) => {
      const rec = (ev as CustomEvent<{ track?: MyMusicTrackRecord }>).detail?.track;
      if (!rec) return;
      const track: CallMusicTrack = {
        id: `mm-${rec.id}`,
        title: rec.title,
        artist: `${formatFileSize(rec.fileSize)} · My Music (Full)`,
        previewUrl: '',
        source: 'my-music',
        isFullSong: true,
        durationHint: rec.durationSec || 180,
        fileSize: formatFileSize(rec.fileSize),
        blob: rec.blob,
      };
      setActiveTab('my-music');
      void playTrack(track);
      showToast(
        lang === 'bn'
          ? `ভিডিও কলে ফুল গান চালু: ${rec.title}`
          : `Playing full song in Music Center: ${rec.title}`,
        'success'
      );
    };
    window.addEventListener('orio-send-to-video-call', onSendToCall);
    return () => window.removeEventListener('orio-send-to-video-call', onSendToCall);
  }, [lang, playTrack, showToast]);

  // Stop only when explicitly triggered & auto-stop enabled
  useEffect(() => {
    if (stopSignal !== prevStopSignalRef.current) {
      prevStopSignalRef.current = stopSignal;
      if (stopOnCallEndRef.current) {
        stopPlayback(false);
      }
    }
  }, [stopSignal, stopPlayback]);

  useEffect(() => {
    const onStopEvent = (ev: Event) => {
      const force = Boolean((ev as CustomEvent<{ force?: boolean }>).detail?.force);
      if (force || stopOnCallEndRef.current) {
        stopPlayback(false);
      }
    };
    window.addEventListener('orio-call-music-stop', onStopEvent);
    return () => window.removeEventListener('orio-call-music-stop', onStopEvent);
  }, [stopPlayback]);

  const togglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!activeTrack) {
      if (currentPlaylist.length > 0) {
        await playTrack(currentPlaylist[0]);
      } else {
        onOpenDrawer();
      }
      return;
    }

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    setPlaybackError(null);
    try {
      const resolvedSrc = activeTrack.blob
        ? getOrCreateBlobUrl(activeTrack.id, activeTrack.blob)
        : activeTrack.previewUrl;
      if (!audio.src || audio.src === window.location.href) {
        audio.src = resolvedSrc;
      }
      audio.volume = isMuted ? 0 : Math.max(0, Math.min(1, volume / 100));
      audio.muted = isMuted || volume === 0;
      setIsLoadingAudio(true);
      await audio.play();
      setIsPlaying(true);
      setIsLoadingAudio(false);
    } catch {
      setIsPlaying(false);
      setIsLoadingAudio(false);
      setPlaybackError('Audio playback failed. Tap Play again.');
    }
  }, [activeTrack, currentPlaylist, getOrCreateBlobUrl, isMuted, isPlaying, onOpenDrawer, playTrack, volume]);

  const requestChangeOrPlayTrack = useCallback(
    (track: CallMusicTrack) => {
      // Zero ads when playing/replaying the same track or saved My Music track if no track is active
      if (activeTrack && activeTrack.id !== track.id) {
        setPendingAdAction({ type: 'change-song', track });
        return;
      }
      void playTrack(track);
    },
    [activeTrack, playTrack]
  );

  const handleStepTrack = useCallback(
    async (delta: 1 | -1) => {
      if (currentPlaylist.length === 0) return;
      const idx = activeTrack
        ? currentPlaylist.findIndex((t) => t.id === activeTrack.id)
        : -1;
      const nextIdx =
        idx === -1 ? 0 : (idx + delta + currentPlaylist.length) % currentPlaylist.length;
      const nextTrack = currentPlaylist[nextIdx];
      if (activeTrack && nextTrack.id !== activeTrack.id) {
        setPendingAdAction({ type: 'change-song', track: nextTrack });
        return;
      }
      await playTrack(nextTrack);
    },
    [activeTrack, currentPlaylist, playTrack]
  );

  // Sync OS MediaSession metadata & notification/lock-screen controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!activeTrack) {
      try {
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch {}
      return;
    }
    try {
      ms.metadata = new MediaMetadata({
        title: activeTrack.title,
        artist: activeTrack.artist,
        album: 'OrioLiveCall Music Center',
        artwork: activeTrack.artworkUrl
          ? [{ src: activeTrack.artworkUrl, sizes: '128x128', type: 'image/jpeg' }]
          : [],
      });
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      ms.setActionHandler('play', () => void togglePlayPause());
      ms.setActionHandler('pause', () => {
        audioRef.current?.pause();
        setIsPlaying(false);
      });
      ms.setActionHandler('stop', () => stopPlayback(false));
      ms.setActionHandler('previoustrack', () => void handleStepTrack(-1));
      ms.setActionHandler('nexttrack', () => void handleStepTrack(1));
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && audioRef.current) {
          audioRef.current.currentTime = details.seekTime;
          setCurrentTime(details.seekTime);
        }
      });
    } catch {}
  }, [activeTrack, handleStepTrack, isPlaying, stopPlayback, togglePlayPause]);

  const stopTrimPreview = useCallback(() => {
    if (trimPlayheadRafRef.current !== null) {
      cancelAnimationFrame(trimPlayheadRafRef.current);
      trimPlayheadRafRef.current = null;
    }
    trimPlayheadOriginRef.current = null;
    setTrimPlayheadSec(null);
    if (trimSourceNodeRef.current) {
      try { trimSourceNodeRef.current.stop(); } catch {}
      trimSourceNodeRef.current = null;
    }
    if (trimAudioCtxRef.current) {
      trimAudioCtxRef.current.close().catch(() => {});
      trimAudioCtxRef.current = null;
    }
    if (trimFallbackAudioRef.current) {
      try {
        trimFallbackAudioRef.current.ontimeupdate = null;
        trimFallbackAudioRef.current.pause();
        trimFallbackAudioRef.current.currentTime = 0;
      } catch {}
    }
    setTrimPreviewPlaying(false);
  }, []);

  const openTrackInTrimmer = useCallback(async (rec: MyMusicTrackRecord) => {
    stopRingtonePreview();
    stopTrimPreview();
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setIsPlaying(false);
    }
    setTrimLoading(true);
    try {
      const fileLike = new File([rec.blob], `${rec.title}.mp3`, { type: 'audio/mpeg' });
      const buffer = await decodeAudioFromFile(fileLike);
      const dur = Math.max(1, buffer.duration);
      setTrimSourceName(rec.title);
      setTrimBuffer(buffer);
      setTrimFallbackUrl(null);
      setTrimDuration(dur);
      setTrimPeaks(computeWaveformPeaks(buffer, 56));
      setTrimStart(0);
      setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
      setTrimOpen(true);
    } catch {
      const url = await blobToDataUrl(rec.blob).catch(() => '');
      if (url) {
        const dur = Math.max(1, rec.durationSec || 30);
        setTrimSourceName(rec.title);
        setTrimBuffer(null);
        setTrimFallbackUrl(url);
        setTrimDuration(dur);
        setTrimPeaks(generateFallbackWaveformPeaks(56));
        setTrimStart(0);
        setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
        setTrimOpen(true);
      } else {
        showToast(lang === 'bn' ? 'গানটি কাটার জন্য খোলা যায়নি।' : 'Could not open MP3 for cutting.', 'error');
      }
    } finally {
      setTrimLoading(false);
    }
  }, [lang, showToast, stopRingtonePreview, stopTrimPreview]);

  const handleToggleTrimPreview = useCallback(async () => {
    if (trimPreviewPlaying) {
      stopTrimPreview();
      return;
    }
    stopRingtonePreview();
    stopIncomingCallRingtone();
    unlockAudioEngine();
    const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
    const safeEnd = Math.max(safeStart + 0.5, Math.min(trimEnd, trimDuration));
    const dur = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, safeEnd - safeStart));
    if (trimBuffer) {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        trimAudioCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const src = ctx.createBufferSource();
        src.buffer = trimBuffer;
        src.connect(ctx.destination);
        src.onended = () => {
          if (trimSourceNodeRef.current === src) stopTrimPreview();
        };
        trimSourceNodeRef.current = src;
        setTrimPreviewPlaying(true);
        trimPlayheadOriginRef.current = { ctxStart: ctx.currentTime, clipStart: safeStart, clipEnd: safeEnd };
        const tick = () => {
          if (!trimPlayheadOriginRef.current || !trimAudioCtxRef.current) return;
          const elapsed = trimAudioCtxRef.current.currentTime - trimPlayheadOriginRef.current.ctxStart;
          const cur = Math.min(trimPlayheadOriginRef.current.clipEnd, trimPlayheadOriginRef.current.clipStart + elapsed);
          setTrimPlayheadSec(cur);
          if (cur < trimPlayheadOriginRef.current.clipEnd) {
            trimPlayheadRafRef.current = requestAnimationFrame(tick);
          }
        };
        trimPlayheadRafRef.current = requestAnimationFrame(tick);
        src.start(0, safeStart, dur);
      } catch {
        stopTrimPreview();
      }
      return;
    }
    if (trimFallbackUrl) {
      try {
        if (!trimFallbackAudioRef.current) trimFallbackAudioRef.current = new Audio();
        const a = trimFallbackAudioRef.current;
        a.pause();
        a.src = trimFallbackUrl;
        a.ontimeupdate = () => {
          setTrimPlayheadSec(a.currentTime);
          if (a.currentTime >= safeEnd) stopTrimPreview();
        };
        a.onended = () => stopTrimPreview();
        a.currentTime = safeStart;
        await a.play();
        setTrimPreviewPlaying(true);
      } catch {
        stopTrimPreview();
      }
    }
  }, [stopRingtonePreview, stopTrimPreview, trimBuffer, trimDuration, trimEnd, trimFallbackUrl, trimPreviewPlaying, trimStart]);

  const handleRequestSaveTrim = useCallback(async () => {
    const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
    const safeLen = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, trimEnd - safeStart));
    const safeEnd = Math.min(trimDuration, safeStart + safeLen);
    const label = `${trimSourceName} (${formatAudioTime(safeStart)}–${formatAudioTime(safeEnd)})`;
    setTrimProcessing(true);
    stopTrimPreview();
    try {
      let payload: PendingMusicRingtoneSave | null = null;
      if (trimBuffer) {
        const res = await trimAudioBufferToWav(trimBuffer, safeStart, safeLen);
        payload = {
          name: label,
          sourceTitle: trimSourceName,
          startSec: safeStart,
          endSec: safeEnd,
          durationSec: Math.min(STRICT_RINGTONE_SECONDS, res.actualDuration),
          blob: res.blob,
          dataUrl: res.dataUrl,
        };
      } else if (trimFallbackUrl) {
        payload = {
          name: label,
          sourceTitle: trimSourceName,
          startSec: safeStart,
          endSec: safeEnd,
          durationSec: safeLen,
          dataUrl: trimFallbackUrl,
          streamUrl: trimFallbackUrl,
        };
      }
      if (!payload) {
        showToast(lang === 'bn' ? 'রিংটোন কাটা যায়নি।' : 'Could not cut selected ringtone clip.', 'error');
        return;
      }
      setPendingAdAction({ type: 'save-ringtone', payload });
    } catch {
      showToast(lang === 'bn' ? 'অডিও কাটতে সমস্যা হয়েছে।' : 'Failed to prepare cut clip.', 'error');
    } finally {
      setTrimProcessing(false);
    }
  }, [lang, showToast, stopTrimPreview, trimBuffer, trimDuration, trimEnd, trimFallbackUrl, trimSourceName, trimStart]);

  const commitPendingRingtoneHandoff = useCallback(async () => {
    const gate = consumePendingCallTuneGate();
    if (!gate) return;
    if (pendingRingtoneFallbackTimerRef.current !== null) {
      window.clearTimeout(pendingRingtoneFallbackTimerRef.current);
      pendingRingtoneFallbackTimerRef.current = null;
    }
    if (gate.trackId.startsWith('music-center-save:') && pendingTrimSaveRef.current) {
      const p = pendingTrimSaveRef.current;
      pendingTrimSaveRef.current = null;
      const newId = `rt30-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const savedOk = await saveCallRingtone15s({
        id: newId,
        name: p.name,
        sourceTitle: p.sourceTitle,
        sourceType: 'my-music',
        startSec: p.startSec,
        endSec: p.endSec,
        durationSec: p.durationSec,
        maxDurationSec: STRICT_RINGTONE_SECONDS,
        blob: p.blob,
        streamUrl: p.streamUrl,
        createdAt: Date.now(),
      });
      if (savedOk) {
        await setActiveRingtoneId(newId);
        const clip = p.blob ? undefined : { startSec: p.startSec, endSec: p.endSec };
        setSavedCustomRingtone(p.name, p.dataUrl, clip, newId);
        setActiveRingtoneName(p.name);
        setTrimOpen(false);
        setTrimBuffer(null);
        setTrimFallbackUrl(null);
        setActiveTab('ringtones');
        showToast(
          lang === 'bn' ? `রিংটোন কেটে সেভ হয়েছে: ${p.name}` : `Saved & active call ringtone: ${p.name}`,
          'success'
        );
      } else {
        showToast(lang === 'bn' ? 'রিংটোন সেভ করা যায়নি।' : 'Failed to save trimmed ringtone.', 'error');
      }
      return;
    }
    if (!gate.trackId.startsWith('music-center-activate:')) return;
    const targetId = gate.trackId.replace('music-center-activate:', '');
    let rec =
      pendingRingtoneHandoffRef.current && pendingRingtoneHandoffRef.current.id === targetId
        ? pendingRingtoneHandoffRef.current
        : savedRingtones.find((r) => r.id === targetId) || null;
    if (!rec) {
      const latest = await listCallRingtones15s();
      rec = latest.find((r) => r.id === targetId) || null;
    }
    pendingRingtoneHandoffRef.current = null;
    if (rec) {
      await handleActivateRingtone(rec);
    }
  }, [handleActivateRingtone, lang, savedRingtones, showToast]);

  // Consume atomic sessionStorage post-ad handoff on focus / visibilitychange return
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        void commitPendingRingtoneHandoff();
      }
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [commitPendingRingtoneHandoff]);

  const handleConfirmAdAction = useCallback(() => {
    const action = pendingAdAction;
    if (action?.type === 'change-ringtone') {
      pendingRingtoneHandoffRef.current = action.record;
      savePendingCallTuneGate({
        trackId: `music-center-activate:${action.record.id}`,
        title: action.record.name,
        previewUrl: action.record.streamUrl || '',
        sourceType: action.record.sourceType,
        createdAt: Date.now(),
        returnRoute: 'music-center',
        startSec: action.record.startSec,
        endSec: action.record.endSec,
        durationSec: action.record.durationSec,
      });
    } else if (action?.type === 'save-ringtone') {
      pendingTrimSaveRef.current = action.payload;
      savePendingCallTuneGate({
        trackId: `music-center-save:${Date.now()}`,
        title: action.payload.name,
        previewUrl: action.payload.streamUrl || '',
        sourceType: 'my-music',
        createdAt: Date.now(),
        returnRoute: 'music-center',
        startSec: action.payload.startSec,
        endSec: action.payload.endSec,
        durationSec: action.payload.durationSec,
      });
    }
    const openedWindow = openExternalAdSafely(SMART_LINK_URL);
    recordAdRuntimeEvent({
      slot:
        action?.type === 'upload'
          ? 'In-Call Music Upload Gate'
          : action?.type === 'change-ringtone'
          ? 'In-Call Ringtone Change Gate'
          : action?.type === 'save-ringtone'
          ? 'In-Call Ringtone Cut & Save Gate'
          : 'In-Call Music Song Change Gate',
      url: SMART_LINK_URL,
      targetBlank: true,
      status: openedWindow ? 'opened' : 'blocked',
    });
    setPendingAdAction(null);
    if (!action) return;
    if (action.type === 'upload') {
      window.setTimeout(() => fileInputRef.current?.click(), 60);
      return;
    }
    if (action.type === 'change-ringtone' || action.type === 'save-ringtone') {
      if (pendingRingtoneFallbackTimerRef.current !== null) {
        window.clearTimeout(pendingRingtoneFallbackTimerRef.current);
      }
      pendingRingtoneFallbackTimerRef.current = window.setTimeout(() => {
        void commitPendingRingtoneHandoff();
      }, openedWindow ? 1600 : 200);
      return;
    }
    void playTrack(action.track);
  }, [commitPendingRingtoneHandoff, pendingAdAction, playTrack]);

  // Upload full MP3 song directly into IndexedDB `orio_my_music_tracks`
  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isMp3File(file)) {
      showToast(
        lang === 'bn'
          ? 'শুধুমাত্র আপনার ডিভাইস থেকে .mp3 অডিও ফাইল আপলোড করুন।'
          : 'Please upload a full .mp3 audio file from your device only.',
        'error'
      );
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast('MP3 file must be 60 MB or smaller.', 'error');
      return;
    }

    const durationSec = await probeAudioBlobDuration(file);
    const cleanName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Uploaded MP3';
    const record: MyMusicTrackRecord = {
      id: `mm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanName.slice(0, 120),
      durationSec,
      blob: file,
      mimeType: file.type || 'audio/mpeg',
      fileSize: file.size,
      createdAt: Date.now(),
    };
    const savedOk = await saveMyMusicTrack(record);
    const newTrack: CallMusicTrack = {
      id: `mm-${record.id}`,
      title: record.title,
      artist: `${formatFileSize(record.fileSize)} · My Music (Full MP3)`,
      previewUrl: '',
      source: 'my-music',
      isFullSong: true,
      durationHint: durationSec || 180,
      fileSize: formatFileSize(record.fileSize),
      blob: file,
    };
    setActiveTab('my-music');
    showToast(
      savedOk
        ? lang === 'bn'
          ? `My Music-এ সেভ হয়েছে ও চলছে: ${record.title}`
          : `Saved to My Music & playing: ${record.title}`
        : `Playing full MP3: ${record.title}`,
      'success'
    );
    void playTrack(newTrack);
  };



  const handleRenameMyMusic = async (rawId: string) => {
    const ok = await renameMyMusicTrack(rawId, editingTitle);
    if (ok) showToast('Renamed track.', 'success');
    setEditingId(null);
    setEditingTitle('');
  };

  const handleDeleteMyMusic = async (rec: MyMusicTrackRecord) => {
    if (activeTrack?.id === `mm-${rec.id}`) stopPlayback(true);
    await deleteMyMusicTrack(rec.id);
    const oldUrl = objectUrlsRef.current.get(`mm-${rec.id}`);
    if (oldUrl) {
      try { URL.revokeObjectURL(oldUrl); } catch {}
      objectUrlsRef.current.delete(`mm-${rec.id}`);
    }
    showToast(`Deleted "${rec.title}" from My Music.`, 'info');
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sec = Number(e.target.value);
    if (!Number.isFinite(sec)) return;
    setCurrentTime(sec);
    if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
      audioRef.current.currentTime = Math.min(sec, audioRef.current.duration);
    }
  };

  // Any-Point / A-B Loop helpers (zero ads)
  const handleSetLoopStart = () => {
    const a = Math.max(0, currentTime);
    setLoopStartSec(a);
    if (loopEndSec !== null && loopEndSec <= a + 0.5) {
      setLoopEndSec(Math.min(duration, a + 15));
    }
    showToast(`Loop Start (A) set at ${formatTime(a)}`, 'info');
  };

  const handleSetLoopEnd = () => {
    const b = Math.min(duration, Math.max(currentTime, (loopStartSec ?? 0) + 1));
    if (loopStartSec === null) setLoopStartSec(Math.max(0, b - 15));
    setLoopEndSec(b);
    showToast(`Loop End (B) set at ${formatTime(b)}`, 'info');
  };

  const handleLoopCurrent15s = () => {
    const a = Math.max(0, Math.min(currentTime, Math.max(0, duration - 1)));
    const b = Math.min(duration, a + 15);
    setLoopStartSec(a);
    setLoopEndSec(b);
    setIsLooping(true);
    showToast(`Looping 15s segment: ${formatTime(a)} – ${formatTime(b)}`, 'success');
  };

  const handleAdjustVolume = (delta: number) => {
    setVolume((prev) => {
      const next = Math.max(0, Math.min(100, Math.round(prev + delta)));
      if (next > 0 && isMuted) setIsMuted(false);
      return next;
    });
  };

  const handleToggleMute = () => {
    if (isMuted || volume === 0) {
      setIsMuted(false);
      if (volume === 0) setVolume(lastNonZeroVolumeRef.current || 70);
    } else {
      setIsMuted(true);
    }
  };

  // Draggable Floating Notification Bar Pointer Events
  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = floatingBarRef.current?.getBoundingClientRect();
    if (!rect) return;
    setIsDraggingBar(true);
    dragOffsetRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };

  const handleBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingBar) return;
    const el = floatingBarRef.current;
    const w = el?.offsetWidth || 320;
    const h = el?.offsetHeight || 110;
    const x = Math.max(8, Math.min(window.innerWidth - w - 8, e.clientX - dragOffsetRef.current.dx));
    const y = Math.max(8, Math.min(window.innerHeight - h - 8, e.clientY - dragOffsetRef.current.dy));
    setBarPos({ x, y });
  };

  const handleBarPointerUp = () => {
    setIsDraggingBar(false);
  };

  const effectiveVolume = isMuted ? 0 : volume;
  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 50 ? Volume1 : Volume2;
  const safeDuration = Math.max(duration, currentTime, 1);
  const hasAbLoop = loopStartSec !== null && loopEndSec !== null && loopEndSec > loopStartSec + 0.4;

  return (
    <>
      {/* Isolated global audio element — stays alive across ALL view changes & drawer closes */}
      <audio
        id="orioCallMusicAudio"
        ref={audioRef}
        preload="metadata"
        playsInline
        loop={isLooping && !hasAbLoop}
        className="hidden"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const t = el.currentTime || 0;
          setCurrentTime(t);
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
          // Any-Point / A-B Loop enforcement
          if (
            loopStartRef.current !== null &&
            loopEndRef.current !== null &&
            loopEndRef.current > loopStartRef.current + 0.4 &&
            t >= loopEndRef.current
          ) {
            el.currentTime = loopStartRef.current;
          }
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsLoadingAudio(false);
          setPlaybackError(null);
        }}
        onPause={() => {
          setIsPlaying(false);
          setIsLoadingAudio(false);
        }}
        onWaiting={() => setIsLoadingAudio(true)}
        onCanPlay={() => setIsLoadingAudio(false)}
        onEnded={() => {
          const el = audioRef.current;
          if (loopStartRef.current !== null && loopEndRef.current !== null && el) {
            el.currentTime = loopStartRef.current;
            el.play().catch(() => {});
          } else if (isLoopingRef.current && el) {
            el.currentTime = 0;
            el.play().catch(() => {});
          } else if (currentPlaylist.length > 1) {
            void handleStepTrack(1);
          } else {
            setIsPlaying(false);
            setCurrentTime(0);
          }
        }}
        onError={() => {
          setIsPlaying(false);
          setIsLoadingAudio(false);
          if (activeTrack) setPlaybackError('Audio stream failed. Try another song or upload MP3.');
        }}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,audio/mpeg"
        className="hidden"
        onChange={(e) => void handleUploadAudio(e)}
      />

      {/* Full In-Call Music Center Drawer (closing this NEVER stops playback!) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-[125] bg-slate-900/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseDrawer();
          }}
        >
          <div
            role="dialog"
            aria-label="In-Call Music Center"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white border border-[#CBD5E1] shadow-2xl overflow-hidden flex flex-col max-h-[82dvh] text-[#0F172A]"
          >
            {/* Header — Minimal Crisp White */}
            <div className="px-4 py-3 bg-white border-b border-[#CBD5E1] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                  <Music className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#0F172A] truncate">
                    In-Call Music Center
                  </div>
                  <div className="text-[10.5px] text-[#334155] truncate">
                    Full MP3 songs &amp; call ringtones • Stays playing when minimized
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingAdAction({ type: 'upload' })}
                  className="px-2.5 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>+ Upload MP3</span>
                </button>
                <button
                  type="button"
                  onClick={onCloseDrawer}
                  className="p-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] cursor-pointer"
                  aria-label="Minimize drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 2 Clean White Tabs: My Music | Rings */}
            <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#CBD5E1] grid grid-cols-2 gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('my-music')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer truncate border ${
                  activeTab === 'my-music'
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:bg-slate-100'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">My Music ({myMusicTracks.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ringtones')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer truncate border ${
                  activeTab === 'ringtones'
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:bg-slate-100'
                }`}
              >
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Ringtones ({savedRingtones.length})</span>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 bg-white">
              {/* MY MUSIC TAB (IndexedDB orio_my_music_tracks) */}
              {activeTab === 'my-music' && (
                <div className="space-y-2">
                  {/* Quick banner showing saved ringtones right inside My Music */}
                  {savedRingtones.length > 0 && (
                    <div className="p-2.5 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                          <Bell className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-extrabold text-[#0F172A] truncate">
                            {savedRingtones.length} Saved Ringtone{savedRingtones.length > 1 ? 's' : ''}
                          </div>
                          <div className="text-[10px] text-[#334155] truncate">
                            {activeRingtoneName ? `Active: ${activeRingtoneName}` : savedRingtones[0].name}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('ringtones')}
                        className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-[10.5px] font-bold shrink-0 cursor-pointer"
                      >
                        {lang === 'bn' ? 'দেখুন' : 'View'}
                      </button>
                    </div>
                  )}

                  {myMusicTracks.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] text-center text-xs text-[#334155] space-y-2.5">
                      <p className="font-semibold text-[#0F172A]">
                        {lang === 'bn'
                          ? 'এখনো কোনো MP3 গান সেভ করা হয়নি।'
                          : 'No full MP3 songs saved in My Music yet.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPendingAdAction({ type: 'upload' })}
                        className="px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Full MP3</span>
                      </button>
                    </div>
                  ) : (
                    myMusicTracks.map((rec) => {
                      const track: CallMusicTrack = {
                        id: `mm-${rec.id}`,
                        title: rec.title,
                        artist: `${formatFileSize(rec.fileSize)} · My Music (Full)`,
                        previewUrl: '',
                        source: 'my-music',
                        isFullSong: true,
                        durationHint: rec.durationSec || 180,
                        blob: rec.blob,
                      };
                      const isCurrent = activeTrack?.id === track.id;
                      const isEditing = editingId === rec.id;
                      return (
                        <div
                          key={rec.id}
                          className={`p-2.5 rounded-2xl border flex items-center gap-2 ${
                            isCurrent ? 'bg-[#F8FAFC] border-[#0F172A]' : 'bg-white border-[#CBD5E1]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => (isCurrent ? void togglePlayPause() : requestChangeOrPlayTrack(track))}
                            className="w-9 h-9 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label={isCurrent && isPlaying ? 'Pause' : 'Play'}
                          >
                            {isCurrent && isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            {isEditing ? (
                              <div className="flex gap-1">
                                <input
                                  type="text"
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#0F172A] text-xs text-[#0F172A] bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRenameMyMusic(rec.id)}
                                  className="px-2 py-1 rounded-lg bg-[#0F172A] text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Save
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="text-xs font-extrabold text-[#0F172A] truncate">{rec.title}</div>
                                <div className="text-[10px] text-[#334155] font-mono">
                                  {formatTime(rec.durationSec)} · {formatFileSize(rec.fileSize)} · Full MP3
                                </div>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={trimLoading}
                            onClick={() => void openTrackInTrimmer(rec)}
                            className="px-2 py-1.5 rounded-lg bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                            title="Cut up to 30s line (no ad)"
                          >
                            <Scissors className="w-3 h-3" />
                            <span>Cut</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(rec.id);
                              setEditingTitle(rec.title);
                            }}
                            className="p-1.5 rounded-lg text-[#334155] hover:bg-slate-100 cursor-pointer"
                            title="Rename"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMyMusic(rec)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete (no ad)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* SAVED CALL RINGTONES TAB (IndexedDB orio_call_ringtones) */}
              {activeTab === 'ringtones' && (
                <div className="space-y-2">
                  {savedRingtones.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] text-center text-xs text-[#334155] space-y-1.5">
                      <Bell className="w-6 h-6 mx-auto text-[#0F172A]" />
                      <p className="font-bold text-[#0F172A]">
                        {lang === 'bn'
                          ? 'এখনো কোনো কল রিংটোন সেভ করা হয়নি।'
                          : 'No saved call ringtones yet.'}
                      </p>
                      <p className="text-[11px] text-[#334155]">
                        {lang === 'bn'
                          ? 'Settings → Music & Call Ringtone থেকে যেকোনো MP3 ট্রিম করে সেভ করলে এখানে দেখা যাবে।'
                          : 'Trim and save a clip from Settings → Music & Call Ringtone and it will appear here automatically.'}
                      </p>
                    </div>
                  ) : (
                    savedRingtones.map((rec) => {
                      const isPreviewing = playingRingtoneId === rec.id;
                      const isTesting = testRingingId === rec.id;
                      const isActive = Boolean(activeRingtoneName && activeRingtoneName === rec.name);
                      return (
                        <div
                          key={rec.id}
                          className={`p-2.5 rounded-2xl border flex items-center gap-2 ${
                            isActive || isTesting
                              ? 'bg-[#F8FAFC] border-[#0F172A]'
                              : 'bg-white border-[#CBD5E1]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleTogglePlayRingtone(rec)}
                            className="w-9 h-9 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label={isPreviewing ? 'Pause ringtone' : 'Play ringtone'}
                            title={isPreviewing ? 'Pause' : 'Preview clip (no ad)'}
                          >
                            {isPreviewing ? (
                              <Pause className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 ml-0.5" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-extrabold text-[#0F172A] truncate">
                              {rec.name}
                            </div>
                            <div className="text-[10px] text-[#334155] font-mono truncate">
                              {formatTime(rec.startSec)}–{formatTime(rec.endSec)} · {Math.round(rec.durationSec)}s
                              {isActive ? ' · Active' : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleTestRingtone(rec)}
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer border ${
                              isTesting
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white hover:bg-slate-100 text-[#0F172A] border-[#CBD5E1]'
                            }`}
                            title="Test ring preview (no ad)"
                          >
                            <Phone className="w-3 h-3" />
                            <span>{isTesting ? 'Stop' : 'Ring'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!isActive) {
                                setPendingAdAction({ type: 'change-ringtone', record: rec });
                              }
                            }}
                            className={`p-1.5 rounded-lg shrink-0 cursor-pointer border ${
                              isActive
                                ? 'bg-[#0F172A] text-white border-[#0F172A]'
                                : 'bg-white hover:bg-slate-100 text-[#0F172A] border-[#CBD5E1]'
                            }`}
                            title={isActive ? 'Active call ringtone' : 'Set as active call ringtone'}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRingtone(rec)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                            title="Delete (no ad)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Footer: Any-Point Loop & Stop-on-call-end */}
            <div className="px-3.5 py-2.5 bg-white border-t border-[#CBD5E1] space-y-2 shrink-0">
              {activeTrack && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setIsLooping((p) => !p)}
                    className={`px-2 py-1 rounded-lg border font-bold flex items-center gap-1 cursor-pointer ${
                      isLooping ? 'bg-purple-100 border-purple-400 text-purple-800' : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    <span>{isLooping ? 'Loop: ON' : 'Loop: OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSetLoopStart}
                    className="px-2 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] font-bold cursor-pointer"
                  >
                    A: {loopStartSec !== null ? formatTime(loopStartSec) : 'Set Start'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSetLoopEnd}
                    className="px-2 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] font-bold cursor-pointer"
                  >
                    B: {loopEndSec !== null ? formatTime(loopEndSec) : 'Set End'}
                  </button>
                  <button
                    type="button"
                    onClick={handleLoopCurrent15s}
                    className="px-2 py-1 rounded-lg bg-emerald-100 border border-emerald-400 text-emerald-900 font-bold cursor-pointer"
                  >
                    Loop Current 15s
                  </button>
                  {hasAbLoop && (
                    <button
                      type="button"
                      onClick={clearAbLoop}
                      className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 font-bold cursor-pointer"
                    >
                      Clear A-B
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px]">
                <label className="flex items-center gap-1.5 text-[#334155] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stopOnCallEnd}
                    onChange={(e) => setStopOnCallEnd(e.target.checked)}
                    className="accent-purple-600"
                  />
                  <span>Stop on call end</span>
                </label>
                <span className="font-mono text-[#334155]">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NOTIFICATION-STYLE FLOATING IN-CALL MUSIC CENTER BAR (persists across drawer closes & pages) */}
      {activeTrack && (
        <div
          ref={floatingBarRef}
          style={
            barPos
              ? { left: `${barPos.x}px`, top: `${barPos.y}px` }
              : { right: '12px', bottom: '80px' }
          }
          className="fixed z-[115] w-[min(350px,calc(100vw-24px))] rounded-2xl bg-white/95 backdrop-blur-xl border border-[#CBD5E1] shadow-2xl p-2.5 space-y-2 text-[#0F172A] select-none"
        >
          {playbackError && (
            <div className="text-[10px] font-semibold text-rose-700 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span className="truncate">{playbackError}</span>
            </div>
          )}

          {/* Top Row: Drag handle + Track Title + Expand + Stop/Dismiss */}
          <div className="flex items-center gap-1.5">
            <div
              onPointerDown={handleBarPointerDown}
              onPointerMove={handleBarPointerMove}
              onPointerUp={handleBarPointerUp}
              onPointerCancel={handleBarPointerUp}
              className="p-1 rounded-lg text-[#334155] hover:bg-slate-100 cursor-grab active:cursor-grabbing shrink-0 touch-none"
              title="Drag music bar"
            >
              <GripHorizontal className="w-4 h-4" />
            </div>
            <button
              type="button"
              onClick={() => (isPlaying ? void togglePlayPause() : void togglePlayPause())}
              className="w-8 h-8 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoadingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 ml-0.5" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-extrabold text-[#0F172A] truncate">
                {activeTrack.title}
              </div>
              <div className="text-[9.5px] font-mono text-[#334155] truncate">
                {formatTime(currentTime)} / {formatTime(duration)}
                {hasAbLoop
                  ? ` · Loop ${formatTime(loopStartSec!)}–${formatTime(loopEndSec!)}`
                  : isLooping
                  ? ' · Loop ON'
                  : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenDrawer}
              className="p-1.5 rounded-lg bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] cursor-pointer shrink-0"
              title="Expand Music Center"
              aria-label="Expand Music Center"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stopPlayback(true)}
              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 cursor-pointer shrink-0"
              title="Stop & Dismiss"
              aria-label="Stop and Dismiss"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          </div>

          {/* Progress Scrubber */}
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.25}
            value={Math.min(currentTime, safeDuration)}
            onChange={handleSeek}
            aria-label="Track progress"
            className="w-full h-1.5 accent-emerald-600 bg-slate-200 rounded-full cursor-pointer"
          />

          {/* Bottom Row: Transport + Any-Point Loop + Volume */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleStepTrack(-1)}
                className="p-1 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] cursor-pointer"
                title="Previous"
              >
                <SkipBack className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleStepTrack(1)}
                className="p-1 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] cursor-pointer"
                title="Next"
              >
                <SkipForward className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsLooping((p) => !p)}
                className={`p-1 rounded-md border cursor-pointer ${
                  isLooping ? 'bg-purple-100 border-purple-400 text-purple-800' : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                }`}
                title="Toggle Full-Track Loop"
              >
                <Repeat className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleLoopCurrent15s}
                className="px-1.5 py-0.5 rounded-md bg-emerald-100 border border-emerald-400 text-emerald-900 text-[9.5px] font-bold cursor-pointer"
                title="Loop Current 15s"
              >
                15s∞
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleToggleMute}
                className="p-1 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] cursor-pointer"
                title="Mute/Unmute"
              >
                <VolumeIcon className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleAdjustVolume(-10)}
                className="w-4 h-4 rounded bg-[#F8FAFC] border border-[#CBD5E1] flex items-center justify-center cursor-pointer"
                title="Volume -"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={effectiveVolume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (val > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Volume"
                className="w-12 h-1.5 accent-emerald-600 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => handleAdjustVolume(10)}
                className="w-4 h-4 rounded bg-[#F8FAFC] border border-[#CBD5E1] flex items-center justify-center cursor-pointer"
                title="Volume +"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Light Mode Sponsored Ad Gate Modal */}
      {pendingAdAction && (
        <div
          className="fixed inset-0 z-[150] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setPendingAdAction(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white border border-[#CBD5E1] shadow-2xl p-6 space-y-4 text-center text-[#0F172A]"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] flex items-center justify-center text-[#0F172A]">
              {pendingAdAction.type === 'upload' ? (
                <Upload className="w-5 h-5" />
              ) : pendingAdAction.type === 'change-ringtone' || pendingAdAction.type === 'save-ringtone' ? (
                <Bell className="w-5 h-5" />
              ) : (
                <Music className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1.5">
              <h4 className="text-base font-extrabold text-[#0F172A]">
                {pendingAdAction.type === 'upload'
                  ? 'Sponsored Gate: Upload MP3'
                  : pendingAdAction.type === 'save-ringtone'
                  ? 'Sponsored Gate: Save Cut Ringtone'
                  : pendingAdAction.type === 'change-ringtone'
                  ? 'Sponsored Gate: Change Call Ringtone'
                  : 'Sponsored Gate: Change Song'}
              </h4>
              <p className="text-xs text-[#334155] leading-relaxed">
                Open a quick sponsored link to continue. Play/Pause, preview, box dragging, volume, deleting tracks, and loop controls stay 100% ad-free—and active calls will not drop.
              </p>
              {pendingAdAction.type === 'change-song' && (
                <p className="text-[11px] font-semibold text-[#0F172A] truncate">
                  ♪ {pendingAdAction.track.title}
                </p>
              )}
              {pendingAdAction.type === 'change-ringtone' && (
                <p className="text-[11px] font-semibold text-[#0F172A] truncate">
                  🔔 {pendingAdAction.record.name}
                </p>
              )}
              {pendingAdAction.type === 'save-ringtone' && (
                <p className="text-[11px] font-semibold text-[#0F172A] truncate">
                  ✂️ {pendingAdAction.payload.name}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleConfirmAdAction}
                className="w-full py-3 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Open Sponsored Link &amp; Continue</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingAdAction(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Draggable 30s Box Cutter Modal inside Music Center */}
      {trimOpen && (trimBuffer || trimFallbackUrl) && (
        <div
          className="fixed inset-0 z-[142] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              stopTrimPreview();
              setTrimOpen(false);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white border border-[#CBD5E1] shadow-2xl p-5 space-y-4 text-[#0F172A]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-base font-extrabold text-[#0F172A] flex items-center gap-1.5">
                  <Scissors className="w-4 h-4 text-[#0F172A]" />
                  <span>Cut &amp; Select Ringtone (Up to 30s)</span>
                </h4>
                <p className="text-[11px] text-[#334155] truncate mt-0.5">
                  {trimSourceName} · Total {formatAudioTime(trimDuration)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopTrimPreview();
                  setTrimOpen(false);
                }}
                className="p-1.5 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <TimelineAudioTrimmer
              peaks={trimPeaks}
              durationSec={trimDuration}
              startSec={trimStart}
              endSec={trimEnd}
              maxClipSec={STRICT_RINGTONE_SECONDS}
              minClipSec={1}
              playheadSec={trimPlayheadSec}
              onScrubStart={stopTrimPreview}
              onChangeRange={(nextStart, nextEnd) => {
                setTrimStart(nextStart);
                setTrimEnd(nextEnd);
              }}
            />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleToggleTrimPreview()}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {trimPreviewPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{trimPreviewPlaying ? 'Stop' : 'Preview Selection'}</span>
              </button>
              <button
                type="button"
                disabled={trimProcessing}
                onClick={() => void handleRequestSaveTrim()}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {trimProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save &amp; Set Ringtone</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
