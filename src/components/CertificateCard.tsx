import { useState } from 'react';
import { Award, CheckCircle2, Crown, Printer, Star, Trophy, X } from 'lucide-react';
import type { Certificate } from '../types';

export interface CertificateHolderInfo {
  full_name: string;
  grade_name?: string;
  section?: string;
  school_name?: string;
  is_external?: boolean | number;
  platform_name?: string;
}

interface CertificateCardProps {
  certificate: Certificate;
  student: CertificateHolderInfo;
}

export function CertificateCard({ certificate, student }: CertificateCardProps) {
  const isGrandJourney = certificate.cert_type === 'journey';
  const displaySchool = student.school_name || 'مدرسة الصدارة';
  const displayPlatform = student.platform_name || 'مداد MIDAD – رحلتي في تحدي القراءة العربي';
  const issuedDate = new Date(certificate.issued_at).toLocaleDateString('ar-AE', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  if (isGrandJourney) {
    return (
      <div className="bg-[#FFFCF4] border-[6px] border-double border-amber-700 rounded-3xl p-6 sm:p-10 text-center space-y-6 shadow-md relative overflow-hidden">
        <div className="border border-amber-700/25 rounded-2xl p-6 sm:p-10 bg-white/85 space-y-6">
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold text-amber-800">{displaySchool}</p>
            <p className="text-xs font-medium text-emerald-900">{displayPlatform}</p>
          </div>

          <div className="w-20 h-20 mx-auto rounded-2xl bg-amber-700 text-white flex items-center justify-center shadow-sm">
            <Trophy className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold tracking-wide text-amber-800">
              وسام التميّز الختامي · أبطال الصدارة
            </p>
            <h2 className="font-display font-extrabold text-2xl sm:text-4xl text-slate-950">
              شهادة الإنجاز لجميع الجوازات الخمسة
            </h2>
          </div>

          <p className="text-sm sm:text-base text-slate-700 max-w-xl mx-auto leading-relaxed">
            بكل فخر واعتزاز، تتقدّم إدارة المدرسة وأسرة اللغة العربية بمنح هذه الشهادة التقديرية الكبرى للطالب/ـة البطل/ـة:
          </p>

          <div className="py-2 px-6 inline-block border-b-2 border-amber-600/60">
            <p className="font-display font-extrabold text-2xl sm:text-3xl text-emerald-950">
              {student.full_name}
            </p>
          </div>

          <p className="text-xs sm:text-sm text-slate-700">
            <span>المدرسة: <strong>{displaySchool}</strong></span>
            <span className="mx-2 text-slate-400">·</span>
            <span>الصف: <strong>{certificate.grade_name || student.grade_name}</strong></span>
            {!student.is_external && student.section && (
              <>
                <span className="mx-2 text-slate-400">·</span>
                <span>الشعبة: <strong>{student.section}</strong></span>
              </>
            )}
          </p>

          <p className="text-sm sm:text-base text-slate-800 max-w-2xl mx-auto leading-relaxed">
            تقديرًا لإتمامه/ـا جميع <strong>الجوازات القرائية الخمسة</strong> بنجاح واقتدار، وإثرائه/ـا لحصيلته/ـا اللغوية والفكرية في مسيرة تحدي القراءة العربي.
          </p>

          <div className="grid grid-cols-5 gap-2 max-w-md mx-auto pt-2">
            {[1, 2, 3, 4, 5].map((num) => (
              <div
                key={num}
                className="bg-emerald-900 text-white rounded-xl py-2 px-1 text-center space-y-0.5 border border-amber-500/40"
              >
                <CheckCircle2 className="w-4 h-4 text-amber-300 mx-auto" />
                <p className="font-mono-num text-[11px] font-bold">جواز {num}</p>
              </div>
            ))}
          </div>

          <div className="pt-6 border-t border-amber-900/15 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span>تاريخ الإصدار: {issuedDate}</span>
            <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
              <Crown className="w-4 h-4 text-amber-700" />
              <span>فارس تحدي أبطال الصدارة</span>
            </span>
            <span className="font-mono-num">رمز التحقق: {certificate.verification_code}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FAFDFB] border-[6px] border-double border-emerald-900 rounded-3xl p-6 sm:p-10 text-center space-y-6 shadow-md relative overflow-hidden">
      <div className="border border-emerald-900/20 rounded-2xl p-6 sm:p-10 bg-white space-y-5">
        <div className="space-y-1">
          <p className="text-xs sm:text-sm font-bold text-emerald-900">{displaySchool}</p>
          <p className="text-xs font-medium text-slate-600">{displayPlatform}</p>
        </div>

        <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-900 text-amber-300 flex items-center justify-center shadow-sm">
          <Award className="w-9 h-9" />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-bold text-amber-800">تشجيعًا للتميّز والمثابرة القرائية</p>
          <h2 className="font-display font-extrabold text-2xl sm:text-4xl text-slate-950">
            شهادة شكر وتقدير
          </h2>
        </div>

        <p className="text-sm sm:text-base text-slate-700 max-w-xl mx-auto leading-relaxed">
          تتقدّم إدارة المدرسة وأسرة اللغة العربية بجزيل الشكر والتقدير إلى الطالب/ـة المبدع/ـة:
        </p>

        <div className="py-2 px-6 inline-block border-b-2 border-emerald-800/40">
          <p className="font-display font-extrabold text-2xl sm:text-3xl text-emerald-950">
            {student.full_name}
          </p>
        </div>

        <p className="text-xs sm:text-sm text-slate-700">
          <span>المدرسة: <strong>{displaySchool}</strong></span>
          <span className="mx-2 text-slate-400">·</span>
          <span>الصف: <strong>{certificate.grade_name || student.grade_name}</strong></span>
          {!student.is_external && student.section && (
            <>
              <span className="mx-2 text-slate-400">·</span>
              <span>الشعبة: <strong>{student.section}</strong></span>
            </>
          )}
        </p>

        <div className="max-w-xl mx-auto bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3.5 text-sm sm:text-base text-emerald-950 leading-relaxed">
          تقديرًا لجهوده/ـا المتميزة وإتمامه/ـا بنجاح جميع متطلبات:
          <strong className="block font-display text-lg text-emerald-900 mt-1">
            «{certificate.achievement_name}»
          </strong>
        </div>

        <p className="text-xs text-slate-600">
          سائلين الله له/ـا دوام التفوق ومواصلة التألق في بقية الجوازات القرائية.
        </p>

        <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>تاريخ الإصدار: {issuedDate}</span>
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-900">
            <Star className="w-4 h-4 fill-amber-500 text-amber-600" />
            <span>إنجاز قرائي معتمد</span>
          </span>
          <span className="font-mono-num">رمز التحقق: {certificate.verification_code}</span>
        </div>
      </div>
    </div>
  );
}

interface CertificateModalProps {
  certificates: Certificate[];
  student: CertificateHolderInfo;
  initialIndex?: number;
  headline?: string;
  onClose: () => void;
}

export function CertificateModal({
  certificates,
  student,
  initialIndex = 0,
  headline,
  onClose,
}: CertificateModalProps) {
  const [activeIdx, setActiveIdx] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, certificates.length - 1))
  );

  if (certificates.length === 0) return null;
  const activeCert = certificates[activeIdx] || certificates[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs overflow-y-auto p-4 sm:p-6 flex items-start sm:items-center justify-center print-cert-overlay"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-4xl space-y-4 my-auto">
        <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-base sm:text-lg text-slate-900">
              {headline ||
                (activeCert.cert_type === 'journey'
                  ? 'تهانينا! تم إصدار شهادة الإنجاز لجميع الجوازات الخمسة'
                  : 'تهانينا! صدرت لك شهادة شكر وتقدير')}
            </h3>
            <p className="text-xs text-slate-600">
              يمكنك معاينة الشهادة وطباعتها أو حفظها بصيغة PDF للاحتفاظ بها.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة / حفظ الشهادة</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="w-4 h-4" />
              <span>إغلاق</span>
            </button>
          </div>
        </div>

        {certificates.length > 1 && (
          <div className="no-print flex flex-wrap items-center gap-2 bg-white/95 border border-slate-200 rounded-xl p-2">
            {certificates.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  idx === activeIdx
                    ? c.cert_type === 'journey'
                      ? 'bg-amber-700 text-white'
                      : 'bg-emerald-800 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.cert_type === 'journey' ? 'شهادة الإنجاز لجميع الجوازات الخمسة' : `شهادة شكر وتقدير · ${c.achievement_name}`}
              </button>
            ))}
          </div>
        )}

        <CertificateCard certificate={activeCert} student={student} />
      </div>
    </div>
  );
}
