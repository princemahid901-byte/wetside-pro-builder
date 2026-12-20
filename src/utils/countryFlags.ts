export interface CountryInfo {
  name: string;
  iso2: string;
  flag: string;
  languageName: string;
  languageCode: string;
  aliases?: string[];
}

export const COUNTRY_CATALOG: CountryInfo[] = [
  { name: 'Bangladesh', iso2: 'bd', flag: '🇧🇩', languageName: 'Bengali', languageCode: 'bn-BD', aliases: ['bd'] },
  { name: 'India', iso2: 'in', flag: '🇮🇳', languageName: 'Hindi', languageCode: 'hi-IN', aliases: ['in', 'bharat'] },
  { name: 'Pakistan', iso2: 'pk', flag: '🇵🇰', languageName: 'Urdu', languageCode: 'ur-PK', aliases: ['pk'] },
  { name: 'United States', iso2: 'us', flag: '🇺🇸', languageName: 'English', languageCode: 'en-US', aliases: ['usa', 'us', 'america', 'united states of america'] },
  { name: 'United Kingdom', iso2: 'gb', flag: '🇬🇧', languageName: 'English', languageCode: 'en-GB', aliases: ['uk', 'britain', 'great britain', 'england'] },
  { name: 'Canada', iso2: 'ca', flag: '🇨🇦', languageName: 'English / French', languageCode: 'en-CA', aliases: ['ca'] },
  { name: 'Australia', iso2: 'au', flag: '🇦🇺', languageName: 'English', languageCode: 'en-AU', aliases: ['au'] },
  { name: 'New Zealand', iso2: 'nz', flag: '🇳🇿', languageName: 'English', languageCode: 'en-NZ', aliases: ['nz'] },
  { name: 'Saudi Arabia', iso2: 'sa', flag: '🇸🇦', languageName: 'Arabic', languageCode: 'ar-SA', aliases: ['ksa', 'sa'] },
  { name: 'United Arab Emirates', iso2: 'ae', flag: '🇦🇪', languageName: 'Arabic', languageCode: 'ar-AE', aliases: ['uae', 'dubai'] },
  { name: 'Qatar', iso2: 'qa', flag: '🇶🇦', languageName: 'Arabic', languageCode: 'ar-QA', aliases: ['qa'] },
  { name: 'Kuwait', iso2: 'kw', flag: '🇰🇼', languageName: 'Arabic', languageCode: 'ar-KW', aliases: ['kw'] },
  { name: 'Oman', iso2: 'om', flag: '🇴🇲', languageName: 'Arabic', languageCode: 'ar-OM', aliases: ['om'] },
  { name: 'Bahrain', iso2: 'bh', flag: '🇧🇭', languageName: 'Arabic', languageCode: 'ar-BH', aliases: ['bh'] },
  { name: 'Egypt', iso2: 'eg', flag: '🇪🇬', languageName: 'Arabic', languageCode: 'ar-EG', aliases: ['eg'] },
  { name: 'Jordan', iso2: 'jo', flag: '🇯🇴', languageName: 'Arabic', languageCode: 'ar-JO', aliases: ['jo'] },
  { name: 'Lebanon', iso2: 'lb', flag: '🇱🇧', languageName: 'Arabic', languageCode: 'ar-LB', aliases: ['lb'] },
  { name: 'Iraq', iso2: 'iq', flag: '🇮🇶', languageName: 'Arabic', languageCode: 'ar-IQ', aliases: ['iq'] },
  { name: 'Morocco', iso2: 'ma', flag: '🇲🇦', languageName: 'Arabic', languageCode: 'ar-MA', aliases: ['ma'] },
  { name: 'Malaysia', iso2: 'my', flag: '🇲🇾', languageName: 'Malay', languageCode: 'ms-MY', aliases: ['my'] },
  { name: 'Singapore', iso2: 'sg', flag: '🇸🇬', languageName: 'English', languageCode: 'en-SG', aliases: ['sg'] },
  { name: 'Indonesia', iso2: 'id', flag: '🇮🇩', languageName: 'Indonesian', languageCode: 'id-ID', aliases: ['id'] },
  { name: 'Japan', iso2: 'jp', flag: '🇯🇵', languageName: 'Japanese', languageCode: 'ja-JP', aliases: ['jp'] },
  { name: 'South Korea', iso2: 'kr', flag: '🇰🇷', languageName: 'Korean', languageCode: 'ko-KR', aliases: ['korea', 'kr', 'republic of korea'] },
  { name: 'China', iso2: 'cn', flag: '🇨🇳', languageName: 'Mandarin Chinese', languageCode: 'cmn-CN', aliases: ['cn', 'prc'] },
  { name: 'Taiwan', iso2: 'tw', flag: '🇹🇼', languageName: 'Traditional Chinese', languageCode: 'zh-TW', aliases: ['tw'] },
  { name: 'Hong Kong', iso2: 'hk', flag: '🇭🇰', languageName: 'Cantonese / English', languageCode: 'zh-HK', aliases: ['hk'] },
  { name: 'Thailand', iso2: 'th', flag: '🇹🇭', languageName: 'Thai', languageCode: 'th-TH', aliases: ['th'] },
  { name: 'Vietnam', iso2: 'vn', flag: '🇻🇳', languageName: 'Vietnamese', languageCode: 'vi-VN', aliases: ['vn', 'viet nam'] },
  { name: 'Philippines', iso2: 'ph', flag: '🇵🇭', languageName: 'Filipino', languageCode: 'fil-PH', aliases: ['ph'] },
  { name: 'Myanmar', iso2: 'mm', flag: '🇲🇲', languageName: 'Burmese', languageCode: 'my-MM', aliases: ['mm', 'burma'] },
  { name: 'Cambodia', iso2: 'kh', flag: '🇰🇭', languageName: 'Khmer', languageCode: 'km-KH', aliases: ['kh'] },
  { name: 'Nepal', iso2: 'np', flag: '🇳🇵', languageName: 'Nepali', languageCode: 'ne-NP', aliases: ['np'] },
  { name: 'Sri Lanka', iso2: 'lk', flag: '🇱🇰', languageName: 'Sinhala / Tamil', languageCode: 'si-LK', aliases: ['lk'] },
  { name: 'Maldives', iso2: 'mv', flag: '🇲🇻', languageName: 'Dhivehi', languageCode: 'dv-MV', aliases: ['mv'] },
  { name: 'Bhutan', iso2: 'bt', flag: '🇧🇹', languageName: 'Dzongkha', languageCode: 'dz-BT', aliases: ['bt'] },
  { name: 'Germany', iso2: 'de', flag: '🇩🇪', languageName: 'German', languageCode: 'de-DE', aliases: ['de', 'deutschland'] },
  { name: 'France', iso2: 'fr', flag: '🇫🇷', languageName: 'French', languageCode: 'fr-FR', aliases: ['fr'] },
  { name: 'Italy', iso2: 'it', flag: '🇮🇹', languageName: 'Italian', languageCode: 'it-IT', aliases: ['it'] },
  { name: 'Spain', iso2: 'es', flag: '🇪🇸', languageName: 'Spanish', languageCode: 'es-ES', aliases: ['es'] },
  { name: 'Portugal', iso2: 'pt', flag: '🇵🇹', languageName: 'Portuguese', languageCode: 'pt-PT', aliases: ['pt'] },
  { name: 'Brazil', iso2: 'br', flag: '🇧🇷', languageName: 'Portuguese', languageCode: 'pt-BR', aliases: ['br'] },
  { name: 'Mexico', iso2: 'mx', flag: '🇲🇽', languageName: 'Spanish', languageCode: 'es-MX', aliases: ['mx'] },
  { name: 'Argentina', iso2: 'ar', flag: '🇦🇷', languageName: 'Spanish', languageCode: 'es-AR', aliases: ['ar'] },
  { name: 'Colombia', iso2: 'co', flag: '🇨🇴', languageName: 'Spanish', languageCode: 'es-CO', aliases: ['co'] },
  { name: 'Chile', iso2: 'cl', flag: '🇨🇱', languageName: 'Spanish', languageCode: 'es-CL', aliases: ['cl'] },
  { name: 'Peru', iso2: 'pe', flag: '🇵🇪', languageName: 'Spanish', languageCode: 'es-PE', aliases: ['pe'] },
  { name: 'Russia', iso2: 'ru', flag: '🇷🇺', languageName: 'Russian', languageCode: 'ru-RU', aliases: ['ru', 'russian federation'] },
  { name: 'Ukraine', iso2: 'ua', flag: '🇺🇦', languageName: 'Ukrainian', languageCode: 'uk-UA', aliases: ['ua'] },
  { name: 'Turkey', iso2: 'tr', flag: '🇹🇷', languageName: 'Turkish', languageCode: 'tr-TR', aliases: ['tr', 'turkiye', 'türkiye'] },
  { name: 'Iran', iso2: 'ir', flag: '🇮🇷', languageName: 'Persian', languageCode: 'fa-IR', aliases: ['ir', 'persia'] },
  { name: 'Netherlands', iso2: 'nl', flag: '🇳🇱', languageName: 'Dutch', languageCode: 'nl-NL', aliases: ['nl', 'holland'] },
  { name: 'Belgium', iso2: 'be', flag: '🇧🇪', languageName: 'Dutch / French', languageCode: 'nl-BE', aliases: ['be'] },
  { name: 'Switzerland', iso2: 'ch', flag: '🇨🇭', languageName: 'German / French / Italian', languageCode: 'de-CH', aliases: ['ch'] },
  { name: 'Austria', iso2: 'at', flag: '🇦🇹', languageName: 'German', languageCode: 'de-AT', aliases: ['at'] },
  { name: 'Sweden', iso2: 'se', flag: '🇸🇪', languageName: 'Swedish', languageCode: 'sv-SE', aliases: ['se'] },
  { name: 'Norway', iso2: 'no', flag: '🇳🇴', languageName: 'Norwegian', languageCode: 'nb-NO', aliases: ['no'] },
  { name: 'Denmark', iso2: 'dk', flag: '🇩🇰', languageName: 'Danish', languageCode: 'da-DK', aliases: ['dk'] },
  { name: 'Finland', iso2: 'fi', flag: '🇫🇮', languageName: 'Finnish', languageCode: 'fi-FI', aliases: ['fi'] },
  { name: 'Poland', iso2: 'pl', flag: '🇵🇱', languageName: 'Polish', languageCode: 'pl-PL', aliases: ['pl'] },
  { name: 'Greece', iso2: 'gr', flag: '🇬🇷', languageName: 'Greek', languageCode: 'el-GR', aliases: ['gr'] },
  { name: 'Ireland', iso2: 'ie', flag: '🇮🇪', languageName: 'English / Irish', languageCode: 'en-IE', aliases: ['ie'] },
  { name: 'Nigeria', iso2: 'ng', flag: '🇳🇬', languageName: 'English', languageCode: 'en-NG', aliases: ['ng'] },
  { name: 'South Africa', iso2: 'za', flag: '🇿🇦', languageName: 'English', languageCode: 'en-ZA', aliases: ['za'] },
  { name: 'Kenya', iso2: 'ke', flag: '🇰🇪', languageName: 'Swahili / English', languageCode: 'sw-KE', aliases: ['ke'] },
  { name: 'Ghana', iso2: 'gh', flag: '🇬🇭', languageName: 'English', languageCode: 'en-GH', aliases: ['gh'] },
];

