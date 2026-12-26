import React, { useState, useRef } from 'react';
import {
  Search,
  Link2,
  Languages,
  Volume2,
  Mic,
  Square,
  Upload,
  Copy,
  Check,
  Download,
  ExternalLink,
  RefreshCw,
  Send,
  Sparkles,
  FileText,
  Code2,
  PenLine,
  Play,
  Bell,
  ShieldCheck,
  Globe,
} from 'lucide-react';
import { Language } from '../types/orio';

interface OrioFreeToolsPanelProps {
  lang: Language;
  isOnline: boolean;
  onSendTextToChat: (text: string) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

type ToolId = 'search' | 'url' | 'writer' | 'tts' | 'transcribe';
type WriterMode = 'translate' | 'summarize' | 'rewrite' | 'code' | 'prompt';

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;
const TARGET_LANGS = [
  { id: 'bn', label: 'বাংলা' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ar', label: 'العربية' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
];
const TONES = ['Professional', 'Friendly', 'Short', 'Creative'];

export const OrioFreeToolsPanel: React.FC<OrioFreeToolsPanelProps> = ({
  lang,
  isOnline,
  onSendTextToChat,
  showToast,
}) => {
  const [activeTool, setActiveTool] = useState<ToolId>('search');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Web & Video Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchType, setSearchType] = useState<'all' | 'web' | 'videos'>('all');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchResult, setSearchResult] = useState<{
    answer: string;
    sources: Array<{ url: string; title?: string; snippet?: string }>;
    videos: Array<{ id: string; title: string; channel: string; duration?: string; views?: string; thumbnail: string; url: string }>;
    latencyMs?: number;
  } | null>(null);

  // Browser / Phone Permissions state
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [micGranted, setMicGranted] = useState<boolean>(false);

  // URL Reader state
  const [urlInput, setUrlInput] = useState('');
  const [urlQuestion, setUrlQuestion] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [urlResult, setUrlResult] = useState<{ answer: string; url: string; latencyMs?: number } | null>(null);

  // Writer / Translator state
  const [writerMode, setWriterMode] = useState<WriterMode>('translate');
  const [writerText, setWriterText] = useState('');
  const [targetLang, setTargetLang] = useState<string>(lang === 'bn' ? 'en' : 'bn');
  const [tone, setTone] = useState<string>(TONES[0]);
  const [writerLoading, setWriterLoading] = useState(false);
  const [writerError, setWriterError] = useState('');
  const [writerResult, setWriterResult] = useState<{ result: string; latencyMs?: number } | null>(null);

