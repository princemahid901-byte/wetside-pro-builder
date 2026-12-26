import React, { useState, useEffect, useRef } from 'react';
import {
  Music,
  Search,
  Play,
  Pause,
  Upload,
  RotateCcw,
  Check,
  Loader2,
  X,
  ExternalLink,
  Link2,
  Scissors,
  Square,
} from 'lucide-react';
import {
  FriendRingtoneMeta,
  getSavedFriendRingtone,
  setSavedFriendRingtone,
  clearSavedFriendRingtone,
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
  saveCallRingtone15s,
  setActiveRingtoneId,
  savePendingCallTuneGate,
  consumePendingCallTuneGate,
} from '../utils/audioLibraryIdb';
import { openExternalAdSafely } from '../utils/fullscreen';
import { recordAdRuntimeEvent } from '../utils/adAudit';
import { TimelineAudioTrimmer } from './TimelineAudioTrimmer';

const SMART_LINK_URL = 'https://asiafilm.org/4/3563f59438415f09872717b4f2677d02';

type PendingFriendAdAction =
  | { type: 'upload' }
  | { type: 'save-online-or-change'; meta: FriendRingtoneMeta; sourceType: 'upload' | 'online-preview' | 'direct-url'; startSec: number; endSec: number; blob?: Blob }
  | null;

interface ItunesSong {
  trackId: number;
  trackName: string;
  artistName: string;
  artworkUrl100: string;
  previewUrl: string;
}

interface FriendRingtonePickerDrawerProps {
  targetUserId: string;
  targetName: string;
  onClose: () => void;
  onChange: (meta: FriendRingtoneMeta | null) => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const FriendRingtonePickerDrawer: React.FC<FriendRingtonePickerDrawerProps> = ({
  targetUserId,
  targetName,
  onClose,
  onChange,
  showToast,
}) => {
  const [saved, setSaved] = useState<FriendRingtoneMeta | null>(() =>
    getSavedFriendRingtone(targetUserId)
  );
  const [query, setQuery] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [directTitle, setDirectTitle] = useState('');
  const [searching, setSearching] = useState(false);
  const [songs, setSongs] = useState<ItunesSong[]>([]);
  const [statusText, setStatusText] = useState(
    'Search songs, paste a direct URL, or upload audio — drag the box frame to cut any line up to 30 seconds.'
  );
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [pendingAdAction, setPendingAdAction] = useState<PendingFriendAdAction>(null);

  // Draggable 30s box cropper state
  const [trimLoading, setTrimLoading] = useState(false);
  const [trimProcessing, setTrimProcessing] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimTitle, setTrimTitle] = useState('');
  const [trimArtist, setTrimArtist] = useState('');
  const [trimSourceType, setTrimSourceType] = useState<'upload' | 'online-preview' | 'direct-url'>('upload');
  const [trimBuffer, setTrimBuffer] = useState<AudioBuffer | null>(null);
  const [trimFallbackUrl, setTrimFallbackUrl] = useState<string | null>(null);
  const [trimDuration, setTrimDuration] = useState(30);
  const [trimPeaks, setTrimPeaks] = useState<number[]>([]);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(STRICT_RINGTONE_SECONDS);
  const [trimPreviewPlaying, setTrimPreviewPlaying] = useState(false);
  const [previewPlayheadSec, setPreviewPlayheadSec] = useState<number | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const trimAudioCtxRef = useRef<AudioContext | null>(null);
  const trimSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const trimFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const trimStopTimerRef = useRef<number | null>(null);
  const playheadRafRef = useRef<number | null>(null);
  const playheadOriginRef = useRef<{ ctxStart: number; clipStart: number; clipEnd: number } | null>(null);
  const pendingFriendPayloadRef = useRef<PendingFriendAdAction>(null);
  const pendingFriendTimerRef = useRef<number | null>(null);

