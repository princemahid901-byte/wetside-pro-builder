import React, { useRef, useState, useEffect } from 'react';
import { Upload, RotateCcw, Image as ImageIcon, CheckCircle2 } from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  ACCEPTED_BRAND_LOGO_MIME_TYPES,
  BRAND_LOGO_CHANGE_EVENT,
  BRAND_LOGO_STORAGE_KEY,
  MAX_BRAND_LOGO_BYTES,
  clearSavedBrandLogo,
  getSavedBrandLogo,
  saveBrandLogoDataUrl,
} from '../utils/brandLogo';

interface BrandLogoSettingsProps {
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

export const BrandLogoSettings: React.FC<BrandLogoSettingsProps> = ({ showToast }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [hasCustomLogo, setHasCustomLogo] = useState<boolean>(() => Boolean(getSavedBrandLogo()));

  useEffect(() => {
    const syncCustomFlag = () => setHasCustomLogo(Boolean(getSavedBrandLogo()));
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRAND_LOGO_STORAGE_KEY || e.key === null) {
        syncCustomFlag();
      }
    };
    window.addEventListener(BRAND_LOGO_CHANGE_EVENT, syncCustomFlag);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(BRAND_LOGO_CHANGE_EVENT, syncCustomFlag);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isValidType =
      ACCEPTED_BRAND_LOGO_MIME_TYPES.includes(file.type as (typeof ACCEPTED_BRAND_LOGO_MIME_TYPES)[number]) ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.svg') ||
      lowerName.endsWith('.webp');

    if (!isValidType) {
      showToast('Please select a PNG, SVG, or WebP logo file.', 'error');
      return;
    }

    if (file.size > MAX_BRAND_LOGO_BYTES) {
      showToast('Logo must be under 2 MB so it saves smoothly.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) {
        showToast('Could not read the selected logo image.', 'error');
        return;
      }
      const saved = saveBrandLogoDataUrl(dataUrl);
      if (saved) {
        setHasCustomLogo(true);
        showToast('Brand logo updated across all pages & browser tab icon!', 'success');
      } else {
        showToast('Browser storage is full. Please try a smaller PNG/SVG/WebP logo.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleReset = () => {
    clearSavedBrandLogo();
    setHasCustomLogo(false);
    showToast('Brand logo reset to default OrioLiveCall emblem.', 'info');
  };

  return (
    <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#cbd5e1] dark:border-slate-800 space-y-4 text-xs text-[#0f172a] dark:text-slate-100 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="lg" alt="OrioLiveCall Brand Logo" />
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#0f172a] dark:text-white flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-indigo-700 dark:text-purple-400 shrink-0" />
              <span>Brand Logo &amp; Favicon / ব্র্যান্ড লোগো</span>
            </h2>
            <p className="text-[11px] text-[#334155] dark:text-slate-300 mt-0.5">
              Upload a PNG, SVG, or WebP logo (max 2 MB). Updates navbar, call screen, hero cards &amp; browser favicon instantly.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
            hasCustomLogo
              ? 'bg-emerald-50 dark:bg-emerald-600/20 border border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
              : 'bg-slate-100 dark:bg-purple-600/20 border border-[#cbd5e1] dark:border-purple-500/40 text-[#0f172a] dark:text-purple-300'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          <span>{hasCustomLogo ? 'Custom Logo Active' : 'Default /logo.png Active'}</span>
        </span>
      </div>

      {/* Live Light & Dark Surface Framing Previews */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="keep-dark p-3 rounded-2xl bg-[#05060f] border border-slate-700 flex items-center gap-3">
          <BrandMark size="md" alt="Dark header preview" className="!bg-[#05060f] !border-white/20" />
          <div>
            <p className="text-xs font-bold text-white">Dark Header Preview</p>
            <p className="text-[10px] text-slate-300">OrioLiveCall Navbar &amp; Call Stage</p>
          </div>
        </div>
        <div className="p-3 rounded-2xl bg-[#f8fafc] border border-[#cbd5e1] flex items-center gap-3">
          <BrandMark size="md" alt="Light mode pill preview" className="!bg-white !border-[#cbd5e1]" />
          <div>
            <p className="text-xs font-bold text-[#0f172a]">Light Mode Framing</p>
            <p className="text-[10px] text-[#334155]">Crisp white pill &amp; slate border</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:brightness-110 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-purple-600/25 cursor-pointer"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>Upload Brand Logo</span>
        </button>

        {hasCustomLogo && (
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0f172a] dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 border border-[#cbd5e1] dark:border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.svg,.webp,image/png,image/svg+xml,image/webp"
          onChange={handleUploadChange}
          className="hidden"
        />
      </div>
    </div>
  );
};
