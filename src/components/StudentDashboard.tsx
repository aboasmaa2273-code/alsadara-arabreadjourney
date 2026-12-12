import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Heart,
  Lock,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Send,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { apiFetch, apiFetchCached, getStoryStageLabel, invalidateApiCache, prefetchApi } from '../lib/api';
import {
  buildParentCompetitionMessage,
  normalizePhoneField,
  toSmsHref,
  toWhatsAppHref,
} from '../lib/parentMessage';
import { getPassportPalette } from '../lib/passportColors';
import { CertificateCard, CertificateModal, type CertificateHolderInfo } from './CertificateCard';
import type {
  Badge,
  Certificate,
  Passport,
  Story,
  StudentSummary,
  VocabularyItem,
} from '../types';
import { DynamicIcon } from './Icons';

interface StudentDashboardProps {
  mode: 'journey' | 'passport' | 'vocab' | 'portfolio';
  selectedPassportId: number | null;
  refreshTrigger: number;
  isPreviewMode?: boolean;
  previewGradeId?: number;
  previewTrack?: 'general' | 'hemam';
  onSelectPassport: (passportId: number) => void;
  onBackToJourney: () => void;
  onOpenStory: (storyId: number) => void;
  onPassportsChanged?: () => void;
}

export function StudentDashboard({
  mode,
  selectedPassportId,
  refreshTrigger,
  isPreviewMode = false,
  previewGradeId,
  previewTrack = 'general',
  onSelectPassport,
  onBackToJourney,
  onOpenStory,
  onPassportsChanged,
}: StudentDashboardProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');
  const [hiddenPassports, setHiddenPassports] = useState<Array<{ id: number; title: string }>>([]);
  const [previewRole, setPreviewRole] = useState<string | null>(null);
  const [unhidingAll, setUnhidingAll] = useState(false);

  // Journey state
  const [student, setStudent] = useState<{
    id: number;
    full_name: string;
    grade_name: string;
    section: string;
    student_number?: string | null;
    school_name?: string;
    parent_phone?: string | null;
    is_external?: number | boolean;
    access_code?: string | null;
    track?: 'general' | 'hemam';
    stars: number;
    points: number;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showParentShare, setShowParentShare] = useState(false);
  const [parentSharePhone, setParentSharePhone] = useState('');
  const [copiedParentMsg, setCopiedParentMsg] = useState(false);
  const [passports, setPassports] = useState<Passport[]>([]);
  const [journeyCertificates, setJourneyCertificates] = useState<Certificate[]>([]);
  const [platformName, setPlatformName] = useState('');
  const [schoolNameFallback, setSchoolNameFallback] = useState('مدرسة الصدارة');
  const [activeModalCerts, setActiveModalCerts] = useState<Certificate[] | null>(null);
  const [recentProgress, setRecentProgress] = useState<{
    story_id: number;
    story_title: string;
    passport_title: string;
    read_percent: number;
  } | null>(null);
  const [counts, setCounts] = useState({ completedStories: 0, vocabCount: 0, badgesCount: 0 });

  // Passport stories state
  const [activePassport, setActivePassport] = useState<Passport | null>(null);
  const [stories, setStories] = useState<Story[]>([]);
  const [passportCertificate, setPassportCertificate] = useState<Certificate | null>(null);
  const [passportStudentMeta, setPassportStudentMeta] = useState<CertificateHolderInfo | null>(null);

  // Vocab state
  const [vocabItems, setVocabItems] = useState<VocabularyItem[]>([]);
  const [newWord, setNewWord] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newSentence, setNewSentence] = useState('');
  const [vocabQuizIdx, setVocabQuizIdx] = useState<number | null>(null);
  const [vocabQuizAnswer, setVocabQuizAnswer] = useState('');
  const [vocabQuizFeedback, setVocabQuizFeedback] = useState('');

  // Portfolio state
  const [portfolioData, setPortfolioData] = useState<{
    platform_name: string;
    school_name: string;
    passportProgress: Array<{
      id: number;
      title: string;
      color: string;
      published_count: number;
      completed_count: number;
      started_count: number;
      percent: number;
    }>;
    storiesProgress: Array<{
      id: number;
      story_id: number;
      story_title: string;
      passport_title: string;
      status: string;
      questions_score: number;
      questions_total: number;
      is_favorite: boolean;
      updated_at: string;
    }>;
    summaries: StudentSummary[];
    vocab: VocabularyItem[];
    badges: Badge[];
    certificates: Certificate[];
    skills: Array<{ skill: string; total: number; correct: number; rate: number }>;
  } | null>(null);
  const [printingCert, setPrintingCert] = useState<Certificate | null>(null);

  useEffect(() => {
    let active = true;
    setError('');
    setPreviewNotice('');

    const previewParams = new URLSearchParams();
    if (isPreviewMode && previewGradeId) previewParams.set('gradeId', String(previewGradeId));
    if (isPreviewMode && previewTrack) previewParams.set('track', previewTrack);
    const previewQuery = previewParams.toString() ? `?${previewParams.toString()}` : '';

    const hasVisibleContent =
      (mode === 'journey' && student !== null && passports.length > 0 && !isPreviewMode) ||
      (mode === 'passport' && activePassport?.id === selectedPassportId && !isPreviewMode) ||
      (mode === 'vocab' && vocabItems.length > 0 && !isPreviewMode) ||
      (mode === 'portfolio' && portfolioData !== null && !isPreviewMode);

    if (!hasVisibleContent) {
      setLoading(true);
    }

    if (mode === 'journey') {
      type JourneyPayload = {
        previewRole?: string;
        hiddenPassports?: Array<{ id: number; title: string }>;
        student: typeof student;
        platformName?: string;
        schoolNameFallback?: string;
        passports: Passport[];
        certificates?: Certificate[];
        recentProgress: typeof recentProgress;
        counts: typeof counts;
      };
      const applyJourney = (d: JourneyPayload) => {
        if (!active) return;
        setPreviewRole(d.previewRole || null);
        setHiddenPassports(Array.isArray(d.hiddenPassports) ? d.hiddenPassports : []);
        setStudent(d.student ?? null);
        setPlatformName(d.platformName || '');
        setSchoolNameFallback(d.schoolNameFallback || 'مدرسة الصدارة');
        const list = Array.isArray(d.passports) ? d.passports : [];
        setPassports(list);
        setJourneyCertificates(Array.isArray(d.certificates) ? d.certificates : []);
        setRecentProgress(d.recentProgress ?? null);
        setCounts({
          completedStories: Number(d.counts?.completedStories ?? 0),
          vocabCount: Number(d.counts?.vocabCount ?? 0),
          badgesCount: Number(d.counts?.badgesCount ?? 0),
        });
        const firstOpen = list.find((p) => p.status_for_student !== 'locked');
        if (firstOpen) {
          prefetchApi(`/api/student/passports/${firstOpen.id}/stories`);
        }
        if (d.recentProgress?.story_id) {
          prefetchApi(`/api/student/stories/${d.recentProgress.story_id}`);
        }
      };

      const url = `/api/student/journey${previewQuery}`;
      apiFetchCached<JourneyPayload>(url, { onFreshData: applyJourney })
        .then(applyJourney)
        .catch((err) => active && setError(err instanceof Error ? err.message : 'تعذر تحميل الرحلة.'))
        .finally(() => active && setLoading(false));
    } else if (mode === 'passport' && selectedPassportId) {
      type PassportPayload = {
        passport: Passport;
        stories: Story[];
        passportCertificate?: Certificate | null;
        studentMeta?: CertificateHolderInfo & { default_school_name?: string };
      };
      const applyPassport = (d: PassportPayload) => {
        if (!active) return;
        setActivePassport(d.passport ?? null);
        const loadedStories = Array.isArray(d.stories) ? d.stories : [];
        setStories(loadedStories);
        setPassportCertificate(d.passportCertificate || null);
        if (d.studentMeta) {
          setPassportStudentMeta({
            ...d.studentMeta,
            school_name: d.studentMeta.school_name || d.studentMeta.default_school_name,
          });
        }
        const nextToRead = loadedStories.find(
          (s) => s.status === 'published' && s.student_progress?.status !== 'completed'
        );
        if (nextToRead) {
          prefetchApi(`/api/student/stories/${nextToRead.id}`);
        }
      };

      const url = `/api/student/passports/${selectedPassportId}/stories`;
      apiFetchCached<PassportPayload>(url, { onFreshData: applyPassport })
        .then(applyPassport)
        .catch((err) => active && setError(err instanceof Error ? err.message : 'تعذر تحميل القصص.'))
        .finally(() => active && setLoading(false));
    } else if (mode === 'vocab') {
      apiFetchCached<{ items: VocabularyItem[] }>('/api/student/vocabulary', {
        onFreshData: (d) => active && setVocabItems(Array.isArray(d.items) ? d.items : []),
      })
        .then((d) => active && setVocabItems(Array.isArray(d.items) ? d.items : []))
        .catch((err) => active && setError(err instanceof Error ? err.message : 'تعذر تحميل المفردات.'))
        .finally(() => active && setLoading(false));
    } else if (mode === 'portfolio') {
      type PortfolioPayload = {
        student: typeof student;
        settings: { platform_name: string; school_name: string };
        passportProgress: NonNullable<typeof portfolioData>['passportProgress'];
        storiesProgress: NonNullable<typeof portfolioData>['storiesProgress'];
        summaries: StudentSummary[];
        vocab: VocabularyItem[];
        badges: Badge[];
        certificates: Certificate[];
        skills: NonNullable<typeof portfolioData>['skills'];
      };
      const applyPortfolio = (d: PortfolioPayload) => {
        if (!active) return;
        setStudent(d.student ?? null);
        setPortfolioData({
          platform_name: d.settings?.platform_name || '',
          school_name: d.settings?.school_name || 'مدرسة الصدارة',
          passportProgress: Array.isArray(d.passportProgress) ? d.passportProgress : [],
          storiesProgress: Array.isArray(d.storiesProgress) ? d.storiesProgress : [],
          summaries: Array.isArray(d.summaries) ? d.summaries : [],
          vocab: Array.isArray(d.vocab) ? d.vocab : [],
          badges: Array.isArray(d.badges) ? d.badges : [],
          certificates: Array.isArray(d.certificates) ? d.certificates : [],
          skills: Array.isArray(d.skills) ? d.skills : [],
        });
      };

      apiFetchCached<PortfolioPayload>(`/api/student/portfolio${previewQuery}`, {
        onFreshData: applyPortfolio,
      })
        .then(applyPortfolio)
        .catch((err) => active && setError(err instanceof Error ? err.message : 'تعذر تحميل ملف الإنجاز.'))
        .finally(() => active && setLoading(false));
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [mode, selectedPassportId, refreshTrigger, isPreviewMode, previewGradeId, previewTrack]);

  const handleAddVocab = async (e: FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) {
      setPreviewNotice('أنت في وضع المعاينة — إضافة المفردات وحذفها متاحان لحسابات الطلبة فقط.');
      return;
    }
    if (!newWord.trim() || !newMeaning.trim()) return;
    try {
      const res = await apiFetch<{ item: VocabularyItem }>('/api/student/vocabulary', {
        method: 'POST',
        body: JSON.stringify({
          word: newWord,
          meaning: newMeaning,
          contextQuote: newContext,
          studentSentence: newSentence,
        }),
      });
      setVocabItems((prev) => [res.item, ...prev]);
      setNewWord('');
      setNewMeaning('');
      setNewContext('');
      setNewSentence('');
      invalidateApiCache('/api/student/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الكلمة.');
    }
  };

  const handleDeleteVocab = async (id: number) => {
    if (isPreviewMode) {
      setPreviewNotice('أنت في وضع المعاينة — حذف المفردات غير متاح في وضع العرض.');
      return;
    }
    await apiFetch(`/api/student/vocabulary/${id}`, { method: 'DELETE' });
    setVocabItems((prev) => prev.filter((i) => i.id !== id));
    invalidateApiCache('/api/student/');
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-pulse">
        <div className="h-32 bg-white border border-slate-200 rounded-2xl p-6 flex items-center justify-between gap-4">
          <div className="space-y-3 flex-1">
            <div className="h-3.5 w-48 bg-slate-200 rounded" />
            <div className="h-6 w-64 bg-slate-200 rounded" />
            <div className="h-3 w-80 max-w-full bg-slate-100 rounded" />
          </div>
          <div className="hidden sm:grid grid-cols-4 gap-3 w-96">
            <div className="h-16 bg-slate-100 rounded-xl" />
            <div className="h-16 bg-slate-100 rounded-xl" />
            <div className="h-16 bg-slate-100 rounded-xl" />
            <div className="h-16 bg-slate-100 rounded-xl" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-64 bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="h-28 bg-slate-200" />
              <div className="p-5 space-y-3">
                <div className="h-3.5 w-3/4 bg-slate-200 rounded" />
                <div className="h-3 w-1/2 bg-slate-100 rounded" />
                <div className="h-9 w-28 bg-slate-200 rounded-xl mt-4" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={onBackToJourney}
          className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl cursor-pointer"
        >
          العودة
        </button>
      </div>
    );
  }

  // ---------------- JOURNEY VIEW ----------------
  if (mode === 'journey') {
    const grandCertificate = journeyCertificates.find((c) => c.cert_type === 'journey');
    const holderInfo: CertificateHolderInfo = {
      full_name: student?.full_name || '',
      grade_name: student?.grade_name,
      section: student?.section,
      school_name: student?.school_name || schoolNameFallback,
      is_external: student?.is_external,
      platform_name: platformName,
    };

    return (
      <>
        <div className={`max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8 ${activeModalCerts ? 'no-print' : ''}`}>
        {/* Student Summary Strip */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-emerald-800">
              {student?.school_name || 'مدرسة الصدارة'} · {student?.grade_name}
              {!student?.is_external && student?.section ? ` · الشعبة ${student.section}` : ''}
              {student?.student_number ? ` · رقم الطالب: ${student.student_number}` : ''}
              {student?.track === 'hemam' ? ' · ركن طلاب الدعم الأكاديمي وأصحاب الهمم' : ''}
            </p>
            <h1 className="font-display font-bold text-2xl text-slate-900">
              {student?.track === 'hemam'
                ? `مرحبًا يا بطل التميز والإبداع، ${student?.full_name}`
                : `مرحبًا يا بطل القراءة، ${student?.full_name}`}
            </h1>
            <p className="text-xs text-slate-600">
              {student?.track === 'hemam'
                ? 'قصص قصيرة ميسّرة مع قراءة صوتية مساعدة — نقاطك وأوسمتك وشهاداتك تمنحك التميز جنبًا إلى جنب مع زملائك.'
                : 'كل خطوة تقرؤها وتلخّصها تُحفظ تلقائيًا في رحلتك نحو وسام الصدارة.'}
            </p>
            {student?.access_code && (
              <div className="pt-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-700 font-semibold">كود الدخول الخاص بك:</span>
                  <code className="font-mono-num font-bold px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 select-all">
                    {student.access_code}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      if (student.access_code && navigator.clipboard) {
                        navigator.clipboard.writeText(student.access_code).catch(() => {});
                      }
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
                  >
                    {copiedCode ? 'تم النسخ ✓' : 'نسخ الكود'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!parentSharePhone && student.parent_phone) {
                        setParentSharePhone(student.parent_phone);
                      }
                      setShowParentShare((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-900 font-semibold cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>إرسال الكود لولي الأمر (واتساب / SMS)</span>
                  </button>
                </div>

                {showParentShare && (() => {
                  const activePhone = parentSharePhone || student.parent_phone || '';
                  const msg = buildParentCompetitionMessage({
                    studentName: student.full_name,
                    gradeName: student.grade_name,
                    schoolName: student.school_name || schoolNameFallback,
                    code: student.access_code,
                  });
                  const waHref = toWhatsAppHref(activePhone, msg);
                  const smsHref = toSmsHref(activePhone, msg);
                  return (
                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 max-w-md space-y-2 text-xs">
                      <p className="text-[11px] font-bold text-emerald-950">
                        أدخل رقم ولي الأمر لإرسال رسالة اعتماد المشاركة في المسابقة مع كود الدخول:
                      </p>
                      <input
                        type="tel"
                        dir="ltr"
                        inputMode="tel"
                        value={parentSharePhone}
                        onChange={(e) => setParentSharePhone(normalizePhoneField(e.target.value))}
                        placeholder="0501234567"
                        className="w-full px-3 py-1.5 text-xs font-mono-num text-right border border-emerald-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال عبر واتساب</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-200 text-slate-500 font-semibold">
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>أدخل الرقم للواتساب</span>
                          </span>
                        )}
                        {smsHref ? (
                          <a
                            href={smsHref}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-bold"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>رسالة نصية SMS</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-400 font-semibold">
                            <Phone className="w-3.5 h-3.5" />
                            <span>أدخل الرقم للرسالة</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (navigator.clipboard) {
                              navigator.clipboard.writeText(msg).catch(() => {});
                            }
                            setCopiedParentMsg(true);
                            setTimeout(() => setCopiedParentMsg(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer"
                        >
                          {copiedParentMsg ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedParentMsg ? 'تم النسخ' : 'نسخ الرسالة'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 shrink-0">
            <div className="bg-[#E6F4EC] border border-[#8AC9A6] rounded-xl px-4 py-3">
              <p className="text-[11px] font-bold text-emerald-950">النقاط</p>
              <p className="font-mono-num text-xl font-extrabold text-emerald-900">{student?.points ?? 0}</p>
            </div>
            <div className="bg-[#FEF3DB] border border-[#E6BE6C] rounded-xl px-4 py-3">
              <p className="text-[11px] font-bold text-amber-950">النجوم</p>
              <p className="font-mono-num text-xl font-extrabold text-amber-900 flex items-center gap-1">
                <span>{student?.stars ?? 0}</span>
                <Star className="w-4 h-4 fill-amber-500 text-amber-600" />
              </p>
            </div>
            <div className="bg-[#E4F2FB] border border-[#89C2E8] rounded-xl px-4 py-3">
              <p className="text-[11px] font-bold text-sky-950">قصص مكتملة</p>
              <p className="font-mono-num text-xl font-extrabold text-sky-900">{counts?.completedStories ?? 0}</p>
            </div>
            <div className="bg-[#ECEBFF] border border-[#A7A3EE] rounded-xl px-4 py-3">
              <p className="text-[11px] font-bold text-indigo-950">مفردات وأوسمة</p>
              <p className="font-mono-num text-xl font-extrabold text-indigo-900">
                {counts?.vocabCount ?? 0} · {counts?.badgesCount ?? 0}
              </p>
            </div>
          </div>
        </div>

        {student?.track === 'hemam' && (
          <div className="bg-[#EEF6FD] border border-[#B7D7F5] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-sky-800 text-white flex items-center justify-center shrink-0">
                <Heart className="w-5 h-5" />
              </span>
              <div className="space-y-1">
                <h2 className="font-display font-bold text-base text-slate-950">
                  أنت شريك أساسي في تحدي القراءة العربي!
                </h2>
                <p className="text-xs text-slate-800 leading-relaxed">
                  أمامك ٥ جوازات مصممة بقصص قصيرة وواضحة وميزة الاستماع الصوتي داخل القصة، ومع إتمام كل جواز تصدر لك شهادة شكر وتقدير، وبعد الجوازات الخمسة تصدر لك شهادة الإنجاز الكبرى مثل جميع زملائك.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 5-Passport Grand Completion Banner */}
        {grandCertificate && (
          <div className="bg-amber-50 border-2 border-amber-500 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-700 text-white flex items-center justify-center shrink-0">
                <Trophy className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-800">إنجاز الأبطال الختامي · الجوازات الخمسة مكتملة</p>
                <h2 className="font-display font-extrabold text-xl text-slate-950">
                  تهانينا! أتممت جميع الجوازات القرائية الخمسة بنجاح
                </h2>
                <p className="text-xs text-slate-700">
                  صدرت لك <strong>شهادة الإنجاز لجميع الجوازات الخمسة</strong>؛ يمكنك عرضها وطباعتها في أي وقت.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveModalCerts([grandCertificate])}
              className="inline-flex items-center gap-2 px-5 py-3 bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold rounded-xl shrink-0 cursor-pointer"
            >
              <Award className="w-4 h-4" />
              <span>عرض وطباعة شهادة الإنجاز لجميع الجوازات</span>
            </button>
          </div>
        )}

        {/* Resume Last Activity */}
        {recentProgress && (
          <div className="bg-emerald-950 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-emerald-200">متابعة من آخر موضع وصلت إليه</p>
              <p className="font-display font-bold text-lg">{recentProgress.story_title}</p>
              <p className="text-xs text-emerald-100/80">
                {recentProgress.passport_title} · تقدم القراءة {recentProgress.read_percent}%
              </p>
            </div>
            <button
              type="button"
              onMouseEnter={() => prefetchApi(`/api/student/stories/${recentProgress.story_id}`)}
              onFocus={() => prefetchApi(`/api/student/stories/${recentProgress.story_id}`)}
              onClick={() => onOpenStory(recentProgress.story_id)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl shrink-0 cursor-pointer"
            >
              <span>استئناف القصة</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 5 Reading Passports */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-xl text-slate-900">
              {student?.track === 'hemam'
                ? 'جوازاتك الخمسة في ركن طلاب الدعم الأكاديمي وأصحاب الهمم'
                : 'الجوازات القرائية الخمسة المرتبة حسب المستويات'}
            </h2>
            <span className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-lg">
              جواز رحلتي في تحدي القراءة · مداد - MIDAD
            </span>
          </div>
          {isPreviewMode && hiddenPassports.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-amber-950">
                  تنبيه المعاينة: توجد {hiddenPassports.length} جوازات مخفية حاليًا عن الطلاب في هذا المسار
                </p>
                <p className="text-xs text-amber-900">
                  الجوازات المخفية: {hiddenPassports.map((hp) => hp.title).join(' · ')}
                </p>
              </div>
              {previewRole === 'admin' && (
                <button
                  type="button"
                  disabled={unhidingAll}
                  onClick={async () => {
                    setUnhidingAll(true);
                    try {
                      await apiFetch('/api/admin/passports/bulk-visibility', {
                        method: 'POST',
                        body: JSON.stringify({
                          gradeId: previewGradeId,
                          track: previewTrack,
                          is_hidden: false,
                        }),
                      });
                      onPassportsChanged?.();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر إظهار الجوازات المخفية.');
                    } finally {
                      setUnhidingAll(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Eye className="w-4 h-4" />
                  <span>{unhidingAll ? 'جاري الإظهار...' : `إظهار الجوازات المخفية (${hiddenPassports.length})`}</span>
                </button>
              )}
            </div>
          )}
          {passports.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
              لا توجد جوازات قرائية متاحة حالياً في هذا المسار. يرجى المتابعة مع معلمك أو إدارة المنصة.
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[...passports]
              .sort((a, b) => Number(a.order_index || 0) - Number(b.order_index || 0))
              .map((p, idx) => {
                const PASSPORT_LEVEL_LABELS = [
                  'الجواز الأول',
                  'الجواز الثاني',
                  'الجواز الثالث',
                  'الجواز الرابع',
                  'الجواز الخامس',
                ];
                const levelLabel =
                  (p.badge_label && p.badge_label.trim()) ||
                  PASSPORT_LEVEL_LABELS[idx] ||
                  `الجواز ${idx + 1}`;
                const isLocked = p.status_for_student === 'locked';
                const isDone = p.status_for_student === 'completed';
                const passportCert = journeyCertificates.find(
                  (c) => c.cert_type === 'passport' && c.achievement_name === p.title
                );
                const palette = getPassportPalette(p.color, idx);
                return (
                  <div
                    key={p.id}
                    onMouseEnter={() => {
                      if (!isLocked) prefetchApi(`/api/student/passports/${p.id}/stories`);
                    }}
                    className={`border rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 shadow-sm ${
                      isLocked ? 'opacity-95' : 'hover:-translate-y-0.5'
                    }`}
                    style={{ backgroundColor: palette.bodyBg, borderColor: palette.borderColor }}
                  >
                    <div
                      className="p-5 space-y-3"
                      style={{ background: palette.headerGradient, color: palette.headerText }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: palette.headerIconBg,
                              borderColor: palette.headerDivider,
                              color: palette.headerText,
                            }}
                          >
                            {isLocked ? <Lock className="w-4 h-4" /> : <DynamicIcon name={p.icon} className="w-4 h-4" />}
                          </span>
                          <span
                            className="text-xs font-extrabold tracking-wide border px-2.5 py-1 rounded-lg"
                            style={{
                              backgroundColor: palette.headerPillBg,
                              borderColor: palette.headerDivider,
                              color: palette.headerText,
                            }}
                          >
                            {levelLabel}
                          </span>
                        </span>
                        <span
                          className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg"
                          style={{ backgroundColor: palette.headerPillBg, color: palette.headerText }}
                        >
                          {isLocked && <Lock className="w-3 h-3" />}
                          <span>{isLocked ? 'مغلق' : isDone ? 'مكتمل' : 'متاح'}</span>
                        </span>
                      </div>

                      <div className="space-y-1">
                        <h3
                          className="font-display font-extrabold text-lg leading-snug"
                          style={{ color: palette.headerText }}
                        >
                          جواز رحلتي في تحدي القراءة
                        </h3>
                        <p
                          className="text-xs font-extrabold tracking-wider"
                          style={{ color: palette.headerBrandText }}
                        >
                          مداد - MIDAD
                        </p>
                        <p
                          className="text-xs font-bold pt-1 border-t"
                          style={{ color: palette.headerText, borderColor: palette.headerDivider }}
                        >
                          {p.title}
                        </p>
                        <p
                          className="text-[11px] font-medium"
                          style={{ color: palette.headerSubtext }}
                        >
                          {p.difficulty} · {p.published_count ?? 0} قصص متاحة من {p.total_slots ?? 10} مواقع
                        </p>
                      </div>
                    </div>

                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <p className="text-xs font-medium text-slate-900 leading-relaxed">{p.description}</p>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">نسبة الإنجاز</span>
                          <span className="font-mono-num font-bold text-slate-950">{p.progress_percent ?? 0}%</span>
                        </div>
                        <div className="h-2.5 bg-white/80 border border-slate-900/10 rounded-full overflow-hidden">
                          <div
                            className="h-full transition-all"
                            style={{ width: `${p.progress_percent ?? 0}%`, backgroundColor: palette.buttonBg }}
                          />
                        </div>
                      </div>
                    </div>

                    <div
                      className="pt-3 border-t space-y-2"
                      style={{ borderColor: palette.dividerColor }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">{p.reward_title}</span>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => onSelectPassport(p.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl text-white disabled:opacity-65 cursor-pointer disabled:cursor-not-allowed shrink-0 shadow-xs"
                          style={{ backgroundColor: palette.buttonBg }}
                        >
                          {isLocked && <Lock className="w-3.5 h-3.5" />}
                          <span>{isLocked ? `يتطلب ${p.unlock_condition_min_stories} قصص` : 'دخول الجواز'}</span>
                          {!isLocked && <ArrowLeft className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {passportCert && (
                        <button
                          type="button"
                          onClick={() => setActiveModalCerts([passportCert])}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-white hover:bg-amber-50 text-emerald-950 border border-emerald-800/25 rounded-xl cursor-pointer"
                        >
                          <Award className="w-4 h-4 text-amber-700" />
                          <span>عرض شهادة الشكر والتقدير</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>

        {journeyCertificates.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-lg text-slate-900">شهاداتي المكتسبة</h2>
              <span className="text-xs text-slate-600">
                أتمم كل جواز للحصول على شهادة شكر وتقدير، وأتمم الجوازات الخمسة لشهادة الإنجاز الكبرى
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {journeyCertificates.map((cert) => (
                <div
                  key={cert.id}
                  className={`p-4 rounded-xl border flex items-center justify-between gap-3 ${
                    cert.cert_type === 'journey'
                      ? 'bg-amber-50 border-amber-400'
                      : 'bg-emerald-50 border-emerald-300'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-display font-bold text-sm text-slate-950 truncate">{cert.title}</p>
                    <p className="text-xs text-slate-700 truncate">{cert.achievement_name}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModalCerts([cert])}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white rounded-lg shrink-0 cursor-pointer ${
                      cert.cert_type === 'journey' ? 'bg-amber-700 hover:bg-amber-800' : 'bg-emerald-800 hover:bg-emerald-900'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>عرض</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        </div>

        {activeModalCerts && (
          <CertificateModal
            certificates={activeModalCerts}
            student={holderInfo}
            onClose={() => setActiveModalCerts(null)}
          />
        )}
      </>
    );
  }

  // ---------------- PASSPORT STORIES VIEW ----------------
  if (mode === 'passport' && activePassport) {
    const published = stories.filter((s) => s.status === 'published');
    const drafts = stories.filter((s) => s.status === 'draft');
    const activePalette = getPassportPalette(
      activePassport.color,
      Math.max(0, Number(activePassport.order_index || 1) - 1)
    );

    return (
      <>
        <div className={`max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6 ${activeModalCerts ? 'no-print' : ''}`}>
          <div
            className="border rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm"
            style={{ background: activePalette.headerGradient, borderColor: activePalette.borderColor, color: activePalette.headerText }}
          >
            <div className="space-y-1">
              <button
                type="button"
                onClick={onBackToJourney}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg mb-1 cursor-pointer"
                style={{ backgroundColor: activePalette.headerPillBg, color: activePalette.headerText }}
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة إلى الجوازات الخمسة</span>
              </button>
              <p className="text-xs font-extrabold pt-1" style={{ color: activePalette.headerBrandText }}>
                جواز رحلتي في تحدي القراءة · مداد - MIDAD
              </p>
              <h1 className="font-display font-bold text-2xl" style={{ color: activePalette.headerText }}>
                {activePassport.title}
              </h1>
              <p className="text-xs" style={{ color: activePalette.headerSubtext }}>
                {activePassport.description}
              </p>
            </div>
            <div
              className="text-xs space-y-1.5 shrink-0 px-4 py-3 rounded-xl border"
              style={{
                backgroundColor: activePalette.headerPillBg,
                borderColor: activePalette.headerDivider,
                color: activePalette.headerText,
              }}
            >
              <p>المهارات: {(activePassport.target_skills || []).join(' · ')}</p>
              <p className="font-bold" style={{ color: activePalette.headerBrandText }}>
                المكافأة: {activePassport.reward_title}
              </p>
            </div>
          </div>

          {passportCertificate && (
            <div className="bg-emerald-900 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Award className="w-6 h-6 text-amber-300" />
                </span>
                <div>
                  <p className="font-display font-bold text-base">
                    تهانينا! أنهيت {activePassport.title} بنجاح
                  </p>
                  <p className="text-xs text-emerald-100">
                    صدرت لك شهادة شكر وتقدير تشجيعًا على إنجازك في هذا الجواز.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModalCerts([passportCertificate])}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl shrink-0 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>عرض وطباعة شهادة الشكر والتقدير</span>
              </button>
            </div>
          )}

        {published.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="font-display font-bold text-base text-slate-800">
              لم تُنشر قصص في هذا الجواز بعد
            </p>
            <p className="text-xs text-slate-500">
              يمكن للمعلم أو المسؤول نشر القصص المجهزة في المواقع الـ ١٠ من لوحة إدارة المنصة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {published.map((st) => {
              const stageInfo = getStoryStageLabel(st.student_progress?.status);
              return (
                <div
                  key={st.id}
                  onMouseEnter={() => prefetchApi(`/api/student/stories/${st.id}`)}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
                >
                  <div>
                    {st.cover_image ? (
                      <img
                        src={st.cover_image}
                        alt={st.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-44 object-cover border-b border-slate-100"
                      />
                    ) : (
                      <div className="w-full h-32 bg-slate-100 flex items-center justify-center border-b border-slate-200">
                        <BookOpen className="w-8 h-8 text-slate-400" />
                      </div>
                    )}
                    <div className="p-5 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          قصة {st.slot_number} · {st.genre} · {st.estimated_minutes} د
                          {st.story_mode === 'pdf' ? ' · ملف PDF' : st.story_mode === 'interactive_link' ? ' · تفاعلية' : ''}
                        </span>
                        <span className={`font-bold ${stageInfo.colorClass}`}>{stageInfo.label}</span>
                      </div>
                      <h3 className="font-display font-bold text-lg text-slate-900">{st.title}</h3>
                      <p className="text-xs text-slate-500">تأليف: {st.author || 'فريق الصدارة'} · {st.difficulty}</p>
                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{st.summary_brief}</p>
                      <p className="text-[11px] text-slate-500 pt-1">
                        المهارات: {(st.target_skills || []).slice(0, 3).join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                    <span className="font-mono-num text-xs text-slate-500">
                      {st.question_count ?? 5} أسئلة + تلخيص
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenStory(st.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-xl cursor-pointer shadow-xs"
                      style={{ backgroundColor: activePalette.buttonBg }}
                    >
                      <span>{st.student_progress?.status === 'completed' ? 'مراجعة القصة' : 'ابدأ القصة'}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {drafts.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-sm text-slate-900">
              مواقع قصص قادمة في هذا الجواز ({drafts.length} مواقع قيد الإعداد)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {drafts.map((d) => (
                <div
                  key={d.id}
                  className="px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-center text-xs font-semibold text-amber-950"
                >
                  الموقع {d.slot_number}
                </div>
              ))}
            </div>
          </div>
        )}
        </div>

        {activeModalCerts && passportStudentMeta && (
          <CertificateModal
            certificates={activeModalCerts}
            student={passportStudentMeta}
            onClose={() => setActiveModalCerts(null)}
          />
        )}
      </>
    );
  }

  // ---------------- VOCABULARY TREASURE ----------------
  if (mode === 'vocab') {
    const activeQuizItem = vocabQuizIdx !== null ? vocabItems[vocabQuizIdx] : null;
    const quizChoices = activeQuizItem
      ? [
          activeQuizItem.meaning,
          ...vocabItems
            .filter((v) => v.id !== activeQuizItem.id)
            .slice(0, 3)
            .map((v) => v.meaning),
        ].sort()
      : [];

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-2xl text-slate-900">كنز المفردات — قاموسك الشخصي</h1>
            <p className="text-xs text-slate-600 mt-1">
              اجمع الكلمات الجديدة من القصص، ودوّن معانيها وسياقها وجملك الإبداعية الخاصة.
            </p>
          </div>
          {vocabItems.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setVocabQuizIdx(0);
                setVocabQuizAnswer('');
                setVocabQuizFeedback('');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xl cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>تحدي مراجعة المفردات</span>
            </button>
          )}
        </div>

        {previewNotice && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-950">
            {previewNotice}
          </div>
        )}

        {activeQuizItem && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-amber-950">
                اختر المعنى الصحيح لكلمة: «{activeQuizItem.word}»
              </h2>
              <button
                type="button"
                onClick={() => setVocabQuizIdx(null)}
                className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
              >
                إغلاق التحدي
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {quizChoices.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setVocabQuizAnswer(c);
                    setVocabQuizFeedback(
                      c === activeQuizItem.meaning
                        ? 'إجابة صحيحة! أحسنت تذكّر معناها.'
                        : 'حاول مرة أخرى واسترجع السياق الذي وردت فيه الكلمة.'
                    );
                  }}
                  className={`text-right p-3 rounded-xl border text-xs cursor-pointer ${
                    vocabQuizAnswer === c
                      ? 'bg-white border-amber-600 font-bold text-slate-900'
                      : 'bg-white/70 border-amber-200 text-slate-700 hover:bg-white'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            {vocabQuizFeedback && <p className="text-xs font-semibold text-amber-900">{vocabQuizFeedback}</p>}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setVocabQuizIdx((idx) => ((idx ?? 0) + 1) % vocabItems.length);
                  setVocabQuizAnswer('');
                  setVocabQuizFeedback('');
                }}
                className="px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-xl cursor-pointer"
              >
                الكلمة التالية
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddVocab}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-700" />
              <span>إضافة مفردة جديدة</span>
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الكلمة</label>
              <input
                type="text"
                required
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="مثال: بصيرة"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">المعنى</label>
              <input
                type="text"
                required
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="مثال: الفهم العميق والحكمة"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">السياق الذي وردت فيه</label>
              <input
                type="text"
                value={newContext}
                onChange={(e) => setNewContext(e.target.value)}
                placeholder="العبارة من القصة"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">جملة من إنشائك</label>
              <textarea
                rows={2}
                value={newSentence}
                onChange={(e) => setNewSentence(e.target.value)}
                placeholder="وظّف الكلمة في جملة مفيدة"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
            >
              إضافة إلى كنز المفردات
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {vocabItems.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
                <BookMarked className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="font-display font-bold text-base text-slate-800">كنز المفردات فارغ حاليًا</p>
                <p className="text-xs text-slate-500">أضف الكلمات التي تكتشفها أثناء القراءة لتكسب نقاطًا وأوسمة.</p>
              </div>
            ) : (
              vocabItems.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display font-bold text-lg text-emerald-900">{item.word}</h3>
                      {item.story_title && (
                        <span className="text-xs text-slate-400">· من قصة: {item.story_title}</span>
                      )}
                    </div>
                    <p className="text-sm text-slate-800">
                      <strong>المعنى:</strong> {item.meaning}
                    </p>
                    {item.context_quote && (
                      <p className="text-xs text-slate-600">
                        <strong>السياق:</strong> «{item.context_quote}»
                      </p>
                    )}
                    {item.student_sentence && (
                      <p className="text-xs text-emerald-800">
                        <strong>جملتي:</strong> {item.student_sentence}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteVocab(item.id)}
                    className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                    title="حذف الكلمة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- STUDENT PORTFOLIO & CERTIFICATES ----------------
  if (mode === 'portfolio' && portfolioData) {
    const masteredSkills = portfolioData.skills.filter((s) => s.rate >= 70);
    const developSkills = portfolioData.skills.filter((s) => s.rate < 70);
    const bestSummaries = [...portfolioData.summaries]
      .filter((s) => s.total_score !== null)
      .sort((a, b) => (b.total_score || 0) - (a.total_score || 0))
      .slice(0, 3);
    const favorites = portfolioData.storiesProgress.filter((s) => s.is_favorite);

    if (printingCert) {
      return (
        <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
          <div className="no-print flex items-center justify-between">
            <button
              type="button"
              onClick={() => setPrintingCert(null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-100 text-slate-800 rounded-xl cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى ملف الإنجاز</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الشهادة</span>
            </button>
          </div>

          <CertificateCard
            certificate={printingCert}
            student={{
              full_name: student?.full_name || '',
              grade_name: student?.grade_name,
              section: student?.section,
              school_name: student?.school_name || portfolioData.school_name,
              is_external: student?.is_external,
              platform_name: portfolioData.platform_name,
            }}
          />
        </div>
      );
    }

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-emerald-800 font-semibold">{portfolioData.platform_name}</p>
            <h1 className="font-display font-bold text-2xl text-slate-900 mt-0.5">
              ملف إنجازي في تحدي القراءة العربي
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              {student?.full_name} · {student?.grade_name} · الشعبة {student?.section} · النقاط:{' '}
              <span className="font-mono-num font-bold">{student?.points ?? 0}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-xl cursor-pointer shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة ملف الإنجاز</span>
          </button>
        </div>

        {/* Passports Progress */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-bold text-lg text-slate-900">تقدمي عبر الجوازات الخمسة</h2>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {portfolioData.passportProgress.map((p, idx) => {
              const palette = getPassportPalette(p.color, idx);
              return (
                <div
                  key={p.id}
                  className="border rounded-xl overflow-hidden shadow-xs"
                  style={{ backgroundColor: palette.bodyBg, borderColor: palette.borderColor }}
                >
                  <div
                    className="px-3.5 py-2.5"
                    style={{ background: palette.headerGradient, color: palette.headerText }}
                  >
                    <p
                      className="font-display font-bold text-xs"
                      style={{ color: palette.headerText }}
                    >
                      {p.title}
                    </p>
                  </div>
                  <div className="p-3.5 space-y-1">
                    <p className="font-mono-num text-lg font-extrabold text-slate-950">
                      {p.percent}%
                    </p>
                    <p className="text-xs font-semibold text-slate-800">
                      مكتمل {p.completed_count} / {p.published_count}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Skills & Badges */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-bold text-lg text-slate-900">تحليل المهارات القرائية</h2>
            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold text-emerald-800 mb-1.5">مهارات متقنة</p>
                {masteredSkills.length === 0 ? (
                  <p className="text-xs text-slate-600">ستظهر هنا المهارات التي تتقنها بعد حل الأسئلة.</p>
                ) : (
                  <div className="space-y-1.5">
                    {masteredSkills.map((s) => (
                      <div key={s.skill} className="flex items-center justify-between text-xs bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                        <span className="font-semibold text-emerald-950">{s.skill}</span>
                        <span className="font-mono-num font-bold text-emerald-900">{s.rate}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs font-bold text-amber-900 mb-1.5">مهارات تحتاج إلى مزيد من التدريب</p>
                {developSkills.length === 0 ? (
                  <p className="text-xs text-slate-600">لا توجد مهارات متعثرة حاليًا.</p>
                ) : (
                  <div className="space-y-1.5">
                    {developSkills.map((s) => (
                      <div key={s.skill} className="flex items-center justify-between text-xs bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                        <span className="font-semibold text-amber-950">{s.skill}</span>
                        <span className="font-mono-num font-bold text-amber-900">{s.rate}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-bold text-lg text-slate-900">الأوسمة والشهادات المكتسبة</h2>
            <div className="space-y-2">
              {portfolioData.badges.length === 0 ? (
                <p className="text-xs text-slate-600">أكمل قصتك الأولى لتحصل على أول وسام قرائي!</p>
              ) : (
                portfolioData.badges.map((b, idx) => {
                  const badgeBg = ['bg-[#E6F4EC] border-[#8AC9A6]', 'bg-[#E4F2FB] border-[#89C2E8]', 'bg-[#FEF3DB] border-[#E6BE6C]'][idx % 3];
                  return (
                    <div key={b.id} className={`flex items-center gap-3 p-3 ${badgeBg} border rounded-xl`}>
                      <span
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: b.color }}
                      >
                        <DynamicIcon name={b.icon} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-display font-bold text-sm text-slate-950">{b.title}</p>
                        <p className="text-xs font-medium text-slate-800">{b.description}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {portfolioData.certificates.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-bold text-slate-700">الشهادات القابلة للطباعة</p>
                {portfolioData.certificates.map((c) => (
                  <div key={c.id} className="flex items-center justify-between p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <div>
                      <p className="font-bold text-xs text-amber-950">{c.title}</p>
                      <p className="text-[11px] text-amber-800">{c.achievement_name}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrintingCert(c)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-amber-700 text-white rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>عرض وطباعة</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Summaries & Teacher Evaluations + Favorites */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-lg text-slate-900">ملخصاتي وتقييمات المعلم</h2>
            {bestSummaries.length > 0 && (
              <span className="text-xs font-semibold text-emerald-800">
                أعلى درجة تلخيص: {bestSummaries[0].total_score} / 20
              </span>
            )}
          </div>
          {portfolioData.summaries.length === 0 ? (
            <p className="text-xs text-slate-400">لم تكتب ملخصات بعد.</p>
          ) : (
            <div className="space-y-3">
              {portfolioData.summaries.map((sm) => (
                <div key={sm.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display font-bold text-sm text-slate-900">
                      {sm.story_title} · <span className="text-slate-500 font-normal">{sm.passport_title}</span>
                    </h3>
                    <span className="font-mono-num text-xs font-bold text-emerald-800">
                      {sm.total_score !== null ? `${sm.total_score} / 20` : sm.status === 'submitted' ? 'بانتظار التقييم' : 'مسودة'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{sm.content}</p>
                  {sm.teacher_feedback && (
                    <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg">
                      <strong>ملاحظة المعلم:</strong> {sm.teacher_feedback}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {favorites.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
              <Heart className="w-4 h-4 text-rose-600 fill-rose-600" />
              <span>قصصي المفضلة</span>
            </h2>
            <div className="flex flex-wrap gap-2">
              {favorites.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenStory(f.story_id)}
                  className="px-3.5 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer"
                >
                  {f.story_title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
