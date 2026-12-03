import { useState } from 'react';
import { BookOpen, Eye, LogOut, Menu, Share2, X } from 'lucide-react';
import type { PlatformSettings, SessionUser } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

export type AppView =
  | 'home'
  | 'tour'
  | 'student_journey'
  | 'student_passport'
  | 'student_story'
  | 'student_vocab'
  | 'student_portfolio'
  | 'teacher_dashboard'
  | 'leadership_dashboard'
  | 'admin_dashboard';

interface NavbarProps {
  settings: PlatformSettings;
  user: SessionUser | null;
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (tab?: 'student' | 'teacher' | 'leadership' | 'admin') => void;
  onOpenShare: () => void;
  onLogout: () => void;
}

export function Navbar({
  settings,
  user,
  currentView,
  onNavigate,
  onOpenAuth,
  onOpenShare,
  onLogout,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks: Array<{ label: string; action: () => void; active?: boolean; isPreview?: boolean }> =
    user?.role === 'student'
      ? [
          { label: 'الرئيسية', action: () => onNavigate('home'), active: currentView === 'home' },
          {
            label: 'رحلتي القرائية',
            action: () => onNavigate('student_journey'),
            active: currentView === 'student_journey' || currentView === 'student_passport' || currentView === 'student_story',
          },
          {
            label: 'كنز المفردات',
            action: () => onNavigate('student_vocab'),
            active: currentView === 'student_vocab',
          },
          {
            label: 'ملف إنجازي',
            action: () => onNavigate('student_portfolio'),
            active: currentView === 'student_portfolio',
          },
          { label: 'جولة تعريفية', action: () => onNavigate('tour'), active: currentView === 'tour' },
        ]
      : user?.role === 'teacher'
      ? [
          { label: 'الرئيسية', action: () => onNavigate('home'), active: currentView === 'home' },
          {
            label: 'لوحة المعلم',
            action: () => onNavigate('teacher_dashboard'),
            active: currentView === 'teacher_dashboard',
          },
          {
            label: 'معاينة صفحة الطالب',
            action: () => onNavigate('student_journey'),
            active:
              currentView === 'student_journey' ||
              currentView === 'student_passport' ||
              currentView === 'student_story' ||
              currentView === 'student_vocab' ||
              currentView === 'student_portfolio',
            isPreview: true,
          },
          { label: 'جولة تعريفية', action: () => onNavigate('tour'), active: currentView === 'tour' },
        ]
      : user?.role === 'leadership'
      ? [
          { label: 'الرئيسية', action: () => onNavigate('home'), active: currentView === 'home' },
          {
            label: 'لوحة المتابعة والإشراف',
            action: () => onNavigate('leadership_dashboard'),
            active: currentView === 'leadership_dashboard',
          },
          {
            label: 'معاينة صفحة الطالب',
            action: () => onNavigate('student_journey'),
            active:
              currentView === 'student_journey' ||
              currentView === 'student_passport' ||
              currentView === 'student_story' ||
              currentView === 'student_vocab' ||
              currentView === 'student_portfolio',
            isPreview: true,
          },
          { label: 'جولة تعريفية', action: () => onNavigate('tour'), active: currentView === 'tour' },
        ]
      : user?.role === 'admin'
      ? [
          { label: 'الرئيسية', action: () => onNavigate('home'), active: currentView === 'home' },
          {
            label: 'متابعة الطلبة',
            action: () => onNavigate('teacher_dashboard'),
            active: currentView === 'teacher_dashboard',
          },
          {
            label: 'الإشراف الإداري',
            action: () => onNavigate('leadership_dashboard'),
            active: currentView === 'leadership_dashboard',
          },
          {
            label: 'معاينة صفحة الطالب',
            action: () => onNavigate('student_journey'),
            active:
              currentView === 'student_journey' ||
              currentView === 'student_passport' ||
              currentView === 'student_story' ||
              currentView === 'student_vocab' ||
              currentView === 'student_portfolio',
            isPreview: true,
          },
          {
            label: 'لوحة إدارة المنصة',
            action: () => onNavigate('admin_dashboard'),
            active: currentView === 'admin_dashboard',
          },
        ]
      : [
          { label: 'الجوازات الخمسة', action: () => scrollToSection('section-passports', onNavigate) },
          { label: 'رحلة القارئ', action: () => scrollToSection('section-journey', onNavigate) },
          { label: 'الأهداف والمهارات', action: () => scrollToSection('section-goals', onNavigate) },
          { label: 'فريق العمل', action: () => scrollToSection('section-team', onNavigate) },
          { label: 'جولة تعريفية', action: () => onNavigate('tour'), active: currentView === 'tour' },
        ];

  return (
    <header className="no-print sticky top-0 z-40 bg-[#FFFEFA]/92 backdrop-blur border-b border-amber-900/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Brand Title */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 text-right shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-lg py-1 cursor-pointer"
        >
          {settings.logo_url ? (
            <img
              src={settings.logo_url}
              alt={settings.platform_name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-amber-900/15"
            />
          ) : (
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: settings.primary_color || '#0F5132' }}
            >
              <BookOpen className="w-4 h-4" />
            </span>
          )}
          <span className="font-display font-bold text-base sm:text-lg text-slate-900 whitespace-nowrap truncate max-w-[190px] sm:max-w-xs">
            {settings.platform_name || 'مداد MIDAD'}
          </span>
        </button>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-600">
          {navLinks.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={link.action}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                link.active
                  ? 'border-emerald-800 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900 hover:border-amber-700/40'
              }`}
            >
              {link.isPreview && <Eye className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
              <span>{link.label}</span>
            </button>
          ))}
        </nav>

        {/* Zone 3: Install, Share & Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-2">
            <PWAInstallButton variant="navbar" />
            <button
              type="button"
              onClick={onOpenShare}
              title="مشاركة المنصة"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-amber-50 border border-amber-900/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-amber-700" />
              <span>مشاركة</span>
            </button>
          </div>

          {user ? (
            <div className="hidden md:flex items-center gap-2.5">
              <span className="text-xs text-slate-600 whitespace-nowrap max-w-[140px] truncate">
                {user.name}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('student')}
              className="hidden md:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white rounded-lg transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ backgroundColor: settings.primary_color || '#0F5132' }}
            >
              دخول المنصة
            </button>
          )}

          <button
            type="button"
            aria-label="القائمة"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-amber-900/10 bg-[#FFFEFA] px-4 py-4 space-y-2">
          {navLinks.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={() => {
                link.action();
                setMobileOpen(false);
              }}
              className="flex items-center gap-2 w-full text-right px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-amber-50/70 rounded-lg"
            >
              {link.isPreview && <Eye className="w-4 h-4 text-emerald-700 shrink-0" />}
              <span>{link.label}</span>
            </button>
          ))}
          <div className="pt-2 border-t border-amber-900/10 flex flex-wrap items-center gap-2">
            <PWAInstallButton variant="navbar" />
            <button
              type="button"
              onClick={() => {
                onOpenShare();
                setMobileOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-amber-900/15 rounded-lg"
            >
              <Share2 className="w-3.5 h-3.5 text-amber-700" />
              <span>مشاركة الرابط</span>
            </button>
          </div>
          <div className="pt-2 border-t border-amber-900/10">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  setMobileOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج ({user.name})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenAuth('student');
                  setMobileOpen(false);
                }}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white rounded-lg"
                style={{ backgroundColor: settings.primary_color || '#0F5132' }}
              >
                دخول المنصة
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function scrollToSection(id: string, onNavigate: (v: AppView) => void) {
  onNavigate('home');
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}
