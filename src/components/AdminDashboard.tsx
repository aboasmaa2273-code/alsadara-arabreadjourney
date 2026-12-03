import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  Award,
  BookOpen,
  Check,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Layout,
  Link2,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Share2,
  Shield,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, QUESTION_TYPE_LABELS } from '../lib/api';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleWorkspaceSignIn,
  googleWorkspaceSignOut,
  initGoogleWorkspaceAuth,
} from '../lib/firebase';
import {
  createPlatformSpreadsheet,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  GoogleWorkspaceAuthExpiredError,
  listUserSpreadsheets,
  parseStudentsFromSheet,
  parseTeachersFromSheet,
  readSheetRows,
  syncSnapshotToSpreadsheet,
  type DriveSpreadsheetItem,
  type PlatformExportSnapshot,
  type SpreadsheetMetadata,
} from '../lib/googleSheets';
import { getPassportPalette, PASSPORT_COLOR_PRESETS } from '../lib/passportColors';
import type {
  Badge,
  Grade,
  Passport,
  PlatformSettings,
  Question,
  Story,
  StoryStatus,
} from '../types';

const MEMBER_SPECIALTY_OPTIONS = [
  'معلم',
  'معلم لغة عربية',
  'معلم تربية خاصة',
  'أمينة مركز مصادر التعلم',
  'إداري',
  'رئيسة هيئة تدريس المواد العربية',
  'معلم أول',
  'مدير مدرسة',
  'مساعد مدير',
  'مديرة النطاق',
  'القيادة العليا بالمدرسة',
] as const;

interface AdminTeacher {
  id: number;
  username: string;
  full_name: string;
  specialty?: string;
  assigned_grades: number[];
  assigned_sections: string[];
  can_edit_content: boolean;
  is_active: boolean;
}

interface AdminStudent {
  id: number;
  full_name: string;
  grade_id: number;
  grade_name: string;
  section: string;
  student_number?: string | null;
  school_name?: string;
  is_external?: number | boolean;
  access_code?: string | null;
  track?: 'general' | 'hemam';
  is_participant?: boolean;
  stars: number;
  points: number;
}

interface AdminVocab {
  id: number;
  student_name: string;
  story_title?: string;
  word: string;
  meaning: string;
  student_sentence: string;
}

interface AdminDashboardProps {
  onRefreshPublic: () => void;
  onOpenStudentPreview?: () => void;
}

type AdminTab =
  | 'home'
  | 'grades_passports'
  | 'stories'
  | 'rubric_vocab'
  | 'users'
  | 'badges_backup'
  | 'integrations';

