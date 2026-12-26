import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Wand2,
  Download,
  ImagePlus,
  Sparkles,
  ZoomIn,
  Send,
  X,
  RefreshCw,
  Layers,
  Palette,
} from 'lucide-react';
import { Language } from '../types/orio';

interface OrioImageStudioPanelProps {
  lang: Language;
  isOnline: boolean;
  onZoomImage: (url: string) => void;
  onSendToChat: (dataUrl: string, caption: string) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

type StudioMode = 'vector' | 'poster';
type AspectRatio = '1:1' | '16:9' | '9:16';

const VECTOR_STYLES = [
  { id: 'Modern Vector', labelEn: 'Modern', labelBn: 'মডার্ন' },
  { id: 'Neon Cyberpunk Glow', labelEn: 'Neon', labelBn: 'নিয়ন' },
  { id: 'Minimal Emblem Logo', labelEn: 'Logo', labelBn: 'লোগো' },
  { id: 'Vibrant Gradient Art', labelEn: 'Gradient', labelBn: 'গ্রেডিয়েন্ট' },
  { id: 'Glossy Sticker Badge', labelEn: 'Badge', labelBn: 'ব্যাজ' },
];

const POSTER_THEMES: Array<{
  id: string;
  labelEn: string;
  labelBn: string;
  c1: string;
  c2: string;
  c3: string;
  accent: string;
}> = [
  { id: 'neon', labelEn: 'Neon', labelBn: 'নিয়ন', c1: '#12082a', c2: '#5b21b6', c3: '#0b1026', accent: '#f43f8e' },
  { id: 'aurora', labelEn: 'Aurora', labelBn: 'অরোরা', c1: '#041c24', c2: '#0f766e', c3: '#1e1b4b', accent: '#34d399' },
  { id: 'sunset', labelEn: 'Sunset', labelBn: 'সানসেট', c1: '#2a0a18', c2: '#be123c', c3: '#7c2d12', accent: '#fbbf24' },
  { id: 'cosmic', labelEn: 'Cosmic', labelBn: 'কসমিক', c1: '#05060f', c2: '#312e81', c3: '#0f172a', accent: '#60a5fa' },
  { id: 'royal', labelEn: 'Royal', labelBn: 'রয়্যাল', c1: '#1a0a2e', c2: '#701a75', c3: '#090714', accent: '#e879f9' },
];

const RATIO_DIMS: Record<AspectRatio, { w: number; h: number }> = {
  '1:1': { w: 1024, h: 1024 },
  '16:9': { w: 1280, h: 720 },
  '9:16': { w: 720, h: 1280 },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (!words.length || !words[0]) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines.slice(0, 4);
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const OrioImageStudioPanel: React.FC<OrioImageStudioPanelProps> = ({
  lang,
  isOnline,
  onZoomImage,
  onSendToChat,
  showToast,
}) => {
  const [mode, setMode] = useState<StudioMode>('vector');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('1:1');

  // Vector AI state (free gemini-helium SVG generator)
  const [prompt, setPrompt] = useState('');
  const [vectorStyle, setVectorStyle] = useState(VECTOR_STYLES[0].id);
  const [generating, setGenerating] = useState(false);
  const [svgError, setSvgError] = useState('');
  const [generatedSvg, setGeneratedSvg] = useState<string>('');
  const [generatedSvgUrl, setGeneratedSvgUrl] = useState<string>('');
  const [generatedDims, setGeneratedDims] = useState<{ w: number; h: number }>({ w: 1024, h: 1024 });
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [gallery, setGallery] = useState<Array<{ id: string; url: string; svg: string; prompt: string; w: number; h: number }>>([]);

  // Poster / Canvas Designer state (100% offline/local HTML5 Canvas)
  const [posterThemeId, setPosterThemeId] = useState('neon');
  const [headline, setHeadline] = useState('OrioLiveCall');
  const [subtitle, setSubtitle] = useState(lang === 'bn' ? 'লাইভ ভিডিও কল ও চ্যাট' : 'Global Live Video & Chat');
  const [bgPhotoUrl, setBgPhotoUrl] = useState<string>('');
  const [posterUrl, setPosterUrl] = useState<string>('');
  const posterInputRef = useRef<HTMLInputElement>(null);

  const renderPoster = useCallback(() => {
    const theme = POSTER_THEMES.find((t) => t.id === posterThemeId) || POSTER_THEMES[0];
    const dims = RATIO_DIMS[aspectRatio];
    const canvas = document.createElement('canvas');
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawForeground = () => {
      // Soft antigravity floating glow orbs
      const orb1 = ctx.createRadialGradient(
        dims.w * 0.22,
        dims.h * 0.24,
        10,
        dims.w * 0.22,
        dims.h * 0.24,
        Math.min(dims.w, dims.h) * 0.55
      );
      orb1.addColorStop(0, `${theme.accent}66`);
      orb1.addColorStop(1, 'transparent');
      ctx.fillStyle = orb1;
      ctx.fillRect(0, 0, dims.w, dims.h);

      const orb2 = ctx.createRadialGradient(
        dims.w * 0.8,
        dims.h * 0.78,
        10,
        dims.w * 0.8,
        dims.h * 0.78,
        Math.min(dims.w, dims.h) * 0.6
      );
      orb2.addColorStop(0, `${theme.c2}aa`);
      orb2.addColorStop(1, 'transparent');
      ctx.fillStyle = orb2;
      ctx.fillRect(0, 0, dims.w, dims.h);

      // Subtle framed card border
      const pad = Math.round(Math.min(dims.w, dims.h) * 0.06);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(2, Math.round(dims.w * 0.0025));
      ctx.beginPath();
      ctx.roundRect(pad, pad, dims.w - pad * 2, dims.h - pad * 2, 28);
      ctx.stroke();

      // Subtle decorative circles
      ctx.strokeStyle = `${theme.accent}55`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(dims.w * 0.82, dims.h * 0.22, Math.min(dims.w, dims.h) * 0.09, 0, Math.PI * 2);
      ctx.stroke();

      // Headline
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const titleSize = Math.round(Math.min(dims.w, dims.h) * (aspectRatio === '16:9' ? 0.11 : 0.088));
      ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const maxTextW = dims.w * 0.78;
      const titleLines = wrapCanvasText(ctx, headline || 'OrioLiveCall', maxTextW);
      const lineHeight = titleSize * 1.16;
      const subSize = Math.round(titleSize * 0.34);
      const hasSub = Boolean(subtitle.trim());
      const totalH = titleLines.length * lineHeight + (hasSub ? subSize * 2.2 : 0);
      let y = (dims.h - totalH) / 2 + lineHeight * 0.5;

      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24;
      ctx.fillStyle = '#ffffff';
      for (const line of titleLines) {
        ctx.fillText(line, dims.w / 2, y);
        y += lineHeight;
      }

      if (hasSub) {
        ctx.shadowBlur = 12;
        ctx.font = `600 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = 'rgba(241,245,249,0.92)';
        const subLines = wrapCanvasText(ctx, subtitle, maxTextW);
        y += subSize * 0.45;
        for (const sLine of subLines.slice(0, 2)) {
          ctx.fillText(sLine, dims.w / 2, y);
          y += subSize * 1.35;
        }
      }

      ctx.shadowBlur = 0;
      setPosterUrl(canvas.toDataURL('image/png'));
    };

    const grad = ctx.createLinearGradient(0, 0, dims.w, dims.h);
    grad.addColorStop(0, theme.c1);
    grad.addColorStop(0.55, theme.c2);
    grad.addColorStop(1, theme.c3);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dims.w, dims.h);

    if (bgPhotoUrl) {
      const img = new Image();
      img.onload = () => {
        const scale = Math.max(dims.w / img.width, dims.h / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (dims.w - dw) / 2, (dims.h - dh) / 2, dw, dh);
        ctx.fillStyle = 'rgba(6, 5, 16, 0.52)';
        ctx.fillRect(0, 0, dims.w, dims.h);
        drawForeground();
      };
      img.onerror = drawForeground;
      img.src = bgPhotoUrl;
    } else {
      drawForeground();
    }
  }, [posterThemeId, aspectRatio, headline, subtitle, bgPhotoUrl]);

  useEffect(() => {
    if (mode === 'poster') {
      renderPoster();
    }
  }, [mode, renderPoster]);

  const handleGenerateVector = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || generating) return;

    if (!isOnline) {
      setSvgError(
        lang === 'bn'
          ? 'আপনি অফলাইনে আছেন। AI ভেক্টর তৈরি করতে ইন্টারনেট সংযোগ চালু করুন (বা Canvas Poster ব্যবহার করুন)।'
          : 'You are offline. Reconnect to generate AI vectors (or use the offline Poster tab).'
      );
      return;
    }

    setGenerating(true);
    setSvgError('');

    try {
      const res = await fetch('/api/gemini/help-center/create-svg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          style: vectorStyle,
          aspectRatio,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.svg) {
        throw new Error(data?.error || 'Could not generate graphic right now.');
      }

      const safeUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svg)}`;
      const w = Number(data.width) || 1024;
      const h = Number(data.height) || 1024;
      setGeneratedSvg(data.svg);
      setGeneratedSvgUrl(safeUrl);
      setGeneratedDims({ w, h });
      setLatencyMs(typeof data.latencyMs === 'number' ? data.latencyMs : null);
      setGallery((prev) => [
        { id: `svg-${Date.now()}`, url: safeUrl, svg: data.svg, prompt: trimmed, w, h },
        ...prev.slice(0, 7),
      ]);
      showToast(lang === 'bn' ? 'নতুন গ্রাফিক তৈরি হয়েছে!' : 'Graphic created!', 'success');
    } catch (err: any) {
      setSvgError(err?.message || 'Unable to generate graphic right now.');
    } finally {
      setGenerating(false);
    }
  };

  const exportSvgAsPng = (svgUrl: string, w: number, h: number, callback: (pngUrl: string) => void) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      callback(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      showToast(lang === 'bn' ? 'PNG এক্সপোর্ট করা যায়নি।' : 'Could not export PNG.', 'error');
    };
    img.src = svgUrl;
  };

  const handleUploadPosterPhoto = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBgPhotoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-gradient-to-b from-[#07060d] to-[#0b0915]">
      {/* Honest Free Mode Banner */}
      <div className="px-3 py-2 rounded-xl bg-purple-500/12 border border-purple-400/25 text-[10.5px] leading-snug text-purple-100/90 flex items-start gap-2">
        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
        <span>
          {lang === 'bn'
            ? 'আনলিমিটেড ফ্রি ভেক্টর গ্রাফিক, লোগো ও পোস্টার স্টুডিও — কোনো লিমিট বা পেইড কী লাগে না। (রিয়েলিস্টিক ক্যামেরা ফটো তৈরি করতে পেইড কী প্রয়োজন হয়।)'
            : 'Unlimited free vector art, logos & custom poster studio — no limits or paid key needed. (Photorealistic AI photos require a paid API key.)'}
        </span>
      </div>

      {/* Sub-mode Toggle */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/[0.04] border border-white/10">
        <button
          type="button"
          onClick={() => setMode('vector')}
          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            mode === 'vector'
              ? 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'AI ভেক্টর আর্ট' : 'AI Vector Art'}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('poster')}
          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            mode === 'poster'
              ? 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'পোস্টার ডিজাইনার' : 'Poster Canvas'}</span>
        </button>
      </div>

      {/* Aspect Ratio Selector */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-slate-400">
          {lang === 'bn' ? 'সাইজ:' : 'Ratio:'}
        </span>
        <div className="flex items-center gap-1.5">
          {(['1:1', '16:9', '9:16'] as AspectRatio[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setAspectRatio(r)}
              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer ${
                aspectRatio === r
                  ? 'bg-purple-600/40 border-purple-400 text-white'
                  : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {mode === 'vector' ? (
        <div className="space-y-3">
          {/* Style Pills */}
          <div className="flex flex-wrap gap-1.5">
            {VECTOR_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setVectorStyle(st.id)}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                  vectorStyle === st.id
                    ? 'bg-fuchsia-600/35 border-fuchsia-400/70 text-white'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {lang === 'bn' ? st.labelBn : st.labelEn}
              </button>
            ))}
          </div>

          {/* Prompt Form */}
          <form onSubmit={handleGenerateVector} className="space-y-2">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={2}
              placeholder={
                lang === 'bn'
                  ? 'কী আঁকতে চান লিখুন... (যেমন: নিয়ন গ্যালাক্সি লোগো, সূর্যাস্তে পাহাড়, রোবট আইকন)'
                  : 'Describe your graphic... (e.g., neon galaxy logo, sunset mountains, gaming badge)'
              }
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400 resize-none"
            />
            <button
              type="submit"
              disabled={!prompt.trim() || generating}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600 hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-40 transition-all cursor-pointer shadow-lg shadow-purple-900/30"
            >
              {generating ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{lang === 'bn' ? 'তৈরি হচ্ছে...' : 'Generating...'}</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ফ্রি ইমেজ তৈরি করুন (Unlimited)' : 'Generate Free Graphic (Unlimited)'}</span>
                </>
              )}
            </button>
          </form>

          {svgError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-100">
              {svgError}
            </div>
          )}

          {/* Generated Result Preview */}
          {generatedSvgUrl && (
            <div className="rounded-2xl bg-[#120e22] border border-purple-400/35 overflow-hidden">
              <div className="p-2.5 flex items-center justify-center bg-[#080611]">
                <img
                  src={generatedSvgUrl}
                  alt="Generated vector graphic"
                  className="max-h-56 w-auto rounded-xl object-contain"
                />
              </div>
              <div className="p-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      exportSvgAsPng(generatedSvgUrl, generatedDims.w, generatedDims.h, (png) =>
                        triggerDownload(png, `orio-graphic-${Date.now()}.png`)
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generatedSvg)}`,
                        `orio-graphic-${Date.now()}.svg`
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-100 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportSvgAsPng(generatedSvgUrl, generatedDims.w, generatedDims.h, (png) =>
                        onSendToChat(png, prompt.trim() || 'Generated vector graphic')
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/35 text-emerald-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'চ্যাটে পাঠান' : 'To Chat'}</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {latencyMs !== null && (
                    <span className="text-[10px] font-mono text-emerald-400">
                      {(latencyMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onZoomImage(generatedSvgUrl)}
                    className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer"
                    title="Zoom preview"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Session Gallery */}
          {gallery.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold text-slate-400">
                {lang === 'bn' ? 'সাম্প্রতিক তৈরি করা ছবি:' : 'Recent creations:'}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {gallery.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setGeneratedSvg(item.svg);
                      setGeneratedSvgUrl(item.url);
                      setGeneratedDims({ w: item.w, h: item.h });
                      setPrompt(item.prompt);
                    }}
                    className="aspect-square rounded-lg overflow-hidden border border-white/15 hover:border-purple-400 bg-[#080611] cursor-pointer"
                    title={item.prompt}
                  >
                    <img src={item.url} alt={item.prompt} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Theme Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-purple-300 shrink-0" />
            {POSTER_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPosterThemeId(t.id)}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                  posterThemeId === t.id
                    ? 'bg-purple-600/40 border-purple-400 text-white'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {lang === 'bn' ? t.labelBn : t.labelEn}
              </button>
            ))}
          </div>

          {/* Text Inputs */}
          <div className="space-y-1.5">
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              maxLength={80}
              placeholder={lang === 'bn' ? 'শিরোনাম লিখুন...' : 'Headline text...'}
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400"
            />
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              maxLength={120}
              placeholder={lang === 'bn' ? 'সাবটাইটেল (ঐচ্ছিক)...' : 'Subtitle (optional)...'}
              className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400"
            />
          </div>

          {/* Optional Background Photo Upload */}
          <div className="flex items-center gap-2">
            <input
              ref={posterInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleUploadPosterPhoto(f);
              }}
            />
            <button
              type="button"
              onClick={() => posterInputRef.current?.click()}
              className="flex-1 py-1.5 px-3 rounded-xl bg-white/[0.06] hover:bg-purple-600/30 border border-white/15 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-purple-300" />
              <span>
                {bgPhotoUrl
                  ? lang === 'bn'
                    ? 'ব্যাকগ্রাউন্ড ছবি পরিবর্তন করুন'
                    : 'Change background photo'
                  : lang === 'bn'
                  ? 'ছবি যোগ করুন (ঐচ্ছিক)'
                  : 'Add background photo (optional)'}
              </span>
            </button>
            {bgPhotoUrl && (
              <button
                type="button"
                onClick={() => setBgPhotoUrl('')}
                className="p-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                title="Remove background photo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Live Canvas Poster Preview */}
          {posterUrl && (
            <div className="rounded-2xl bg-[#120e22] border border-purple-400/35 overflow-hidden">
              <div className="p-2.5 flex items-center justify-center bg-[#080611]">
                <img
                  src={posterUrl}
                  alt="Poster preview"
                  className="max-h-52 w-auto rounded-xl object-contain"
                />
              </div>
              <div className="p-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerDownload(posterUrl, `orio-poster-${Date.now()}.png`)}
                    className="px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'PNG ডাউনলোড' : 'Download PNG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendToChat(posterUrl, headline || 'Custom poster')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/35 text-emerald-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'চ্যাটে পাঠান' : 'To Chat'}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onZoomImage(posterUrl)}
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer"
                  title="Zoom preview"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
