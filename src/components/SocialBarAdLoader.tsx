import { useEffect } from 'react';
import { recordAdScriptStatus } from '../utils/adAudit';

const SOCIAL_BAR_SCRIPT_ID = 'orio-social-bar-b1eaff9f816dabdeaffb60860f38291f';
const SOCIAL_BAR_SCRIPT_SRC = 'https://ahuramazda.org/1/b1eaff9f816dabdeaffb60860f38291f';

const PUSH_TAG_SCRIPT_ID = 'orio-push-tag-12549053';
const PUSH_TAG_SCRIPT_SRC = 'https://5gvci.com/act/files/tag.min.js?z=12549053';

interface SocialBarAdLoaderProps {
  active: boolean;
  unlocked: boolean;
  triggerCount?: number;
}

function injectAdScriptSafely(id: string, src: string, slotLabel: string) {
  try {
    if (document.getElementById(id)) return;
    const script = document.createElement('script');
    script.id = id;
    script.setAttribute('data-cfasync', 'false');
    script.src = src;
    script.async = true;
    script.onload = () => {
      recordAdScriptStatus(src, 'loaded', slotLabel);
    };
    script.onerror = () => {
      script.setAttribute('data-orio-status', 'blocked');
      recordAdScriptStatus(src, 'blocked', slotLabel);
    };
    document.body.appendChild(script);
  } catch {
    recordAdScriptStatus(src, 'blocked', slotLabel);
  }
}

/**
 * Loads the real ad scripts on the Free Video Connect page ONLY after the user
 * clicks the Skip or Next buttons 10 consecutive times. Renders nothing of its
 * own so no fake, demo, or placeholder ads are ever displayed.
 */
export function SocialBarAdLoader({ active, unlocked, triggerCount = 0 }: SocialBarAdLoaderProps) {
  useEffect(() => {
    if (!active || !unlocked || triggerCount <= 0) return;

    injectAdScriptSafely(SOCIAL_BAR_SCRIPT_ID, SOCIAL_BAR_SCRIPT_SRC, 'Free Video Connect 10-Click Social Bar');
    injectAdScriptSafely(PUSH_TAG_SCRIPT_ID, PUSH_TAG_SCRIPT_SRC, 'Free Video Connect 10-Click Push Tag');
  }, [active, unlocked, triggerCount]);

  return null;
}
