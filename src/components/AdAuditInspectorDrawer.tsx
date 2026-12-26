import React, { useState, useEffect, useCallback } from 'react';
import { X, RefreshCw, Copy, Check, ShieldAlert, Terminal } from 'lucide-react';
import {
  AD_AUDIT_EVENT,
  AdAuditSnapshot,
  getAdAuditSnapshot,
} from '../utils/adAudit';

interface AdAuditInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
}

const STATUS_BADGE_STYLES: Record<string, string> = {
  loaded:
    'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60',
  opened:
    'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700/60',
  blocked:
    'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700/60',
  configured:
    'bg-slate-100 text-[#0F172A] border-[#CBD5E1] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
};

export const AdAuditInspectorDrawer: React.FC<AdAuditInspectorDrawerProps> = ({
  open,
  onClose,
}) => {
  const [snapshot, setSnapshot] = useState<AdAuditSnapshot>(() => getAdAuditSnapshot());
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(() => {
    setSnapshot(getAdAuditSnapshot());
  }, []);

  useEffect(() => {
    if (!open) return;
    refresh();
    const onUpdate = () => refresh();
    window.addEventListener(AD_AUDIT_EVENT, onUpdate);
    return () => window.removeEventListener(AD_AUDIT_EVENT, onUpdate);
  }, [open, refresh]);

  if (!open) return null;

  const handleCopyReport = async () => {
    const text = JSON.stringify(snapshot, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
      } catch {}
    }
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-label="Ad Network and Source Inspector"
      className="fixed bottom-4 right-4 z-[110] w-[calc(100vw-2rem)] max-w-2xl max-h-[82dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 shadow-2xl text-[#0F172A] dark:text-slate-100 overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#CBD5E1] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0F172A] dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-white truncate">
              Ad Network &amp; Source Inspector (Admin / Debug Only)
            </h2>
            <p className="text-[11px] text-[#334155] dark:text-slate-300 truncate">
              Read-only audit • ?addebug=1 or window.__orioAdAudit()
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={refresh}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Rescan</span>
          </button>
          <button
            type="button"
            onClick={handleCopyReport}
            className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] dark:bg-indigo-600 hover:opacity-90 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Report'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ad Inspector"
            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 overflow-y-auto space-y-4 text-xs">
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 flex items-start gap-2 text-[#0F172A] dark:text-amber-100">
          <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>{snapshot.notice}</span>
        </div>

        {/* Table 1: Configured Source Inventory */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A] dark:text-slate-200">
              Configured Source Inventory ({snapshot.configuredSources.length})
            </h3>
            <span className="text-[11px] font-mono text-[#334155] dark:text-slate-400">
              No fake ads • Passive scan
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#CBD5E1] dark:border-slate-800">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-[#CBD5E1] dark:border-slate-800 text-[11px] text-[#334155] dark:text-slate-300">
                  <th className="py-2 px-3 font-bold">Slot</th>
                  <th className="py-2 px-3 font-bold">Network / Domain</th>
                  <th className="py-2 px-3 font-bold">Label</th>
                  <th className="py-2 px-3 font-bold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#CBD5E1] dark:divide-slate-800 bg-white dark:bg-slate-900">
                {snapshot.configuredSources.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 px-3 align-top">
                      <div className="font-bold text-[#0F172A] dark:text-white">{item.slot}</div>
                      <div className="text-[11px] text-[#334155] dark:text-slate-300">
                        {item.classification}
                      </div>
                    </td>
                    <td className="py-2 px-3 align-top font-mono text-[11px] text-[#0F172A] dark:text-slate-200">
                      <div>{item.domain}</div>
                      {item.targetBlank !== undefined && (
                        <div className="text-[10px] text-[#334155] dark:text-slate-400">
                          target=&quot;_blank&quot;: {item.targetBlank ? 'yes' : 'no'}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 align-top text-[11px] font-semibold text-[#334155] dark:text-slate-300 whitespace-nowrap">
                      {item.sourceLabel}
                    </td>
                    <td className="py-2 px-3 align-top whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                          STATUS_BADGE_STYLES[item.status] || STATUS_BADGE_STYLES.configured
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Table 2: Safe Runtime Audit Log */}
        <div className="space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A] dark:text-slate-200">
            Runtime Trigger Log ({snapshot.runtimeEvents.length})
          </h3>
          {snapshot.runtimeEvents.length === 0 ? (
            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 text-[11px] text-[#334155] dark:text-slate-300">
              No ad script load/block or Smart Link click events captured since page load yet. Events log automatically when a script finishes loading/blocking or when you click a sponsored button.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#CBD5E1] dark:border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-[#CBD5E1] dark:border-slate-800 text-[11px] text-[#334155] dark:text-slate-300">
                    <th className="py-2 px-3 font-bold">Time</th>
                    <th className="py-2 px-3 font-bold">Slot</th>
                    <th className="py-2 px-3 font-bold">Domain</th>
                    <th className="py-2 px-3 font-bold">_blank</th>
                    <th className="py-2 px-3 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#CBD5E1] dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {snapshot.runtimeEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 px-3 font-mono text-[10px] text-[#334155] dark:text-slate-300 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[#0F172A] dark:text-white">
                        {ev.slot}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#0F172A] dark:text-slate-200">
                        {ev.domain}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#334155] dark:text-slate-300">
                        {ev.targetBlank ? 'yes' : 'no'}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                            STATUS_BADGE_STYLES[ev.status] || STATUS_BADGE_STYLES.configured
                          }`}
                        >
                          {ev.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
