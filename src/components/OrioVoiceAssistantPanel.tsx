import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
  Send,
  ExternalLink,
  Compass,
  Search,
  Sparkles,
  RefreshCw,
  Languages,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { Language } from '../types/orio';
import orioAiAvatar from '../assets/images/orio_ai_human_avatar_1797773978355.jpg';
import {
  OrioUiAction,
  VOICE_LANGUAGE_OPTIONS,
  detectSpeechLanguageTag,
  isExplicitClosePageCommand,
  parseLocalOrioCommand,
  speakWithSpeechSynthesis,
  stopSpeechSynthesis,
} from '../utils/orioAiActions';

interface OrioVoiceAssistantPanelProps {
  lang: Language;
  socket: Socket | null;
  isOnline: boolean;
  socketConnected: boolean;
  userName: string;
  userProfileId?: string;
  onNavigateTab: (tab: string) => void;
  onExecuteAction?: (action: OrioUiAction, rawUserText?: string) => void;
  onSwitchHelpPanel: (panel: 'chat' | 'studio' | 'tools' | 'voice') => void;
  onAutoClosePanel?: () => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'searching' | 'error';
type VoiceEngineMode = 'speech' | 'live';

interface VoiceEventItem {
  id: string;
  kind: 'user' | 'ai' | 'action' | 'search';
  text: string;
  sources?: Array<{ url: string; title?: string }>;
  videos?: Array<{
    id: string;
    title: string;
    channel: string;
    duration?: string;
    thumbnail: string;
    url: string;
  }>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const VOICES = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'] as const;

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function floatTo16BitPCMBase64(input: Float32Array): string {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];
  const step = 0x4000;
  for (let i = 0; i < bytes.byteLength; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.byteLength))));
  }
  return window.btoa(chunks.join(''));
}

function downsampleTo16k(input: Float32Array, fromRate: number): Float32Array {
  if (fromRate === 16000 || fromRate <= 0) return input;
  const ratio = fromRate / 16000;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    out[i] = input[idx];
  }
  return out;
}

function base64PCMToFloat32(base64: string): Float32Array {
  try {
    const binary = window.atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    const samples = Math.floor(bytes.byteLength / 2);
    const float32 = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }
    return float32;
  } catch {
    return new Float32Array(0);
  }
}

