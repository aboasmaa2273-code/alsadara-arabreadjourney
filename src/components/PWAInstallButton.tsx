import { useState } from 'react';
import { Download, Laptop, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'hero';
}

export function PWAInstallButton({ variant = 'navbar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) return;
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'hero'
            ? 'inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-amber-950 bg-amber-300 hover:bg-amber-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
            : 'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>تثبيت كتطبيق</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden text-right">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="font-display font-bold text-base text-slate-900">
                تثبيت منصة تحدي الصدارة كتطبيق
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-slate-700 leading-relaxed">
              <p className="text-slate-600">
                يمكنك تثبيت المنصة على شاشتك الرئيسية لتعمل كتطبيق مستقل بسرعة فائقة وعلى شبكة المدرسة:
              </p>

              {isIOS ? (
                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-emerald-950">
                    <Smartphone className="w-4 h-4 text-emerald-700" />
                    <span>على أجهزة iPhone و iPad (متصفح Safari)</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-slate-700">
                    <li>افتح المنصة في متصفح <strong>Safari</strong> مباشرة.</li>
                    <li>اضغط على زر <strong>المشاركة</strong> في شريط المتصفح.</li>
                    <li>اختر <strong>إضافة إلى الصفحة الرئيسية (Add to Home Screen)</strong> ثم <strong>إضافة</strong>.</li>
                  </ol>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <Smartphone className="w-4 h-4 text-emerald-700" />
                      <span>على هواتف Android والتابلت (Chrome)</span>
                    </div>
                    <p>
                      اضغط على قائمة المتصفح (⋮) في الأعلى ثم اختر <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <Tablet className="w-4 h-4 text-sky-700" />
                      <span>على أجهزة iPhone و iPad (Safari)</span>
                    </div>
                    <p>
                      اضغط على زر <strong>المشاركة</strong> ثم اختر <strong>إضافة إلى الصفحة الرئيسية</strong>.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <Laptop className="w-4 h-4 text-amber-700" />
                      <span>على الحاسوب (Windows / Mac عبر Chrome أو Edge)</span>
                    </div>
                    <p>
                      اضغط على أيقونة التثبيت في شريط العنوان أعلى المتصفح، أو من القائمة اختر <strong>تثبيت «تحدي الصدارة»</strong>.
                    </p>
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                فهمت، إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
