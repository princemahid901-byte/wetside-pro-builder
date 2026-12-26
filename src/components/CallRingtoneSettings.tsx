import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Music,
  Play,
  Pause,
  Upload,
  RotateCcw,
  Phone,
  PhoneOff,
  Check,
  Loader2,
  Volume2,
  ExternalLink,
  X,
  Scissors,
  Download,
  Square,
  Trash2,
  Pencil,
  Video,
  HardDrive,
  Search,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import {
  getSavedCustomRingtone,
  setSavedCustomRingtone,
  clearSavedCustomRingtone,
  playIncomingCallRingtone,
  stopIncomingCallRingtone,
  unlockAudioEngine,
} from '../utils/soundEffects';
import {
  decodeAudioFromFile,
  decodeAudioFromUrl,
  getAudioDurationFromUrl,
  computeWaveformPeaks,
  generateFallbackWaveformPeaks,
  trimAudioBufferToWav,
  formatAudioTime,
} from '../utils/audioTrimmer';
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
  probeAudioBlobDuration,
  blobToDataUrl,
  formatFileSize,
  savePendingCallTuneGate,
  consumePendingCallTuneGate,
  setActiveRingtoneId,
} from '../utils/audioLibraryIdb';
import { openExternalAdSafely } from '../utils/fullscreen';
import { recordAdRuntimeEvent } from '../utils/adAudit';
import { TimelineAudioTrimmer } from './TimelineAudioTrimmer';

const SMART_LINK_URL = 'https://asiafilm.org/4/3563f59438415f09872717b4f2677d02';

const DISCOVER_QUERIES = [
  'Bangla song',
  'Arijit Singh',
  'English pop',
  'Lofi chill',
  'Romantic Hindi',
  'Acoustic instrumental',
  'Atif Aslam',
  'Bengali romantic',
  'Dance pop',
  'Soft piano',
  'Punjabi hits',
  'Chill beats',
  'Indie acoustic',
  'Classic melody',
  'Top hits',
  'Retro love',
];

interface OnlineDiscoverTrack {
  trackId: number;
  title: string;
  artist: string;
  artworkUrl: string;
  previewUrl: string;
  genre?: string;
}

type TrimSourceType = 'upload' | 'my-music' | 'online-preview' | 'direct-url';

interface PendingSave15s {
  name: string;
  sourceTitle: string;
  sourceType: TrimSourceType;
  startSec: number;
  endSec: number;
  durationSec: number;
  blob?: Blob;
  dataUrl: string;
  streamUrl?: string;
}

type PendingAdAction =
  | { type: 'upload-to-my-music' }
  | { type: 'upload-to-ringtone' }
  | { type: 'save-ringtone'; payload: PendingSave15s; closeTrimOnSuccess?: boolean }
  | {
      type: 'change-ringtone';
      payload: { id?: string; name: string; url: string; clip?: { startSec: number; endSec: number } };
    }
  | null;

interface CallRingtoneSettingsProps {
  soundMuted: boolean;
  onUnmuteSound: () => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  onSendTrackToVideoCall?: (track: MyMusicTrackRecord) => void;
}

function isMp3File(file: File): boolean {
  return /\.mp3$/i.test(file.name) || file.type === 'audio/mpeg' || file.type === 'audio/mp3';
}

