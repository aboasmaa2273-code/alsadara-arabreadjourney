import { useEffect, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  Hash,
  KeyRound,
  MessageCircle,
  Phone,
  School,
  Send,
  Shield,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import {
  buildParentCompetitionMessage,
  normalizeNumInput,
  normalizePhoneField,
  toSmsHref,
  toWhatsAppHref,
} from '../lib/parentMessage';
import type { Grade, SessionUser } from '../types';

import type { EntryPortal } from '../App';

interface AuthModalProps {
  isOpen: boolean;
  initialPortal: EntryPortal;
  grades: Grade[];
  classroomSections?: string[];
  schoolName?: string;
  onClose: () => void;
  onSuccess: (user: SessionUser) => void;
}

type StudentAuthMode = 'number' | 'code' | 'register';

const PORTAL_META: Record<
  EntryPortal,
  { title: string; subtitle: string; badgeClass: string }
> = {
  student: {
    title: 'بوابة الطالب المشارك في المسابقة',
    subtitle: 'المسار العام — ٥ جوازات قرائية و٥٠ قصة وشهادات إنجاز',
    badgeClass: 'bg-emerald-50 border-emerald-200 text-emerald-950',
  },
  support: {
    title: 'بوابة طلاب الدعم الأكاديمي',
    subtitle: 'ركن طلاب الدعم الأكاديمي وأصحاب الهمم — قصص قصيرة ميسّرة وقراءة صوتية',
    badgeClass: 'bg-sky-50 border-sky-200 text-sky-950',
  },
  hemam: {
    title: 'بوابة طلبة أصحاب الهمم',
    subtitle: 'ركن الدمج والتمكين — قصص ميسّرة، قراءة صوتية مساندة، ونفس الشهادات والأوسمة',
    badgeClass: 'bg-indigo-50 border-indigo-200 text-indigo-950',
  },
  teacher: {
    title: 'بوابة دخول المعلم',
    subtitle: 'متابعة طلبة الصفوف، تقييم التلخيص، وتصدير تقارير الإنجاز',
    badgeClass: 'bg-amber-50 border-amber-200 text-amber-950',
  },
  leadership: {
    title: 'لوحة المتابعة والإشراف الإداري',
    subtitle: 'بوابة مدير المدرسة ومساعد المدير ومديرة النطاق والقيادة العليا للمتابعة والإشراف العام',
    badgeClass: 'bg-blue-50 border-blue-200 text-blue-950',
  },
  admin: {
    title: 'لوحة إدارة المنصة',
    subtitle: 'التحكم الكامل في الصفوف والجوازات والقصص وحسابات الطلبة والمعلمين',
    badgeClass: 'bg-slate-100 border-slate-300 text-slate-950',
  },
};

export function AuthModal({
  isOpen,
  initialPortal,
  grades,
  classroomSections = ['1', '2', '3', '4', '5', '6', '7'],
  schoolName = 'مدرسة الصدارة',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const sectionsList = classroomSections.length > 0 ? classroomSections : ['1', '2', '3', '4', '5', '6', '7'];
  const mappedTab: 'student' | 'teacher' | 'leadership' | 'admin' =
    initialPortal === 'teacher'
      ? 'teacher'
      : initialPortal === 'leadership'
      ? 'leadership'
      : initialPortal === 'admin'
      ? 'admin'
      : 'student';
  const [tab, setTab] = useState<'student' | 'teacher' | 'leadership' | 'admin'>(mappedTab);
  const [activePortal, setActivePortal] = useState<EntryPortal>(initialPortal);
  const [studentMode, setStudentMode] = useState<StudentAuthMode>('number');

  const activeGrades = [...grades]
    .filter((g) => g.is_active)
    .sort((a, b) => Number(a.level_order || 0) - Number(b.level_order || 0));
  const [fullName, setFullName] = useState('');
  const [gradeId, setGradeId] = useState<number>(
    activeGrades.find((g) => g.level_order === 5)?.id || activeGrades[0]?.id || 1
  );
  const [section, setSection] = useState(sectionsList[0] || '1');
  const [isExternalSchool, setIsExternalSchool] = useState(false);
  const [externalSchoolName, setExternalSchoolName] = useState('');
  const [schoolPhone, setSchoolPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [track, setTrack] = useState<'general' | 'hemam'>(
    initialPortal === 'support' || initialPortal === 'hemam' ? 'hemam' : 'general'
  );

  // Login by student number + first 4 digits
  const [studentNumber, setStudentNumber] = useState('');
  const [numberPin, setNumberPin] = useState('');
  const [showNumberPin, setShowNumberPin] = useState(false);
  const [regStudentNumber, setRegStudentNumber] = useState('');

  // Login by passwordless access code
  const [accessCodeInput, setAccessCodeInput] = useState('');
  const [showPhoneRecovery, setShowPhoneRecovery] = useState(false);
  const [recoveryName, setRecoveryName] = useState('');
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveredResult, setRecoveredResult] = useState<{
    code: string;
    phone: string;
    user: SessionUser;
    token: string;
  } | null>(null);

  // Issued code confirmation after registration
  const [issuedResult, setIssuedResult] = useState<{ code: string; user: SessionUser } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedFullMsg, setCopiedFullMsg] = useState(false);
  const [sendCodePhone, setSendCodePhone] = useState('');

  const [teacherUsername, setTeacherUsername] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');

  const [leadershipUsername, setLeadershipUsername] = useState('');
  const [leadershipPassword, setLeadershipPassword] = useState('');
  const [showLeadershipPassword, setShowLeadershipPassword] = useState(false);

  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActivePortal(initialPortal);
    const nextTab: 'student' | 'teacher' | 'leadership' | 'admin' =
      initialPortal === 'teacher'
        ? 'teacher'
        : initialPortal === 'leadership'
        ? 'leadership'
        : initialPortal === 'admin'
        ? 'admin'
        : 'student';
    setTab(nextTab);
    setError('');
    setIssuedResult(null);
    setShowPhoneRecovery(false);
    setRecoveredResult(null);
    if (initialPortal === 'support' || initialPortal === 'hemam') {
      setTrack('hemam');
      setStudentMode('number');
    } else if (initialPortal === 'student') {
      setTrack('general');
      setStudentMode('number');
    }
  }, [initialPortal, isOpen]);

  useEffect(() => {
    if (activeGrades.length > 0 && !activeGrades.some((g) => g.id === gradeId)) {
      setGradeId(activeGrades[0].id);
    }
  }, [grades]);

  useEffect(() => {
    if (!isOpen || tab !== 'admin') return;
    apiFetch<{ needsSetup: boolean; hasEnvPasscode: boolean }>('/api/auth/admin/status')
      .then((res) => setAdminNeedsSetup(res.needsSetup))
      .catch(() => {});
  }, [isOpen, tab]);

  if (!isOpen) return null;

  const handleStudentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (studentMode === 'number') {
        const data = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/student/login-number', {
          method: 'POST',
          body: JSON.stringify({
            studentNumber: normalizeNumInput(studentNumber),
            pin: normalizeNumInput(numberPin),
          }),
        });
        setAuthToken(data.token);
        onSuccess(data.user);
      } else if (studentMode === 'code') {
        const data = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/student/login-code', {
          method: 'POST',
          body: JSON.stringify({ code: accessCodeInput }),
        });
        setAuthToken(data.token);
        onSuccess(data.user);
      } else {
        const cleanRegNumber = !isExternalSchool ? normalizeNumInput(regStudentNumber) : '';
        const cleanSchoolPhone = normalizeNumInput(schoolPhone).replace(/[^\d+]/g, '');
        const cleanParentPhone = normalizeNumInput(parentPhone).replace(/[^\d+]/g, '');

        if (isExternalSchool) {
          if (cleanSchoolPhone.replace(/\D/g, '').length < 7) {
            setError('يرجى كتابة رقم هاتف المدرسة بشكل صحيح (7 أرقام على الأقل).');
            setLoading(false);
            return;
          }
          if (cleanParentPhone.replace(/\D/g, '').length < 7) {
            setError('يرجى كتابة رقم هاتف ولي الأمر بشكل صحيح (7 أرقام على الأقل).');
            setLoading(false);
            return;
          }
        }

        const data = await apiFetch<{ token: string; user: SessionUser; accessCode: string }>(
          '/api/auth/student/register',
          {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              gradeId,
              section: isExternalSchool ? '' : section,
              isExternal: isExternalSchool,
              schoolName: isExternalSchool ? externalSchoolName : schoolName,
              schoolPhone: cleanSchoolPhone || undefined,
              parentPhone: cleanParentPhone || undefined,
              studentNumber: cleanRegNumber || undefined,
              track,
            }),
          }
        );
        setAuthToken(data.token);
        setSendCodePhone(data.user.parentPhone || cleanParentPhone || '');
        setIssuedResult({ code: data.accessCode, user: data.user });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام العملية.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverByPhone = async () => {
    setError('');
    setRecoveredResult(null);
    const cleanPhone = normalizeNumInput(recoveryPhone).replace(/[^\d+]/g, '');
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setError('يرجى كتابة رقم الهاتف المسجل بشكل صحيح (7 أرقام على الأقل).');
      return;
    }
    if (recoveryName.trim().length < 3) {
      setError('يرجى كتابة اسم الطالب المسجل للتحقق وإرسال الكود.');
      return;
    }
    setRecoveryLoading(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        accessCode: string;
        phone: string;
        user: SessionUser;
        token: string;
      }>('/api/auth/student/recover-code', {
        method: 'POST',
        body: JSON.stringify({
          phone: cleanPhone,
          fullName: recoveryName.trim(),
        }),
      });
      setAccessCodeInput(res.accessCode);
      setRecoveredResult({
        code: res.accessCode,
        phone: res.phone || cleanPhone,
        user: res.user,
        token: res.token,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استرجاع الكود عبر الهاتف.');
    } finally {
      setRecoveryLoading(false);
    }
  };

  const handleTeacherSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/teacher/login', {
        method: 'POST',
        body: JSON.stringify({ username: teacherUsername, password: teacherPassword }),
      });
      setAuthToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleLeadershipSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/leadership/login', {
        method: 'POST',
        body: JSON.stringify({
          username: leadershipUsername.trim(),
          password: leadershipPassword,
        }),
      });
      setAuthToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول إلى لوحة المتابعة والإشراف الإداري.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = adminNeedsSetup ? '/api/auth/admin/setup' : '/api/auth/admin/login';
      const data = await apiFetch<{ token: string; user: SessionUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      setAuthToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من رمز الإدارة.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 className="font-display font-bold text-lg text-slate-900">
            {PORTAL_META[activePortal]?.title || 'الدخول إلى المنصة'}
          </h2>
          <button
            type="button"
            onClick={() => {
              if (issuedResult) {
                onSuccess(issuedResult.user);
              } else {
                onClose();
              }
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!issuedResult && (
          <div className="px-6 pt-4 space-y-3">
            <div className={`p-3 rounded-xl border text-xs leading-relaxed ${PORTAL_META[activePortal].badgeClass}`}>
              <p className="font-bold">{PORTAL_META[activePortal].title}</p>
              <p className="opacity-90 mt-0.5">{PORTAL_META[activePortal].subtitle}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setTab('student');
                  if (activePortal === 'teacher' || activePortal === 'leadership' || activePortal === 'admin') {
                    setActivePortal('student');
                    setTrack('general');
                  }
                  setError('');
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'student' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                <span>الطالب</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('teacher');
                  setActivePortal('teacher');
                  setError('');
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'teacher' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>المعلم</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('leadership');
                  setActivePortal('leadership');
                  setError('');
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'leadership' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                <span>الإشراف الإداري</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('admin');
                  setActivePortal('admin');
                  setError('');
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'admin' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>إدارة المنصة</span>
              </button>
            </div>
          </div>
        )}

        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {error}
            </div>
          )}

          {issuedResult ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display font-bold text-lg text-slate-900">
                  أهلًا بك يا {issuedResult.user.name}!
                </h3>
                <p className="text-xs text-slate-700 leading-relaxed">
                  تم اعتماد تسجيلك رسميًّا في مسابقة{' '}
                  <strong className="text-emerald-900">
                    «رحلتي في تحدي القراءة العربي — تحدي أبطال الصدارة»
                  </strong>
                  ، وإصدار رمز الدخول الخاص بك دون كلمة مرور.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-right text-xs text-emerald-950 leading-relaxed space-y-1.5">
                <p className="font-bold">رسالة الترحيب والاعتماد الرسمي:</p>
                <p>
                  يسعدنا ويشرفنا انضمامك إلى ركب أبطال المطالعة والفكر، حيث تغرس القراءة في عقلك نورًا وفي لغتك فصاحةً وإبداعًا. احتفظ برمز الدخول أدناه، واعلم أنّه{' '}
                  <strong>
                    في حال إتمامك جميع الجوازات القرائية الخمسة بإتقانٍ وتمكّن، سيتم التواصل معك رسميًّا من قِبل الفريق المسؤول بمدرسة الصدارة
                  </strong>{' '}
                  للاحتفاء بإنجازك وتكريمك المستحقّ.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-2">
                <p className="text-[11px] font-bold text-amber-900">كود الدخول الخاص بك</p>
                <p
                  dir="ltr"
                  className="font-mono-num text-2xl font-extrabold tracking-wider text-slate-950 select-all"
                >
                  {issuedResult.code}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(issuedResult.code).catch(() => {});
                    }
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'تم نسخ الكود' : 'نسخ الكود'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500">
                في المرات القادمة اختر «الدخول بالكود» وأدخل هذا الكود مباشرة. يمكنك أيضًا رؤيته دائمًا داخل صفحتك.
              </p>

              {(() => {
                const targetPhone = sendCodePhone || issuedResult.user.parentPhone || '';
                const shareMessage = buildParentCompetitionMessage({
                  studentName: issuedResult.user.name,
                  gradeName: issuedResult.user.gradeName,
                  schoolName: issuedResult.user.schoolName,
                  code: issuedResult.code,
                });
                const whatsappHref = toWhatsAppHref(targetPhone, shareMessage);
                const smsHref = toSmsHref(targetPhone, shareMessage);
                return (
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-right space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                        <Send className="w-3.5 h-3.5 text-emerald-700" />
                        <span>إرسال رسالة التسجيل والكود لولي الأمر (واتساب و SMS)</span>
                      </span>
                      {issuedResult.user.parentPhone && (
                        <span dir="ltr" className="text-[11px] font-mono-num font-bold text-emerald-800">
                          {issuedResult.user.parentPhone}
                        </span>
                      )}
                    </div>
                    <input
                      type="tel"
                      dir="ltr"
                      inputMode="tel"
                      value={sendCodePhone}
                      onChange={(e) => setSendCodePhone(normalizePhoneField(e.target.value))}
                      placeholder="أدخل رقم هاتف ولي الأمر (مثال: 0501234567)"
                      className="w-full px-3 py-2 text-xs font-mono-num text-right border border-emerald-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      {whatsappHref ? (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>إرسال عبر واتساب</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-200 text-slate-500 text-xs font-semibold">
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>أدخل الرقم للواتساب</span>
                        </span>
                      )}
                      {smsHref ? (
                        <a
                          href={smsHref}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-bold transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>رسالة نصية SMS</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 text-slate-400 text-xs font-semibold">
                          <Phone className="w-3.5 h-3.5" />
                          <span>أدخل الرقم للرسالة</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(shareMessage).catch(() => {});
                        }
                        setCopiedFullMsg(true);
                        setTimeout(() => setCopiedFullMsg(false), 2000);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-[11px] font-bold text-emerald-900 cursor-pointer"
                    >
                      {copiedFullMsg ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedFullMsg ? 'تم نسخ نص الرسالة كاملة' : 'نسخ نص رسالة ولي الأمر كاملة'}</span>
                    </button>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() => onSuccess(issuedResult.user)}
                className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-bold rounded-xl cursor-pointer"
              >
                بدء الرحلة القرائية الآن
              </button>
            </div>
          ) : tab === 'student' ? (
            <form onSubmit={handleStudentSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-emerald-950/5 border border-emerald-900/10 rounded-xl text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setStudentMode('number');
                    setError('');
                  }}
                  className={`py-2 px-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    studentMode === 'number'
                      ? 'bg-emerald-800 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  طالب المدرسة (بالرقم)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudentMode('code');
                    setError('');
                  }}
                  className={`py-2 px-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    studentMode === 'code'
                      ? 'bg-emerald-800 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  الدخول بالكود
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudentMode('register');
                    setError('');
                  }}
                  className={`py-2 px-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    studentMode === 'register'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  تسجيل طالب جديد
                </button>
              </div>

              {studentMode === 'number' && (
                <>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 leading-relaxed">
                    لطلاب <strong>{schoolName}</strong> المضافين في قوائم الشعب: أدخل <strong>رقم الطالب</strong>، وكلمة المرور هي <strong>آخر ٤ أرقام من رقم الطالب (من جهة اليمين)</strong>.
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">رقم الطالب</label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        dir="ltr"
                        inputMode="numeric"
                        value={studentNumber}
                        onChange={(e) => setStudentNumber(normalizeNumInput(e.target.value))}
                        placeholder="مثال: 20251489"
                        className="w-full px-3.5 py-2.5 text-sm font-mono-num text-right border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      كلمة المرور (آخر ٤ أرقام من رقم الطالب من جهة اليمين)
                    </label>
                    <div className="relative">
                      <input
                        type={showNumberPin ? 'text' : 'password'}
                        dir="ltr"
                        inputMode="numeric"
                        required
                        minLength={4}
                        maxLength={6}
                        value={numberPin}
                        onChange={(e) => setNumberPin(normalizeNumInput(e.target.value))}
                        placeholder="••••"
                        className="w-full px-3.5 py-2.5 pl-10 text-sm font-mono-num text-right border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNumberPin((s) => !s)}
                        className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title={showNumberPin ? 'إخفاء الرقم' : 'إظهار الرقم'}
                      >
                        {showNumberPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? 'جاري التحقق...' : 'دخول طالب المدرسة'}
                  </button>
                </>
              )}

              {studentMode === 'code' && (
                <>
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 leading-relaxed">
                    مخصص لطلبة <strong>المدارس الأخرى</strong> ولكل طالب سجل وحصل على <strong>كود دخول</strong> بدون كلمة مرور لاستكمال إنجازه.
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">كود الدخول الخاص بك</label>
                    <input
                      type="text"
                      required={!showPhoneRecovery}
                      dir="ltr"
                      value={accessCodeInput}
                      onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
                      placeholder="SD-XXXX-XXXX"
                      className="w-full px-3.5 py-3 text-center text-base font-mono-num font-bold tracking-wider border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700 uppercase"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? 'جاري التحقق...' : 'الدخول بالكود'}
                  </button>

                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShowPhoneRecovery((prev) => !prev);
                        setError('');
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-bold text-amber-950 transition-colors cursor-pointer"
                    >
                      <Phone className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>
                        {showPhoneRecovery
                          ? 'إخفاء استرجاع الكود برقم الهاتف'
                          : 'نسيت الكود؟ اكتب رقم الهاتف لإرسال رمز الكود عليه'}
                      </span>
                    </button>

                    {showPhoneRecovery && (
                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                        <p className="text-[11px] text-slate-700 leading-relaxed">
                          أدخل اسم الطالب ورقم الهاتف المسجل لإرسال كود الدخول إليك والعودة فورًا لاستكمال إنجازك:
                        </p>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            اسم الطالب المسجل
                          </label>
                          <input
                            type="text"
                            value={recoveryName}
                            onChange={(e) => setRecoveryName(e.target.value)}
                            placeholder="مثال: راشد محمد العامري"
                            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            رقم الهاتف لإرسال رمز الكود عليه
                          </label>
                          <div className="relative">
                            <input
                              type="tel"
                              dir="ltr"
                              inputMode="tel"
                              value={recoveryPhone}
                              onChange={(e) => setRecoveryPhone(normalizePhoneField(e.target.value))}
                              placeholder="0501234567"
                              className="w-full px-3 py-2 pl-9 text-xs font-mono-num text-right border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                            />
                            <Phone className="w-4 h-4 text-emerald-700 absolute left-3 top-2.5" />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={recoveryLoading}
                          onClick={() => void handleRecoverByPhone()}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{recoveryLoading ? 'جاري التحقق وإرسال الكود...' : 'إرسال رمز الكود على هذا الرقم'}</span>
                        </button>

                        {recoveredResult && (() => {
                          const shareMsg = buildParentCompetitionMessage({
                            studentName: recoveredResult.user.name,
                            gradeName: recoveredResult.user.gradeName,
                            schoolName: recoveredResult.user.schoolName,
                            code: recoveredResult.code,
                          });
                          const waHref = toWhatsAppHref(recoveredResult.phone, shareMsg);
                          const smsHref = toSmsHref(recoveredResult.phone, shareMsg);
                          return (
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-center">
                              <p className="text-[11px] font-bold text-emerald-900">
                                تم التحقق! رمز الكود الخاص بك هو:
                              </p>
                              <p
                                dir="ltr"
                                className="font-mono-num text-xl font-extrabold tracking-wider text-slate-950 select-all"
                              >
                                {recoveredResult.code}
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>إرسال عبر واتساب</span>
                                  </a>
                                )}
                                {smsHref && (
                                  <a
                                    href={smsHref}
                                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>رسالة نصية SMS</span>
                                  </a>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setAuthToken(recoveredResult.token);
                                  onSuccess(recoveredResult.user);
                                }}
                                className="w-full py-2 px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold cursor-pointer"
                              >
                                الدخول الآن واستكمال إنجازي
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </>
              )}

              {studentMode === 'register' && (
                <>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
                    سجّل اسمك وصفك ومدرستك <strong>بدون كلمة مرور</strong>، وسيظهر لك فورًا كود خاص يمكنك إرساله إلى رقم الهاتف للعودة واستكمال إنجازك لاحقًا.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">اسم الطالب الكامل</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="مثال: راشد محمد العامري"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">المدرسة</label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setIsExternalSchool(false)}
                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border font-semibold cursor-pointer ${
                          !isExternalSchool
                            ? 'bg-emerald-50 border-emerald-700 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <School className="w-3.5 h-3.5" />
                        <span>{schoolName}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsExternalSchool(true)}
                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border font-semibold cursor-pointer ${
                          isExternalSchool
                            ? 'bg-amber-50 border-amber-600 text-amber-950'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>طالب من مدرسة أخرى</span>
                      </button>
                    </div>
                  </div>

                  {isExternalSchool ? (
                    <div className="space-y-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          اكتب اسم مدرستك <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={externalSchoolName}
                          onChange={(e) => setExternalSchoolName(e.target.value)}
                          placeholder="مثال: مدرسة المستقبل للتعليم الأساسي"
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                        />
                      </div>
                      <div className="space-y-2.5">
                        <div>
                          <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-950 mb-1.5">
                            <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>
                              رقم هاتف ولي الأمر (لوصول رسالة التسجيل والكود عبر واتساب و SMS) <span className="text-red-600">*</span>
                            </span>
                          </label>
                          <div className="relative">
                            <input
                              type="tel"
                              required
                              dir="ltr"
                              inputMode="tel"
                              value={parentPhone}
                              onChange={(e) => setParentPhone(normalizePhoneField(e.target.value))}
                              placeholder="0501234567"
                              className="w-full px-3 py-2.5 pl-9 text-sm font-mono-num text-right border border-emerald-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                            />
                            <Phone className="w-4 h-4 text-emerald-700 absolute left-3 top-3" />
                          </div>
                        </div>
                        <div>
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                            <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span>
                              رقم هاتف المدرسة <span className="text-red-600">*</span>
                            </span>
                          </label>
                          <div className="relative">
                            <input
                              type="tel"
                              required
                              dir="ltr"
                              inputMode="tel"
                              value={schoolPhone}
                              onChange={(e) => setSchoolPhone(normalizePhoneField(e.target.value))}
                              placeholder="037123456"
                              className="w-full px-3 py-2 pl-9 text-sm font-mono-num text-right border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                            />
                            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        يُستخدم رقم هاتف ولي الأمر لإرسال رسالة تأكيد التسجيل في المسابقة وكود الدخول عبر واتساب و SMS لاستكمال قراءاتك وملخصاتك من أي جهاز.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          رقم الطالب (اختياري — للدخول بالرقم وآخر ٤ أرقام من جهة اليمين)
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="numeric"
                          value={regStudentNumber}
                          onChange={(e) => setRegStudentNumber(normalizeNumInput(e.target.value))}
                          placeholder="مثال: 20251489 (اتركه فارغًا للدخول بالكود فقط)"
                          className="w-full px-3.5 py-2.5 text-sm font-mono-num text-right border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                          <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>رقم هاتف ولي الأمر (لوصول رسالة التسجيل والكود عبر واتساب و SMS)</span>
                        </label>
                        <div className="relative">
                          <input
                            type="tel"
                            dir="ltr"
                            inputMode="tel"
                            value={parentPhone}
                            onChange={(e) => setParentPhone(normalizePhoneField(e.target.value))}
                            placeholder="0501234567"
                            className="w-full px-3 py-2 pl-9 text-sm font-mono-num text-right border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                          />
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className={`grid gap-3 ${isExternalSchool ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">الصف الدراسي</label>
                      <select
                        value={gradeId}
                        onChange={(e) => setGradeId(Number(e.target.value))}
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      >
                        {activeGrades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!isExternalSchool && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">الشعبة</label>
                        <select
                          value={section}
                          onChange={(e) => setSection(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                        >
                          {sectionsList.map((sec) => (
                            <option key={sec} value={sec}>
                              الشعبة {sec}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">المسار القرائي</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setTrack('general')}
                        className={`text-right p-2.5 rounded-xl border font-semibold cursor-pointer ${
                          track === 'general'
                            ? 'bg-emerald-50 border-emerald-700 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <p>المسار العام</p>
                        <p className="text-[11px] font-normal opacity-80 mt-0.5">٥ جوازات لجميع الصفوف</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrack('hemam')}
                        className={`text-right p-2.5 rounded-xl border font-semibold cursor-pointer ${
                          track === 'hemam'
                            ? 'bg-sky-50 border-sky-700 text-sky-950'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <p>ركن طلاب الدعم الأكاديمي وأصحاب الهمم</p>
                        <p className="text-[11px] font-normal opacity-80 mt-0.5">٥ جوازات بقصص قصيرة ميسّرة</p>
                      </button>
                    </div>
                    {track === 'hemam' && (
                      <p className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-lg p-2.5 leading-relaxed">
                        أهلًا بك بطلًا مبدعًا! ستحصل في ركن طلاب الدعم الأكاديمي وأصحاب الهمم على قصص قصيرة مناسبة مع قراءة صوتية مساعدة، وتُمنح نفس الأوسمة وشهادات الشكر والتقدير جنبًا إلى جنب مع زملائك.
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? 'جاري إصدار الكود...' : 'تسجيل وإصدار كود الدخول'}
                  </button>
                </>
              )}
            </form>
          ) : tab === 'teacher' ? (
            <form onSubmit={handleTeacherSubmit} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                بوابة المعلم لمتابعة طلبة الصفوف المصرح بها، ومراجعة وتقييم التلخيص، وتصدير التقارير.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">اسم المستخدم</label>
                <input
                  type="text"
                  required
                  value={teacherUsername}
                  onChange={(e) => setTeacherUsername(e.target.value)}
                  placeholder="اسم المستخدم الخاص بالمعلم"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">كلمة المرور</label>
                <input
                  type="password"
                  required
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'جاري الدخول...' : 'دخول المعلم'}
              </button>
            </form>
          ) : tab === 'leadership' ? (
            <form onSubmit={handleLeadershipSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950 leading-relaxed">
                بوابة <strong>لوحة المتابعة والإشراف الإداري</strong> المخصصة لمدير المدرسة ومساعد المدير ومديرة النطاق وأعضاء القيادة العليا لمتابعة مؤشرات الأداء ومعاينة صفحة الطالب.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">اسم المستخدم</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={leadershipUsername}
                  onChange={(e) => setLeadershipUsername(e.target.value)}
                  placeholder="أدخل اسم المستخدم"
                  className="w-full px-3.5 py-2.5 text-sm text-right border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">كلمة المرور</label>
                <div className="relative">
                  <input
                    type={showLeadershipPassword ? 'text' : 'password'}
                    required
                    dir="ltr"
                    value={leadershipPassword}
                    onChange={(e) => setLeadershipPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 pl-10 text-sm text-right border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLeadershipPassword((prev) => !prev)}
                    className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title={showLeadershipPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showLeadershipPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-950 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'جاري التحقق...' : 'دخول لوحة المتابعة والإشراف الإداري'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              {adminNeedsSetup ? (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1">
                  <p className="font-bold">إعداد كلمة مرور الإدارة لأول مرة</p>
                  <p>
                    لم يتم تعيين كلمة مرور للإدارة بعد. اختر كلمة مرور قوية (٦ أحرف فأكثر) لحفظها بشكل مشفّر وقفل الإعداد التلقائي.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-600 leading-relaxed">
                  أدخل رمز دخول مدير المنصة للتحكم في الصفوف والجوازات والقصص والصورة الرئيسية والحسابات.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {adminNeedsSetup ? 'تعيين كلمة مرور الإدارة الجديدة' : 'رمز دخول الإدارة'}
                </label>
                <div className="relative">
                  <input
                    type="password"
                    required
                    minLength={adminNeedsSetup ? 6 : 1}
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading
                  ? 'جاري التحقق...'
                  : adminNeedsSetup
                  ? 'اعتماد كلمة المرور ودخول لوحة إدارة المنصة'
                  : 'دخول لوحة إدارة المنصة'}
              </button>
            </form>
          )}
          <p className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-center text-slate-500">
            جميع الحسابات والبيانات والتلخيصات محفوظة تلقائيًا في قاعدة البيانات السحابية المشتركة وتعمل من أي جهاز.
          </p>
        </div>
      </div>
    </div>
  );
}
