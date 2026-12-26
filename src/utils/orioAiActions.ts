export type OrioUiAction =
  | {
      type: 'navigate';
      tab: string;
      subMode?: 'audio' | 'video' | 'call_logs' | 'ringtone_picker';
      label?: string;
    }
  | {
      type: 'theme';
      mode: 'toggle' | 'light' | 'dark';
    }
  | {
      type: 'media';
      control:
        | 'toggle-mute'
        | 'mute'
        | 'unmute'
        | 'toggle-camera'
        | 'camera-on'
        | 'camera-off';
    }
  | { type: 'open_multi_select' }
  | { type: 'open_ringtone_picker' }
  | {
      type: 'fill_field';
      field:
        | 'search'
        | 'profile_search'
        | 'friend_search'
        | 'direct_friend_id'
        | 'display_name';
      value: string;
    }
  | { type: 'close_page' };

export const VOICE_LANGUAGE_OPTIONS = [
  { code: 'auto', label: 'Auto (All Languages)' },
  { code: 'en-US', label: 'English' },
  { code: 'bn-BD', label: 'বাংলা (Bengali)' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'ar-SA', label: 'العربية (Arabic)' },
  { code: 'es-ES', label: 'Español (Spanish)' },
  { code: 'fr-FR', label: 'Français (French)' },
  { code: 'ur-PK', label: 'اردو (Urdu)' },
  { code: 'pt-BR', label: 'Português' },
  { code: 'id-ID', label: 'Bahasa Indonesia' },
  { code: 'tr-TR', label: 'Türkçe' },
  { code: 'ja-JP', label: '日本語' },
  { code: 'ko-KR', label: '한국어' },
  { code: 'zh-CN', label: '中文' },
] as const;

export function detectSpeechLanguageTag(
  text: string,
  fallback: 'en' | 'bn' = 'en'
): string {
  const s = String(text || '').trim();
  if (/[\u0980-\u09FF]/.test(s)) return 'bn-BD';
  if (/[\u0900-\u097F]/.test(s)) return 'hi-IN';
  if (/[\u0600-\u06FF]/.test(s)) return 'ar-SA';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh-CN';
  if (/[\u3040-\u30FF]/.test(s)) return 'ja-JP';
  if (/[\uAC00-\uD7AF]/.test(s)) return 'ko-KR';
  if (/[\u0400-\u04FF]/.test(s)) return 'ru-RU';
  if (/[ñáéíóúü¿¡]/i.test(s) || /\b(hola|gracias|página|cerrar|llamar|mensajes|quién)\b/i.test(s)) {
    return 'es-ES';
  }
  if (/\b(bonjour|merci|fermer|ouvrir|qui est|appel)\b/i.test(s)) {
    return 'fr-FR';
  }
  if (/\b(kemon|tumi|apnar|koro|korbo|kothay|bangla|ke|malik|bhaiya|ami|amar)\b/i.test(s)) {
    return 'bn-BD';
  }
  return fallback === 'bn' ? 'bn-BD' : 'en-US';
}

/**
 * Strict gate: OrioAIHelp must NEVER close, exit, redirect away from, or unload
 * the current browser page/tab automatically. Only explicit user commands like
 * "close my page" or "আপনার পেজটি ক্লোজ করেন" may attempt a safe close.
 */
