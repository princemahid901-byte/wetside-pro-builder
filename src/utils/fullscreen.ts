/**
 * Opens an external ad/Smart Link strictly in a new tab without ever
 * navigating or kicking the user out of the current video call tab.
 */
export function openExternalAdSafely(url: string): boolean {
  if (typeof window === 'undefined' || !url) return false;
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  } catch {
    return false;
  }
}

function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iP(hone|ad|od)/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isIOS;
}

/**
 * Safely requests fullscreen on Android/Desktop from a user gesture.
 * Silently no-ops on iOS Safari or when blocked by browser/iframe policies.
 */
export async function tryRequestAppFullscreen(target?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined' || isIOSSafari()) return false;
  try {
    if (document.fullscreenElement) return true;
    const el = (target || document.documentElement) as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
      msRequestFullscreen?: () => Promise<void> | void;
    };
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen();
      return true;
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return true;
    }
    if (typeof el.msRequestFullscreen === 'function') {
      await el.msRequestFullscreen();
      return true;
    }
  } catch {
    // Silent no-op when fullscreen is unavailable or blocked
  }
  return false;
}
