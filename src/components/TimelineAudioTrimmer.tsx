import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, MoveHorizontal, Scissors } from 'lucide-react';
import { formatAudioTime } from '../utils/audioTrimmer';

interface TimelineAudioTrimmerProps {
  peaks: number[];
  durationSec: number;
  startSec: number;
  endSec: number;
  maxClipSec?: number;
  minClipSec?: number;
  playheadSec?: number | null;
  onChangeRange: (nextStart: number, nextEnd: number) => void;
  onScrubStart?: () => void;
}

type DragMode = 'left' | 'right' | 'window' | null;

const round1 = (v: number) => Math.round(v * 10) / 10;

export const TimelineAudioTrimmer: React.FC<TimelineAudioTrimmerProps> = ({
  peaks,
  durationSec,
  startSec,
  endSec,
  maxClipSec = 30,
  minClipSec = 1,
  playheadSec = null,
  onChangeRange,
  onScrubStart,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragMode, setDragMode] = useState<DragMode>(null);
  const dragModeRef = useRef<DragMode>(null);
  const didDragRef = useRef(false);
  const dragOriginRef = useRef<{
    clientX: number;
    startSec: number;
    endSec: number;
    width: number;
  }>({ clientX: 0, startSec: 0, endSec: 0, width: 1 });

  const safeDur = Math.max(1, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1);
  const clampedMin = Math.min(minClipSec, safeDur);
  const clampedMax = Math.min(maxClipSec, safeDur);
  const safeStart = Math.max(0, Math.min(startSec, Math.max(0, safeDur - clampedMin)));
  const safeEnd = Math.max(safeStart + clampedMin, Math.min(endSec, safeDur));
  const clipLen = Math.max(clampedMin, safeEnd - safeStart);

  // Keep latest props in refs so window-level drag listeners never read stale closures
  const latestRef = useRef({ safeDur, clampedMin, clampedMax, onChangeRange });
  latestRef.current = { safeDur, clampedMin, clampedMax, onChangeRange };

  const leftPct = (safeStart / safeDur) * 100;
  const widthPct = Math.max(6, ((safeEnd - safeStart) / safeDur) * 100);
  const clampedLeftPct = Math.min(leftPct, Math.max(0, 100 - widthPct));
  const playheadPct =
    playheadSec !== null && Number.isFinite(playheadSec)
      ? Math.max(0, Math.min(100, (playheadSec / safeDur) * 100))
      : null;

  const applyDragDelta = useCallback((clientX: number) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const { safeDur: dur, clampedMin: minLen, clampedMax: maxLen, onChangeRange: emit } = latestRef.current;
    const { clientX: origX, startSec: origStart, endSec: origEnd, width } = dragOriginRef.current;
    if (Math.abs(clientX - origX) > 2) didDragRef.current = true;
    const deltaSec = ((clientX - origX) / Math.max(1, width)) * dur;

    if (mode === 'left') {
      const nextStart = Math.max(0, Math.min(origStart + deltaSec, origEnd - minLen));
      let nextEnd = origEnd;
      if (nextEnd - nextStart > maxLen) {
        nextEnd = Math.min(dur, nextStart + maxLen);
      }
      emit(round1(nextStart), round1(nextEnd));
      return;
    }

    if (mode === 'right') {
      const nextEnd = Math.min(dur, Math.max(origEnd + deltaSec, origStart + minLen));
      let nextStart = origStart;
      if (nextEnd - nextStart > maxLen) {
        nextStart = Math.max(0, nextEnd - maxLen);
      }
      emit(round1(nextStart), round1(nextEnd));
      return;
    }

    if (mode === 'window') {
      const span = Math.min(maxLen, Math.max(minLen, origEnd - origStart));
      const maxWindowStart = Math.max(0, dur - span);
      const nextStart = Math.max(0, Math.min(origStart + deltaSec, maxWindowStart));
      emit(round1(nextStart), round1(nextStart + span));
    }
  }, []);

  const stopDrag = useCallback(() => {
    if (dragModeRef.current !== null) {
      dragModeRef.current = null;
      setDragMode(null);
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 60);
    }
  }, []);

  // Global listeners guarantee dragging NEVER breaks when cursor/finger leaves the handle or bar
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragModeRef.current) return;
      applyDragDelta(e.clientX);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!dragModeRef.current || e.touches.length === 0) return;
      applyDragDelta(e.touches[0].clientX);
    };
    const onEnd = () => stopDrag();

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [applyDragDelta, stopDrag]);

  const beginDrag = (mode: DragMode, clientX: number, e?: React.SyntheticEvent) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    e?.stopPropagation();
    onScrubStart?.();
    didDragRef.current = false;
    dragModeRef.current = mode;
    setDragMode(mode);
    dragOriginRef.current = {
      clientX,
      startSec: safeStart,
      endSec: safeEnd,
      width: rect.width,
    };
  };

  const handleTrackTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragModeRef.current || didDragRef.current) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const tappedSec = ratio * safeDur;
    const span = Math.min(clampedMax, Math.max(clampedMin, clipLen));
    const nextStart = Math.max(0, Math.min(tappedSec - span / 2, Math.max(0, safeDur - span)));
    onScrubStart?.();
    onChangeRange(round1(nextStart), round1(nextStart + span));
  };

  const handleSnapDuration = (seconds: number) => {
    onScrubStart?.();
    const targetSpan = Math.min(seconds, maxClipSec, safeDur);
    let nextStart = safeStart;
    if (nextStart + targetSpan > safeDur) {
      nextStart = Math.max(0, safeDur - targetSpan);
    }
    onChangeRange(round1(nextStart), round1(nextStart + targetSpan));
  };

  const handleNudge = (deltaSec: number) => {
    onScrubStart?.();
    const span = Math.min(clampedMax, Math.max(clampedMin, clipLen));
    const maxStart = Math.max(0, safeDur - span);
    const nextStart = Math.max(0, Math.min(safeStart + deltaSec, maxStart));
    onChangeRange(round1(nextStart), round1(nextStart + span));
  };

  const handleStartSlider = (val: number) => {
    onScrubStart?.();
    const nextStart = Math.max(0, Math.min(val, safeDur - clampedMin));
    let nextEnd = safeEnd;
    if (nextEnd < nextStart + clampedMin) nextEnd = Math.min(safeDur, nextStart + clampedMin);
    if (nextEnd - nextStart > clampedMax) nextEnd = Math.min(safeDur, nextStart + clampedMax);
    onChangeRange(round1(nextStart), round1(nextEnd));
  };

  const handleEndSlider = (val: number) => {
    onScrubStart?.();
    const nextEnd = Math.max(clampedMin, Math.min(val, safeDur));
    let nextStart = safeStart;
    if (nextStart > nextEnd - clampedMin) nextStart = Math.max(0, nextEnd - clampedMin);
    if (nextEnd - nextStart > clampedMax) nextStart = Math.max(0, nextEnd - clampedMax);
    onChangeRange(round1(nextStart), round1(nextEnd));
  };

  const bars = peaks.length > 0 ? peaks : Array.from({ length: 52 }, () => 0.45);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const isNear15 = Math.abs(clipLen - Math.min(15, safeDur)) < 0.4;
  const isNear30 = Math.abs(clipLen - Math.min(30, safeDur)) < 0.4;

  return (
    <div className="p-3.5 rounded-2xl bg-white border border-[#CBD5E1] space-y-3 text-[#0F172A] select-none">
      {/* Clean time ruler */}
      <div className="flex items-center justify-between text-[10px] font-mono font-semibold text-[#334155] px-2">
        {ticks.map((t) => (
          <span key={t}>{formatAudioTime(t * safeDur)}</span>
        ))}
      </div>

      {/* Waveform Timeline with Movable Selection Box ("ঘরের মতো") */}
      <div
        ref={trackRef}
        onClick={handleTrackTap}
        className="relative h-24 mx-3 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] overflow-visible cursor-pointer touch-none"
      >
        {/* Background waveform bars (inside box = bold dark, outside box = faded/cut out) */}
        <div className="absolute inset-0 rounded-xl overflow-hidden flex items-center justify-between gap-[2px] px-2 pointer-events-none">
          {bars.map((peak, idx) => {
            const barTime = (idx / Math.max(1, bars.length - 1)) * safeDur;
            const inRange = barTime >= safeStart && barTime <= safeEnd;
            const pct = Math.max(18, Math.min(90, Math.round(peak * 90)));
            return (
              <div
                key={idx}
                style={{ height: `${pct}%` }}
                className={`flex-1 rounded-full transition-colors duration-75 ${
                  inRange ? 'bg-[#0F172A]' : 'bg-slate-300/70'
                }`}
              />
            );
          })}
        </div>

        {/* Dimmed cut-out masks outside the box */}
        <div
          style={{ width: `${clampedLeftPct}%` }}
          className="absolute inset-y-0 left-0 rounded-l-xl bg-white/75 pointer-events-none"
        />
        <div
          style={{ left: `${Math.min(100, clampedLeftPct + widthPct)}%`, right: 0 }}
          className="absolute inset-y-0 rounded-r-xl bg-white/75 pointer-events-none"
        />

        {/* Framed Draggable Selection Box ("ঘরের মতো ফ্রেম") */}
        <div
          style={{
            left: `${clampedLeftPct}%`,
            width: `${Math.min(100 - clampedLeftPct, widthPct)}%`,
          }}
          onPointerDown={(e) => beginDrag('window', e.clientX, e)}
          onTouchStart={(e) => {
            if (e.touches.length > 0) beginDrag('window', e.touches[0].clientX, e);
          }}
          className={`absolute inset-y-0 rounded-lg border-[3px] border-[#0F172A] bg-emerald-500/15 shadow-[0_4px_14px_rgba(15,23,42,0.2)] cursor-grab active:cursor-grabbing touch-none flex items-start justify-center ${
            dragMode === 'window' ? 'ring-2 ring-emerald-500' : ''
          }`}
          title="Drag box left or right to pick any song line"
        >
          {/* Centered top drag grip badge */}
          <div className="mt-1 px-1.5 py-0.5 rounded-md bg-[#0F172A] text-white text-[9px] font-bold flex items-center gap-0.5 pointer-events-none shadow-sm whitespace-nowrap">
            <MoveHorizontal className="w-2.5 h-2.5" />
            <span>{clipLen.toFixed(0)}s</span>
          </div>

          {/* Left Resize Handle — wide touch target */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim start handle"
            aria-valuemin={0}
            aria-valuemax={Math.round(safeDur)}
            aria-valuenow={Math.round(safeStart)}
            onPointerDown={(e) => beginDrag('left', e.clientX, e)}
            onTouchStart={(e) => {
              if (e.touches.length > 0) beginDrag('left', e.touches[0].clientX, e);
            }}
            className="absolute -left-3 inset-y-[-4px] w-5 rounded-l-lg bg-[#0F172A] hover:bg-emerald-700 flex items-center justify-center cursor-ew-resize touch-none shadow-md z-10"
            title="Drag left edge to cut start"
          >
            <div className="flex flex-col gap-1 pointer-events-none">
              <span className="w-0.5 h-2.5 rounded-full bg-white" />
              <span className="w-0.5 h-2.5 rounded-full bg-white" />
            </div>
          </div>

          {/* Right Resize Handle — wide touch target */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim end handle"
            aria-valuemin={0}
            aria-valuemax={Math.round(safeDur)}
            aria-valuenow={Math.round(safeEnd)}
            onPointerDown={(e) => beginDrag('right', e.clientX, e)}
            onTouchStart={(e) => {
              if (e.touches.length > 0) beginDrag('right', e.touches[0].clientX, e);
            }}
            className="absolute -right-3 inset-y-[-4px] w-5 rounded-r-lg bg-[#0F172A] hover:bg-emerald-700 flex items-center justify-center cursor-ew-resize touch-none shadow-md z-10"
            title="Drag right edge to cut end"
          >
            <div className="flex flex-col gap-1 pointer-events-none">
              <span className="w-0.5 h-2.5 rounded-full bg-white" />
              <span className="w-0.5 h-2.5 rounded-full bg-white" />
            </div>
          </div>
        </div>

        {/* Live Playhead Line */}
        {playheadPct !== null && (
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute inset-y-0 w-[2px] bg-emerald-600 shadow-[0_0_6px_rgba(5,150,105,0.75)] pointer-events-none z-20"
          />
        )}
      </div>

      {/* High-contrast Timestamp Readouts */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono font-bold">
        <span className="px-2 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A]">
          Start {formatAudioTime(safeStart)}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-[#0F172A] text-white">
          Selected {clipLen.toFixed(1)}s / {maxClipSec}s
        </span>
        <span className="px-2 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A]">
          End {formatAudioTime(safeEnd)}
        </span>
      </div>

      {/* Direct Left (Start) & Right (End) Precision Cut Sliders — 100% reliable on every device */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
        <label className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-[#334155]">
            <span>Left Cut (Start)</span>
            <span className="font-mono text-[#0F172A]">{formatAudioTime(safeStart)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, round1(safeDur - clampedMin))}
            step={0.1}
            value={safeStart}
            onChange={(e) => handleStartSlider(Number(e.target.value))}
            aria-label="Start cut slider"
            className="w-full h-2 accent-[#0F172A] cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-[#334155]">
            <span>Right Cut (End)</span>
            <span className="font-mono text-[#0F172A]">{formatAudioTime(safeEnd)}</span>
          </div>
          <input
            type="range"
            min={clampedMin}
            max={safeDur}
            step={0.1}
            value={safeEnd}
            onChange={(e) => handleEndSlider(Number(e.target.value))}
            aria-label="End cut slider"
            className="w-full h-2 accent-emerald-700 cursor-pointer"
          />
        </label>
      </div>

      {/* Tactile Controls: Left -1s | 15s Box | 30s Box | Right +1s */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          disabled={safeStart <= 0}
          onClick={() => handleNudge(-1)}
          className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>-1s</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSnapDuration(15)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1 cursor-pointer ${
              isNear15
                ? 'bg-[#0F172A] text-white border-[#0F172A]'
                : 'bg-white hover:bg-slate-100 text-[#0F172A] border-[#CBD5E1]'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span>15s</span>
          </button>
          <button
            type="button"
            onClick={() => handleSnapDuration(30)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1 cursor-pointer ${
              isNear30
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span>{Math.min(maxClipSec, Math.round(safeDur))}s</span>
          </button>
        </div>

        <button
          type="button"
          disabled={safeEnd >= safeDur}
          onClick={() => handleNudge(1)}
          className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
        >
          <span>+1s</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
