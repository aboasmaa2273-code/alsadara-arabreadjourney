import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  GraduationCap,
  Heart,
  PenTool,
  PlayCircle,
  Share2,
  Shield,
  UserCheck,
  Volume2,
} from 'lucide-react';
import type { EntryPortal } from '../App';
import type { Badge, Grade, Passport, PlatformSettings, SessionUser } from '../types';
import { getPassportPalette } from '../lib/passportColors';
import { DynamicIcon, HeroFallbackIllustration } from './Icons';
import { PWAInstallButton } from './PWAInstallButton';

interface HomePageProps {
  settings: PlatformSettings;
  grades: Grade[];
  passports: Passport[];
  hemamPassports: Passport[];
  badges: Badge[];
  stats: {
    activeGrades: number;
    totalPassports: number;
    publishedStories: number;
    totalStorySlots: number;
    activeStudents: number;
    completedReads: number;
  };
  user: SessionUser | null;
  onStartJourney: () => void;
  onOpenAuth: (tab: 'student' | 'teacher' | 'leadership' | 'admin') => void;
  onOpenPortal?: (portal: EntryPortal) => void;
  onOpenHemamAuth: () => void;
  onOpenShare: () => void;
  onOpenTour?: () => void;
}

const GOALS_LIST = [
  {
    title: 'الفهم العميق واستنباط الأفكار',
    text: 'تحديد الفكرة الرئيسة والأفكار الفرعية وتتبع الأحداث وتحليل دوافع الشخصيات.',
  },
  {
    title: 'التفكير الناقد والاستنتاج',
    text: 'تفسير الأسباب والنتائج، واستنتاج المعاني غير المباشرة، واختيار الدليل من النص.',
  },
  {
    title: 'إبداء الرأي والربط بالواقع',
    text: 'تكوين رأي شخصي مبرّر ونقد المواقف بأسلوب مهذب وربط القيم المقروءة بالحياة.',
  },
  {
    title: 'التلخيص الذاتي وإثراء المفردات',
    text: 'صياغة ملخصات مترابطة بأسلوب الطالب الخاص وبناء قاموس شخصي في كنز المفردات.',
  },
];

const JOURNEY_STEPS = [
  { step: '01', title: 'اختيار الجواز والقصة', desc: 'تصفح الجوازات الخمسة واختر القصة المناسبة لمستواك.' },
  { step: '02', title: 'القراءة الواعية المريحة', desc: 'اقرأ بتدرج مع حفظ موضعك واكتشاف معاني المفردات.' },
  { step: '03', title: 'التحدي الفكري', desc: 'أجب عن أسئلة الفهم والتحليل والنقد مع تغذية راجعة.' },
  { step: '04', title: 'ركن التلخيص الإلزامي', desc: 'عبّر عن القصة بأسلوبك وفق معايير التقييم الـ 20.' },
  { step: '05', title: 'الإنجاز والشهادة', desc: 'اجمع النقاط والأوسمة وافتح الجواز التالي حتى التتويج.' },
];

const PASSPORT_LEVEL_LABELS = [
  'الجواز الأول',
  'الجواز الثاني',
  'الجواز الثالث',
  'الجواز الرابع',
  'الجواز الخامس',
];

const JOURNEY_CARD_STYLES = [
  { bg: 'bg-[#E6F4EC]', border: 'border-[#8AC9A6]', stepColor: '#0F5132' },
  { bg: 'bg-[#E4F2FB]', border: 'border-[#89C2E8]', stepColor: '#0369A1' },
  { bg: 'bg-[#FEF3DB]', border: 'border-[#E6BE6C]', stepColor: '#92400E' },
  { bg: 'bg-[#FDECE4]', border: 'border-[#E7A688]', stepColor: '#9A3412' },
  { bg: 'bg-[#ECEBFF]', border: 'border-[#A7A3EE]', stepColor: '#3730A3' },
];

const BADGE_CARD_STYLES = [
  { bg: 'bg-[#E6F4EC]', border: 'border-[#8AC9A6]' },
  { bg: 'bg-[#E4F2FB]', border: 'border-[#89C2E8]' },
  { bg: 'bg-[#FEF3DB]', border: 'border-[#E6BE6C]' },
  { bg: 'bg-[#FDECE4]', border: 'border-[#E7A688]' },
  { bg: 'bg-[#ECEBFF]', border: 'border-[#A7A3EE]' },
];

