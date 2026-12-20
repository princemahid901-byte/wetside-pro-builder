import { useEffect } from 'react';

const SOCIAL_BAR_SCRIPT_ID = 'orio-social-bar-b1eaff9f816dabdeaffb60860f38291f';
const SOCIAL_BAR_SCRIPT_SRC = 'https://ahuramazda.org/1/b1eaff9f816dabdeaffb60860f38291f';

interface SocialBarAdLoaderProps {
  active: boolean;
  unlocked: boolean;
}

/**
 * Loads the real Social Bar ad script once the user has reached the Skip click
 * threshold on the Free Video Connect page. Renders nothing of its own so no
 * fake, demo, or placeholder ads are ever displayed.
 */
export function SocialBarAdLoader({ active, unlocked }: SocialBarAdLoaderProps) {
  useEffect(() => {
    if (!active || !unlocked) return;
    if (document.getElementById(SOCIAL_BAR_SCRIPT_ID)) return;

    const script = document.createElement('script');
    script.id = SOCIAL_BAR_SCRIPT_ID;
    script.setAttribute('data-cfasync', 'false');
    script.src = SOCIAL_BAR_SCRIPT_SRC;
    script.async = true;
    document.body.appendChild(script);
  }, [active, unlocked]);

  return null;
}
