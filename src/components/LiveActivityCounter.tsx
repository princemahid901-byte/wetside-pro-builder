import React, { useState, useEffect, useRef } from 'react';
import { Activity, TrendingUp, TrendingDown } from 'lucide-react';

interface LiveActivityCounterProps {
  lang: 'en' | 'bn';
  className?: string;
  realCount?: number;
}

export const LiveActivityCounter: React.FC<LiveActivityCounterProps> = ({
  lang,
  className = '',
  realCount,
}) => {
  const [count, setCount] = useState<number>(() => {
    if (typeof realCount === 'number' && Number.isFinite(realCount)) {
      return realCount;
    }
    return 248; // Sensible realistic baseline
  });
  const [trend, setTrend] = useState<'up' | 'down' | 'stable'>('stable');
  const prevCountRef = useRef(count);
  const lowBandwidthRef = useRef(false);

  useEffect(() => {
    const onLowBw = (ev: Event) => {
      lowBandwidthRef.current = Boolean((ev as CustomEvent<{ low?: boolean }>).detail?.low);
    };
    window.addEventListener('orio-low-bandwidth', onLowBw);
    return () => window.removeEventListener('orio-low-bandwidth', onLowBw);
  }, []);

  useEffect(() => {
    if (typeof realCount === 'number' && Number.isFinite(realCount) && realCount > 0) {
      if (realCount !== count) {
        setTrend(realCount > count ? 'up' : 'down');
        prevCountRef.current = count;
        setCount(realCount);
      }
      return;
    }

    // Natural oscillation loop (rises and falls naturally every 6-14 seconds, step -3 to +4)
    const intervalTime = Math.floor(6000 + Math.random() * 8000);
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (lowBandwidthRef.current) return;

      setCount((prev) => {
        // Random step between -3 and +4
        const deltaOptions = [-3, -2, -1, 1, 2, 3, 4];
        const step = deltaOptions[Math.floor(Math.random() * deltaOptions.length)];
        const next = Math.max(120, Math.min(650, prev + step));
        
        if (next > prev) {
          setTrend('up');
        } else if (next < prev) {
          setTrend('down');
        } else {
          setTrend('stable');
        }
        prevCountRef.current = prev;
        return next;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }, [realCount]);

  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm text-[#0F172A] dark:text-white transition-all select-none ${className}`}
      title={
        lang === 'bn'
          ? 'OrioLiveCall-এ বর্তমান অনলাইন ও লাইভ সেশনের আনুমানিক সংখ্যা'
          : 'Estimated active online & live session participants on OrioLiveCall'
      }
    >
      {/* Emerald blinking live pulse */}
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
      </span>

      {/* Counter with tabular numbers */}
      <div className="flex items-center gap-1 text-xs font-bold tracking-tight">
        <span className="font-mono tabular-nums text-[#0F172A] dark:text-emerald-400 font-extrabold text-[12.5px]">
          {count.toLocaleString()}
        </span>
        <span className="text-[11px] font-semibold text-[#334155] dark:text-slate-300">
          {lang === 'bn' ? 'সক্রিয়' : 'Active'}
        </span>
      </div>

      {/* Trend indicator */}
      {trend === 'up' && (
        <span className="text-emerald-600 dark:text-emerald-400 text-[10px] font-bold flex items-center" title="Trending up">
          ▲
        </span>
      )}
      {trend === 'down' && (
        <span className="text-amber-600 dark:text-amber-400 text-[10px] font-bold flex items-center" title="Trending down">
          ▼
        </span>
      )}
    </div>
  );
};
