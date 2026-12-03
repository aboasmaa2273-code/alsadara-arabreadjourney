import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookMarked,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Heart,
  Maximize2,
  Minimize2,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Subtitles,
  Trophy,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Badge, Grade, Passport, PlatformSettings } from '../types';
import { getPassportPalette } from '../lib/passportColors';
import { DynamicIcon } from './Icons';

interface PlatformTourProps {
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
  onExit: () => void;
  onStartJourney: () => void;
}

interface TourSlide {
  id: string;
  chapter: string;
  title: string;
  subtitle: string;
  durationSec: number;
  narration: string;
}

const RUBRIC_CRITERIA = [
  { name: 'الفكرة الرئيسة', max: 4 },
  { name: 'الأحداث الرئيسة', max: 4 },
  { name: 'ترابط الأفكار', max: 3 },
  { name: 'أسلوب الطالب الخاص', max: 4 },
  { name: 'سلامة اللغة والإملاء', max: 3 },
  { name: 'الاختصار والوضوح', max: 2 },
];

export function PlatformTour({
  settings,
  grades,
  passports,
  hemamPassports,
  badges,
  stats,
  onExit,
  onStartJourney,
}: PlatformTourProps) {
  const activeGradesList = useMemo(() => grades.filter((g) => g.is_active), [grades]);
  const platformTitle = settings.platform_name || 'مداد MIDAD';
  const schoolTitle = settings.school_name || 'مدرسة الصدارة';

  const slides: TourSlide[] = useMemo(
    () => [
      {
        id: 'intro',
        chapter: '٠١ · الهوية والانطلاق',
        title: `${platformTitle} — ${settings.hero_title || 'رحلتي في تحدي القراءة العربي'}`,
        subtitle: `${settings.hero_subtitle || 'تحدي أبطال الصدارة'} · ${schoolTitle}`,
        durationSec: 15,
        narration:
          'مرحبًا بكم في منصة مِداد الرقمية؛ رحلتي في تحدي القراءة العربي، وتحدي أبطال الصدارة، من مدرسة الصدارة. منصة تربوية متكاملة تُشعل شغف المعرفة، وتبني قارئًا مفكرًا ومُلخِّصًا ومبدعًا، وتعمل بسلاسة على الهواتف والأجهزة اللوحية والحواسيب مع إمكانية تثبيتها كتطبيق مباشر.',
      },
      {
        id: 'portals',
        chapter: '٠٢ · بوابات الدخول المنظمة',
        title: 'ست بوابات دخول مخصصة لكل فئة',
        subtitle: 'دخول مرن برقم الطالب أو كود الدخول السريع أو التسجيل الذاتي',
        durationSec: 16,
        narration:
          'تمنحك الواجهة الرئيسة ست بوابات دخول منظمة: بوابة الطالب في المسار العام، وبوابة طلاب الدعم الأكاديمي، وبوابة طلبة أصحاب الهمم، وبوابة المعلم، ولوحة المتابعة والإشراف الإداري، ولوحة إدارة المنصة. كما تتيح للطلبة الدخول برقم الطالب أو كود الدخول السريع أو التسجيل الذاتي من داخل المدرسة وخارجها.',
      },
      {
        id: 'passports',
        chapter: '٠٣ · خريطة التحدي التدريجية',
        title: 'الجوازات القرائية الخمسة — ٥٠ موقعًا قصصيًا',
        subtitle: 'تدرج مدروس من الاستكشاف والفهم حتى النقد والإبداع',
        durationSec: 16,
        narration:
          'تنطلق رحلة الطالب عبر خمسة جوازات قرائية متدرجة، يضم كل جواز حتى عشرة مواقع قصصية، بمجموع خمسين موقعًا، تبدأ من الاستكشاف والفهم الأساسي، ثم التحليل والاستنتاج، فالقيم والمواقف، ثم النقد والتعبير، وتصل ذروتها في جواز الأبطال والإبداع، عبر صفوف متدرجة من الأول حتى الثاني عشر.',
      },
      {
        id: 'hemam',
        chapter: '٠٤ · ركن الدمج التربوي',
        title: 'ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        subtitle: '٥ جوازات بقصص قصيرة ميسّرة واستماع صوتي وشهادات مماثلة للأقران',
        durationSec: 15,
        narration:
          'ولأن التميز حق للجميع، خصصت منصة مِداد ركنًا مستقلًا للدمج التربوي يحتضن طلاب الدعم الأكاديمي وأصحاب الهمم، عبر خمسة جوازات تضم قصصًا قصيرة واضحة اللغة، مدعومة بالاستماع الصوتي المساند، ويحصلون فيها على النقاط والأوسمة وشهادات الشكر والتقدير وشهادة الإنجاز الكبرى جنبًا إلى جنب مع زملائهم.',
      },
      {
        id: 'reading_vocab',
        chapter: '٠٥ · المحطة الأولى داخل القصة',
        title: 'القراءة المريحة وبناء كنز المفردات',
        subtitle: 'قصص نصية وملفات PDF وروابط تفاعلية مع ثلاثة أوضاع للعرض والقراءة الصوتية',
        durationSec: 17,
        narration:
          'عند فتح أي قصة يخوض الطالب ثلاث محطات مترابطة. في المحطة الأولى، محطة القراءة المريحة، تدعم المنصة القصص النصية وملفات الكتب الإلكترونية والروابط التفاعلية، مع تكبير الخط، والتبديل بين الوضع الورقي والنهاري والليلي، وحفظ موضع التوقف، والاستماع الصوتي، وحفظ الكلمات الجديدة في كنز المفردات الشخصي.',
      },
      {
        id: 'questions_summary',
        chapter: '٠٦ · المحطة الثانية والثالثة',
        title: 'التحدي الفكري وركن التلخيص الأصيل',
        subtitle: 'أسئلة متنوعة وتغذية راجعة فورية، وتلخيص محمي يُقيَّم بمعايير العشرين درجة',
        durationSec: 17,
        narration:
          'وفي المحطة الثانية، محطة التحدي الفكري، يجيب الطالب عن أسئلة اختيار من متعدد وأسئلة مفتوحة تقيس الفهم والتحليل والنقد والقيم، مع تغذية راجعة فورية. أما في المحطة الثالثة، ركن التلخيص، فيكتب الطالب ملخصه بأسلوبه الخاص ضمن بيئة تمنع النسخ واللصق، ليُقيَّم وفق معايير العشرين درجة المعتمدة.',
      },
      {
        id: 'rewards_portfolio',
        chapter: '٠٧ · التحفيز والشهادات',
        title: 'الأوسمة التحفيزية، الشهادات، وملف الإنجاز الشخصي',
        subtitle: 'تقدير إيجابي بعيد عن المقارنات المحبطة مع شهادات قابلة للطباعة',
        durationSec: 15,
        narration:
          'ومع كل إنجاز، تكافئ المنصة طلابها بالنجوم والنقاط والأوسمة التحفيزية الإيجابية بعيدًا عن المقارنات المحبطة. كما تُصدر شهادة شكر وتقدير عند إتمام كل جواز، وصولًا إلى شهادة الإنجاز الكبرى بعد إتمام الجوازات الخمسة، إلى جانب ملف إنجاز شخصي قابل للطباعة.',
      },
      {
        id: 'roles',
        chapter: '٠٨ · منظومة المعلم والإشراف والإدارة',
        title: 'لوحات متكاملة للمعلم، والقيادة التربوية، وإدارة المنصة',
        subtitle: 'متابعة دقيقة، ومؤشرات أداء حية، وتحكم كامل من دون برمجة',
        durationSec: 17,
        narration:
          'تمنح المنصة المعلم لوحة متابعة دقيقة لطلبته حسب الصف والشعبة وتقييم الملخصات وتصدير التقارير. كما توفر للقيادة المدرسية ومديرة النطاق لوحة إشراف إداري تعرض المؤشرات الحية ومعاينة تجربة الطالب مباشرة. وتتيح لوحة إدارة المنصة تحكمًا كاملًا بالصفوف والجوازات والقصص والأسئلة والنسخ الاحتياطي من دون برمجة.',
      },
      {
        id: 'closing',
        chapter: '٠٩ · الإنجاز والرسالة الختامية',
        title: 'نقرأ لنفكر، ونفكر لنبدع، ونبدع لنكون في الصدارة',
        subtitle: `${schoolTitle} · إعداد وتصميم وإشراف تربوي متكامل`,
        durationSec: 13,
        narration:
          'منصة مِداد، مشروع تربوي رائد أُعِدَّ ونُفِّذ في مدرسة الصدارة برعاية قيادتها التربوية وبجهود فريق اللغة العربية، ليكون جسرًا رقميًا نحو التميز في تحدي القراءة العربي. مِداد: نقرأ لنفكر، ونفكر لنبدع، ونبدع لنكون في الصدارة.',
      },
    ],
    [platformTitle, schoolTitle, settings.hero_subtitle, settings.hero_title]
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [recordingCleanMode, setRecordingCleanMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [arabicVoices, setArabicVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [elapsedRatio, setElapsedRatio] = useState(0);
  const [demoReaderMode, setDemoReaderMode] = useState<'paper' | 'light' | 'night'>('paper');

  const currentSlide = slides[currentIndex];
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // Load Arabic voices available on device
  useEffect(() => {
    if (!speechSupported) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const ar = all.filter((v) => v.lang.toLowerCase().startsWith('ar'));
      setArabicVoices(ar);
      if (ar.length > 0 && !selectedVoiceUri) {
        const preferred =
          ar.find((v) => v.name.toLowerCase().includes('natural')) ||
          ar.find((v) => v.name.toLowerCase().includes('google')) ||
          ar[0];
        if (preferred) setSelectedVoiceUri(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [speechSupported, selectedVoiceUri]);

  // Animated theme showcase inside slide 5
  useEffect(() => {
    if (currentSlide.id !== 'reading_vocab') return;
    const modes: Array<'paper' | 'light' | 'night'> = ['paper', 'light', 'night'];
    let idx = 0;
    const id = window.setInterval(() => {
      idx = (idx + 1) % modes.length;
      setDemoReaderMode(modes[idx]);
    }, 3200);
    return () => window.clearInterval(id);
  }, [currentSlide.id]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const stopSpeechAndTimers = useCallback(() => {
    if (advanceTimerRef.current) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
  }, [speechSupported]);

  // Speak & auto-advance when playing
  useEffect(() => {
    stopSpeechAndTimers();
    setElapsedRatio(0);

    if (!isPlaying) return;

    const slide = slides[currentIndex];
    const startedAt = Date.now();
    const estimatedMs = Math.max(5000, Math.round((slide.durationSec * 1000) / speechRate));

    tickTimerRef.current = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - startedAt) / estimatedMs);
      setElapsedRatio(ratio);
    }, 120);

    const goNext = () => {
      if (!autoAdvance) {
        setIsPlaying(false);
        setElapsedRatio(1);
        return;
      }
      if (currentIndex < slides.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else {
        setIsPlaying(false);
        setElapsedRatio(1);
      }
    };

    if (voiceEnabled && speechSupported) {
      try {
        const utterance = new SpeechSynthesisUtterance(slide.narration);
        utterance.lang = 'ar-AE';
        utterance.rate = speechRate;
        const chosenVoice = arabicVoices.find((v) => v.voiceURI === selectedVoiceUri);
        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang;
        }
        let finished = false;
        utterance.onend = () => {
          if (finished) return;
          finished = true;
          setElapsedRatio(1);
          advanceTimerRef.current = window.setTimeout(goNext, 950);
        };
        utterance.onerror = () => {
          if (finished) return;
          finished = true;
          advanceTimerRef.current = window.setTimeout(goNext, estimatedMs);
        };
        window.speechSynthesis.speak(utterance);

        // Safety fallback timer in case browser SpeechSynthesis stalls silently
        advanceTimerRef.current = window.setTimeout(() => {
          if (!finished && !window.speechSynthesis.speaking) {
            finished = true;
            goNext();
          }
        }, estimatedMs + 6000);
      } catch {
        advanceTimerRef.current = window.setTimeout(goNext, estimatedMs);
      }
    } else {
      advanceTimerRef.current = window.setTimeout(goNext, estimatedMs);
    }

    return () => {
      stopSpeechAndTimers();
    };
  }, [
    isPlaying,
    currentIndex,
    voiceEnabled,
    autoAdvance,
    speechRate,
    selectedVoiceUri,
    arabicVoices,
    slides,
    speechSupported,
    stopSpeechAndTimers,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopSpeechAndTimers();
  }, [stopSpeechAndTimers]);

  // Keyboard shortcuts for presenter / recording convenience
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'Escape' && recordingCleanMode) {
        setRecordingCleanMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slides.length, recordingCleanMode]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted inside some preview iframes
    }
  };

  const handleRestart = () => {
    stopSpeechAndTimers();
    setCurrentIndex(0);
    setElapsedRatio(0);
    setIsPlaying(true);
  };

  const renderSlideVisual = () => {
    switch (currentSlide.id) {
      case 'intro':
        return (
          <div
            key="slide-intro"
            className="tour-fade-up grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
          >
            <div className="lg:col-span-7 space-y-5 text-white">
              <p className="text-xs sm:text-sm font-semibold text-amber-300">
                {schoolTitle} · {activeGradesList.slice(0, 6).map((g) => g.name).join(' · ')}
                {activeGradesList.length > 6 ? ' ...' : ''}
              </p>
              <h2
                className="font-display font-extrabold leading-[1.2] text-white"
                style={{ fontSize: 'clamp(2rem, 3.8vw, 3.25rem)', textWrap: 'balance' }}
              >
                <span className="block">{platformTitle}</span>
                <span className="block mt-2 text-amber-300 text-[0.68em]">
                  {settings.hero_title || 'رحلتي في تحدي القراءة العربي'}
                </span>
                <span className="block mt-1.5 text-emerald-100 text-[0.48em]">
                  {settings.hero_subtitle || 'تحدي أبطال الصدارة'}
                </span>
              </h2>
              <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed max-w-2xl">
                {settings.hero_welcome ||
                  'منصة رقمية متكاملة تُعد الطالب للتميز في تحدي القراءة العربي عبر ٥ جوازات متدرجة و٥٠ موقعًا قصصيًا.'}
              </p>

              <div className="grid grid-cols-3 gap-3 pt-2 max-w-lg">
                <div className="bg-white/10 border border-white/15 rounded-xl p-3.5">
                  <p className="font-mono-num text-2xl font-extrabold text-amber-300">
                    {stats.totalPassports || 5}
                  </p>
                  <p className="text-xs text-emerald-100 mt-0.5">جوازات قرائية</p>
                </div>
                <div className="bg-white/10 border border-white/15 rounded-xl p-3.5">
                  <p className="font-mono-num text-2xl font-extrabold text-amber-300">
                    {stats.totalStorySlots || 50}
                  </p>
                  <p className="text-xs text-emerald-100 mt-0.5">موقعًا قصصيًا</p>
                </div>
                <div className="bg-white/10 border border-white/15 rounded-xl p-3.5">
                  <p className="font-mono-num text-2xl font-extrabold text-amber-300">٢٠</p>
                  <p className="text-xs text-emerald-100 mt-0.5">درجة للتلخيص</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 tour-scale-in">
              <div className="bg-[#FFFEFA] text-slate-900 rounded-2xl p-6 shadow-2xl border border-amber-300/35 space-y-5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                  <div className="flex items-center gap-3">
                    <span className="w-11 h-11 rounded-xl bg-emerald-900 text-amber-300 flex items-center justify-center">
                      <BookOpen className="w-6 h-6" />
                    </span>
                    <div>
                      <p className="font-display font-extrabold text-base text-slate-900">{platformTitle}</p>
                      <p className="text-xs text-slate-600">{schoolTitle}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-800">تطبيق ويب متكامل</span>
                </div>

                <div className="space-y-3 text-xs sm:text-sm">
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <Compass className="w-5 h-5 text-emerald-800 shrink-0" />
                    <span className="font-semibold text-slate-800">٥ جوازات قرائية متدرجة الصعوبة</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-sky-50 border border-sky-200">
                    <Heart className="w-5 h-5 text-sky-800 shrink-0" />
                    <span className="font-semibold text-slate-800">ركن مخصص للدعم الأكاديمي وأصحاب الهمم</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <Trophy className="w-5 h-5 text-amber-800 shrink-0" />
                    <span className="font-semibold text-slate-800">شهادات تلقائية وملف إنجاز قابل للطباعة</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case 'portals': {
        const portals = [
          {
            title: 'الطالب المشارك في المسابقة',
            desc: 'المسار العام عبر ٥ جوازات و٥٠ موقعًا قصصيًا وشهادات الإنجاز.',
            iconBg: '#0F5132',
            card: 'bg-[#EEF8F2] border-[#9AD0B3]',
            Icon: GraduationCap,
          },
          {
            title: 'طلاب الدعم الأكاديمي',
            desc: 'مسار داعم بقصص قصيرة ميسّرة وتدرج مريح لمهارات القراءة.',
            iconBg: '#0369A1',
            card: 'bg-[#ECF6FD] border-[#96CBEB]',
            Icon: BookOpen,
          },
          {
            title: 'طلبة أصحاب الهمم',
            desc: 'ركن الدمج التربوي مع القراءة الصوتية المساندة والشهادات الكاملة.',
            iconBg: '#4338CA',
            card: 'bg-[#F0EFFC] border-[#ACA8F0]',
            Icon: Heart,
          },
          {
            title: 'بوابة المعلم',
            desc: 'متابعة الشعب، تقييم التلخيص بمعايير الـ ٢٠ درجة، وتصدير التقارير.',
            iconBg: '#B45309',
            card: 'bg-[#FFF5E2] border-[#E8C074]',
            Icon: UserCheck,
          },
          {
            title: 'لوحة المتابعة والإشراف الإداري',
            desc: 'مؤشرات القيادة لمدير المدرسة ومساعد المدير ومديرة النطاق.',
            iconBg: '#1E3A8A',
            card: 'bg-[#EFF6FF] border-[#93C5FD]',
            Icon: Briefcase,
          },
          {
            title: 'لوحة إدارة المنصة',
            desc: 'إدارة الصفوف والجوازات والقصص والأسئلة والحسابات بدون برمجة.',
            iconBg: '#0F172A',
            card: 'bg-slate-100 border-slate-300',
            Icon: Shield,
          },
        ];
        return (
          <div key="slide-portals" className="tour-fade-up space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {portals.map((p, idx) => {
                const IconComp = p.Icon;
                return (
                  <div
                    key={p.title}
                    style={{ animationDelay: `${idx * 75}ms` }}
                    className={`tour-fade-up ${p.card} border rounded-2xl p-5 flex items-start gap-3.5 shadow-sm`}
                  >
                    <span
                      className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: p.iconBg }}
                    >
                      <IconComp className="w-5 h-5" />
                    </span>
                    <div className="space-y-1">
                      <h3 className="font-display font-extrabold text-sm sm:text-base text-slate-900">
                        {p.title}
                      </h3>
                      <p className="text-xs text-slate-700 leading-relaxed">{p.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-white/95 border border-emerald-900/15 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="font-display font-bold text-sm text-emerald-950">طرق دخول مرنة ومباشرة للطلبة</p>
                <p className="text-xs text-slate-600">
                  بدون تعقيد كلمات المرور الطويلة؛ لتمكين الطالب من البدء فورًا من أي جهاز.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-800">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>رقم الطالب</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>كود الدخول السريع</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>تسجيل ذاتي لمدرستنا والمدارس الأخرى</span>
                </span>
              </div>
            </div>
          </div>
        );
      }

      case 'passports': {
        const list = [...passports]
          .sort((a, b) => Number(a.order_index || 0) - Number(b.order_index || 0))
          .slice(0, 5);
        return (
          <div key="slide-passports" className="tour-fade-up space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {list.map((p, index) => {
                const palette = getPassportPalette(p.color, index);
                return (
                  <div
                    key={p.id}
                    style={{
                      backgroundColor: palette.bodyBg,
                      borderColor: palette.borderColor,
                      animationDelay: `${index * 90}ms`,
                    }}
                    className="tour-fade-up border rounded-2xl overflow-hidden flex flex-col justify-between shadow-sm"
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
                          }}
                        >
                          <DynamicIcon name={p.icon} className="w-5 h-5" />
                        </span>
                        <span className="text-xs font-bold opacity-95">
                          {p.badge_label || `الجواز ${index + 1}`}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-bold opacity-85">{platformTitle}</p>
                        <h3 className="font-display font-extrabold text-sm leading-snug">{p.title}</h3>
                        <p className="text-[11px] opacity-90">
                          {p.difficulty} · {p.published_count ?? 0} / {p.total_slots ?? 10} قصص
                        </p>
                      </div>
                    </div>
                    <div className="p-4 space-y-2">
                      <p className="text-xs font-medium text-slate-800 leading-relaxed line-clamp-3">
                        {p.description}
                      </p>
                      <p className="text-xs font-bold text-slate-950 pt-2 border-t border-black/10">
                        المكافأة: {p.reward_title || 'وسام الإنجاز'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-xs sm:text-sm text-slate-700 text-center font-medium">
              يغطي المسار العام الصفوف من الأول حتى الثاني عشر، مع توزيع مخصص للقصص والمهارات حسب كل صف.
            </p>
          </div>
        );
      }

      case 'hemam': {
        const list = [...hemamPassports]
          .sort((a, b) => Number(a.order_index || 0) - Number(b.order_index || 0))
          .slice(0, 5);
        return (
          <div key="slide-hemam" className="tour-fade-up space-y-5">
            <div className="bg-[#EEF6FD] border border-[#B7D7F5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-bold text-sky-900">شركاء في النجاح والإبداع</p>
                <h3 className="font-display font-extrabold text-lg text-slate-950">
                  ٥ جوازات ميسّرة لطلاب الدعم الأكاديمي وأصحاب الهمم
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-5 text-xs font-bold text-sky-950">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-sky-800" />
                  <span>قصص قصيرة واضحة</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-sky-800" />
                  <span>قراءة صوتية مساندة</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-sky-800" />
                  <span>نفس الشهادات والأوسمة</span>
                </span>
              </div>
            </div>

            {list.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {list.map((p, index) => {
                  const palette = getPassportPalette(p.color, index);
                  return (
                    <div
                      key={p.id}
                      style={{
                        backgroundColor: palette.bodyBg,
                        borderColor: palette.borderColor,
                        animationDelay: `${index * 85}ms`,
                      }}
                      className="tour-fade-up border rounded-2xl overflow-hidden flex flex-col justify-between shadow-sm"
                    >
                      <div
                        className="p-4 space-y-2"
                        style={{ background: palette.headerGradient, color: palette.headerText }}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="w-9 h-9 rounded-xl border flex items-center justify-center"
                            style={{
                              backgroundColor: palette.headerIconBg,
                              borderColor: palette.headerDivider,
                            }}
                          >
                            <DynamicIcon name={p.icon} className="w-5 h-5" />
                          </span>
                          <span className="text-xs font-bold">{p.badge_label || `دعم ${index + 1}`}</span>
                        </div>
                        <h4 className="font-display font-extrabold text-sm leading-snug">{p.title}</h4>
                        <p className="text-[11px] opacity-90">{p.published_count ?? 0} قصص قصيرة متاحة</p>
                      </div>
                      <div className="p-4 space-y-2">
                        <p className="text-xs text-slate-800 leading-relaxed line-clamp-3">
                          {p.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-700">
                ٥ جوازات مخصصة للدمج التربوي بقصص ميسّرة واستماع صوتي وشهادات تقدير وشهادة الإنجاز الكبرى.
              </div>
            )}
          </div>
        );
      }

      case 'reading_vocab': {
        const readerThemeClass =
          demoReaderMode === 'night'
            ? 'bg-slate-900 text-slate-100 border-slate-700'
            : demoReaderMode === 'light'
            ? 'bg-white text-slate-900 border-slate-200'
            : 'bg-[#FBF8EF] text-slate-900 border-amber-200';
        const readerLabel =
          demoReaderMode === 'night'
            ? 'الوضع الليلي'
            : demoReaderMode === 'light'
            ? 'الوضع النهاري'
            : 'الوضع الورقي الدافئ';

        return (
          <div key="slide-reading" className="tour-fade-up grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border p-6 transition-colors duration-500 shadow-sm bg-white border-slate-200">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-emerald-800" />
                    <span className="font-display font-bold text-sm text-slate-900">
                      معاينة مساحة القراءة المريحة
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                    <span>الوضع النشط:</span>
                    <span className="font-bold text-emerald-800">{readerLabel}</span>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-5 transition-colors duration-500 space-y-3 ${readerThemeClass}`}
                >
                  <div className="flex items-center justify-between text-xs opacity-80">
                    <span>القصة النصية · ملفات PDF · الروابط التفاعلية</span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Volume2 className="w-4 h-4" />
                      <span>قراءة صوتية</span>
                    </span>
                  </div>
                  <p className="text-sm sm:text-base leading-loose">
                    «فتحَ سامي نافذةَ مكتبةِ المدرسةِ في صباحٍ مشرق، وبدأ يتأملُ{' '}
                    <span className="underline decoration-amber-500 decoration-2 font-bold">
                      المخطوطاتِ
                    </span>{' '}
                    التي تحكي قصصَ العلماءِ والرحالة، فشعرَ أنَّ كلَّ كتابٍ يفتحُ له أفقًا جديدًا للمعرفة.»
                  </p>
                  <div className="pt-2 border-t border-current/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>حفظ موضع القراءة تلقائيًا · تكبير الخط وتقليصه</span>
                    <span className="font-bold">تمت قراءة ٨٥٪</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between gap-4">
              <div className="bg-[#EEF8F2] border border-[#9AD0B3] rounded-2xl p-5 space-y-3 shadow-sm flex-1">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-emerald-800 text-white flex items-center justify-center">
                    <BookMarked className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="font-display font-bold text-base text-emerald-950">كنز المفردات الشخصي</h3>
                    <p className="text-xs text-emerald-900">قاموس لغوي يبنيه الطالب بنفسه</p>
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-emerald-200 p-4 space-y-2">
                  <p className="font-display font-bold text-sm text-slate-900">المخطوطات</p>
                  <p className="text-xs text-slate-700">
                    <span className="font-semibold text-emerald-800">المعنى:</span> الكتب والوثائق المكتوبة بخط اليد قديمًا.
                  </p>
                  <p className="text-xs text-slate-700">
                    <span className="font-semibold text-emerald-800">جملة الطالب:</span> حافظتِ المكتباتُ العربية على المخطوطاتِ النادرة.
                  </p>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  يدعم أيضًا «تحدي مراجعة المفردات» التفاعلي لتثبيت المعاني واستخدامها في التلخيص.
                </p>
              </div>
            </div>
          </div>
        );
      }

      case 'questions_summary':
        return (
          <div key="slide-qa" className="tour-fade-up grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200">
                <span className="w-9 h-9 rounded-xl bg-sky-800 text-white flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900">
                    المحطة الثانية · التحدي الفكري
                  </h3>
                  <p className="text-xs text-slate-600">أسئلة فهم واستنتاج ونقد وقيم مع تغذية راجعة</p>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-bold text-slate-900">
                  س: ما الدافع الرئيس وراء تصرف البطل في نهاية القصة؟
                </p>
                <div className="space-y-2 text-xs">
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700">
                    أ) الرغبة في الفوز السريع فقط
                  </div>
                  <div className="p-3 rounded-xl border border-emerald-500 bg-emerald-50 text-emerald-950 font-bold flex items-center justify-between">
                    <span>ب) تحمّل المسؤولية والتعاون مع زملائه لحل المشكلة</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700">
                    ج) تجاهل نصيحة المعلم
                  </div>
                </div>
                <p className="text-xs text-emerald-800 font-semibold pt-1">
                  تغذية راجعة فورية: أحسنت! التعاون وتحمل المسؤولية هما جوهر القيمة التربوية في النص.
                </p>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#FEF9EC] border border-[#E6BE6C] rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-amber-300/60">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-amber-700 text-white flex items-center justify-center">
                    <PenTool className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      المحطة الثالثة · ركن التلخيص الأصيل
                    </h3>
                    <p className="text-xs text-amber-950">حماية تمنع النسخ واللصق · تقييم من ٢٠ درجة</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {RUBRIC_CRITERIA.map((c) => (
                  <div
                    key={c.name}
                    className="bg-white border border-amber-200 rounded-xl p-3 flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-slate-800">{c.name}</span>
                    <span className="font-mono-num font-extrabold text-amber-900">{c.max} درجات</span>
                  </div>
                ))}
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">
                لا تُعتمد القصة مكتملة إلا بعد كتابة الطالب ملخصًا بأسلوبه الخاص؛ مع إمكانية تقييمه أو طلب
                تحسينه من المعلم بوضوح.
              </p>
            </div>
          </div>
        );

      case 'rewards_portfolio':
        return (
          <div key="slide-rewards" className="tour-fade-up space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="font-display font-bold text-base text-slate-900">
                    الأوسمة التحفيزية الإيجابية
                  </h3>
                  <span className="text-xs text-slate-600">تطوير ذاتي دون مقارنات محبطة</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {badges.slice(0, 6).map((b, idx) => (
                    <div
                      key={b.id}
                      style={{ animationDelay: `${idx * 70}ms` }}
                      className="tour-fade-up p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start gap-3"
                    >
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: b.color || '#0F5132' }}
                      >
                        <DynamicIcon name={b.icon} className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="font-display font-bold text-xs sm:text-sm text-slate-900">
                          {b.title}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                          {b.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 bg-gradient-to-br from-[#06281C] to-[#0F5132] text-white rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-md">
                <div className="space-y-2 border-b border-white/15 pb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-300">إنجازات رسمية قابلة للطباعة</span>
                    <Award className="w-6 h-6 text-amber-300" />
                  </div>
                  <h3 className="font-display font-extrabold text-xl">
                    شهادات التقدير وملف الإنجاز
                  </h3>
                </div>

                <div className="space-y-3 text-xs sm:text-sm">
                  <div className="bg-white/10 border border-white/15 rounded-xl p-3.5 flex items-center gap-3">
                    <Star className="w-5 h-5 text-amber-300 shrink-0" />
                    <span>شهادة شكر وتقدير تلقائية عند إتمام كل جواز قرائي</span>
                  </div>
                  <div className="bg-white/10 border border-white/15 rounded-xl p-3.5 flex items-center gap-3">
                    <Trophy className="w-5 h-5 text-amber-300 shrink-0" />
                    <span>شهادة الإنجاز الكبرى عند إتمام الجوازات الخمسة</span>
                  </div>
                  <div className="bg-white/10 border border-white/15 rounded-xl p-3.5 flex items-center gap-3">
                    <FileText className="w-5 h-5 text-amber-300 shrink-0" />
                    <span>ملف إنجاز شخصي يجمع القصص والمهارات والمفردات والملخصات</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case 'roles':
        return (
          <div key="slide-roles" className="tour-fade-up grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-[#FFF8EB] border border-[#E8C074] rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-amber-700 text-white flex items-center justify-center">
                  <UserCheck className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-display font-extrabold text-base text-amber-950">لوحة المعلم</h3>
                  <p className="text-xs text-amber-900">متابعة الشعب والتقييم التربوي</p>
                </div>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-800">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>متابعة إنجاز الطلبة حسب الصف والشعبة وتمييز المشاركين في المسابقة.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>اعتماد وتقييم الملخصات بمعايير الـ ٢٠ درجة أو طلب تحسينها بملاحظات واضحة.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>تصدير تقارير الإنجاز ومعاينة صفحة الطالب مباشرة.</span>
                </li>
              </ul>
            </div>

            <div className="bg-[#EFF6FF] border border-[#93C5FD] rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-blue-900 text-white flex items-center justify-center">
                  <Briefcase className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-display font-extrabold text-base text-blue-950">
                    لوحة الإشراف الإداري
                  </h3>
                  <p className="text-xs text-blue-900">مدير المدرسة ومساعده ومديرة النطاق</p>
                </div>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-800">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-800 shrink-0 mt-0.5" />
                  <span>مؤشرات أداء حية على مستوى المدرسة والصفوف والشعب والجوازات.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-800 shrink-0 mt-0.5" />
                  <span>تحليل المهارات القرائية ومتابعة تقييمات المعلمين وجودة التلخيص.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-800 shrink-0 mt-0.5" />
                  <span>معاينة فورية لتجربة الطالب في المسار العام ومسار الدعم وأصحاب الهمم.</span>
                </li>
              </ul>
            </div>

            <div className="bg-slate-100 border border-slate-300 rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-display font-extrabold text-base text-slate-950">
                    لوحة إدارة المنصة
                  </h3>
                  <p className="text-xs text-slate-700">تحكم شامل بدون أي برمجة</p>
                </div>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-800">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0 mt-0.5" />
                  <span>تخصيص الواجهة والألوان والصفوف والجوازات وإضافة القصص (نص، PDF، تفاعلي).</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0 mt-0.5" />
                  <span>إدارة الأسئلة الجماعية والاستيراد من إكسل وإدارة العضويات والأدوار.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0 mt-0.5" />
                  <span>النسخ الاحتياطي والمزامنة السحابية لضمان استدامة المحتوى.</span>
                </li>
              </ul>
            </div>
          </div>
        );

      case 'closing':
        return (
          <div key="slide-closing" className="tour-fade-up space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white/10 border border-white/15 rounded-2xl p-5 text-white">
                <p className="text-xs text-emerald-100">الجوازات القرائية</p>
                <p className="font-mono-num text-3xl font-extrabold text-amber-300 mt-1">
                  {stats.totalPassports}
                </p>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-2xl p-5 text-white">
                <p className="text-xs text-emerald-100">القصص المنشورة / المواقع</p>
                <p className="font-mono-num text-3xl font-extrabold text-amber-300 mt-1">
                  {stats.publishedStories} / {stats.totalStorySlots}
                </p>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-2xl p-5 text-white">
                <p className="text-xs text-emerald-100">الطلبة المسجلون</p>
                <p className="font-mono-num text-3xl font-extrabold text-amber-300 mt-1">
                  {stats.activeStudents}
                </p>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-2xl p-5 text-white">
                <p className="text-xs text-emerald-100">القصص المكتملة</p>
                <p className="font-mono-num text-3xl font-extrabold text-amber-300 mt-1">
                  {stats.completedReads}
                </p>
              </div>
            </div>

            <div className="bg-[#FFFEFA] rounded-2xl p-6 border border-amber-300/35 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold text-emerald-800">{schoolTitle}</p>
                  <h3 className="font-display font-extrabold text-lg text-slate-900">
                    فريق الإعداد والإشراف التربوي
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onStartJourney}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <span>ابدأ رحلتك الآن في {platformTitle}</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(settings.team_members || []).map((member) => (
                  <div
                    key={member.id}
                    className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80"
                  >
                    <p className="text-xs font-semibold text-emerald-900">{member.role}</p>
                    <p className="font-display font-bold text-sm text-slate-950 mt-0.5">
                      {member.name}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  const isDarkStage = currentSlide.id === 'intro' || currentSlide.id === 'closing';

  return (
    <div
      ref={stageRef}
      className={`flex flex-col justify-between transition-colors duration-500 ${
        recordingCleanMode
          ? 'fixed inset-0 z-50 min-h-screen overflow-y-auto'
          : 'min-h-[calc(100vh-4rem)]'
      } ${
        isDarkStage ? 'bg-hero-emerald text-white' : 'bg-reading-canvas text-slate-900'
      }`}
    >
      {/* Top Presentation Toolbar (hidden when clean recording mode is enabled) */}
      {!recordingCleanMode ? (
        <div
          className={`border-b px-4 sm:px-6 py-3 ${
            isDarkStage
              ? 'bg-emerald-950/50 border-white/15 text-white'
              : 'bg-[#FFFEFA]/95 border-amber-900/10 text-slate-900'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  isPlaying
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-emerald-800 text-white hover:bg-emerald-900'
                }`}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'إيقاف العرض' : 'تشغيل العرض التلقائي'}</span>
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>من البداية</span>
              </button>

              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                {voiceEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 opacity-60" />
                )}
                <span>{voiceEnabled ? 'القراءة الصوتية مفعلة' : 'الصوت مكتوم'}</span>
              </button>

              {voiceEnabled && arabicVoices.length > 1 && (
                <select
                  aria-label="اختيار الصوت العربي"
                  value={selectedVoiceUri}
                  onChange={(e) => setSelectedVoiceUri(e.target.value)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-medium border max-w-[190px] ${
                    isDarkStage
                      ? 'bg-emerald-950 border-white/20 text-white'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  {arabicVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="سرعة القراءة الصوتية"
                value={speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                className={`px-2.5 py-2 rounded-xl text-xs font-medium border ${
                  isDarkStage
                    ? 'bg-emerald-950 border-white/20 text-white'
                    : 'bg-white border-slate-300 text-slate-800'
                }`}
              >
                <option value={0.9}>سرعة هادئة 0.9x</option>
                <option value={1}>سرعة قياسية 1.0x</option>
                <option value={1.15}>سرعة نشطة 1.15x</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoAdvance((a) => !a)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  autoAdvance
                    ? isDarkStage
                      ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                      : 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : isDarkStage
                    ? 'border-white/20 bg-white/5 text-emerald-100'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {autoAdvance ? 'انتقال تلقائي: مفعل' : 'انتقال تلقائي: متوقف'}
              </button>

              <button
                type="button"
                onClick={() => setShowCaptions((c) => !c)}
                title="إظهار أو إخفاء النص الصوتي أسفل الشاشة"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Subtitles className="w-3.5 h-3.5" />
                <span>{showCaptions ? 'إخفاء النص' : 'إظهار النص'}</span>
              </button>

              <button
                type="button"
                onClick={() => setRecordingCleanMode(true)}
                title="إخفاء أزرار التحكم لتسجيل الفيديو بشاشة نظيفة"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>وضع التسجيل النظيف</span>
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span>{isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopSpeechAndTimers();
                  onExit();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  isDarkStage
                    ? 'border-white/25 bg-white text-emerald-950 hover:bg-amber-100'
                    : 'border-slate-300 bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة للمنصة</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="fixed bottom-4 left-4 z-50">
          <button
            type="button"
            onClick={() => setRecordingCleanMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950/65 hover:bg-slate-950/90 text-white text-xs font-semibold backdrop-blur border border-white/20 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>إظهار أدوات العرض</span>
          </button>
        </div>
      )}

      {/* Main Slide Canvas */}
      <div className="flex-1 flex flex-col justify-center max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7">
        {currentSlide.id !== 'intro' && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div className="space-y-1">
              <p
                className={`text-xs font-bold ${
                  isDarkStage ? 'text-amber-300' : 'text-emerald-800'
                }`}
              >
                {currentSlide.chapter}
              </p>
              <h2
                className={`font-display text-2xl sm:text-3xl font-extrabold leading-tight ${
                  isDarkStage ? 'text-white' : 'text-slate-900'
                }`}
                style={{ textWrap: 'balance' }}
              >
                {currentSlide.title}
              </h2>
              <p className={`text-xs sm:text-sm ${isDarkStage ? 'text-emerald-100/90' : 'text-slate-600'}`}>
                {currentSlide.subtitle}
              </p>
            </div>
            <span
              className={`font-mono-num text-xs font-bold shrink-0 ${
                isDarkStage ? 'text-amber-300' : 'text-slate-500'
              }`}
            >
              الشريحة {currentIndex + 1} / {slides.length}
            </span>
          </div>
        )}

        {renderSlideVisual()}

        {showCaptions && (
          <div
            className={`rounded-2xl px-5 py-4 border text-sm sm:text-base leading-relaxed transition-colors ${
              isDarkStage
                ? 'bg-emerald-950/75 border-white/15 text-emerald-50'
                : 'bg-white/95 border-slate-200 text-slate-800 shadow-xs'
            }`}
          >
            <p className="text-center font-medium">{currentSlide.narration}</p>
          </div>
        )}
      </div>

      {/* Bottom Slide Timeline & Navigation */}
      {!recordingCleanMode && (
        <div
          className={`border-t px-4 sm:px-6 py-3.5 ${
            isDarkStage
              ? 'bg-emerald-950/60 border-white/15 text-white'
              : 'bg-[#FFFEFA] border-amber-900/10 text-slate-900'
          }`}
        >
          <div className="max-w-7xl mx-auto space-y-3">
            {/* Progress Bar */}
            <div className="w-full h-1.5 rounded-full bg-black/15 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-150"
                style={{
                  width: `${((currentIndex + (isPlaying ? elapsedRatio : 0)) / slides.length) * 100}%`,
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <ArrowRight className="w-4 h-4" />
                <span>الشريحة السابقة</span>
              </button>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    title={s.title}
                    onClick={() => setCurrentIndex(idx)}
                    className={`px-2.5 py-1.5 rounded-lg font-mono-num text-xs font-bold transition-colors cursor-pointer ${
                      idx === currentIndex
                        ? 'bg-amber-400 text-slate-950'
                        : isDarkStage
                        ? 'bg-white/10 text-emerald-100 hover:bg-white/20'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={currentIndex === slides.length - 1}
                onClick={() => setCurrentIndex((i) => Math.min(slides.length - 1, i + 1))}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed ${
                  isDarkStage
                    ? 'border-white/20 bg-white/10 hover:bg-white/15 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <span>الشريحة التالية</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
