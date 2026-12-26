export type AdAuditStatus = 'configured' | 'loaded' | 'blocked' | 'opened';

export interface ConfiguredAdSource {
  id: string;
  slot: string;
  domain: string;
  sourceLabel: 'Configured Source';
  classification: string;
  status: AdAuditStatus;
  elementTag: 'script' | 'iframe' | 'link' | 'constant';
  targetBlank?: boolean;
  reference: string;
}

export interface AdRuntimeEvent {
  id: string;
  timestamp: string;
  slot: string;
  domain: string;
  sourceLabel: 'Configured Source';
  status: AdAuditStatus;
  targetBlank: boolean;
  url: string;
}

export interface AdAuditSnapshot {
  generatedAt: string;
  notice: string;
  configuredSources: ConfiguredAdSource[];
  runtimeEvents: AdRuntimeEvent[];
}

export const AD_AUDIT_EVENT = 'orio-ad-audit-updated';

interface KnownAdSignature {
  id: string;
  slot: string;
  domain: string;
  classification: string;
  match: string;
  elementTag: 'script' | 'iframe' | 'link' | 'constant';
  targetBlank?: boolean;
  reference: string;
}

const KNOWN_SIGNATURES: KnownAdSignature[] = [
  {
    id: 'push-12549053',
    slot: 'Global Push Script (z=12549053)',
    domain: '5gvci.com',
    classification: 'Push Script Zone 12549053',
    match: '5gvci.com/act/files/tag.min.js?z=12549053',
    elementTag: 'script',
    reference: 'https://5gvci.com/act/files/tag.min.js?z=12549053',
  },
  {
    id: 'smart-link-asiafilm',
    slot: 'Sponsored Call & Ringtone Unlock Gate',
    domain: 'asiafilm.org',
    classification: 'Configured Smart Link / Direct Link',
    match: 'asiafilm.org/4/3563f59438415f09872717b4f2677d02',
    elementTag: 'constant',
    targetBlank: true,
    reference: 'https://asiafilm.org/4/3563f59438415f09872717b4f2677d02',
  },
  {
    id: 'social-bar-b1eaff9f',
    slot: 'Free Video Connect 10-Click Social Bar',
    domain: 'ahuramazda.org',
    classification: 'Social Bar Script (Zone b1eaff9f816dabdeaffb60860f38291f)',
    match: 'ahuramazda.org/1/b1eaff9f816dabdeaffb60860f38291f',
    elementTag: 'script',
    reference: 'https://ahuramazda.org/1/b1eaff9f816dabdeaffb60860f38291f',
  },
  {
    id: 'native-banner-143b2b99',
    slot: 'Bottom Native Banner Container',
    domain: 'brijmohan.org',
    classification: 'Native Banner Script (143b2b998fa40cff85dacd40725db889)',
    match: 'brijmohan.org/21/143b2b998fa40cff85dacd40725db889',
    elementTag: 'script',
    reference: 'https://brijmohan.org/21/143b2b998fa40cff85dacd40725db889',
  },
  {
    id: 'banner-468x60-3c6c3861',
    slot: 'Sticky 468x60 Footer Banner',
    domain: 'brijmohan.org',
    classification: '468x60 Banner Script (3c6c3861e33bf4c0bfd92f071dd9fe66)',
    match: 'brijmohan.org/22/3c6c3861e33bf4c0bfd92f071dd9fe66',
    elementTag: 'script',
    reference: 'https://brijmohan.org/22/3c6c3861e33bf4c0bfd92f071dd9fe66',
  },
  {
    id: 'footer-sponsored-asiaso',
    slot: 'Footer Sponsored Ad Link',
    domain: 'asiaso.org',
    classification: 'Configured Direct Sponsored Link',
    match: 'asiaso.org/4/b1b9dd246c5bb5bcda264d4da82a4ced',
    elementTag: 'link',
    targetBlank: true,
    reference: 'https://asiaso.org/4/b1b9dd246c5bb5bcda264d4da82a4ced',
  },
];

const runtimeEventsStore: AdRuntimeEvent[] = [];
const scriptStatusMap = new Map<string, AdAuditStatus>();
let listenersAttached = false;

export function extractHostname(url: string): string {
  try {
    return new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://oriolivecall.app').hostname;
  } catch {
    return url;
  }
}

export function classifyAdDomain(hostname: string, reference = ''): string {
  const host = hostname.toLowerCase();
  const ref = reference.toLowerCase();
  if (host.includes('5gvci.com') || ref.includes('12549053')) {
    return 'Push Script Zone 12549053';
  }
  if (host.includes('asiafilm.org') || host.includes('asiaso.org')) {
    return 'Configured Smart Link / Direct Link';
  }
  if (host.includes('ahuramazda.org')) {
    return 'Social Bar Script';
  }
  if (host.includes('brijmohan.org')) {
    return 'Banner Ad Script';
  }
  return 'Third-Party Network Frame/Script';
}

function notifyAuditUpdated() {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AD_AUDIT_EVENT));
  } catch {}
}

export function recordAdScriptStatus(src: string, status: 'loaded' | 'blocked', slotHint?: string) {
  if (!src) return;
  scriptStatusMap.set(src, status);
  const sig = KNOWN_SIGNATURES.find((s) => src.includes(s.domain) && (src.includes(s.match) || src === s.reference));
  recordAdRuntimeEvent({
    slot: slotHint || sig?.slot || 'DOM Ad Script',
    url: src,
    status,
    targetBlank: false,
  });
}