export function isExplicitClosePageCommand(raw: string): boolean {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return false;
  const patterns: RegExp[] = [
    /\b(close|exit|shut)\s+(my|this|the)?\s*(web\s*)?(page|tab|window|site)\b/i,
    /\b(please\s+)?close\s+(my|this|the)\s+(page|tab)\b/i,
    /(আপনার|এই|আমার)?\s*(পেজটি?|ওয়েবপেজ|ট্যাবটি?)\s*(ক্লোজ|বন্ধ)\s*(করেন|করুন|করো|করে দিন)/i,
    /(পেজ|ট্যাব)\s*(ক্লোজ|বন্ধ)\s*(করেন|করুন|করো)/i,
    /(इस\s*)?(पेज|टैब)\s*(को\s*)?(बंद|क्लोज़)\s*(करो|करें|कर दीजिए)/i,
    /\b(cerrar|cierra)\s+(esta|la|mi)\s+(página|pestaña)\b/i,
    /(أغلق|إغلاق|اقفل)\s+(هذه\s+)?(الصفحة|التبويب)/i,
    /\b(fermer|ferme)\s+(cette|la)\s+(page|onglet)\b/i,
  ];
  return patterns.some((re) => re.test(q));
}

export function isOwnerAttributionQuestion(raw: string): boolean {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return false;
  const enMatch =
    /\b(who\s+(is\s+)?(the\s+)?(owner|creator|founder|developer|admin|maker|author)|who\s+(owns|created|made|built|founded)\s+(this|the|orio|oriolivecall|app|website|site|platform)?|owner\s+name|creator\s+name)\b/i.test(
      q
    );
  const bnMatch =
    /(মালিক\s*কে|অনার\s*কে|ওনার\s*কে|কে\s*(তৈরি|বানিয়েছে|বানিয়েছে|বানাইছে|করেছে)|প্রতিষ্ঠাতা\s*কে|ক্রিয়েটর\s*কে|ক্রিয়েটর\s*কে|কার\s*(ওয়েবসাইট|ওয়েবসাইট|অ্যাপ))/i.test(
      q
    );
  const hiMatch =
    /(मालिक\s*कौन|किसने\s*(बनाया|तैयार\s*किया)|ओनर\s*कौन)/i.test(q);
  const arMatch = /(من\s*(هو\s*)?(المالك|صاحب|مؤسس|أنشأ|صنع))/i.test(q);
  const esMatch = /(quién\s*(es\s*(el\s*)?(dueño|propietario|creador)|creó|hizo))/i.test(q);
  return enMatch || bnMatch || hiMatch || arMatch || esMatch;
}

export function buildOwnerReplyForText(
  questionText: string,
  fallbackLang: 'en' | 'bn' = 'en'
): string {
  const tag = detectSpeechLanguageTag(questionText, fallbackLang);
  if (tag.startsWith('bn')) {
    return 'আমি **OrioAIHelp**, OrioLiveCall-এর অফিশিয়াল অ্যাসিস্ট্যান্ট। OrioLiveCall-এর মালিক ও নির্মাতা হলেন **princemahid**।';
  }
  if (tag.startsWith('hi')) {
    return 'मैं **OrioAIHelp** हूँ, OrioLiveCall का आधिकारिक सहायक। OrioLiveCall के मालिक और निर्माता **princemahid** हैं।';
  }
  if (tag.startsWith('ar')) {
    return 'أنا **OrioAIHelp**، المساعد الرسمي لمنصة OrioLiveCall. مالك ومنشئ OrioLiveCall هو **princemahid**.';
  }
  if (tag.startsWith('es')) {
    return 'Soy **OrioAIHelp**, el asistente oficial de OrioLiveCall. El propietario y creador de OrioLiveCall es **princemahid**.';
  }
  if (tag.startsWith('fr')) {
    return 'Je suis **OrioAIHelp**, l’assistant officiel d’OrioLiveCall. Le propriétaire et créateur d’OrioLiveCall est **princemahid**.';
  }
  return 'I am **OrioAIHelp**, the official assistant for OrioLiveCall. The owner and creator of OrioLiveCall is **princemahid**.';
}

