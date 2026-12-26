import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Minimize2,
  Maximize2,
  Send,
  Copy,
  Check,
  Zap,
  ArrowRight,
  Globe,
  Trash2,
  Wifi,
  WifiOff,
  Square,
  Video,
  PhoneCall,
  UserCheck,
  Shield,
  Users,
  RefreshCw,
  ImagePlus,
  MessageCircle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { HelpChatMessage, Language } from '../types/orio';
import orioAiAvatar from '../assets/images/orio_ai_human_avatar_1797773978355.jpg';
import { OrioVoiceAssistantPanel } from './OrioVoiceAssistantPanel';
import {
  OrioUiAction,
  detectSpeechLanguageTag,
  isExplicitClosePageCommand,
  parseLocalOrioCommand,
  speakWithSpeechSynthesis,
  stopSpeechSynthesis,
} from '../utils/orioAiActions';

interface OrioAiHelpCenterProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  userProfileId?: string;
  userName: string;
  balance: number;
  activeSubsCount: number;
  isOnline: boolean;
  socketConnected: boolean;
  socket?: Socket | null;
  onNavigateTab: (tab: string) => void;
  onExecuteAction?: (action: OrioUiAction, rawUserText?: string) => void;
  bottomOffsetClass?: string;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

interface RichMessage extends HelpChatMessage {
  latencyMs?: number;
  isStreaming?: boolean;
  isError?: boolean;
  imageUrl?: string;
  suggestedSubMode?: 'audio' | 'video' | 'call_logs' | 'ringtone_picker';
}

interface AttachedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
}

function readAndOptimizeImage(file: File): Promise<AttachedImage> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => {
        const comma = rawUrl.indexOf(',');
        const fallbackMime =
          file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif'
            ? file.type
            : 'image/jpeg';
        resolve({
          dataUrl: rawUrl,
          base64: comma !== -1 ? rawUrl.slice(comma + 1) : '',
          mimeType: fallbackMime,
          name: file.name || 'photo.jpg',
        });
      };
      img.onload = () => {
        const maxDim = 1440;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const comma = rawUrl.indexOf(',');
          resolve({
            dataUrl: rawUrl,
            base64: comma !== -1 ? rawUrl.slice(comma + 1) : '',
            mimeType: file.type || 'image/jpeg',
            name: file.name || 'photo.jpg',
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime =
          file.type === 'image/png' && file.size < 2_500_000 ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.86);
        const comma = dataUrl.indexOf(',');
        resolve({
          dataUrl,
          base64: comma !== -1 ? dataUrl.slice(comma + 1) : '',
          mimeType: outMime,
          name: file.name || 'photo.jpg',
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

const QUICK_TOPICS: Record<
  Language,
  Array<{ label: string; prompt: string; icon: React.ComponentType<{ className?: string }> }>
> = {
  en: [
    { label: 'Video Call', prompt: 'Open Video Call', icon: Video },
    { label: 'Audio Call', prompt: 'Open Audio Call', icon: PhoneCall },
    { label: 'Call Logs', prompt: 'Open Call Logs', icon: RefreshCw },
    { label: 'Owner Info', prompt: 'Who owns OrioLiveCall?', icon: UserCheck },
    { label: 'Global Friends', prompt: 'How do I find and message Global Friends?', icon: Users },
    { label: 'Privacy Policy', prompt: 'Open Privacy Policy', icon: Shield },
  ],
  bn: [
    { label: 'ভিডিও কল', prompt: 'Video Call খোলো', icon: Video },
    { label: 'অডিও কল', prompt: 'Audio Call খোলো', icon: PhoneCall },
    { label: 'কল লগ', prompt: 'Call Logs দেখাও', icon: RefreshCw },
    { label: 'মালিক কে?', prompt: 'OrioLiveCall-এর মালিক কে?', icon: UserCheck },
    { label: 'গ্লোবাল ফ্রেন্ডস', prompt: 'Global Friends খোলো', icon: Users },
    { label: 'প্রাইভেসি', prompt: 'Privacy Policy খোলো', icon: Shield },
  ],
};

function renderInlineFormatting(text: string, isUserBubble = false): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className={`font-bold ${isUserBubble ? 'text-white' : 'text-[#0F172A] dark:text-white'}`}
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className={`px-1.5 py-0.5 mx-0.5 rounded font-mono text-[11px] border break-all ${
            isUserBubble
              ? 'bg-white/15 text-white border-white/25'
              : 'bg-purple-100 dark:bg-purple-500/15 text-purple-900 dark:text-purple-200 border-purple-300 dark:border-purple-400/25'
          }`}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderMessageBody(text: string, isUserBubble = false): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 break-words">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const isBullet = /^[-*•]\s+/.test(trimmed);
        if (isBullet) {
          return (
            <div key={i} className="flex items-start gap-2 pl-0.5">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-purple-500 dark:bg-purple-400 shrink-0" />
              <span className="flex-1 min-w-0 break-words">
                {renderInlineFormatting(trimmed.replace(/^[-*•]\s+/, ''), isUserBubble)}
              </span>
            </div>
          );
        }
        return (
          <p key={i} className="break-words">
            {renderInlineFormatting(trimmed, isUserBubble)}
          </p>
        );
      })}
    </div>
  );
}

