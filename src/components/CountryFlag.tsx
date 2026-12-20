import React, { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { getCountryFlag, getCountryIsoCode } from '../utils/countryFlags';

interface CountryFlagProps {
  country?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountryFlagProps['size']>, string> = {
  xs: 'w-4 h-3 rounded-[2px]',
  sm: 'w-5 h-3.5 rounded-[3px]',
  md: 'w-6 h-4 rounded-[3px]',
  lg: 'w-7 h-5 rounded-[4px]',
};

/**
 * Renders a crisp real country flag image (works on Windows/Chrome where Unicode
 * flag emojis degrade to two-letter codes like "BD" or "US"), falling back to
 * the emoji or globe icon for Worldwide/Global or offline cases.
 */
export const CountryFlag: React.FC<CountryFlagProps> = ({
  country,
  size = 'sm',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const iso2 = getCountryIsoCode(country);

  useEffect(() => {
    setImgError(false);
  }, [iso2]);

  if (!iso2) {
    return (
      <Globe
        className={`inline-block shrink-0 text-purple-300 ${
          size === 'lg' ? 'w-5 h-5' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5'
        } ${className}`}
        aria-label="Worldwide"
      />
    );
  }

  if (imgError) {
    return (
      <span className={`inline-block leading-none shrink-0 ${className}`} aria-label={country || iso2}>
        {getCountryFlag(country)}
      </span>
    );
  }

  return (
    <img
      src={`https://flagcdn.com/w40/${iso2}.png`}
      srcSet={`https://flagcdn.com/w80/${iso2}.png 2x`}
      alt={`${country || iso2.toUpperCase()} flag`}
      loading="lazy"
      decoding="async"
      onError={() => setImgError(true)}
      className={`inline-block object-cover shrink-0 ring-1 ring-white/20 shadow-sm ${SIZE_CLASSES[size]} ${className}`}
    />
  );
};