export function recordAdRuntimeEvent(input: {
  slot: string;
  url: string;
  status: AdAuditStatus;
  targetBlank: boolean;
}) {
  const domain = extractHostname(input.url);
  const entry: AdRuntimeEvent = {
    id: `ad-ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    slot: input.slot,
    domain,
    sourceLabel: 'Configured Source',
    status: input.status,
    targetBlank: input.targetBlank,
    url: input.url,
  };
  runtimeEventsStore.unshift(entry);
  if (runtimeEventsStore.length > 60) {
    runtimeEventsStore.length = 60;
  }
  notifyAuditUpdated();
}

export function attachPassiveAdAuditListeners(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || listenersAttached) return;
  listenersAttached = true;

  const inspectScriptNode = (node: HTMLScriptElement, status: 'loaded' | 'blocked') => {
    const src = node.src || node.getAttribute('src') || '';
    if (!src) return;
    const isAdScript = KNOWN_SIGNATURES.some((sig) => src.includes(sig.domain));
    if (isAdScript) {
      recordAdScriptStatus(src, status);
    }
  };

  window.addEventListener(
    'load',
    (ev) => {
      const target = ev.target;
      if (target instanceof HTMLScriptElement) {
        inspectScriptNode(target, 'loaded');
      }
    },
    true
  );

  window.addEventListener(
    'error',
    (ev) => {
      const target = ev.target;
      if (target instanceof HTMLScriptElement) {
        inspectScriptNode(target, 'blocked');
      }
    },
    true
  );
}

export function scanConfiguredAdSources(): ConfiguredAdSource[] {
  const results: ConfiguredAdSource[] = [];
  const seenRefs = new Set<string>();

  if (typeof document !== 'undefined') {
    const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'));
    for (const script of scripts) {
      const src = script.src || script.getAttribute('src') || '';
      const matched = KNOWN_SIGNATURES.find((sig) => src.includes(sig.match) || src.includes(sig.domain));
      if (!matched) continue;
      seenRefs.add(matched.id);

      const trackedStatus = scriptStatusMap.get(src);
      const status: AdAuditStatus =
        trackedStatus ||
        (script.getAttribute('data-orio-status') === 'blocked'
          ? 'blocked'
          : 'loaded');

      results.push({
        id: matched.id,
        slot: matched.slot,
        domain: extractHostname(src),
        sourceLabel: 'Configured Source',
        classification: matched.classification,
        status,
        elementTag: 'script',
        reference: src,
      });
    }

    const iframes = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[src]'));
    iframes.forEach((frame, idx) => {
      const src = frame.src || frame.getAttribute('src') || '';
      if (!src || src.startsWith('about:') || src.includes(window.location.hostname)) return;
      const host = extractHostname(src);
      results.push({
        id: `dom-iframe-${idx}-${host}`,
        slot: frame.closest('#real-banner-468x60')
          ? 'Sticky 468x60 Banner Iframe'
          : frame.closest('#real-native-banner-wrap')
            ? 'Native Banner Iframe'
            : 'External Ad Iframe',
        domain: host,
        sourceLabel: 'Configured Source',
        classification: classifyAdDomain(host, src),
        status: 'loaded',
        elementTag: 'iframe',
        reference: src,
      });
    });

    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const anchor of links) {
      const href = anchor.href || anchor.getAttribute('href') || '';
      const matched = KNOWN_SIGNATURES.find(
        (sig) => sig.elementTag === 'link' && (href.includes(sig.match) || href.includes(sig.domain))
      );
      if (!matched) continue;
      seenRefs.add(matched.id);
      const lastOpened = runtimeEventsStore.some(
        (ev) => ev.domain === matched.domain && ev.status === 'opened'
      );
      results.push({
        id: matched.id,
        slot: matched.slot,
        domain: matched.domain,
        sourceLabel: 'Configured Source',
        classification: matched.classification,
        status: lastOpened ? 'opened' : 'configured',
        elementTag: 'link',
        targetBlank: anchor.target === '_blank',
        reference: href,
      });
    }
  }

  for (const sig of KNOWN_SIGNATURES) {
    if (seenRefs.has(sig.id)) continue;
    const recentEvent = runtimeEventsStore.find(
      (ev) => ev.url === sig.reference || ev.domain === sig.domain
    );
    results.push({
      id: sig.id,
      slot: sig.slot,
      domain: sig.domain,
      sourceLabel: 'Configured Source',
      classification: sig.classification,
      status: recentEvent ? recentEvent.status : 'configured',
      elementTag: sig.elementTag,
      targetBlank: sig.targetBlank,
      reference: sig.reference,
    });
  }

  return results;
}

export function getAdAuditSnapshot(): AdAuditSnapshot {
  return {
    generatedAt: new Date().toISOString(),
    notice:
      'All entries represent Configured Source endpoints only (not verified final advertisers), as external ad networks rotate campaigns dynamically.',
    configuredSources: scanConfiguredAdSources(),
    runtimeEvents: [...runtimeEventsStore],
  };
}

export function isAdDebugQueryEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('addebug') === '1';
  } catch {
    return false;
  }
}