const GLOBAL_KEYS = new Set(['all', 'global', 'worldwide', 'international', 'anywhere', '']);

const COUNTRY_LOOKUP = new Map<string, CountryInfo>();
for (const entry of COUNTRY_CATALOG) {
  COUNTRY_LOOKUP.set(entry.name.toLowerCase(), entry);
  if (entry.aliases) {
    for (const alias of entry.aliases) {
      COUNTRY_LOOKUP.set(alias.toLowerCase(), entry);
    }
  }
}

export function findCountryInfo(country?: string | null): CountryInfo | null {
  if (!country) return null;
  const cleaned = country.trim().toLowerCase();
  if (GLOBAL_KEYS.has(cleaned)) return null;
  return COUNTRY_LOOKUP.get(cleaned) || null;
}

export function getCountryIsoCode(country?: string | null): string | null {
  return findCountryInfo(country)?.iso2 || null;
}

export function getCountryFlag(country?: string | null): string {
  const info = findCountryInfo(country);
  if (info) return info.flag;
  if (!country) return '🌍';
  const cleaned = country.trim().toLowerCase();
  if (GLOBAL_KEYS.has(cleaned)) return '🌍';
  if (/^[\u{1F1E6}-\u{1F1FF}]{2}/u.test(country.trim())) {
    return country.trim().slice(0, 4);
  }
  return '🌍';
}