export const OrioVoiceAssistantPanel: React.FC<OrioVoiceAssistantPanelProps> = ({
  lang,
  socket,
  isOnline,
  socketConnected,
  userName,
  userProfileId,
  onNavigateTab,
  onExecuteAction,
  onSwitchHelpPanel,
  onAutoClosePanel,
  showToast,
}) => {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>(() =>
    getSpeechRecognitionCtor() ? 'speech' : 'live'
  );
  const [voiceLang, setVoiceLang] = useState<string>('auto');
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(true);
  const [voiceName, setVoiceName] = useState<string>('Kore');
  const [micMuted, setMicMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [commandText, setCommandText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [events, setEvents] = useState<VoiceEventItem[]>([]);

  const isActiveRef = useRef(false);
  const micMutedRef = useRef(false);
  const ttsEnabledRef = useRef(true);
  const engineModeRef = useRef<VoiceEngineMode>(engineMode);
  const voiceLangRef = useRef<string>(voiceLang);
  const lastUserTextRef = useRef<string>('');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const pendingCommandRef = useRef<string>('');
  const eventsRef = useRef<VoiceEventItem[]>(events);

  micMutedRef.current = micMuted;
  ttsEnabledRef.current = ttsEnabled;
  engineModeRef.current = engineMode;
  voiceLangRef.current = voiceLang;
  eventsRef.current = events;

  const speechSupported = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [events, interimText]);

  const dispatchAction = useCallback(
    (action: OrioUiAction, rawUserText?: string) => {
      if (action.type === 'close_page') {
        const effectiveText = rawUserText ?? lastUserTextRef.current;
        if (!isExplicitClosePageCommand(effectiveText)) {
          return;
        }
      }
      if (onExecuteAction) {
        onExecuteAction(action, rawUserText);
      } else if (action.type === 'navigate') {
        onNavigateTab(action.tab);
      }
    },
    [onExecuteAction, onNavigateTab]
  );

  const speakReply = useCallback(
    (text: string, hintText?: string) => {
      if (!ttsEnabledRef.current) return;
      const explicitLang = voiceLangRef.current;
      const tag =
        explicitLang !== 'auto'
          ? explicitLang
          : detectSpeechLanguageTag(text || hintText || '', lang);
      speakWithSpeechSynthesis(text, tag);
    },
    [lang]
  );

  const clearPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {}
    }
    activeSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const stopSpeechRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    setInterimText('');
  }, []);

  const stopVoiceSession = useCallback(
    (emitStop = true) => {
      isActiveRef.current = false;
      if (speakingTimerRef.current) {
        window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      stopSpeechRecognition();
      stopSpeechSynthesis();
      clearPlaybackQueue();
      if (processorRef.current) {
        try {
          processorRef.current.disconnect();
        } catch {}
        processorRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (inputAudioCtxRef.current) {
        inputAudioCtxRef.current.close().catch(() => {});
        inputAudioCtxRef.current = null;
      }
      if (outputAudioCtxRef.current) {
        outputAudioCtxRef.current.close().catch(() => {});
        outputAudioCtxRef.current = null;
      }
      if (emitStop && socket) {
        socket.emit('help-voice-stop');
      }
      setMicMuted(false);
      setStatus('idle');
    },
    [clearPlaybackQueue, socket, stopSpeechRecognition]
  );

  useEffect(() => {
    return () => {
      stopVoiceSession(true);
    };
  }, [stopVoiceSession]);

  const appendTranscript = useCallback((role: 'user' | 'ai', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (role === 'user') {
      lastUserTextRef.current = clean;
    }
    setEvents((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.kind === role && last.text.length < 400 && role === 'ai') {
        const joined = `${last.text}${last.text.endsWith(' ') || clean.startsWith(' ') ? '' : ' '}${clean}`.trim();
        return [...prev.slice(0, -1), { ...last, text: joined }];
      }
      return [
        ...prev.slice(-24),
        {
          id: `ve-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: role,
          text: clean,
        },
      ];
    });
  }, []);

  const processSpeechTextTurn = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;
      lastUserTextRef.current = clean;

      setEvents((prev) => [
        ...prev.slice(-24),
        { id: `u-${Date.now()}`, kind: 'user', text: clean },
      ]);

      const localCmd = parseLocalOrioCommand(clean, lang);
      if (localCmd?.closeHelpDrawerOnly) {
        onAutoClosePanel?.();
        return;
      }

      if (localCmd?.action) {
        dispatchAction(localCmd.action, clean);
        const msg =
          localCmd.instantReply ||
          (lang === 'bn' ? 'অ্যাকশন সম্পন্ন হয়েছে।' : 'Action completed.');
        setEvents((prev) => [
          ...prev.slice(-24),
          {
            id: `act-${Date.now()}`,
            kind: 'action',
            text: msg.replace(/\*\*/g, ''),
          },
        ]);
        speakReply(msg, clean);
        if (localCmd.action.type === 'navigate' && onAutoClosePanel) {
          window.setTimeout(() => onAutoClosePanel(), 250);
        }
        return;
      }

      if (localCmd?.instantReply) {
        const reply = localCmd.instantReply;
        setEvents((prev) => [
          ...prev.slice(-24),
          { id: `ai-${Date.now()}`, kind: 'ai', text: reply.replace(/\*\*/g, '') },
        ]);
        setStatus('speaking');
        speakReply(reply, clean);
        window.setTimeout(() => {
          setStatus((s) => (s === 'speaking' ? (isActiveRef.current ? 'listening' : 'idle') : s));
        }, 1200);
        return;
      }

      if (!isOnline) {
        const offlineReply =
          lang === 'bn'
            ? 'আমি OrioAIHelp। আপনি এখন অফলাইনে আছেন—ইন্টারনেট চালু হলে সব ভাষায় উত্তর দিতে পারব। তবে আপনি মালিক কে জানতে চাইলে: OrioLiveCall-এর মালিক হলেন princemahid।'
            : 'I am OrioAIHelp. You are currently offline, so full AI replies need internet—though UI navigation still works locally.';
        setEvents((prev) => [
          ...prev.slice(-24),
          { id: `ai-off-${Date.now()}`, kind: 'ai', text: offlineReply },
        ]);
        speakReply(offlineReply, clean);
        return;
      }

      setStatus('searching');
      try {
        const history = eventsRef.current
          .filter((e) => e.kind === 'user' || e.kind === 'ai')
          .slice(-6)
          .map((e) => ({
            role: e.kind === 'user' ? ('user' as const) : ('assistant' as const),
            text: e.text,
          }));

        const res = await fetch('/api/gemini/help-center', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: clean,
            language: lang,
            history,
            userContext: {
              profileId: userProfileId || 'ORI-USER',
              name: userName,
            },
          }),
        });
        const data = await res.json().catch(() => ({}));
        const answer =
          String(data?.answer || '').trim() ||
          (lang === 'bn'
            ? 'দুঃখিত, এই মুহূর্তে উত্তর পাওয়া যায়নি। আবার বলুন।'
            : 'Sorry, I could not get a reply right now. Please try again.');

        setEvents((prev) => [
          ...prev.slice(-24),
          { id: `ai-${Date.now()}`, kind: 'ai', text: answer.replace(/\*\*/g, '') },
        ]);

        if (
          data?.suggestedTab &&
          /(open|go to|show|take me to|navigate|switch to|start|খোলো|যাও|দেখাও|ওপেন)/i.test(clean)
        ) {
          dispatchAction(
            {
              type: 'navigate',
              tab: String(data.suggestedTab),
              subMode: data.suggestedSubMode,
              label: data.suggestedLabel,
            },
            clean
          );
        }

        setStatus('speaking');
        speakReply(answer, clean);
        window.setTimeout(() => {
          setStatus((s) => (s === 'speaking' ? (isActiveRef.current ? 'listening' : 'idle') : s));
        }, Math.min(4500, Math.max(1200, answer.length * 45)));
      } catch {
        setStatus(isActiveRef.current ? 'listening' : 'idle');
      }
    },
    [dispatchAction, isOnline, lang, onAutoClosePanel, speakReply, userName, userProfileId]
  );

  const startBrowserSpeechLoop = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      setErrorMsg(
        lang === 'bn'
          ? 'এই ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই—নিচের টেক্সট বক্স থেকে কমান্ড দিন, উত্তর মুখে শোনানো হবে।'
          : 'Speech recognition is unavailable in this browser—use the text box below and OrioAIHelp will speak replies aloud.'
      );
      setStatus('idle');
      isActiveRef.current = false;
      return;
    }

    stopSpeechRecognition();
    isActiveRef.current = true;
    setEngineMode('speech');

    const launchRecognizer = () => {
      if (!isActiveRef.current || micMutedRef.current) return;
      try {
        const recognition = new RecognitionCtor();
        const chosenLang =
          voiceLangRef.current !== 'auto'
            ? voiceLangRef.current
            : lang === 'bn'
            ? 'bn-BD'
            : typeof navigator !== 'undefined' && navigator.language
            ? navigator.language
            : 'en-US';
        recognition.lang = chosenLang;
        recognition.interimResults = true;
        recognition.continuous = true;
        recognition.maxAlternatives = 1;

        recognition.onresult = (event: any) => {
          if (!isActiveRef.current || micMutedRef.current) return;
          let interim = '';
          let finalText = '';
          for (let i = event.resultIndex || 0; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = String(res?.[0]?.transcript || '').trim();
            if (!transcript) continue;
            if (res.isFinal) {
              finalText += (finalText ? ' ' : '') + transcript;
            } else {
              interim += (interim ? ' ' : '') + transcript;
            }
          }
          setInterimText(interim);
          if (finalText) {
            setInterimText('');
            void processSpeechTextTurn(finalText);
          }
        };

        recognition.onerror = (ev: any) => {
          const errCode = String(ev?.error || '');
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            setErrorMsg(
              lang === 'bn'
                ? 'মাইক্রোফোন পারমিশন পাওয়া যায়নি। টেক্সট বক্সে প্রশ্ন লিখুন—OrioAIHelp কথা বলে উত্তর দেবে।'
                : 'Microphone permission denied. Use the text box below—OrioAIHelp will still reply & speak.'
            );
            isActiveRef.current = false;
            setStatus('error');
          } else if (errCode === 'no-speech' || errCode === 'aborted') {
            // Safe ignore — never closes the page or breaks session
          }
        };

        recognition.onend = () => {
          if (isActiveRef.current && !micMutedRef.current && engineModeRef.current === 'speech') {
            window.setTimeout(() => {
              if (isActiveRef.current && !micMutedRef.current && engineModeRef.current === 'speech') {
                launchRecognizer();
              }
            }, 260);
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
        setStatus('listening');
      } catch {
        setStatus('idle');
      }
    };

    launchRecognizer();
  }, [lang, processSpeechTextTurn, stopSpeechRecognition]);

  // Wire Socket.IO listeners for Gemini 4 Live Voice Assistant
  useEffect(() => {
    if (!socket) return;

    const onReady = async () => {
      if (!isActiveRef.current || engineModeRef.current !== 'live') return;
      if (pendingCommandRef.current) {
        const queued = pendingCommandRef.current;
        pendingCommandRef.current = '';
        socket.emit('help-voice-text', { text: queued });
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        streamRef.current = stream;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        let inputCtx: AudioContext;
        try {
          inputCtx = new AudioCtx({ sampleRate: 16000 });
        } catch {
          inputCtx = new AudioCtx();
        }
        inputAudioCtxRef.current = inputCtx;
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume().catch(() => {});
        }

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (!isActiveRef.current || micMutedRef.current) return;
          const raw = ev.inputBuffer.getChannelData(0);
          const pcm = downsampleTo16k(raw, inputCtx.sampleRate);
          const base64 = floatTo16BitPCMBase64(pcm);
          socket.emit('help-voice-audio', { audio: base64 });
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
        setStatus('listening');
        showToast(lang === 'bn' ? 'ভয়েস মোড চালু হয়েছে — কথা বলুন!' : 'OrioAIHelp Voice active — speak now!', 'success');
      } catch {
        setErrorMsg(
          lang === 'bn'
            ? 'মাইক্রোফোন পারমিশন পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে মাইক চালু করুন অথবা নিচে লিখুন।'
            : 'Microphone permission denied. Allow mic access or use the text input below.'
        );
        stopVoiceSession(true);
        setStatus('error');
      }
    };

    const onAudio = ({ audio }: { audio?: string }) => {
      if (!audio || !isActiveRef.current || engineModeRef.current !== 'live') return;
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!outputAudioCtxRef.current) {
          try {
            outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
          } catch {
            outputAudioCtxRef.current = new AudioCtx();
          }
        }
        const ctx = outputAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }

        const samples = base64PCMToFloat32(audio);
        if (samples.length === 0) return;

        const buffer = ctx.createBuffer(1, samples.length, 24000);
        buffer.getChannelData(0).set(samples);

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);

        if (nextStartTimeRef.current - ctx.currentTime > 1.8) {
          nextStartTimeRef.current = ctx.currentTime + 0.02;
        }
        const startAt = Math.max(ctx.currentTime + 0.015, nextStartTimeRef.current);
        src.start(startAt);
        nextStartTimeRef.current = startAt + buffer.duration;
        activeSourcesRef.current.add(src);

        setStatus('speaking');
        src.onended = () => {
          activeSourcesRef.current.delete(src);
          if (speakingTimerRef.current) window.clearTimeout(speakingTimerRef.current);
          speakingTimerRef.current = window.setTimeout(() => {
            if (isActiveRef.current && activeSourcesRef.current.size === 0) {
              setStatus('listening');
            }
          }, 220);
        };
      } catch {}
    };

    const onTranscript = ({ role, text }: { role: 'user' | 'ai'; text: string }) => {
      appendTranscript(role, text);
    };

    const onInterrupted = () => {
      clearPlaybackQueue();
      if (isActiveRef.current) setStatus('listening');
    };

    const onAction = (payload: {
      type: string;
      tab?: string;
      subMode?: 'audio' | 'video' | 'call_logs' | 'ringtone_picker';
      panel?: string;
      label?: string;
      query?: string;
      action?: string;
      field?: 'search' | 'profile_search' | 'friend_search' | 'direct_friend_id' | 'display_name';
      value?: string;
    }) => {
      if (payload.type === 'navigate' && payload.tab) {
        dispatchAction(
          {
            type: 'navigate',
            tab: payload.tab,
            subMode: payload.subMode,
            label: payload.label,
          },
          lastUserTextRef.current
        );
        const label = payload.label || payload.tab;
        showToast(lang === 'bn' ? `খোলা হয়েছে: ${label}` : `Opened: ${label}`, 'success');
        setEvents((prev) => [
          ...prev.slice(-24),
          {
            id: `act-${Date.now()}`,
            kind: 'action',
            text: lang === 'bn' ? `পেজ খোলা হয়েছে: ${label}` : `Opened page: ${label}`,
          },
        ]);
        if (onAutoClosePanel) {
          window.setTimeout(() => {
            onAutoClosePanel();
          }, 180);
        }
      } else if (payload.type === 'ui_action' && payload.action) {
        let mapped: OrioUiAction | null = null;
        if (payload.action === 'toggle_theme') mapped = { type: 'theme', mode: 'toggle' };
        else if (payload.action === 'set_light_mode') mapped = { type: 'theme', mode: 'light' };
        else if (payload.action === 'set_dark_mode') mapped = { type: 'theme', mode: 'dark' };
        else if (payload.action === 'toggle_mute') mapped = { type: 'media', control: 'toggle-mute' };
        else if (payload.action === 'mute_mic') mapped = { type: 'media', control: 'mute' };
        else if (payload.action === 'unmute_mic') mapped = { type: 'media', control: 'unmute' };
        else if (payload.action === 'toggle_camera') mapped = { type: 'media', control: 'toggle-camera' };
        else if (payload.action === 'camera_on') mapped = { type: 'media', control: 'camera-on' };
        else if (payload.action === 'camera_off') mapped = { type: 'media', control: 'camera-off' };
        else if (payload.action === 'open_multi_select') mapped = { type: 'open_multi_select' };
        else if (payload.action === 'open_ringtone_picker') mapped = { type: 'open_ringtone_picker' };
        else if (
          (payload.action === 'fill_search' || payload.action === 'fill_setting') &&
          payload.value
        ) {
          mapped = {
            type: 'fill_field',
            field: payload.field || (payload.action === 'fill_setting' ? 'display_name' : 'profile_search'),
            value: payload.value,
          };
        }

        if (mapped) {
          dispatchAction(mapped, lastUserTextRef.current);
          setEvents((prev) => [
            ...prev.slice(-24),
            {
              id: `act-${Date.now()}`,
              kind: 'action',
              text: payload.label || `Executed ${payload.action}`,
            },
          ]);
        }
      } else if (payload.type === 'help_panel' && payload.panel) {
        onSwitchHelpPanel(payload.panel as 'chat' | 'studio' | 'tools' | 'voice');
      } else if (payload.type === 'searching') {
        setStatus('searching');
        setEvents((prev) => [
          ...prev.slice(-24),
          {
            id: `srch-${Date.now()}`,
            kind: 'action',
            text: lang === 'bn' ? `সার্চ করা হচ্ছে: ${payload.query || '...'}` : `Searching: ${payload.query || '...'}`,
          },
        ]);
      }
    };

    const onSearchResult = (payload: {
      query: string;
      answer: string;
      sources?: Array<{ url: string; title?: string }>;
      videos?: Array<{ id: string; title: string; channel: string; duration?: string; thumbnail: string; url: string }>;
    }) => {
      setEvents((prev) => [
        ...prev.slice(-24),
        {
          id: `sr-${Date.now()}`,
          kind: 'search',
          text: payload.answer || payload.query,
          sources: Array.isArray(payload.sources) ? payload.sources : [],
          videos: Array.isArray(payload.videos) ? payload.videos : [],
        },
      ]);
      if (isActiveRef.current) setStatus('speaking');
    };

    const onError = ({ message }: { message?: string }) => {
      // Safe fallback to Multilingual Browser Speech without closing or breaking page
      stopVoiceSession(false);
      if (getSpeechRecognitionCtor()) {
        setErrorMsg('');
        startBrowserSpeechLoop();
      } else {
        setErrorMsg(message || 'Live audio unavailable — type a command below for spoken reply.');
        setStatus('error');
      }
    };

    const onClosed = () => {
      // NEVER close or reload the browser page on socket/session close
      if (isActiveRef.current && engineModeRef.current === 'live') {
        stopVoiceSession(false);
      }
    };

    socket.on('help-voice-ready', onReady);
    socket.on('help-voice-audio', onAudio);
    socket.on('help-voice-transcript', onTranscript);
    socket.on('help-voice-interrupted', onInterrupted);
    socket.on('help-voice-action', onAction);
    socket.on('help-voice-search-result', onSearchResult);
    socket.on('help-voice-error', onError);
    socket.on('help-voice-closed', onClosed);

    return () => {
      socket.off('help-voice-ready', onReady);
      socket.off('help-voice-audio', onAudio);
      socket.off('help-voice-transcript', onTranscript);
      socket.off('help-voice-interrupted', onInterrupted);
      socket.off('help-voice-action', onAction);
      socket.off('help-voice-search-result', onSearchResult);
      socket.off('help-voice-error', onError);
      socket.off('help-voice-closed', onClosed);
    };
  }, [
    socket,
    lang,
    appendTranscript,
    clearPlaybackQueue,
    dispatchAction,
    onSwitchHelpPanel,
    onAutoClosePanel,
    showToast,
    stopVoiceSession,
    startBrowserSpeechLoop,
  ]);

  const handleStartVoice = () => {
    setErrorMsg('');
    if (engineMode === 'speech') {
      startBrowserSpeechLoop();
      return;
    }

    if (!isOnline || !socket || !socketConnected) {
      if (getSpeechRecognitionCtor()) {
        startBrowserSpeechLoop();
        return;
      }
      setErrorMsg(
        lang === 'bn'
          ? 'লাইভ অডিও চালু করতে অনলাইন থাকতে হবে। নিচের টেক্সট বক্স ব্যবহার করতে পারেন।'
          : 'Must be online for Live Audio mode. You can still type commands below.'
      );
      setStatus('error');
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!outputAudioCtxRef.current) {
        try {
          outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
        } catch {
          outputAudioCtxRef.current = new AudioCtx();
        }
      }
      outputAudioCtxRef.current.resume().catch(() => {});
    } catch {}

    isActiveRef.current = true;
    setStatus('connecting');
    socket.emit('help-voice-start', {
      language: lang,
      voiceName,
      userName,
      userProfileId,
    });
  };

  const handleToggleMute = () => {
    const next = !micMuted;
    setMicMuted(next);
    if (engineMode === 'speech' && isActiveRef.current) {
      if (next) {
        stopSpeechRecognition();
      } else {
        startBrowserSpeechLoop();
      }
    }
  };

  const handleSendTextCommand = (textOverride?: string) => {
    const clean = (textOverride ?? commandText).trim();
    if (!clean) return;
    if (!textOverride) setCommandText('');
    lastUserTextRef.current = clean;

    if (engineMode === 'speech' || !socket || !socketConnected) {
      void processSpeechTextTurn(clean);
      return;
    }

    const localCmd = parseLocalOrioCommand(clean, lang);
    if (localCmd?.action) {
      appendTranscript('user', clean);
      dispatchAction(localCmd.action, clean);
      if (localCmd.instantReply) {
        appendTranscript('ai', localCmd.instantReply.replace(/\*\*/g, ''));
        speakReply(localCmd.instantReply, clean);
      }
      return;
    }
    if (localCmd?.instantReply) {
      appendTranscript('user', clean);
      appendTranscript('ai', localCmd.instantReply.replace(/\*\*/g, ''));
      speakReply(localCmd.instantReply, clean);
      return;
    }

    if (!isActiveRef.current || status === 'connecting') {
      pendingCommandRef.current = clean;
      if (!isActiveRef.current) {
        handleStartVoice();
      }
      return;
    }
    socket.emit('help-voice-text', { text: clean });
  };

  const isLive = status === 'listening' || status === 'speaking' || status === 'searching';

  const statusLabel =
    status === 'connecting'
      ? lang === 'bn'
        ? 'OrioAIHelp সংযোগ হচ্ছে...'
        : 'Connecting OrioAIHelp voice...'
      : status === 'listening'
      ? lang === 'bn'
        ? 'শুনছি (যেকোনো ভাষায় বলুন)...'
        : 'Listening in all languages...'
      : status === 'speaking'
      ? lang === 'bn'
        ? 'OrioAIHelp কথা বলছে...'
        : 'OrioAIHelp is speaking...'
      : status === 'searching'
      ? lang === 'bn'
        ? 'উত্তর তৈরি হচ্ছে...'
        : 'Thinking...'
      : status === 'error'
      ? lang === 'bn'
        ? 'মাইক্রোফোন সতর্কতা (নিচে লিখুন)'
        : 'Mic warning (use text fallback below)'
      : lang === 'bn'
      ? 'OrioAIHelp মাল্টি-ল্যাঙ্গুয়েজ ভয়েস মোড'
      : 'OrioAIHelp Multilingual Voice Mode';

  const quickCommands =
    lang === 'bn'
      ? [
          'এই অ্যাপের মালিক কে?',
          'Audio Call খোলো',
          'Video Call খোলো',
          'Call Logs দেখাও',
          'Light Mode চালু করো',
        ]
      : [
          'Who owns OrioLiveCall?',
          'Open Audio Call',
          'Open Call Logs',
          'Toggle Light Mode',
          'Open Ringtone Picker',
        ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F8FAFC] dark:bg-gradient-to-b dark:from-[#07060d] dark:to-[#0b0915] text-[#0F172A] dark:text-white">
      {/* Animated Voice Orb Stage */}
      <div className="px-4 py-3.5 flex flex-col items-center justify-center gap-2 border-b border-[#CBD5E1] dark:border-white/10 shrink-0 bg-white dark:bg-gradient-to-b dark:from-[#170e2e]/60 dark:to-transparent">
        <div className="relative flex items-center justify-center">
          <div
            className={`absolute w-24 h-24 rounded-full blur-xl transition-all duration-300 ${
              status === 'speaking'
                ? 'bg-fuchsia-500/45 scale-125 animate-pulse'
                : status === 'listening'
                ? 'bg-emerald-500/35 scale-110 animate-pulse'
                : status === 'searching'
                ? 'bg-blue-500/40 scale-115 animate-pulse'
                : 'bg-purple-600/20 scale-95'
            }`}
          />
          <button
            type="button"
            onClick={isLive || status === 'connecting' ? () => stopVoiceSession(true) : handleStartVoice}
            className={`relative w-18 h-18 rounded-full p-[3px] transition-all cursor-pointer ${
              status === 'speaking'
                ? 'bg-gradient-to-tr from-fuchsia-400 via-purple-500 to-pink-400 scale-105 shadow-[0_0_28px_rgba(217,70,239,0.65)]'
                : status === 'listening'
                ? 'bg-gradient-to-tr from-emerald-400 via-teal-500 to-purple-500 shadow-[0_0_24px_rgba(52,211,153,0.55)]'
                : status === 'searching'
                ? 'bg-gradient-to-tr from-blue-400 via-indigo-500 to-purple-400 shadow-[0_0_24px_rgba(96,165,250,0.55)]'
                : 'bg-gradient-to-tr from-purple-500 via-indigo-500 to-fuchsia-500 hover:scale-105'
            }`}
            title={isLive ? 'Stop Voice Mode' : 'Start OrioAIHelp Voice Mode'}
          >
            <img
              src={orioAiAvatar}
              alt="OrioAIHelp Voice"
              className="w-full h-full rounded-full object-cover object-top"
            />
            <span
              className={`absolute -bottom-1 -right-1 w-7 h-7 rounded-full border-2 border-white dark:border-[#0e0b1d] flex items-center justify-center ${
                isLive ? 'bg-emerald-500 text-white' : 'bg-purple-600 text-white'
              }`}
            >
              {status === 'connecting' || status === 'searching' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : status === 'speaking' ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
            </span>
          </button>
        </div>

        <div className="text-center space-y-0.5">
          <div className="text-xs font-extrabold text-[#0F172A] dark:text-white">{statusLabel}</div>
          <div className="text-[10.5px] text-[#334155] dark:text-slate-400">
            {interimText ? (
              <span className="text-purple-700 dark:text-purple-300 font-semibold italic">
                “{interimText}”
              </span>
            ) : lang === 'bn' ? (
              'বাংলা, English, হিন্দি, আরবি বা যেকোনো ভাষায় বলুন—একই ভাষায় উত্তর দেবে'
            ) : (
              'Speak or type in any language — OrioAIHelp replies & acts in your language'
            )}
          </div>
        </div>

        {/* Engine, Language & Voice Controls */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 w-full">
          <div className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-[#F8FAFC] dark:bg-[#161226] border border-[#CBD5E1] dark:border-white/15">
            <Languages className="w-3 h-3 text-purple-600 dark:text-purple-300 shrink-0" />
            <select
              value={voiceLang}
              onChange={(e) => {
                setVoiceLang(e.target.value);
                if (isActiveRef.current && engineMode === 'speech') {
                  window.setTimeout(() => startBrowserSpeechLoop(), 60);
                }
              }}
              aria-label="Voice Language"
              className="bg-transparent text-[10.5px] font-bold text-[#0F172A] dark:text-white focus:outline-none cursor-pointer"
            >
              {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-white dark:bg-[#120e22] text-[#0F172A] dark:text-white">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !ttsEnabled;
              setTtsEnabled(next);
              if (!next) stopSpeechSynthesis();
            }}
            className={`px-2 py-1 rounded-xl border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer ${
              ttsEnabled
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                : 'bg-slate-100 dark:bg-white/5 border-[#CBD5E1] dark:border-white/15 text-[#334155] dark:text-slate-300'
            }`}
            title={ttsEnabled ? 'Mute Spoken Voice' : 'Enable Spoken Voice'}
          >
            {ttsEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            <span>{ttsEnabled ? 'TTS On' : 'TTS Off'}</span>
          </button>

          {!isLive && status !== 'connecting' ? (
            <>
              <select
                value={engineMode}
                onChange={(e) => setEngineMode(e.target.value as VoiceEngineMode)}
                aria-label="Voice Engine"
                className="px-2 py-1 rounded-xl bg-[#F8FAFC] dark:bg-[#161226] border border-[#CBD5E1] dark:border-white/15 text-[10.5px] font-bold text-[#0F172A] dark:text-white focus:outline-none cursor-pointer"
              >
                {speechSupported && (
                  <option value="speech" className="bg-white dark:bg-[#120e22] text-[#0F172A] dark:text-white">
                    Speech + TTS
                  </option>
                )}
                <option value="live" className="bg-white dark:bg-[#120e22] text-[#0F172A] dark:text-white">
                  Live Audio ({voiceName})
                </option>
              </select>
              {engineMode === 'live' && (
                <select
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  aria-label="Live Voice Persona"
                  className="px-2 py-1 rounded-xl bg-[#F8FAFC] dark:bg-[#161226] border border-[#CBD5E1] dark:border-white/15 text-[10.5px] font-bold text-[#0F172A] dark:text-white focus:outline-none"
                >
                  {VOICES.map((v) => (
                    <option key={v} value={v} className="bg-white dark:bg-[#120e22] text-[#0F172A] dark:text-white">
                      {v}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={handleStartVoice}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-purple-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'কথা শুরু করুন' : 'Start Talking'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleToggleMute}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 border cursor-pointer ${
                  micMuted
                    ? 'bg-amber-100 dark:bg-amber-600/35 border-amber-500 text-amber-900 dark:text-amber-100'
                    : 'bg-slate-100 dark:bg-white/10 border-[#CBD5E1] dark:border-white/15 text-[#0F172A] dark:text-white hover:bg-slate-200 dark:hover:bg-white/15'
                }`}
              >
                {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{micMuted ? (lang === 'bn' ? 'আনমিউট' : 'Unmute') : lang === 'bn' ? 'মিউট' : 'Mute'}</span>
              </button>
              <button
                type="button"
                onClick={() => stopVoiceSession(true)}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1 shadow cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'থামান' : 'Stop Voice'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/65 border border-rose-300 dark:border-rose-500/40 text-[11px] text-rose-900 dark:text-rose-100 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Live Transcript, Opened Pages & Search Results */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {events.length === 0 ? (
          <div className="p-3 rounded-2xl bg-white dark:bg-white/[0.03] border border-[#CBD5E1] dark:border-white/10 space-y-2">
            <div className="text-[10.5px] font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'উদাহরণ কমান্ড (মুখে বলুন বা চাপুন):' : 'Try saying or tapping:'}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickCommands.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => handleSendTextCommand(cmd)}
                  className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] dark:bg-white/[0.06] hover:bg-purple-100 dark:hover:bg-purple-600/35 border border-[#CBD5E1] dark:border-white/10 text-[10.5px] font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        ) : (
          events.map((ev) => (
            <div
              key={ev.id}
              className={`px-3 py-2 rounded-xl text-[11.5px] leading-snug ${
                ev.kind === 'user'
                  ? 'ml-6 bg-purple-600 text-white'
                  : ev.kind === 'action'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-400 dark:border-emerald-500/35 text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 text-[10.5px] font-bold'
                  : ev.kind === 'search'
                  ? 'mr-2 bg-white dark:bg-[#16122c] border border-blue-300 dark:border-blue-400/35 text-[#0F172A] dark:text-slate-100 space-y-1.5'
                  : 'mr-4 bg-white dark:bg-[#161226] border border-[#CBD5E1] dark:border-white/10 text-[#0F172A] dark:text-slate-100'
              }`}
            >
              {ev.kind === 'action' ? (
                <>
                  {ev.text.toLowerCase().includes('search') || ev.text.includes('সার্চ') ? (
                    <Search className="w-3 h-3 shrink-0" />
                  ) : (
                    <Compass className="w-3 h-3 shrink-0" />
                  )}
                  <span>{ev.text}</span>
                </>
              ) : (
                <>
                  <p className="break-words whitespace-pre-wrap">{ev.text}</p>
                  {ev.videos && ev.videos.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#CBD5E1] dark:border-white/10">
                      {ev.videos.map((v) => (
                        <a
                          key={v.id}
                          href={v.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 p-1.5 rounded-lg bg-[#F8FAFC] dark:bg-white/[0.06] hover:bg-rose-50 dark:hover:bg-rose-600/30 transition-colors"
                        >
                          <img
                            src={v.thumbnail}
                            alt={v.title}
                            className="w-14 h-9 rounded object-cover shrink-0 bg-black"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-bold text-[#0F172A] dark:text-white line-clamp-1">
                              {v.title}
                            </div>
                            <div className="text-[9px] text-[#334155] dark:text-slate-300 truncate">
                              {v.channel}
                              {v.duration ? ` • ${v.duration}` : ''}
                            </div>
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                  {ev.sources && ev.sources.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1 border-t border-[#CBD5E1] dark:border-white/10">
                      {ev.sources.map((s) => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-white/10 hover:bg-blue-100 dark:hover:bg-blue-600/40 text-[9.5px] text-blue-800 dark:text-blue-200"
                        >
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate max-w-[140px]">{s.title || s.url}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* Text Fallback Input while in Voice Mode */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendTextCommand();
        }}
        className="p-2.5 bg-white dark:bg-[#090811] border-t border-[#CBD5E1] dark:border-white/10 flex items-center gap-1.5 shrink-0"
      >
        <input
          type="text"
          value={commandText}
          onChange={(e) => setCommandText(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'কমান্ড লিখুন বা মাইকে বলুন...'
              : 'Type in any language or speak...'
          }
          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-white/[0.07] border border-[#CBD5E1] dark:border-white/15 text-xs text-[#0F172A] dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-purple-500"
        />
        <button
          type="submit"
          disabled={!commandText.trim()}
          className="w-9 h-9 rounded-xl bg-purple-600 hover:bg-purple-500 text-white flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
          title="Send command"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