export function AdminDashboard({ onRefreshPublic, onOpenStudentPreview }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('home');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [passports, setPassports] = useState<Passport[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [vocabularies, setVocabularies] = useState<AdminVocab[]>([]);

  // Hero Image preview state before saving
  const [previewHeroUrl, setPreviewHeroUrl] = useState<string | null>(null);

  // Team member draft
  const [newTeamRole, setNewTeamRole] = useState('');
  const [newTeamName, setNewTeamName] = useState('');

  // Grade form
  const [newGradeName, setNewGradeName] = useState('');
  const [newGradeDesc, setNewGradeDesc] = useState('');

  // Passport editor & grade-to-grade / hemam transfer state
  const [editingPassport, setEditingPassport] = useState<Partial<Passport> | null>(null);
  const [passportGradeFilter, setPassportGradeFilter] = useState<number>(0);
  const [bulkVisibilityScope, setBulkVisibilityScope] = useState<string>('first');
  const [togglingPassportVisibilityId, setTogglingPassportVisibilityId] = useState<number | null>(null);
  const [bulkPassportVisibilityLoading, setBulkPassportVisibilityLoading] = useState(false);
  const [showPassportTransfer, setShowPassportTransfer] = useState(false);
  const [transferringPassports, setTransferringPassports] = useState(false);
  const [passportTransfer, setPassportTransfer] = useState<{
    action: 'copy' | 'move';
    sourceTrack: 'general' | 'hemam';
    sourceGradeId: number;
    targetGradeIds: number[];
    targetHemam: boolean;
    passportIds: number[];
    includeStories: boolean;
    replaceTarget: boolean;
  }>({
    action: 'copy',
    sourceTrack: 'general',
    sourceGradeId: 0,
    targetGradeIds: [],
    targetHemam: false,
    passportIds: [],
    includeStories: true,
    replaceTarget: false,
  });

  // Story filter, passport portals, selection, transfer & editor
  const [storyFilterGrade, setStoryFilterGrade] = useState<number>(0);
  const [storyFilterTrack, setStoryFilterTrack] = useState<'general' | 'hemam'>('general');
  const [storyFilterPassport, setStoryFilterPassport] = useState<number>(0);
  const [renamingPassportId, setRenamingPassportId] = useState<number | null>(null);
  const [renamePassportDraft, setRenamePassportDraft] = useState('');
  const [renameBadgeLabelDraft, setRenameBadgeLabelDraft] = useState('');
  const [savingPassportRename, setSavingPassportRename] = useState(false);
  const [reorderingPassportId, setReorderingPassportId] = useState<number | null>(null);
  const [confirmDeletePassportId, setConfirmDeletePassportId] = useState<number | null>(null);
  const [deletingPassportId, setDeletingPassportId] = useState<number | null>(null);
  const [portalTransferModal, setPortalTransferModal] = useState<{
    mode: 'single' | 'all';
    passport: Passport | null;
    passportsList: Passport[];
    sourceTrack: 'general' | 'hemam';
    sourceGradeId: number;
    action: 'copy' | 'move';
    targetGradeIds: number[];
    targetHemam: boolean;
    includeStories: boolean;
    replaceTarget: boolean;
  } | null>(null);
  const [selectedStoryIds, setSelectedStoryIds] = useState<number[]>([]);
  const [confirmBulkDeleteStories, setConfirmBulkDeleteStories] = useState(false);
  const [confirmDeleteStoryId, setConfirmDeleteStoryId] = useState<number | null>(null);
  const [transferringStories, setTransferringStories] = useState(false);
  const [storyTransferModal, setStoryTransferModal] = useState<{
    storyIds: number[];
    action: 'copy' | 'move';
    targetGradeId: number;
    targetPassportId: number;
    keepStatus: boolean;
    label: string;
  } | null>(null);
  const [editingStory, setEditingStory] = useState<Partial<Story> | null>(null);
  const [storyParagraphsText, setStoryParagraphsText] = useState('');
  const [storyVocabText, setStoryVocabText] = useState('');
  const [storySkillsText, setStorySkillsText] = useState('');
  const [pdfUploading, setPdfUploading] = useState(false);

  // Question editor & bulk tools
  const [questionStoryId, setQuestionStoryId] = useState<number | null>(null);
  const [storyQuestions, setStoryQuestions] = useState<Question[]>([]);
  const [editingQuestion, setEditingQuestion] = useState<Partial<Question> | null>(null);
  const [questionOptionsText, setQuestionOptionsText] = useState('');
  const [showAutoFillQuestionsPanel, setShowAutoFillQuestionsPanel] = useState(false);
  const [autoFillScope, setAutoFillScope] = useState<'all' | 'hemam' | 'grade' | 'passport'>('all');
  const [autoFillMode, setAutoFillMode] = useState<'empty_only' | 'replace_all'>('empty_only');
  const [autoFillingQuestions, setAutoFillingQuestions] = useState(false);
  const [showBulkQuestionImport, setShowBulkQuestionImport] = useState(false);
  const [bulkQuestionsText, setBulkQuestionsText] = useState('');
  const [bulkQuestionsReplace, setBulkQuestionsReplace] = useState(false);
  const [importingBulkQuestions, setImportingBulkQuestions] = useState(false);

  // Student & Teacher forms
  const [newSectionInput, setNewSectionInput] = useState('');
  const [studentForm, setStudentForm] = useState({
    fullName: '',
    studentNumber: '',
    gradeId: 1,
    section: '1',
    pin: '',
    track: 'general' as 'general' | 'hemam',
    isParticipant: false,
  });
  const [editingStudent, setEditingStudent] = useState<{
    id: number;
    fullName: string;
    studentNumber: string;
    schoolName: string;
    isExternal: boolean;
    gradeId: number;
    section: string;
    track: 'general' | 'hemam';
    isParticipant: boolean;
    newPin: string;
    resetPinToDefault?: boolean;
  } | null>(null);
  const [batchStudentGradeId, setBatchStudentGradeId] = useState<number>(1);
  const [batchStudentSection, setBatchStudentSection] = useState<string>('1');
  const [batchStudentTrack, setBatchStudentTrack] = useState<'general' | 'hemam'>('general');
  const [csvImportText, setCsvImportText] = useState('');
  const [studentFilterScope, setStudentFilterScope] = useState<'all' | 'school' | 'external' | 'hemam' | 'participants'>('all');
  const [studentFilterSection, setStudentFilterSection] = useState<string>('all');
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [teacherForm, setTeacherForm] = useState({
    username: '',
    fullName: '',
    password: '',
    specialty: 'معلم',
    canEditContent: false,
  });
  const [teacherBatchText, setTeacherBatchText] = useState('');
  const [teacherBatchSpecialty, setTeacherBatchSpecialty] = useState<string>('معلم');
  const [teacherBatchCanEdit, setTeacherBatchCanEdit] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<{
    id: number;
    username: string;
    fullName: string;
    specialty: string;
    newPassword: string;
    assignedGrades: number[];
    assignedSections: string[];
    canEditContent: boolean;
    isActive: boolean;
  } | null>(null);
  const [adminPassForm, setAdminPassForm] = useState({
    currentPasscode: '',
    newPasscode: '',
    confirmPasscode: '',
  });
  const [adminPassSaving, setAdminPassSaving] = useState(false);

  // Badge form
  const [badgeForm, setBadgeForm] = useState<Partial<Badge>>({
    title: '',
    description: '',
    icon: 'award',
    color: '#B45309',
    criteria_type: 'stories_completed',
    criteria_value: 1,
    points_reward: 30,
    is_active: true,
  });

  // External Integrations (Google Sheets / Drive, Google Apps Script & GitHub)
  const [integrationsLoading, setIntegrationsLoading] = useState(false);
  const [integrationsSaving, setIntegrationsSaving] = useState(false);
  const [gasPushing, setGasPushing] = useState(false);
  const [githubPushing, setGithubPushing] = useState(false);
  const [generatedGasSecret, setGeneratedGasSecret] = useState('');
  const [githubPushLinks, setGithubPushLinks] = useState<{ htmlUrl?: string; commitUrl?: string } | null>(null);
  const [integrations, setIntegrations] = useState({
    gas_webapp_url: '',
    has_gas_secret: false,
    gas_auto_sync: true,
    gas_last_synced_at: '',
    github_repo: '',
    github_branch: 'main',
    github_backup_path: 'backups/platform-data.json',
    github_auto_sync: true,
    github_last_synced_at: '',
    last_sync_event: '',
    google_spreadsheet_id: '',
    google_spreadsheet_title: '',
    google_spreadsheet_url: '',
    has_github_token: false,
    gas_script_template: '',
  });
  const [googleUserEmail, setGoogleUserEmail] = useState('');
  const [googleTokenReady, setGoogleTokenReady] = useState(false);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [driveSpreadsheets, setDriveSpreadsheets] = useState<DriveSpreadsheetItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [sheetMetadata, setSheetMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [manualSheetInput, setManualSheetInput] = useState('');
  const [selectedDriveSheetId, setSelectedDriveSheetId] = useState('');
  const [selectedImportSheetTab, setSelectedImportSheetTab] = useState('');
  const [importTargetGradeId, setImportTargetGradeId] = useState(0);
  const [sheetsSyncing, setSheetsSyncing] = useState(false);
  const [sheetsImporting, setSheetsImporting] = useState(false);
  const [sheetsConfirmDialog, setSheetsConfirmDialog] = useState<{
    title: string;
    description: string;
    bullets: string[];
    confirmLabel: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [sheetsConfirmBusy, setSheetsConfirmBusy] = useState(false);

  const loadOverview = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const data = await apiFetch<{
        settings: PlatformSettings;
        grades: Grade[];
        passports: Passport[];
        stories: Story[];
        badges: Badge[];
        teachers: AdminTeacher[];
        students: AdminStudent[];
        vocabularies: AdminVocab[];
      }>('/api/admin/overview');
      setSettings(data.settings);
      setGrades(data.grades);
      setPassports(data.passports);
      setStories(data.stories);
      setBadges(data.badges);
      setTeachers(data.teachers);
      setStudents(data.students);
      setVocabularies(data.vocabularies);

      if (data.grades.length > 0 && storyFilterGrade === 0) {
        const gradeWithPassports =
          data.grades.find((g) => data.passports.some((p) => p.grade_id === g.id && p.track === 'general')) ||
          data.grades.find((g) => g.is_active) ||
          data.grades[0];
        setStoryFilterGrade(gradeWithPassports.id);
        setStudentForm((s) => ({ ...s, gradeId: gradeWithPassports.id }));
        setBatchStudentGradeId(gradeWithPassports.id);
        setImportTargetGradeId((prev) => prev || gradeWithPassports.id);
      }
      if (data.grades.length > 0) {
        setPassportTransfer((prev) => {
          if (prev.sourceGradeId !== 0) return prev;
          const srcId = data.grades[0].id;
          const tgtId = data.grades.find((g) => g.id !== srcId)?.id || 0;
          return {
            ...prev,
            sourceGradeId: srcId,
            targetGradeIds: tgtId ? [tgtId] : [],
          };
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الإدارة.');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const handleGoogleWorkspaceError = (err: unknown, fallback: string) => {
    if (err instanceof GoogleWorkspaceAuthExpiredError) {
      clearGoogleAccessToken();
      setGoogleTokenReady(false);
      setGoogleUserEmail('');
      setDriveSpreadsheets([]);
      setSheetMetadata(null);
      setError(err.message);
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  };

  const refreshDriveAndSheetMetadata = async (spreadsheetIdOverride?: string, tokenOverride?: string) => {
    const token = tokenOverride || getGoogleAccessToken();
    if (!token) return;
    setDriveLoading(true);
    try {
      const files = await listUserSpreadsheets(token);
      setDriveSpreadsheets(files);
      const targetId = (spreadsheetIdOverride ?? integrations.google_spreadsheet_id).trim();
      if (targetId) {
        const meta = await getSpreadsheetMetadata(token, targetId);
        setSheetMetadata(meta);
        setSelectedImportSheetTab((prev) => {
          if (prev && meta.sheets.includes(prev)) return prev;
          return meta.sheets.find((s) => s === 'الطلبة') || meta.sheets[0] || '';
        });
      } else {
        setSheetMetadata(null);
        setSelectedImportSheetTab('');
      }
    } catch (err) {
      handleGoogleWorkspaceError(err, 'تعذر قراءة ملفات جداول Google من Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  const loadIntegrations = async () => {
    setIntegrationsLoading(true);
    try {
      const data = await apiFetch<typeof integrations>('/api/admin/integrations');
      setIntegrations(data);
      if (getGoogleAccessToken()) {
        void refreshDriveAndSheetMetadata(data.google_spreadsheet_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات الربط الخارجي.');
    } finally {
      setIntegrationsLoading(false);
    }
  };

  useEffect(() => {
    loadOverview(false);
    const unsubscribeWorkspace = initGoogleWorkspaceAuth(
      (user, token) => {
        setGoogleUserEmail(user.email || user.displayName || 'حساب Google');
        setGoogleTokenReady(Boolean(token));
      },
      () => {
        setGoogleUserEmail('');
        setGoogleTokenReady(false);
      }
    );
    return () => {
      unsubscribeWorkspace();
      if (flashTimerRef.current) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (tab === 'integrations') {
      void loadIntegrations();
    }
  }, [tab]);

  useEffect(() => {
    if (tab === 'integrations' && googleTokenReady && getGoogleAccessToken()) {
      void refreshDriveAndSheetMetadata(integrations.google_spreadsheet_id);
    }
  }, [tab, googleTokenReady]);

  const flash = (msg: string) => {
    setError('');
    setMessage(msg);
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => setMessage(''), 4500);
  };

  const handleSaveSettings = async (overrideSettings?: PlatformSettings) => {
    const target = overrideSettings || settings;
    if (!target) return;
    setError('');
    try {
      const finalSettings =
        previewHeroUrl !== null ? { ...target, hero_image_url: previewHeroUrl } : target;
      const res = await apiFetch<{ settings: PlatformSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(finalSettings),
      });
      setSettings(res.settings);
      setPreviewHeroUrl(null);
      onRefreshPublic();
      flash('تم حفظ الإعدادات وتطبيقها مباشرة على المنصة!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleImageFileUpload = (
    e: ChangeEvent<HTMLInputElement>,
    onUploaded: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const res = await apiFetch<{ url: string }>('/api/admin/upload-image', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        onUploaded(res.url);
        flash('تم رفع الصورة بنجاح. اضغط «حفظ التغييرات» لاعتمادها.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePdfFileUpload = (
    e: ChangeEvent<HTMLInputElement>,
    onUploaded: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('يرجى اختيار ملف بصيغة PDF فقط.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('حجم ملف PDF يتجاوز الحد الأقصى المسموح به (15 ميجابايت).');
      return;
    }
    setPdfUploading(true);
    setError('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const res = await apiFetch<{ url: string }>('/api/admin/upload-pdf', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        onUploaded(res.url);
        flash('تم رفع ملف القصة (PDF) بنجاح. اضغط «حفظ القصة» لاعتماده.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر رفع ملف PDF.');
      } finally {
        setPdfUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    if (!settings) return;
    const sorted = [...settings.sections_config].sort((a, b) => a.order - b.order);
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;
    const temp = sorted[idx];
    sorted[idx] = sorted[targetIdx];
    sorted[targetIdx] = temp;
    const reordered = sorted.map((s, i) => ({ ...s, order: i + 1 }));
    setSettings({ ...settings, sections_config: reordered });
  };

  const moveTeamMember = (idx: number, dir: -1 | 1) => {
    if (!settings) return;
    const list = [...settings.team_members];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;
    setSettings({ ...settings, team_members: list });
  };

  // Grades actions
  const handleAddGrade = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGradeName.trim()) return;
    await apiFetch('/api/admin/grades', {
      method: 'POST',
      body: JSON.stringify({
        name: newGradeName,
        level_order: grades.length + 1,
        is_active: true,
        description: newGradeDesc,
      }),
    });
    setNewGradeName('');
    setNewGradeDesc('');
    await loadOverview(true);
    onRefreshPublic();
    flash('تمت إضافة الصف الدراسي.');
  };

  const toggleGradeActive = async (g: Grade) => {
    await apiFetch(`/api/admin/grades/${g.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...g, is_active: !g.is_active }),
    });
    await loadOverview(true);
    onRefreshPublic();
  };

  // Passport save
  const handleSavePassport = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPassport) return;
    if (editingPassport.id) {
      await apiFetch(`/api/admin/passports/${editingPassport.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingPassport),
      });
    } else {
      await apiFetch('/api/admin/passports', {
        method: 'POST',
        body: JSON.stringify(editingPassport),
      });
    }
    setEditingPassport(null);
    await loadOverview(true);
    onRefreshPublic();
    flash('تم حفظ بيانات الجواز القرائي.');
  };

  const handleTogglePassportVisibility = async (passport: Passport) => {
    const nextHidden = !Boolean(passport.is_hidden);
    setTogglingPassportVisibilityId(passport.id);
    setError('');
    try {
      await apiFetch(`/api/admin/passports/${passport.id}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify({ is_hidden: nextHidden }),
      });
      await loadOverview(true);
      onRefreshPublic();
      flash(
        nextHidden
          ? `تم إخفاء «${passport.title}» عن الطلبة والصفحة الرئيسة بنجاح.`
          : `تم إظهار «${passport.title}» للطلبة والصفحة الرئيسة بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة إظهار الجواز.');
    } finally {
      setTogglingPassportVisibilityId(null);
    }
  };

  const handleBulkPassportVisibility = async (
    scope: { gradeId?: number; track: 'general' | 'hemam' },
    isHidden: boolean
  ) => {
    setBulkPassportVisibilityLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ ok: boolean; updatedCount: number; is_hidden: boolean }>(
        '/api/admin/passports/bulk-visibility',
        {
          method: 'POST',
          body: JSON.stringify({
            gradeId: scope.gradeId,
            track: scope.track,
            is_hidden: isHidden,
          }),
        }
      );
      await loadOverview(true);
      onRefreshPublic();
      flash(
        isHidden
          ? `تم إخفاء ${res.updatedCount} جواز دفعة واحدة عن الطلبة والصفحة الرئيسة.`
          : `تم إظهار ${res.updatedCount} جواز دفعة واحدة للطلبة والصفحة الرئيسة.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ الإخفاء أو الإظهار الجماعي للجوازات.');
    } finally {
      setBulkPassportVisibilityLoading(false);
    }
  };

  const handleDeletePassportComplete = async (passport: Passport) => {
    setDeletingPassportId(passport.id);
    setError('');
    try {
      const res = await apiFetch<{ ok: boolean; deletedId: number; title?: string; deletedStories?: number }>(
        `/api/admin/passports/${passport.id}`,
        { method: 'DELETE' }
      );
      setConfirmDeletePassportId(null);
      if (editingPassport?.id === passport.id) setEditingPassport(null);
      if (renamingPassportId === passport.id) setRenamingPassportId(null);
      if (portalTransferModal?.passport?.id === passport.id) setPortalTransferModal(null);
      if (storyFilterPassport === passport.id) {
        setStoryFilterPassport(0);
        setSelectedStoryIds([]);
        setEditingStory(null);
        setQuestionStoryId(null);
      }
      await loadOverview(true);
      onRefreshPublic();
      flash(
        `تم حذف الجواز «${res.title || passport.title}» بالكامل${
          res.deletedStories ? ` مع ${res.deletedStories} قصة مرتبطة به` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الجواز بالكامل.');
    } finally {
      setDeletingPassportId(null);
    }
  };

  const handleTransferPassports = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const totalTargets =
      passportTransfer.targetGradeIds.length + (passportTransfer.targetHemam ? 1 : 0);
    if (passportTransfer.sourceTrack === 'general' && !passportTransfer.sourceGradeId) {
      setError('يرجى تحديد الصف المصدر.');
      return;
    }
    if (totalTargets === 0) {
      setError('يرجى اختيار صف هدف واحد على الأقل أو ركن الدعم الأكاديمي وأصحاب الهمم.');
      return;
    }
    if (passportTransfer.action === 'move' && totalTargets > 1) {
      setError('عملية النقل تتم إلى وجهة واحدة فقط؛ للنسخ إلى عدة صفوف اختر النسخ.');
      return;
    }
    setTransferringPassports(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        action: 'copy' | 'move';
        transferredPassports: number;
        transferredStories: number;
        transferredQuestions: number;
      }>('/api/admin/passports/transfer-grade', {
        method: 'POST',
        body: JSON.stringify(passportTransfer),
      });
      await loadOverview(true);
      onRefreshPublic();
      setShowPassportTransfer(false);
      if (passportTransfer.targetGradeIds.length === 1 && !passportTransfer.targetHemam) {
        setPassportGradeFilter(passportTransfer.targetGradeIds[0]);
      }
      const verb = res.action === 'move' ? 'نقل' : 'نسخ';
      flash(
        `تم ${verb} ${res.transferredPassports} جواز و${res.transferredStories} قصة مع ${res.transferredQuestions} سؤال بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نقل أو نسخ الجوازات.');
    } finally {
      setTransferringPassports(false);
    }
  };

  const openStoryTransfer = (storyIds: number[], action: 'copy' | 'move', label: string) => {
    setError('');
    const defaultGradeId = storyFilterGrade || grades[0]?.id || 1;
    const defaultPassport =
      passports.find((p) => p.grade_id === defaultGradeId && p.track === 'general') ||
      passports[0];
    setStoryTransferModal({
      storyIds,
      action,
      targetGradeId: defaultPassport?.grade_id || defaultGradeId,
      targetPassportId: defaultPassport?.id || 0,
      keepStatus: true,
      label,
    });
  };

  const handleExecuteStoryTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!storyTransferModal || !storyTransferModal.targetPassportId) {
      setError('يرجى اختيار الجواز الهدف.');
      return;
    }
    setTransferringStories(true);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        action: 'copy' | 'move';
        affectedCount: number;
        copiedQuestions?: number;
      }>('/api/admin/stories/bulk-action', {
        method: 'POST',
        body: JSON.stringify({
          action: storyTransferModal.action,
          storyIds: storyTransferModal.storyIds,
          targetPassportId: storyTransferModal.targetPassportId,
          keepStatus: storyTransferModal.keepStatus,
        }),
      });
      const verb = res.action === 'move' ? 'نقل' : 'نسخ';
      setStoryTransferModal(null);
      setSelectedStoryIds([]);
      await loadOverview(true);
      onRefreshPublic();
      flash(
        `تم ${verb} ${res.affectedCount} قصة${
          res.copiedQuestions ? ` مع ${res.copiedQuestions} سؤال` : ''
        } إلى الجواز الهدف بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نقل أو نسخ القصص.');
    } finally {
      setTransferringStories(false);
    }
  };

  const handleBulkDeleteStories = async () => {
    if (selectedStoryIds.length === 0) return;
    setTransferringStories(true);
    setError('');
    try {
      const res = await apiFetch<{ ok: boolean; affectedCount: number }>(
        '/api/admin/stories/bulk-action',
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'delete',
            storyIds: selectedStoryIds,
          }),
        }
      );
      setSelectedStoryIds([]);
      setConfirmBulkDeleteStories(false);
      await loadOverview(true);
      onRefreshPublic();
      flash(`تم حذف ${res.affectedCount} قصة بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف القصص المحددة.');
    } finally {
      setTransferringStories(false);
    }
  };

  const getPassportOrdinalLabel = (orderIndex: number): string => {
    const ordinals = ['الجواز الأول', 'الجواز الثاني', 'الجواز الثالث', 'الجواز الرابع', 'الجواز الخامس', 'الجواز السادس', 'الجواز السابع'];
    return ordinals[orderIndex - 1] || `الجواز ${orderIndex}`;
  };

  const getPassportBadgeDisplay = (p: Passport, fallbackOrder?: number): string => {
    const custom = (p.badge_label || '').trim();
    if (custom) return custom;
    return getPassportOrdinalLabel(fallbackOrder ?? p.order_index);
  };

  const openRenamePassport = (p: Passport) => {
    setError('');
    setRenamingPassportId(p.id);
    setRenamePassportDraft(p.title);
    setRenameBadgeLabelDraft((p.badge_label || '').trim() || getPassportOrdinalLabel(p.order_index));
  };

  const handleSavePassportRename = async (passportId: number) => {
    const cleanTitle = renamePassportDraft.trim();
    const cleanBadge = renameBadgeLabelDraft.trim();
    if (cleanTitle.length < 2) {
      setError('يرجى كتابة اسم صالح للجواز (حرفان على الأقل).');
      return;
    }
    setSavingPassportRename(true);
    setError('');
    try {
      await apiFetch(`/api/admin/passports/${passportId}/rename`, {
        method: 'PATCH',
        body: JSON.stringify({ title: cleanTitle, badge_label: cleanBadge }),
      });
      setRenamingPassportId(null);
      await loadOverview(true);
      onRefreshPublic();
      flash('تم تحديث اسم الجواز والشارة الصغيرة وحفظهما بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير اسم الجواز.');
    } finally {
      setSavingPassportRename(false);
    }
  };

  const handleReorderPassport = async (passportId: number, direction: 'up' | 'down') => {
    setReorderingPassportId(passportId);
    setError('');
    try {
      await apiFetch('/api/admin/passports/reorder', {
        method: 'POST',
        body: JSON.stringify({ passportId, direction }),
      });
      await loadOverview(true);
      onRefreshPublic();
      flash('تم تحديث ترتيب الجوازات داخل الصف بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل ترتيب الجواز.');
    } finally {
      setReorderingPassportId(null);
    }
  };

  const handleSavePassportColor = async (passportId: number, color: string) => {
    const cleanColor = color.trim().toUpperCase();
    setError('');
    setPassports((prev) =>
      prev.map((item) => (item.id === passportId ? { ...item, color: cleanColor } : item))
    );
    try {
      await apiFetch(`/api/admin/passports/${passportId}/color`, {
        method: 'PATCH',
        body: JSON.stringify({ color: cleanColor }),
      });
      await loadOverview(true);
      onRefreshPublic();
      flash('تم تحديث لون الجواز وحفظه بنجاح.');
    } catch (err) {
      await loadOverview(true);
      setError(err instanceof Error ? err.message : 'تعذر تحديث لون الجواز.');
    }
  };

  const handleApplyOfficialPassportColors = async (
    scope?: { gradeId?: number; track?: 'general' | 'hemam' | 'all' }
  ) => {
    setError('');
    try {
      await apiFetch('/api/admin/passports/apply-official-colors', {
        method: 'POST',
        body: JSON.stringify(scope || { track: 'all' }),
      });
      await loadOverview(true);
      onRefreshPublic();
      flash('تم تطبيق الألوان المعتمدة لتحدي القراءة (الأحمر، الأخضر، الأزرق، الفضي، الذهبي) بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق الألوان الرسمية.');
    }
  };

  const openPortalTransfer = (passport: Passport, action: 'copy' | 'move') => {
    setError('');
    const sourceTrack = passport.track === 'hemam' ? 'hemam' : 'general';
    const availableGrades =
      sourceTrack === 'hemam' ? grades : grades.filter((g) => g.id !== passport.grade_id);
    setPortalTransferModal({
      mode: 'single',
      passport,
      passportsList: [passport],
      sourceTrack,
      sourceGradeId: passport.grade_id,
      action,
      targetGradeIds: availableGrades[0] ? [availableGrades[0].id] : [],
      targetHemam: false,
      includeStories: true,
      replaceTarget: false,
    });
  };

  const openBulkPortalTransfer = (
    list: Passport[],
    sourceTrack: 'general' | 'hemam',
    sourceGradeId: number,
    action: 'copy' | 'move'
  ) => {
    setError('');
    const availableGrades =
      sourceTrack === 'hemam' ? grades : grades.filter((g) => g.id !== sourceGradeId);
    setPortalTransferModal({
      mode: 'all',
      passport: null,
      passportsList: list,
      sourceTrack,
      sourceGradeId,
      action,
      targetGradeIds: availableGrades[0] ? [availableGrades[0].id] : [],
      targetHemam: false,
      includeStories: true,
      replaceTarget: false,
    });
  };

  const handleExecutePortalTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!portalTransferModal) return;
    const totalTargets =
      portalTransferModal.targetGradeIds.length + (portalTransferModal.targetHemam ? 1 : 0);
    if (totalTargets === 0) {
      setError('يرجى اختيار صف هدف واحد على الأقل أو ركن الدعم الأكاديمي وأصحاب الهمم.');
      return;
    }
    if (portalTransferModal.action === 'move' && totalTargets > 1) {
      setError('عملية النقل تتم إلى وجهة واحدة فقط؛ للنشر في أكثر من صف استخدم النسخ.');
      return;
    }
    setTransferringPassports(true);
    setError('');
    try {
      const passportIdsPayload =
        portalTransferModal.mode === 'single' && portalTransferModal.passport
          ? [portalTransferModal.passport.id]
          : portalTransferModal.passportsList.map((p) => p.id);
      const res = await apiFetch<{
        ok: boolean;
        action: 'copy' | 'move';
        transferredPassports: number;
        transferredStories: number;
        transferredQuestions: number;
      }>('/api/admin/passports/transfer-grade', {
        method: 'POST',
        body: JSON.stringify({
          action: portalTransferModal.action,
          sourceTrack: portalTransferModal.sourceTrack,
          sourceGradeId: portalTransferModal.sourceGradeId,
          targetGradeIds: portalTransferModal.targetGradeIds,
          targetHemam: portalTransferModal.targetHemam,
          passportIds: passportIdsPayload,
          includeStories: portalTransferModal.includeStories,
          replaceTarget: portalTransferModal.replaceTarget,
        }),
      });
      const verb = res.action === 'move' ? 'نقل' : 'نسخ';
      const movedToHemam = portalTransferModal.targetHemam && portalTransferModal.targetGradeIds.length === 0;
      const movedGradeId = portalTransferModal.targetGradeIds[0];
      setPortalTransferModal(null);
      if (res.action === 'move') {
        if (movedToHemam) {
          setStoryFilterTrack('hemam');
          setStoryFilterPassport(0);
        } else if (movedGradeId) {
          setStoryFilterTrack('general');
          setStoryFilterGrade(movedGradeId);
          setStoryFilterPassport(0);
        }
      }
      await loadOverview(true);
      onRefreshPublic();
      flash(
        `تم ${verb} (${res.transferredPassports} جواز) و${res.transferredStories} قصة مع ${res.transferredQuestions} سؤال بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نسخ أو نقل الجوازات.');
    } finally {
      setTransferringPassports(false);
    }
  };

  // Story save
  const openStoryEditor = (st?: Story, presetPassportId?: number) => {
    setError('');
    if (st) {
      setEditingStory({
        ...st,
        story_mode: st.story_mode || 'traditional',
        pdf_url: st.pdf_url || '',
        interactive_url: st.interactive_url || '',
      });
      setStoryParagraphsText((st.paragraphs || []).join('\n\n'));
      setStoryVocabText((st.key_vocab || []).map((v) => `${v.word} : ${v.meaning}`).join('\n'));
      setStorySkillsText((st.target_skills || []).join('، '));
    } else {
      const targetPid = presetPassportId || storyFilterPassport || passports[0]?.id || 1;
      const targetP = passports.find((p) => p.id === targetPid);
      const existingInPassport = stories.filter((s) => s.passport_id === targetPid);
      const nextSlot = existingInPassport.reduce((max, s) => Math.max(max, s.slot_number || 0), 0) + 1;
      setEditingStory({
        grade_id: targetP?.track === 'general' ? targetP.grade_id : storyFilterGrade || grades[0]?.id || 1,
        passport_id: targetPid,
        slot_number: nextSlot,
        title: '',
        author: '',
        genre: 'قصة تربوية',
        difficulty: 'مبتدئ',
        summary_brief: '',
        cover_image: '',
        pdf_url: '',
        interactive_url: '',
        estimated_minutes: 5,
        status: 'published',
        story_mode: 'traditional',
      });
      setStoryParagraphsText('');
      setStoryVocabText('');
      setStorySkillsText('الفكرة الرئيسة، تحليل الشخصية');
    }
  };

  const handleSaveStory = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStory) return;
    setError('');

    const mode = editingStory.story_mode || 'traditional';
    if (mode === 'pdf' && !(editingStory.pdf_url || '').trim()) {
      setError('يرجى رفع ملف PDF أو إدخال رابط ملف PDF صالح قبل حفظ القصة.');
      return;
    }
    if (mode === 'interactive_link' && !(editingStory.interactive_url || '').trim()) {
      setError('يرجى إدخال رابط القصة التفاعلية (https://...) قبل حفظ القصة.');
      return;
    }

    const paragraphs = storyParagraphsText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const key_vocab = storyVocabText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [word, ...rest] = line.split(':');
        return { word: (word || '').trim(), meaning: rest.join(':').trim() };
      })
      .filter((v) => v.word);
    const target_skills = storySkillsText
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = { ...editingStory, story_mode: mode, paragraphs, key_vocab, target_skills };
    try {
      if (editingStory.id) {
        await apiFetch(`/api/admin/stories/${editingStory.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/stories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setEditingStory(null);
      await loadOverview(true);
      onRefreshPublic();
      flash('تم حفظ القصة بنجاح!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ القصة.');
    }
  };

  const openQuestionsManager = async (storyId: number) => {
    setQuestionStoryId(storyId);
    const data = await apiFetch<{ questions: Question[] }>(`/api/admin/stories/${storyId}/questions`);
    setStoryQuestions(data.questions);
    setEditingQuestion(null);
  };

  const handleSaveQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingQuestion || !questionStoryId) return;
    const options = questionOptionsText
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    const payload = { ...editingQuestion, story_id: questionStoryId, options };
    if (editingQuestion.id) {
      await apiFetch(`/api/admin/questions/${editingQuestion.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch('/api/admin/questions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    setEditingQuestion(null);
    await openQuestionsManager(questionStoryId);
    await loadOverview(true);
    flash('تم حفظ السؤال.');
  };

  const parseCsvLine = (line: string, delimiter: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const parseBulkQuestionRows = (rawText: string) => {
    const cleanText = rawText.replace(/^\uFEFF/, '');
    const lines = cleanText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedRows: Array<{
      storyId?: number;
      gradeName?: string;
      passportTitle?: string;
      slotNumber?: number;
      storyTitle?: string;
      prompt: string;
      questionType?: string;
      options?: string[];
      correctAnswer?: string;
      modelAnswer?: string;
      feedbackExplanation?: string;
      skillTag?: string;
    }> = [];

    for (const line of lines) {
      const delimiter = line.includes('\t') ? '\t' : line.includes(',') ? ',' : line.includes(';') ? ';' : '|';
      const cols = parseCsvLine(line, delimiter);
      if (cols.length < 2) continue;

      const joinedHeader = cols.slice(0, 6).join(' ');
      if (/معرف|story_id/i.test(joinedHeader) && /السؤال|prompt/i.test(joinedHeader)) {
        continue;
      }

      // Full 11-column template:
      // 0: storyId, 1: gradeName, 2: passportTitle, 3: slotNumber, 4: storyTitle,
      // 5: prompt, 6: questionType, 7: options (separated by | or ;), 8: correctAnswer,
      // 9: modelAnswer/feedback, 10: skillTag
      if (cols.length >= 6) {
        const rawId = Number(normalizeArabicDigits(cols[0] || ''));
        const storyId = Number.isInteger(rawId) && rawId > 0 ? rawId : undefined;
        const gradeName = cols[1] || '';
        const passportTitle = cols[2] || '';
        const rawSlot = Number(normalizeArabicDigits(cols[3] || ''));
        const slotNumber = Number.isInteger(rawSlot) && rawSlot > 0 ? rawSlot : undefined;
        const storyTitle = cols[4] || '';
        const prompt = (cols[5] || '').trim();
        if (prompt.length < 3) continue;

        const questionType = (cols[6] || '').trim() || undefined;
        const optionsRaw = (cols[7] || '').trim();
        const options = optionsRaw
          ? optionsRaw
              .split(/\s*\|\s*|\s*;\s*|\s*؛\s*/)
              .map((o) => o.trim())
              .filter(Boolean)
          : [];
        const correctAnswer = (cols[8] || '').trim();
        const modelOrFeedback = (cols[9] || '').trim();
        const skillTag = (cols[10] || '').trim() || undefined;

        parsedRows.push({
          storyId,
          gradeName,
          passportTitle,
          slotNumber,
          storyTitle,
          prompt,
          questionType,
          options,
          correctAnswer,
          modelAnswer: modelOrFeedback,
          feedbackExplanation: modelOrFeedback,
          skillTag,
        });
      }
    }

    return parsedRows;
  };

  const handleDownloadQuestionTemplate = (onlyEmptyStories: boolean) => {
    const targetStories = stories
      .filter((st) => (!onlyEmptyStories ? true : (st.question_count ?? 0) === 0))
      .sort((a, b) => a.grade_id - b.grade_id || a.passport_id - b.passport_id || a.slot_number - b.slot_number);

    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const headers = [
      'معرف_القصة',
      'الصف_أو_المسار',
      'الجواز',
      'رقم_الموقع',
      'عنوان_القصة',
      'نص_السؤال',
      'نوع_السؤال',
      'الخيارات_مفصولة_بـ_|',
      'الإجابة_الصحيحة',
      'الإجابة_النموذجية_أو_التفسير',
      'المهارة',
    ];

    const lines = [headers.map(escapeCsv).join(',')];
    for (const st of targetStories) {
      const pObj = passports.find((p) => p.id === st.passport_id);
      const gObj = grades.find((g) => g.id === st.grade_id);
      const trackOrGrade = pObj?.track === 'hemam' ? 'الدعم وأصحاب الهمم' : gObj?.name || '';
      lines.push(
        [
          st.id,
          trackOrGrade,
          pObj?.title || '',
          st.slot_number,
          st.title,
          '',
          'اختيار من متعدد',
          '',
          '',
          '',
          'الفهم القرائي',
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = onlyEmptyStories ? 'قالب-أسئلة-القصص-الفارغة.csv' : 'قالب-أسئلة-جميع-القصص.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleRunAutoFillQuestions = async (
    scope: 'all' | 'hemam' | 'grade' | 'passport' | 'story',
    mode: 'empty_only' | 'replace_all',
    overrideStoryId?: number
  ) => {
    setAutoFillingQuestions(true);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        storiesUpdated: number;
        questionsCreated: number;
        skippedStories: number;
      }>('/api/admin/questions/auto-fill', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          mode,
          gradeId: storyFilterGrade || grades[0]?.id || 0,
          passportId: storyFilterPassport || 0,
          storyId: overrideStoryId || questionStoryId || 0,
        }),
      });
      await loadOverview(true);
      if (scope === 'story' && (overrideStoryId || questionStoryId)) {
        await openQuestionsManager(overrideStoryId || questionStoryId!);
      }
      setShowAutoFillQuestionsPanel(false);
      if (res.storiesUpdated === 0) {
        flash('جميع القصص في النطاق المحدد تحتوي بالفعل على أسئلة.');
      } else {
        flash(
          `تمت تعبئة ${res.questionsCreated} سؤالًا تلقائيًا عبر ${res.storiesUpdated} قصة بنجاح!`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ التعبئة التلقائية للأسئلة.');
    } finally {
      setAutoFillingQuestions(false);
    }
  };

  const handleImportBulkQuestions = async (e: FormEvent) => {
    e.preventDefault();
    const rows = parseBulkQuestionRows(bulkQuestionsText);
    if (rows.length === 0) {
      setError('لم يتم العثور على أسئلة صالحة؛ يرجى التأكد من تنسيق القالب ووجود نص السؤال.');
      return;
    }
    setImportingBulkQuestions(true);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        importedCount: number;
        affectedStories: number;
        skippedRows: number;
      }>('/api/admin/questions/import', {
        method: 'POST',
        body: JSON.stringify({
          rows,
          replaceExisting: bulkQuestionsReplace,
        }),
      });
      setBulkQuestionsText('');
      setShowBulkQuestionImport(false);
      await loadOverview(true);
      flash(
        `تم استيراد ${res.importedCount} سؤالًا بنجاح وتوزيعها على ${res.affectedStories} قصة${
          res.skippedRows > 0 ? ` (تم تخطي ${res.skippedRows} صف غير مطابق)` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استيراد الأسئلة.');
    } finally {
      setImportingBulkQuestions(false);
    }
  };

  const normalizeArabicDigits = (s: string) =>
    s
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');

  const parseStudentBatchLines = (raw: string) => {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => normalizeArabicDigits(l).trim())
      .filter(Boolean);

    return lines
      .map((line) => {
        // Skip header rows pasted from Excel
        if (/^(الاسم|اسم الطالب|م\s*[\t,;])/.test(line) && /(رقم الطالب|الرقم)/.test(line)) {
          return null;
        }

        let cols = line
          .split(/\t|,|;|\|/)
          .map((c) => c.trim())
          .filter(Boolean);

        // Fallback if user typed "الاسم - 20251489" or "الاسم 20251489"
        if (cols.length === 1) {
          const dashParts = line.split(/\s+[-–—]\s+/).map((c) => c.trim()).filter(Boolean);
          if (dashParts.length >= 2) {
            cols = dashParts;
          } else {
            const matchTrail = line.match(/^(.+?)\s+([0-9A-Za-z-]{4,})$/);
            const matchLead = line.match(/^([0-9A-Za-z-]{4,})\s+(.+?)$/);
            if (matchTrail && /[\u0600-\u06FFa-zA-Z]/.test(matchTrail[1])) {
              cols = [matchTrail[1].trim(), matchTrail[2].trim()];
            } else if (matchLead && /[\u0600-\u06FFa-zA-Z]/.test(matchLead[2])) {
              cols = [matchLead[1].trim(), matchLead[2].trim()];
            }
          }
        }

        if (cols.length < 2) return null;

        // Support legacy 4-col format: fullName, gradeId, section, pin
        if (cols.length >= 4 && /^\d+$/.test(cols[1]) && /^\d{4,6}$/.test(cols[3])) {
          return {
            fullName: cols[0],
            gradeId: Number(cols[1]),
            section: cols[2],
            pin: cols[3],
            studentNumber: undefined,
          };
        }

        // Ignore leading serial number column (e.g., "1 | راشد محمد | 20251489")
        if (cols.length >= 3 && /^\d{1,3}$/.test(cols[0])) {
          cols = cols.slice(1);
        }

        const isIdToken = (c: string) => {
          const clean = c.replace(/\s+/g, '');
          return /^[0-9A-Za-z-]{4,}$/.test(clean) && /\d{4,}/.test(clean) && !/[\u0600-\u06FF]/.test(clean);
        };

        const idCol = cols.find((c) => isIdToken(c));
        const nameCol = cols.find((c) => c !== idCol && /[\u0600-\u06FFa-zA-Z]/.test(c));

        if (idCol && nameCol) {
          return { fullName: nameCol, studentNumber: idCol.replace(/\s+/g, '') };
        }

        const firstIsId = /^[0-9A-Za-z-]{4,}$/.test(cols[0]) && !/[\u0600-\u06FF]/.test(cols[0]);
        const secondIsId = /^[0-9A-Za-z-]{4,}$/.test(cols[1]) && !/[\u0600-\u06FF]/.test(cols[1]);

        if (firstIsId && !secondIsId) {
          return { studentNumber: cols[0].replace(/\s+/g, ''), fullName: cols[1] };
        }
        if (secondIsId && !firstIsId) {
          return { fullName: cols[0], studentNumber: cols[1].replace(/\s+/g, '') };
        }
        return { fullName: cols[0], studentNumber: cols[1].replace(/\s+/g, '') };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r && r.fullName));
  };

  const handleImportStudentsCsv = async () => {
    if (savingUser) return;
    setError('');
    const rows = parseStudentBatchLines(csvImportText);
    if (rows.length === 0) {
      setError('يرجى إدخال سطر واحد على الأقل يحتوي على الاسم ورقم الطالب (مثال: راشد محمد العامري, 20251489).');
      return;
    }
    setSavingUser(true);
    try {
      const res = await apiFetch<{ added: number; skipped: number }>('/api/admin/students/import', {
        method: 'POST',
        body: JSON.stringify({
          gradeId: batchStudentGradeId,
          section: batchStudentSection,
          schoolName: settings?.school_name,
          track: batchStudentTrack,
          rows,
        }),
      });
      setCsvImportText('');
      await loadOverview(true);
      onRefreshPublic();
      flash(
        `تم استيراد ${res.added} طالب إلى الشعبة ${batchStudentSection} بنجاح وحفظهم في قاعدة البيانات السحابية (كلمة المرور التلقائية: آخر ٤ أرقام من رقم الطالب من جهة اليمين). تم تجاوز ${res.skipped} صف مكرر أو ناقص.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استيراد قائمة الطلاب.');
    } finally {
      setSavingUser(false);
    }
  };

  const parseTeacherBatchLines = (raw: string) => {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => normalizeArabicDigits(l).trim())
      .filter(Boolean);

    const parseBoolToken = (val?: string) => {
      if (val === undefined) return undefined;
      const lower = val.trim().toLowerCase();
      if (['نعم', 'true', '1', 'yes'].includes(lower)) return true;
      if (['لا', 'false', '0', 'no'].includes(lower)) return false;
      return undefined;
    };

    return lines
      .map((line) => {
        if (/^(الاسم|اسم المعلم|اسم العضو|م\s*[\t,;])/.test(line) && /(المستخدم|كلمة المرور|المرور)/.test(line)) {
          return null;
        }
        let cols = line
          .split(/\t|,|;|\|/)
          .map((c) => c.trim())
          .filter(Boolean);
        if (cols.length < 3) {
          const dashParts = line.split(/\s+[-–—]\s+/).map((c) => c.trim()).filter(Boolean);
          if (dashParts.length >= 3) {
            cols = dashParts;
          }
        }
        if (cols.length >= 4 && /^\d{1,3}$/.test(cols[0])) {
          cols = cols.slice(1);
        }
        if (cols.length < 3) return null;

        const fourthBool = parseBoolToken(cols[3]);
        const specialty = fourthBool === undefined && cols[3] ? cols[3] : undefined;
        const canEditContent = fourthBool !== undefined ? fourthBool : parseBoolToken(cols[4]);

        return {
          fullName: cols[0],
          username: cols[1].trim(),
          password: cols[2].trim(),
          specialty,
          canEditContent,
        };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r && r.fullName && r.username && r.password));
  };

  const handleImportTeachersBatch = async () => {
    if (savingUser) return;
    setError('');
    const rows = parseTeacherBatchLines(teacherBatchText);
    if (rows.length === 0) {
      setError('يرجى إدخال بيانات الأعضاء بالصيغة: الاسم الكامل, اسم المستخدم, كلمة المرور (6 أحرف فأكثر).');
      return;
    }
    setSavingUser(true);
    try {
      const res = await apiFetch<{ added: number; skipped: number }>('/api/admin/teachers/import', {
        method: 'POST',
        body: JSON.stringify({
          rows,
          defaultSpecialty: teacherBatchSpecialty,
          defaultCanEditContent: teacherBatchCanEdit,
        }),
      });
      setTeacherBatchText('');
      await loadOverview(true);
      onRefreshPublic();
      flash(`تمت إضافة ${res.added} عضو وحفظهم في قاعدة البيانات السحابية (وتجاوز ${res.skipped} مكرر أو بكلمة مرور أقل من 6 أحرف).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استيراد الأعضاء.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDownloadBackup = async () => {
    const data = await apiFetch<Record<string, unknown>>('/api/admin/backup');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sadara-reading-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading || !settings) {
    return <div className="max-w-7xl mx-auto px-4 py-16 text-center text-sm text-slate-500">جاري تحميل لوحة إدارة المنصة...</div>;
  }

  const filteredStories = stories.filter((s) => {
    const passportObj = passports.find((p) => p.id === s.passport_id);
    if (storyFilterPassport) {
      return s.passport_id === storyFilterPassport;
    }
    if (storyFilterGrade && s.grade_id !== storyFilterGrade && passportObj?.track !== 'hemam') return false;
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header + Nav */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display font-bold text-2xl text-slate-900">لوحة إدارة المنصة</h1>
            {onOpenStudentPreview && (
              <button
                type="button"
                onClick={onOpenStudentPreview}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer shadow-xs"
              >
                <Eye className="w-4 h-4" />
                <span>معاينة صفحة الطالب</span>
              </button>
            )}
          </div>
          <p className="text-xs text-slate-600">
            تحكم كامل في الصفحة الرئيسية، الصورة، الصفوف، الجوازات، الـ ٥٠ قصة، الأسئلة، التلخيص، والحسابات دون تعديل الكود.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
          {(
            [
              ['home', 'الواجهة والصورة', Layout],
              ['grades_passports', 'الصفوف والجوازات', Layers],
              ['stories', 'القصص والأسئلة', BookOpen],
              ['rubric_vocab', 'التلخيص والمفردات', Edit3],
              ['users', 'الطلبة والمعلمون', Users],
              ['badges_backup', 'الأوسمة والنسخ', Award],
              ['integrations', 'الربط (Sheets و GitHub)', Share2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold cursor-pointer ${
                tab === id ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {/* TAB 1: HOMEPAGE, HERO IMAGE & TEAM */}
      {tab === 'home' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hero Image & Logo Manager */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-emerald-800" />
                <span>إدارة صورة الصفحة الرئيسية والشعار</span>
              </h2>

              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 h-52 flex items-center justify-center">
                {(previewHeroUrl ?? settings.hero_image_url) ? (
                  <img
                    src={previewHeroUrl ?? settings.hero_image_url}
                    alt="معاينة صورة الواجهة"
                    className={`w-full h-full ${
                      settings.hero_image_fit === 'contain' ? 'object-contain' : 'object-cover'
                    }`}
                  />
                ) : (
                  <p className="text-xs text-slate-400">لا توجد صورة — سيظهر البديل التصميمي التلقائي</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>رفع / استبدال الصورة</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleImageFileUpload(e, (url) => setPreviewHeroUrl(url))}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setPreviewHeroUrl('');
                    setSettings({ ...settings, hero_image_url: '' });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-red-50 hover:bg-red-100 text-red-700 rounded-xl cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف الصورة</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">موضع الصورة</label>
                  <select
                    value={settings.hero_image_position}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        hero_image_position: e.target.value as 'left' | 'right' | 'banner',
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="left">جانب العنوان (يسار)</option>
                    <option value="right">جانب العنوان (يمين)</option>
                    <option value="banner">بانر عريض أسفل الترحيب</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">طريقة الاحتواء</label>
                  <select
                    value={settings.hero_image_fit}
                    onChange={(e) =>
                      setSettings({ ...settings, hero_image_fit: e.target.value as 'cover' | 'contain' })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="cover">ملء الإطار (Cover)</option>
                    <option value="contain">احتواء كامل (Contain)</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">شعار المنصة (اختياري)</label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع شعار</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) =>
                        handleImageFileUpload(e, (url) => setSettings({ ...settings, logo_url: url }))
                      }
                    />
                  </label>
                  {settings.logo_url && (
                    <button
                      type="button"
                      onClick={() => setSettings({ ...settings, logo_url: '' })}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      إزالة الشعار
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Texts & Colors */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display font-bold text-lg text-slate-900">نصوص الصفحة الرئيسية والهوية</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الاسم الرسمي للمنصة</label>
                  <input
                    type="text"
                    value={settings.platform_name}
                    onChange={(e) => setSettings({ ...settings, platform_name: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">اسم المدرسة</label>
                  <input
                    type="text"
                    value={settings.school_name}
                    onChange={(e) => setSettings({ ...settings, school_name: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">العنوان الرئيس</label>
                  <input
                    type="text"
                    value={settings.hero_title}
                    onChange={(e) => setSettings({ ...settings, hero_title: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">العنوان الفرعي</label>
                  <input
                    type="text"
                    value={settings.hero_subtitle}
                    onChange={(e) => setSettings({ ...settings, hero_subtitle: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">العبارة الترحيبية</label>
                <textarea
                  rows={2}
                  value={settings.hero_welcome}
                  onChange={(e) => setSettings({ ...settings, hero_welcome: e.target.value })}
                  className="w-full p-3 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">التعريف المختصر</label>
                <textarea
                  rows={2}
                  value={settings.about_text}
                  onChange={(e) => setSettings({ ...settings, about_text: e.target.value })}
                  className="w-full p-3 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">نص الزر الرئيس</label>
                  <input
                    type="text"
                    value={settings.hero_cta_text}
                    onChange={(e) => setSettings({ ...settings, hero_cta_text: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">اللون الأساسي</label>
                  <input
                    type="color"
                    value={settings.primary_color}
                    onChange={(e) => setSettings({ ...settings, primary_color: e.target.value })}
                    className="w-full h-9 p-1 border border-slate-200 rounded-xl cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">اللون التمييزي</label>
                  <input
                    type="color"
                    value={settings.accent_color}
                    onChange={(e) => setSettings({ ...settings, accent_color: e.target.value })}
                    className="w-full h-9 p-1 border border-slate-200 rounded-xl cursor-pointer"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleSaveSettings()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ التغييرات وتحديث الواجهة</span>
                </button>
              </div>
            </div>
          </div>

          {/* Sections Order & Team Members */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h3 className="font-display font-bold text-base text-slate-900">ترتيب وإظهار أقسام الصفحة الرئيسية</h3>
              {[...settings.sections_config]
                .sort((a, b) => a.order - b.order)
                .map((sec, idx) => (
                  <div
                    key={sec.key}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  >
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sec.visible}
                        onChange={(e) => {
                          const updated = settings.sections_config.map((s) =>
                            s.key === sec.key ? { ...s, visible: e.target.checked } : s
                          );
                          setSettings({ ...settings, sections_config: updated });
                        }}
                      />
                      <span>{sec.label}</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveSection(idx, -1)}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(idx, 1)}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              <button
                type="button"
                onClick={() => handleSaveSettings()}
                className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
              >
                حفظ ترتيب الأقسام
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-slate-900">إدارة وترتيب فريق الإعداد والإشراف</h3>
                <span className="text-[11px] font-semibold text-slate-500">استخدم الأسهم لتغيير الترتيب ثم اضغط حفظ</span>
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {settings.team_members.map((m, idx) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <span className="font-mono-num font-bold text-slate-500 w-5 text-center shrink-0">
                      {idx + 1}.
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                      <input
                        type="text"
                        value={m.role}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            team_members: settings.team_members.map((x) =>
                              x.id === m.id ? { ...x, role: e.target.value } : x
                            ),
                          })
                        }
                        className="px-2 py-1 border border-slate-200 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        value={m.name}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            team_members: settings.team_members.map((x) =>
                              x.id === m.id ? { ...x, name: e.target.value } : x
                            ),
                          })
                        }
                        className="px-2 py-1 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveTeamMember(idx, -1)}
                        title="تحريك للأعلى"
                        aria-label={`تحريك ${m.name} للأعلى`}
                        className="p-1 text-slate-600 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === settings.team_members.length - 1}
                        onClick={() => moveTeamMember(idx, 1)}
                        title="تحريك للأسفل"
                        aria-label={`تحريك ${m.name} للأسفل`}
                        className="p-1 text-slate-600 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings({
                            ...settings,
                            team_members: settings.team_members.filter((x) => x.id !== m.id),
                          })
                        }
                        title="حذف العضو"
                        className="p-1 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  list="team-role-suggestions"
                  value={newTeamRole}
                  onChange={(e) => setNewTeamRole(e.target.value)}
                  placeholder="الصفة / التخصص"
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <datalist id="team-role-suggestions">
                  {MEMBER_SPECIALTY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
                <input
                  type="text"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="الاسم"
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newTeamRole.trim() || !newTeamName.trim()) return;
                    setSettings({
                      ...settings,
                      team_members: [
                        ...settings.team_members,
                        { id: String(Date.now()), role: newTeamRole.trim(), name: newTeamName.trim() },
                      ],
                    });
                    setNewTeamRole('');
                    setNewTeamName('');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer"
                >
                  إضافة عضو
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSettings()}
                className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
              >
                حفظ ترتيب وبيانات الفريق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GRADES & PASSPORTS */}
      {tab === 'grades_passports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Grades */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="font-display font-bold text-base text-slate-900">إدارة الصفوف الدراسية</h2>
            <div className="space-y-2">
              {grades.map((g) => (
                <div key={g.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{g.name}</p>
                    <p className="text-[11px] text-slate-500">{g.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleGradeActive(g)}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                        g.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {g.is_active ? 'مفعّل' : 'معطّل'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/grades/${g.id}`, { method: 'DELETE' });
                        await loadOverview(true);
                        onRefreshPublic();
                      }}
                      className="p-1 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddGrade} className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold text-slate-700">إضافة صف جديد</p>
              <input
                type="text"
                required
                value={newGradeName}
                onChange={(e) => setNewGradeName(e.target.value)}
                placeholder="مثال: الصف التاسع"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
              <input
                type="text"
                value={newGradeDesc}
                onChange={(e) => setNewGradeDesc(e.target.value)}
                placeholder="وصف مختصر"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
              <button type="submit" className="w-full py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer">
                إضافة الصف
              </button>
            </form>

            {settings && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800">الشعب الصفية المعتمدة</p>
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = { ...settings, classroom_sections: ['1', '2', '3', '4', '5', '6', '7'] };
                      setSettings(updated);
                      await handleSaveSettings(updated);
                    }}
                    className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer"
                  >
                    استعادة ١–٧
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(settings.classroom_sections || ['1', '2', '3', '4', '5', '6', '7']).map((sec) => (
                    <span
                      key={sec}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                    >
                      <span>شعبة {sec}</span>
                      {(settings.classroom_sections || []).length > 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            const nextSecs = settings.classroom_sections.filter((s) => s !== sec);
                            const updated = { ...settings, classroom_sections: nextSecs };
                            setSettings(updated);
                            await handleSaveSettings(updated);
                          }}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                          title="حذف الشعبة"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newSectionInput}
                    onChange={(e) => setNewSectionInput(e.target.value)}
                    placeholder="إضافة شعبة (مثال: 8)"
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = newSectionInput.trim();
                      if (!clean) return;
                      const current = settings.classroom_sections || [];
                      if (current.includes(clean)) {
                        setNewSectionInput('');
                        return;
                      }
                      const updated = { ...settings, classroom_sections: [...current, clean] };
                      setSettings(updated);
                      setNewSectionInput('');
                      await handleSaveSettings(updated);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
                  >
                    إضافة
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Passports */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base text-slate-900">إدارة الجوازات القرائية</h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="تصفية الجوازات حسب الصف"
                  value={passportGradeFilter}
                  onChange={(e) => setPassportGradeFilter(Number(e.target.value))}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  <option value={0}>جميع الصفوف</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleApplyOfficialPassportColors({ track: 'all' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xl cursor-pointer"
                  title="إعادة ضبط جميع الجوازات على الألوان الرسمية: أحمر، أخضر، أزرق، فضي، ذهبي"
                >
                  <Palette className="w-3.5 h-3.5 text-amber-300" />
                  <span>تطبيق الألوان الرسمية</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const srcId = passportGradeFilter || grades[0]?.id || 0;
                    const tgtId = grades.find((g) => g.id !== srcId)?.id || 0;
                    setPassportTransfer((prev) => ({
                      ...prev,
                      sourceTrack: 'general',
                      sourceGradeId: srcId,
                      targetGradeIds: tgtId ? [tgtId] : [],
                      targetHemam: false,
                      passportIds: [],
                    }));
                    setShowPassportTransfer((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xl cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>نقل / نسخ الجوازات بين الصفوف</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditingPassport({
                      grade_id: passportGradeFilter || grades[0]?.id || 1,
                      title: '',
                      badge_label: '',
                      color: '#0F5132',
                      icon: 'compass',
                      description: '',
                      difficulty: 'متوسط',
                      target_skills: ['الفهم القرائي'],
                      order_index: passports.length + 1,
                      is_open: true,
                      unlock_condition_min_stories: 0,
                      reward_title: 'وسام البطل',
                      summary_scaffolding_level: 2,
                      summary_hints: [],
                      track: 'general',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جواز جديد</span>
                </button>
              </div>
            </div>

            {(() => {
              const resolvedScopeKey =
                passportGradeFilter > 0
                  ? `grade:${passportGradeFilter}`
                  : bulkVisibilityScope !== 'first'
                  ? bulkVisibilityScope
                  : grades[0]
                  ? `grade:${grades[0].id}`
                  : 'hemam';
              const isHemamScope = resolvedScopeKey === 'hemam';
              const targetGradeId = isHemamScope ? 0 : Number(resolvedScopeKey.replace('grade:', '')) || grades[0]?.id || 0;
              const targetGradeObj = grades.find((g) => g.id === targetGradeId);
              const scopedPassports = passports.filter((p) =>
                isHemamScope ? p.track === 'hemam' : p.track === 'general' && p.grade_id === targetGradeId
              );
              const hiddenInScope = scopedPassports.filter((p) => Boolean(p.is_hidden)).length;
              const visibleInScope = scopedPassports.length - hiddenInScope;
              return (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-800">إخفاء أو إظهار جميع جوازات الصف دفعة واحدة:</span>
                    {passportGradeFilter === 0 ? (
                      <select
                        aria-label="اختيار الصف للإخفاء أو الإظهار الجماعي"
                        value={resolvedScopeKey}
                        onChange={(e) => setBulkVisibilityScope(e.target.value)}
                        className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold text-slate-800"
                      >
                        {grades.map((g) => (
                          <option key={g.id} value={`grade:${g.id}`}>
                            {g.name}
                          </option>
                        ))}
                        <option value="hemam">ركن الدعم الأكاديمي وأصحاب الهمم</option>
                      </select>
                    ) : (
                      <span className="font-semibold text-emerald-900">{targetGradeObj?.name}</span>
                    )}
                    <span className="text-[11px] text-slate-600 font-mono-num">
                      ({visibleInScope} ظاهر · {hiddenInScope} مخفي)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={bulkPassportVisibilityLoading || visibleInScope === 0}
                      onClick={() =>
                        void handleBulkPassportVisibility(
                          isHemamScope ? { track: 'hemam' } : { track: 'general', gradeId: targetGradeId },
                          true
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-lg disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>إخفاء جميع جوازات الصف ({scopedPassports.length})</span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkPassportVisibilityLoading || hiddenInScope === 0}
                      onClick={() =>
                        void handleBulkPassportVisibility(
                          isHemamScope ? { track: 'hemam' } : { track: 'general', gradeId: targetGradeId },
                          false
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 rounded-lg disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>إظهار جميع جوازات الصف ({scopedPassports.length})</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {showPassportTransfer && (
              <form
                onSubmit={handleTransferPassports}
                className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-sm text-slate-900">
                      نسخ أو نقل الجوازات دفعة واحدة أو جواز جواز
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      انسخ أو انقل جوازات المسار العام أو ركن الدعم الأكاديمي وأصحاب الهمم (مع القصص والأسئلة) إلى صف واحد أو عدة صفوف أو إلى ركن الهمم.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPassportTransfer(false)}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">العملية</label>
                    <select
                      value={passportTransfer.action}
                      onChange={(e) => {
                        const nextAction = e.target.value as 'copy' | 'move';
                        setPassportTransfer({
                          ...passportTransfer,
                          action: nextAction,
                          targetGradeIds:
                            nextAction === 'move'
                              ? passportTransfer.targetHemam
                                ? []
                                : passportTransfer.targetGradeIds.slice(0, 1)
                              : passportTransfer.targetGradeIds,
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold"
                    >
                      <option value="copy">نسخ الجوازات (دفعة واحدة لصف أو عدة صفوف)</option>
                      <option value="move">نقل الجوازات بالكامل إلى وجهة واحدة</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">من المصدر (صف أو أصحاب الهمم)</label>
                    <select
                      value={
                        passportTransfer.sourceTrack === 'hemam'
                          ? 'hemam'
                          : String(passportTransfer.sourceGradeId)
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'hemam') {
                          setPassportTransfer({
                            ...passportTransfer,
                            sourceTrack: 'hemam',
                            passportIds: [],
                            targetHemam: false,
                          });
                        } else {
                          const nextSrc = Number(val);
                          setPassportTransfer({
                            ...passportTransfer,
                            sourceTrack: 'general',
                            sourceGradeId: nextSrc,
                            targetGradeIds: passportTransfer.targetGradeIds.filter((id) => id !== nextSrc),
                            passportIds: [],
                          });
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {grades.map((g) => {
                        const count = passports.filter(
                          (p) => p.grade_id === g.id && p.track === 'general'
                        ).length;
                        return (
                          <option key={g.id} value={String(g.id)}>
                            {g.name} ({count} جوازات)
                          </option>
                        );
                      })}
                      <option value="hemam">
                        ركن الدعم الأكاديمي وأصحاب الهمم ({passports.filter((p) => p.track === 'hemam').length} جوازات)
                      </option>
                    </select>
                  </div>
                </div>

                {(() => {
                  const candidateGrades =
                    passportTransfer.sourceTrack === 'hemam'
                      ? grades
                      : grades.filter((g) => g.id !== passportTransfer.sourceGradeId);
                  return (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="font-semibold text-slate-700">
                          {passportTransfer.action === 'copy'
                            ? 'إلى الوجهات (يمكن اختيار عدة صفوف دفعة واحدة):'
                            : 'إلى الوجهة الهدف:'}
                        </label>
                        {passportTransfer.action === 'copy' && candidateGrades.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const allCandidateIds = candidateGrades.map((g) => g.id);
                              const allSelected = allCandidateIds.every((id) =>
                                passportTransfer.targetGradeIds.includes(id)
                              );
                              setPassportTransfer({
                                ...passportTransfer,
                                targetGradeIds: allSelected ? [] : allCandidateIds,
                              });
                            }}
                            className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                          >
                            {candidateGrades.every((g) => passportTransfer.targetGradeIds.includes(g.id))
                              ? 'إلغاء تحديد كل الصفوف'
                              : 'تحديد جميع الصفوف دفعة واحدة'}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {candidateGrades.map((g) => {
                          const count = passports.filter(
                            (p) => p.grade_id === g.id && p.track === 'general'
                          ).length;
                          const selected = passportTransfer.targetGradeIds.includes(g.id);
                          return (
                            <label
                              key={g.id}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer font-semibold ${
                                selected
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type={passportTransfer.action === 'move' ? 'radio' : 'checkbox'}
                                name="tab2-target-grade"
                                checked={selected}
                                onChange={(e) => {
                                  if (passportTransfer.action === 'move') {
                                    setPassportTransfer({
                                      ...passportTransfer,
                                      targetGradeIds: [g.id],
                                      targetHemam: false,
                                    });
                                  } else {
                                    const next = e.target.checked
                                      ? Array.from(new Set([...passportTransfer.targetGradeIds, g.id]))
                                      : passportTransfer.targetGradeIds.filter((id) => id !== g.id);
                                    setPassportTransfer({
                                      ...passportTransfer,
                                      targetGradeIds: next,
                                    });
                                  }
                                }}
                              />
                              <span>
                                {g.name} ({count})
                              </span>
                            </label>
                          );
                        })}

                        {(passportTransfer.sourceTrack === 'general' || passportTransfer.action === 'copy') && (
                          <label
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer font-semibold ${
                              passportTransfer.targetHemam
                                ? 'bg-sky-50 border-sky-500 text-sky-950'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type={passportTransfer.action === 'move' ? 'radio' : 'checkbox'}
                              name="tab2-target-grade"
                              checked={passportTransfer.targetHemam}
                              onChange={(e) => {
                                if (passportTransfer.action === 'move') {
                                  setPassportTransfer({
                                    ...passportTransfer,
                                    targetGradeIds: [],
                                    targetHemam: e.target.checked,
                                  });
                                } else {
                                  setPassportTransfer({
                                    ...passportTransfer,
                                    targetHemam: e.target.checked,
                                  });
                                }
                              }}
                            />
                            <span>ركن الدعم الأكاديمي وأصحاب الهمم</span>
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {(() => {
                  const srcGradePassports = passports
                    .filter((p) =>
                      passportTransfer.sourceTrack === 'hemam'
                        ? p.track === 'hemam'
                        : p.grade_id === passportTransfer.sourceGradeId && p.track === 'general'
                    )
                    .sort((a, b) => a.order_index - b.order_index || a.id - b.id);
                  if (srcGradePassports.length === 0) {
                    return (
                      <p className="text-[11px] font-semibold text-amber-900 bg-white/80 p-2.5 rounded-lg border border-amber-200">
                        لا توجد جوازات في المصدر المحدد حالياً.
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700">
                          الجوازات المشمولة ({passportTransfer.passportIds.length === 0 ? `الكل (${srcGradePassports.length})` : passportTransfer.passportIds.length}):
                        </span>
                        {passportTransfer.passportIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setPassportTransfer({ ...passportTransfer, passportIds: [] })}
                            className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                          >
                            تحديد جميع الجوازات دفعة واحدة
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {srcGradePassports.map((p) => {
                          const checked =
                            passportTransfer.passportIds.length === 0 ||
                            passportTransfer.passportIds.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const allIds = srcGradePassports.map((x) => x.id);
                                  const base =
                                    passportTransfer.passportIds.length === 0
                                      ? allIds
                                      : passportTransfer.passportIds;
                                  const next = e.target.checked
                                    ? Array.from(new Set([...base, p.id]))
                                    : base.filter((id) => id !== p.id);
                                  setPassportTransfer({
                                    ...passportTransfer,
                                    passportIds: next.length === allIds.length ? [] : next,
                                  });
                                }}
                              />
                              <span className="font-semibold text-slate-800">
                                {p.order_index}. {p.title}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  {passportTransfer.action === 'copy' && (
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passportTransfer.includeStories}
                        onChange={(e) =>
                          setPassportTransfer({ ...passportTransfer, includeStories: e.target.checked })
                        }
                      />
                      <span>نسخ جميع القصص والأسئلة داخل الجوازات</span>
                    </label>
                  )}
                  <label className="inline-flex items-center gap-2 font-semibold text-rose-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={passportTransfer.replaceTarget}
                      onChange={(e) =>
                        setPassportTransfer({ ...passportTransfer, replaceTarget: e.target.checked })
                      }
                    />
                    <span>استبدال جوازات الوجهة الهدف الحالية (إن وُجدت)</span>
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowPassportTransfer(false)}
                    className="px-3.5 py-2 bg-white border border-slate-200 rounded-lg font-semibold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={
                      transferringPassports ||
                      (passportTransfer.targetGradeIds.length === 0 && !passportTransfer.targetHemam)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>
                      {transferringPassports
                        ? 'جاري التنفيذ...'
                        : passportTransfer.action === 'move'
                        ? 'تنفيذ نقل الجوازات الآن'
                        : 'تنفيذ نسخ الجوازات الآن'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {editingPassport && (
              <form onSubmit={handleSavePassport} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">اسم الجواز الرئيسي</label>
                    <input
                      type="text"
                      required
                      value={editingPassport.title || ''}
                      onChange={(e) => setEditingPassport({ ...editingPassport, title: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">الاسم في الأيقونة/الشارة الصغيرة</label>
                    <input
                      type="text"
                      value={editingPassport.badge_label || ''}
                      onChange={(e) => setEditingPassport({ ...editingPassport, badge_label: e.target.value })}
                      placeholder="مثال: الجواز الأول (اتركه فارغاً للتلقائي)"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">الصف</label>
                    <select
                      value={editingPassport.grade_id}
                      onChange={(e) => setEditingPassport({ ...editingPassport, grade_id: Number(e.target.value) })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">اللون والأيقونة</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={editingPassport.color || '#0F5132'}
                        onChange={(e) => setEditingPassport({ ...editingPassport, color: e.target.value })}
                        className="w-10 h-9 p-0.5 border border-slate-200 rounded-lg"
                      />
                      <select
                        value={editingPassport.icon || 'compass'}
                        onChange={(e) => setEditingPassport({ ...editingPassport, icon: e.target.value })}
                        className="flex-1 px-2 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        {['compass', 'search', 'scale', 'feather', 'award', 'crown', 'sparkles'].map((ic) => (
                          <option key={ic} value={ic}>
                            {ic}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {PASSPORT_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.hex}
                          type="button"
                          onClick={() => setEditingPassport({ ...editingPassport, color: preset.hex })}
                          title={preset.name}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer ${
                            getPassportPalette(editingPassport.color).hex === preset.hex
                              ? 'border-slate-900 bg-slate-100 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: preset.hex }} />
                          <span>{preset.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold mb-1">الوصف</label>
                  <input
                    type="text"
                    value={editingPassport.description || ''}
                    onChange={(e) => setEditingPassport({ ...editingPassport, description: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">الترتيب</label>
                    <input
                      type="number"
                      value={editingPassport.order_index || 1}
                      onChange={(e) => setEditingPassport({ ...editingPassport, order_index: Number(e.target.value) })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">شرط الفتح (قصص سابقة)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingPassport.unlock_condition_min_stories || 0}
                      onChange={(e) =>
                        setEditingPassport({
                          ...editingPassport,
                          unlock_condition_min_stories: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">المكافأة</label>
                    <input
                      type="text"
                      value={editingPassport.reward_title || ''}
                      onChange={(e) => setEditingPassport({ ...editingPassport, reward_title: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">حالة الجواز</label>
                    <select
                      value={editingPassport.is_open ? '1' : '0'}
                      onChange={(e) => setEditingPassport({ ...editingPassport, is_open: e.target.value === '1' })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="1">متاح</option>
                      <option value="0">مغلق</option>
                    </select>
                  </div>
                </div>

                  <div>
                    <label className="block font-semibold mb-1">المسار المخصص</label>
                    <select
                      value={editingPassport.track || 'general'}
                      onChange={(e) =>
                        setEditingPassport({
                          ...editingPassport,
                          track: e.target.value as 'general' | 'hemam',
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="general">المسار العام</option>
                      <option value="hemam">ركن طلاب الدعم الأكاديمي وأصحاب الهمم (قصص قصيرة ميسّرة)</option>
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingPassport.is_hidden)}
                      onChange={(e) =>
                        setEditingPassport({
                          ...editingPassport,
                          is_hidden: e.target.checked,
                        })
                      }
                    />
                    <span>إخفاء هذا الجواز عن الطلبة والصفحة الرئيسة</span>
                  </label>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPassport(null)}
                    className="px-3 py-1.5 bg-slate-200 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button type="submit" className="px-4 py-1.5 bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer">
                    حفظ الجواز
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {(() => {
                const visiblePassports = passports
                  .filter(
                    (p) =>
                      !passportGradeFilter ||
                      p.grade_id === passportGradeFilter ||
                      p.track === 'hemam'
                  )
                  .sort((a, b) => {
                    const trackA = a.track === 'hemam' ? 1 : 0;
                    const trackB = b.track === 'hemam' ? 1 : 0;
                    if (trackA !== trackB) return trackA - trackB;
                    if (trackA === 0 && a.grade_id !== b.grade_id) return a.grade_id - b.grade_id;
                    return a.order_index - b.order_index || a.id - b.id;
                  });
                return visiblePassports.map((p) => {
                  const siblings = passports
                    .filter((x) =>
                      p.track === 'hemam'
                        ? x.track === 'hemam'
                        : x.track === 'general' && x.grade_id === p.grade_id
                    )
                    .sort((a, b) => a.order_index - b.order_index || a.id - b.id);
                  const siblingIdx = siblings.findIndex((x) => x.id === p.id);
                  const isFirst = siblingIdx <= 0;
                  const isLast = siblingIdx < 0 || siblingIdx >= siblings.length - 1;
                  const rowPalette = getPassportPalette(p.color, Math.max(0, siblingIdx));
                  return (
                    <div
                      key={p.id}
                      className={`p-3.5 rounded-xl border space-y-2.5 text-xs transition-colors ${
                        p.is_hidden
                          ? 'bg-slate-100/90 border-slate-300 opacity-85'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="w-5 h-10 rounded-lg border shrink-0"
                            style={{ background: rowPalette.headerGradient, borderColor: rowPalette.borderColor }}
                          />
                          <div>
                            <p className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                              <span>
                                {p.order_index}. {p.title}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-700">
                                {getPassportBadgeDisplay(p)}
                              </span>
                              {p.track === 'hemam' && (
                                <span className="text-[11px] font-bold text-sky-800">· ركن طلاب الدعم الأكاديمي وأصحاب الهمم</span>
                              )}
                              {p.is_hidden && (
                                <span className="text-[11px] font-bold text-amber-800">· مخفي عن الطلبة</span>
                              )}
                            </p>
                            <p className="text-slate-500">
                              {p.track === 'hemam' ? 'جميع الصفوف (طلاب الدعم الأكاديمي وأصحاب الهمم)' : grades.find((g) => g.id === p.grade_id)?.name} · {p.difficulty} · {p.is_open ? 'مفتوح' : 'مغلق'} · {p.is_hidden ? 'مخفي عن الطلبة' : 'ظاهر للطلبة'} · {p.reward_title}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                            <button
                              type="button"
                              disabled={isFirst || reorderingPassportId === p.id}
                              onClick={() => void handleReorderPassport(p.id, 'up')}
                              title="تقديم ترتيب الجواز للأعلى"
                              aria-label="تقديم ترتيب الجواز"
                              className="p-1.5 hover:bg-slate-100 text-slate-700 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isLast || reorderingPassportId === p.id}
                              onClick={() => void handleReorderPassport(p.id, 'down')}
                              title="تأخير ترتيب الجواز للأسفل"
                              aria-label="تأخير ترتيب الجواز"
                              className="p-1.5 border-r border-slate-200 hover:bg-slate-100 text-slate-700 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={togglingPassportVisibilityId === p.id}
                            onClick={() => void handleTogglePassportVisibility(p)}
                            title={p.is_hidden ? 'إظهار الجواز للطلبة والصفحة الرئيسة' : 'إخفاء الجواز عن الطلبة والصفحة الرئيسة'}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                              p.is_hidden
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {p.is_hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            <span>{p.is_hidden ? 'إظهار' : 'إخفاء'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const isHemam = p.track === 'hemam';
                              const tgtId = isHemam
                                ? grades[0]?.id || 0
                                : grades.find((g) => g.id !== p.grade_id)?.id || 0;
                              setPassportTransfer({
                                action: 'copy',
                                sourceTrack: isHemam ? 'hemam' : 'general',
                                sourceGradeId: p.grade_id,
                                targetGradeIds: tgtId ? [tgtId] : [],
                                targetHemam: false,
                                passportIds: [p.id],
                                includeStories: true,
                                replaceTarget: false,
                              });
                              setShowPassportTransfer(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 border border-amber-200 text-amber-950 rounded-lg font-semibold cursor-pointer"
                            title="نسخ أو نقل هذا الجواز لصف آخر أو لمسار آخر"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>نسخ/نقل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPassport(p)}
                            className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold cursor-pointer"
                          >
                            تعديل
                          </button>
                          {confirmDeletePassportId === p.id ? (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-red-50 border border-red-300">
                              <span className="text-[11px] font-bold text-red-900 whitespace-nowrap">
                                حذف الجواز بالكامل؟
                              </span>
                              <button
                                type="button"
                                disabled={deletingPassportId === p.id}
                                onClick={() => void handleDeletePassportComplete(p)}
                                className="px-2 py-1 text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {deletingPassportId === p.id ? 'جاري الحذف...' : 'نعم، احذف'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingPassportId === p.id}
                                onClick={() => setConfirmDeletePassportId(null)}
                                className="px-2 py-1 text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 rounded-md cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePassportId(p.id)}
                              title="حذف الجواز بالكامل مع قصصه وأسئلته"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف بالكامل</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80">
                        <span className="text-[11px] font-bold text-slate-700 ml-1">تغيير لون الجواز:</span>
                        {PASSPORT_COLOR_PRESETS.map((preset) => (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => void handleSavePassportColor(p.id, preset.hex)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                              rowPalette.hex === preset.hex
                                ? 'border-slate-950 bg-white text-slate-950 shadow-xs'
                                : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                              style={{ backgroundColor: preset.hex }}
                            />
                            <span>{preset.name}</span>
                          </button>
                        ))}
                        <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="color"
                            value={rowPalette.hex}
                            onChange={(e) => void handleSavePassportColor(p.id, e.target.value)}
                            className="w-4 h-4 p-0 border-0 rounded cursor-pointer bg-transparent"
                          />
                          <span>لون مخصص</span>
                        </label>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STORIES & QUESTIONS — Grade -> 5 Passport Portals -> Inside-Passport Workspace */}
      {tab === 'stories' && (() => {
        const activeGradeId = storyFilterGrade || grades[0]?.id || 0;
        const activeGradeObj = grades.find((g) => g.id === activeGradeId);
        const gradePassports = passports
          .filter((p) =>
            storyFilterTrack === 'hemam'
              ? p.track === 'hemam'
              : p.track === 'general' && p.grade_id === activeGradeId
          )
          .sort((a, b) => a.order_index - b.order_index || a.id - b.id);
        const activePortalPassport = passports.find((p) => p.id === storyFilterPassport) || null;
        const otherGradesForTransfer = portalTransferModal
          ? portalTransferModal.sourceTrack === 'hemam'
            ? grades
            : grades.filter((g) => g.id !== portalTransferModal.sourceGradeId)
          : grades.filter((g) => g.id !== activeGradeId);

        return (
        <div className="space-y-5">
          {/* Grade & Track Navigation Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500 ml-1">اختر الصف:</span>
                {grades.map((g) => {
                  const isActive = activeGradeId === g.id && storyFilterTrack === 'general';
                  const gCount = passports.filter((p) => p.grade_id === g.id && p.track === 'general').length;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setStoryFilterTrack('general');
                        setStoryFilterGrade(g.id);
                        setStoryFilterPassport(0);
                        setSelectedStoryIds([]);
                        setEditingStory(null);
                        setQuestionStoryId(null);
                        setPortalTransferModal(null);
                      }}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-800 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {g.name} <span className="font-mono-num opacity-75">({gCount})</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setStoryFilterTrack('hemam');
                    setStoryFilterPassport(0);
                    setSelectedStoryIds([]);
                    setEditingStory(null);
                    setQuestionStoryId(null);
                    setPortalTransferModal(null);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    storyFilterTrack === 'hemam'
                      ? 'bg-sky-800 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  ركن الدعم الأكاديمي وأصحاب الهمم
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  {activePortalPassport
                    ? `أنت الآن داخل بوابة ${getPassportBadgeDisplay(activePortalPassport)} (${activePortalPassport.title}) — يمكنك إضافة القصص أو تعديل اسم الجواز والشارة الصغيرة أو نسخه ونقله.`
                    : `اختر بوابة الجواز للدخول وإضافة القصص، أو رتب الجوازات داخل الصف، أو انسخها دفعة واحدة / جواز جواز لصفوف أخرى.`}
                </p>
                {(() => {
                  const emptyStoriesTotal = stories.filter((st) => (st.question_count ?? 0) === 0).length;
                  return (
                    <div className="flex flex-wrap items-center gap-2">
                      {emptyStoriesTotal > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] font-bold">
                          قصص بدون أسئلة: <span className="font-mono-num">{emptyStoriesTotal}</span>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowAutoFillQuestionsPanel((v) => !v);
                          setShowBulkQuestionImport(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>تعبئة الأسئلة التلقائية</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowBulkQuestionImport((v) => !v);
                          setShowAutoFillQuestionsPanel(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-sky-800 hover:bg-sky-900 text-white rounded-xl cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>استيراد أسئلة جماعي (Excel / CSV)</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {!activePortalPassport ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {gradePassports.length > 0 && (() => {
                  const hiddenCount = gradePassports.filter((p) => Boolean(p.is_hidden)).length;
                  const visibleCount = gradePassports.length - hiddenCount;
                  const bulkScope =
                    storyFilterTrack === 'hemam'
                      ? ({ track: 'hemam' } as const)
                      : ({ track: 'general', gradeId: activeGradeId } as const);
                  return (
                    <>
                      <button
                        type="button"
                        disabled={bulkPassportVisibilityLoading || visibleCount === 0}
                        onClick={() => void handleBulkPassportVisibility(bulkScope, true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-xl whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
                      >
                        <EyeOff className="w-4 h-4" />
                        <span>إخفاء كل جوازات الصف ({visibleCount})</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkPassportVisibilityLoading || hiddenCount === 0}
                        onClick={() => void handleBulkPassportVisibility(bulkScope, false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 rounded-xl whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        <span>إظهار كل جوازات الصف ({hiddenCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openBulkPortalTransfer(
                            gradePassports,
                            storyFilterTrack,
                            activeGradeId,
                            'copy'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Copy className="w-4 h-4" />
                        <span>نسخ / نقل كل الجوازات دفعة واحدة ({gradePassports.length})</span>
                      </button>
                    </>
                  );
                })()}
                <button
                  type="button"
                  onClick={() =>
                    void handleApplyOfficialPassportColors(
                      storyFilterTrack === 'hemam'
                        ? { track: 'hemam' }
                        : { track: 'general', gradeId: activeGradeId }
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Palette className="w-4 h-4 text-amber-300" />
                  <span>تطبيق الألوان الرسمية</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setStoryFilterPassport(0);
                    setSelectedStoryIds([]);
                    setEditingStory(null);
                    setQuestionStoryId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>كل بوابات الجوازات</span>
                </button>
                <button
                  type="button"
                  onClick={() => openStoryEditor(undefined, activePortalPassport.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة قصة لهذا الجواز</span>
                </button>
              </div>
            )}
          </div>

          {showAutoFillQuestionsPanel && (
            <div className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-3">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-950 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-700" />
                    <span>تعبئة الأسئلة القرائية التلقائية لجميع القصص بضغطة زر</span>
                  </h3>
                  <p className="text-slate-700 mt-0.5">
                    يضيف تلقائيًا ٥ أسئلة قرائية تربوية متدرجة لكل قصة (تراعي المرحلة الدراسية أو مسار الدعم وأصحاب الهمم، وتستخدم مفردات القصة تلقائيًا إن وُجدت)، ومناسبة للقصص النصية والـ PDF والروابط التفاعلية.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAutoFillQuestionsPanel(false)}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1.5">النطاق المطلوب تعبئته</label>
                  <select
                    value={autoFillScope}
                    onChange={(e) =>
                      setAutoFillScope(e.target.value as 'all' | 'hemam' | 'grade' | 'passport')
                    }
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl bg-white font-semibold text-slate-900"
                  >
                    <option value="all">
                      جميع القصص في المنصة — كل الصفوف والمسارات (
                      {stories.filter((s) => (s.question_count ?? 0) === 0).length} قصة بلا أسئلة)
                    </option>
                    <option value="hemam">ركن الدعم الأكاديمي وأصحاب الهمم فقط</option>
                    {storyFilterTrack === 'general' && activeGradeObj && (
                      <option value="grade">الصف الحالي فقط ({activeGradeObj.name})</option>
                    )}
                    {activePortalPassport && (
                      <option value="passport">الجواز المفتوح حاليًا ({activePortalPassport.title})</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1.5">خيار التعامل مع الأسئلة الحالية</label>
                  <select
                    value={autoFillMode}
                    onChange={(e) => setAutoFillMode(e.target.value as 'empty_only' | 'replace_all')}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl bg-white font-semibold text-slate-900"
                  >
                    <option value="empty_only">القصص التي بلا أسئلة فقط (موصى به — يحافظ على أسئلتك الحالية)</option>
                    <option value="replace_all">إعادة توليد واستبدال الأسئلة في النطاق المختار</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={autoFillingQuestions}
                  onClick={() => void handleRunAutoFillQuestions(autoFillScope, autoFillMode)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{autoFillingQuestions ? 'جاري تعبئة الأسئلة...' : 'بدء التعبئة التلقائية للأسئلة الآن'}</span>
                </button>
              </div>
            </div>
          )}

          {showBulkQuestionImport && (
            <form
              onSubmit={handleImportBulkQuestions}
              className="bg-sky-50/70 border border-sky-300 rounded-2xl p-5 space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 pb-3">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-950 flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-sky-800" />
                    <span>الاستيراد الجماعي للأسئلة من Excel / CSV أو اللصق المباشر</span>
                  </h3>
                  <p className="text-slate-700 mt-0.5">
                    نزّل القالب الجاهز، أضف صفوف الأسئلة لقصص الصفوف كلها في ملف واحد (يمكنك تكرار صف القصة ٥ مرات ووضع الخيارات مفصولة بـ <code className="px-1 bg-white rounded">|</code>)، ثم ارفعه أو الصقه هنا دفعة واحدة.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkQuestionImport(false)}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadQuestionTemplate(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-sky-300 text-sky-950 font-bold rounded-xl cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل قالب Excel للقصص الفارغة ({stories.filter((s) => (s.question_count ?? 0) === 0).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadQuestionTemplate(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-semibold rounded-xl cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل قالب لكل قصص المنصة ({stories.length})</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-800 hover:bg-sky-900 text-white font-bold rounded-xl cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>رفع ملف CSV / TXT</span>
                  <input
                    type="file"
                    accept=".csv,.txt,.tsv,text/csv,text/plain"
                    className="hidden"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        setBulkQuestionsText(String(reader.result || ''));
                      };
                      reader.readAsText(file, 'utf-8');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  أو الصق صفوف الجدول هنا مباشرة (من Excel أو Google Sheets أو نص CSV)
                </label>
                <textarea
                  rows={6}
                  value={bulkQuestionsText}
                  onChange={(e) => setBulkQuestionsText(e.target.value)}
                  placeholder="معرف_القصة,الصف,الجواز,رقم_الموقع,عنوان_القصة,نص_السؤال,نوع_السؤال,الخيارات_مفصولة_بـ_|,الإجابة_الصحيحة,الإجابة_النموذجية_أو_التفسير,المهارة"
                  className="w-full p-3 border border-sky-200 rounded-xl bg-white font-mono-num text-[11px] leading-relaxed"
                />
                {bulkQuestionsText.trim() && (() => {
                  const previewParsed = parseBulkQuestionRows(bulkQuestionsText);
                  return (
                    <p className="text-[11px] font-bold text-sky-950 mt-1.5">
                      تم التعرف على <span className="font-mono-num">{previewParsed.length}</span> سؤال جاهز للاستيراد.
                    </p>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkQuestionsReplace}
                    onChange={(e) => setBulkQuestionsReplace(e.target.checked)}
                  />
                  <span>استبدال الأسئلة السابقة للقصص الموجودة في الملف</span>
                </label>
                <button
                  type="submit"
                  disabled={importingBulkQuestions || !bulkQuestionsText.trim()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>{importingBulkQuestions ? 'جاري الاستيراد...' : 'استيراد وحفظ الأسئلة'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Single-Passport OR Bulk-All-Passports Copy / Move Panel */}
          {portalTransferModal && (
            <form
              onSubmit={handleExecutePortalTransfer}
              className="bg-white border border-amber-300 rounded-2xl p-6 space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-slate-500 font-semibold">
                    {portalTransferModal.sourceTrack === 'hemam'
                      ? 'ركن الدعم الأكاديمي وأصحاب الهمم'
                      : grades.find((g) => g.id === portalTransferModal.sourceGradeId)?.name || ''}
                    {portalTransferModal.mode === 'single' && portalTransferModal.passport
                      ? ` · ${getPassportBadgeDisplay(portalTransferModal.passport)}`
                      : ` · ${portalTransferModal.passportsList.length} جوازات`}
                  </p>
                  <h3 className="font-display font-bold text-base text-slate-900 mt-0.5">
                    {portalTransferModal.mode === 'all'
                      ? portalTransferModal.action === 'move'
                        ? `نقل كل الجوازات دفعة واحدة (${portalTransferModal.passportsList.length} جواز)`
                        : `نسخ كل الجوازات دفعة واحدة (${portalTransferModal.passportsList.length} جواز)`
                      : `${portalTransferModal.action === 'move' ? 'نقل الجواز بالكامل' : 'نسخ الجواز كامل'}: ${
                          portalTransferModal.passport?.title || ''
                        }`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPortalTransferModal(null)}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700 font-semibold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">نوع العملية</label>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setPortalTransferModal({ ...portalTransferModal, action: 'copy' })
                      }
                      className={`flex-1 px-3 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                        portalTransferModal.action === 'copy'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      نسخ كامل مع إبقاء الأصل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPortalTransferModal({
                          ...portalTransferModal,
                          action: 'move',
                          targetGradeIds: portalTransferModal.targetHemam
                            ? []
                            : portalTransferModal.targetGradeIds.slice(0, 1),
                        })
                      }
                      className={`flex-1 px-3 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                        portalTransferModal.action === 'move'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      نقل كامل إلى وجهة واحدة
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="block font-semibold text-slate-700">
                      {portalTransferModal.action === 'copy'
                        ? 'اختر الصفوف أو المسار الهدف للنسخ إليها'
                        : 'اختر الصف أو المسار الهدف للنقل إليه'}
                    </label>
                    {portalTransferModal.action === 'copy' && otherGradesForTransfer.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = otherGradesForTransfer.map((g) => g.id);
                          const allSelected = allIds.every((id) =>
                            portalTransferModal.targetGradeIds.includes(id)
                          );
                          setPortalTransferModal({
                            ...portalTransferModal,
                            targetGradeIds: allSelected ? [] : allIds,
                          });
                        }}
                        className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                      >
                        {otherGradesForTransfer.every((g) =>
                          portalTransferModal.targetGradeIds.includes(g.id)
                        )
                          ? 'إلغاء تحديد كل الصفوف'
                          : 'تحديد جميع الصفوف دفعة واحدة'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {otherGradesForTransfer.map((g) => {
                      const selected = portalTransferModal.targetGradeIds.includes(g.id);
                      return (
                        <label
                          key={g.id}
                          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer font-semibold transition-colors ${
                            selected
                              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type={portalTransferModal.action === 'move' ? 'radio' : 'checkbox'}
                            name="portal-target-grade"
                            checked={selected}
                            onChange={(e) => {
                              if (portalTransferModal.action === 'move') {
                                setPortalTransferModal({
                                  ...portalTransferModal,
                                  targetGradeIds: [g.id],
                                  targetHemam: false,
                                });
                              } else {
                                const nextIds = e.target.checked
                                  ? Array.from(new Set([...portalTransferModal.targetGradeIds, g.id]))
                                  : portalTransferModal.targetGradeIds.filter((id) => id !== g.id);
                                setPortalTransferModal({
                                  ...portalTransferModal,
                                  targetGradeIds: nextIds,
                                });
                              }
                            }}
                          />
                          <span>{g.name}</span>
                        </label>
                      );
                    })}

                    {(portalTransferModal.sourceTrack === 'general' ||
                      portalTransferModal.action === 'copy') && (
                      <label
                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer font-semibold transition-colors ${
                          portalTransferModal.targetHemam
                            ? 'bg-sky-50 border-sky-500 text-sky-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type={portalTransferModal.action === 'move' ? 'radio' : 'checkbox'}
                          name="portal-target-grade"
                          checked={portalTransferModal.targetHemam}
                          onChange={(e) => {
                            if (portalTransferModal.action === 'move') {
                              setPortalTransferModal({
                                ...portalTransferModal,
                                targetGradeIds: [],
                                targetHemam: e.target.checked,
                              });
                            } else {
                              setPortalTransferModal({
                                ...portalTransferModal,
                                targetHemam: e.target.checked,
                              });
                            }
                          }}
                        />
                        <span>ركن الدعم الأكاديمي وأصحاب الهمم</span>
                      </label>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                {portalTransferModal.action === 'copy' && (
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={portalTransferModal.includeStories}
                      onChange={(e) =>
                        setPortalTransferModal({
                          ...portalTransferModal,
                          includeStories: e.target.checked,
                        })
                      }
                    />
                    <span>نسخ جميع القصص والأسئلة بالكامل</span>
                  </label>
                )}
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={portalTransferModal.replaceTarget}
                    onChange={(e) =>
                      setPortalTransferModal({
                        ...portalTransferModal,
                        replaceTarget: e.target.checked,
                      })
                    }
                  />
                  <span>
                    {portalTransferModal.mode === 'all'
                      ? 'استبدال الجوازات الموجودة في الصف/المسار الهدف (إن وُجدت)'
                      : 'استبدال الجواز الذي يحمل نفس الترتيب في الوجهة الهدف (إن وُجد)'}
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPortalTransferModal(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={
                    transferringPassports ||
                    (portalTransferModal.targetGradeIds.length === 0 && !portalTransferModal.targetHemam)
                  }
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>
                    {transferringPassports
                      ? 'جاري التنفيذ...'
                      : portalTransferModal.action === 'move'
                      ? 'تأكيد النقل بالكامل'
                      : 'تأكيد النسخ بالكامل'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* VIEW A: PASSPORT PORTALS GRID (when no single passport is open) */}
          {!activePortalPassport && (
            <div className="space-y-4">
              {gradePassports.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                  <p className="font-display font-bold text-base text-slate-900">
                    لا توجد جوازات مضافة في {activeGradeObj?.name || 'هذا الصف'} حتى الآن
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    يمكنك نسخ الجوازات الخمسة وقصصها من صف آخر خلال ثوانٍ من تبويب الصفوف والجوازات أو إنشاء جواز جديد.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('grades_passports');
                      setShowPassportTransfer(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>نسخ الجوازات من صف آخر</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {gradePassports.map((p, idx) => {
                    const pStories = stories.filter((s) => s.passport_id === p.id);
                    const publishedCount = pStories.filter((s) => s.status === 'published').length;
                    const isRenaming = renamingPassportId === p.id;
                    const ordinalLabel = getPassportBadgeDisplay(p);
                    const palette = getPassportPalette(p.color, idx);
                    const isFirst = idx === 0;
                    const isLast = idx === gradePassports.length - 1;
                    return (
                      <div
                        key={p.id}
                        className={`border rounded-2xl overflow-hidden flex flex-col justify-between transition-all shadow-sm ${
                          p.is_hidden ? 'opacity-80' : ''
                        }`}
                        style={{ backgroundColor: palette.bodyBg, borderColor: palette.borderColor }}
                      >
                        <div>
                          <div
                            className="p-4 space-y-2"
                            style={{ background: palette.headerGradient, color: palette.headerText }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => openRenamePassport(p)}
                                title="اضغط لتغيير الاسم في هذه الأيقونة الصغيرة"
                                aria-label={`تغيير الاسم في شارة ${ordinalLabel}`}
                                className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide border px-2.5 py-1 rounded-lg cursor-pointer hover:opacity-90"
                                style={{
                                  backgroundColor: palette.headerPillBg,
                                  borderColor: palette.headerDivider,
                                  color: palette.headerText,
                                }}
                              >
                                <span>{ordinalLabel}</span>
                                <Edit3 className="w-3 h-3 opacity-85" />
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <div
                                  className="inline-flex items-center rounded-lg border overflow-hidden"
                                  style={{
                                    backgroundColor: palette.headerPillBg,
                                    borderColor: palette.headerDivider,
                                    color: palette.headerText,
                                  }}
                                >
                                  <button
                                    type="button"
                                    disabled={isFirst || reorderingPassportId === p.id}
                                    onClick={() => void handleReorderPassport(p.id, 'up')}
                                    title="تقديم الجواز في الترتيب"
                                    aria-label={`تقديم ${ordinalLabel}`}
                                    className="px-1.5 py-1 hover:opacity-80 disabled:opacity-35 cursor-pointer"
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="text-[10px] font-mono-num font-bold px-1">
                                    #{idx + 1}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isLast || reorderingPassportId === p.id}
                                    onClick={() => void handleReorderPassport(p.id, 'down')}
                                    title="تأخير الجواز في الترتيب"
                                    aria-label={`تأخير ${ordinalLabel}`}
                                    className="px-1.5 py-1 hover:opacity-80 disabled:opacity-35 cursor-pointer"
                                  >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openRenamePassport(p)}
                                  title="تغيير اسم الجواز والشارة الصغيرة"
                                  aria-label={`تغيير اسم ${ordinalLabel}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg cursor-pointer shrink-0"
                                  style={{
                                    backgroundColor: palette.headerPillBg,
                                    color: palette.headerText,
                                  }}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>تغيير الاسم</span>
                                </button>
                              </div>
                            </div>
                            <div className="space-y-0.5">
                              <p
                                className="text-[11px] font-bold"
                                style={{ color: palette.headerBrandText }}
                              >
                                جواز رحلتي في تحدي القراءة · مداد - MIDAD
                              </p>
                              {isRenaming ? (
                                <div className="space-y-2 pt-1.5 p-2.5 rounded-xl bg-black/20">
                                  <div>
                                    <label className="block text-[10px] font-bold mb-0.5 opacity-95">
                                      الاسم في الشارة الصغيرة (الأيقونة بالأعلى):
                                    </label>
                                    <input
                                      type="text"
                                      value={renameBadgeLabelDraft}
                                      onChange={(e) => setRenameBadgeLabelDraft(e.target.value)}
                                      placeholder="مثال: الجواز الأول"
                                      className="w-full px-2.5 py-1 text-xs font-bold border border-white rounded-lg bg-white text-slate-900"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold mb-0.5 opacity-95">
                                      العنوان الرئيسي للجواز:
                                    </label>
                                    <input
                                      type="text"
                                      value={renamePassportDraft}
                                      onChange={(e) => setRenamePassportDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleSavePassportRename(p.id);
                                        } else if (e.key === 'Escape') {
                                          setRenamingPassportId(null);
                                        }
                                      }}
                                      autoFocus
                                      className="w-full px-2.5 py-1.5 text-sm font-bold border border-white rounded-lg bg-white text-slate-900"
                                    />
                                  </div>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      disabled={savingPassportRename}
                                      onClick={() => void handleSavePassportRename(p.id)}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer disabled:opacity-50"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>حفظ</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRenamingPassportId(null)}
                                      className="px-2.5 py-1.5 text-xs font-bold rounded-lg cursor-pointer"
                                      style={{ backgroundColor: palette.headerPillBg, color: palette.headerText }}
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <h3
                                  className="font-display font-extrabold text-lg leading-snug"
                                  style={{ color: palette.headerText }}
                                >
                                  {p.title}
                                </h3>
                              )}
                            </div>
                          </div>

                          <div className="p-4 space-y-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 font-mono-num font-semibold">
                              <span>{pStories.length} قصة</span>
                              <span aria-hidden="true">·</span>
                              <span>{publishedCount} منشورة</span>
                              <span aria-hidden="true">·</span>
                              <span>{p.difficulty}</span>
                              {p.is_hidden && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-800 font-bold">مخفي عن الطلبة</span>
                                </>
                              )}
                            </div>

                            {p.description && (
                              <p className="text-xs text-slate-800 leading-relaxed line-clamp-2">
                                {p.description}
                              </p>
                            )}

                            <div className="space-y-1.5 pt-1">
                              <span className="block text-[11px] font-bold text-slate-800">تغيير لون الجواز:</span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {PASSPORT_COLOR_PRESETS.slice(0, 5).map((preset) => (
                                  <button
                                    key={preset.hex}
                                    type="button"
                                    onClick={() => void handleSavePassportColor(p.id, preset.hex)}
                                    title={`تلوين الجواز باللون ${preset.name}`}
                                    aria-label={`تلوين ${ordinalLabel} باللون ${preset.name}`}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                                      palette.hex === preset.hex
                                        ? 'border-slate-950 bg-white text-slate-950 shadow-xs'
                                        : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-white'
                                    }`}
                                  >
                                    <span
                                      className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                                      style={{ backgroundColor: preset.hex }}
                                    />
                                    <span>{preset.name}</span>
                                  </button>
                                ))}
                                <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer">
                                  <input
                                    type="color"
                                    value={palette.hex}
                                    onChange={(e) => void handleSavePassportColor(p.id, e.target.value)}
                                    title="اختيار لون مخصص"
                                    aria-label={`اختيار لون مخصص لـ ${ordinalLabel}`}
                                    className="w-4 h-4 p-0 border-0 rounded cursor-pointer bg-transparent"
                                  />
                                  <span>مخصص</span>
                                </label>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div
                          className="p-4 pt-3 border-t space-y-2"
                          style={{ borderColor: palette.dividerColor }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setStoryFilterPassport(p.id);
                              setSelectedStoryIds([]);
                              setEditingStory(null);
                              setQuestionStoryId(null);
                              setPortalTransferModal(null);
                            }}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white rounded-xl whitespace-nowrap cursor-pointer shadow-xs"
                            style={{ backgroundColor: palette.buttonBg }}
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>دخول للجواز وإضافة القصص</span>
                          </button>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => openPortalTransfer(p, 'copy')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-semibold bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl whitespace-nowrap cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>نسخ الجواز كامل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openPortalTransfer(p, 'move')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-semibold bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl whitespace-nowrap cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>نقل لصف / مسار آخر</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={togglingPassportVisibilityId === p.id}
                              onClick={() => void handleTogglePassportVisibility(p)}
                              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold rounded-xl border whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                p.is_hidden
                                  ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-950'
                                  : 'bg-white hover:bg-amber-50 border-slate-200 text-slate-800'
                              }`}
                            >
                              {p.is_hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              <span>{p.is_hidden ? 'إظهار الجواز' : 'إخفاء الجواز'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePassportId(p.id)}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl whitespace-nowrap cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف الجواز بالكامل</span>
                            </button>
                          </div>

                          {confirmDeletePassportId === p.id && (
                            <div className="p-3 rounded-xl bg-red-50 border border-red-300 space-y-2 text-[11px]">
                              <p className="font-bold text-red-950 leading-relaxed">
                                هل أنت متأكد من حذف «{p.title}» بالكامل؟ سيتم حذف جميع قصصه ({pStories.length} قصة) وأسئلته وتقدّم الطلبة المرتبط به نهائياً.
                              </p>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={deletingPassportId === p.id}
                                  onClick={() => setConfirmDeletePassportId(null)}
                                  className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingPassportId === p.id}
                                  onClick={() => void handleDeletePassportComplete(p)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{deletingPassportId === p.id ? 'جاري الحذف...' : 'نعم، حذف نهائي'}</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* VIEW B: INSIDE SELECTED PASSPORT PORTAL */}
          {activePortalPassport && (
            <div className="space-y-4">
              {/* Quick 5-Passport Switcher + Selected Passport Portal Header */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                {gradePassports.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
                    {gradePassports.map((gp) => (
                      <button
                        key={gp.id}
                        type="button"
                        onClick={() => {
                          setStoryFilterPassport(gp.id);
                          setSelectedStoryIds([]);
                          setEditingStory(null);
                          setQuestionStoryId(null);
                          setPortalTransferModal(null);
                        }}
                        className={`px-3 py-1.5 font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          gp.id === activePortalPassport.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {getPassportBadgeDisplay(gp)}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>
                        {activePortalPassport.track === 'hemam'
                          ? 'ركن الدعم الأكاديمي وأصحاب الهمم'
                          : grades.find((g) => g.id === activePortalPassport.grade_id)?.name || activeGradeObj?.name}
                      </span>
                      <span aria-hidden="true">/</span>
                      <button
                        type="button"
                        onClick={() => openRenamePassport(activePortalPassport)}
                        title="اضغط لتغيير الاسم في هذه الأيقونة الصغيرة"
                        className="inline-flex items-center gap-1 font-bold hover:underline cursor-pointer"
                        style={{ color: getPassportPalette(activePortalPassport.color).badgeTextColor }}
                      >
                        <span>{getPassportBadgeDisplay(activePortalPassport)}</span>
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{filteredStories.length} قصة</span>
                    </div>

                    {renamingPassportId === activePortalPassport.id ? (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              الاسم في الأيقونة/الشارة الصغيرة
                            </label>
                            <input
                              type="text"
                              value={renameBadgeLabelDraft}
                              onChange={(e) => setRenameBadgeLabelDraft(e.target.value)}
                              placeholder="مثال: الجواز الأول"
                              className="w-full px-3 py-1.5 text-sm font-bold border border-slate-300 rounded-xl bg-white text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              العنوان الرئيسي للجواز
                            </label>
                            <input
                              type="text"
                              value={renamePassportDraft}
                              onChange={(e) => setRenamePassportDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSavePassportRename(activePortalPassport.id);
                                } else if (e.key === 'Escape') {
                                  setRenamingPassportId(null);
                                }
                              }}
                              autoFocus
                              className="w-full px-3 py-1.5 text-sm font-bold border border-emerald-500 rounded-xl bg-white text-slate-900"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={savingPassportRename}
                            onClick={() => void handleSavePassportRename(activePortalPassport.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>حفظ التغييرات</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingPassportId(null)}
                            className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display font-bold text-xl text-slate-900">
                          {activePortalPassport.title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => openRenamePassport(activePortalPassport)}
                          title="تغيير اسم الجواز والشارة الصغيرة"
                          aria-label="تغيير اسم الجواز والشارة الصغيرة"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تغيير اسم الجواز والشارة</span>
                        </button>
                        <div className="inline-flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-xl">
                          <span className="text-[11px] font-bold text-slate-700">تغيير اللون:</span>
                          {PASSPORT_COLOR_PRESETS.slice(0, 5).map((preset) => (
                            <button
                              key={preset.hex}
                              type="button"
                              onClick={() => void handleSavePassportColor(activePortalPassport.id, preset.hex)}
                              title={preset.name}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer ${
                                getPassportPalette(activePortalPassport.color).hex === preset.hex
                                  ? 'border-slate-950 bg-white text-slate-950 shadow-xs'
                                  : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                              }`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-black/20"
                                style={{ backgroundColor: preset.hex }}
                              />
                              <span>{preset.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openPortalTransfer(activePortalPassport, 'copy')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ الجواز كامل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openPortalTransfer(activePortalPassport, 'move')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>نقل الجواز بالكامل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePassportId(activePortalPassport.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف الجواز بالكامل</span>
                    </button>
                  </div>
                </div>

                {confirmDeletePassportId === activePortalPassport.id && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-300 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <p className="font-bold text-red-950">
                      تأكيد حذف الجواز «{activePortalPassport.title}» بالكامل؟ سيتم حذف جميع القصص ({filteredStories.length} قصة) والأسئلة وتقدّم الطلبة بداخله نهائياً.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deletingPassportId === activePortalPassport.id}
                        onClick={() => setConfirmDeletePassportId(null)}
                        className="px-3.5 py-1.5 bg-white border border-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        disabled={deletingPassportId === activePortalPassport.id}
                        onClick={() => void handleDeletePassportComplete(activePortalPassport)}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{deletingPassportId === activePortalPassport.id ? 'جاري الحذف...' : 'نعم، احذف الجواز بالكامل'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

          {selectedStoryIds.length > 0 && (
            <div className="bg-emerald-950 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-bold">
                تم تحديد <span className="font-mono-num text-amber-300">{selectedStoryIds.length}</span> قصة
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openStoryTransfer(selectedStoryIds, 'copy', `${selectedStoryIds.length} قصص محددة`)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white text-emerald-950 hover:bg-amber-100 rounded-xl font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ المحدد إلى جواز / صف</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openStoryTransfer(selectedStoryIds, 'move', `${selectedStoryIds.length} قصص محددة`)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl font-bold cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>نقل المحدد إلى جواز / صف</span>
                </button>
                {confirmBulkDeleteStories ? (
                  <div className="inline-flex items-center gap-1.5 bg-red-900/80 px-2.5 py-1 rounded-xl border border-red-400">
                    <span className="font-bold">تأكيد حذف {selectedStoryIds.length} قصة؟</span>
                    <button
                      type="button"
                      disabled={transferringStories}
                      onClick={handleBulkDeleteStories}
                      className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg font-bold cursor-pointer"
                    >
                      نعم، احذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDeleteStories(false)}
                      className="px-2 py-1 bg-white/15 hover:bg-white/25 text-white rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDeleteStories(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف المحدد</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStoryIds([]);
                    setConfirmBulkDeleteStories(false);
                  }}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl font-semibold cursor-pointer"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>
          )}

          {storyTransferModal && (
            <form
              onSubmit={handleExecuteStoryTransfer}
              className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-slate-900">
                  {storyTransferModal.action === 'move' ? 'نقل' : 'نسخ'} {storyTransferModal.label}
                </h3>
                <button
                  type="button"
                  onClick={() => setStoryTransferModal(null)}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                >
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">نوع العملية</label>
                  <select
                    value={storyTransferModal.action}
                    onChange={(e) =>
                      setStoryTransferModal({
                        ...storyTransferModal,
                        action: e.target.value as 'copy' | 'move',
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
                  >
                    <option value="copy">نسخ (مع الإبقاء على الأصل)</option>
                    <option value="move">نقل (تحريك من الجواز/الصف الحالي)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">الصف الهدف</label>
                  <select
                    value={storyTransferModal.targetGradeId}
                    onChange={(e) => {
                      const nextGrade = Number(e.target.value);
                      const firstP =
                        passports.find((p) => p.grade_id === nextGrade && p.track === 'general') ||
                        passports.find((p) => p.track === 'hemam') ||
                        passports[0];
                      setStoryTransferModal({
                        ...storyTransferModal,
                        targetGradeId: nextGrade,
                        targetPassportId: firstP?.id || 0,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">الجواز الهدف</label>
                  <select
                    value={storyTransferModal.targetPassportId}
                    onChange={(e) =>
                      setStoryTransferModal({
                        ...storyTransferModal,
                        targetPassportId: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    {passports
                      .filter(
                        (p) =>
                          p.grade_id === storyTransferModal.targetGradeId || p.track === 'hemam'
                      )
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.track === 'hemam'
                            ? `[دعم وأصحاب همم] ${p.title}`
                            : `${p.order_index}. ${p.title}`}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {storyTransferModal.action === 'copy' && (
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={storyTransferModal.keepStatus}
                    onChange={(e) =>
                      setStoryTransferModal({ ...storyTransferModal, keepStatus: e.target.checked })
                    }
                  />
                  <span>الاحتفاظ بحالة النشر الحالية (منشورة / مسودة) عند النسخ لجواز أو صف آخر</span>
                </label>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStoryTransferModal(null)}
                  className="px-4 py-2 bg-white border border-slate-200 rounded-xl font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={transferringStories || !storyTransferModal.targetPassportId}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>
                    {transferringStories
                      ? 'جاري التنفيذ...'
                      : storyTransferModal.action === 'move'
                      ? 'تأكيد النقل الآن'
                      : 'تأكيد النسخ الآن'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Story Editor Modal/Panel */}
          {editingStory && (
            <form onSubmit={handleSaveStory} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-display font-bold text-lg text-slate-900">
                  {editingStory.id ? `تعديل القصة: ${editingStory.title}` : 'إضافة قصة جديدة'}
                </h3>
                <button type="button" onClick={() => setEditingStory(null)} className="text-slate-500 cursor-pointer">
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">عنوان القصة</label>
                  <input
                    type="text"
                    required
                    value={editingStory.title || ''}
                    onChange={(e) => setEditingStory({ ...editingStory, title: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">الكاتب</label>
                  <input
                    type="text"
                    value={editingStory.author || ''}
                    onChange={(e) => setEditingStory({ ...editingStory, author: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">الحالة</label>
                  <select
                    value={editingStory.status || 'draft'}
                    onChange={(e) => setEditingStory({ ...editingStory, status: e.target.value as StoryStatus })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="published">منشورة للطلبة</option>
                    <option value="draft">مسودة</option>
                    <option value="hidden">مخفية مؤقتًا</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block font-semibold mb-1">الصف</label>
                  <select
                    value={editingStory.grade_id}
                    onChange={(e) => {
                      const nextGrade = Number(e.target.value);
                      const matchingPassport =
                        passports.find((p) => p.id === editingStory.passport_id && (p.grade_id === nextGrade || p.track === 'hemam')) ||
                        passports.find((p) => p.grade_id === nextGrade && p.track === 'general') ||
                        passports[0];
                      setEditingStory({
                        ...editingStory,
                        grade_id: nextGrade,
                        passport_id: matchingPassport?.id ?? editingStory.passport_id,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">الجواز (نقل)</label>
                  <select
                    value={editingStory.passport_id}
                    onChange={(e) => {
                      const nextPid = Number(e.target.value);
                      const targetP = passports.find((p) => p.id === nextPid);
                      setEditingStory({
                        ...editingStory,
                        passport_id: nextPid,
                        grade_id:
                          targetP && targetP.track === 'general'
                            ? targetP.grade_id
                            : editingStory.grade_id,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    {passports.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.track === 'hemam'
                          ? `[دعم وأصحاب همم] ${p.title}`
                          : `${p.title} (${grades.find((g) => g.id === p.grade_id)?.name || ''})`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">الترتيب (الموقع)</label>
                  <input
                    type="number"
                    min={1}
                    value={editingStory.slot_number || 1}
                    onChange={(e) => setEditingStory({ ...editingStory, slot_number: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">النوع</label>
                  <input
                    type="text"
                    value={editingStory.genre || ''}
                    onChange={(e) => setEditingStory({ ...editingStory, genre: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">المدة (دقائق)</label>
                  <input
                    type="number"
                    min={1}
                    value={editingStory.estimated_minutes || 5}
                    onChange={(e) => setEditingStory({ ...editingStory, estimated_minutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">نبذة مختصرة</label>
                <input
                  type="text"
                  value={editingStory.summary_brief || ''}
                  onChange={(e) => setEditingStory({ ...editingStory, summary_brief: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block font-semibold mb-1">صيغة عرض القصة للطالب</label>
                    <select
                      value={editingStory.story_mode || 'traditional'}
                      onChange={(e) =>
                        setEditingStory({
                          ...editingStory,
                          story_mode: e.target.value as 'traditional' | 'pdf' | 'interactive_link',
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
                    >
                      <option value="traditional">قصة نصية مقروءة</option>
                      <option value="pdf">قصة ملف PDF</option>
                      <option value="interactive_link">قصة تفاعلية عبر رابط</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 text-[11px] text-slate-600 leading-relaxed">
                    {editingStory.story_mode === 'pdf'
                      ? 'ارفع ملف PDF (حتى 15 ميجابايت) أو الصق رابط الملف ليقرأه الطالب مباشرة داخل المنصة.'
                      : editingStory.story_mode === 'interactive_link'
                      ? 'الصق رابط القصة التفاعلية (https://...) لتُعرض للطالب داخل مساحة القراءة مع إمكانية فتحها بنافذة مستقلة.'
                      : 'اكتب فقرات القصة في المربع أدناه مع إمكانية الاستماع الصوتي وتمييز المفردات.'}
                  </div>
                </div>

                {editingStory.story_mode === 'pdf' && (
                  <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2">
                    <label className="block font-bold text-rose-950 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-rose-700" />
                      <span>ملف القصة (PDF) — رفع مباشر أو إدخال رابط</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editingStory.pdf_url || ''}
                        onChange={(e) => setEditingStory({ ...editingStory, pdf_url: e.target.value })}
                        placeholder="رابط ملف PDF (مثال: /api/uploads/... أو https://...)"
                        className="flex-1 min-w-[220px] px-3 py-2 border border-rose-200 rounded-xl bg-white"
                      />
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-xl cursor-pointer font-semibold">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{pdfUploading ? 'جاري الرفع...' : 'رفع ملف PDF'}</span>
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          disabled={pdfUploading}
                          className="hidden"
                          onChange={(e) =>
                            handlePdfFileUpload(e, (url) => setEditingStory({ ...editingStory, pdf_url: url }))
                          }
                        />
                      </label>
                      {editingStory.pdf_url && (
                        <a
                          href={editingStory.pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-2 bg-white border border-rose-300 text-rose-900 rounded-xl font-semibold hover:bg-rose-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>معاينة الملف</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {editingStory.story_mode === 'interactive_link' && (
                  <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2">
                    <label className="block font-bold text-sky-950 flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-sky-700" />
                      <span>رابط القصة التفاعلية</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="url"
                        dir="ltr"
                        value={editingStory.interactive_url || ''}
                        onChange={(e) => setEditingStory({ ...editingStory, interactive_url: e.target.value })}
                        placeholder="https://example.com/interactive-story"
                        className="flex-1 min-w-[240px] px-3 py-2 border border-sky-200 rounded-xl bg-white text-left"
                      />
                      {editingStory.interactive_url && (
                        <a
                          href={editingStory.interactive_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-2 bg-white border border-sky-300 text-sky-900 rounded-xl font-semibold hover:bg-sky-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>معاينة الرابط</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {editingStory.story_mode === 'pdf' || editingStory.story_mode === 'interactive_link'
                    ? 'نص إضافي أو نبذة للقراءة الصوتية (اختياري لقصص PDF والروابط التفاعلية)'
                    : 'نص القصة (افصل بين كل فقرة وأخرى بسطر فارغ)'}
                </label>
                <textarea
                  rows={editingStory.story_mode === 'pdf' || editingStory.story_mode === 'interactive_link' ? 3 : 7}
                  value={storyParagraphsText}
                  onChange={(e) => setStoryParagraphsText(e.target.value)}
                  className="w-full p-3 border border-slate-200 rounded-xl leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">المفردات المهمة (كل سطر: الكلمة : المعنى)</label>
                  <textarea
                    rows={3}
                    value={storyVocabText}
                    onChange={(e) => setStoryVocabText(e.target.value)}
                    placeholder="الشغف : الحب الشديد والتعلق بالمعرفة"
                    className="w-full p-3 border border-slate-200 rounded-xl"
                  />
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold mb-1">المهارات المستهدفة (مفصولة بفاصلة)</label>
                    <input
                      type="text"
                      value={storySkillsText}
                      onChange={(e) => setStorySkillsText(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">صورة القصة (اختياري)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingStory.cover_image || ''}
                        onChange={(e) => setEditingStory({ ...editingStory, cover_image: e.target.value })}
                        placeholder="رابط أو ارفع ملفًا"
                        className="flex-1 px-3 py-2 border border-slate-200 rounded-xl"
                      />
                      <label className="px-3 py-2 bg-slate-100 rounded-xl cursor-pointer font-semibold">
                        رفع
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) =>
                            handleImageFileUpload(e, (url) => setEditingStory({ ...editingStory, cover_image: url }))
                          }
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingStory(null)} className="px-4 py-2 bg-slate-100 rounded-xl cursor-pointer">
                  إلغاء
                </button>
                <button type="submit" className="px-5 py-2 bg-emerald-800 text-white font-semibold rounded-xl cursor-pointer">
                  حفظ القصة
                </button>
              </div>
            </form>
          )}

          {/* Questions Builder Panel */}
          {questionStoryId && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-display font-bold text-base text-slate-900">
                  إدارة أسئلة القصة ({storyQuestions.length} أسئلة)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {storyQuestions.length === 0 && (
                    <button
                      type="button"
                      disabled={autoFillingQuestions}
                      onClick={() => void handleRunAutoFillQuestions('story', 'empty_only', questionStoryId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>+ تعبئة ٥ أسئلة قياسية</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQuestion({
                        order_index: storyQuestions.length + 1,
                        question_type: 'main_idea',
                        prompt: '',
                        correct_answer: '',
                        model_answer: '',
                        feedback_explanation: '',
                        feedback_focus: '',
                        skill_tag: 'تحديد الفكرة الرئيسة',
                        difficulty: 'مبتدئ',
                        is_active: true,
                      });
                      setQuestionOptionsText('');
                    }}
                    className="px-3 py-1.5 bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    + سؤال جديد
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuestionStoryId(null)}
                    className="px-3 py-1.5 bg-slate-100 rounded-lg cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </div>

              {editingQuestion && (
                <form onSubmit={handleSaveQuestion} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">نوع السؤال</label>
                      <select
                        value={editingQuestion.question_type || 'mcq'}
                        onChange={(e) => setEditingQuestion({ ...editingQuestion, question_type: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        {Object.entries(QUESTION_TYPE_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">المهارة المستهدفة</label>
                      <input
                        type="text"
                        value={editingQuestion.skill_tag || ''}
                        onChange={(e) => setEditingQuestion({ ...editingQuestion, skill_tag: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">الترتيب</label>
                      <input
                        type="number"
                        value={editingQuestion.order_index || 1}
                        onChange={(e) =>
                          setEditingQuestion({ ...editingQuestion, order_index: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">نص السؤال</label>
                    <input
                      type="text"
                      required
                      value={editingQuestion.prompt || ''}
                      onChange={(e) => setEditingQuestion({ ...editingQuestion, prompt: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">الخيارات (سطر لكل خيار — اتركه فارغًا للسؤال المفتوح)</label>
                      <textarea
                        rows={4}
                        value={questionOptionsText}
                        onChange={(e) => setQuestionOptionsText(e.target.value)}
                        className="w-full p-2.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <div>
                        <label className="block font-semibold mb-1">الإجابة الصحيحة (تطابق أحد الخيارات)</label>
                        <input
                          type="text"
                          value={editingQuestion.correct_answer || ''}
                          onChange={(e) => setEditingQuestion({ ...editingQuestion, correct_answer: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">الإجابة النموذجية (للأسئلة المفتوحة)</label>
                        <input
                          type="text"
                          value={editingQuestion.model_answer || ''}
                          onChange={(e) => setEditingQuestion({ ...editingQuestion, model_answer: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">التفسير التربوي بعد الإجابة</label>
                      <input
                        type="text"
                        value={editingQuestion.feedback_explanation || ''}
                        onChange={(e) =>
                          setEditingQuestion({ ...editingQuestion, feedback_explanation: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">نقطة التركيز للمراجعة</label>
                      <input
                        type="text"
                        value={editingQuestion.feedback_focus || ''}
                        onChange={(e) => setEditingQuestion({ ...editingQuestion, feedback_focus: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingQuestion(null)}
                      className="px-3 py-1.5 bg-slate-200 rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button type="submit" className="px-4 py-1.5 bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer">
                      حفظ السؤال
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {storyQuestions.map((q) => (
                  <div key={q.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-900">
                        {q.order_index}. {q.prompt}
                      </p>
                      <p className="text-slate-500">
                        {QUESTION_TYPE_LABELS[q.question_type] || q.question_type} · {q.skill_tag} ·{' '}
                        {q.is_active ? 'مفعّل' : 'معطّل'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuestion(q);
                          setQuestionOptionsText((q.options || []).join('\n'));
                        }}
                        className="px-3 py-1 bg-white border border-slate-200 rounded-lg font-semibold cursor-pointer"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/questions/${q.id}`, { method: 'DELETE' });
                          await openQuestionsManager(questionStoryId);
                        }}
                        className="p-1 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Stories List */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="تحديد جميع القصص المعروضة"
                        checked={
                          filteredStories.length > 0 &&
                          filteredStories.every((st) => selectedStoryIds.includes(st.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStoryIds(filteredStories.map((st) => st.id));
                          } else {
                            setSelectedStoryIds([]);
                          }
                          setConfirmBulkDeleteStories(false);
                        }}
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">الموقع</th>
                    <th className="py-3 px-4 font-semibold">العنوان</th>
                    <th className="py-3 px-3 font-semibold">الصيغة</th>
                    <th className="py-3 px-3 font-semibold">الحالة</th>
                    <th className="py-3 px-3 font-semibold">الأسئلة</th>
                    <th className="py-3 px-4 font-semibold">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStories.map((st) => {
                    const pObj = passports.find((p) => p.id === st.passport_id);
                    const gObj = grades.find((g) => g.id === st.grade_id);
                    const isChecked = selectedStoryIds.includes(st.id);
                    return (
                    <tr key={st.id} className={`hover:bg-slate-50/70 ${isChecked ? 'bg-emerald-50/50' : ''}`}>
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`تحديد ${st.title}`}
                          checked={isChecked}
                          onChange={(e) => {
                            setSelectedStoryIds((prev) =>
                              e.target.checked ? [...prev, st.id] : prev.filter((id) => id !== st.id)
                            );
                            setConfirmBulkDeleteStories(false);
                          }}
                        />
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-500">{st.slot_number}</td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{st.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {pObj?.title}
                          {pObj?.track !== 'hemam' && gObj ? ` · ${gObj.name}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-700">
                        {st.story_mode === 'pdf'
                          ? 'ملف PDF'
                          : st.story_mode === 'interactive_link'
                          ? 'رابط تفاعلي'
                          : 'نصية'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-semibold ${
                            st.status === 'published'
                              ? 'text-emerald-700'
                              : st.status === 'draft'
                              ? 'text-amber-700'
                              : 'text-slate-400'
                          }`}
                        >
                          {st.status === 'published' ? 'منشورة' : st.status === 'draft' ? 'مسودة' : 'مخفية'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono-num">{st.question_count ?? 0}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openStoryEditor(st)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg font-semibold cursor-pointer"
                          >
                            تحرير
                          </button>
                          <button
                            type="button"
                            onClick={() => openQuestionsManager(st.id)}
                            className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-lg font-semibold cursor-pointer"
                          >
                            الأسئلة
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openStoryTransfer([st.id], 'copy', `القصة: ${st.title}`)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 rounded-lg font-semibold cursor-pointer"
                            title="نسخ أو نقل القصة إلى جواز أو صف آخر"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                            <span>نسخ/نقل</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/stories/${st.id}/duplicate`, { method: 'POST' });
                              await loadOverview(true);
                              flash('تم نسخ القصة وأسئلتها داخل نفس الجواز كمسودة.');
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                            title="تكرار سريع داخل نفس الجواز"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteStoryId === st.id ? (
                            <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 px-2 py-0.5 rounded-lg">
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/admin/stories/${st.id}`, { method: 'DELETE' });
                                  setConfirmDeleteStoryId(null);
                                  setSelectedStoryIds((prev) => prev.filter((id) => id !== st.id));
                                  await loadOverview(true);
                                  onRefreshPublic();
                                  flash('تم حذف القصة.');
                                }}
                                className="text-[11px] font-bold text-red-700 hover:underline cursor-pointer"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStoryId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStoryId(st.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                              title="حذف القصة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {filteredStories.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500 space-y-3">
                        <p>لا توجد قصص في هذا الجواز حتى الآن.</p>
                        <button
                          type="button"
                          onClick={() => openStoryEditor(undefined, activePortalPassport.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>إضافة القصة الأولى في {activePortalPassport.title}</span>
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* TAB 4: RUBRIC & VOCAB */}
      {tab === 'rubric_vocab' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
            <h2 className="font-display font-bold text-lg text-slate-900">معايير تقييم التلخيص وقواعده</h2>
            <div className="space-y-2.5">
              {settings.summary_rubric.map((crit) => (
                <div key={crit.id} className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <input
                    type="text"
                    value={crit.name}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        summary_rubric: settings.summary_rubric.map((c) =>
                          c.id === crit.id ? { ...c, name: e.target.value } : c
                        ),
                      })
                    }
                    className="col-span-5 px-2 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold"
                  />
                  <input
                    type="text"
                    value={crit.description}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        summary_rubric: settings.summary_rubric.map((c) =>
                          c.id === crit.id ? { ...c, description: e.target.value } : c
                        ),
                      })
                    }
                    className="col-span-5 px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={crit.maxScore}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        summary_rubric: settings.summary_rubric.map((c) =>
                          c.id === crit.id ? { ...c, maxScore: Number(e.target.value) } : c
                        ),
                      })
                    }
                    className="col-span-2 px-2 py-1.5 border border-slate-200 rounded-lg bg-white font-mono-num text-center"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block font-semibold mb-1">الحد الأدنى للكلمات</label>
                <input
                  type="number"
                  value={settings.summary_rules.minWords}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      summary_rules: { ...settings.summary_rules, minWords: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الحد الأعلى للكلمات</label>
                <input
                  type="number"
                  value={settings.summary_rules.maxWords}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      summary_rules: { ...settings.summary_rules, maxWords: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.summary_rules.preventPaste}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    summary_rules: { ...settings.summary_rules, preventPaste: e.target.checked },
                  })
                }
              />
              <span>تفعيل الحد من النسخ واللصق في صندوق التلخيص</span>
            </label>

            <button
              type="button"
              onClick={() => handleSaveSettings()}
              className="px-5 py-2.5 bg-emerald-800 text-white font-semibold rounded-xl cursor-pointer"
            >
              حفظ إعدادات التلخيص
            </button>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-bold text-lg text-slate-900">مراجعة مفردات الطلبة ({vocabularies.length})</h2>
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {vocabularies.length === 0 ? (
                <p className="text-xs text-slate-400">لم يضف الطلبة مفردات بعد.</p>
              ) : (
                vocabularies.map((v) => (
                  <div key={v.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-900">{v.word}</span>
                      <span className="text-slate-500">{v.student_name}</span>
                    </div>
                    <p className="text-slate-700">{v.meaning}</p>
                    {v.student_sentence && <p className="text-slate-500">جملة الطالب: {v.student_sentence}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: STUDENTS & TEACHERS */}
      {tab === 'users' && (
        <div className="space-y-6">
          {(studentForm.fullName.trim() ||
            csvImportText.trim() ||
            teacherForm.fullName.trim() ||
            teacherBatchText.trim()) && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-950 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                لديك بيانات مكتوبة ولم تُحفظ بعد! يرجى الضغط على زر <strong>«حفظ»</strong> داخل البطاقة قبل مغادرة الصفحة أو تسجيل الخروج لتثبيتها في قاعدة البيانات السحابية.
              </span>
            </div>
          )}

          {/* Admin Security Passcode Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-base text-slate-900">كلمة مرور لوحة إدارة المنصة</h2>
                  <p className="text-slate-500">
                    يمكنك تغيير كلمة مرور مدير المنصة في أي وقت. يتم حفظها مشفرة في قاعدة البيانات.
                  </p>
                </div>
              </div>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError('');
                if (adminPassForm.newPasscode.trim().length < 6) {
                  setError('كلمة المرور الجديدة للإدارة يجب أن تكون 6 أحرف على الأقل.');
                  return;
                }
                if (adminPassForm.newPasscode !== adminPassForm.confirmPasscode) {
                  setError('كلمة المرور الجديدة وتأكيدها غير متطابقين.');
                  return;
                }
                setAdminPassSaving(true);
                try {
                  await apiFetch('/api/admin/change-passcode', {
                    method: 'POST',
                    body: JSON.stringify({
                      currentPasscode: adminPassForm.currentPasscode,
                      newPasscode: adminPassForm.newPasscode,
                    }),
                  });
                  setAdminPassForm({ currentPasscode: '', newPasscode: '', confirmPasscode: '' });
                  flash('تم تحديث كلمة مرور لوحة إدارة المنصة بنجاح.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'تعذر تحديث كلمة مرور الإدارة.');
                } finally {
                  setAdminPassSaving(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block font-semibold text-slate-700 mb-1">كلمة المرور الحالية</label>
                <input
                  type="password"
                  required
                  value={adminPassForm.currentPasscode}
                  onChange={(e) => setAdminPassForm({ ...adminPassForm, currentPasscode: e.target.value })}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">كلمة المرور الجديدة (6+ أحرف)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassForm.newPasscode}
                  onChange={(e) => setAdminPassForm({ ...adminPassForm, newPasscode: e.target.value })}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">تأكيد كلمة المرور الجديدة</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassForm.confirmPasscode}
                  onChange={(e) => setAdminPassForm({ ...adminPassForm, confirmPasscode: e.target.value })}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={adminPassSaving}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{adminPassSaving ? 'جاري التحديث...' : 'تغيير كلمة مرور الإدارة'}</span>
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Students */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
              <h2 className="font-display font-bold text-lg text-slate-900">إدارة الطلبة ({students.length})</h2>

              {/* Section-by-Section Batch Student Import */}
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-emerald-950">إضافة قائمة طلاب الشعبة دفعة واحدة (مع أرقام الطلبة)</p>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-emerald-300 rounded-lg font-semibold text-emerald-900 cursor-pointer hover:bg-emerald-50">
                    <Upload className="w-3 h-3" />
                    <span>استيراد ملف CSV/TXT</span>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => setCsvImportText(String(reader.result || ''));
                        reader.readAsText(file, 'utf-8');
                      }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الصف الدراسي</label>
                    <select
                      value={batchStudentGradeId}
                      onChange={(e) => setBatchStudentGradeId(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الشعبة</label>
                    <select
                      value={batchStudentSection}
                      onChange={(e) => setBatchStudentSection(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {(settings?.classroom_sections || ['1', '2', '3', '4', '5', '6', '7']).map((sec) => (
                        <option key={sec} value={sec}>
                          الشعبة {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">المسار</label>
                    <select
                      value={batchStudentTrack}
                      onChange={(e) => setBatchStudentTrack(e.target.value as 'general' | 'hemam')}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="general">المسار العام</option>
                      <option value="hemam">ركن طلاب الدعم الأكاديمي وأصحاب الهمم</option>
                    </select>
                  </div>
                </div>

                <p className="text-[11px] text-emerald-900 leading-relaxed">
                  الصق قائمة الشعبة مباشرة من Excel أو اكتب في كل سطر: <strong>الاسم الكامل, رقم الطالب</strong> (أو العكس).
                  تُضبط كلمة مرور كل طالب تلقائيًا على <strong>آخر ٤ أرقام من رقم الطالب (من جهة اليمين)</strong> مع إصدار كود احتياطي.
                </p>

                <textarea
                  rows={4}
                  value={csvImportText}
                  onChange={(e) => setCsvImportText(e.target.value)}
                  placeholder={'راشد محمد العامري, 20251489\nسالم سعيد النيادي, 20251632'}
                  className="w-full p-2.5 border border-emerald-200 rounded-lg bg-white font-mono-num"
                />

                {parseStudentBatchLines(csvImportText).length > 0 && (
                  <div className="p-2.5 rounded-lg bg-white border border-emerald-200 space-y-1 text-[11px] text-slate-700">
                    <p className="font-bold text-emerald-900">معاينة ما سيتم حفظه (أول ٣ طلاب):</p>
                    {parseStudentBatchLines(csvImportText)
                      .slice(0, 3)
                      .map((row, idx) => {
                        const num = row.studentNumber || '';
                        const digitsOnly = num.replace(/\D/g, '');
                        const defaultPin = row.pin || (digitsOnly.length >= 4 ? digitsOnly.slice(-4) : num.slice(-4));
                        return (
                          <p key={idx} className="font-mono-num">
                            • {row.fullName} — رقم الطالب: <strong>{num || '—'}</strong> — كلمة المرور (من اليمين):{' '}
                            <strong className="text-emerald-800">{defaultPin || 'غير صالح'}</strong>
                          </p>
                        );
                      })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-emerald-950">
                    الأسطر الجاهزة للاستيراد: {parseStudentBatchLines(csvImportText).length} طالب (شعبة {batchStudentSection})
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingUser}
                      onClick={async () => {
                        setSavingUser(true);
                        setError('');
                        try {
                          const res = await apiFetch<{ ok: boolean; updatedCount: number }>(
                            '/api/admin/students/sync-right4-pins',
                            { method: 'POST' }
                          );
                          await loadOverview(true);
                          flash(`تم تحديث كلمة مرور ${res.updatedCount} طالب إلى آخر ٤ أرقام من رقم الطالب (من جهة اليمين).`);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'تعذر تحديث كلمات مرور الطلاب.');
                        } finally {
                          setSavingUser(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                      title="ضبط كلمة مرور جميع الطلبة المسجلين بأرقام على آخر ٤ أرقام من جهة اليمين"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تحديث كلمات المرور الحالية (من اليمين)</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingUser}
                      onClick={handleImportStudentsCsv}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>حفظ قائمة الشعبة دفعة واحدة</span>
                    </button>
                  </div>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (savingUser) return;
                  setError('');
                  setSavingUser(true);
                  try {
                    await apiFetch('/api/admin/students', {
                      method: 'POST',
                      body: JSON.stringify({
                        ...studentForm,
                        studentNumber: normalizeArabicDigits(studentForm.studentNumber).trim(),
                        pin: normalizeArabicDigits(studentForm.pin).trim(),
                      }),
                    });
                    setStudentForm({ ...studentForm, fullName: '', studentNumber: '', pin: '', isParticipant: false });
                    await loadOverview(true);
                    onRefreshPublic();
                    flash('تم حفظ وإضافة الطالب في قاعدة البيانات السحابية بنجاح.');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'تعذر إضافة الطالب.');
                  } finally {
                    setSavingUser(false);
                  }
                }}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
              >
                <p className="font-bold text-slate-800">إضافة طالب واحد جديد</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="الاسم الكامل"
                    value={studentForm.fullName}
                    onChange={(e) => setStudentForm({ ...studentForm, fullName: e.target.value })}
                    className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="رقم الطالب (مثل: 20251489)"
                    value={studentForm.studentNumber}
                    onChange={(e) => setStudentForm({ ...studentForm, studentNumber: e.target.value })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="PIN (اتركه فارغًا لأخذ آخر ٤ أرقام من اليمين)"
                    value={studentForm.pin}
                    onChange={(e) => setStudentForm({ ...studentForm, pin: e.target.value })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                  />
                  <select
                    value={studentForm.gradeId}
                    onChange={(e) => setStudentForm({ ...studentForm, gradeId: Number(e.target.value) })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={studentForm.section}
                    onChange={(e) => setStudentForm({ ...studentForm, section: e.target.value })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {(settings?.classroom_sections || ['1', '2', '3', '4', '5', '6', '7']).map((sec) => (
                      <option key={sec} value={sec}>
                        الشعبة {sec}
                      </option>
                    ))}
                  </select>
                  <select
                    value={studentForm.track}
                    onChange={(e) => setStudentForm({ ...studentForm, track: e.target.value as 'general' | 'hemam' })}
                    className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="general">المسار العام (٥ جوازات)</option>
                    <option value="hemam">ركن طلاب الدعم الأكاديمي وأصحاب الهمم (٥ جوازات بقصص قصيرة ميسّرة)</option>
                  </select>
                  <label className="col-span-2 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(studentForm.isParticipant)}
                      onChange={(e) => setStudentForm({ ...studentForm, isParticipant: e.target.checked })}
                    />
                    <span>الطالب مشارك في مسابقة تحدي القراءة</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ وإضافة الطالب</span>
                </button>
              </form>

              {editingStudent && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError('');
                    try {
                      await apiFetch(`/api/admin/students/${editingStudent.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({
                          fullName: editingStudent.fullName,
                          studentNumber: editingStudent.studentNumber,
                          schoolName: editingStudent.schoolName,
                          isExternal: editingStudent.isExternal,
                          gradeId: editingStudent.gradeId,
                          section: editingStudent.section,
                          track: editingStudent.track,
                          isParticipant: editingStudent.isParticipant,
                          newPin: editingStudent.newPin.trim() || undefined,
                          resetPinToDefault: Boolean(editingStudent.resetPinToDefault),
                        }),
                      });
                      setEditingStudent(null);
                      await loadOverview(true);
                      onRefreshPublic();
                      flash('تم تحديث بيانات الطالب ورمز الدخول وحفظها بنجاح.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر تعديل بيانات الطالب.');
                    }
                  }}
                  className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-900">تعديل بيانات الطالب / الرقم / رمز الدخول</p>
                    <button
                      type="button"
                      onClick={() => setEditingStudent(null)}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={editingStudent.fullName}
                      onChange={(e) => setEditingStudent({ ...editingStudent, fullName: e.target.value })}
                      placeholder="اسم الطالب"
                      className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      value={editingStudent.studentNumber}
                      onChange={(e) => setEditingStudent({ ...editingStudent, studentNumber: e.target.value })}
                      placeholder="رقم الطالب (اختياري)"
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                    />
                    <input
                      type="text"
                      value={editingStudent.schoolName}
                      onChange={(e) => setEditingStudent({ ...editingStudent, schoolName: e.target.value })}
                      placeholder="اسم المدرسة"
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <select
                      value={editingStudent.gradeId}
                      onChange={(e) => setEditingStudent({ ...editingStudent, gradeId: Number(e.target.value) })}
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={editingStudent.section}
                      onChange={(e) => setEditingStudent({ ...editingStudent, section: e.target.value })}
                      placeholder="الشعبة"
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <select
                      value={editingStudent.track}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, track: e.target.value as 'general' | 'hemam' })
                      }
                      className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="general">المسار العام (٥ جوازات)</option>
                      <option value="hemam">ركن طلاب الدعم الأكاديمي وأصحاب الهمم (٥ جوازات بقصص قصيرة ميسّرة)</option>
                    </select>
                    <label className="col-span-2 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editingStudent.isParticipant)}
                        onChange={(e) =>
                          setEditingStudent({ ...editingStudent, isParticipant: e.target.checked })
                        }
                      />
                      <span>مشارك في مسابقة تحدي القراءة</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={editingStudent.newPin}
                      onChange={(e) => setEditingStudent({ ...editingStudent, newPin: e.target.value })}
                      placeholder="رمز PIN جديد (4-6 أرقام — اتركه فارغًا للإبقاء)"
                      className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                    />
                    {normalizeArabicDigits(editingStudent.studentNumber).replace(/\D/g, '').length >= 4 && (
                      <label className="col-span-2 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={Boolean(editingStudent.resetPinToDefault)}
                          onChange={(e) =>
                            setEditingStudent({ ...editingStudent, resetPinToDefault: e.target.checked })
                          }
                        />
                        <span>
                          إعادة ضبط كلمة المرور تلقائيًا إلى آخر ٤ أرقام من رقم الطالب من جهة اليمين (
                          {normalizeArabicDigits(editingStudent.studentNumber).replace(/\D/g, '').slice(-4)})
                        </span>
                      </label>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ تعديلات الطالب</span>
                  </button>
                </form>
              )}

              {/* Students Filter Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={studentSearchQuery}
                  onChange={(e) => setStudentSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الرقم أو الكود..."
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                />
                <select
                  value={studentFilterScope}
                  onChange={(e) =>
                    setStudentFilterScope(e.target.value as 'all' | 'school' | 'external' | 'hemam' | 'participants')
                  }
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">جميع الطلبة والمسارات</option>
                  <option value="participants">المشاركون في المسابقة فقط</option>
                  <option value="school">طلاب {settings?.school_name}</option>
                  <option value="external">طلبة المدارس الأخرى</option>
                  <option value="hemam">طلبة ركن طلاب الدعم الأكاديمي وأصحاب الهمم</option>
                </select>
                <select
                  value={studentFilterSection}
                  onChange={(e) => setStudentFilterSection(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">كل الشعب</option>
                  {(settings?.classroom_sections || ['1', '2', '3', '4', '5', '6', '7']).map((sec) => (
                    <option key={sec} value={sec}>
                      الشعبة {sec}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {students
                  .filter((st) => {
                    if (studentFilterScope === 'participants' && !st.is_participant) return false;
                    if (studentFilterScope === 'school' && st.is_external) return false;
                    if (studentFilterScope === 'external' && !st.is_external) return false;
                    if (studentFilterScope === 'hemam' && st.track !== 'hemam') return false;
                    if (studentFilterSection !== 'all' && st.section !== studentFilterSection) return false;
                    const q = studentSearchQuery.trim().toLowerCase();
                    if (q) {
                      const hay = `${st.full_name} ${st.student_number || ''} ${st.access_code || ''} ${st.school_name || ''}`.toLowerCase();
                      if (!hay.includes(q)) return false;
                    }
                    return true;
                  })
                  .map((st) => (
                    <div key={st.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          {st.full_name}{' '}
                          {st.is_participant ? (
                            <span className="text-[11px] font-bold text-emerald-800"> · مشارك بالمسابقة ✓</span>
                          ) : null}
                          {st.is_external ? (
                            <span className="text-[11px] font-semibold text-amber-800">({st.school_name || 'مدرسة أخرى'})</span>
                          ) : null}
                          {st.track === 'hemam' ? (
                            <span className="text-[11px] font-bold text-sky-800"> · ركن طلاب الدعم الأكاديمي وأصحاب الهمم</span>
                          ) : null}
                        </p>
                        <p className="text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span>{st.grade_name}</span>
                          {!st.is_external && <span>· شعبة {st.section}</span>}
                          {st.student_number && <span className="font-mono-num">· رقم: {st.student_number}</span>}
                          {st.access_code && (
                            <span className="font-mono-num font-bold text-emerald-900">· كود: {st.access_code}</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {st.access_code && (
                          <button
                            type="button"
                            onClick={() => {
                              if (st.access_code && navigator.clipboard) {
                                navigator.clipboard.writeText(st.access_code).catch(() => {});
                                flash(`تم نسخ كود الطالب ${st.full_name}: ${st.access_code}`);
                              }
                            }}
                            title="نسخ الكود"
                            className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-slate-700" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setEditingStudent({
                              id: st.id,
                              fullName: st.full_name,
                              studentNumber: st.student_number || '',
                              schoolName: st.school_name || settings?.school_name || 'مدرسة الصدارة',
                              isExternal: Boolean(st.is_external),
                              gradeId: st.grade_id,
                              section: st.section,
                              track: st.track === 'hemam' ? 'hemam' : 'general',
                              isParticipant: Boolean(st.is_participant),
                              newPin: '',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/students/${st.id}`, { method: 'DELETE' });
                            await loadOverview(true);
                            onRefreshPublic();
                          }}
                          className="p-1 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Members & Teachers */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
              <h2 className="font-display font-bold text-lg text-slate-900">إدارة الأعضاء والمعلمين والصلاحيات ({teachers.length})</h2>

              {/* Batch Member Import */}
              <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-sky-950">إضافة الأعضاء دفعة واحدة (من Excel / نص / CSV)</p>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-sky-300 rounded-lg font-semibold text-sky-900 cursor-pointer hover:bg-sky-50">
                    <Upload className="w-3 h-3" />
                    <span>استيراد ملف</span>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => setTeacherBatchText(String(reader.result || ''));
                        reader.readAsText(file, 'utf-8');
                      }}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-sky-950 leading-relaxed">
                  اكتب أو الصق كل عضو في سطر بالترتيب: <strong>الاسم الكامل, اسم المستخدم, كلمة المرور (6+ أحرف)</strong> أو أضف عمود <strong>التخصص</strong> رابعاً.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-semibold text-sky-950 shrink-0">التخصص الافتراضي للدفعة:</label>
                  <select
                    value={teacherBatchSpecialty}
                    onChange={(e) => setTeacherBatchSpecialty(e.target.value)}
                    className="flex-1 min-w-[200px] px-3 py-1.5 border border-sky-200 rounded-lg bg-white text-slate-800 font-semibold"
                  >
                    {MEMBER_SPECIALTY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={teacherBatchText}
                  onChange={(e) => setTeacherBatchText(e.target.value)}
                  placeholder={'محمد خليل, mkhalil, 123456\nميثة حمد الكعبي, maitha_rc, 654321, أمينة مركز مصادر التعلم'}
                  className="w-full p-2.5 border border-sky-200 rounded-lg bg-white font-mono-num"
                />
                {parseTeacherBatchLines(teacherBatchText).length > 0 && (
                  <div className="p-2.5 rounded-lg bg-white border border-sky-200 space-y-1 text-[11px] text-slate-700">
                    <p className="font-bold text-sky-900">معاينة ما سيتم حفظه (أول ٣ أعضاء):</p>
                    {parseTeacherBatchLines(teacherBatchText)
                      .slice(0, 3)
                      .map((row, idx) => (
                        <p key={idx} className="font-mono-num">
                          • {row.fullName} ({row.specialty || teacherBatchSpecialty}) — اسم المستخدم: <strong>{row.username}</strong> — كلمة المرور:{' '}
                          <strong className={row.password.length >= 6 ? 'text-emerald-800' : 'text-red-700'}>
                            {row.password.length >= 6 ? row.password : `${row.password} (أقل من ٦ أحرف)`}
                          </strong>
                        </p>
                      ))}
                  </div>
                )}
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={teacherBatchCanEdit}
                    onChange={(e) => setTeacherBatchCanEdit(e.target.checked)}
                  />
                  <span>منح صلاحية تعديل القصص والأسئلة لهؤلاء الأعضاء</span>
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-sky-950">
                    الأسطر الجاهزة: {parseTeacherBatchLines(teacherBatchText).length} عضو
                  </span>
                  <button
                    type="button"
                    disabled={savingUser}
                    onClick={handleImportTeachersBatch}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-sky-800 hover:bg-sky-900 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ واستيراد الأعضاء دفعة واحدة</span>
                  </button>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (savingUser) return;
                  setError('');
                  setSavingUser(true);
                  try {
                    await apiFetch('/api/admin/teachers', {
                      method: 'POST',
                      body: JSON.stringify({
                        fullName: teacherForm.fullName.trim(),
                        username: teacherForm.username.trim(),
                        password: normalizeArabicDigits(teacherForm.password).trim(),
                        specialty: teacherForm.specialty,
                        canEditContent: teacherForm.canEditContent,
                        assignedGrades: [],
                        assignedSections: [],
                      }),
                    });
                    setTeacherForm({ username: '', fullName: '', password: '', specialty: 'معلم', canEditContent: false });
                    await loadOverview(true);
                    onRefreshPublic();
                    flash('تم حفظ وإنشاء حساب العضو في قاعدة البيانات السحابية بنجاح.');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'تعذر إنشاء حساب العضو.');
                  } finally {
                    setSavingUser(false);
                  }
                }}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
              >
                <p className="font-bold text-slate-800">إضافة عضو جديد</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="الاسم الكامل للعضو"
                    value={teacherForm.fullName}
                    onChange={(e) => setTeacherForm({ ...teacherForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                  <select
                    aria-label="التخصص"
                    value={teacherForm.specialty}
                    onChange={(e) => setTeacherForm({ ...teacherForm, specialty: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-800 font-semibold"
                  >
                    {MEMBER_SPECIALTY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="اسم المستخدم (بالإنجليزية)"
                    value={teacherForm.username}
                    onChange={(e) => setTeacherForm({ ...teacherForm, username: e.target.value })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="كلمة المرور (6+ أحرف)"
                    value={teacherForm.password}
                    onChange={(e) => setTeacherForm({ ...teacherForm, password: e.target.value })}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={teacherForm.canEditContent}
                    onChange={(e) => setTeacherForm({ ...teacherForm, canEditContent: e.target.checked })}
                  />
                  <span>منح صلاحية تعديل القصص والأسئلة</span>
                </label>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ وإنشاء حساب العضو</span>
                </button>
              </form>

              {editingTeacher && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError('');
                    try {
                      await apiFetch(`/api/admin/teachers/${editingTeacher.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({
                          username: editingTeacher.username,
                          fullName: editingTeacher.fullName,
                          specialty: editingTeacher.specialty,
                          password: editingTeacher.newPassword.trim() || undefined,
                          assignedGrades: editingTeacher.assignedGrades,
                          assignedSections: editingTeacher.assignedSections,
                          canEditContent: editingTeacher.canEditContent,
                          isActive: editingTeacher.isActive,
                        }),
                      });
                      setEditingTeacher(null);
                      await loadOverview(true);
                      onRefreshPublic();
                      flash('تم تحديث بيانات العضو وكلمة المرور وحفظها بنجاح.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر تحديث بيانات العضو.');
                    }
                  }}
                  className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-900">تعديل بيانات العضو وكلمة المرور</p>
                    <button
                      type="button"
                      onClick={() => setEditingTeacher(null)}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={editingTeacher.fullName}
                      onChange={(e) => setEditingTeacher({ ...editingTeacher, fullName: e.target.value })}
                      placeholder="الاسم الكامل للعضو"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <select
                      aria-label="التخصص"
                      value={editingTeacher.specialty}
                      onChange={(e) => setEditingTeacher({ ...editingTeacher, specialty: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-800 font-semibold"
                    >
                      {!MEMBER_SPECIALTY_OPTIONS.includes(editingTeacher.specialty as (typeof MEMBER_SPECIALTY_OPTIONS)[number]) &&
                        editingTeacher.specialty && (
                          <option value={editingTeacher.specialty}>{editingTeacher.specialty}</option>
                        )}
                      {MEMBER_SPECIALTY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={editingTeacher.username}
                      onChange={(e) => setEditingTeacher({ ...editingTeacher, username: e.target.value })}
                      placeholder="اسم المستخدم"
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <input
                      type="password"
                      value={editingTeacher.newPassword}
                      onChange={(e) => setEditingTeacher({ ...editingTeacher, newPassword: e.target.value })}
                      placeholder="كلمة مرور جديدة (اتركها فارغة للإبقاء)"
                      className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingTeacher.canEditContent}
                        onChange={(e) => setEditingTeacher({ ...editingTeacher, canEditContent: e.target.checked })}
                      />
                      <span>تعديل القصص والأسئلة</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingTeacher.isActive}
                        onChange={(e) => setEditingTeacher({ ...editingTeacher, isActive: e.target.checked })}
                      />
                      <span>الحساب مفعّل</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ تعديلات العضو</span>
                  </button>
                </form>
              )}

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {teachers.map((t) => (
                  <div key={t.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-slate-900">
                          {t.full_name} {!t.is_active && <span className="text-red-600">(معطّل)</span>}
                        </p>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-semibold text-[11px]">
                          {t.specialty || 'معلم'}
                        </span>
                      </div>
                      <p className="text-slate-500 mt-0.5">
                        اسم المستخدم: {t.username} · {t.can_edit_content ? 'يعدل المحتوى' : 'متابعة وتقييم فقط'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingTeacher({
                            id: t.id,
                            username: t.username,
                            fullName: t.full_name,
                            specialty: t.specialty || 'معلم',
                            newPassword: '',
                            assignedGrades: t.assigned_grades || [],
                            assignedSections: t.assigned_sections || [],
                            canEditContent: t.can_edit_content,
                            isActive: t.is_active,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/teachers/${t.id}`, { method: 'DELETE' });
                          await loadOverview(true);
                          onRefreshPublic();
                        }}
                        className="p-1 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: BADGES, POINTS & BACKUP */}
      {tab === 'badges_backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
            <h2 className="font-display font-bold text-lg text-slate-900">إدارة الأوسمة والتحفيز</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/badges', { method: 'POST', body: JSON.stringify(badgeForm) });
                setBadgeForm({
                  title: '',
                  description: '',
                  icon: 'award',
                  color: '#B45309',
                  criteria_type: 'stories_completed',
                  criteria_value: 1,
                  points_reward: 30,
                  is_active: true,
                });
                await loadOverview(true);
                onRefreshPublic();
                flash('تمت إضافة الوسام.');
              }}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
            >
              <input
                type="text"
                required
                placeholder="اسم الوسام"
                value={badgeForm.title || ''}
                onChange={(e) => setBadgeForm({ ...badgeForm, title: e.target.value })}
                className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg bg-white"
              />
              <select
                value={badgeForm.criteria_type}
                onChange={(e) => setBadgeForm({ ...badgeForm, criteria_type: e.target.value })}
                className="px-2 py-2 border border-slate-200 rounded-lg bg-white"
              >
                <option value="stories_completed">عدد القصص المكتملة</option>
                <option value="summaries_submitted">عدد الملخصات</option>
                <option value="vocab_count">عدد المفردات</option>
                <option value="passport_completed">جوازات مكتملة</option>
                <option value="high_summary_score">درجة تلخيص عالية</option>
              </select>
              <input
                type="number"
                min={1}
                placeholder="الهدف"
                value={badgeForm.criteria_value || 1}
                onChange={(e) => setBadgeForm({ ...badgeForm, criteria_value: Number(e.target.value) })}
                className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
              />
              <input
                type="text"
                placeholder="الوصف"
                value={badgeForm.description || ''}
                onChange={(e) => setBadgeForm({ ...badgeForm, description: e.target.value })}
                className="col-span-2 sm:col-span-3 px-3 py-2 border border-slate-200 rounded-lg bg-white"
              />
              <button type="submit" className="px-4 py-2 bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer">
                إضافة وسام
              </button>
            </form>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {badges.map((b) => (
                <div key={b.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">{b.title}</p>
                    <p className="text-slate-500">
                      {b.description} · المكافأة: {b.points_reward} نقطة
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/admin/badges/${b.id}`, { method: 'DELETE' });
                      await loadOverview(true);
                      onRefreshPublic();
                    }}
                    className="p-1 text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-xs">
              <h2 className="font-display font-bold text-base text-slate-900">نظام النقاط والإنجاز</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">نقاط إتمام القراءة</label>
                  <input
                    type="number"
                    value={settings.points_config.readingComplete}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        points_config: { ...settings.points_config, readingComplete: Number(e.target.value) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">نقاط الإجابة الصحيحة</label>
                  <input
                    type="number"
                    value={settings.points_config.correctAnswer}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        points_config: { ...settings.points_config, correctAnswer: Number(e.target.value) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">نقاط تسليم التلخيص</label>
                  <input
                    type="number"
                    value={settings.points_config.summarySubmit}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        points_config: { ...settings.points_config, summarySubmit: Number(e.target.value) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">نقاط إكمال الجواز</label>
                  <input
                    type="number"
                    value={settings.points_config.passportComplete}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        points_config: { ...settings.points_config, passportComplete: Number(e.target.value) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSettings()}
                className="px-4 py-2 bg-emerald-800 text-white font-semibold rounded-xl cursor-pointer"
              >
                حفظ إعدادات النقاط
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-xs">
              <h2 className="font-display font-bold text-base text-slate-900">النسخ الاحتياطي للبيانات</h2>
              <p className="text-slate-600 leading-relaxed">
                صدّر نسخة احتياطية كاملة بصيغة JSON تشمل الإعدادات والصفوف والجوازات والقصص والأسئلة وإنجازات الطلبة.
              </p>
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white font-semibold rounded-xl cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل نسخة احتياطية كاملة (JSON)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: EXTERNAL INTEGRATIONS (CLOUD SQL + GOOGLE APPS SCRIPT + GITHUB) */}
      {tab === 'integrations' && (
        <div className="space-y-6 text-xs">
          {/* Cloud SQL Status Banner */}
          <div className="bg-emerald-950 text-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-800/90 text-amber-300 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base">
                  قاعدة البيانات السحابية الشاملة (Cloud SQL) والمزامنة المباشرة مفعّلة
                </h2>
                <p className="text-emerald-100/90 mt-1 leading-relaxed">
                  كل إضافة أو تعديل أو نقل أو حذف في الصفوف والجوازات والقصص والأسئلة والطلبة والمعلمين والتلخيصات يُحفظ مباشرة في قاعدة البيانات السحابية الخارجية، ويُزامَن تلقائيًا وفوريًا مع Google Apps Script و GitHub بمجرد ربطهما أدناه.
                </p>
                {integrations.last_sync_event && (
                  <p className="text-[11px] text-emerald-200/90 mt-1 font-mono-num">
                    آخر حدث مزامنة تلقائي: {integrations.last_sync_event}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadIntegrations()}
              disabled={integrationsLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl font-semibold shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${integrationsLoading ? 'animate-spin' : ''}`} />
              <span>تحديث الحالة</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Google Apps Script & Google Sheets */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      الربط مع Google Apps Script وجداول Google Sheets
                    </h3>
                    <p className="text-slate-500">
                      مزامنة ثنائية الاتجاه: إرسال بيانات المنصة والملخصات إلى Google Sheets أو استيراد الطلاب والمعلمين منه.
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-semibold shrink-0 ${
                    integrations.google_spreadsheet_id || integrations.gas_webapp_url
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {integrations.google_spreadsheet_id || integrations.gas_webapp_url ? 'مربوط' : 'غير مربوط'}
                </span>
              </div>

              {/* Direct Google Sheets & Google Drive Connection */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Share2 className="w-4 h-4 text-emerald-800" />
                      <span>أولاً: الربط المباشر مع Google Sheets و Google Drive</span>
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      سجّل الدخول بحساب Google لإنشاء جدول بيانات منظم تلقائياً أو ربط جدول قائم من Google Drive والمزامنة في الاتجاهين.
                    </p>
                  </div>

                  {!googleTokenReady ? (
                    <button
                      type="button"
                      disabled={googleSigningIn}
                      onClick={async () => {
                        setGoogleSigningIn(true);
                        setError('');
                        try {
                          const { user, accessToken } = await googleWorkspaceSignIn();
                          setGoogleUserEmail(user.email || user.displayName || 'حساب Google');
                          setGoogleTokenReady(true);
                          await refreshDriveAndSheetMetadata(integrations.google_spreadsheet_id, accessToken);
                          flash(`تم تسجيل الدخول بحساب Google بنجاح (${user.email || user.displayName}).`);
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : 'تعذر تسجيل الدخول بحساب Google. تأكد من السماح للنوافذ المنبثقة ثم حاول مجدداً.'
                          );
                        } finally {
                          setGoogleSigningIn(false);
                        }
                      }}
                      className="inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-white hover:bg-slate-50 border border-[#747775] text-[#1f1f1f] font-semibold shadow-xs cursor-pointer disabled:opacity-60 transition"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                      <span>{googleSigningIn ? 'جاري تسجيل الدخول...' : 'Sign in with Google — ربط الحساب'}</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-emerald-900 font-semibold text-[11px]">
                        متصل بحساب: {googleUserEmail}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshDriveAndSheetMetadata()}
                        disabled={driveLoading}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-[11px] cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${driveLoading ? 'animate-spin' : ''}`} />
                        <span>تحديث Drive</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await googleWorkspaceSignOut();
                          setGoogleUserEmail('');
                          setGoogleTokenReady(false);
                          setDriveSpreadsheets([]);
                          setSheetMetadata(null);
                          flash('تم تسجيل الخروج من جلسة Google.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-red-200 hover:bg-red-50 text-red-800 font-semibold text-[11px] cursor-pointer"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>فصل الجلسة</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Linked Spreadsheet Summary */}
                {integrations.google_spreadsheet_id && (
                  <div className="p-3.5 rounded-xl bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-900">
                        الجدول المربوط: {integrations.google_spreadsheet_title || sheetMetadata?.title || 'جدول Google Sheets'}
                      </p>
                      <p dir="ltr" className="text-[11px] text-slate-500 font-mono-num text-right">
                        ID: {integrations.google_spreadsheet_id}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {integrations.google_spreadsheet_url && (
                        <a
                          href={integrations.google_spreadsheet_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-[11px]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح الجدول في Google Sheets</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSheetsConfirmDialog({
                            title: 'تأكيد إلغاء ربط جدول Google Sheets',
                            description: 'سيتم فك ارتباط الجدول الحالي من إعدادات المنصة فقط دون حذف الملف من Google Drive الخاص بك.',
                            bullets: [
                              `الجدول: ${integrations.google_spreadsheet_title || integrations.google_spreadsheet_id}`,
                              'يمكنك إعادة ربط نفس الجدول أو جدول آخر في أي وقت.',
                            ],
                            confirmLabel: 'تأكيد فك الارتباط',
                            variant: 'danger',
                            onConfirm: async () => {
                              await apiFetch('/api/admin/integrations', {
                                method: 'PUT',
                                body: JSON.stringify({
                                  gas_webapp_url: integrations.gas_webapp_url,
                                  gas_auto_sync: integrations.gas_auto_sync,
                                  github_repo: integrations.github_repo,
                                  github_branch: integrations.github_branch,
                                  github_backup_path: integrations.github_backup_path,
                                  github_auto_sync: integrations.github_auto_sync,
                                  google_spreadsheet_id: '',
                                  google_spreadsheet_title: '',
                                  google_spreadsheet_url: '',
                                }),
                              });
                              setSheetMetadata(null);
                              setSelectedImportSheetTab('');
                              await loadIntegrations();
                              flash('تم فك ارتباط جدول Google Sheets من المنصة.');
                            },
                          });
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 font-semibold text-[11px] cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        <span>إلغاء ربط الجدول</span>
                      </button>
                    </div>
                  </div>
                )}

                {googleTokenReady && (
                  <div className="space-y-3 pt-1">
                    {/* Create New or Pick Existing Spreadsheet */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                        <p className="font-bold text-slate-800">إنشاء جدول بيانات جديد من الصفر</p>
                        <p className="text-[11px] text-slate-500">
                          ينشئ ملف Google Sheets جديداً داخل Google Drive بـ 11 ورقة عربية منظمة ويرسِل بيانات المنصة إليه.
                        </p>
                        <button
                          type="button"
                          disabled={sheetsSyncing}
                          onClick={() => {
                            const token = getGoogleAccessToken();
                            if (!token) {
                              setError('يرجى تسجيل الدخول بحساب Google أولاً.');
                              return;
                            }
                            setSheetsConfirmDialog({
                              title: 'تأكيد إنشاء جدول Google Sheets جديد',
                              description: 'سيتم إنشاء ملف Google Sheets جديد في حسابك على Google Drive وربطه بالمنصة وتعبئته بجميع البيانات الحالية.',
                              bullets: [
                                'سيتم إنشاء 11 ورقة: الطلبة، المعلمون، الصفوف، الجوازات، القصص، الأسئلة، الملخصات، المفردات، الشهادات، الأوسمة، سجل_المزامنة.',
                                'سيتم تصدير جميع البيانات الحالية مباشرة بعد الإنشاء.',
                              ],
                              confirmLabel: 'إنشاء ومزامنة الجدول الجديد',
                              onConfirm: async () => {
                                const currentToken = getGoogleAccessToken();
                                if (!currentToken) throw new GoogleWorkspaceAuthExpiredError();
                                setSheetsSyncing(true);
                                try {
                                  const created = await createPlatformSpreadsheet(
                                    currentToken,
                                    `منصة مداد MIDAD - بيانات تحدي القراءة (${new Date().toLocaleDateString('ar-AE')})`
                                  );
                                  const snapshot = await apiFetch<PlatformExportSnapshot>('/api/admin/integrations/snapshot');
                                  const synced = await syncSnapshotToSpreadsheet(currentToken, created.spreadsheetId, snapshot);
                                  await apiFetch('/api/admin/integrations', {
                                    method: 'PUT',
                                    body: JSON.stringify({
                                      gas_webapp_url: integrations.gas_webapp_url,
                                      gas_auto_sync: integrations.gas_auto_sync,
                                      github_repo: integrations.github_repo,
                                      github_branch: integrations.github_branch,
                                      github_backup_path: integrations.github_backup_path,
                                      github_auto_sync: integrations.github_auto_sync,
                                      google_spreadsheet_id: created.spreadsheetId,
                                      google_spreadsheet_title: synced.metadata.title,
                                      google_spreadsheet_url: synced.metadata.spreadsheetUrl,
                                    }),
                                  });
                                  await apiFetch('/api/admin/integrations/sheets/mark-synced', {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      spreadsheetId: created.spreadsheetId,
                                      title: synced.metadata.title,
                                      url: synced.metadata.spreadsheetUrl,
                                    }),
                                  });
                                  setSheetMetadata(synced.metadata);
                                  setSelectedImportSheetTab(synced.metadata.sheets.find((s) => s === 'الطلبة') || synced.metadata.sheets[0] || '');
                                  await loadIntegrations();
                                  flash(
                                    `تم إنشاء وربط جدول "${synced.metadata.title}" ومزامنة (${synced.counts.students} طالب، ${synced.counts.stories} قصة، ${synced.counts.summaries} تلخيص).`
                                  );
                                } catch (err) {
                                  handleGoogleWorkspaceError(err, 'تعذر إنشاء جدول Google Sheets الجديد.');
                                  throw err;
                                } finally {
                                  setSheetsSyncing(false);
                                }
                              },
                            });
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>إنشاء جدول Google Sheets جديد وربطه</span>
                        </button>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                        <p className="font-bold text-slate-800">أو اختيار جدول قائم من Google Drive</p>
                        <select
                          value={selectedDriveSheetId}
                          onChange={(e) => setSelectedDriveSheetId(e.target.value)}
                          className="w-full px-2.5 py-2 border border-slate-200 rounded-xl bg-white text-slate-800"
                        >
                          <option value="">
                            {driveLoading
                              ? 'جاري جلب ملفات Google Drive...'
                              : driveSpreadsheets.length > 0
                                ? `اختر جدولاً من Google Drive (${driveSpreadsheets.length})`
                                : 'لا توجد جداول أو اضغط تحديث Drive'}
                          </option>
                          {driveSpreadsheets.map((file) => (
                            <option key={file.id} value={file.id}>
                              {file.name}
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            dir="ltr"
                            value={manualSheetInput}
                            onChange={(e) => setManualSheetInput(e.target.value)}
                            placeholder="أو الصق رابط/معرف Google Sheets"
                            className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-200 rounded-xl bg-white text-left font-mono-num text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const token = getGoogleAccessToken();
                              if (!token) {
                                setError('يرجى تسجيل الدخول بحساب Google أولاً.');
                                return;
                              }
                              const resolvedId = extractSpreadsheetId(manualSheetInput) || selectedDriveSheetId.trim();
                              if (!resolvedId) {
                                setError('يرجى اختيار جدول من القائمة أو لصق رابط/معرف Google Sheets صحيح.');
                                return;
                              }
                              try {
                                const meta = await getSpreadsheetMetadata(token, resolvedId);
                                setSheetsConfirmDialog({
                                  title: 'تأكيد ربط جدول Google Sheets قائم',
                                  description: 'سيتم اعتماد هذا الجدول في إعدادات المنصة للمزامنة الثنائية مع قاعدة البيانات.',
                                  bullets: [
                                    `اسم الجدول: ${meta.title}`,
                                    `الأوراق المتاحة حالياً (${meta.sheets.length}): ${meta.sheets.slice(0, 6).join('، ')}${meta.sheets.length > 6 ? '...' : ''}`,
                                  ],
                                  confirmLabel: 'ربط هذا الجدول',
                                  onConfirm: async () => {
                                    await apiFetch('/api/admin/integrations', {
                                      method: 'PUT',
                                      body: JSON.stringify({
                                        gas_webapp_url: integrations.gas_webapp_url,
                                        gas_auto_sync: integrations.gas_auto_sync,
                                        github_repo: integrations.github_repo,
                                        github_branch: integrations.github_branch,
                                        github_backup_path: integrations.github_backup_path,
                                        github_auto_sync: integrations.github_auto_sync,
                                        google_spreadsheet_id: meta.spreadsheetId,
                                        google_spreadsheet_title: meta.title,
                                        google_spreadsheet_url: meta.spreadsheetUrl,
                                      }),
                                    });
                                    setSheetMetadata(meta);
                                    setSelectedImportSheetTab(meta.sheets.find((s) => s === 'الطلبة') || meta.sheets[0] || '');
                                    setManualSheetInput('');
                                    await loadIntegrations();
                                    flash(`تم ربط الجدول "${meta.title}" بنجاح.`);
                                  },
                                });
                              } catch (err) {
                                handleGoogleWorkspaceError(err, 'تعذر الوصول إلى جدول Google Sheets المحدد.');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold shrink-0 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>ربط</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Two-Way Sync Actions once Linked */}
                    {integrations.google_spreadsheet_id && (
                      <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold text-slate-900">عمليات المزامنة ثنائية الاتجاه</p>
                          <button
                            type="button"
                            disabled={sheetsSyncing}
                            onClick={() => {
                              const token = getGoogleAccessToken();
                              if (!token) {
                                setError('يرجى تسجيل الدخول بحساب Google أولاً.');
                                return;
                              }
                              setSheetsConfirmDialog({
                                title: 'تأكيد إرسال ومزامنة البيانات إلى Google Sheets',
                                description: `سيتم تحديث بيانات المنصة الحالية في الجدول "${integrations.google_spreadsheet_title || sheetMetadata?.title || integrations.google_spreadsheet_id}" واستبدال محتوى الأوراق المخصصة لضمان تطابقها مع قاعدة البيانات.`,
                                bullets: [
                                  'الأوراق التي سيتم تحديثها: الطلبة، المعلمون، الصفوف، الجوازات، القصص، الأسئلة، الملخصات، المفردات، الشهادات، الأوسمة.',
                                  'سيتم إضافة سطر توثيق جديد في ورقة «سجل_المزامنة».',
                                ],
                                confirmLabel: 'تأكيد المزامنة إلى Google Sheets',
                                onConfirm: async () => {
                                  const currentToken = getGoogleAccessToken();
                                  if (!currentToken) throw new GoogleWorkspaceAuthExpiredError();
                                  setSheetsSyncing(true);
                                  try {
                                    const snapshot = await apiFetch<PlatformExportSnapshot>('/api/admin/integrations/snapshot');
                                    const res = await syncSnapshotToSpreadsheet(
                                      currentToken,
                                      integrations.google_spreadsheet_id,
                                      snapshot
                                    );
                                    await apiFetch('/api/admin/integrations/sheets/mark-synced', {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        spreadsheetId: res.metadata.spreadsheetId,
                                        title: res.metadata.title,
                                        url: res.metadata.spreadsheetUrl,
                                      }),
                                    });
                                    setSheetMetadata(res.metadata);
                                    await loadIntegrations();
                                    flash(
                                      `تمت المزامنة المباشرة إلى Google Sheets (${res.counts.students} طالب، ${res.counts.teachers} معلم، ${res.counts.stories} قصة، ${res.counts.summaries} تلخيص).`
                                    );
                                  } catch (err) {
                                    handleGoogleWorkspaceError(err, 'تعذر مزامنة البيانات إلى Google Sheets.');
                                    throw err;
                                  } finally {
                                    setSheetsSyncing(false);
                                  }
                                },
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{sheetsSyncing ? 'جاري التصدير والمزامنة...' : 'إرسال البيانات والملخصات إلى Google Sheets'}</span>
                          </button>
                        </div>

                        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                          <div className="md:col-span-4">
                            <label className="block font-semibold text-slate-700 mb-1 text-[11px]">
                              ورقة الاستيراد من Google Sheets
                            </label>
                            <select
                              value={selectedImportSheetTab}
                              onChange={(e) => setSelectedImportSheetTab(e.target.value)}
                              className="w-full px-2.5 py-2 border border-slate-200 rounded-xl bg-white text-slate-800"
                            >
                              {(sheetMetadata?.sheets || []).length === 0 ? (
                                <option value="">لا توجد أوراق محملة</option>
                              ) : (
                                (sheetMetadata?.sheets || []).map((tabName) => (
                                  <option key={tabName} value={tabName}>
                                    {tabName}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>

                          <div className="md:col-span-4">
                            <label className="block font-semibold text-slate-700 mb-1 text-[11px]">
                              الصف الافتراضي للطلبة المستوردين
                            </label>
                            <select
                              value={importTargetGradeId}
                              onChange={(e) => setImportTargetGradeId(Number(e.target.value))}
                              className="w-full px-2.5 py-2 border border-slate-200 rounded-xl bg-white text-slate-800"
                            >
                              {grades.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="md:col-span-4 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={sheetsImporting || !selectedImportSheetTab}
                              onClick={async () => {
                                const token = getGoogleAccessToken();
                                if (!token) {
                                  setError('يرجى تسجيل الدخول بحساب Google أولاً.');
                                  return;
                                }
                                if (!selectedImportSheetTab) return;
                                setSheetsImporting(true);
                                setError('');
                                try {
                                  const { headers, rows } = await readSheetRows(
                                    token,
                                    integrations.google_spreadsheet_id,
                                    selectedImportSheetTab
                                  );
                                  const parsed = parseStudentsFromSheet(headers, rows).map((item) => ({
                                    ...item,
                                    track: item.track === 'همم' || item.track === 'hemam' ? 'hemam' : 'general',
                                  }));
                                  if (parsed.length === 0) {
                                    setError(
                                      `لم يتم العثور على صفوف طلبة صالحة في ورقة "${selectedImportSheetTab}". تأكد من وجود عمودي «الاسم الكامل» و«رقم الطالب» (4 أرقام فأكثر).`
                                    );
                                    return;
                                  }
                                  const targetGradeName = grades.find((g) => g.id === importTargetGradeId)?.name || 'الافتراضي';
                                  setSheetsConfirmDialog({
                                    title: 'تأكيد استيراد الطلبة من Google Sheets',
                                    description: `تمت قراءة ${parsed.length} طالب صالح من ورقة "${selectedImportSheetTab}" لإضافتهم إلى قاعدة البيانات السحابية.`,
                                    bullets: [
                                      `عدد الطلبة الجاهزين للاستيراد: ${parsed.length}`,
                                      `الصف الافتراضي عند غياب عمود «الصف»: ${targetGradeName}`,
                                      'سيتم تخطي الطلبة المسجلين مسبقاً تلقائياً دون تكرار.',
                                    ],
                                    confirmLabel: `تأكيد استيراد ${parsed.length} طالب`,
                                    onConfirm: async () => {
                                      const res = await apiFetch<{ ok: boolean; added: number; skipped: number }>(
                                        '/api/admin/integrations/sheets/import',
                                        {
                                          method: 'POST',
                                          body: JSON.stringify({
                                            type: 'students',
                                            gradeId: importTargetGradeId,
                                            rows: parsed,
                                          }),
                                        }
                                      );
                                      await loadOverview(true);
                                      flash(`تم استيراد ${res.added} طالب من Google Sheets (وتم تخطي ${res.skipped} سجل موجود/مكرر).`);
                                    },
                                  });
                                } catch (err) {
                                  handleGoogleWorkspaceError(err, 'تعذر قراءة بيانات الطلبة من Google Sheets.');
                                } finally {
                                  setSheetsImporting(false);
                                }
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>استيراد الطلاب</span>
                            </button>

                            <button
                              type="button"
                              disabled={sheetsImporting || !selectedImportSheetTab}
                              onClick={async () => {
                                const token = getGoogleAccessToken();
                                if (!token) {
                                  setError('يرجى تسجيل الدخول بحساب Google أولاً.');
                                  return;
                                }
                                if (!selectedImportSheetTab) return;
                                setSheetsImporting(true);
                                setError('');
                                try {
                                  const { headers, rows } = await readSheetRows(
                                    token,
                                    integrations.google_spreadsheet_id,
                                    selectedImportSheetTab
                                  );
                                  const parsed = parseTeachersFromSheet(headers, rows);
                                  if (parsed.length === 0) {
                                    setError(
                                      `لم يتم العثور على صفوف معلمين صالحة في ورقة "${selectedImportSheetTab}". يجب توفر الأعمدة: «الاسم الكامل»، «اسم المستخدم»، و«كلمة المرور» (6 أحرف فأكثر).`
                                    );
                                    return;
                                  }
                                  setSheetsConfirmDialog({
                                    title: 'تأكيد استيراد المعلمين من Google Sheets',
                                    description: `تمت قراءة ${parsed.length} معلم صالح من ورقة "${selectedImportSheetTab}" لإضافتهم إلى المنصة.`,
                                    bullets: [
                                      `عدد المعلمين الجاهزين للاستيراد: ${parsed.length}`,
                                      'سيتم تخطي أسماء المستخدمين المسجلة مسبقاً دون تعديلها.',
                                    ],
                                    confirmLabel: `تأكيد استيراد ${parsed.length} معلم`,
                                    onConfirm: async () => {
                                      const res = await apiFetch<{ ok: boolean; added: number; skipped: number }>(
                                        '/api/admin/integrations/sheets/import',
                                        {
                                          method: 'POST',
                                          body: JSON.stringify({
                                            type: 'teachers',
                                            rows: parsed,
                                          }),
                                        }
                                      );
                                      await loadOverview(true);
                                      flash(`تم استيراد ${res.added} معلم من Google Sheets (وتم تخطي ${res.skipped} سجل مكرر).`);
                                    },
                                  });
                                } catch (err) {
                                  handleGoogleWorkspaceError(err, 'تعذر قراءة بيانات المعلمين من Google Sheets.');
                                } finally {
                                  setSheetsImporting(false);
                                }
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>استيراد المعلمين</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1 border-t border-slate-100">
                <p className="font-bold text-slate-800 mb-2">
                  ثانياً: المزامنة الخلفية التلقائية عبر Google Apps Script (Web App URL)
                </p>
                <label className="block font-semibold text-slate-700 mb-1">
                  رابط تطبيق الويب من Google Apps Script (Web App URL)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={integrations.gas_webapp_url}
                  onChange={(e) => setIntegrations({ ...integrations, gas_webapp_url: e.target.value })}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-left font-mono-num"
                />
              </div>

              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={integrations.gas_auto_sync}
                  onChange={(e) => setIntegrations({ ...integrations, gas_auto_sync: e.target.checked })}
                />
                <span>تفعيل المزامنة التلقائية المباشرة عند أي إضافة أو تعديل أو نقل أو حذف في المنصة</span>
              </label>

              {integrations.gas_last_synced_at && (
                <p className="text-[11px] text-slate-600 font-mono-num">
                  آخر مزامنة ناجحة مع Google Sheets / Apps Script: {new Date(integrations.gas_last_synced_at).toLocaleString('ar-AE')}
                </p>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-800">
                      رمز الأمان للمزامنة الواردة (X-GAS-Secret)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      الحالة: {integrations.has_gas_secret ? 'مفعّل ومحفوظ مشفرًا' : 'لم يتم توليده بعد'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={integrationsSaving}
                    onClick={async () => {
                      setIntegrationsSaving(true);
                      setError('');
                      try {
                        const res = await apiFetch<{ ok: boolean; generatedSecret?: string }>('/api/admin/integrations', {
                          method: 'PUT',
                          body: JSON.stringify({
                            gas_webapp_url: integrations.gas_webapp_url,
                            gas_auto_sync: integrations.gas_auto_sync,
                            github_repo: integrations.github_repo,
                            github_branch: integrations.github_branch,
                            github_backup_path: integrations.github_backup_path,
                            github_auto_sync: integrations.github_auto_sync,
                            regenerate_gas_secret: true,
                          }),
                        });
                        if (res.generatedSecret) {
                          setGeneratedGasSecret(res.generatedSecret);
                        }
                        await loadIntegrations();
                        flash('تم توليد رمز المزامنة الآمن وحفظه. انسخه الآن لوضعه في Google Apps Script.');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'تعذر توليد رمز المزامنة.');
                      } finally {
                        setIntegrationsSaving(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>توليد / تجديد رمز المزامنة</span>
                  </button>
                </div>

                {generatedGasSecret && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5">
                    <p className="font-bold text-amber-950">
                      انسخ الرمز السري الآن (يظهر مرة واحدة فقط لاستخدامه في Script Properties باسم GAS_SYNC_SECRET):
                    </p>
                    <div className="flex items-center gap-2">
                      <code dir="ltr" className="flex-1 p-2 rounded-lg bg-white border border-amber-200 font-mono-num text-slate-900 select-all">
                        {generatedGasSecret}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(generatedGasSecret).catch(() => {});
                          flash('تم نسخ رمز المزامنة إلى الحافظة.');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-2 bg-amber-900 text-white font-semibold rounded-lg cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={integrationsSaving}
                  onClick={async () => {
                    setIntegrationsSaving(true);
                    setError('');
                    try {
                      await apiFetch('/api/admin/integrations', {
                        method: 'PUT',
                        body: JSON.stringify({
                          gas_webapp_url: integrations.gas_webapp_url,
                          gas_auto_sync: integrations.gas_auto_sync,
                          github_repo: integrations.github_repo,
                          github_branch: integrations.github_branch,
                          github_backup_path: integrations.github_backup_path,
                          github_auto_sync: integrations.github_auto_sync,
                        }),
                      });
                      await loadIntegrations();
                      flash('تم حفظ إعدادات Google Apps Script وتشغيل المزامنة المباشرة بنجاح.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات Google Apps Script.');
                    } finally {
                      setIntegrationsSaving(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ إعدادات Google Apps Script</span>
                </button>

                <button
                  type="button"
                  disabled={gasPushing || !integrations.gas_webapp_url}
                  onClick={async () => {
                    setGasPushing(true);
                    setError('');
                    try {
                      const res = await apiFetch<{
                        ok: boolean;
                        studentsCount: number;
                        teachersCount: number;
                        storiesCount?: number;
                        summariesCount: number;
                      }>('/api/admin/integrations/gas/push', { method: 'POST' });
                      await loadIntegrations();
                      flash(
                        `تمت المزامنة الكاملة إلى Google Sheets (${res.studentsCount} طالب، ${res.teachersCount} معلم، ${res.storiesCount ?? 0} قصة، ${res.summariesCount} تلخيص).`
                      );
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر المزامنة مع Google Apps Script.');
                    } finally {
                      setGasPushing(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${gasPushing ? 'animate-spin' : ''}`} />
                  <span>{gasPushing ? 'جاري المزامنة...' : 'مزامنة البيانات الآن إلى Google Sheets'}</span>
                </button>
              </div>

              {/* Code.gs Template */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">كود Google Apps Script الجاهز (Code.gs)</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!integrations.gas_script_template) return;
                        navigator.clipboard?.writeText(integrations.gas_script_template).catch(() => {});
                        flash('تم نسخ كود Google Apps Script إلى الحافظة.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg font-semibold text-slate-800 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>نسخ الكود</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!integrations.gas_script_template) return;
                        const blob = new Blob([integrations.gas_script_template], { type: 'text/plain;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'Code.gs';
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-lg font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>تنزيل Code.gs</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  dir="ltr"
                  rows={8}
                  value={integrations.gas_script_template}
                  className="w-full p-3 border border-slate-200 rounded-xl bg-slate-50 font-mono-num text-[11px] text-left leading-relaxed"
                />
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  افتح Google Sheets ← الإضافات (Extensions) ← Apps Script ← الصق الكود أعلاه، ثم انشره كـ <strong>Web App</strong> بصلاحية <strong>Anyone</strong>، وضع الرابط الناتج في الحقل أعلاه.
                </p>
              </div>
            </div>

            {/* GitHub Integration */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <GitBranch className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      الربط والنسخ السحابي مع GitHub
                    </h3>
                    <p className="text-slate-500">
                      تصدير لقطة كاملة محدثة من بيانات المنصة والملخصات إلى مستودع GitHub مباشرة من الخادم.
                    </p>
                  </div>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center gap-2 ${
                  integrations.has_github_token
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                {integrations.has_github_token ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="font-semibold">رمز الوصول الآمن GITHUB_TOKEN مفعّل في متغيرات البيئة على الخادم.</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="leading-relaxed">
                      يرجى إضافة متغير البيئة <strong>GITHUB_TOKEN</strong> في إعدادات Secrets الخاصة بالمنصة لتفعيل الرفع التلقائي إلى GitHub بأمان.
                    </span>
                  </>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  اسم مستودع GitHub (owner/repository)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={integrations.github_repo}
                  onChange={(e) => setIntegrations({ ...integrations, github_repo: e.target.value })}
                  placeholder="school-org/midad-reading-data"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-left font-mono-num"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">الفرع (Branch)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={integrations.github_branch}
                    onChange={(e) => setIntegrations({ ...integrations, github_branch: e.target.value })}
                    placeholder="main"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-left font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">مسار الملف داخل المستودع</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={integrations.github_backup_path}
                    onChange={(e) => setIntegrations({ ...integrations, github_backup_path: e.target.value })}
                    placeholder="backups/platform-data.json"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-left font-mono-num"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={integrations.github_auto_sync}
                  onChange={(e) => setIntegrations({ ...integrations, github_auto_sync: e.target.checked })}
                />
                <span>تفعيل الرفع التلقائي المباشر إلى GitHub عند أي تعديل أو إضافة أو حذف بالمنصة</span>
              </label>

              {integrations.github_last_synced_at && (
                <p className="text-[11px] text-slate-600 font-mono-num">
                  آخر مزامنة ناجحة مع GitHub: {new Date(integrations.github_last_synced_at).toLocaleString('ar-AE')}
                </p>
              )}

              {githubPushLinks && (githubPushLinks.htmlUrl || githubPushLinks.commitUrl) && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center gap-3 text-[11px]">
                  {githubPushLinks.htmlUrl && (
                    <a
                      href={githubPushLinks.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-emerald-900 hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>عرض الملف في GitHub</span>
                    </a>
                  )}
                  {githubPushLinks.commitUrl && (
                    <a
                      href={githubPushLinks.commitUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-emerald-900 hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>عرض التعديل (Commit)</span>
                    </a>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={integrationsSaving}
                  onClick={async () => {
                    setIntegrationsSaving(true);
                    setError('');
                    try {
                      await apiFetch('/api/admin/integrations', {
                        method: 'PUT',
                        body: JSON.stringify({
                          gas_webapp_url: integrations.gas_webapp_url,
                          gas_auto_sync: integrations.gas_auto_sync,
                          github_repo: integrations.github_repo,
                          github_branch: integrations.github_branch,
                          github_backup_path: integrations.github_backup_path,
                          github_auto_sync: integrations.github_auto_sync,
                        }),
                      });
                      await loadIntegrations();
                      flash('تم حفظ إعدادات GitHub وتفعيل المزامنة المباشرة بنجاح.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات GitHub.');
                    } finally {
                      setIntegrationsSaving(false);
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ إعدادات GitHub</span>
                </button>

                <button
                  type="button"
                  disabled={githubPushing || !integrations.has_github_token || !integrations.github_repo}
                  onClick={async () => {
                    setGithubPushing(true);
                    setError('');
                    try {
                      const res = await apiFetch<{
                        ok: boolean;
                        syncedAt: string;
                        htmlUrl?: string;
                        commitUrl?: string;
                      }>('/api/admin/integrations/github/push', { method: 'POST' });
                      setGithubPushLinks({ htmlUrl: res.htmlUrl, commitUrl: res.commitUrl });
                      await loadIntegrations();
                      flash('تم رفع نسخة البيانات بنجاح إلى مستودع GitHub!');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر رفع النسخة إلى GitHub.');
                    } finally {
                      setGithubPushing(false);
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{githubPushing ? 'جاري الرفع إلى GitHub...' : 'رفع نسخة البيانات الآن إلى GitHub'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {sheetsConfirmDialog && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    sheetsConfirmDialog.variant === 'danger'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h4 className="font-display font-bold text-base text-slate-900">
                  {sheetsConfirmDialog.title}
                </h4>
              </div>
              <button
                type="button"
                disabled={sheetsConfirmBusy}
                onClick={() => setSheetsConfirmDialog(null)}
                aria-label="إغلاق النافذة"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {sheetsConfirmDialog.description}
            </p>

            {sheetsConfirmDialog.bullets.length > 0 && (
              <ul className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700 list-disc list-inside">
                {sheetsConfirmDialog.bullets.map((bullet, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {bullet}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={sheetsConfirmBusy}
                onClick={() => setSheetsConfirmDialog(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={sheetsConfirmBusy}
                onClick={async () => {
                  setSheetsConfirmBusy(true);
                  try {
                    await sheetsConfirmDialog.onConfirm();
                    setSheetsConfirmDialog(null);
                  } catch {
                    // Errors are handled and surfaced via error banner inside onConfirm
                  } finally {
                    setSheetsConfirmBusy(false);
                  }
                }}
                className={`px-4 py-2 rounded-xl text-white font-semibold text-xs cursor-pointer disabled:opacity-50 ${
                  sheetsConfirmDialog.variant === 'danger'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-emerald-800 hover:bg-emerald-900'
                }`}
              >
                {sheetsConfirmBusy ? 'جاري التنفيذ...' : sheetsConfirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {(message || error) && (
        <div
          className={`fixed bottom-5 left-5 z-50 max-w-md flex items-start gap-2.5 p-4 rounded-2xl border shadow-xl text-xs font-semibold ${
            error
              ? 'bg-red-50 border-red-300 text-red-900'
              : 'bg-emerald-900 border-emerald-700 text-white'
          }`}
        >
          <span className="flex-1 leading-relaxed">{error || message}</span>
          <button
            type="button"
            onClick={() => {
              setMessage('');
              setError('');
            }}
            aria-label="إغلاق التنبيه"
            className="p-0.5 rounded-md opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