export function formatCountryWithFlag(country?: string | null, globalLabel = 'Worldwide'): string {
  const raw = (country || '').trim();
  const cleaned = raw.toLowerCase();
  if (GLOBAL_KEYS.has(cleaned)) {
    return `🌍 ${raw && cleaned !== 'all' ? raw : globalLabel}`;
  }
  const info = findCountryInfo(raw);
  if (info) {
    return `${info.flag} ${info.name}`;
  }
  return `🌍 ${raw}`;
}

export function getCountryLanguageInfo(
  country?: string | null,
  fallbackUiLang: 'en' | 'bn' = 'en'
): { languageName: string; languageCode: string } {
  const info = findCountryInfo(country);
  if (info) {
    return { languageName: info.languageName, languageCode: info.languageCode };
  }
  if (fallbackUiLang === 'bn') {
    return { languageName: 'Bengali', languageCode: 'bn-BD' };
  }
  return { languageName: 'English', languageCode: 'en-US' };
}

/**
 * Lightweight script-based language detector for multilingual AI replies & TTS.
 * Falls back to the partner country's primary language or UI language.
 */
export function detectTextLanguageCode(
  text: string,
  partnerCountry?: string | null,
  fallbackUiLang: 'en' | 'bn' = 'en'
): { languageCode: string; languageName: string } {
  const sample = (text || '').trim();
  if (/[\u0980-\u09FF]/.test(sample)) return { languageCode: 'bn-BD', languageName: 'Bengali' };
  if (/[\u0900-\u097F]/.test(sample)) return { languageCode: 'hi-IN', languageName: 'Hindi' };
  if (/[\u0600-\u06FF]/.test(sample)) return { languageCode: 'ar-SA', languageName: 'Arabic' };
  if (/[\u3040-\u30FF]/.test(sample)) return { languageCode: 'ja-JP', languageName: 'Japanese' };
  if (/[\uAC00-\uD7AF]/.test(sample)) return { languageCode: 'ko-KR', languageName: 'Korean' };
  if (/[\u4E00-\u9FFF]/.test(sample)) return { languageCode: 'cmn-CN', languageName: 'Mandarin Chinese' };
  if (/[\u0400-\u04FF]/.test(sample)) return { languageCode: 'ru-RU', languageName: 'Russian' };
  if (/[\u0E00-\u0E7F]/.test(sample)) return { languageCode: 'th-TH', languageName: 'Thai' };
  if (/[\u0D80-\u0DFF]/.test(sample)) return { languageCode: 'si-LK', languageName: 'Sinhala' };
  if (/[\u0B80-\u0BFF]/.test(sample)) return { languageCode: 'ta-IN', languageName: 'Tamil' };
  if (/[\u0370-\u03FF]/.test(sample)) return { languageCode: 'el-GR', languageName: 'Greek' };
  if (/[\u0590-\u05FF]/.test(sample)) return { languageCode: 'he-IL', languageName: 'Hebrew' };
  return getCountryLanguageInfo(partnerCountry, fallbackUiLang);
}