  const stopTrimPreview = () => {
    if (playheadRafRef.current !== null) {
      cancelAnimationFrame(playheadRafRef.current);
      playheadRafRef.current = null;
    }
    playheadOriginRef.current = null;
    setPreviewPlayheadSec(null);
    if (trimSourceNodeRef.current) {
      try { trimSourceNodeRef.current.stop(); } catch {}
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
    setTrimPreviewPlaying(false);
  };

  useEffect(() => {
    setSaved(getSavedFriendRingtone(targetUserId));
  }, [targetUserId]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      stopTrimPreview();
    };
  }, []);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
      } catch {}
    }
    setPlayingUrl(null);
  };

  const togglePreview = (url: string) => {
    if (!url) return;
    if (playingUrl === url) {
      stopPreview();
      return;
    }
    if (!previewAudioRef.current) previewAudioRef.current = new Audio();
    previewAudioRef.current.pause();
    previewAudioRef.current.src = url;
    previewAudioRef.current.volume = 0.85;
    previewAudioRef.current.onended = () => setPlayingUrl(null);
    previewAudioRef.current.onerror = () => {
      setPlayingUrl(null);
      showToast('Preview audio could not be played.', 'error');
    };
    void previewAudioRef.current.play().catch(() => setPlayingUrl(null));
    setPlayingUrl(url);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const term = query.trim();
    if (!term) return;
    stopPreview();
    setSearching(true);
    setStatusText('Searching iTunes...');
    try {
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=IN&limit=12`
      );
      if (!res.ok) throw new Error('Search failed');
      const data = (await res.json()) as { results?: ItunesSong[] };
      const results = (data.results || []).filter((s) => Boolean(s.previewUrl));
      setSongs(results);
      setStatusText(
        results.length > 0
          ? `Found ${results.length} songs (30s Preview · Stream Only). Pick one to crop a strict 15s line.`
          : 'No matching songs found. Try another title or upload an audio file.'
      );
    } catch {
      setSongs([]);
      setStatusText('Could not reach iTunes right now. Try uploading an MP3 instead.');
    } finally {
      setSearching(false);
    }
  };

  const clearPendingFriendTimer = () => {
    if (pendingFriendTimerRef.current !== null) {
      window.clearTimeout(pendingFriendTimerRef.current);
      pendingFriendTimerRef.current = null;
    }
  };

  const applyRingtone = async (
    meta: FriendRingtoneMeta,
    sourceType: 'upload' | 'online-preview' | 'direct-url',
    startSec: number,
    endSec: number,
    blob?: Blob,
    explicitId?: string
  ): Promise<boolean> => {
    stopPreview();
    const id = explicitId || `frt15-${targetUserId}-${Date.now()}`;
    const verified = await saveCallRingtone15s({
      id,
      name: meta.title,
      sourceTitle: meta.title,
      sourceType,
      startSec,
      endSec,
      durationSec: Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, endSec - startSec)),
      maxDurationSec: STRICT_RINGTONE_SECONDS,
      blob,
      streamUrl: blob ? undefined : meta.url,
      createdAt: Date.now(),
    });
    if (!verified) {
      showToast('Failed to verify 15s ringtone save. Please try again.', 'error');
      return false;
    }
    await setActiveRingtoneId(id);
    const ok = setSavedFriendRingtone(targetUserId, meta);
    setSaved(meta);
    onChange(meta);
    setTrimOpen(false);
    setTrimBuffer(null);
    setTrimFallbackUrl(null);
    showToast(
      ok ? `15s Ringtone saved for ${targetName}: ${meta.title}` : `Selected for this call: ${meta.title}`,
      'success'
    );
    return true;
  };

  const handleConfirmAdAction = () => {
    const action = pendingAdAction;
    if (!action) return;

    if (action.type === 'save-online-or-change') {
      const trackId = `frt15-${targetUserId}-${Date.now()}`;
      pendingFriendPayloadRef.current = action;
      savePendingCallTuneGate({
        trackId,
        title: action.meta.title,
        previewUrl: action.meta.url.startsWith('http') ? action.meta.url : '',
        sourceType: action.sourceType,
        createdAt: Date.now(),
        returnRoute: 'chat',
        startSec: action.startSec,
        endSec: action.endSec,
        durationSec: Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, action.endSec - action.startSec)),
        artist: action.meta.artist,
        targetUserId,
        targetName,
      });
    }

    const openedWindow = openExternalAdSafely(SMART_LINK_URL);
    recordAdRuntimeEvent({
      slot: action.type === 'upload' ? 'Friend Ringtone Upload Gate' : 'Friend 15s Ringtone Gate',
      url: SMART_LINK_URL,
      targetBlank: true,
      status: openedWindow ? 'opened' : 'blocked',
    });
    setPendingAdAction(null);

    if (action.type === 'upload') {
      window.setTimeout(() => fileInputRef.current?.click(), 60);
      return;
    }
    clearPendingFriendTimer();
    pendingFriendTimerRef.current = window.setTimeout(() => {
      if (!document.hidden && pendingFriendPayloadRef.current?.type === 'save-online-or-change') {
        const mem = pendingFriendPayloadRef.current;
        pendingFriendPayloadRef.current = null;
        const gate = consumePendingCallTuneGate();
        void applyRingtone(mem.meta, mem.sourceType, mem.startSec, mem.endSec, mem.blob, gate?.trackId);
      }
    }, openedWindow ? 1200 : 80);
  };

  useEffect(() => {
    const handleReturnFromAd = () => {
      if (document.visibilityState === 'hidden') return;
      const mem = pendingFriendPayloadRef.current;
      if (!mem || mem.type !== 'save-online-or-change') return;
      pendingFriendPayloadRef.current = null;
      clearPendingFriendTimer();
      const gate = consumePendingCallTuneGate();
      void applyRingtone(mem.meta, mem.sourceType, mem.startSec, mem.endSec, mem.blob, gate?.trackId);
    };
    window.addEventListener('focus', handleReturnFromAd);
    document.addEventListener('visibilitychange', handleReturnFromAd);
    return () => {
      window.removeEventListener('focus', handleReturnFromAd);
      document.removeEventListener('visibilitychange', handleReturnFromAd);
      clearPendingFriendTimer();
    };
  }, [targetUserId, targetName]);

  const openTrimmerFromSource = async (
    title: string,
    artist: string,
    source: File | string,
    sourceType: 'upload' | 'online-preview' | 'direct-url'
  ) => {
    stopPreview();
    stopTrimPreview();
    setTrimLoading(true);
    try {
      const buffer = typeof source === 'string'
        ? await decodeAudioFromUrl(source)
        : await decodeAudioFromFile(source);
      const dur = Math.max(1, buffer.duration);
      setTrimTitle(title);
      setTrimArtist(artist);
      setTrimSourceType(sourceType);
      setTrimBuffer(buffer);
      setTrimFallbackUrl(typeof source === 'string' ? source : null);
      setTrimDuration(dur);
      setTrimPeaks(computeWaveformPeaks(buffer, 56));
      setTrimStart(0);
      setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
      setTrimOpen(true);
    } catch {
      if (typeof source === 'string') {
        const dur = await getAudioDurationFromUrl(source).catch(() => 30);
        setTrimTitle(title);
        setTrimArtist(artist);
        setTrimSourceType(sourceType);
        setTrimBuffer(null);
        setTrimFallbackUrl(source);
        setTrimDuration(dur);
        setTrimPeaks(generateFallbackWaveformPeaks(56));
        setTrimStart(0);
        setTrimEnd(Math.min(dur, STRICT_RINGTONE_SECONDS));
        setTrimOpen(true);
      } else {
        showToast('Could not decode audio file. Try MP3/WAV/M4A.', 'error');
      }
    } finally {
      setTrimLoading(false);
    }
  };

  const handleToggleTrimPreview = async () => {
    if (trimPreviewPlaying) {
      stopTrimPreview();
      return;
    }
    stopPreview();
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
        playheadOriginRef.current = { ctxStart: ctx.currentTime, clipStart: safeStart, clipEnd: safeEnd };
        const tick = () => {
          if (!playheadOriginRef.current || !trimAudioCtxRef.current) return;
          const elapsed = trimAudioCtxRef.current.currentTime - playheadOriginRef.current.ctxStart;
          const cur = Math.min(playheadOriginRef.current.clipEnd, playheadOriginRef.current.clipStart + elapsed);
          setPreviewPlayheadSec(cur);
          if (cur < playheadOriginRef.current.clipEnd) {
            playheadRafRef.current = requestAnimationFrame(tick);
          }
        };
        playheadRafRef.current = requestAnimationFrame(tick);
        src.start(0, safeStart, dur);
      } catch {
        stopTrimPreview();
        showToast('Could not preview selected line.', 'error');
      }
      return;
    }
    if (trimFallbackUrl) {
      try {
        if (!trimFallbackAudioRef.current) trimFallbackAudioRef.current = new Audio();
        const audio = trimFallbackAudioRef.current;
        audio.pause();
        audio.src = trimFallbackUrl;
        audio.ontimeupdate = () => {
          setPreviewPlayheadSec(audio.currentTime);
          if (audio.currentTime >= safeEnd) stopTrimPreview();
        };
        audio.onended = () => stopTrimPreview();
        audio.currentTime = safeStart;
        await audio.play();
        setTrimPreviewPlaying(true);
        trimStopTimerRef.current = window.setTimeout(() => stopTrimPreview(), Math.max(500, dur * 1000));
      } catch {
        stopTrimPreview();
        showToast('Could not preview audio URL.', 'error');
      }
    }
  };

  const handleSave15sCrop = async () => {
    const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, trimDuration - 0.5)));
    const safeLen = Math.min(STRICT_RINGTONE_SECONDS, Math.max(0.5, trimEnd - safeStart));
    const safeEnd = Math.min(trimDuration, safeStart + safeLen);
    const clipTitle = `${trimTitle} (${formatAudioTime(safeStart)}–${formatAudioTime(safeEnd)})`;

    let finalUrl = trimFallbackUrl || '';
    let finalBlob: Blob | undefined;
    if (trimBuffer) {
      setTrimProcessing(true);
      stopTrimPreview();
      try {
        const res = await trimAudioBufferToWav(trimBuffer, safeStart, safeLen);
        finalUrl = res.dataUrl;
        finalBlob = res.blob;
      } catch {
        if (!trimFallbackUrl) {
          showToast('Could not crop 15-second clip.', 'error');
          setTrimProcessing(false);
          return;
        }
      } finally {
        setTrimProcessing(false);
      }
    }

    if (!finalUrl) return;

    const meta: FriendRingtoneMeta = {
      url: finalUrl,
      title: clipTitle,
      artist: trimArtist || '15s Call Tune',
    };

    // Always prompt Sponsored Ad Gate for online/direct songs or changing song
    setPendingAdAction({
      type: 'save-online-or-change',
      meta,
      sourceType: trimSourceType,
      startSec: safeStart,
      endSec: safeEnd,
      blob: finalBlob,
    });
  };

  const handleLoadDirectUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const url = directUrl.trim();
    if (!/^https?:\/\/.+/i.test(url)) {
      showToast('Please enter a valid https:// audio URL.', 'error');
      return;
    }
    const title =
      directTitle.trim() ||
      url.split('/').pop()?.split('?')[0].replace(/\.[^/.]+$/, '') ||
      'Direct Audio Track';
    void openTrimmerFromSource(title, 'Direct Audio URL', url, 'direct-url');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      showToast('Please choose an audio file under 40 MB.', 'error');
      return;
    }
    const title = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Custom Audio';
    void openTrimmerFromSource(title, 'Uploaded Audio', file, 'upload');
  };

  const handleReset = () => {
    stopPreview();
    clearSavedFriendRingtone(targetUserId);
    setSaved(null);
    onChange(null);
    showToast(`Reset ringtone for ${targetName} to default.`, 'info');
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopPreview();
          onClose();
        }
      }}
    >
      <div className="keep-dark w-full sm:max-w-lg max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-white/15 shadow-2xl flex flex-col overflow-hidden text-white">
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-950/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-600/25 border border-purple-400/40 flex items-center justify-center text-purple-300 shrink-0">
              <Music className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                Friend 15s Call Ringtone
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Strict 15-second line for {targetName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close ringtone picker"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5 flex-1">
          <div className="p-3 rounded-2xl bg-slate-950/80 border border-white/10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Active 15s Ringtone for {targetName}
              </p>
              <p className="text-xs font-bold text-white truncate">
                {saved ? saved.title : 'Default Orio Ringtone'}
              </p>
            </div>
            {saved && (
              <button
                type="button"
                onClick={handleReset}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-600/70 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Bengali, Hindi, or English song..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-purple-400"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Search</span>
            </button>
          </form>

          <form onSubmit={handleLoadDirectUrl} className="p-2.5 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Link2 className="w-3.5 h-3.5 text-purple-300" />
              <span>Direct Audio URL (Must Crop to 15s)</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-1.5">
              <input
                type="url"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="https://example.com/track.mp3"
                className="flex-1 px-2.5 py-2 rounded-xl bg-slate-900 border border-white/15 text-xs text-white placeholder-slate-400"
              />
              <input
                type="text"
                value={directTitle}
                onChange={(e) => setDirectTitle(e.target.value)}
                placeholder="Title (optional)"
                className="sm:w-32 px-2.5 py-2 rounded-xl bg-slate-900 border border-white/15 text-xs text-white placeholder-slate-400"
              />
              <button
                type="submit"
                disabled={trimLoading || !directUrl.trim()}
                className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Crop 15s</span>
              </button>
            </div>
          </form>

          <button
            type="button"
            disabled={trimLoading}
            onClick={() => setPendingAdAction({ type: 'upload' })}
            className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {trimLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>Upload Audio File &amp; Crop Strict 15s Line</span>
          </button>
          <input ref={fileInputRef} type="file" accept="audio/*" onChange={handleFileUpload} className="hidden" />

          <p className="text-[11px] text-slate-300">{statusText}</p>

          {songs.length > 0 && (
            <div className="space-y-2">
              {songs.map((song) => {
                const isPlaying = playingUrl === song.previewUrl;
                return (
                  <div
                    key={song.trackId}
                    className="p-2.5 rounded-2xl border bg-slate-950/70 border-white/10 flex items-center gap-2.5"
                  >
                    <img
                      src={song.artworkUrl100}
                      alt={song.trackName}
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{song.trackName}</p>
                      <p className="text-[11px] text-slate-300 truncate">{song.artistName}</p>
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-purple-900/70 text-purple-200 text-[9px] font-bold">
                        30s Preview · Stream Only
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePreview(song.previewUrl)}
                      aria-label={isPlaying ? 'Pause preview' : 'Play 30s preview'}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${
                        isPlaying ? 'bg-amber-500 text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      disabled={trimLoading}
                      onClick={() =>
                        void openTrimmerFromSource(
                          song.trackName,
                          song.artistName,
                          song.previewUrl,
                          'online-preview'
                        )
                      }
                      className="px-2.5 py-2 rounded-xl text-[11px] font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Scissors className="w-3 h-3" />
                      <span>Crop 15s</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Draggable 30s Box Ringtone Cutter Modal (Zero Ads) */}
      {trimOpen && (
        <div
          className="fixed inset-0 z-[138] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              stopTrimPreview();
              setTrimOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg rounded-3xl bg-white border border-[#CBD5E1] shadow-2xl p-5 space-y-4 text-[#0F172A]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-base font-extrabold text-[#0F172A] flex items-center gap-1.5">
                  <Scissors className="w-4 h-4 text-[#0F172A]" />
                  <span>Cut &amp; Select Ringtone (Up to 30s)</span>
                </h4>
                <p className="text-[11px] text-[#334155] truncate mt-0.5">
                  {trimTitle} · Total {formatAudioTime(trimDuration)}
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
              playheadSec={previewPlayheadSec}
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
                onClick={() => void handleSave15sCrop()}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {trimProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save Ringtone</span>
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
          <div className="w-full max-w-sm rounded-3xl bg-white border border-[#CBD5E1] shadow-2xl p-6 space-y-4 text-center text-[#0F172A]">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-100 border border-purple-300 flex items-center justify-center text-purple-700">
              {pendingAdAction.type === 'upload' ? <Upload className="w-5 h-5" /> : <Music className="w-5 h-5" />}
            </div>
            <div className="space-y-1.5">
              <h4 className="text-base font-extrabold text-[#0F172A]">
                {pendingAdAction.type === 'upload'
                  ? 'Sponsored Gate: Upload Audio'
                  : 'Sponsored Gate: Save 15s Call Tune'}
              </h4>
              <p className="text-xs text-[#334155] leading-relaxed">
                Open a quick sponsored link to continue. Previews, 15s slider dragging, and active calls remain ad-free.
              </p>
              {pendingAdAction.type === 'save-online-or-change' && (
                <p className="text-[11px] font-semibold text-purple-700 truncate">
                  ♪ {pendingAdAction.meta.title}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleConfirmAdAction}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Open Sponsored Link &amp; Continue</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingAdAction(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-xs font-bold cursor-pointer"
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