export function speakWithSpeechSynthesis(
  text: string,
  preferredLangTag = 'en-US'
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const clean = String(text || '')
      .replace(/\*\*/g, '')
      .replace(/`/g, '')
      .replace(/[#*_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    const detected = preferredLangTag === 'auto'
      ? detectSpeechLanguageTag(clean, 'en')
      : preferredLangTag;
    utterance.lang = detected;
    utterance.rate = 1.02;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      const langPrefix = detected.split('-')[0].toLowerCase();
      const exact = voices.find((v) => v.lang.toLowerCase() === detected.toLowerCase());
      const prefixMatch = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
      if (exact) utterance.voice = exact;
      else if (prefixMatch) utterance.voice = prefixMatch;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // Safe non-fatal fallback if browser blocks synthesis
  }
}

export function stopSpeechSynthesis(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {}
}

export function parseLocalOrioCommand(
  raw: string,
  fallbackLang: 'en' | 'bn' = 'en'
): {
  action?: OrioUiAction;
  instantReply?: string;
  isOwnerQuestion?: boolean;
  closeHelpDrawerOnly?: boolean;
} | null {
  const trimmed = String(raw || '').trim();
  const q = trimmed.toLowerCase();
  if (!q) return null;

  // 1. Explicit browser page/tab close command ONLY
  if (isExplicitClosePageCommand(trimmed)) {
    const tag = detectSpeechLanguageTag(trimmed, fallbackLang);
    return {
      action: { type: 'close_page' },
      instantReply: tag.startsWith('bn')
        ? 'আপনার অনুরোধ অনুযায়ী পেজটি ক্লোজ করার চেষ্টা করছি।'
        : 'Attempting to close this page as you explicitly requested.',
    };
  }

  // 2. Owner attribution question -> always clearly answer "princemahid"
  if (isOwnerAttributionQuestion(trimmed)) {
    return {
      isOwnerQuestion: true,
      instantReply: buildOwnerReplyForText(trimmed, fallbackLang),
    };
  }

  // 3. Drawer-only hide command (does NOT close browser page!)
  if (/^(hide|minimize|close\s+help|close\s+assistant|হাইড\s*করো|অ্যাসিস্ট্যান্ট\s*বন্ধ)$/i.test(q)) {
    return { closeHelpDrawerOnly: true };
  }

  // 4. Open Multi-Select Bar
  if (
    /\b(open|show|enable|start|turn on|toggle)\s+(the\s+)?(multi[\s-]?select|select\s+mode|selection\s+bar|select\s+all\s+and\s+delete|select\s+messages?)\b/i.test(
      q
    ) ||
    /(মাল্টি[\s-]?সিলেক্ট|সিলেক্ট\s*বার|সিলেক্ট\s*অপশন|মেসেজ\s*সিলেক্ট)\s*(খোলো|চালু|অন|ওপেন)/i.test(
      q
    )
  ) {
    return {
      action: { type: 'open_multi_select' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'মেসেজ ও কল রেকর্ডের জন্য **Multi-Select** বার চালু করা হয়েছে।'
          : 'Opened the **Multi-Select** toolbar for messages and call logs.',
    };
  }

  // 5. Open Ringtone Picker
  if (
    /(ringtone\s*picker|change\s+ringtone|call\s+ringtone|friend\s+ringtone|call\s+music|রিংটোন\s*(পিকার|পরিবর্তন|সেট|খোলো|দেখাও))/i.test(
      q
    )
  ) {
    return {
      action: { type: 'open_ringtone_picker' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Ringtone Picker** খোলা হয়েছে। এখান থেকে আপনার পছন্দের রিংটোন বাছাই করতে পারবেন।'
          : 'Opened the **Ringtone Picker** for you.',
    };
  }

  // 6. Theme toggle (Light / Dark)
  if (
    /(light\s*mode|day\s*mode|লাইট\s*মোড|সাদা\s*থিম)/i.test(q) &&
    /(enable|switch|turn|use|set|go|toggle|open|অন|চালু|করো|দাও|যাও)/i.test(q)
  ) {
    return {
      action: { type: 'theme', mode: 'light' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Light Mode** চালু করা হয়েছে।'
          : 'Switched to **Light Mode**.',
    };
  }
  if (
    /(dark\s*mode|night\s*mode|ডার্ক\s*মোড|কালো\s*থিম)/i.test(q) &&
    /(enable|switch|turn|use|set|go|toggle|open|অন|চালু|করো|দাও|যাও)/i.test(q)
  ) {
    return {
      action: { type: 'theme', mode: 'dark' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Dark Mode** চালু করা হয়েছে।'
          : 'Switched to **Dark Mode**.',
    };
  }
  if (/(toggle\s+theme|switch\s+theme|change\s+theme|থিম\s*(পরিবর্তন|চেঞ্জ|বদলাও))/i.test(q)) {
    return {
      action: { type: 'theme', mode: 'toggle' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'অ্যাপের **Theme** পরিবর্তন করা হয়েছে।'
          : 'Toggled the app **Theme**.',
    };
  }

  // 7. Mute / Unmute Mic & Camera Toggle
  if (/(unmute\s*(my\s*)?(mic|microphone|audio)?|আনমিউট|মাইক\s*(চালু|অন))/i.test(q)) {
    return {
      action: { type: 'media', control: 'unmute' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'মাইক্রোফোন **Unmute** করা হয়েছে।'
          : 'Microphone **unmuted**.',
    };
  }
  if (/(mute\s*(my\s*)?(mic|microphone|audio)?|মিউট|মাইক\s*(বন্ধ|অফ))/i.test(q)) {
    return {
      action: { type: 'media', control: 'mute' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'মাইক্রোফোন **Mute** করা হয়েছে।'
          : 'Microphone **muted**.',
    };
  }
  if (/(toggle\s*(my\s*)?(mic|mute)|মাইক\s*টগল)/i.test(q)) {
    return {
      action: { type: 'media', control: 'toggle-mute' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'মাইক্রোফোন অবস্থা পরিবর্তন করা হয়েছে।'
          : 'Toggled microphone mute.',
    };
  }
  if (/(turn\s+off\s+(my\s*)?cam(era)?|camera\s+off|disable\s+cam(era)?|ক্যামেরা\s*(বন্ধ|অফ))/i.test(q)) {
    return {
      action: { type: 'media', control: 'camera-off' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'ক্যামেরা **বন্ধ** করা হয়েছে।'
          : 'Camera turned **off**.',
    };
  }
  if (/(turn\s+on\s+(my\s*)?cam(era)?|camera\s+on|enable\s+cam(era)?|ক্যামেরা\s*(চালু|অন))/i.test(q)) {
    return {
      action: { type: 'media', control: 'camera-on' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'ক্যামেরা **চালু** করা হয়েছে।'
          : 'Camera turned **on**.',
    };
  }
  if (/(toggle\s*(my\s*)?cam(era)?|ক্যামেরা\s*টগল)/i.test(q)) {
    return {
      action: { type: 'media', control: 'toggle-camera' },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? 'ক্যামেরা অবস্থা পরিবর্তন করা হয়েছে।'
          : 'Toggled camera state.',
    };
  }

  // 8. Fill Search / Settings fields
  const fillSearchMatch = trimmed.match(
    /^(?:search\s+(?:friends?\s+for|users?\s+for|profiles?\s+for|for)?|fill\s+search\s+(?:with|for)?|সার্চ\s*(?:করো|করুন)\s*)\s+(.+)$/i
  );
  if (fillSearchMatch && fillSearchMatch[1]) {
    const val = fillSearchMatch[1].trim();
    const isFriend = /friend|user|id|ori-|বন্ধু|ফ্রেন্ড/i.test(trimmed);
    return {
      action: {
        type: 'fill_field',
        field: isFriend ? 'friend_search' : 'profile_search',
        value: val,
      },
      instantReply:
        detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? `সার্চ বক্সে **"${val}"** লেখা হয়েছে।`
          : `Filled search field with **"${val}"**.`,
    };
  }
  const fillNameMatch = trimmed.match(
    /^(?:set|change|update)\s+(?:my\s+)?(?:display\s+)?name\s+to\s+(.+)$/i
  );
  if (fillNameMatch && fillNameMatch[1]) {
    const val = fillNameMatch[1].trim().slice(0, 48);
    return {
      action: { type: 'fill_field', field: 'display_name', value: val },
      instantReply: `Updated your display name field to **${val}**.`,
    };
  }

  // 9. Safe In-App Navigation (Never triggers Smart Link or Push ads)
  const hasNavVerb =
    /(open|go to|show|take me to|navigate|switch to|start|launch|visit|খোলো|খুলে দাও|যাও|দেখাও|নিয়ে যাও|ওপেন করো|শুরু করো)/i.test(
      q
    );
  if (hasNavVerb) {
    if (/(call\s*logs?|call\s*history|কল\s*লগ|কল\s*হিস্টোরি|কল\s*হিস্ট্রি)/i.test(q)) {
      return {
        action: { type: 'navigate', tab: 'messages', subMode: 'call_logs', label: 'Call Logs' },
        instantReply: detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Call Logs & History** খোলা হয়েছে।'
          : 'Opened **Call Logs & History**.',
      };
    }
    if (/(audio\s*call|voice\s*call|অডিও\s*কল|ভয়েস\s*কল)/i.test(q)) {
      return {
        action: { type: 'navigate', tab: 'chat', subMode: 'audio', label: 'Audio Call' },
        instantReply: detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Audio Call** পেজ খোলা হয়েছে।'
          : 'Opened **Audio Call** view inside OrioLiveCall.',
      };
    }
    if (/(video\s*call|live\s*call|call\s*page|ভিডিও\s*কল|কল\s*পেজ)/i.test(q)) {
      return {
        action: { type: 'navigate', tab: 'chat', subMode: 'video', label: 'Video Call' },
        instantReply: detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
          ? '**Video Call** পেজ খোলা হয়েছে।'
          : 'Opened **Video Call** view inside OrioLiveCall.',
      };
    }
    const routes: Array<{ re: RegExp; tab: string; label: string }> = [
      { re: /(message|chat\s*inbox|inbox|মেসেজ|ইনবক্স)/i, tab: 'messages', label: 'Messages' },
      { re: /(friend|বন্ধু|ফ্রেন্ডস)/i, tab: 'friends', label: 'Global Friends' },
      { re: /(privacy|security|প্রাইভেসি|নিরাপত্তা)/i, tab: 'privacy-policy', label: 'Privacy Policy' },
      { re: /(guideline|safety\s*rules|গাইডলাইন|নিয়মাবলি)/i, tab: 'guidelines', label: 'Guidelines' },
      { re: /(terms|শর্তাবলী)/i, tab: 'terms', label: 'Terms' },
      { re: /(profile|প্রোফাইল)/i, tab: 'profile', label: 'Profile' },
      { re: /(setting|সেটিংস|সেটিং)/i, tab: 'settings', label: 'Settings' },
      { re: /(notification|নোটিফিকেশন)/i, tab: 'notifications', label: 'Notifications' },
      { re: /(multiplayer|মাল্টিপ্লেয়ার|মাল্টিপ্লেয়ার)/i, tab: 'multiplayer', label: 'Multiplayer Lounge' },
      { re: /(home|হোম)/i, tab: 'home', label: 'Home' },
    ];
    for (const r of routes) {
      if (r.re.test(q)) {
        return {
          action: { type: 'navigate', tab: r.tab, label: r.label },
          instantReply: detectSpeechLanguageTag(trimmed, fallbackLang).startsWith('bn')
            ? `**${r.label}** খোলা হয়েছে।`
            : `Opened **${r.label}**.`,
        };
      }
    }
  }

  return null;
}

export function attemptExplicitPageCloseSafely(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.close();
    return Boolean(window.closed);
  } catch {
    return false;
  }
}