export const CallRingtoneSettings: React.FC<CallRingtoneSettingsProps> = ({
  soundMuted,
  onUnmuteSound,
  showToast,
  onSendTrackToVideoCall,
}) => {
  const [savedRingtone, setSavedRingtone] = useState<{
    name: string;
    url: string;
    clipStart?: number;
    clipEnd?: number;
  } | null>(() => getSavedCustomRingtone());

  // IndexedDB Libraries (BOTH always visible!)
  const [myMusicTracks, setMyMusicTracks] = useState<MyMusicTrackRecord[]>([]);
  const [savedRingtones15s, setSavedRingtones15s] = useState<CallRingtoneRecord[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  // Audio playback previews (zero ads)
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [testCallOpen, setTestCallOpen] = useState(false);

  // Mandatory per-action Sponsored Ad Gate modal
  const [pendingAdAction, setPendingAdAction] = useState<PendingAdAction>(null);

  // Auto-loading infinite-scroll Discover New Songs feed (NO search required)
  const [discoverTracks, setDiscoverTracks] = useState<OnlineDiscoverTrack[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverBatchIndex, setDiscoverBatchIndex] = useState(0);
  const [discoverHasMore, setDiscoverHasMore] = useState(true);
  const [discoverFilter, setDiscoverFilter] = useState('');
  const [activeDiscoverQuery, setActiveDiscoverQuery] = useState<string | null>(null);
  const [searchOffset, setSearchOffset] = useState(0);
  const discoverLoadingRef = useRef(false);
  const discoverSeenIdsRef = useRef<Set<number>>(new Set());
  const discoverSentinelRef = useRef<HTMLDivElement | null>(null);

  // Meta Edits-style Timeline Trimmer modal state
  const [trimLoading, setTrimLoading] = useState(false);
  const [trimProcessing, setTrimProcessing] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimSourceName, setTrimSourceName] = useState('');
  const [trimSourceType, setTrimSourceType] = useState<TrimSourceType>('my-music');
  const [trimBuffer, setTrimBuffer] = useState<AudioBuffer | null>(null);
  const [trimFallbackUrl, setTrimFallbackUrl] = useState<string | null>(null);
  const [trimDuration, setTrimDuration] = useState(30);
  const [trimPeaks, setTrimPeaks] = useState<number[]>([]);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(STRICT_RINGTONE_SECONDS);
  const [isTrimPreviewPlaying, setIsTrimPreviewPlaying] = useState(false);
  const [previewPlayheadSec, setPreviewPlayheadSec] = useState<number | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const myMusicUploadRef = useRef<HTMLInputElement | null>(null);
  const ringtoneUploadRef = useRef<HTMLInputElement | null>(null);
  const trimAudioCtxRef = useRef<AudioContext | null>(null);
  const trimSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const trimFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const trimStopTimerRef = useRef<number | null>(null);
  const playheadRafRef = useRef<number | null>(null);
  const playheadOriginRef = useRef<{ ctxStart: number; clipStart: number; clipEnd: number } | null>(null);
  const pendingSavePayloadRef = useRef<PendingSave15s | null>(null);
  const pendingChangePayloadRef = useRef<{
    id?: string;
    name: string;
    url: string;
    clip?: { startSec: number; endSec: number };
  } | null>(null);
  const pendingAdReturnTimerRef = useRef<number | null>(null);

  const refreshLibraries = useCallback(async () => {
    setLoadingLibrary(true);
    const [music, rings] = await Promise.all([listMyMusicTracks(), listCallRingtones15s()]);
    setMyMusicTracks(music);
    setSavedRingtones15s(rings);
    setSavedRingtone(getSavedCustomRingtone());
    setLoadingLibrary(false);
  }, []);

  const stopPreview = useCallback(() => {
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.onloadedmetadata = null;
        previewAudioRef.current.ontimeupdate = null;
        previewAudioRef.current.onerror = null;
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
      } catch {}
    }
    if (previewObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      } catch {}
      previewObjectUrlRef.current = null;
    }
    setPlayingKey(null);
  }, []);

  const stopPlayheadRaf = useCallback(() => {
    if (playheadRafRef.current !== null) {
      cancelAnimationFrame(playheadRafRef.current);
      playheadRafRef.current = null;
    }
    playheadOriginRef.current = null;
    setPreviewPlayheadSec(null);
  }, []);

  const stopTrimPreview = useCallback(() => {
    stopPlayheadRaf();
    if (trimSourceNodeRef.current) {
      try {
        trimSourceNodeRef.current.stop();
      } catch {}
      trimSourceNodeRef.current = null;
    }
    if (trimAudioCtxRef.current) {
      trimAudioCtxRef.current.close().catch(() => {});
      trimAudioCtxRef.current = null;
    }
    if (trimStopTimerRef.current !== null) {
      window.clearTimeout(trimStopTimerRef.current);
      trimStopTimerRef.current = null;
    }
    if (trimFallbackAudioRef.current) {
      try {
        trimFallbackAudioRef.current.ontimeupdate = null;
        trimFallbackAudioRef.current.pause();
        trimFallbackAudioRef.current.currentTime = 0;
      } catch {}
    }
    setIsTrimPreviewPlaying(false);
  }, [stopPlayheadRaf]);

  useEffect(() => {
    void refreshLibraries();
    const onMyMusic = () => void listMyMusicTracks().then(setMyMusicTracks);
    const onRings = () => void listCallRingtones15s().then(setSavedRingtones15s);
    const onRingtoneChanged = () => setSavedRingtone(getSavedCustomRingtone());

    window.addEventListener('orio-my-music-changed', onMyMusic);
    window.addEventListener('orio-call-ringtones-changed', onRings);
    window.addEventListener('oriolivecall-ringtone-changed', onRingtoneChanged);
    return () => {
      window.removeEventListener('orio-my-music-changed', onMyMusic);
      window.removeEventListener('orio-call-ringtones-changed', onRings);
      window.removeEventListener('oriolivecall-ringtone-changed', onRingtoneChanged);
      stopPreview();
      stopTrimPreview();
      stopIncomingCallRingtone();
    };
  }, [refreshLibraries, stopPreview, stopTrimPreview]);

  const fetchDiscoverBatch = useCallback(
    async (options?: { reset?: boolean; customQuery?: string | null; batchIdx?: number; offset?: number }) => {
      if (discoverLoadingRef.current && !options?.reset) return;
      discoverLoadingRef.current = true;
      setDiscoverLoading(true);
      setDiscoverError(null);

      const isReset = Boolean(options?.reset);
      const queryToUse =
        options?.customQuery !== undefined ? options.customQuery : activeDiscoverQuery;
      const idx = options?.batchIdx !== undefined ? options.batchIdx : discoverBatchIndex;
      const off = options?.offset !== undefined ? options.offset : searchOffset;

      if (isReset) {
        discoverSeenIdsRef.current.clear();
        setDiscoverTracks([]);
        setDiscoverHasMore(true);
      }

      const term = queryToUse
        ? queryToUse
        : DISCOVER_QUERIES[idx % DISCOVER_QUERIES.length];
      const apiOffset = queryToUse
        ? off
        : Math.floor(idx / DISCOVER_QUERIES.length) * 15;

      try {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
          term
        )}&media=music&entity=song&limit=15&offset=${apiOffset}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Network error');
        const data = (await res.json()) as { results?: any[] };
        const raw = Array.isArray(data?.results) ? data.results : [];

        const fresh: OnlineDiscoverTrack[] = [];
        for (const item of raw) {
          if (!item?.previewUrl || !item?.trackId) continue;
          const id = Number(item.trackId);
          if (!Number.isFinite(id) || discoverSeenIdsRef.current.has(id)) continue;
          discoverSeenIdsRef.current.add(id);
          fresh.push({
            trackId: id,
            title: String(item.trackName || 'Untitled Song'),
            artist: String(item.artistName || 'Unknown Artist'),
            artworkUrl: String(item.artworkUrl100 || item.artworkUrl60 || ''),
            previewUrl: String(item.previewUrl),
            genre: item.primaryGenreName ? String(item.primaryGenreName) : undefined,
          });
        }

        if (fresh.length > 0) {
          setDiscoverTracks((prev) => (isReset ? fresh : [...prev, ...fresh]));
        } else if (queryToUse && raw.length < 15) {
          setDiscoverHasMore(false);
        }

        if (queryToUse) {
          setSearchOffset(off + 15);
          if (raw.length < 15) setDiscoverHasMore(false);
        } else {
          // Endless rotating genres — always more fresh songs as you scroll!
          setDiscoverBatchIndex(idx + 1);
          setDiscoverHasMore(true);
        }
      } catch {
        setDiscoverError('Could not load new songs right now. Tap Load More to retry.');
      } finally {
        discoverLoadingRef.current = false;
        setDiscoverLoading(false);
      }
    },
    [activeDiscoverQuery, discoverBatchIndex, searchOffset]
  );

  // Auto-load first batch on mount (no search needed!)
  useEffect(() => {
    void fetchDiscoverBatch({ reset: true, customQuery: null, batchIdx: 0, offset: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatically load more songs as user scrolls down
  useEffect(() => {
    const sentinel = discoverSentinelRef.current;
    if (!sentinel || !discoverHasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !discoverLoadingRef.current) {
          void fetchDiscoverBatch();
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [discoverHasMore, fetchDiscoverBatch]);

  const handleDiscoverSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = discoverFilter.trim();
    if (!cleaned) {
      setActiveDiscoverQuery(null);
      setDiscoverBatchIndex(0);
      setSearchOffset(0);
      void fetchDiscoverBatch({ reset: true, customQuery: null, batchIdx: 0, offset: 0 });
      return;
    }
    setActiveDiscoverQuery(cleaned);
    setSearchOffset(0);
    void fetchDiscoverBatch({ reset: true, customQuery: cleaned, offset: 0 });
  };

  const handleResetDiscoverFeed = () => {
    setDiscoverFilter('');
    setActiveDiscoverQuery(null);
    setDiscoverBatchIndex(0);
    setSearchOffset(0);
    void fetchDiscoverBatch({ reset: true, customQuery: null, batchIdx: 0, offset: 0 });
  };

  const playPreviewSource = (
    key: string,
    src: string | Blob,
    clip?: { startSec: number; endSec: number },
    fallbackStream?: { url: string; startSec: number; endSec: number }
  ) => {
    if (playingKey === key) {
      stopPreview();
      return;
    }
    stopPreview();
    stopTrimPreview();
    stopIncomingCallRingtone();
    unlockAudioEngine();

    let resolvedUrl = '';
    if (src instanceof Blob) {
      resolvedUrl = URL.createObjectURL(src);
      previewObjectUrlRef.current = resolvedUrl;
    } else {
      resolvedUrl = src;
    }

    if (!previewAudioRef.current) previewAudioRef.current = new Audio();
    const audio = previewAudioRef.current;
    audio.onloadedmetadata = null;
    audio.ontimeupdate = null;
    audio.onended = null;
    audio.onerror = null;

    try {
      audio.pause();
    } catch {}
    audio.src = resolvedUrl;
    audio.load();

    const safeStart =
      clip && Number.isFinite(clip.startSec) && clip.startSec > 0 ? clip.startSec : 0;
    const safeEnd =
      clip && Number.isFinite(clip.endSec) && clip.endSec > safeStart ? clip.endSec : 0;
    let started = false;

    const triggerFallbackOrError = () => {
      if (fallbackStream && src instanceof Blob) {
        if (previewObjectUrlRef.current) {
          try {
            URL.revokeObjectURL(previewObjectUrlRef.current);
          } catch {}
          previewObjectUrlRef.current = null;
        }
        playPreviewSource(key, fallbackStream.url, {
          startSec: fallbackStream.startSec,
          endSec: fallbackStream.endSec,
        });
        return;
      }
      stopPreview();
      showToast('Could not play audio preview.', 'error');
    };

    audio.onended = () => stopPreview();
    audio.ontimeupdate = () => {
      if (safeEnd > 0 && audio.currentTime >= safeEnd) {
        stopPreview();
      }
    };
    audio.onerror = () => triggerFallbackOrError();

    const seekAndPlay = () => {
      if (started) return;
      started = true;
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
        .then(() => setPlayingKey(key))
        .catch(() => {
          if (fallbackStream && src instanceof Blob) {
            triggerFallbackOrError();
          } else {
            stopPreview();
            showToast('Audio preview blocked. Tap Play again.', 'info');
          }
        });
    };

    if (audio.readyState >= 1) {
      seekAndPlay();
    } else {
      audio.onloadedmetadata = seekAndPlay;
      window.setTimeout(() => {
        if (!started) seekAndPlay();
      }, 450);
    }
  };

  const clearPendingAdTimer = () => {
    if (pendingAdReturnTimerRef.current !== null) {
      window.clearTimeout(pendingAdReturnTimerRef.current);
      pendingAdReturnTimerRef.current = null;
    }
  };

  const closeTrimmer = useCallback(() => {
    stopTrimPreview();
    setTrimOpen(false);
    setTrimBuffer(null);
    setTrimFallbackUrl(null);
    setTrimPeaks([]);
    setTrimSourceName('');
  }, [stopTrimPreview]);

  const persistAndActivateRingtone = useCallback(
    async (
      payload: PendingSave15s,
      explicitId?: string,
      shouldCloseTrimmer = true
    ): Promise<boolean> => {
      const id = explicitId || `rt15-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const idbRecord: CallRingtoneRecord = {
        id,
        name: payload.name,
        sourceTitle: payload.sourceTitle,
        sourceType: payload.sourceType,
        startSec: payload.startSec,
        endSec: payload.endSec,
        durationSec: Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, payload.durationSec)),
        maxDurationSec: STRICT_RINGTONE_SECONDS,
        blob: payload.blob,
        streamUrl: payload.streamUrl,
        createdAt: Date.now(),
      };
      const savedVerified = await saveCallRingtone15s(idbRecord);
      if (!savedVerified) {
        showToast('Failed to save ringtone in IndexedDB. Please try again.', 'error');
        return false;
      }
      await setActiveRingtoneId(id);
      const clip = payload.blob ? undefined : { startSec: payload.startSec, endSec: payload.endSec };
      const ok = setSavedCustomRingtone(payload.name, payload.dataUrl, clip, id);
      if (ok) {
        setSavedRingtone({
          name: payload.name,
          url: payload.dataUrl,
          clipStart: clip?.startSec,
          clipEnd: clip?.endSec,
        });
        showToast(`Saved & active Call Ringtone: ${payload.name}`, 'success');
        if (shouldCloseTrimmer) closeTrimmer();
        return true;
      }
      showToast('Saved ringtone clip, but could not activate it.', 'error');
      return false;
    },
    [closeTrimmer, showToast]
  );

  const commitChangeRingtone = useCallback(
    (changePayload: {
      id?: string;
      name: string;
      url: string;
      clip?: { startSec: number; endSec: number };
    }) => {
      const ok = setSavedCustomRingtone(
        changePayload.name,
        changePayload.url,
        changePayload.clip,
        changePayload.id
      );
      if (ok) {
        if (changePayload.id) void setActiveRingtoneId(changePayload.id);
        setSavedRingtone({
          name: changePayload.name,
          url: changePayload.url,
          clipStart: changePayload.clip?.startSec,
          clipEnd: changePayload.clip?.endSec,
        });
        showToast(`Active Call Ringtone updated: ${changePayload.name}`, 'success');
      } else {
        showToast('Could not activate ringtone.', 'error');
      }
    },
    [showToast]
  );

  // --- Mandatory Per-Action Sponsored Ad Gate confirm handler ---
  const handleConfirmAdAction = () => {
    const action = pendingAdAction;
    if (!action) return;

    // Atomically persist pendingCallTuneGate in sessionStorage BEFORE opening the Sponsored Ad Gate
    if (action.type === 'save-ringtone') {
      const p = action.payload;
      const trackId = `rt15-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      pendingSavePayloadRef.current = p;
      savePendingCallTuneGate({
        trackId,
        title: p.name,
        previewUrl: p.streamUrl || (p.dataUrl.startsWith('http') ? p.dataUrl : ''),
        sourceType: p.sourceType,
        createdAt: Date.now(),
        returnRoute: 'settings',
        startSec: p.startSec,
        endSec: p.endSec,
        durationSec: p.durationSec,
        artist: p.sourceTitle,
      });
    } else if (action.type === 'change-ringtone') {
      const p = action.payload;
      pendingChangePayloadRef.current = p;
      savePendingCallTuneGate({
        trackId: p.id || `rt15-${Date.now()}`,
        title: p.name,
        previewUrl: p.url.startsWith('http') ? p.url : '',
        sourceType: 'my-music',
        createdAt: Date.now(),
        returnRoute: 'settings',
        startSec: p.clip?.startSec,
        endSec: p.clip?.endSec,
        durationSec: p.clip
          ? Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, p.clip.endSec - p.clip.startSec))
          : STRICT_RINGTONE_SECONDS,
      });
    }

    const openedWindow = openExternalAdSafely(SMART_LINK_URL);
    recordAdRuntimeEvent({
      slot:
        action.type === 'upload-to-my-music'
          ? 'My Music MP3 Upload Gate'
          : action.type === 'upload-to-ringtone'
          ? 'Ringtone MP3 Upload Gate'
          : action.type === 'save-ringtone'
          ? 'Save Call Ringtone Gate'
          : 'Change Call Ringtone Gate',
      url: SMART_LINK_URL,
      targetBlank: true,
      status: openedWindow ? 'opened' : 'blocked',
    });
    setPendingAdAction(null);

    if (action.type === 'upload-to-my-music') {
      window.setTimeout(() => myMusicUploadRef.current?.click(), 60);
      return;
    }
    if (action.type === 'upload-to-ringtone') {
      window.setTimeout(() => ringtoneUploadRef.current?.click(), 60);
      return;
    }
    if (action.type === 'save-ringtone') {
      clearPendingAdTimer();
      pendingAdReturnTimerRef.current = window.setTimeout(() => {
        if (!document.hidden && pendingSavePayloadRef.current) {
          const gate = consumePendingCallTuneGate();
          const memPayload = pendingSavePayloadRef.current;
          pendingSavePayloadRef.current = null;
          void persistAndActivateRingtone(memPayload, gate?.trackId, action.closeTrimOnSuccess);
        }
      }, openedWindow ? 1200 : 80);
      return;
    }
    if (action.type === 'change-ringtone') {
      clearPendingAdTimer();
      pendingAdReturnTimerRef.current = window.setTimeout(() => {
        if (!document.hidden && pendingChangePayloadRef.current) {
          consumePendingCallTuneGate();
          const memChange = pendingChangePayloadRef.current;
          pendingChangePayloadRef.current = null;
          commitChangeRingtone(memChange);
        }
      }, openedWindow ? 1200 : 80);
    }
  };

  // Commit pending ringtone save/switch cleanly on focus/visibilitychange return from ad tab
  useEffect(() => {
    const handleReturnFromAd = () => {
      if (document.visibilityState === 'hidden') return;
      if (pendingSavePayloadRef.current) {
        const gate = consumePendingCallTuneGate();
        const memPayload = pendingSavePayloadRef.current;
        pendingSavePayloadRef.current = null;
        clearPendingAdTimer();
        void persistAndActivateRingtone(memPayload, gate?.trackId, true);
        return;
      }
      if (pendingChangePayloadRef.current) {
        consumePendingCallTuneGate();
        const memChange = pendingChangePayloadRef.current;
        pendingChangePayloadRef.current = null;
        clearPendingAdTimer();
        commitChangeRingtone(memChange);
      }
    };
    window.addEventListener('focus', handleReturnFromAd);
    document.addEventListener('visibilitychange', handleReturnFromAd);
    return () => {
      window.removeEventListener('focus', handleReturnFromAd);
      document.removeEventListener('visibilitychange', handleReturnFromAd);
      clearPendingAdTimer();
    };
  }, [commitChangeRingtone, persistAndActivateRingtone]);

  // --- Full MP3 Upload ONLY into IndexedDB `orio_my_music_tracks` ---
  const handleMyMusicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isMp3File(file)) {
      showToast('Only full .mp3 files from your device are allowed.', 'error');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      showToast('MP3 file must be 60 MB or smaller for local storage.', 'error');
      return;
    }

    const durationSec = await probeAudioBlobDuration(file);
    const title = file.name.replace(/\.mp3$/i, '').trim() || 'Saved MP3 Song';
    const record: MyMusicTrackRecord = {
      id: `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: title.slice(0, 120),
      durationSec,
      blob: file,
      mimeType: 'audio/mpeg',
      fileSize: file.size,
      createdAt: Date.now(),
    };

    const ok = await saveMyMusicTrack(record);
    if (!ok) {
      showToast('Could not save MP3 track in IndexedDB storage.', 'error');
      return;
    }
    showToast(`Saved full MP3 to My Music: ${record.title}`, 'success');
  };

  const handleRenameSubmit = async (id: string) => {
    const ok = await renameMyMusicTrack(id, editingTitle);
    if (ok) {
      showToast('Song renamed.', 'success');
    } else {
      showToast('Please enter a valid song title.', 'error');
    }
    setEditingTrackId(null);
    setEditingTitle('');
  };

  const handleDeleteMyMusic = async (track: MyMusicTrackRecord) => {
    if (playingKey === `mm-${track.id}`) stopPreview();
    await deleteMyMusicTrack(track.id);
    showToast(`Deleted "${track.title}" from My Music.`, 'info');
  };

  const handleSendToVideoCall = (track: MyMusicTrackRecord) => {
    stopPreview();
    if (onSendTrackToVideoCall) {
      onSendTrackToVideoCall(track);
      return;
    }
    window.dispatchEvent(new CustomEvent('orio-send-to-video-call', { detail: { track } }));
  };

  // --- Timeline Trimmer Openers ---
  const openTrimmerDecoded = (name: string, buffer: AudioBuffer, sourceType: TrimSourceType) => {
    stopPreview();
    stopTrimPreview();
    const dur = Math.max(1, buffer.duration);
    setTrimSourceName(name);
    setTrimSourceType(sourceType);
    setTrimBuffer(buffer);
    setTrimFallbackUrl(null);
    setTrimDuration(dur);
    setTrimPeaks(computeWaveformPeaks(buffer, 64));
    setTrimStart(0);
    setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
    setTrimOpen(true);
  };

  const openTrimmerFallbackUrl = (
    name: string,
    url: string,
    duration: number,
    sourceType: TrimSourceType
  ) => {
    stopPreview();
    stopTrimPreview();
    const dur = Math.max(1, Number.isFinite(duration) && duration > 0 ? duration : 30);
    setTrimSourceName(name);
    setTrimSourceType(sourceType);
    setTrimBuffer(null);
    setTrimFallbackUrl(url);
    setTrimDuration(dur);
    setTrimPeaks(generateFallbackWaveformPeaks(64));
    setTrimStart(0);
    setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
    setTrimOpen(true);
  };

  const handleOpenMyMusicInTrimmer = async (track: MyMusicTrackRecord) => {
    setTrimLoading(true);
    try {
      const fileLike = new File([track.blob], `${track.title}.mp3`, {
        type: 'audio/mpeg',
      });
      const buffer = await decodeAudioFromFile(fileLike);
      openTrimmerDecoded(track.title, buffer, 'my-music');
    } catch {
      const url = await blobToDataUrl(track.blob).catch(() => '');
      if (url) {
        openTrimmerFallbackUrl(track.title, url, track.durationSec || 30, 'my-music');
      } else {
        showToast('Could not open MP3 in timeline trimmer.', 'error');
      }
    } finally {
      setTrimLoading(false);
    }
  };

  const handleOpenOnlineTrackInTrimmer = async (track: OnlineDiscoverTrack) => {
    setTrimLoading(true);
    const label = `${track.title} - ${track.artist}`.slice(0, 100);
    try {
      const buffer = await decodeAudioFromUrl(track.previewUrl);
      openTrimmerDecoded(label, buffer, 'online-preview');
      showToast('Drag the box to select any part up to 30s.', 'info');
    } catch {
      openTrimmerFallbackUrl(label, track.previewUrl, 30, 'online-preview');
      showToast('Opened 30s preview in trimmer. Drag to cut & save.', 'info');
    } finally {
      setTrimLoading(false);
    }
  };

  const handleOpenSavedRingtoneInTrimmer = async (rec: CallRingtoneRecord) => {
    setTrimLoading(true);
    try {
      if (rec.blob) {
        const fileLike = new File([rec.blob], `${rec.sourceTitle || rec.name}.mp3`, {
          type: 'audio/wav',
        });
        const buffer = await decodeAudioFromFile(fileLike);
        openTrimmerDecoded(rec.sourceTitle || rec.name, buffer, rec.sourceType);
      } else if (rec.streamUrl) {
        openTrimmerFallbackUrl(rec.sourceTitle || rec.name, rec.streamUrl, Math.max(rec.endSec, 30), rec.sourceType);
      } else {
        showToast('Audio data missing for this ringtone.', 'error');
      }
    } catch {
      if (rec.streamUrl) {
        openTrimmerFallbackUrl(rec.sourceTitle || rec.name, rec.streamUrl, Math.max(rec.endSec, 30), rec.sourceType);
      } else {
        showToast('Could not open clip in trimmer.', 'error');
      }
    } finally {
      setTrimLoading(false);
    }
  };

  const handleRingtoneMp3Upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isMp3File(file)) {
      showToast('Only full .mp3 files from your device are allowed.', 'error');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      showToast('Please select an MP3 file under 60 MB.', 'error');
      return;
    }
    setTrimLoading(true);
    const baseName = file.name.replace(/\.mp3$/i, '').trim() || 'Uploaded MP3';
    try {
      const buffer = await decodeAudioFromFile(file);
      // Save full MP3 to My Music too so it's always visible!
      const durationSec = Math.max(0, buffer.duration);
      await saveMyMusicTrack({
        id: `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: baseName.slice(0, 120),
        durationSec,
        blob: file,
        mimeType: 'audio/mpeg',
        fileSize: file.size,
        createdAt: Date.now(),
      });
      openTrimmerDecoded(baseName, buffer, 'upload');
      showToast('Drag the left/right handles to select your ringtone segment.', 'info');
    } catch {
      const dataUrl = await blobToDataUrl(file).catch(() => '');
      if (dataUrl) {
        const dur = await getAudioDurationFromUrl(dataUrl).catch(() => 30);
        openTrimmerFallbackUrl(baseName, dataUrl, dur, 'upload');
        return;
      }
      showToast('Could not read MP3 file for trimming.', 'error');
    } finally {
      setTrimLoading(false);
    }
  };

  const handleToggleTrimPreview = async () => {
    if (isTrimPreviewPlaying) {
      stopTrimPreview();
      return;
    }
    stopPreview();
    stopIncomingCallRingtone();
    unlockAudioEngine();

    const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
    const safeEnd = Math.max(safeStart + 0.5, Math.min(trimEnd, trimDuration));
    const playDur = Math.max(0.5, safeEnd - safeStart);

    if (trimBuffer) {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        trimAudioCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const source = ctx.createBufferSource();
        source.buffer = trimBuffer;
        source.connect(ctx.destination);
        source.onended = () => {
          if (trimSourceNodeRef.current === source) stopTrimPreview();
        };
        trimSourceNodeRef.current = source;
        setIsTrimPreviewPlaying(true);
        const startCtxTime = ctx.currentTime;
        playheadOriginRef.current = { ctxStart: startCtxTime, clipStart: safeStart, clipEnd: safeEnd };
        const tickPlayhead = () => {
          if (!playheadOriginRef.current || !trimAudioCtxRef.current) return;
          const elapsed = trimAudioCtxRef.current.currentTime - playheadOriginRef.current.ctxStart;
          const cur = Math.min(playheadOriginRef.current.clipEnd, playheadOriginRef.current.clipStart + elapsed);
          setPreviewPlayheadSec(cur);
          if (cur < playheadOriginRef.current.clipEnd) {
            playheadRafRef.current = requestAnimationFrame(tickPlayhead);
          }
        };
        playheadRafRef.current = requestAnimationFrame(tickPlayhead);
        source.start(0, safeStart, playDur);
      } catch {
        stopTrimPreview();
        showToast('Could not preview selected segment.', 'error');
      }
      return;
    }

    if (trimFallbackUrl) {
      try {
        if (!trimFallbackAudioRef.current) trimFallbackAudioRef.current = new Audio();
        const audio = trimFallbackAudioRef.current;
        audio.pause();
        audio.src = trimFallbackUrl;
        audio.load();
        audio.ontimeupdate = () => {
          setPreviewPlayheadSec(audio.currentTime);
          if (audio.currentTime >= safeEnd) stopTrimPreview();
        };
        audio.onended = () => stopTrimPreview();
        const begin = () => {
          try {
            audio.currentTime = safeStart;
          } catch {}
          audio
            .play()
            .then(() => {
              setIsTrimPreviewPlaying(true);
              trimStopTimerRef.current = window.setTimeout(() => stopTrimPreview(), Math.max(500, playDur * 1000));
            })
            .catch(() => {
              stopTrimPreview();
              showToast('Could not preview segment.', 'error');
            });
        };
        if (audio.readyState >= 1) begin();
        else {
          audio.onloadedmetadata = begin;
          window.setTimeout(begin, 400);
        }
      } catch {
        stopTrimPreview();
        showToast('Could not preview audio segment.', 'error');
      }
    }
  };

  const handleSaveTrimmedRingtone = async () => {
    const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
    const safeLen = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, trimEnd - safeStart));
    const safeEnd = Math.min(trimDuration, safeStart + safeLen);
    const label = `${trimSourceName} (${formatAudioTime(safeStart)}–${formatAudioTime(safeEnd)})`;

    let payload: PendingSave15s | null = null;
    setTrimProcessing(true);
    stopTrimPreview();
    try {
      if (trimBuffer) {
        try {
          const res = await trimAudioBufferToWav(trimBuffer, safeStart, safeLen);
          payload = {
            name: label,
            sourceTitle: trimSourceName,
            sourceType: trimSourceType,
            startSec: safeStart,
            endSec: safeEnd,
            durationSec: Math.min(STRICT_RINGTONE_SECONDS, res.actualDuration),
            blob: res.blob,
            dataUrl: res.dataUrl,
            streamUrl: trimFallbackUrl || undefined,
          };
        } catch {
          if (trimFallbackUrl) {
            payload = {
              name: label,
              sourceTitle: trimSourceName,
              sourceType: trimSourceType,
              startSec: safeStart,
              endSec: safeEnd,
              durationSec: safeLen,
              dataUrl: trimFallbackUrl,
              streamUrl: trimFallbackUrl,
            };
          }
        }
      } else if (trimFallbackUrl) {
        payload = {
          name: label,
          sourceTitle: trimSourceName,
          sourceType: trimSourceType,
          startSec: safeStart,
          endSec: safeEnd,
          durationSec: safeLen,
          dataUrl: trimFallbackUrl,
          streamUrl: trimFallbackUrl,
        };
      }

      if (!payload) {
        showToast('Could not cut selected ringtone clip.', 'error');
        return;
      }

      // Mandatory Sponsored Ad Gate on EVERY Call Ringtone save / change
      setPendingAdAction({ type: 'save-ringtone', payload, closeTrimOnSuccess: true });
    } finally {
      setTrimProcessing(false);
    }
  };

  const handleDownloadClip = async () => {
    if (!trimBuffer) {
      showToast('Download is available for decoded MP3 clips.', 'info');
      return;
    }
    setTrimProcessing(true);
    stopTrimPreview();
    try {
      const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
      const safeLen = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, trimEnd - safeStart));
      const result = await trimAudioBufferToWav(trimBuffer, safeStart, safeLen);
      const blobUrl = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${(trimSourceName || 'orio-ringtone').replace(/\s+/g, '-')}-clip.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
      showToast('Trimmed WAV clip downloaded!', 'success');
    } catch {
      showToast('Could not export trimmed clip.', 'error');
    } finally {
      setTrimProcessing(false);
    }
  };

  const handleUseSavedRingtone = async (record: CallRingtoneRecord) => {
    let url = record.streamUrl || '';
    if (record.blob) {
      url = await blobToDataUrl(record.blob).catch(() => url);
    }
    if (!url) {
      showToast('Audio data unavailable for this clip.', 'error');
      return;
    }
    const clip = record.blob ? undefined : { startSec: record.startSec, endSec: record.endSec };
    // Mandatory Sponsored Ad Gate on EVERY Call Ringtone change / selection
    setPendingAdAction({
      type: 'change-ringtone',
      payload: { id: record.id, name: record.name, url, clip },
    });
  };

  const handleDeleteSavedRingtone = async (record: CallRingtoneRecord) => {
    if (playingKey === `rt15-${record.id}`) stopPreview();
    await deleteCallRingtone15s(record.id);
    showToast(`Deleted ringtone: ${record.name}`, 'info');
  };

  const handleResetRingtone = () => {
    stopPreview();
    stopTrimPreview();
    stopIncomingCallRingtone();
    clearSavedCustomRingtone();
    setSavedRingtone(null);
    showToast('Ringtone reset to default tone.', 'info');
  };

  const handleSimulateIncomingCall = () => {
    stopPreview();
    stopTrimPreview();
    unlockAudioEngine();
    if (soundMuted) onUnmuteSound();
    setTestCallOpen(true);
    window.setTimeout(() => playIncomingCallRingtone(), 60);
  };

  const handleCloseTestCall = () => {
    stopIncomingCallRingtone();
    setTestCallOpen(false);
  };

  return (
    <div
      id="orio-ringtone-picker"
      className="p-5 sm:p-6 rounded-3xl !bg-white bg-white border border-[#CBD5E1] space-y-6 shadow-sm text-[#0F172A]"
    >
      {/* Hidden MP3-Only File Inputs */}
      <input
        ref={myMusicUploadRef}
        type="file"
        accept=".mp3,audio/mpeg"
        hidden
        onChange={(e) => void handleMyMusicUpload(e)}
      />
      <input
        ref={ringtoneUploadRef}
        type="file"
        accept=".mp3,audio/mpeg"
        hidden
        onChange={(e) => void handleRingtoneMp3Upload(e)}
      />

      {/* Minimal White Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#CBD5E1]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
            <Music className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-[#0F172A] tracking-tight">
              Music &amp; Call Ringtone
            </h2>
            <p className="text-xs text-[#334155]">
              My Music MP3 library, Call Ringtones &amp; endless auto-loading songs on scroll
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPendingAdAction({ type: 'upload-to-my-music' })}
          className="px-4 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Full MP3</span>
        </button>
      </div>

      {/* SECTION 1: ALWAYS-VISIBLE "MY MUSIC" LIBRARY (No hidden tab!) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#0F172A]" />
            <h3 className="text-sm font-extrabold text-[#0F172A]">
              My Music (Full MP3 Songs)
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-mono font-bold text-[#0F172A]">
              {myMusicTracks.length}
            </span>
          </div>
          <span className="text-[11px] text-[#334155]">
            Play, rename, delete &amp; send to call: ad-free
          </span>
        </div>

        {loadingLibrary ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#334155] rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1]">
            <Loader2 className="w-4 h-4 animate-spin text-[#0F172A]" />
            <span>Loading My Music library...</span>
          </div>
        ) : myMusicTracks.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] text-center space-y-3">
            <p className="text-xs font-semibold text-[#334155]">
              No MP3 songs saved in My Music yet. Upload a full MP3 file from your device.
            </p>
            <button
              type="button"
              onClick={() => setPendingAdAction({ type: 'upload-to-my-music' })}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose MP3 File</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[26rem] overflow-y-auto pr-0.5">
            {myMusicTracks.map((track) => {
              const isPlaying = playingKey === `mm-${track.id}`;
              const isEditing = editingTrackId === track.id;
              return (
                <div
                  key={track.id}
                  className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] space-y-2.5"
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => playPreviewSource(`mm-${track.id}`, track.blob)}
                      className="w-10 h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={isPlaying ? 'Pause MP3' : 'Play MP3'}
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-[#0F172A] text-xs text-[#0F172A]"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameSubmit(track.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-[11px] font-bold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTrackId(null);
                              setEditingTitle('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] text-[#0F172A] text-[11px] font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="text-sm font-extrabold text-[#0F172A] truncate">
                            {track.title}
                          </div>
                          <div className="text-[11px] text-[#334155] font-mono">
                            {formatAudioTime(track.durationSec)} · {formatFileSize(track.fileSize)} · Full MP3
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleSendToVideoCall(track)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Play in Video Call</span>
                    </button>
                    <button
                      type="button"
                      disabled={trimLoading}
                      onClick={() => void handleOpenMyMusicInTrimmer(track)}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-[#0F172A] text-[#0F172A] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>Trim Ringtone</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrackId(track.id);
                        setEditingTitle(track.title);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Rename</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMyMusic(track)}
                      className="ml-auto px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: ACTIVE & SAVED CALL RINGTONES (Always visible below My Music) */}
      <section className="pt-5 border-t border-[#CBD5E1] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#0F172A]" />
            <h3 className="text-sm font-extrabold text-[#0F172A]">
              Call Ringtones
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-mono font-bold text-[#0F172A]">
              {savedRingtones15s.length}
            </span>
          </div>
          <button
            type="button"
            disabled={trimLoading}
            onClick={() => setPendingAdAction({ type: 'upload-to-ringtone' })}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#0F172A] text-[#0F172A] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {trimLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Scissors className="w-3.5 h-3.5" />
            )}
            <span>Upload MP3 &amp; Trim</span>
          </button>
        </div>

        {/* Active Ringtone Card */}
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold text-[#334155] uppercase tracking-wide">
              Active Call Ringtone
            </div>
            <div className="text-sm font-extrabold text-[#0F172A] truncate mt-0.5">
              {savedRingtone?.name || 'Default Tone (No custom clip selected)'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSimulateIncomingCall}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Test Call</span>
            </button>
            <button
              type="button"
              onClick={handleResetRingtone}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Saved Trimmed Ringtones List */}
        {savedRingtones15s.length > 0 ? (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {savedRingtones15s.map((rec) => {
              const isPlaying = playingKey === `rt15-${rec.id}`;
              const isActive = savedRingtone?.name === rec.name;
              return (
                <div
                  key={rec.id}
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-2.5 p-3 rounded-2xl border ${
                    isActive ? 'bg-emerald-50 border-emerald-400' : 'bg-[#F8FAFC] border-[#CBD5E1]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (rec.blob) {
                        playPreviewSource(
                          `rt15-${rec.id}`,
                          rec.blob,
                          undefined,
                          rec.streamUrl
                            ? { url: rec.streamUrl, startSec: rec.startSec, endSec: rec.endSec }
                            : undefined
                        );
                      } else if (rec.streamUrl) {
                        playPreviewSource(`rt15-${rec.id}`, rec.streamUrl, {
                          startSec: rec.startSec,
                          endSec: rec.endSec,
                        });
                      }
                    }}
                    className="w-9 h-9 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label={isPlaying ? 'Pause ringtone' : 'Play ringtone'}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-[#0F172A] truncate">
                      {rec.name}
                    </div>
                    <div className="text-[11px] text-[#334155] font-mono">
                      {formatAudioTime(rec.startSec)}–{formatAudioTime(rec.endSec)} · {Math.round(rec.durationSec)}s
                      {isActive ? ' · Active' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={trimLoading}
                      onClick={() => void handleOpenSavedRingtoneInTrimmer(rec)}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Edit clip in timeline trimmer"
                    >
                      <Scissors className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUseSavedRingtone(rec)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        isActive
                          ? 'bg-emerald-700 text-white'
                          : 'bg-[#0F172A] hover:bg-slate-800 text-white'
                      }`}
                    >
                      {isActive ? 'Active' : 'Use'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedRingtone(rec)}
                      className="p-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 cursor-pointer"
                      aria-label="Delete ringtone"
                      title="Delete (no ad)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[#334155] bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-2xl p-4 text-center">
            No trimmed ringtones saved yet. Tap &ldquo;Trim Ringtone&rdquo; on any song in My Music above.
          </p>
        )}
      </section>

      {/* SECTION 3: AUTO-LOAD INFINITE-SCROLL DISCOVER NEW SONGS (NO SEARCH NEEDED!) */}
      <section className="pt-5 border-t border-[#CBD5E1] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#0F172A]" />
            <h3 className="text-sm font-extrabold text-[#0F172A]">
              Discover New Songs (Scroll to Load More)
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-mono font-bold text-[#0F172A]">
              {discoverTracks.length}
            </span>
          </div>
          <span className="text-[11px] text-[#334155]">
            30s previews: ad-free · Scroll down for more songs
          </span>
        </div>

        {/* Optional Clean White Search / Filter (Auto-loads even when empty) */}
        <form onSubmit={handleDiscoverSearchSubmit} className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#334155] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={discoverFilter}
              onChange={(e) => setDiscoverFilter(e.target.value)}
              placeholder="Optional: filter by song or artist name..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-xs text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0F172A]"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Find
          </button>
          {activeDiscoverQuery && (
            <button
              type="button"
              onClick={handleResetDiscoverFeed}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold cursor-pointer shrink-0"
              title="Back to endless auto-discover feed"
            >
              Reset
            </button>
          )}
        </form>

        {/* Discovered Songs Grid (Pure White / Soft Slate Cards) */}
        {discoverTracks.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {discoverTracks.map((track) => {
              const key = `disc-${track.trackId}`;
              const isPlaying = playingKey === key;
              return (
                <div
                  key={track.trackId}
                  className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] flex items-center gap-3 hover:border-[#0F172A]/40 transition-colors"
                >
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-200 border border-[#CBD5E1] shrink-0">
                    {track.artworkUrl ? (
                      <img
                        src={track.artworkUrl}
                        alt={track.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#0F172A]">
                        <Music className="w-5 h-5" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => playPreviewSource(key, track.previewUrl)}
                      className="absolute inset-0 bg-black/40 hover:bg-black/55 text-white flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={isPlaying ? 'Pause song preview' : 'Play song preview'}
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-[#0F172A] truncate">
                      {track.title}
                    </div>
                    <div className="text-[11px] text-[#334155] truncate">
                      {track.artist}
                    </div>
                    {track.genre && (
                      <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5">
                        {track.genre}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={trimLoading}
                    onClick={() => void handleOpenOnlineTrackInTrimmer(track)}
                    className="px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#0F172A] text-[#0F172A] text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    title="Cut up to 30s & set as Call Ringtone"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cut 30s</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {discoverError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 text-center">
            {discoverError}
          </div>
        )}

        {/* Infinite Scroll Sentinel + Manual Load More Fallback */}
        <div ref={discoverSentinelRef} className="pt-1 flex flex-col items-center justify-center gap-2">
          {discoverLoading ? (
            <div className="py-3 flex items-center justify-center gap-2 text-xs font-semibold text-[#334155]">
              <Loader2 className="w-4 h-4 animate-spin text-[#0F172A]" />
              <span>Loading more new songs...</span>
            </div>
          ) : discoverHasMore ? (
            <button
              type="button"
              onClick={() => void fetchDiscoverBatch()}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Load More Songs</span>
            </button>
          ) : (
            <p className="text-[11px] text-[#334155] py-2">
              End of search results. Tap Reset to keep exploring endless songs.
            </p>
          )}
        </div>
      </section>

      {/* Test Incoming Call Preview Modal */}
      {testCallOpen && (
        <div className="keep-dark fixed inset-0 z-[130] bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-white">
          <div className="relative flex items-center justify-center w-44 h-44 mb-5">
            <span aria-hidden="true" className="pointer-events-none absolute w-24 h-24 rounded-full border-2 border-emerald-400/70 bg-emerald-500/10 animate-call-ring-a" />
            <span aria-hidden="true" className="pointer-events-none absolute w-24 h-24 rounded-full border-2 border-purple-400/60 bg-purple-500/10 animate-call-ring-b" />
            <div className="relative z-10 w-24 h-24 rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 flex items-center justify-center shadow-2xl">
              <Phone className="w-10 h-10 text-white animate-bounce" />
            </div>
          </div>
          <h3 className="text-xl font-extrabold text-white">Incoming Call...</h3>
          <p className="mt-1.5 text-xs text-emerald-300 font-medium text-center max-w-xs truncate">
            Playing: {savedRingtone?.name || 'Default Tone'}
          </p>
          <div className="flex items-center gap-8 mt-8">
            <button
              type="button"
              onClick={handleCloseTestCall}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl cursor-pointer"
              aria-label="Answer Test Call"
            >
              <Phone className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={handleCloseTestCall}
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-xl cursor-pointer"
              aria-label="Decline Test Call"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </div>
        </div>
      )}

      {/* Meta Edits-Style Timeline Trimmer Modal (ZERO ads while dragging handles or previewing!) */}
      {trimOpen && (trimBuffer || trimFallbackUrl) && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="meta-edits-trimmer-title"
        >
          <div className="w-full max-w-lg rounded-3xl !bg-white bg-white border border-[#CBD5E1] p-5 sm:p-6 shadow-2xl space-y-4 text-[#0F172A]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                  <Scissors className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 id="meta-edits-trimmer-title" className="text-base font-extrabold text-[#0F172A] leading-tight">
                    Timeline Ringtone Trimmer
                  </h3>
                  <p className="text-[11px] text-[#334155] truncate mt-0.5">
                    {trimSourceName} · Total {formatAudioTime(trimDuration)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeTrimmer}
                aria-label="Close Trimmer"
                className="p-1.5 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] hover:bg-slate-200 cursor-pointer shrink-0"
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
              playheadSec={previewPlayheadSec}
              onScrubStart={stopTrimPreview}
              onChangeRange={(nextStart, nextEnd) => {
                setTrimStart(nextStart);
                setTrimEnd(nextEnd);
              }}
            />

            <p className="text-[11px] text-[#334155]">
              Drag the selection box left or right to pick any song line (up to 30s), drag either edge handle to cut out unwanted parts, or tap anywhere on the waveform. Zero ads while trimming or previewing.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleToggleTrimPreview()}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isTrimPreviewPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isTrimPreviewPlaying ? 'Stop Preview' : 'Preview Selection'}</span>
              </button>
              <button
                type="button"
                disabled={trimProcessing || !trimBuffer}
                onClick={() => void handleDownloadClip()}
                className="py-2.5 px-3.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-45 cursor-pointer"
                title="Download trimmed WAV clip"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={trimProcessing}
                onClick={() => void handleSaveTrimmedRingtone()}
                className="w-full py-3 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {trimProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing clip...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Save &amp; Set Call Ringtone</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={closeTrimmer}
                className="w-full py-2.5 px-4 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Light Mode Sponsored Ad Gate Modal */}
      {pendingAdAction && (
        <div
          className="fixed inset-0 z-[145] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingAdAction(null);
          }}
        >
          <div className="w-full max-w-sm rounded-3xl !bg-white bg-white border border-[#CBD5E1] p-6 shadow-2xl space-y-4 text-[#0F172A]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                  {pendingAdAction.type === 'upload-to-my-music' ||
                  pendingAdAction.type === 'upload-to-ringtone' ? (
                    <Upload className="w-5 h-5" />
                  ) : (
                    <Music className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-[#0F172A] leading-tight">
                    {pendingAdAction.type === 'upload-to-my-music'
                      ? 'Sponsored Gate: Upload MP3'
                      : pendingAdAction.type === 'upload-to-ringtone'
                      ? 'Sponsored Gate: Upload MP3 & Trim'
                      : pendingAdAction.type === 'save-ringtone'
                      ? 'Sponsored Gate: Save Call Ringtone'
                      : 'Sponsored Gate: Change Call Ringtone'}
                  </h3>
                  <p className="text-[11px] text-[#334155] font-semibold truncate mt-0.5">
                    {pendingAdAction.type === 'save-ringtone'
                      ? pendingAdAction.payload.name
                      : pendingAdAction.type === 'change-ringtone'
                      ? pendingAdAction.payload.name
                      : 'Select a full .mp3 file from your device'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAdAction(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] hover:bg-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#334155] leading-relaxed">
              Open a quick sponsored link to continue. Playing, pausing, volume, timeline dragging, previewing, renaming, and deleting remain 100% ad-free—and active calls will not drop.
            </p>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleConfirmAdAction}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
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
    </div>
  );
};
