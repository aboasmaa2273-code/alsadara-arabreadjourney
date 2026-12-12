import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ArrowRight, Eye } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { HomePage } from './components/HomePage';
import { Navbar, type AppView } from './components/Navbar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ShareModal } from './components/ShareModal';
import { StudentDashboard } from './components/StudentDashboard';
import { apiFetch, invalidateApiCache, setAuthToken } from './lib/api';
import type { Badge, Grade, Passport, PlatformSettings, SessionUser } from './types';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const TeacherDashboard = lazy(() =>
  import('./components/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard }))
);
const LeadershipDashboard = lazy(() =>
  import('./components/LeadershipDashboard').then((m) => ({ default: m.LeadershipDashboard }))
);
const StoryWorkspace = lazy(() =>
  import('./components/StoryWorkspace').then((m) => ({ default: m.StoryWorkspace }))
);
const PlatformTour = lazy(() =>
  import('./components/PlatformTour').then((m) => ({ default: m.PlatformTour }))
);

export type EntryPortal = 'student' | 'support' | 'hemam' | 'teacher' | 'leadership' | 'admin';

interface PublicHomeData {
  settings: PlatformSettings;
  grades: Grade[];
  passports: Passport[];
  hemamPassports?: Passport[];
  badges: Badge[];
  stats: {
    activeGrades: number;
    totalPassports: number;
    publishedStories: number;
    totalStorySlots: number;
    activeStudents: number;
    completedReads: number;
  };
}

export default function App() {
  const [publicData, setPublicData] = useState<PublicHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [user, setUser] = useState<SessionUser | null>(null);
  const [view, setView] = useState<AppView>('home');
  const [selectedPassportId, setSelectedPassportId] = useState<number | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<number | null>(null);
  const [journeyRefreshKey, setJourneyRefreshKey] = useState(0);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialPortal, setAuthInitialPortal] = useState<EntryPortal>('student');
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [previewGradeId, setPreviewGradeId] = useState<number | undefined>(undefined);
  const [previewTrack, setPreviewTrack] = useState<'general' | 'hemam'>('general');

  const loadPublic = useCallback(async () => {
    try {
      const data = await apiFetch<PublicHomeData>('/api/public/home', { cache: 'no-store' });
      setPublicData(data);
      setPreviewGradeId((prev) => prev ?? data.grades[0]?.id);
      setError('');
      document.title = data.settings.platform_name;
      document.documentElement.style.setProperty('--brand-primary', data.settings.primary_color || '#0F5132');
      document.documentElement.style.setProperty('--brand-accent', data.settings.accent_color || '#B45309');
      if (typeof caches !== 'undefined') {
        caches
          .open('sadara-public-v1')
          .then((cache) =>
            cache.put(
              '/api/public/home',
              new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
            )
          )
          .catch(() => {});
      }
    } catch (err) {
      let restored = false;
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open('sadara-public-v1');
          const cachedRes = await cache.match('/api/public/home');
          if (cachedRes) {
            const cachedData = (await cachedRes.json()) as PublicHomeData;
            setPublicData(cachedData);
            document.title = cachedData.settings.platform_name;
            restored = true;
          }
        } catch {
          // ignore cache read error
        }
      }
      if (!restored) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المنصة.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPublic();
  }, [loadPublic]);

  useEffect(() => {
    if (view === 'student_journey' || view === 'student_passport') {
      import('./components/StoryWorkspace').catch(() => {});
    }
  }, [view]);

  const handleOpenPortal = (portal: EntryPortal = 'student') => {
    setAuthInitialPortal(portal);
    setAuthModalOpen(true);
  };

  const handleOpenAuth = (tab: 'student' | 'teacher' | 'leadership' | 'admin' = 'student') => {
    handleOpenPortal(tab);
  };

  const handleOpenHemamAuth = () => {
    handleOpenPortal('hemam');
  };

  const handleAuthSuccess = (loggedUser: SessionUser) => {
    setUser(loggedUser);
    setAuthModalOpen(false);
    if (loggedUser.role === 'student') setView('student_journey');
    else if (loggedUser.role === 'teacher') setView('teacher_dashboard');
    else if (loggedUser.role === 'leadership') setView('leadership_dashboard');
    else if (loggedUser.role === 'admin') setView('admin_dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setUser(null);
    setView('home');
    setSelectedPassportId(null);
    setSelectedStoryId(null);
  };

  const handleStartJourney = () => {
    if (!user) {
      handleOpenPortal('student');
      return;
    }
    if (user.role === 'student') setView('student_journey');
    else if (user.role === 'teacher') setView('teacher_dashboard');
    else if (user.role === 'leadership') setView('leadership_dashboard');
    else setView('admin_dashboard');
  };

  if (loading || !publicData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-reading-canvas text-slate-700 text-sm p-6 text-center">
        <p>{error ? error : 'جاري تحميل منصة تحدي القراءة العربي...'}</p>
        {error && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setLoading(true);
              loadPublic();
            }}
            className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
          >
            إعادة المحاولة
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-reading-canvas text-slate-900">
      <Navbar
        settings={publicData.settings}
        user={user}
        currentView={view}
        onNavigate={(nextView) => {
          setView(nextView);
          if (nextView === 'student_journey') setJourneyRefreshKey((k) => k + 1);
        }}
        onOpenAuth={handleOpenAuth}
        onOpenShare={() => setShareModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="flex-1">
        {(user?.role === 'admin' || user?.role === 'teacher' || user?.role === 'leadership') &&
          view.startsWith('student_') && (
          <div className="no-print bg-emerald-950 text-white border-b border-emerald-800">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-300">
                  <Eye className="w-4 h-4" />
                  <span>
                    وضع معاينة صفحة الطالب (
                    {user.role === 'admin'
                      ? 'خاصة بالإدارة'
                      : user.role === 'leadership'
                      ? 'خاصة بالإشراف الإداري'
                      : 'خاصة بالمعلم'}
                    )
                  </span>
                </span>
                <span className="text-emerald-200/90 hidden sm:inline">
                  تظهر الصفحة الآن كما يراها الطالب دون تعديل أي بيانات حقيقية
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex items-center rounded-lg bg-emerald-900 p-0.5 border border-emerald-700">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTrack('general');
                      setSelectedPassportId(null);
                      setSelectedStoryId(null);
                      setView('student_journey');
                      setJourneyRefreshKey((k) => k + 1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      previewTrack === 'general' ? 'bg-amber-400 text-slate-950' : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    المسار العام
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTrack('hemam');
                      setSelectedPassportId(null);
                      setSelectedStoryId(null);
                      setView('student_journey');
                      setJourneyRefreshKey((k) => k + 1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      previewTrack === 'hemam' ? 'bg-amber-400 text-slate-950' : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    الدعم وأصحاب الهمم
                  </button>
                </div>

                {previewTrack === 'general' && publicData.grades.length > 0 && (
                  <select
                    aria-label="اختيار الصف الدراسي للمعاينة"
                    value={previewGradeId ?? publicData.grades[0]?.id ?? ''}
                    onChange={(e) => {
                      setPreviewGradeId(Number(e.target.value));
                      setSelectedPassportId(null);
                      setSelectedStoryId(null);
                      setView('student_journey');
                      setJourneyRefreshKey((k) => k + 1);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-semibold"
                  >
                    {publicData.grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}

                <div className="inline-flex items-center rounded-lg bg-emerald-900 p-0.5 border border-emerald-700">
                  <button
                    type="button"
                    onClick={() => {
                      setView('student_journey');
                      setJourneyRefreshKey((k) => k + 1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      view === 'student_journey' || view === 'student_passport' || view === 'student_story'
                        ? 'bg-white text-emerald-950'
                        : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    الجوازات الخمسة
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('student_vocab')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      view === 'student_vocab' ? 'bg-white text-emerald-950' : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    كنز المفردات
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('student_portfolio')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      view === 'student_portfolio' ? 'bg-white text-emerald-950' : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    ملف الإنجاز
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedPassportId(null);
                    setSelectedStoryId(null);
                    setView(
                      user.role === 'admin'
                        ? 'admin_dashboard'
                        : user.role === 'leadership'
                        ? 'leadership_dashboard'
                        : 'teacher_dashboard'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-emerald-950 hover:bg-amber-100 font-extrabold cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>
                    {user.role === 'admin'
                      ? 'العودة إلى لوحة إدارة المنصة'
                      : user.role === 'leadership'
                      ? 'العودة إلى لوحة المتابعة والإشراف'
                      : 'العودة إلى لوحة المعلم'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {view === 'home' && (
          <HomePage
            settings={publicData.settings}
            grades={publicData.grades}
            passports={publicData.passports}
            hemamPassports={publicData.hemamPassports || []}
            badges={publicData.badges}
            stats={publicData.stats}
            user={user}
            onStartJourney={handleStartJourney}
            onOpenAuth={handleOpenAuth}
            onOpenPortal={handleOpenPortal}
            onOpenHemamAuth={handleOpenHemamAuth}
            onOpenShare={() => setShareModalOpen(true)}
            onOpenTour={() => setView('tour')}
          />
        )}

        {view === 'tour' && (
          <Suspense
            fallback={
              <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
                جاري تجهيز الجولة التعريفية المتحركة...
              </div>
            }
          >
            <PlatformTour
              settings={publicData.settings}
              grades={publicData.grades}
              passports={publicData.passports}
              hemamPassports={publicData.hemamPassports || []}
              badges={publicData.badges}
              stats={publicData.stats}
              onExit={() => setView('home')}
              onStartJourney={handleStartJourney}
            />
          </Suspense>
        )}

        {(view === 'student_journey' ||
          view === 'student_passport' ||
          view === 'student_vocab' ||
          view === 'student_portfolio') &&
          (user?.role === 'student' ||
            user?.role === 'admin' ||
            user?.role === 'teacher' ||
            user?.role === 'leadership') && (
            <StudentDashboard
              mode={
                view === 'student_journey'
                  ? 'journey'
                  : view === 'student_passport'
                  ? 'passport'
                  : view === 'student_vocab'
                  ? 'vocab'
                  : 'portfolio'
              }
              selectedPassportId={selectedPassportId}
              refreshTrigger={journeyRefreshKey}
              isPreviewMode={
                user?.role === 'admin' || user?.role === 'teacher' || user?.role === 'leadership'
              }
              previewGradeId={previewGradeId}
              previewTrack={previewTrack}
              onSelectPassport={(pid) => {
                setSelectedPassportId(pid);
                setView('student_passport');
              }}
              onBackToJourney={() => {
                setView('student_journey');
                setJourneyRefreshKey((k) => k + 1);
              }}
              onOpenStory={(sid) => {
                setSelectedStoryId(sid);
                setView('student_story');
              }}
              onPassportsChanged={() => {
                invalidateApiCache('/api/student/');
                setJourneyRefreshKey((k) => k + 1);
                loadPublic();
              }}
            />
          )}

        {view === 'student_story' &&
          (user?.role === 'student' ||
            user?.role === 'admin' ||
            user?.role === 'teacher' ||
            user?.role === 'leadership') &&
           selectedStoryId && (
          <Suspense
            fallback={
              <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5 animate-pulse">
                <div className="h-16 bg-white border border-slate-200 rounded-2xl" />
                <div className="h-96 bg-white border border-slate-200 rounded-2xl" />
              </div>
            }
          >
            <StoryWorkspace
              storyId={selectedStoryId}
              isPreviewMode={
                user?.role === 'admin' || user?.role === 'teacher' || user?.role === 'leadership'
              }
              onBackToPassport={(pid) => {
                setSelectedPassportId(pid);
                setView('student_passport');
              }}
              onOpenStory={(sid) => {
                setSelectedStoryId(sid);
              }}
              onRefreshJourney={() => {
                invalidateApiCache('/api/student/');
                setJourneyRefreshKey((k) => k + 1);
              }}
            />
          </Suspense>
        )}

        {view === 'teacher_dashboard' && (user?.role === 'teacher' || user?.role === 'admin') && (
          <Suspense
            fallback={
              <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
                جاري تحميل لوحة المعلم...
              </div>
            }
          >
            <TeacherDashboard
              grades={publicData.grades}
              passports={publicData.passports}
              classroomSections={publicData.settings.classroom_sections}
              onOpenStudentPreview={() => {
                setSelectedPassportId(null);
                setSelectedStoryId(null);
                setView('student_journey');
                setJourneyRefreshKey((k) => k + 1);
              }}
            />
          </Suspense>
        )}

        {view === 'leadership_dashboard' &&
          (user?.role === 'leadership' || user?.role === 'admin') && (
          <Suspense
            fallback={
              <div className="max-w-6xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
                جاري تحميل لوحة المتابعة والإشراف الإداري...
              </div>
            }
          >
            <LeadershipDashboard
              userName={user.name}
              userSpecialty={user.specialty}
              classroomSections={publicData.settings.classroom_sections}
              onOpenStudentPreview={() => {
                setSelectedPassportId(null);
                setSelectedStoryId(null);
                setView('student_journey');
                setJourneyRefreshKey((k) => k + 1);
              }}
            />
          </Suspense>
        )}

        {view === 'admin_dashboard' && user?.role === 'admin' && (
          <Suspense
            fallback={
              <div className="max-w-6xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
                جاري تحميل لوحة إدارة المنصة...
              </div>
            }
          >
            <AdminDashboard
              onRefreshPublic={loadPublic}
              onOpenStudentPreview={() => {
                setSelectedPassportId(null);
                setSelectedStoryId(null);
                setView('student_journey');
                setJourneyRefreshKey((k) => k + 1);
              }}
            />
          </Suspense>
        )}
      </main>

      <AuthModal
        isOpen={authModalOpen}
        initialPortal={authInitialPortal}
        grades={publicData.grades}
        classroomSections={publicData.settings.classroom_sections}
        schoolName={publicData.settings.school_name}
        onClose={() => {
          setAuthModalOpen(false);
        }}
        onSuccess={handleAuthSuccess}
      />

      <ShareModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        title={publicData.settings.platform_name}
        description={publicData.settings.hero_welcome}
      />

      <OfflineIndicator />
    </div>
  );
}