export function HomePage({
  settings,
  grades,
  passports,
  hemamPassports,
  badges,
  stats,
  user,
  onStartJourney,
  onOpenAuth,
  onOpenPortal,
  onOpenHemamAuth,
  onOpenShare,
  onOpenTour,
}: HomePageProps) {
  const [heroImgError, setHeroImgError] = useState(false);

  const openGate = (portal: EntryPortal) => {
    if (onOpenPortal) {
      onOpenPortal(portal);
      return;
    }
    if (portal === 'teacher') onOpenAuth('teacher');
    else if (portal === 'leadership') onOpenAuth('leadership');
    else if (portal === 'admin') onOpenAuth('admin');
    else if (portal === 'support' || portal === 'hemam') onOpenHemamAuth();
    else onOpenAuth('student');
  };

  const scrollToPortals = () => {
    const el = document.getElementById('section-portals');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const entryPortals: Array<{
    id: EntryPortal;
    title: string;
    subtitle: string;
    cta: string;
    iconBg: string;
    cardStyle: string;
    titleColor: string;
    ctaColor: string;
    Icon: typeof GraduationCap;
  }> = [
    {
      id: 'student',
      title: 'الطالب المشارك في المسابقة',
      subtitle: 'المسار العام — ٥ جوازات و٥٠ موقعًا قصصيًا وشهادات إنجاز',
      cta: 'دخول الطالب',
      iconBg: '#0F5132',
      cardStyle: 'bg-[#EEF8F2] border-[#9AD0B3] hover:border-[#0F5132]',
      titleColor: 'text-emerald-950',
      ctaColor: 'text-emerald-900',
      Icon: GraduationCap,
    },
    {
      id: 'support',
      title: 'طلاب الدعم الأكاديمي',
      subtitle: 'مسار داعم بقصص قصيرة ميسّرة وتنمية متدرجة لمهارات القراءة',
      cta: 'دخول الدعم الأكاديمي',
      iconBg: '#0369A1',
      cardStyle: 'bg-[#ECF6FD] border-[#96CBEB] hover:border-[#0369A1]',
      titleColor: 'text-sky-950',
      ctaColor: 'text-sky-900',
      Icon: BookOpen,
    },
    {
      id: 'hemam',
      title: 'طلبة أصحاب الهمم',
      subtitle: 'ركن الدمج التربوي بقصص واضحة واستماع صوتي وشهادات تقدير',
      cta: 'دخول أصحاب الهمم',
      iconBg: '#4338CA',
      cardStyle: 'bg-[#F0EFFC] border-[#ACA8F0] hover:border-[#4338CA]',
      titleColor: 'text-indigo-950',
      ctaColor: 'text-indigo-900',
      Icon: Heart,
    },
    {
      id: 'teacher',
      title: 'بوابة المعلم',
      subtitle: 'متابعة تقدم الطلبة في الشعب وتقييم التلخيص وتصدير التقارير',
      cta: 'دخول المعلم',
      iconBg: '#B45309',
      cardStyle: 'bg-[#FFF5E2] border-[#E8C074] hover:border-[#B45309]',
      titleColor: 'text-amber-950',
      ctaColor: 'text-amber-900',
      Icon: UserCheck,
    },
    {
      id: 'leadership',
      title: 'لوحة المتابعة والإشراف الإداري',
      subtitle: 'لمدير المدرسة ومساعد المدير ومديرة النطاق والقيادة العليا لمتابعة التقارير ومعاينة صفحة الطالب',
      cta: 'دخول الإشراف الإداري',
      iconBg: '#1E3A8A',
      cardStyle: 'bg-[#EFF6FF] border-[#93C5FD] hover:border-[#1E3A8A]',
      titleColor: 'text-blue-950',
      ctaColor: 'text-blue-900',
      Icon: Briefcase,
    },
    {
      id: 'admin',
      title: 'لوحة إدارة المنصة',
      subtitle: 'إدارة الصفوف والجوازات والقصص (PDF والتفاعلية) والحسابات',
      cta: 'دخول إدارة المنصة',
      iconBg: '#0F172A',
      cardStyle: 'bg-slate-100 border-slate-300 hover:border-slate-900',
      titleColor: 'text-slate-950',
      ctaColor: 'text-slate-900',
      Icon: Shield,
    },
  ];

  const orderedSections = [...(settings.sections_config || [])]
    .filter((s) => s.visible)
    .sort((a, b) => a.order - b.order);

  const primaryColor = settings.primary_color || '#0F5132';
  const accentColor = settings.accent_color || '#B45309';

  const renderHeroImage = () => {
    const showRealImg = Boolean(settings.hero_image_url) && !heroImgError;
    if (!showRealImg) {
      return (
        <HeroFallbackIllustration
          title={settings.platform_name || 'مداد MIDAD'}
          subtitle={settings.hero_title || 'رحلتي في تحدي القراءة العربي'}
          challengeTitle={settings.hero_subtitle || 'تحدي أبطال الصدارة'}
          schoolName={settings.school_name}
        />
      );
    }
    return (
      <div className="relative w-full h-full min-h-[240px] sm:min-h-[340px] rounded-2xl overflow-hidden bg-emerald-950/50 border border-amber-300/30 shadow-2xl flex items-center justify-center">
        <img
          key={settings.hero_image_url}
          src={settings.hero_image_url}
          alt={settings.platform_name}
          referrerPolicy="no-referrer"
          onLoad={() => setHeroImgError(false)}
          onError={() => setHeroImgError(true)}
          className={`w-full h-full ${
            settings.hero_image_fit === 'contain' ? 'object-contain bg-[#FFFEFA]' : 'object-cover object-center'
          }`}
        />
      </div>
    );
  };

  const renderSection = (key: string) => {
    switch (key) {
      case 'hero': {
        const isBanner = settings.hero_image_position === 'banner';
        const isRight = settings.hero_image_position === 'right';
        return (
          <div key="hero">
            <section className="bg-hero-emerald text-white border-b border-emerald-950/30">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-16">
              {isBanner ? (
                <div className="space-y-8">
                  <div className="max-w-3xl space-y-4">
                    <p className="text-xs sm:text-sm font-medium text-emerald-100/85">
                      {settings.school_name} · {grades.filter((g) => g.is_active).map((g) => g.name).join(' · ')}
                    </p>
                    <h1
                      className="font-display font-extrabold text-white leading-[1.2]"
                      style={{ fontSize: 'clamp(2.1rem, 3.8vw, 3.35rem)', textWrap: 'balance' }}
                    >
                      <span className="block">{settings.platform_name || 'مداد MIDAD'}</span>
                      <span className="block mt-2 text-amber-300 text-[0.72em] font-extrabold">
                        {settings.hero_title || 'رحلتي في تحدي القراءة العربي'}
                      </span>
                      <span className="block mt-1.5 text-emerald-100/95 text-[0.54em] font-bold">
                        {settings.hero_subtitle || 'تحدي أبطال الصدارة'}
                      </span>
                    </h1>
                    <p className="text-base sm:text-lg text-emerald-50/90 leading-relaxed max-w-2xl">
                      {settings.hero_welcome}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={onStartJourney}
                        className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors cursor-pointer shadow-sm whitespace-nowrap"
                      >
                        <span>{user ? 'متابعة رحلتي القرائية' : settings.hero_cta_text}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      {!user && (
                        <button
                          type="button"
                          onClick={scrollToPortals}
                          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-white/12 hover:bg-white/20 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Compass className="w-4 h-4 text-amber-300" />
                          <span>بوابات الدخول المخصصة</span>
                        </button>
                      )}
                      <PWAInstallButton variant="hero" />
                      {onOpenTour && (
                        <button
                          type="button"
                          onClick={onOpenTour}
                          className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-white/12 hover:bg-white/20 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <PlayCircle className="w-4 h-4 text-amber-300" />
                          <span>جولة تعريفية متحركة</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onOpenShare}
                        className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-emerald-50 hover:text-white border border-white/20 hover:bg-white/10 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Share2 className="w-4 h-4 text-amber-300" />
                        <span>مشاركة</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-[420px] overflow-hidden rounded-2xl">{renderHeroImage()}</div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                  <div
                    className={`lg:col-span-6 flex flex-col justify-center space-y-5 ${
                      isRight ? 'lg:order-2' : 'lg:order-1'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-emerald-100/85 font-medium">
                      <span>{settings.school_name}</span>
                      <span aria-hidden="true">·</span>
                      <span>تحدي القراءة العربي</span>
                      <span aria-hidden="true">·</span>
                      <span>{grades.filter((g) => g.is_active).map((g) => g.name).join('، ')}</span>
                    </div>

                    <h1
                      className="font-display font-extrabold text-white leading-[1.2]"
                      style={{ fontSize: 'clamp(2.05rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
                    >
                      <span className="block">{settings.platform_name || 'مداد MIDAD'}</span>
                      <span className="block mt-2 text-amber-300 text-[0.72em] font-extrabold">
                        {settings.hero_title || 'رحلتي في تحدي القراءة العربي'}
                      </span>
                      <span className="block mt-1.5 text-emerald-100/95 text-[0.54em] font-bold">
                        {settings.hero_subtitle || 'تحدي أبطال الصدارة'}
                      </span>
                    </h1>

                    <p className="text-base sm:text-lg text-emerald-50/90 leading-relaxed max-w-xl">
                      {settings.hero_welcome}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={onStartJourney}
                        className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors cursor-pointer shadow-sm whitespace-nowrap"
                      >
                        <span>{user ? 'متابعة رحلتي القرائية' : settings.hero_cta_text}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </button>

                      {!user && (
                        <button
                          type="button"
                          onClick={scrollToPortals}
                          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-white/12 hover:bg-white/20 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Compass className="w-4 h-4 text-amber-300" />
                          <span>بوابات الدخول المخصصة</span>
                        </button>
                      )}

                      <PWAInstallButton variant="hero" />
                      {onOpenTour && (
                        <button
                          type="button"
                          onClick={onOpenTour}
                          className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-white/12 hover:bg-white/20 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <PlayCircle className="w-4 h-4 text-amber-300" />
                          <span>جولة تعريفية متحركة</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onOpenShare}
                        className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-emerald-50 hover:text-white border border-white/20 hover:bg-white/10 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Share2 className="w-4 h-4 text-amber-300" />
                        <span>مشاركة</span>
                      </button>
                    </div>

                    <div className="pt-4 border-t border-white/15 flex flex-wrap items-center gap-6 text-xs text-emerald-100/90">
                      <span className="inline-flex items-center gap-1.5">
                        <Compass className="w-4 h-4 text-amber-300" />
                        ٥ جوازات متدرجة
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4 text-amber-300" />
                        ٥٠ موقعًا قصصيًا
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <PenTool className="w-4 h-4 text-amber-300" />
                        تلخيص بمعايير ٢٠ درجة
                      </span>
                    </div>
                  </div>

                  <div className={`lg:col-span-6 ${isRight ? 'lg:order-1' : 'lg:order-2'}`}>
                    {renderHeroImage()}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 5 Dedicated Role-Based Entry Portals */}
          <section id="section-portals" className="bg-white border-b border-slate-200/90">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-9 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-emerald-800">دخول منظّم ومخصّص لكل فئة</p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                    بوابات الدخول إلى المنصة
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 max-w-md">
                  اختر بوابتك الخاصة للدخول المباشر إلى مسارك القرائي أو متابعة الطلبة وإدارة المنصة.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {entryPortals.map((portal) => {
                  const IconComponent = portal.Icon;
                  const isCurrentRole =
                    (portal.id === 'teacher' && user?.role === 'teacher') ||
                    (portal.id === 'leadership' && user?.role === 'leadership') ||
                    (portal.id === 'admin' && user?.role === 'admin') ||
                    (portal.id === 'student' && user?.role === 'student' && user.track !== 'hemam') ||
                    ((portal.id === 'support' || portal.id === 'hemam') &&
                      user?.role === 'student' &&
                      user.track === 'hemam');

                  return (
                    <button
                      key={portal.id}
                      type="button"
                      onClick={() => (isCurrentRole ? onStartJourney() : openGate(portal.id))}
                      className={`${portal.cardStyle} border rounded-2xl p-5 text-right flex flex-col justify-between gap-4 transition-all duration-150 hover:-translate-y-0.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 cursor-pointer`}
                    >
                      <div className="space-y-3">
                        <span
                          className="w-11 h-11 rounded-xl flex items-center justify-center text-white shadow-xs"
                          style={{ backgroundColor: portal.iconBg }}
                        >
                          <IconComponent className="w-5 h-5" />
                        </span>
                        <div className="space-y-1">
                          <h3 className={`font-display font-extrabold text-base leading-snug ${portal.titleColor}`}>
                            {portal.title}
                          </h3>
                          <p className="text-xs font-medium text-slate-700 leading-relaxed">
                            {portal.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className={`pt-3 border-t border-black/10 flex items-center justify-between text-xs font-bold ${portal.ctaColor}`}>
                        <span className="whitespace-nowrap">
                          {isCurrentRole ? 'الانتقال إلى لوحتك' : portal.cta}
                        </span>
                        <ArrowLeft className="w-4 h-4 shrink-0" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
          </div>
        );
      }

      case 'passports':
        return (
          <div key="passports">
            <section id="section-passports" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-emerald-800">خريطة التحدي التدريجية</p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                    الجوازات القرائية الخمسة
                  </h2>
                  <p className="text-sm text-slate-700 max-w-2xl">
                    يتكون كل جواز من ١٠ مواقع قصصية مصممة لتنمية مهارات محددة، تبدأ من الفهم والاستكشاف وصولًا إلى النقد والإبداع.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onStartJourney}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline cursor-pointer shrink-0"
                  style={{ color: primaryColor }}
                >
                  <span>استكشف الجوازات كطالب</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                {[...passports]
                  .sort((a, b) => Number(a.order_index || 0) - Number(b.order_index || 0))
                  .map((p, index) => {
                    const palette = getPassportPalette(p.color, index);
                    return (
                      <div
                        key={p.id}
                        className="border rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 shadow-sm"
                        style={{ backgroundColor: palette.bodyBg, borderColor: palette.borderColor }}
                      >
                        <div
                          className="p-4 space-y-2.5"
                          style={{ background: palette.headerGradient, color: palette.headerText }}
                        >
                          <div className="flex items-center justify-between">
                            <span
                              className="w-9 h-9 rounded-xl border flex items-center justify-center"
                              style={{
                                backgroundColor: palette.headerIconBg,
                                borderColor: palette.headerDivider,
                                color: palette.headerText,
                              }}
                            >
                              <DynamicIcon name={p.icon} className="w-5 h-5" />
                            </span>
                            <span
                              className="text-xs font-bold px-2 py-0.5 rounded-md"
                              style={{ backgroundColor: palette.headerPillBg, color: palette.headerText }}
                            >
                              {(p.badge_label && p.badge_label.trim()) ||
                                PASSPORT_LEVEL_LABELS[index] ||
                                `الجواز ${index + 1}`}
                            </span>
                          </div>
                          <div className="space-y-0.5">
                            <h3
                              className="font-display font-extrabold text-sm leading-snug"
                              style={{ color: palette.headerText }}
                            >
                              جواز رحلتي في تحدي القراءة
                            </h3>
                            <p
                              className="text-[11px] font-extrabold tracking-wider"
                              style={{ color: palette.headerBrandText }}
                            >
                              مداد - MIDAD
                            </p>
                            <p
                              className="text-xs font-bold pt-1"
                              style={{ color: palette.headerText }}
                            >
                              {p.title}
                            </p>
                            <p
                              className="text-[11px] font-medium"
                              style={{ color: palette.headerSubtext }}
                            >
                              {p.difficulty} · {p.published_count ?? 0} متاحة من {p.total_slots ?? 10} قصص
                            </p>
                          </div>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between">
                          <p className="text-xs font-medium text-slate-900 leading-relaxed">{p.description}</p>

                          <div
                            className="pt-3 mt-4 border-t space-y-1.5"
                            style={{ borderColor: palette.dividerColor }}
                          >
                            <p className="text-xs font-medium text-slate-800 leading-relaxed">
                              المهارات: {(p.target_skills || []).slice(0, 2).join(' · ')}
                            </p>
                            <p className="text-xs font-bold text-slate-950">
                              المكافأة: {p.reward_title || 'وسام الإنجاز'}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>

            {hemamPassports.length > 0 && (
              <section id="section-hemam" className="bg-[#EEF6FD] border-y border-[#B7D7F5]">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                    <div className="space-y-2 max-w-3xl">
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-900">
                        <Heart className="w-4 h-4 text-sky-700 fill-sky-700/15" />
                        <span>ركن الدمج التربوي · شركاء في النجاح والإبداع</span>
                      </p>
                      <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-950">
                        ركن طلاب الدعم الأكاديمي وأصحاب الهمم — ٥ جوازات بقصص قصيرة وميسّرة
                      </h2>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        نحتفي بمشاركة طلبة الدعم الأكاديمي وأصحاب الهمم جنبًا إلى جنب مع زملائهم في المسابقة، عبر ٥ جوازات تحتوي على قصص قصيرة واضحة اللغة، واستماع صوتي مساند، ونفس النقاط والأوسمة وشهادات الشكر والتقدير وشهادة الإنجاز الكبرى.
                      </p>
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-sky-950">
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpen className="w-4 h-4 text-sky-800" />
                          <span>قصص قصيرة ميسّرة</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Volume2 className="w-4 h-4 text-sky-800" />
                          <span>قراءة صوتية مساعدة</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-sky-800" />
                          <span>نفس الشهادات والأوسمة مع الأقران</span>
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => (user ? onStartJourney() : onOpenHemamAuth())}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-sky-800 hover:bg-sky-900 rounded-xl transition-colors cursor-pointer shrink-0 shadow-sm"
                    >
                      <span>{user ? 'متابعة رحلتي القرائية' : 'انضم إلى ركن الدعم الأكاديمي وأصحاب الهمم'}</span>
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                    {[...hemamPassports]
                      .sort((a, b) => Number(a.order_index || 0) - Number(b.order_index || 0))
                      .map((p, index) => {
                      const palette = getPassportPalette(p.color, index);
                      return (
                        <div
                          key={p.id}
                          className="border rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 shadow-sm"
                          style={{ backgroundColor: palette.bodyBg, borderColor: palette.borderColor }}
                        >
                          <div
                            className="p-4 space-y-2.5"
                            style={{ background: palette.headerGradient, color: palette.headerText }}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className="w-9 h-9 rounded-xl border flex items-center justify-center"
                                style={{
                                  backgroundColor: palette.headerIconBg,
                                  borderColor: palette.headerDivider,
                                  color: palette.headerText,
                                }}
                              >
                                <DynamicIcon name={p.icon} className="w-5 h-5" />
                              </span>
                              <span
                                className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md"
                                style={{ backgroundColor: palette.headerPillBg, color: palette.headerText }}
                              >
                                {(p.badge_label && p.badge_label.trim()) ||
                                  PASSPORT_LEVEL_LABELS[index] ||
                                  `دعم 0${index + 1}`}
                              </span>
                            </div>
                            <div className="space-y-0.5">
                              <p
                                className="text-[11px] font-extrabold tracking-wider"
                                style={{ color: palette.headerBrandText }}
                              >
                                جواز رحلتي في تحدي القراءة · مداد - MIDAD
                              </p>
                              <h3
                                className="font-display font-extrabold text-base leading-snug"
                                style={{ color: palette.headerText }}
                              >
                                {p.title}
                              </h3>
                              <p
                                className="text-xs font-medium mt-1"
                                style={{ color: palette.headerSubtext }}
                              >
                                {p.difficulty} · {p.published_count ?? 0} قصص قصيرة متاحة
                              </p>
                            </div>
                          </div>

                          <div className="p-4 flex-1 flex flex-col justify-between">
                            <p className="text-xs font-medium text-slate-900 leading-relaxed">{p.description}</p>

                            <div
                              className="pt-3 mt-4 border-t space-y-1.5"
                              style={{ borderColor: palette.dividerColor }}
                            >
                              <p className="text-xs font-medium text-slate-700 leading-relaxed">
                                المهارات: {(p.target_skills || []).slice(0, 2).join(' · ')}
                              </p>
                              <p className="text-xs font-bold text-slate-950">
                                المكافأة: {p.reward_title || 'وسام الإنجاز والتميز'}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}
          </div>
        );

      case 'journey':
        return (
          <section key="journey" id="section-journey" className="bg-emerald-950/[0.04] border-y border-emerald-950/12">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
              <div className="max-w-2xl mb-8 space-y-1.5">
                <p className="text-xs font-semibold text-amber-800">تسلسل تربوي متكامل</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                  كيف يسير الطالب في رحلته القرائية؟
                </h2>
                <p className="text-sm text-slate-700">
                  لا تكتمل القصة بمجرد فتحها؛ بل يمر الطالب برحلة تعلم متكاملة تحفظ تقدمه في كل خطوة.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {JOURNEY_STEPS.map((item, idx) => {
                  const style = JOURNEY_CARD_STYLES[idx % JOURNEY_CARD_STYLES.length];
                  return (
                    <div
                      key={item.step}
                      className={`${style.bg} ${style.border} border rounded-2xl p-5 space-y-2.5 shadow-sm`}
                    >
                      <span
                        className="font-mono-num text-sm font-extrabold block"
                        style={{ color: style.stepColor }}
                      >
                        {item.step}
                      </span>
                      <h3 className="font-display font-bold text-base text-slate-900">{item.title}</h3>
                      <p className="text-xs font-medium text-slate-800 leading-relaxed">{item.desc}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'goals':
        return (
          <section key="goals" id="section-goals" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-3">
                <p className="text-xs font-semibold text-emerald-800">الرسالة التربوية</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                  نصنع قارئًا مفكرًا ومبدعًا
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed">{settings.about_text}</p>
                <div className="pt-2 space-y-2 text-xs font-medium text-slate-800">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>تدرج ذكي من الفهم الأساسي إلى التحليل والنقد والابتكار</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>نظام تلخيص إلزامي بمساعدات متدرجة ومعايير تقييم واضحة</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>ملف إنجاز شخصي وكنز مفردات خاص بكل طالب</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {GOALS_LIST.map((goal, idx) => {
                  const style = JOURNEY_CARD_STYLES[idx % JOURNEY_CARD_STYLES.length];
                  return (
                    <div
                      key={goal.title}
                      className={`${style.bg} ${style.border} border rounded-2xl p-5 space-y-2 shadow-sm`}
                    >
                      <span
                        className="font-mono-num text-xs font-extrabold block"
                        style={{ color: style.stepColor }}
                      >
                        0{idx + 1}
                      </span>
                      <h3 className="font-display font-bold text-base text-slate-900">{goal.title}</h3>
                      <p className="text-xs font-medium text-slate-800 leading-relaxed">{goal.text}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'badges':
        return (
          <section key="badges" className="bg-emerald-950/[0.04] border-y border-emerald-950/12">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
              <div className="max-w-2xl mb-8 space-y-1.5">
                <p className="text-xs font-semibold text-amber-800">التحفيز الشخصي الإيجابي</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                  الأوسمة والإنجازات القرائية
                </h2>
                <p className="text-sm text-slate-700">
                  يركز النظام على تطور الطالب الشخصي وتقدمه الذاتي دون مقارنات علنية محبطة، مع أوسمة وشهادات قابلة للطباعة.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {badges.slice(0, 10).map((b, idx) => {
                  const style = BADGE_CARD_STYLES[idx % BADGE_CARD_STYLES.length];
                  return (
                    <div
                      key={b.id}
                      className={`${style.bg} ${style.border} border rounded-xl p-4 flex items-start gap-3 shadow-sm`}
                    >
                      <span
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs"
                        style={{ backgroundColor: b.color || accentColor }}
                      >
                        <DynamicIcon name={b.icon} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-display font-bold text-sm text-slate-900">{b.title}</h3>
                        <p className="text-xs font-medium text-slate-800 mt-1 leading-relaxed">{b.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'stats':
        return (
          <section key="stats" className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#E6F4EC] border border-[#8AC9A6] rounded-2xl p-5 sm:p-6 space-y-1 shadow-sm">
                <p className="text-xs font-bold text-emerald-950">الجوازات القرائية</p>
                <p className="font-mono-num text-2xl sm:text-3xl font-extrabold text-emerald-900">{stats.totalPassports}</p>
              </div>
              <div className="bg-[#E4F2FB] border border-[#89C2E8] rounded-2xl p-5 sm:p-6 space-y-1 shadow-sm">
                <p className="text-xs font-bold text-sky-950">القصص المنشورة / المواقع</p>
                <p className="font-mono-num text-2xl sm:text-3xl font-extrabold text-sky-900">
                  {stats.publishedStories} <span className="text-base font-semibold text-sky-800">/ {stats.totalStorySlots}</span>
                </p>
              </div>
              <div className="bg-[#FEF3DB] border border-[#E6BE6C] rounded-2xl p-5 sm:p-6 space-y-1 shadow-sm">
                <p className="text-xs font-bold text-amber-950">الطلبة المسجلون</p>
                <p className="font-mono-num text-2xl sm:text-3xl font-extrabold text-amber-900">{stats.activeStudents}</p>
              </div>
              <div className="bg-[#ECEBFF] border border-[#A7A3EE] rounded-2xl p-5 sm:p-6 space-y-1 shadow-sm">
                <p className="text-xs font-bold text-indigo-950">إنجازات القصص المكتملة</p>
                <p className="font-mono-num text-2xl sm:text-3xl font-extrabold text-indigo-900">{stats.completedReads}</p>
              </div>
            </div>
          </section>
        );

      case 'team':
        return (
          <section key="team" id="section-team" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
            <div className="max-w-2xl mb-8 space-y-1.5">
              <p className="text-xs font-semibold text-emerald-800">{settings.school_name}</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                فريق الإعداد والإشراف التربوي
              </h2>
              <p className="text-sm text-slate-700">
                نخبة تربوية تشرف على بناء المحتوى القرائي وتوجيه الطلبة نحو التميز في تحدي القراءة العربي.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(settings.team_members || []).map((member, idx) => {
                const style = BADGE_CARD_STYLES[idx % BADGE_CARD_STYLES.length];
                return (
                  <div
                    key={member.id}
                    className={`${style.bg} ${style.border} border rounded-xl p-5 space-y-1.5 shadow-sm`}
                  >
                    <p className="text-xs font-semibold text-slate-800">{member.role}</p>
                    <p className="font-display font-bold text-base text-slate-950">{member.name}</p>
                  </div>
                );
              })}
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div>
      {orderedSections.map((sec) => renderSection(sec.key))}

      <footer className="no-print bg-[#06281C] text-emerald-100/80 border-t border-emerald-900 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-2">
            <h3 className="font-display font-bold text-base text-white">{settings.platform_name}</h3>
            <p className="text-xs text-emerald-100/70 leading-relaxed">{settings.about_text}</p>
          </div>
          <div className="space-y-2">
            <h4 className="font-display font-semibold text-sm text-white">بوابات الدخول والمشاركة</h4>
            <div className="flex flex-col items-start gap-2 text-xs">
              <button type="button" onClick={() => openGate('student')} className="hover:text-amber-300 cursor-pointer">
                بوابة الطالب المشارك في المسابقة
              </button>
              <button type="button" onClick={() => openGate('support')} className="hover:text-amber-300 cursor-pointer">
                بوابة طلاب الدعم الأكاديمي
              </button>
              <button type="button" onClick={() => openGate('hemam')} className="hover:text-amber-300 cursor-pointer">
                بوابة طلبة أصحاب الهمم
              </button>
              <button type="button" onClick={() => openGate('teacher')} className="hover:text-amber-300 cursor-pointer">
                بوابة المعلم لمتابعة الطلبة وتقييم التلخيص
              </button>
              <button type="button" onClick={() => openGate('leadership')} className="hover:text-amber-300 cursor-pointer">
                لوحة المتابعة والإشراف الإداري
              </button>
              <button type="button" onClick={() => openGate('admin')} className="hover:text-amber-300 cursor-pointer">
                لوحة إدارة المنصة والتحكم الكامل
              </button>
              <button type="button" onClick={onOpenShare} className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 cursor-pointer">
                <Share2 className="w-3.5 h-3.5" />
                <span>مشاركة رابط المنصة عبر التواصل الاجتماعي</span>
              </button>
              {onOpenTour && (
                <button type="button" onClick={onOpenTour} className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 cursor-pointer">
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>تشغيل الجولة التعريفية المتحركة بالصوت</span>
                </button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <h4 className="font-display font-semibold text-sm text-white">الإشراف والإعداد · {settings.school_name}</h4>
            <ul className="space-y-1 text-xs text-emerald-100/70">
              {(settings.team_members || []).map((m) => (
                <li key={m.id}>
                  {m.role}: <span className="text-white">{m.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-emerald-900/80 py-4 text-center text-xs text-emerald-200/60">
          {settings.platform_name} · {settings.school_name}
        </div>
      </footer>
    </div>
  );
}
