import React, { useState, useEffect } from 'react';
import { LayoutTemplate, Save, CheckCircle2 } from 'lucide-react';
import {
  PromotionsConfig,
  PromotionTargetTab,
  HomepagePreviewConfig,
} from '../types/orio';

interface AdminPromoManagerProps {
  promotions: PromotionsConfig;
  onPromotionsUpdated: (next: PromotionsConfig) => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const TARGET_TAB_OPTIONS: Array<{ value: PromotionTargetTab; label: string }> = [
  { value: 'chat', label: 'Free Video Connect' },
  { value: 'friends', label: 'Global Friends' },
  { value: 'videos', label: 'Free Videos & Search' },
  { value: 'live', label: 'Free Live Rooms' },
  { value: 'creators', label: 'Discover Profiles' },
  { value: 'shorts', label: 'Hot Shorts' },
];

const MEDIA_PRESETS = [
  {
    label: 'OrioLiveCall 16:9 Preview Video (MP4)',
    url: '/assets/aistudio/Global_video_call_platform_features_4219cb14_b0135f23.mp4',
  },
  {
    label: 'Creators Spotlight 16:9 Frame (JPG)',
    url: '/assets/aistudio/preview_creators_16x9.jpg',
  },
  {
    label: 'Live Calling Stage 16:9 Frame (JPG)',
    url: '/assets/aistudio/preview_livecall_16x9.jpg',
  },
  {
    label: 'OrioLiveCall Brand 16:9 Frame (JPG)',
    url: '/assets/aistudio/preview_brand_16x9.jpg',
  },
];

export const AdminPromoManager: React.FC<AdminPromoManagerProps> = ({
  promotions,
  onPromotionsUpdated,
  showToast,
}) => {
  const [previewDraft, setPreviewDraft] = useState<HomepagePreviewConfig>(promotions.preview);
  const [savingPreview, setSavingPreview] = useState(false);

  useEffect(() => {
    setPreviewDraft(promotions.preview);
  }, [promotions]);

  const handleSavePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPreview(true);
    try {
      const res = await fetch('/api/promotions/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(previewDraft),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update preview settings', 'error');
        return;
      }
      onPromotionsUpdated(data.promotions);
      showToast('Homepage 16:9 Website Preview updated!', 'success');
    } catch {
      showToast('Network error updating website preview.', 'error');
    } finally {
      setSavingPreview(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <LayoutTemplate className="w-5 h-5 text-purple-400" />
            <span>Homepage 16:9 Website Preview Manager</span>
          </h2>
          <p className="text-xs text-slate-400">
            Update the Homepage showcase video/frame. All advertisements and sponsored banners are permanently disabled.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" /> Ad-Free Platform
        </span>
      </div>

      <form
        onSubmit={handleSavePreview}
        className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4 max-w-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <LayoutTemplate className="w-4 h-4 text-purple-400" />
            <span>Homepage 16:9 Website Preview</span>
          </h3>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={previewDraft.autoplay}
              onChange={(e) => setPreviewDraft({ ...previewDraft, autoplay: e.target.checked })}
              className="accent-purple-600"
            />
            <span>Autoplay Muted Loop</span>
          </label>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Preview Headline</label>
            <input
              type="text"
              value={previewDraft.headline}
              onChange={(e) => setPreviewDraft({ ...previewDraft, headline: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Caption</label>
            <textarea
              rows={2}
              value={previewDraft.caption}
              onChange={(e) => setPreviewDraft({ ...previewDraft, caption: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Quick Media Preset</label>
            <select
              value={
                MEDIA_PRESETS.some((p) => p.url === previewDraft.mediaUrl)
                  ? previewDraft.mediaUrl
                  : ''
              }
              onChange={(e) => {
                if (e.target.value) setPreviewDraft({ ...previewDraft, mediaUrl: e.target.value });
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            >
              <option value="">Custom URL below</option>
              {MEDIA_PRESETS.map((p) => (
                <option key={p.url} value={p.url}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Media URL (16:9 MP4 / Image)</label>
            <input
              type="text"
              value={previewDraft.mediaUrl}
              onChange={(e) => setPreviewDraft({ ...previewDraft, mediaUrl: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-[11px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">CTA Button Label</label>
              <input
                type="text"
                value={previewDraft.ctaLabel}
                onChange={(e) => setPreviewDraft({ ...previewDraft, ctaLabel: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">CTA Destination</label>
              <select
                value={previewDraft.ctaTab}
                onChange={(e) =>
                  setPreviewDraft({ ...previewDraft, ctaTab: e.target.value as PromotionTargetTab })
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              >
                {TARGET_TAB_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingPreview}
          className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{savingPreview ? 'Saving Preview...' : 'Update 16:9 Website Preview'}</span>
        </button>
      </form>
    </div>
  );
};
