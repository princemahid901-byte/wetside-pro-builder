export const BRAND_LOGO_STORAGE_KEY = 'orio_brand_logo';
export const DEFAULT_BRAND_LOGO_PATH = '/logo.png';
export const LEGACY_BRAND_LOGO_PATH = '/assets/aistudio/unnamed_4b5417b8.webp';
export const MAX_BRAND_LOGO_BYTES = 2 * 1024 * 1024; // ~2 MB
export const ACCEPTED_BRAND_LOGO_MIME_TYPES = [
  'image/png',
  'image/svg+xml',
  'image/webp',
] as const;

export const BRAND_LOGO_CHANGE_EVENT = 'oriolivecall-brand-logo-changed';

export function getSavedBrandLogo(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BRAND_LOGO_STORAGE_KEY);
    if (!raw || !raw.startsWith('data:image/')) return null;
    return raw;
  } catch {
    return null;
  }
}

export function getEffectiveBrandLogoSrc(): string {
  return getSavedBrandLogo() || DEFAULT_BRAND_LOGO_PATH;
}

export function syncFaviconWithBrandLogo(explicitSrc?: string | null): void {
  if (typeof document === 'undefined') return;
  const targetHref =
    explicitSrc && explicitSrc.startsWith('data:image/')
      ? explicitSrc
      : getSavedBrandLogo() || DEFAULT_BRAND_LOGO_PATH;

  try {
    let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!iconLink) {
      iconLink = document.createElement('link');
      iconLink.rel = 'icon';
      document.head.appendChild(iconLink);
    }
    iconLink.href = targetHref;
    if (targetHref.startsWith('data:image/svg+xml')) {
      iconLink.type = 'image/svg+xml';
    } else if (targetHref.startsWith('data:image/webp')) {
      iconLink.type = 'image/webp';
    } else {
      iconLink.type = 'image/png';
    }

    const shortcutLink = document.querySelector<HTMLLinkElement>('link[rel="shortcut icon"]');
    if (shortcutLink) {
      shortcutLink.href = targetHref;
    }
    const appleTouchLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleTouchLink) {
      appleTouchLink.href = targetHref;
    }
  } catch {}
}

export function saveBrandLogoDataUrl(dataUrl: string): boolean {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:image/')) return false;
  try {
    localStorage.setItem(BRAND_LOGO_STORAGE_KEY, dataUrl);
    syncFaviconWithBrandLogo(dataUrl);
    window.dispatchEvent(
      new CustomEvent(BRAND_LOGO_CHANGE_EVENT, { detail: { src: dataUrl } })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearSavedBrandLogo(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(BRAND_LOGO_STORAGE_KEY);
  } catch {}
  syncFaviconWithBrandLogo(null);
  window.dispatchEvent(
    new CustomEvent(BRAND_LOGO_CHANGE_EVENT, { detail: { src: DEFAULT_BRAND_LOGO_PATH } })
  );
}