  // TTS state
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState<string>('Kore');
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsError, setTtsError] = useState('');
  const [ttsAudioUrl, setTtsAudioUrl] = useState('');
  const [ttsLatency, setTtsLatency] = useState<number | null>(null);

  // Transcribe state
  const [transcribeLoading, setTranscribeLoading] = useState(false);
  const [transcribeError, setTranscribeError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [transcribeLatency, setTranscribeLatency] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioFileRef = useRef<HTMLInputElement>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(lang === 'bn' ? 'কপি করা হয়েছে!' : 'Copied!', 'success');
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {}
  };

  const guardOnline = (setErr: (msg: string) => void): boolean => {
    if (!isOnline) {
      setErr(
        lang === 'bn'
          ? 'আপনি অফলাইনে আছেন। এই টুলটি চালাতে ইন্টারনেট সংযোগ চালু করুন।'
          : 'You are offline. Reconnect to use this AI tool.'
      );
      return false;
    }
    return true;
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      showToast(lang === 'bn' ? 'এই ব্রাউজারে নোটিফিকেশন সাপোর্ট নেই।' : 'Notifications not supported in this browser.', 'error');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      showToast(
        result === 'granted'
          ? lang === 'bn'
            ? 'নোটিফিকেশন পারমিশন চালু হয়েছে!'
            : 'Browser notifications enabled!'
          : lang === 'bn'
          ? 'নোটিফিকেশন ব্লক করা আছে — ফোন/ব্রাউজার সেটিংস থেকে অনুমতি দিন।'
          : 'Notifications blocked — enable in browser/phone settings.',
        result === 'granted' ? 'success' : 'info'
      );
    } catch {}
  };

  const handleRequestMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicGranted(true);
      showToast(lang === 'bn' ? 'মাইক্রোফোন পারমিশন চালু হয়েছে!' : 'Microphone permission granted!', 'success');
    } catch {
      showToast(
        lang === 'bn'
          ? 'মাইক্রোফোন অনুমতি দেওয়া হয়নি — ব্রাউজার সেটিংস থেকে চালু করুন।'
          : 'Microphone permission denied — allow it in browser settings.',
        'error'
      );
    }
  };

  const handleWebSearch = async (e?: React.FormEvent, overrideType?: 'all' | 'web' | 'videos') => {
    e?.preventDefault();
    if (!searchQuery.trim() || searchLoading || !guardOnline(setSearchError)) return;
    const chosenType = overrideType || searchType;
    setSearchLoading(true);
    setSearchError('');
    try {
      const res = await fetch('/api/gemini/tools/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim(), language: lang, type: chosenType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Search failed.');
      setSearchResult({
        answer: data.answer || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
        videos: Array.isArray(data.videos) ? data.videos : [],
        latencyMs: data.latencyMs,
      });
    } catch (err: any) {
      setSearchError(err?.message || 'Search failed.');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleReadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || urlLoading || !guardOnline(setUrlError)) return;
    setUrlLoading(true);
    setUrlError('');
    try {
      const res = await fetch('/api/gemini/tools/url-reader', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlInput.trim(),
          question: urlQuestion.trim(),
          language: lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not read URL.');
      setUrlResult({
        answer: data.answer || '',
        url: data.url || urlInput.trim(),
        latencyMs: data.latencyMs,
      });
    } catch (err: any) {
      setUrlError(err?.message || 'Could not read URL.');
    } finally {
      setUrlLoading(false);
    }
  };

  const handleRunWriter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writerText.trim() || writerLoading || !guardOnline(setWriterError)) return;
    setWriterLoading(true);
    setWriterError('');
    try {
      const res = await fetch('/api/gemini/tools/translate-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: writerMode,
          text: writerText.trim(),
          targetLang,
          tone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to process text.');
      setWriterResult({ result: data.result || '', latencyMs: data.latencyMs });
    } catch (err: any) {
      setWriterError(err?.message || 'Failed to process text.');
    } finally {
      setWriterLoading(false);
    }
  };

  const handleGenerateTts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim() || ttsLoading || !guardOnline(setTtsError)) return;
    setTtsLoading(true);
    setTtsError('');
    try {
      const res = await fetch('/api/gemini/tools/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: ttsText.trim(),
          voice: ttsVoice,
          language: /[\u0980-\u09FF]/.test(ttsText) ? 'bn' : lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.audioBase64) throw new Error(data?.error || 'Could not generate speech.');
      setTtsAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      setTtsLatency(typeof data.latencyMs === 'number' ? data.latencyMs : null);
    } catch (err: any) {
      setTtsError(err?.message || 'Could not generate speech.');
    } finally {
      setTtsLoading(false);
    }
  };

  const sendAudioForTranscription = async (blob: Blob, mimeType: string) => {
    if (!guardOnline(setTranscribeError)) return;
    setTranscribeLoading(true);
    setTranscribeError('');
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read audio file.'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(blob);
      });
      const comma = dataUrl.indexOf(',');
      const base64 = comma !== -1 ? dataUrl.slice(comma + 1) : '';
      const res = await fetch('/api/gemini/tools/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType, language: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.transcript) throw new Error(data?.error || 'Transcription failed.');
      setTranscript(data.transcript);
      setTranscribeLatency(typeof data.latencyMs === 'number' ? data.latencyMs : null);
    } catch (err: any) {
      setTranscribeError(err?.message || 'Transcription failed.');
    } finally {
      setTranscribeLoading(false);
    }
  };

  const handleToggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setTranscribeError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        if (blob.size > 0) {
          sendAudioForTranscription(blob, mime);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setTranscribeError(
        lang === 'bn'
          ? 'মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি। ব্রাউজার পারমিশন চেক করুন বা অডিও ফাইল আপলোড করুন।'
          : 'Microphone access denied. Check browser permissions or upload an audio file.'
      );
    }
  };

  const toolButtons: Array<{ id: ToolId; labelEn: string; labelBn: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'search', labelEn: 'Web Search', labelBn: 'ওয়েব সার্চ', icon: Search },
    { id: 'url', labelEn: 'URL Reader', labelBn: 'লিংক রিডার', icon: Link2 },
    { id: 'writer', labelEn: 'Write & Trans', labelBn: 'অনুবাদ/রাইট', icon: Languages },
    { id: 'tts', labelEn: 'Voice TTS', labelBn: 'ভয়েস TTS', icon: Volume2 },
    { id: 'transcribe', labelEn: 'Voice→Text', labelBn: 'ভয়েস→টেক্সট', icon: Mic },
  ];

  const writerModes: Array<{ id: WriterMode; labelEn: string; labelBn: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'translate', labelEn: 'Translate', labelBn: 'অনুবাদ', icon: Languages },
    { id: 'summarize', labelEn: 'Summary', labelBn: 'সারাংশ', icon: FileText },
    { id: 'rewrite', labelEn: 'Polish', labelBn: 'রি-রাইট', icon: PenLine },
    { id: 'code', labelEn: 'Code', labelBn: 'কোড', icon: Code2 },
    { id: 'prompt', labelEn: 'Prompt', labelBn: 'প্রম্পট', icon: Sparkles },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-gradient-to-b from-[#07060d] to-[#0b0915]">
      {/* Free Tool Pill Selector */}
      <div className="flex flex-wrap gap-1.5">
        {toolButtons.map((t) => {
          const Icon = t.icon;
          const active = activeTool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTool(t.id)}
              className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold flex items-center gap-1 border transition-colors cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-purple-600 to-indigo-600 border-purple-400/70 text-white shadow'
                  : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{lang === 'bn' ? t.labelBn : t.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* Compact Browser & Phone Permissions Strip */}
      <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[10px] font-bold text-purple-200 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-400" />
            <span>{lang === 'bn' ? 'ফোন / ব্রাউজার পারমিশন:' : 'Device Permissions:'}</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleRequestMic}
              className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold border flex items-center gap-1 cursor-pointer ${
                micGranted
                  ? 'bg-emerald-600/30 border-emerald-400/50 text-emerald-200'
                  : 'bg-white/[0.06] border-white/15 text-slate-200 hover:bg-purple-600/35'
              }`}
            >
              <Mic className="w-2.5 h-2.5" />
              <span>{micGranted ? 'Mic On' : 'Mic'}</span>
            </button>
            <button
              type="button"
              onClick={handleRequestNotifications}
              className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold border flex items-center gap-1 cursor-pointer ${
                notifPerm === 'granted'
                  ? 'bg-emerald-600/30 border-emerald-400/50 text-emerald-200'
                  : 'bg-white/[0.06] border-white/15 text-slate-200 hover:bg-purple-600/35'
              }`}
            >
              <Bell className="w-2.5 h-2.5" />
              <span>{notifPerm === 'granted' ? 'Alerts On' : 'Alerts'}</span>
            </button>
          </div>
        </div>
        <p className="text-[9.5px] leading-snug text-slate-400">
          {lang === 'bn'
            ? 'নোট: ওয়েব ব্রাউজারের নিরাপত্তার কারণে এটি অন্য ফোন অ্যাপ নিয়ন্ত্রণ করতে পারে না, তবে নোটিফিকেশন ও মাইক পারমিশন দিলে ব্যাকগ্রাউন্ড অ্যালার্ট ও সার্চ কাজ করবে।'
            : 'Note: Browsers cannot control other phone apps directly, but enabling Mic & Alerts allows live voice and background notifications.'}
        </p>
      </div>

      {/* 1. LIVE WEB & VIDEO SEARCH */}
      {activeTool === 'search' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white/[0.04] border border-white/10">
            {([
              { id: 'all', en: 'All', bn: 'সব' },
              { id: 'web', en: 'Websites', bn: 'ওয়েবসাইট' },
              { id: 'videos', en: 'Videos', bn: 'ভিডিও' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setSearchType(opt.id);
                  if (searchQuery.trim()) {
                    handleWebSearch(undefined, opt.id);
                  }
                }}
                className={`py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                  searchType === opt.id
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {lang === 'bn' ? opt.bn : opt.en}
              </button>
            ))}
          </div>

          <form onSubmit={handleWebSearch} className="space-y-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                searchType === 'videos'
                  ? lang === 'bn'
                    ? 'যেকোনো ভিডিও সার্চ করুন...'
                    : 'Search any video on the internet...'
                  : lang === 'bn'
                  ? 'যেকোনো ওয়েবসাইট বা ভিডিও সার্চ করুন...'
                  : 'Search any website or video online...'
              }
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400"
            />
            <button
              type="submit"
              disabled={!searchQuery.trim() || searchLoading}
              className="w-full py-2 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {searchLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>
                {searchType === 'videos'
                  ? lang === 'bn'
                    ? 'ভিডিও সার্চ করুন'
                    : 'Search Videos'
                  : lang === 'bn'
                  ? 'ইন্টারনেটে সার্চ করুন'
                  : 'Search Websites & Videos'}
              </span>
            </button>
          </form>

          {searchError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {searchError}
            </div>
          )}

          {searchResult && (
            <div className="space-y-2.5">
              {searchResult.answer && (
                <div className="p-3 rounded-2xl bg-[#130f24] border border-white/12 space-y-2 text-xs text-slate-100">
                  <p className="whitespace-pre-wrap leading-relaxed break-words">{searchResult.answer}</p>
                  <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handleCopy('search', searchResult.answer)}
                      className="text-[10.5px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'search' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'search' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendTextToChat(searchResult.answer)}
                      className="text-[10.5px] font-semibold text-emerald-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'চ্যাটে নিন' : 'To Chat'}</span>
                    </button>
                    {typeof searchResult.latencyMs === 'number' && (
                      <span className="ml-auto text-[10px] font-mono text-emerald-400">
                        {(searchResult.latencyMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Video Results */}
              {searchResult.videos.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
                    <Play className="w-3 h-3 fill-rose-400 text-rose-400" />
                    <span>{lang === 'bn' ? 'ভিডিও ফলাফল' : 'Video Results'}</span>
                  </div>
                  <div className="space-y-1.5">
                    {searchResult.videos.map((v) => (
                      <a
                        key={v.id}
                        href={v.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 p-2 rounded-xl bg-[#161226] hover:bg-purple-950/50 border border-white/10 hover:border-rose-400/50 transition-colors"
                      >
                        <div className="relative w-20 h-12 rounded-lg overflow-hidden bg-black shrink-0">
                          <img src={v.thumbnail} alt={v.title} className="w-full h-full object-cover" />
                          {v.duration && (
                            <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[8.5px] font-bold text-white">
                              {v.duration}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold text-white line-clamp-2 leading-tight">{v.title}</div>
                          <div className="text-[9.5px] text-slate-400 truncate mt-0.5">
                            {v.channel}
                            {v.views ? ` • ${v.views}` : ''}
                          </div>
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Website Results */}
              {searchResult.sources.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1">
                    <Globe className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'ওয়েবসাইট ফলাফল' : 'Website Results'}</span>
                  </div>
                  <div className="space-y-1.5">
                    {searchResult.sources.map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block p-2.5 rounded-xl bg-[#130f24] hover:bg-purple-950/45 border border-white/10 hover:border-blue-400/50 transition-colors space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-blue-200 truncate">{s.title || s.url}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                        </div>
                        {s.snippet && (
                          <p className="text-[10px] text-slate-400 line-clamp-2 leading-snug">{s.snippet}</p>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. URL WEBPAGE READER */}
      {activeTool === 'url' && (
        <div className="space-y-3">
          <form onSubmit={handleReadUrl} className="space-y-2">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com/article"
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400"
            />
            <input
              type="text"
              value={urlQuestion}
              onChange={(e) => setUrlQuestion(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'কী জানতে চান? (ফাঁকা রাখলে সারাংশ দেবে)'
                  : 'Optional question (blank = summarize page)'
              }
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400"
            />
            <button
              type="submit"
              disabled={!urlInput.trim() || urlLoading}
              className="w-full py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {urlLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{lang === 'bn' ? 'পেজ পড়ে সারাংশ দিন' : 'Read & Summarize URL'}</span>
            </button>
          </form>

          {urlError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {urlError}
            </div>
          )}

          {urlResult && (
            <div className="p-3 rounded-2xl bg-[#130f24] border border-white/12 space-y-2 text-xs text-slate-100">
              <p className="whitespace-pre-wrap leading-relaxed break-words">{urlResult.answer}</p>
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleCopy('url', urlResult.answer)}
                  className="text-[10.5px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'url' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendTextToChat(urlResult.answer)}
                  className="text-[10.5px] font-semibold text-emerald-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'চ্যাটে নিন' : 'To Chat'}</span>
                </button>
                {typeof urlResult.latencyMs === 'number' && (
                  <span className="ml-auto text-[10px] font-mono text-emerald-400">
                    {(urlResult.latencyMs / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. TRANSLATE / SUMMARIZE / REWRITE / CODE / PROMPT WRITER */}
      {activeTool === 'writer' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-1">
            {writerModes.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setWriterMode(m.id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                    writerMode === m.id
                      ? 'bg-fuchsia-600/40 border-fuchsia-400/70 text-white'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="w-2.5 h-2.5" />
                  <span>{lang === 'bn' ? m.labelBn : m.labelEn}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#161226] border border-white/15 text-[11px] font-semibold text-white focus:outline-none focus:border-purple-400"
            >
              {TARGET_LANGS.map((l) => (
                <option key={l.id} value={l.id} className="bg-[#120e22] text-white">
                  {l.label}
                </option>
              ))}
            </select>
            {writerMode === 'rewrite' && (
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#161226] border border-white/15 text-[11px] font-semibold text-white focus:outline-none focus:border-purple-400"
              >
                {TONES.map((t) => (
                  <option key={t} value={t} className="bg-[#120e22] text-white">
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>

          <form onSubmit={handleRunWriter} className="space-y-2">
            <textarea
              rows={3}
              value={writerText}
              onChange={(e) => setWriterText(e.target.value)}
              placeholder={
                writerMode === 'code'
                  ? 'Describe code or paste snippet to fix...'
                  : writerMode === 'prompt'
                  ? 'Short idea to expand into a rich AI prompt...'
                  : lang === 'bn'
                  ? 'এখানে যেকোনো লেখা পেস্ট করুন বা লিখুন...'
                  : 'Paste or type text here...'
              }
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400 resize-none"
            />
            <button
              type="submit"
              disabled={!writerText.trim() || writerLoading}
              className="w-full py-2 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {writerLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{lang === 'bn' ? 'প্রসেস করুন (Free)' : 'Run Free Tool'}</span>
            </button>
          </form>

          {writerError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {writerError}
            </div>
          )}

          {writerResult && (
            <div className="p-3 rounded-2xl bg-[#130f24] border border-white/12 space-y-2 text-xs text-slate-100">
              <p className="whitespace-pre-wrap leading-relaxed break-words">{writerResult.result}</p>
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleCopy('writer', writerResult.result)}
                  className="text-[10.5px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'writer' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'writer' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendTextToChat(writerResult.result)}
                  className="text-[10.5px] font-semibold text-emerald-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'চ্যাটে নিন' : 'To Chat'}</span>
                </button>
                {typeof writerResult.latencyMs === 'number' && (
                  <span className="ml-auto text-[10px] font-mono text-emerald-400">
                    {(writerResult.latencyMs / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. FREE TEXT-TO-SPEECH (TTS) */}
      {activeTool === 'tts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {VOICES.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setTtsVoice(v)}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                  ttsVoice === v
                    ? 'bg-emerald-600/40 border-emerald-400/70 text-white'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          <form onSubmit={handleGenerateTts} className="space-y-2">
            <textarea
              rows={3}
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              maxLength={1500}
              placeholder={
                lang === 'bn'
                  ? 'বাংলা বা ইংরেজি লেখা দিন — ভয়েস অডিও তৈরি হবে...'
                  : 'Enter English or Bengali text to turn into speech...'
              }
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400 resize-none"
            />
            <button
              type="submit"
              disabled={!ttsText.trim() || ttsLoading}
              className="w-full py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {ttsLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{lang === 'bn' ? 'ভয়েস অডিও তৈরি করুন' : 'Generate Speech Audio'}</span>
            </button>
          </form>

          {ttsError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {ttsError}
            </div>
          )}

          {ttsAudioUrl && (
            <div className="p-3 rounded-2xl bg-[#130f24] border border-emerald-400/35 space-y-2.5">
              <audio controls src={ttsAudioUrl} className="w-full h-9" />
              <div className="flex items-center justify-between gap-2">
                <a
                  href={ttsAudioUrl}
                  download={`orio-voice-${ttsVoice.toLowerCase()}-${Date.now()}.wav`}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'WAV ডাউনলোড' : 'Download WAV'}</span>
                </a>
                {ttsLatency !== null && (
                  <span className="text-[10px] font-mono text-emerald-400">
                    {(ttsLatency / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. FREE VOICE-TO-TEXT TRANSCRIPTION */}
      {activeTool === 'transcribe' && (
        <div className="space-y-3">
          <input
            ref={audioFileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) sendAudioForTranscription(file, file.type || 'audio/mp3');
            }}
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={transcribeLoading}
              onClick={handleToggleRecording}
              className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 ${
                recording
                  ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                  : 'bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:brightness-110 text-white'
              }`}
            >
              {recording ? <Square className="w-3.5 h-3.5 fill-white" /> : <Mic className="w-3.5 h-3.5" />}
              <span>
                {recording
                  ? lang === 'bn'
                    ? 'থামান'
                    : 'Stop'
                  : lang === 'bn'
                  ? 'রেকর্ড করুন'
                  : 'Record Mic'}
              </span>
            </button>
            <button
              type="button"
              disabled={transcribeLoading || recording}
              onClick={() => audioFileRef.current?.click()}
              className="py-2.5 px-3 rounded-xl bg-white/[0.07] hover:bg-purple-600/35 border border-white/15 text-xs font-bold text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Upload className="w-3.5 h-3.5 text-purple-300" />
              <span>{lang === 'bn' ? 'অডিও আপলোড' : 'Upload Audio'}</span>
            </button>
          </div>

          {transcribeLoading && (
            <div className="px-3 py-2.5 rounded-xl bg-purple-500/12 border border-purple-400/25 text-[11px] text-purple-200 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{lang === 'bn' ? 'অডিও থেকে লেখা তৈরি হচ্ছে...' : 'Transcribing audio...'}</span>
            </div>
          )}

          {transcribeError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {transcribeError}
            </div>
          )}

          {transcript && (
            <div className="p-3 rounded-2xl bg-[#130f24] border border-white/12 space-y-2 text-xs text-slate-100">
              <p className="whitespace-pre-wrap leading-relaxed break-words">{transcript}</p>
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleCopy('transcribe', transcript)}
                  className="text-[10.5px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'transcribe' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'transcribe' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendTextToChat(transcript)}
                  className="text-[10.5px] font-semibold text-emerald-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'চ্যাটে নিন' : 'To Chat'}</span>
                </button>
                {transcribeLatency !== null && (
                  <span className="ml-auto text-[10px] font-mono text-emerald-400">
                    {(transcribeLatency / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
