import React, { useState, useEffect } from 'react';
import {
  BRAND_LOGO_CHANGE_EVENT,
  BRAND_LOGO_STORAGE_KEY,
  DEFAULT_BRAND_LOGO_PATH,
  LEGACY_BRAND_LOGO_PATH,
  getEffectiveBrandLogoSrc,
  syncFaviconWithBrandLogo,
} from '../utils/brandLogo';

interface BrandMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  alt?: string;
  eager?: boolean;
  shape?: 'rounded' | 'circle';
  animated?: boolean;
  pulsing?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-lg',
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
  xl: 'w-24 h-24 sm:w-28 sm:h-28 rounded-[28px]',
};

export const BRAND_MARK_SRC = DEFAULT_BRAND_LOGO_PATH;

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'sm',
  className = '',
  alt = 'OrioLiveCall emblem',
  eager = true,
  shape = 'rounded',
  animated = true,
  pulsing = false,
}) => {
  const [logoSrc, setLogoSrc] = useState<string>(() => getEffectiveBrandLogoSrc());
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    syncFaviconWithBrandLogo();
    const refreshLogo = () => {
      setFallbackStep(0);
      setLogoSrc(getEffectiveBrandLogoSrc());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRAND_LOGO_STORAGE_KEY || e.key === null) {
        refreshLogo();
      }
    };
    window.addEventListener(BRAND_LOGO_CHANGE_EVENT, refreshLogo);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(BRAND_LOGO_CHANGE_EVENT, refreshLogo);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleImageError = () => {
    if (fallbackStep === 0 && logoSrc !== DEFAULT_BRAND_LOGO_PATH) {
      setFallbackStep(1);
      setLogoSrc(DEFAULT_BRAND_LOGO_PATH);
      return;
    }
    if (fallbackStep <= 1 && logoSrc !== LEGACY_BRAND_LOGO_PATH) {
      setFallbackStep(2);
      setLogoSrc(LEGACY_BRAND_LOGO_PATH);
      return;
    }
    setFallbackStep(2);
    setLogoSrc('');
  };

  const shapeOverride = shape === 'circle' ? '!rounded-full' : '';

  return (
    <div
      className={`orio-logo-badge overflow-hidden bg-transparent border-0 shadow-none ${SIZE_CLASSES[size]} ${shapeOverride} ${className}`}
    >
      <div
        className={`relative w-full h-full rounded-[inherit] overflow-hidden bg-transparent flex items-center justify-center ${
          animated ? (pulsing ? 'orio-logo-call-ambient' : 'orio-logo-ambient') : ''
        }`}
      >
        {logoSrc ? (
          <img
            src={logoSrc}
            alt={alt}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={handleImageError}
            className="w-full h-full object-contain object-center select-none bg-transparent border-0 shadow-none"
          />
        ) : (
          <svg viewBox="0 0 64 64" className="w-4/5 h-4/5" fill="none" aria-hidden="true">
            <ellipse cx="32" cy="32" rx="22" ry="13" transform="rotate(-35 32 32)" stroke="url(#bmA)" strokeWidth="3.5" />
            <ellipse cx="32" cy="32" rx="22" ry="13" transform="rotate(35 32 32)" stroke="url(#bmB)" strokeWidth="3.5" />
            <path d="M36 22a11 11 0 1 0 0 20 8.5 8.5 0 1 1 0-20Z" fill="#7c3aed" />
            <defs>
              <linearGradient id="bmA" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
                <stop stopColor="#c4b5fd" />
                <stop offset="1" stopColor="#6366f1" />
              </linearGradient>
              <linearGradient id="bmB" x1="54" y1="10" x2="10" y2="54" gradientUnits="userSpaceOnUse">
                <stop stopColor="#a78bfa" />
                <stop offset="1" stopColor="#312e81" />
              </linearGradient>
            </defs>
          </svg>
        )}

        {/* Strictly clipped GPU-only sheen sweep (never bleeds outside logo contour) */}
        {animated && (
          <span
            aria-hidden="true"
            className="orio-logo-fx pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent orio-logo-sheen"
          />
        )}
      </div>
    </div>
  );
};