export const OrioAiHelpCenter: React.FC<OrioAiHelpCenterProps> = ({
  lang,
  onChangeLang,
  userProfileId,
  userName,
  balance,
  activeSubsCount,
  isOnline,
  socketConnected,
  socket = null,
  onNavigateTab,
  onExecuteAction,
  bottomOffsetClass = 'bottom-20',
  showToast,
}) => {
  const liveOnline = isOnline && socketConnected;
  const statusMode: 'online' | 'connecting' | 'offline' = !isOnline
    ? 'offline'
    : socketConnected
    ? 'online'
    : 'connecting';

  const makeWelcomeMessage = useCallback(
    (): RichMessage => ({
      id: `welcome-${Date.now()}`,
      role: 'assistant',
      text:
        lang === 'bn'
          ? `হ্যালো ${userName ? `**${userName}**` : ''}! আমি **OrioAIHelp**, OrioLiveCall-এর অফিশিয়াল মাল্টি-ল্যাঙ্গুয়েজ অ্যাসিস্ট্যান্ট। আপনার Profile ID \`${userProfileId || 'ORI-USER'}\`, অডিও/ভিডিও কল, কল লগ, থিম বা যেকোনো ভাষায় প্রশ্ন করুন।`
          : `Hi ${userName ? `**${userName}**` : 'there'}! I am **OrioAIHelp**, the official assistant for OrioLiveCall. Ask or speak in any language about your Profile ID \`${userProfileId || 'ORI-USER'}\`, Audio/Video Calls, Call Logs, Ringtone Picker, or settings.`,
      timestamp: new Date().toISOString(),
    }),
    [lang, userName, userProfileId]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'voice'>('chat');
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [messages, setMessages] = useState<RichMessage[]>(() => [makeWelcomeMessage()]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dictationRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  useEffect(() => {
    const handleOpenRequest = () => {
      setActiveTab('chat');
      setIsOpen(true);
    };
    window.addEventListener('open-orio-ai-help', handleOpenRequest);
    return () => window.removeEventListener('open-orio-ai-help', handleOpenRequest);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    window.setTimeout(() => inputRef.current?.focus(), 120);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      try {
        dictationRef.current?.stop();
      } catch {}
    };
  }, []);

  const executeUiAction = useCallback(
    (action: OrioUiAction, rawUserText?: string) => {
      if (action.type === 'close_page' && !isExplicitClosePageCommand(rawUserText || '')) {
        return;
      }
      if (onExecuteAction) {
        onExecuteAction(action, rawUserText);
      } else if (action.type === 'navigate') {
        onNavigateTab(action.tab);
      }
    },
    [onExecuteAction, onNavigateTab]
  );

  const handleCopyId = async () => {
    if (!userProfileId) return;
    try {
      await navigator.clipboard.writeText(userProfileId);
      setCopiedId(true);
      showToast(`Copied Profile ID: ${userProfileId}`, 'success');
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      showToast(`Profile ID: ${userProfileId}`, 'info');
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      window.setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {}
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  };

  const handleClearChat = () => {
    handleStopStream();
    stopSpeechSynthesis();
    setMessages([makeWelcomeMessage()]);
  };

  const handleImageFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const optimized = await readAndOptimizeImage(file);
      setAttachedImage(optimized);
      inputRef.current?.focus();
    } catch (err: any) {
      showToast(err?.message || 'Could not attach image.', 'error');
    }
  };

  const askHelpCenter = async (questionText: string, explicitImage?: AttachedImage | null) => {
    const imgToSend = explicitImage !== undefined ? explicitImage : attachedImage;
    const trimmed = questionText.trim();
    if ((!trimmed && !imgToSend) || loading) return;

    if (!imgToSend) {
      const cmd = parseLocalOrioCommand(trimmed, lang);
      if (cmd?.closeHelpDrawerOnly) {
        setInput('');
        setIsOpen(false);
        return;
      }
      if (cmd?.action) {
        const userBubble: RichMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: trimmed,
          timestamp: new Date().toISOString(),
        };
        const replyText = cmd.instantReply || 'Done!';
        const aiBubble: RichMessage = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: replyText,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, userBubble, aiBubble]);
        setInput('');
        executeUiAction(cmd.action, trimmed);
        if (autoSpeakReplies) {
          speakWithSpeechSynthesis(replyText, detectSpeechLanguageTag(replyText, lang));
        }
        if (cmd.action.type === 'navigate') {
          window.setTimeout(() => setIsOpen(false), 160);
        }
        return;
      }
      if (cmd?.instantReply) {
        const userBubble: RichMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: trimmed,
          timestamp: new Date().toISOString(),
        };
        const aiBubble: RichMessage = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: cmd.instantReply,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, userBubble, aiBubble]);
        setInput('');
        if (autoSpeakReplies) {
          speakWithSpeechSynthesis(cmd.instantReply, detectSpeechLanguageTag(cmd.instantReply, lang));
        }
        return;
      }
    }

    const displayText =
      trimmed ||
      (lang === 'bn' ? 'এই ছবিটি বিশ্লেষণ করুন।' : 'Analyze this photo.');

    if (!isOnline) {
      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: 'user',
          text: displayText,
          imageUrl: imgToSend?.dataUrl,
          timestamp: new Date().toISOString(),
        },
        {
          id: `off-${Date.now() + 1}`,
          role: 'assistant',
          text:
            lang === 'bn'
              ? 'আপনি এখন **Offline** আছেন। ইন্টারনেট সংযোগ চালু হলেই OrioAIHelp উত্তর দেবে।'
              : 'You are currently **Offline**. Please reconnect to the internet to ask OrioAIHelp.',
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
      setInput('');
      setAttachedImage(null);
      return;
    }

    const userMsg: RichMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: displayText,
      imageUrl: imgToSend?.dataUrl,
      timestamp: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholderMsg: RichMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      timestamp: new Date().toISOString(),
      isStreaming: true,
    };

    const historySnapshot = [...messages, userMsg].slice(-4).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 280),
    }));

    setMessages((prev) => [...prev, userMsg, placeholderMsg]);
    setInput('');
    setAttachedImage(null);
    setLoading(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let stallTimer: number | null = null;
    const resetStallWatchdog = () => {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => {
        controller.abort();
      }, 12000);
    };
    resetStallWatchdog();

    try {
      const res = await fetch('/api/gemini/help-center/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          question: trimmed,
          language: lang,
          history: historySnapshot,
          image: imgToSend
            ? { data: imgToSend.base64, mimeType: imgToSend.mimeType }
            : undefined,
          userContext: {
            profileId: userProfileId || 'ORI-USER',
            name: userName,
            balance,
            activeSubsCount,
          },
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'OrioAIHelp could not respond right now.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let suggestedTab: string | undefined;
      let suggestedSubMode: RichMessage['suggestedSubMode'];
      let suggestedLabel: string | undefined;
      let latencyMs: number | undefined;
      let autoNavigated = false;

      while (true) {
        resetStallWatchdog();
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim());
            if (payload.type === 'meta') {
              suggestedTab = payload.suggestedTab;
              suggestedSubMode = payload.suggestedSubMode;
              suggestedLabel = payload.suggestedLabel;
              if (
                suggestedTab &&
                !autoNavigated &&
                /(open|go to|show|take me to|navigate|switch to|start|খোলো|খুলে দাও|যাও|দেখাও|নিয়ে যাও|ওপেন করো)/i.test(
                  trimmed
                )
              ) {
                autoNavigated = true;
                executeUiAction(
                  {
                    type: 'navigate',
                    tab: suggestedTab,
                    subMode: suggestedSubMode,
                    label: suggestedLabel,
                  },
                  trimmed
                );
                setIsOpen(false);
                showToast(
                  lang === 'bn'
                    ? `খোলা হয়েছে: ${suggestedLabel || suggestedTab}`
                    : `Opened: ${suggestedLabel || suggestedTab}`,
                  'success'
                );
              }
            } else if (payload.type === 'delta' && payload.text) {
              accumulated += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        text: accumulated,
                        suggestedTab,
                        suggestedSubMode,
                        suggestedLabel,
                        isStreaming: true,
                      }
                    : m
                )
              );
            } else if (payload.type === 'done') {
              latencyMs = payload.latencyMs;
            } else if (payload.type === 'error') {
              throw new Error(payload.error || 'Stream interrupted.');
            }
          } catch (parseErr: any) {
            if (parseErr?.message && parseErr.message !== 'Unexpected end of JSON input') {
              if (!accumulated) throw parseErr;
            }
          }
        }
      }
      if (stallTimer !== null) window.clearTimeout(stallTimer);

      const finalText =
        accumulated.trim() ||
        (lang === 'bn'
          ? 'দুঃখিত, কোনো উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।'
          : 'No response received. Please try asking again.');

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: finalText,
                suggestedTab,
                suggestedSubMode,
                suggestedLabel,
                latencyMs,
                isStreaming: false,
              }
            : m
        )
      );

      if (autoSpeakReplies && accumulated.trim()) {
        speakWithSpeechSynthesis(finalText, detectSpeechLanguageTag(finalText, lang));
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text:
                  err?.message ||
                  (lang === 'bn'
                    ? 'নেটওয়ার্ক বা AI সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।'
                    : 'Unable to reach OrioAIHelp right now. Please try again.'),
                isStreaming: false,
                isError: true,
              }
            : m
        )
      );
    } finally {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  };

  const handleToggleChatDictation = () => {
    if (isDictating) {
      try {
        dictationRef.current?.stop();
      } catch {}
      dictationRef.current = null;
      setIsDictating(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: any;
      webkitSpeechRecognition?: any;
    };
    const RecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setActiveTab('voice');
      showToast(
        lang === 'bn'
          ? 'ভয়েস ট্যাবে গিয়ে কথা বলুন বা লিখুন।'
          : 'Switched to Voice Mode (or type below).',
        'info'
      );
      return;
    }

    try {
      const rec = new RecognitionCtor();
      rec.lang =
        lang === 'bn'
          ? 'bn-BD'
          : typeof navigator !== 'undefined' && navigator.language
          ? navigator.language
          : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: any) => {
        const transcript = String(ev?.results?.[0]?.[0]?.transcript || '').trim();
        setIsDictating(false);
        dictationRef.current = null;
        if (transcript) {
          setInput(transcript);
          void askHelpCenter(transcript);
        }
      };
      rec.onerror = () => {
        setIsDictating(false);
        dictationRef.current = null;
      };
      rec.onend = () => {
        setIsDictating(false);
        dictationRef.current = null;
      };
      dictationRef.current = rec;
      setIsDictating(true);
      rec.start();
    } catch {
      setIsDictating(false);
      setActiveTab('voice');
    }
  };

  const statusColorDot =
    statusMode === 'online'
      ? 'bg-emerald-400'
      : statusMode === 'connecting'
      ? 'bg-amber-400'
      : 'bg-rose-500';

  const statusText =
    statusMode === 'online'
      ? lang === 'bn'
        ? 'অনলাইন · সব ভাষা সাপোর্ট'
        : 'Online · Multilingual AI'
      : statusMode === 'connecting'
      ? lang === 'bn'
        ? 'সংযোগ হচ্ছে...'
        : 'Connecting...'
      : lang === 'bn'
      ? 'অফলাইন'
      : 'Offline';

  if (!isOpen) {
    return (
      <div className={`fixed right-2.5 ${bottomOffsetClass} z-[65]`}>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open OrioAIHelp Assistant"
          className="group relative flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-white dark:bg-[#0e0b1d]/95 hover:bg-slate-50 dark:hover:bg-[#16112d] backdrop-blur-xl border border-[#CBD5E1] dark:border-purple-400/45 hover:border-purple-500 dark:hover:border-purple-300 text-[#0F172A] dark:text-white shadow-[0_12px_36px_rgba(15,23,42,0.18)] dark:shadow-[0_12px_36px_rgba(88,28,135,0.45)] transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
        >
          <div className="relative w-9 h-9 rounded-full p-[2px] bg-gradient-to-br from-purple-500 via-fuchsia-500 to-indigo-500 shadow-lg shrink-0">
            <img
              src={orioAiAvatar}
              alt="OrioAIHelp Assistant"
              className="w-full h-full rounded-full object-cover object-top"
            />
            <span
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#0e0b1d] ${statusColorDot} ${
                statusMode === 'online' ? 'animate-pulse' : ''
              }`}
            />
          </div>
          <div className="text-left leading-snug pr-0.5">
            <div className="text-[11px] font-extrabold tracking-tight flex items-center gap-1 whitespace-nowrap">
              <span>OrioAIHelp</span>
              <Zap className="w-2.5 h-2.5 text-amber-500 dark:text-amber-300 fill-amber-500 dark:fill-amber-300 shrink-0" />
            </div>
            <div
              className={`text-[9.5px] font-semibold flex items-center gap-1 whitespace-nowrap ${
                statusMode === 'online'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : statusMode === 'connecting'
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              <span>
                {statusMode === 'online'
                  ? lang === 'bn'
                    ? 'অনলাইন'
                    : 'Online'
                  : statusMode === 'connecting'
                  ? lang === 'bn'
                    ? 'সংযোগ হচ্ছে'
                    : 'Connecting'
                  : lang === 'bn'
                  ? 'অফলাইন'
                  : 'Offline'}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-purple-700 dark:text-purple-200/90">
                {lang === 'bn' ? 'ভয়েস' : 'Voice'}
              </span>
            </div>
          </div>
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Fullscreen click-outside backdrop so clicking outside only dismisses the assistant drawer */}
      <div
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
        className="fixed inset-0 z-[64] bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150"
      />

      <div
        role="dialog"
        aria-label="OrioAIHelp Assistant"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDraggingFile) setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDraggingFile(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const dropped = e.dataTransfer?.files?.[0];
          if (dropped) handleImageFile(dropped);
        }}
        className={`fixed right-2.5 bottom-3 z-[65] flex flex-col rounded-[26px] bg-white dark:bg-[#060814]/94 backdrop-blur-2xl border text-[#0F172A] dark:text-white ${
          isDraggingFile
            ? 'border-violet-500 ring-2 ring-violet-500/40'
            : 'border-[#CBD5E1] dark:border-white/[0.11]'
        } shadow-[0_30px_90px_-15px_rgba(15,23,42,0.35)] dark:shadow-[0_30px_90px_-15px_rgba(0,0,0,0.92),0_0_50px_-18px_rgba(124,58,237,0.35)] overflow-hidden transition-all duration-200 ${
          isExpanded
            ? 'w-[min(430px,calc(100vw-1.25rem))] h-[min(80dvh,640px)] max-h-[calc(100dvh-1.5rem)]'
            : 'w-[min(392px,calc(100vw-1.25rem))] h-[min(72dvh,556px)] max-h-[calc(100dvh-1.5rem)]'
        }`}
      >
        {/* Header with untouched OrioAIHelp Avatar */}
        <div className="px-4 py-3 bg-[#F8FAFC] dark:bg-gradient-to-r dark:from-[#130f29]/95 dark:via-[#0b0d1f]/95 dark:to-[#070914]/95 border-b border-[#CBD5E1] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="relative w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-purple-500 via-fuchsia-500 to-indigo-500 shadow-lg shrink-0">
              <img
                src={orioAiAvatar}
                alt="OrioAIHelp Official Assistant"
                className="w-full h-full rounded-full object-cover object-top"
              />
              <span
                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white dark:border-[#150d2b] ${statusColorDot} ${
                  statusMode === 'online' ? 'animate-pulse' : ''
                }`}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-[#0F172A] dark:text-white leading-snug flex flex-wrap items-center gap-1.5">
                <span>OrioAIHelp</span>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/35 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wide shrink-0">
                  <Zap className="w-2.5 h-2.5 fill-amber-600 dark:fill-amber-300" />
                  Voice + AI
                </span>
              </div>
              <div
                className={`text-[11px] font-semibold flex items-center gap-1.5 mt-0.5 ${
                  statusMode === 'online'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : statusMode === 'connecting'
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {statusMode === 'offline' ? (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="leading-snug">{statusText}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !autoSpeakReplies;
                setAutoSpeakReplies(next);
                if (!next) stopSpeechSynthesis();
              }}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                autoSpeakReplies
                  ? 'bg-emerald-100 dark:bg-emerald-500/20 border-emerald-400 dark:border-emerald-400/40 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-white/8 border-[#CBD5E1] dark:border-white/10 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/15'
              }`}
              title={autoSpeakReplies ? 'Auto-speak replies: ON' : 'Auto-speak replies: OFF'}
            >
              {autoSpeakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onChangeLang(lang === 'en' ? 'bn' : 'en')}
              className="px-2 py-1.5 rounded-lg bg-white dark:bg-white/8 hover:bg-slate-100 dark:hover:bg-white/15 border border-[#CBD5E1] dark:border-white/10 text-[10.5px] font-bold text-purple-800 dark:text-purple-200 flex items-center gap-1 transition-colors cursor-pointer"
              title="Switch language"
            >
              <Globe className="w-3 h-3 text-purple-600 dark:text-purple-300" />
              <span>{lang === 'en' ? 'বাংলা' : 'EN'}</span>
            </button>
            <button
              type="button"
              onClick={handleClearChat}
              className="p-1.5 rounded-lg bg-white dark:bg-white/8 hover:bg-slate-100 dark:hover:bg-white/15 border border-[#CBD5E1] dark:border-transparent text-[#334155] dark:text-slate-300 transition-colors cursor-pointer"
              title="Clear chat"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1.5 rounded-lg bg-white dark:bg-white/8 hover:bg-slate-100 dark:hover:bg-white/15 border border-[#CBD5E1] dark:border-transparent text-[#334155] dark:text-slate-300 transition-colors cursor-pointer hidden sm:flex"
              title={isExpanded ? 'Compact view' : 'Expand window'}
            >
              {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1.5 rounded-lg bg-white dark:bg-white/8 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-[#CBD5E1] dark:border-transparent text-[#334155] dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-200 transition-colors cursor-pointer"
              title="Hide OrioAIHelp drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Offline / Reconnecting Strip */}
        {!liveOnline && (
          <div
            className={`px-4 py-2 border-b text-[11px] font-semibold flex items-center gap-2 shrink-0 ${
              statusMode === 'offline'
                ? 'bg-rose-50 dark:bg-rose-950/75 border-rose-300 dark:border-rose-500/35 text-rose-900 dark:text-rose-100'
                : 'bg-amber-50 dark:bg-amber-950/65 border-amber-300 dark:border-amber-500/35 text-amber-900 dark:text-amber-100'
            }`}
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span className="leading-snug">
              {statusMode === 'offline'
                ? lang === 'bn'
                  ? 'আপনি অফলাইনে আছেন — সংযোগ ফিরলে AI চ্যাট চালু হবে।'
                  : 'Offline — reconnect internet for full AI chat.'
                : lang === 'bn'
                ? 'লাইভ সার্ভারের সাথে সংযোগ হচ্ছে...'
                : 'Connecting to live server...'}
            </span>
          </div>
        )}

        {/* Mode Switcher: Chat | Voice */}
        <div className="px-2.5 py-2 bg-[#F8FAFC] dark:bg-[#070914]/90 border-b border-[#CBD5E1] dark:border-white/[0.07] shrink-0">
          <div className="p-1 rounded-2xl bg-white dark:bg-white/[0.04] border border-[#CBD5E1] dark:border-white/[0.06] grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'chat'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'চ্যাট' : 'Chat'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('voice')}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'voice'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Mic className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'মাল্টি-ভয়েস' : 'Voice Mode'}</span>
            </button>
          </div>
        </div>

        {/* Account Profile ID Bar */}
        {activeTab === 'chat' && userProfileId && (
          <div className="px-4 py-2 bg-white dark:bg-white/[0.03] border-b border-[#CBD5E1] dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex items-center gap-2 text-[#334155] dark:text-slate-300 min-w-0">
              <span className="shrink-0">
                {lang === 'bn' ? 'প্রোফাইল আইডি:' : 'Profile ID:'}
              </span>
              <span className="font-mono font-bold text-purple-900 dark:text-purple-200 bg-purple-100 dark:bg-purple-500/15 px-2 py-0.5 rounded border border-purple-300 dark:border-purple-400/25 break-all">
                {userProfileId}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyId}
              className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] dark:bg-white/8 hover:bg-purple-600 hover:text-white border border-[#CBD5E1] dark:border-white/10 text-[#0F172A] dark:text-slate-100 text-[10.5px] font-bold flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
            >
              {copiedId ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedId ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}

        {activeTab === 'voice' ? (
          <OrioVoiceAssistantPanel
            lang={lang}
            socket={socket}
            isOnline={isOnline}
            socketConnected={socketConnected}
            userName={userName}
            userProfileId={userProfileId}
            onNavigateTab={onNavigateTab}
            onExecuteAction={executeUiAction}
            onSwitchHelpPanel={(panel) => setActiveTab(panel === 'voice' ? 'voice' : 'chat')}
            onAutoClosePanel={() => setIsOpen(false)}
            showToast={showToast}
          />
        ) : (
          <>
            {/* Messages Feed */}
            <div
              ref={scrollRef}
              className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-[#F8FAFC] dark:bg-gradient-to-b dark:from-[#050712] dark:to-[#090b1a]"
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`flex items-end gap-2 max-w-[94%] ${
                      m.role === 'user' ? 'flex-row-reverse' : 'flex-row'
                    }`}
                  >
                    {m.role === 'assistant' && (
                      <img
                        src={orioAiAvatar}
                        alt="OrioAIHelp"
                        className="w-7 h-7 rounded-full object-cover object-top border border-purple-400/50 shadow shrink-0 mb-0.5"
                      />
                    )}

                    <div
                      className={`min-w-0 px-3.5 py-2.5 rounded-2xl text-[12.5px] leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white rounded-br-sm shadow-[0_8px_22px_-8px_rgba(99,102,241,0.55)]'
                          : m.isError
                          ? 'bg-rose-50 dark:bg-rose-950/55 border border-rose-300 dark:border-rose-500/35 text-rose-900 dark:text-rose-100 rounded-bl-sm'
                          : 'bg-white dark:bg-white/[0.05] border border-[#CBD5E1] dark:border-white/[0.09] text-[#0F172A] dark:text-slate-100 rounded-bl-sm shadow-xs'
                      }`}
                    >
                      {m.imageUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewImageUrl(m.imageUrl!)}
                          className="block mb-2 rounded-xl overflow-hidden border border-[#CBD5E1] dark:border-white/20 hover:opacity-95 transition-opacity cursor-zoom-in"
                          title="Click to zoom"
                        >
                          <img
                            src={m.imageUrl}
                            alt="Uploaded photo"
                            className="max-h-48 w-auto object-cover rounded-xl"
                          />
                        </button>
                      )}
                      {m.text ? (
                        renderMessageBody(m.text, m.role === 'user')
                      ) : m.isStreaming ? (
                        <div className="flex items-center gap-1.5 py-1 text-purple-600 dark:text-purple-300 text-xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:-0.2s]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:-0.1s]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce" />
                        </div>
                      ) : null}

                      {m.isStreaming && m.text && (
                        <span className="inline-block w-1.5 h-3.5 ml-1 bg-purple-500 animate-pulse align-middle rounded-xs" />
                      )}
                    </div>
                  </div>

                  {/* Meta row for assistant messages */}
                  {m.role === 'assistant' && !m.isStreaming && m.text && (
                    <div className="mt-1.5 pl-9 flex flex-wrap items-center gap-2">
                      {m.suggestedTab && m.suggestedLabel && (
                        <button
                          type="button"
                          onClick={() => {
                            executeUiAction({
                              type: 'navigate',
                              tab: m.suggestedTab!,
                              subMode: m.suggestedSubMode,
                              label: m.suggestedLabel,
                            });
                            setIsOpen(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-purple-100 dark:bg-purple-500/20 hover:bg-purple-600 border border-purple-300 dark:border-purple-400/35 text-[10.5px] font-bold text-purple-900 dark:text-purple-200 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <span>{m.suggestedLabel}</span>
                          <ArrowRight className="w-3 h-3 shrink-0" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          speakWithSpeechSynthesis(m.text, detectSpeechLanguageTag(m.text, lang))
                        }
                        className="text-[10.5px] text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                        title="Listen aloud"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>{lang === 'bn' ? 'শুনুন' : 'Speak'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(m.id, m.text)}
                        className="text-[10.5px] text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                        title="Copy reply"
                      >
                        {copiedMsgId === m.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedMsgId === m.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      {typeof m.latencyMs === 'number' && (
                        <span className="text-[10.5px] font-mono text-emerald-700 dark:text-emerald-400/90">
                          {(m.latencyMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Quick Starter Actions */}
            <div className="px-3 py-2 border-t border-[#CBD5E1] dark:border-white/[0.07] bg-white dark:bg-[#070914]/90 flex flex-wrap gap-1.5 max-h-24 overflow-y-auto shrink-0">
              {QUICK_TOPICS[lang].map((topic) => {
                const Icon = topic.icon;
                return (
                  <button
                    type="button"
                    key={topic.label}
                    disabled={loading}
                    onClick={() => askHelpCenter(topic.prompt)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-white/[0.05] hover:bg-purple-100 dark:hover:bg-purple-600/35 border border-[#CBD5E1] dark:border-white/10 hover:border-purple-400 text-[10.5px] font-semibold text-[#0F172A] dark:text-slate-200 transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    <Icon className="w-3 h-3 text-purple-600 dark:text-purple-300 shrink-0" />
                    <span>{topic.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Attached Photo Preview Strip */}
            {attachedImage && (
              <div className="px-3.5 py-2 bg-[#F8FAFC] dark:bg-[#120e22] border-t border-[#CBD5E1] dark:border-white/10 flex items-center gap-3 shrink-0">
                <img
                  src={attachedImage.dataUrl}
                  alt={attachedImage.name}
                  className="w-12 h-12 rounded-xl object-cover border border-purple-400/50 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-[#0F172A] dark:text-white truncate">
                    {attachedImage.name}
                  </p>
                  <p className="text-[10px] text-[#334155] dark:text-purple-200/80">
                    {lang === 'bn'
                      ? 'ছবি প্রস্তুত — প্রশ্ন লিখুন বা সরাসরি পাঠান'
                      : 'Photo ready — ask anything or send directly'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="p-1.5 rounded-lg bg-slate-200 dark:bg-white/10 hover:bg-rose-500/30 text-[#0F172A] dark:text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                  title="Remove photo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Input Composer with Voice Dictation & Photo Upload */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askHelpCenter(input);
              }}
              className="p-2.5 bg-white dark:bg-[#050712]/95 border-t border-[#CBD5E1] dark:border-white/[0.08] flex items-center gap-1.5 shrink-0"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  handleImageFile(f);
                }}
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                className="w-9 h-9 rounded-xl bg-[#F8FAFC] dark:bg-white/[0.07] hover:bg-purple-100 dark:hover:bg-purple-600/35 border border-[#CBD5E1] dark:border-white/15 text-purple-700 dark:text-purple-200 flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
                title={lang === 'bn' ? 'ছবি আপলোড করুন' : 'Upload photo'}
              >
                <ImagePlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleToggleChatDictation}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 cursor-pointer ${
                  isDictating
                    ? 'bg-emerald-600 border-emerald-500 text-white animate-pulse'
                    : 'bg-emerald-50 dark:bg-emerald-600/25 hover:bg-emerald-100 dark:hover:bg-emerald-500/45 border-emerald-400 dark:border-emerald-400/40 text-emerald-800 dark:text-emerald-200'
                }`}
                title={lang === 'bn' ? 'ভয়েসে বলুন' : 'Speak a command or question'}
              >
                {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  for (const item of Array.from(items)) {
                    if (item.type.startsWith('image/')) {
                      const file = item.getAsFile();
                      if (file) {
                        e.preventDefault();
                        handleImageFile(file);
                        break;
                      }
                    }
                  }
                }}
                placeholder={
                  !isOnline
                    ? lang === 'bn'
                      ? 'অফলাইন — ইন্টারনেট চেক করুন...'
                      : 'Offline — reconnect to chat...'
                    : isDictating
                    ? lang === 'bn'
                      ? 'শুনছি... কথা বলুন'
                      : 'Listening... speak now'
                    : lang === 'bn'
                    ? 'যেকোনো ভাষায় লিখুন বা বলুন...'
                    : 'Ask or command in any language...'
                }
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-white/[0.07] border border-[#CBD5E1] dark:border-white/15 text-xs text-[#0F172A] dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-purple-500 transition-colors"
              />
              {loading ? (
                <button
                  type="button"
                  onClick={handleStopStream}
                  className="w-10 h-10 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  title="Stop generating"
                >
                  <Square className="w-3.5 h-3.5 fill-white" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && !attachedImage}
                  className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-fuchsia-600 hover:brightness-110 text-white flex items-center justify-center disabled:opacity-35 transition-all shrink-0 cursor-pointer"
                  title="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>
          </>
        )}
      </div>

      {/* Fullscreen Photo Zoom Lightbox */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-[130] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 cursor-zoom-out"
        >
          <img
            src={previewImageUrl}
            alt="Full preview"
            className="max-w-full max-h-[90vh] rounded-2xl border border-white/20 shadow-2xl"
          />
        </div>
      )}
    </>
  );
};
