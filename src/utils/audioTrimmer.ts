export const MAX_RINGTONE_CLIP_SECONDS = 30;
export const MIN_RINGTONE_CLIP_SECONDS = 1;

const IDB_NAME = 'oriolivecall_media_db';
const IDB_STORE = 'custom_ringtones';
const IDB_ACTIVE_KEY = 'active_ringtone_audio';

function openRingtoneIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveRingtoneDataToIdb(dataUrl: string): Promise<boolean> {
  try {
    const db = await openRingtoneIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, IDB_ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadRingtoneDataFromIdb(): Promise<string | null> {
  try {
    const db = await openRingtoneIdb();
    const val = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_ACTIVE_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

export async function clearRingtoneDataFromIdb(): Promise<void> {
  try {
    const db = await openRingtoneIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

function getAudioContextClass(): typeof AudioContext {
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    throw new Error('Audio editing is not supported in this browser.');
  }
  return Ctx;
}

export function formatAudioTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function decodeAudioFromArrayBuffer(data: ArrayBuffer): Promise<AudioBuffer> {
  const Ctx = getAudioContextClass();
  const ctx = new Ctx();
  try {
    const bufferCopy = data.slice(0);
    return await ctx.decodeAudioData(bufferCopy);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function decodeAudioFromFile(file: File): Promise<AudioBuffer> {
  const arr = await file.arrayBuffer();
  return decodeAudioFromArrayBuffer(arr);
}

export async function decodeAudioFromUrl(url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not download audio preview for trimming.');
  }
  const arr = await res.arrayBuffer();
  return decodeAudioFromArrayBuffer(arr);
}

export function getAudioDurationFromUrl(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Audio metadata load timeout'));
    }, 10000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Could not read audio metadata'));
    };
    audio.src = url;
  });
}

export function computeWaveformPeaks(buffer: AudioBuffer, bars = 54): number[] {
  const channelData = buffer.getChannelData(0);
  const channel2 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const totalSamples = channelData.length;
  const blockSize = Math.max(1, Math.floor(totalSamples / bars));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 120));
    for (let j = start; j < end; j += step) {
      const sample = channel2
        ? (Math.abs(channelData[j]) + Math.abs(channel2[j])) * 0.5
        : Math.abs(channelData[j]);
      if (sample > peak) peak = sample;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.12, Math.min(1, p / maxPeak)));
}

export function generateFallbackWaveformPeaks(bars = 54): number[] {
  const arr: number[] = [];
  for (let i = 0; i < bars; i++) {
    const wave =
      0.35 +
      0.4 * Math.abs(Math.sin(i * 0.42)) +
      0.22 * Math.abs(Math.cos(i * 0.91));
    arr.push(Math.max(0.15, Math.min(0.95, wave)));
  }
  return arr;
}

function writeAsciiString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMonoPcm16Wav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const byteLength = 44 + numSamples * 2;
  const arrayBuffer = new ArrayBuffer(byteLength);
  const view = new DataView(arrayBuffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode audio clip.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read audio clip.'));
    reader.readAsDataURL(blob);
  });
}

export async function trimAudioBufferToWav(
  buffer: AudioBuffer,
  startSec: number,
  clipLengthSec: number
): Promise<{
  dataUrl: string;
  blob: Blob;
  actualDuration: number;
  startSec: number;
  sampleRate: number;
}> {
  const safeDuration = Math.max(0.5, buffer.duration);
  const clampedStart = Math.max(0, Math.min(startSec, Math.max(0, safeDuration - 0.5)));
  const maxAvailable = Math.max(0.5, safeDuration - clampedStart);
  const actualDuration = Math.min(
    MAX_RINGTONE_CLIP_SECONDS,
    Math.max(0.5, Math.min(clipLengthSec, maxAvailable))
  );

  // Compact sample rate so even a 30s trimmed clip fits comfortably in localStorage AND IndexedDB
  const targetSampleRate = actualDuration > 22 ? 12000 : actualDuration > 14 ? 16000 : 22050;
  const frameCount = Math.max(1, Math.ceil(actualDuration * targetSampleRate));

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  let monoSamples: Float32Array;
  if (OfflineCtx) {
    const offline = new OfflineCtx(1, frameCount, targetSampleRate);
    const source = offline.createBufferSource();
    source.buffer = buffer;

    const gain = offline.createGain();
    const fade = Math.min(0.08, actualDuration * 0.1);
    gain.gain.setValueAtTime(0.001, 0);
    gain.gain.linearRampToValueAtTime(1, fade);
    gain.gain.setValueAtTime(1, Math.max(fade, actualDuration - fade));
    gain.gain.linearRampToValueAtTime(0.001, actualDuration);

    source.connect(gain);
    gain.connect(offline.destination);
    source.start(0, clampedStart, actualDuration);

    const rendered = await offline.startRendering();
    monoSamples = rendered.getChannelData(0);
  } else {
    // Fallback linear resample when OfflineAudioContext is unavailable
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const srcRate = buffer.sampleRate;
    const startIdx = Math.floor(clampedStart * srcRate);
    monoSamples = new Float32Array(frameCount);
    const ratio = srcRate / targetSampleRate;
    for (let i = 0; i < frameCount; i++) {
      const idx = Math.min(ch0.length - 1, startIdx + Math.floor(i * ratio));
      monoSamples[i] = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
    }
  }

  const blob = encodeMonoPcm16Wav(monoSamples, targetSampleRate);
  const dataUrl = await blobToDataUrl(blob);

  return {
    dataUrl,
    blob,
    actualDuration,
    startSec: clampedStart,
    sampleRate: targetSampleRate,
  };
}
