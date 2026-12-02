import { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, X } from 'lucide-react';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description: string;
}

export function ShareModal({ isOpen, onClose, title, description }: ShareModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
  const shareText = `${title}\n${description}`;
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(shareText);

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title,
          text: description,
          url: shareUrl,
        });
      } catch {
        // user dismissed share sheet
      }
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback ignored
    }
  };

  const socialChannels = [
    {
      name: 'واتساب (WhatsApp)',
      href: `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`,
      className: 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100',
    },
    {
      name: 'تيليجرام (Telegram)',
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
      className: 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100',
    },
    {
      name: 'إكس (X / Twitter)',
      href: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
      className: 'bg-slate-100 border-slate-300 text-slate-900 hover:bg-slate-200',
    },
    {
      name: 'فيسبوك (Facebook)',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      className: 'bg-indigo-50 border-indigo-200 text-indigo-950 hover:bg-indigo-100',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden text-right">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display font-bold text-base text-slate-900">مشاركة رابط المنصة</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          <p className="text-slate-600 leading-relaxed">
            شارك رابط منصة «{title}» مع الطلبة وأولياء الأمور والمعلمين عبر تطبيقات التواصل الاجتماعي:
          </p>

          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <input
              type="text"
              readOnly
              dir="ltr"
              value={shareUrl}
              className="flex-1 bg-transparent text-xs font-mono-num text-slate-700 focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white font-semibold rounded-lg shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ الرابط'}</span>
            </button>
          </div>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold rounded-xl cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>مشاركة سريعة عبر تطبيقات الجهاز</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {socialChannels.map((ch) => (
              <a
                key={ch.name}
                href={ch.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex items-center justify-between px-3.5 py-2.5 border rounded-xl font-semibold transition-colors ${ch.className}`}
              >
                <span>{ch.name}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-60" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
