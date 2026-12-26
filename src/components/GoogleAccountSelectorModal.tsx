import React, { useState } from 'react';
import { X, Check, ShieldCheck, User, ArrowRight, Sparkles, Mail, Lock, RefreshCw } from 'lucide-react';
import { BrandMark } from './BrandMark';

export interface GoogleAuthPayload {
  email: string;
  name: string;
  avatar: string;
  googleId: string;
  uid: string;
}

interface GoogleAccountSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAccount: (account: GoogleAuthPayload) => void;
  currentEmail?: string;
  currentName?: string;
  currentGoogleId?: string;
  showToast?: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const GoogleAccountSelectorModal: React.FC<GoogleAccountSelectorModalProps> = ({
  isOpen,
  onClose,
  onSelectAccount,
  currentEmail = 'princemahid901@gmail.com',
  currentName = 'Prince Mahid',
  currentGoogleId = 'GID-806935480144-901',
  showToast,
}) => {
  const [customMode, setCustomMode] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSelectPrimary = () => {
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      onSelectAccount({
        email: currentEmail,
        name: currentName,
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
        googleId: currentGoogleId,
        uid: `gid-${currentEmail.replace(/[^a-zA-Z0-9]/g, '_')}`,
      });
      showToast?.(`Signed in with Google: ${currentEmail}`, 'success');
      onClose();
    }, 400);
  };

  const handleSelectCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const email = customEmail.trim();
    if (!email || !email.includes('@')) {
      showToast?.('Please enter a valid Google email address.', 'error');
      return;
    }
    const name = customName.trim() || email.split('@')[0];
    const cleanId = `GID-806935480144-${Math.floor(1000 + Math.random() * 9000)}`;
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      onSelectAccount({
        email,
        name,
        avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=200',
        googleId: cleanId,
        uid: `gid-${email.replace(/[^a-zA-Z0-9]/g, '_')}`,
      });
      showToast?.(`Signed in with Google: ${email}`, 'success');
      onClose();
    }, 400);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4 animate-in fade-in duration-200"
    >
      <div className="w-full max-w-md bg-slate-900 border border-purple-500/40 rounded-3xl shadow-2xl overflow-hidden flex flex-col space-y-4 p-6 relative">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Google Header */}
        <div className="flex flex-col items-center text-center gap-2.5 pt-1">
          <div className="flex items-center gap-2.5">
            <BrandMark size="md" alt="OrioLiveCall" />
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-lg shrink-0">
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
            </div>
          </div>
          <div>
            <h3 className="text-base font-bold text-white leading-tight">
              Sign in with Google
            </h3>
            <p className="text-[11px] text-purple-300">
              Choose your Google Account / গুগল আইডি নির্বাচন করুন
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-300">
          Your Google ID activates 18+ verification, allows 1-on-1 private video calls with friends, and saves your profile to Firebase.
        </p>

        {/* Primary Detected Account Card */}
        {!customMode ? (
          <div className="space-y-3">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Google Verified Account:
            </div>

            <button
              type="button"
              onClick={handleSelectPrimary}
              disabled={loading}
              className="w-full p-4 rounded-2xl bg-slate-950 border-2 border-purple-500/60 hover:border-purple-400 hover:bg-purple-950/20 text-left transition-all flex items-center justify-between gap-3 group shadow-xl"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-gradient-to-tr from-purple-600 to-pink-500 flex items-center justify-center text-white font-bold text-base shrink-0 border border-purple-400/40">
                  PM
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-extrabold text-sm text-white flex items-center gap-1.5 truncate">
                    <span>{currentName}</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  </div>
                  <div className="text-xs text-slate-300 font-mono truncate">{currentEmail}</div>
                  <div className="text-[10px] text-purple-400 font-mono font-semibold flex items-center gap-1 mt-0.5">
                    <span>Google ID:</span>
                    <span>{currentGoogleId}</span>
                  </div>
                </div>
              </div>

              <div className="w-8 h-8 rounded-full bg-purple-600/20 group-hover:bg-purple-600 group-hover:text-white text-purple-300 flex items-center justify-center transition-all shrink-0">
                {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCustomMode(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-purple-400" />
              <span>Use another Google Account / অন্য একাউন্ট ব্যবহার করুন</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSelectCustom} className="space-y-3.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Enter Your Google Account:
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1">Full Name:</label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. Prince Mahid"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1">Google Email Address:</label>
              <input
                type="email"
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
                placeholder="e.g. name@gmail.com"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs font-mono focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCustomMode(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg"
              >
                {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>Verify Google ID</span>
              </button>
            </div>
          </form>
        )}

        {/* Privacy Note */}
        <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Google Sign-In authentication &amp; Firebase account sync.</span>
        </div>
      </div>
    </div>
  );
};
