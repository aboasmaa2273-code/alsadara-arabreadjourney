import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  Eye,
  PenTool,
  Printer,
  RotateCcw,
  Search,
  Trophy,
  Users,
} from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import type { Grade, Passport, RubricCriterion, Story, StudentSummary } from '../types';

interface TeacherStudentRow {
  id: number;
  full_name: string;
  grade_id: number;
  grade_name: string;
  section: string;
  school_name?: string;
  is_external?: boolean;
  track?: 'general' | 'hemam';
  is_participant?: boolean;
  stars: number;
  points: number;
  last_active_at: string;
  completedStories: number;
  completedPassports: number;
  progressPercent: number;
  quizAccuracy: number;
  totalAttempts: number;
  summariesCount: number;
  pendingSummaries: number;
  avgSummaryScore: number | null;
  vocabCount: number;
  masteredSkills: string[];
  supportSkills: string[];
}

interface TeacherDashboardProps {
  grades: Grade[];
  passports: Passport[];
  classroomSections?: string[];
  onOpenStudentPreview?: () => void;
}

export function TeacherDashboard({
  grades,
  passports,
  classroomSections = ['1', '2', '3', '4', '5', '6', '7'],
  onOpenStudentPreview,
}: TeacherDashboardProps) {
  const sectionsList = classroomSections.length > 0 ? classroomSections : ['1', '2', '3', '4', '5', '6', '7'];
  const [tab, setTab] = useState<'students' | 'summaries' | 'reports'>('students');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Students tab state
  const [students, setStudents] = useState<TeacherStudentRow[]>([]);
  const [filterSchool, setFilterSchool] = useState<'all' | 'sadara' | 'external'>('all');
  const [filterGrade, setFilterGrade] = useState('');
  const [filterSection, setFilterSection] = useState('');
  const [filterParticipant, setFilterParticipant] = useState<'all' | 'participants' | 'non_participants'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [savingParticipantId, setSavingParticipantId] = useState<number | null>(null);
  const [bulkSavingParticipants, setBulkSavingParticipants] = useState(false);
  const [participantNotice, setParticipantNotice] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentDetail, setStudentDetail] = useState<{
    student: TeacherStudentRow;
    storiesProgress: Array<{
      id: number;
      story_title: string;
      passport_title: string;
      status: string;
      read_percent: number;
      questions_score: number;
      questions_total: number;
    }>;
    answers: Array<{
      id: number;
      prompt: string;
      story_title: string;
      skill_tag: string;
      answer_text: string;
      is_correct: number;
      attempts_count: number;
    }>;
    summaries: StudentSummary[];
    vocab: Array<{ id: number; word: string; meaning: string; story_title?: string }>;
    badges: Array<{ id: number; title: string; awarded_at: string }>;
  } | null>(null);

  // Summaries tab state
  const [summaries, setSummaries] = useState<StudentSummary[]>([]);
  const [rubric, setRubric] = useState<RubricCriterion[]>([]);
  const [summaryFilter, setSummaryFilter] = useState<'submitted' | 'evaluated' | 'revision_requested' | 'all'>('submitted');
  const [summarySchoolFilter, setSummarySchoolFilter] = useState<'all' | 'sadara' | 'external'>('all');
  const [activeSummary, setActiveSummary] = useState<StudentSummary | null>(null);
  const [evalScores, setEvalScores] = useState<Record<string, number>>({});
  const [evalStrengths, setEvalStrengths] = useState('');
  const [evalImprovements, setEvalImprovements] = useState('');
  const [evalFeedback, setEvalFeedback] = useState('');
  const [evalSaving, setEvalSaving] = useState(false);

  // Reports tab state
  const [reportSchoolFilter, setReportSchoolFilter] = useState<'all' | 'sadara' | 'external'>('all');
  const [reportGrade, setReportGrade] = useState('');
  const [reportSection, setReportSection] = useState('');
  const [reportParticipantFilter, setReportParticipantFilter] = useState<'all' | 'participants' | 'non_participants'>('all');
  const [reportPassport, setReportPassport] = useState('');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportData, setReportData] = useState<{
    summaryMetrics: {
      studentsCount: number;
      completedStories: number;
      submittedSummaries: number;
      avgSummaryScore: number;
    };
    byPassport: Array<{ id: number; title: string; completed: number; inProgress: number }>;
    byStory: Array<{ id: number; title: string; completed: number; active: number }>;
    bySkill: Array<{ skill: string; total: number; correct: number; rate: number }>;
    studentRows: Array<{
      id: number;
      full_name: string;
      grade_name: string;
      section: string;
      school_name?: string;
      is_external?: boolean;
      is_participant?: boolean;
      points: number;
      completedInFilter: number;
    }>;
  } | null>(null);

  const loadStudents = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filterSchool !== 'all') params.set('schoolFilter', filterSchool);
      if (filterGrade) params.set('gradeId', filterGrade);
      if (filterSection) params.set('section', filterSection);
      if (filterParticipant !== 'all') params.set('participantFilter', filterParticipant);
      if (searchQuery) params.set('search', searchQuery);
      const data = await apiFetch<{ students: TeacherStudentRow[] }>(`/api/teacher/students?${params.toString()}`);
      setStudents(data.students);
      setSelectedStudentIds((prev) => prev.filter((id) => data.students.some((s) => s.id === id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الطلبة.');
    } finally {
      setLoading(false);
    }
  };

  const loadSummaries = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('status', summaryFilter);
      if (summarySchoolFilter !== 'all') params.set('schoolFilter', summarySchoolFilter);
      const data = await apiFetch<{ summaries: StudentSummary[]; rubric: RubricCriterion[] }>(
        `/api/teacher/summaries?${params.toString()}`
      );
      setSummaries(data.summaries);
      setRubric(data.rubric);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الملخصات.');
    } finally {
      setLoading(false);
    }
  };

  const loadReports = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (reportSchoolFilter !== 'all') params.set('schoolFilter', reportSchoolFilter);
      if (reportGrade) params.set('gradeId', reportGrade);
      if (reportSection) params.set('section', reportSection);
      if (reportParticipantFilter !== 'all') params.set('participantFilter', reportParticipantFilter);
      if (reportPassport) params.set('passportId', reportPassport);
      if (reportFrom) params.set('fromDate', reportFrom);
      if (reportTo) params.set('toDate', reportTo);
      const data = await apiFetch<NonNullable<typeof reportData>>(`/api/teacher/reports?${params.toString()}`);
      setReportData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل التقارير.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'students') loadStudents();
    if (tab === 'summaries') loadSummaries();
    if (tab === 'reports') loadReports();
  }, [tab, summaryFilter, summarySchoolFilter, filterSchool, filterGrade, filterSection, filterParticipant, reportSchoolFilter]);

  const toggleStudentParticipant = async (studentId: number, nextParticipant: boolean) => {
    setSavingParticipantId(studentId);
    setError('');
    setParticipantNotice('');
    try {
      await apiFetch(`/api/teacher/students/${studentId}/participant`, {
        method: 'PATCH',
        body: JSON.stringify({ isParticipant: nextParticipant }),
      });
      setStudents((prev) => {
        const updated = prev.map((s) => (s.id === studentId ? { ...s, is_participant: nextParticipant } : s));
        if (filterParticipant === 'participants' && !nextParticipant) {
          return updated.filter((s) => s.id !== studentId);
        }
        if (filterParticipant === 'non_participants' && nextParticipant) {
          return updated.filter((s) => s.id !== studentId);
        }
        return updated;
      });
      setStudentDetail((prev) =>
        prev && prev.student.id === studentId
          ? { ...prev, student: { ...prev.student, is_participant: nextParticipant } }
          : prev
      );
      setParticipantNotice(
        nextParticipant
          ? 'تم اعتماد الطالب ضمن المشاركين في مسابقة تحدي القراءة.'
          : 'تمت إزالة الطالب من قائمة المشاركين في المسابقة.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المشاركة في المسابقة.');
    } finally {
      setSavingParticipantId(null);
    }
  };

  const handleBulkParticipants = async (nextParticipant: boolean, explicitIds?: number[]) => {
    const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedStudentIds;
    if (targetIds.length === 0) return;
    setBulkSavingParticipants(true);
    setError('');
    setParticipantNotice('');
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/teacher/students/participants/bulk', {
        method: 'POST',
        body: JSON.stringify({ studentIds: targetIds, isParticipant: nextParticipant }),
      });
      setSelectedStudentIds([]);
      await loadStudents();
      setParticipantNotice(
        nextParticipant
          ? `تم اعتماد ${res.updatedCount} طالب ضمن المشاركين في مسابقة تحدي القراءة.`
          : `تم إلغاء مشاركة ${res.updatedCount} طالب في المسابقة.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث قائمة المشاركين.');
    } finally {
      setBulkSavingParticipants(false);
    }
  };

  const openStudentDetail = async (studentId: number) => {
    setSelectedStudentId(studentId);
    const data = await apiFetch<NonNullable<typeof studentDetail>>(`/api/teacher/students/${studentId}`);
    setStudentDetail(data);
  };

  const openSummaryEvaluation = (sm: StudentSummary) => {
    setActiveSummary(sm);
    const initScores: Record<string, number> = {};
    for (const r of rubric) {
      initScores[r.id] = sm.teacher_scores?.[r.id] ?? Math.ceil(r.maxScore * 0.75);
    }
    setEvalScores(initScores);
    setEvalStrengths(sm.strengths || '');
    setEvalImprovements(sm.improvements || '');
    setEvalFeedback(sm.teacher_feedback || '');
  };

  const handleSaveEvaluation = async (requestRevision: boolean) => {
    if (!activeSummary) return;
    setEvalSaving(true);
    setError('');
    try {
      await apiFetch(`/api/teacher/summaries/${activeSummary.id}/evaluate`, {
        method: 'POST',
        body: JSON.stringify({
          scores: evalScores,
          strengths: evalStrengths,
          improvements: evalImprovements,
          teacherFeedback: evalFeedback,
          requestRevision,
        }),
      });
      setActiveSummary(null);
      await loadSummaries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التقييم.');
    } finally {
      setEvalSaving(false);
    }
  };

  const totalEvalScore = rubric.reduce((s, r) => s + Number(evalScores[r.id] || 0), 0);
  const maxRubricTotal = rubric.reduce((s, r) => s + r.maxScore, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header + Tabs */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-slate-900">لوحة متابعة المعلم</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            متابعة رحلة الطلبة القرائية، تقييم الملخصات بمعايير ٢٠ درجة، وإصدار التقارير.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenStudentPreview && (
            <button
              type="button"
              onClick={onOpenStudentPreview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer shadow-xs"
            >
              <Eye className="w-4 h-4 text-amber-300" />
              <span>معاينة صفحة الطالب</span>
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setTab('students');
                setSelectedStudentId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'students' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>الطلبة</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('summaries')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'summaries' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <PenTool className="w-4 h-4" />
              <span>تقييم التلخيص</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('reports')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'reports' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>التقارير والتصدير</span>
            </button>
          </div>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {participantNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <span>{participantNotice}</span>
          <button
            type="button"
            onClick={() => setParticipantNotice('')}
            className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* TAB 1: STUDENTS */}
      {tab === 'students' && !selectedStudentId && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadStudents();
                  }}
                  placeholder="ابحث باسم الطالب..."
                  className="w-full pr-9 pl-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              </div>
              <select
                aria-label="تصفية حسب المدرسة"
                value={filterSchool}
                onChange={(e) =>
                  setFilterSchool(e.target.value as 'all' | 'sadara' | 'external')
                }
                className="px-3 py-2 text-xs font-semibold border border-sky-200 rounded-xl bg-sky-50/70 text-sky-950"
              >
                <option value="all">كل المدارس</option>
                <option value="sadara">مدرسة الصدارة</option>
                <option value="external">المدارس الأخرى</option>
              </select>
              <select
                aria-label="تصفية حسب الصف"
                value={filterGrade}
                onChange={(e) => setFilterGrade(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="">جميع الصفوف</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب الشعبة"
                value={filterSection}
                onChange={(e) => setFilterSection(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="">كل الشعب</option>
                {sectionsList.map((sec) => (
                  <option key={sec} value={sec}>
                    الشعبة {sec}
                  </option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب المشاركة في المسابقة"
                value={filterParticipant}
                onChange={(e) =>
                  setFilterParticipant(e.target.value as 'all' | 'participants' | 'non_participants')
                }
                className="px-3 py-2 text-xs font-semibold border border-emerald-200 rounded-xl bg-emerald-50/60 text-emerald-950"
              >
                <option value="all">جميع الطلبة (المدرسة كاملة)</option>
                <option value="participants">الطلاب المشاركون في المسابقة فقط</option>
                <option value="non_participants">غير المشاركين في المسابقة</option>
              </select>
              <button
                type="button"
                onClick={loadStudents}
                className="px-4 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
              >
                تطبيق الفلتر
              </button>
            </div>

            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3 text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <Trophy className="w-4 h-4 text-amber-600" />
                  <span>اختيار المشاركين في المسابقة:</span>
                </span>
                <span>
                  اختر الصف والشعبة أعلاه ثم حدد الطلاب المشاركين أو اضغط على زر المشاركة بجانب كل طالب.
                </span>
                <span className="font-mono-num px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold">
                  المعروضون: {students.length} · المشاركون: {students.filter((s) => s.is_participant).length}
                </span>
              </div>

              {students.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedStudentIds.length > 0 ? (
                    <>
                      <button
                        type="button"
                        disabled={bulkSavingParticipants}
                        onClick={() => handleBulkParticipants(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>اعتماد المحددين كمشاركين ({selectedStudentIds.length})</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkSavingParticipants}
                        onClick={() => handleBulkParticipants(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-100 hover:bg-amber-200 disabled:opacity-50 text-amber-950 rounded-lg cursor-pointer"
                      >
                        <span>إلغاء مشاركة المحددين ({selectedStudentIds.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds([])}
                        className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        إلغاء التحديد
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={bulkSavingParticipants}
                        onClick={() => handleBulkParticipants(true, students.map((s) => s.id))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 text-emerald-900 rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تحديد جميع المعروضين كمشاركين</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkSavingParticipants}
                        onClick={() => handleBulkParticipants(false, students.map((s) => s.id))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-lg cursor-pointer"
                      >
                        <span>إلغاء مشاركة المعروضين</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">جاري تحميل بيانات الطلبة...</div>
            ) : students.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                لا يوجد طلبة مطابقون لمعايير البحث الحالية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3.5 px-3 font-semibold w-10 text-center">
                        <input
                          type="checkbox"
                          aria-label="تحديد جميع الطلبة المعروضين"
                          checked={students.length > 0 && selectedStudentIds.length === students.length}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedStudentIds(students.map((s) => s.id));
                            else setSelectedStudentIds([]);
                          }}
                        />
                      </th>
                      <th className="py-3.5 px-4 font-semibold">الطالب</th>
                      <th className="py-3.5 px-3 font-semibold">الصف والشعبة</th>
                      <th className="py-3.5 px-3 font-semibold">المشاركة في المسابقة</th>
                      <th className="py-3.5 px-3 font-semibold">القصص / الجوازات</th>
                      <th className="py-3.5 px-3 font-semibold">الإنجاز</th>
                      <th className="py-3.5 px-3 font-semibold">دقة الأسئلة</th>
                      <th className="py-3.5 px-3 font-semibold">التلخيص والمفردات</th>
                      <th className="py-3.5 px-3 font-semibold">المهارات</th>
                      <th className="py-3.5 px-4 font-semibold">عرض الملف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((st) => {
                      const isChecked = selectedStudentIds.includes(st.id);
                      const isParticipant = Boolean(st.is_participant);
                      return (
                        <tr key={st.id} className={`hover:bg-slate-50/70 ${isParticipant ? 'bg-emerald-50/25' : ''}`}>
                          <td className="py-3.5 px-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`تحديد الطالب ${st.full_name}`}
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedStudentIds((prev) => (prev.includes(st.id) ? prev : [...prev, st.id]));
                                } else {
                                  setSelectedStudentIds((prev) => prev.filter((id) => id !== st.id));
                                }
                              }}
                            />
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-slate-900">
                            {st.full_name}
                            <span
                              className={`block text-[11px] font-medium ${
                                st.is_external ? 'text-amber-800' : 'text-emerald-800'
                              }`}
                            >
                              {st.is_external ? st.school_name || 'مدرسة أخرى' : 'مدرسة الصدارة'}
                            </span>
                            {st.track === 'hemam' && (
                              <span className="block text-[11px] font-semibold text-sky-800">
                                ركن طلاب الدعم الأكاديمي وأصحاب الهمم
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-slate-600">
                            {st.grade_name} · {st.section}
                          </td>
                          <td className="py-3.5 px-3">
                            <button
                              type="button"
                              disabled={savingParticipantId === st.id}
                              onClick={() => toggleStudentParticipant(st.id, !isParticipant)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                isParticipant
                                  ? 'bg-emerald-800 text-white hover:bg-emerald-900'
                                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-amber-50 hover:border-amber-300'
                              }`}
                            >
                              {isParticipant ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>مشارك في المسابقة</span>
                                </>
                              ) : (
                                <>
                                  <Award className="w-3.5 h-3.5 text-amber-600" />
                                  <span>اختيار للمسابقة</span>
                                </>
                              )}
                            </button>
                          </td>
                          <td className="py-3.5 px-3 font-mono-num text-slate-700">
                            {st.completedStories} قصة · {st.completedPassports} جواز
                          </td>
                          <td className="py-3.5 px-3 font-mono-num font-bold text-emerald-800">{st.progressPercent}%</td>
                          <td className="py-3.5 px-3 font-mono-num text-slate-700">
                            {st.quizAccuracy}% ({st.totalAttempts} محاولة)
                          </td>
                          <td className="py-3.5 px-3 font-mono-num text-slate-700">
                            {st.summariesCount} ملخص
                            {st.avgSummaryScore !== null ? ` (معدل ${st.avgSummaryScore})` : ''} · {st.vocabCount} كلمة
                          </td>
                          <td className="py-3.5 px-3 max-w-[200px]">
                            <p className="text-[11px] text-emerald-700 truncate">
                              متقنة: {st.masteredSkills.join('، ') || '—'}
                            </p>
                            <p className="text-[11px] text-amber-700 truncate">
                              دعم: {st.supportSkills.join('، ') || '—'}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => openStudentDetail(st.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>التفاصيل</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STUDENT DEEP-DIVE */}
      {tab === 'students' && selectedStudentId && studentDetail && (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => {
              setSelectedStudentId(null);
              setStudentDetail(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة لقائمة الطلبة</span>
          </button>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="font-display font-bold text-xl text-slate-900">{studentDetail.student.full_name}</h2>
              <p className="text-xs text-slate-600">
                {studentDetail.student.is_external
                  ? studentDetail.student.school_name || 'مدرسة أخرى'
                  : 'مدرسة الصدارة'}{' '}
                · {studentDetail.student.grade_name} · الشعبة {studentDetail.student.section}
                {studentDetail.student.track === 'hemam' ? ' · ركن طلاب الدعم الأكاديمي وأصحاب الهمم' : ''} · النقاط:{' '}
                {studentDetail.student.points}
              </p>
            </div>
            <button
              type="button"
              disabled={savingParticipantId === studentDetail.student.id}
              onClick={() =>
                toggleStudentParticipant(studentDetail.student.id, !Boolean(studentDetail.student.is_participant))
              }
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                studentDetail.student.is_participant
                  ? 'bg-emerald-800 hover:bg-emerald-900 text-white'
                  : 'bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950'
              }`}
            >
              {studentDetail.student.is_participant ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>مشارك في المسابقة (اضغط للإلغاء)</span>
                </>
              ) : (
                <>
                  <Award className="w-4 h-4 text-amber-700" />
                  <span>اختيار الطالب للمشاركة في المسابقة</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-base text-slate-900">سجل القصص والتقدم</h3>
              {studentDetail.storiesProgress.length === 0 ? (
                <p className="text-xs text-slate-400">لم يبدأ أي قصة بعد.</p>
              ) : (
                <div className="space-y-2">
                  {studentDetail.storiesProgress.map((sp) => (
                    <div key={sp.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>{sp.story_title}</span>
                        <span className="font-mono-num text-emerald-800">{sp.read_percent}%</span>
                      </div>
                      <p className="text-slate-500">
                        {sp.passport_title} · الأسئلة: {sp.questions_score} / {sp.questions_total}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-base text-slate-900">الملخصات والتقييمات</h3>
              {studentDetail.summaries.length === 0 ? (
                <p className="text-xs text-slate-400">لا توجد ملخصات مسجلة.</p>
              ) : (
                <div className="space-y-3">
                  {studentDetail.summaries.map((sm) => (
                    <div key={sm.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>{sm.story_title}</span>
                        <span className="font-mono-num text-emerald-800">
                          {sm.total_score !== null ? `${sm.total_score} / 20` : sm.status}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{sm.content}</p>
                      {sm.teacher_feedback && (
                        <p className="text-emerald-900">
                          <strong>ملاحظة سابقة:</strong> {sm.teacher_feedback}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-slate-900">تفصيل إجابات الأسئلة</h3>
            {studentDetail.answers.length === 0 ? (
              <p className="text-xs text-slate-400">لم يجب عن أسئلة بعد.</p>
            ) : (
              <div className="space-y-2">
                {studentDetail.answers.map((a) => (
                  <div key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">
                        {a.story_title} · {a.skill_tag}
                      </span>
                      <span className={a.is_correct ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                        {a.is_correct ? 'صحيح' : 'يحتاج مراجعة'} · {a.attempts_count} محاولة
                      </span>
                    </div>
                    <p className="text-slate-600">{a.prompt}</p>
                    <p className="text-slate-900">إجابة الطالب: {a.answer_text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SUMMARY EVALUATION */}
      {tab === 'summaries' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
              {(
                [
                  ['submitted', 'بانتظار التقييم'],
                  ['evaluated', 'تم تقييمها'],
                  ['revision_requested', 'مطلوب إعادة كتابة'],
                  ['all', 'الكل'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSummaryFilter(k)}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    summaryFilter === k ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <select
              aria-label="تصفية الملخصات حسب المدرسة"
              value={summarySchoolFilter}
              onChange={(e) =>
                setSummarySchoolFilter(e.target.value as 'all' | 'sadara' | 'external')
              }
              className="px-3 py-2 text-xs font-semibold border border-sky-200 rounded-xl bg-sky-50/70 text-sky-950"
            >
              <option value="all">كل المدارس</option>
              <option value="sadara">مدرسة الصدارة</option>
              <option value="external">المدارس الأخرى</option>
            </select>
          </div>

          {activeSummary ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="font-display font-bold text-lg text-slate-900">{activeSummary.student_name}</h2>
                    <p className="text-xs text-slate-500">
                      {activeSummary.grade_name} · الشعبة {activeSummary.section} · القصة: {activeSummary.story_title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSummary(null)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm leading-relaxed text-slate-900 whitespace-pre-wrap">
                  {activeSummary.content}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 font-mono-num">
                  <span>عدد الكلمات: {activeSummary.word_count}</span>
                  <span>عدد التعديلات: {activeSummary.edit_count}</span>
                  {activeSummary.submitted_at && (
                    <span>تاريخ التسليم: {new Date(activeSummary.submitted_at).toLocaleString('ar-AE')}</span>
                  )}
                </div>

                {(activeSummary.history || []).length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-xs font-bold text-slate-700">سجل التقييمات السابقة:</p>
                    {activeSummary.history.map((h, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-slate-50 text-xs text-slate-600">
                        {h.evaluated_by} · {h.total_score}/{maxRubricTotal} · {h.teacher_feedback}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-base text-slate-900">تقييم المعايير</h3>
                  <span className="font-mono-num text-lg font-extrabold text-emerald-800">
                    {totalEvalScore} / {maxRubricTotal}
                  </span>
                </div>

                <div className="space-y-3">
                  {rubric.map((r) => (
                    <div key={r.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                        <span>{r.name}</span>
                        <span className="font-mono-num">
                          {evalScores[r.id] ?? 0} / {r.maxScore}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={r.maxScore}
                        step={0.5}
                        value={evalScores[r.id] ?? 0}
                        onChange={(e) =>
                          setEvalScores((prev) => ({ ...prev, [r.id]: Number(e.target.value) }))
                        }
                        className="w-full accent-emerald-800"
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">نقاط القوة</label>
                  <input
                    type="text"
                    value={evalStrengths}
                    onChange={(e) => setEvalStrengths(e.target.value)}
                    placeholder="مثال: وضوح الفكرة الرئيسة وترابط الأحداث"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">جوانب التطوير</label>
                  <input
                    type="text"
                    value={evalImprovements}
                    onChange={(e) => setEvalImprovements(e.target.value)}
                    placeholder="مثال: مراعاة علامات الترقيم وتقليل التكرار"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">التغذية الراجعة للطالب</label>
                  <textarea
                    rows={3}
                    value={evalFeedback}
                    onChange={(e) => setEvalFeedback(e.target.value)}
                    placeholder="رسالة تشجيعية وتوجيه تربوي واضح..."
                    className="w-full p-3 text-xs border border-slate-200 rounded-xl"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={evalSaving}
                    onClick={() => handleSaveEvaluation(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>اعتماد التقييم</span>
                  </button>
                  <button
                    type="button"
                    disabled={evalSaving}
                    onClick={() => handleSaveEvaluation(true)}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold bg-amber-100 hover:bg-amber-200 text-amber-950 rounded-xl cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>طلب إعادة كتابة</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {summaries.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                  لا توجد ملخصات في هذا التصنيف حاليًا.
                </div>
              ) : (
                summaries.map((sm) => (
                  <div
                    key={sm.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500">
                        {sm.is_external ? sm.school_name || 'مدرسة أخرى' : 'مدرسة الصدارة'} · {sm.grade_name} · الشعبة{' '}
                        {sm.section} · {sm.passport_title}
                      </p>
                      <h3 className="font-display font-bold text-base text-slate-900">
                        {sm.student_name} — {sm.story_title}
                      </h3>
                      <p className="text-xs text-slate-600 line-clamp-2">{sm.content}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono-num text-xs font-bold text-emerald-800">
                        {sm.total_score !== null ? `${sm.total_score}/20` : 'غير مقيم'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openSummaryEvaluation(sm)}
                        className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
                      >
                        مراجعة وتقييم
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REPORTS & EXPORT */}
      {tab === 'reports' && (
        <div className="space-y-5">
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">المدرسة</label>
              <select
                aria-label="تصفية التقرير حسب المدرسة"
                value={reportSchoolFilter}
                onChange={(e) =>
                  setReportSchoolFilter(e.target.value as 'all' | 'sadara' | 'external')
                }
                className="px-3 py-2 text-xs font-semibold border border-sky-200 rounded-xl bg-sky-50/70 text-sky-950"
              >
                <option value="all">كل المدارس</option>
                <option value="sadara">مدرسة الصدارة</option>
                <option value="external">المدارس الأخرى</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">الصف</label>
              <select
                value={reportGrade}
                onChange={(e) => setReportGrade(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="">كل الصفوف</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">الشعبة</label>
              <select
                value={reportSection}
                onChange={(e) => setReportSection(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="">كل الشعب</option>
                {sectionsList.map((sec) => (
                  <option key={sec} value={sec}>
                    الشعبة {sec}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">المشاركة في المسابقة</label>
              <select
                value={reportParticipantFilter}
                onChange={(e) =>
                  setReportParticipantFilter(e.target.value as 'all' | 'participants' | 'non_participants')
                }
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="all">جميع الطلبة</option>
                <option value="participants">المشاركون في المسابقة فقط</option>
                <option value="non_participants">غير المشاركين</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">الجواز</label>
              <select
                value={reportPassport}
                onChange={(e) => setReportPassport(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="">كل الجوازات</option>
                {passports.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">من تاريخ</label>
              <input
                type="date"
                value={reportFrom}
                onChange={(e) => setReportFrom(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">إلى تاريخ</label>
              <input
                type="date"
                value={reportTo}
                onChange={(e) => setReportTo(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="button"
              onClick={loadReports}
              className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-xl cursor-pointer"
            >
              تحديث التقرير
            </button>

            {reportData && (
              <div className="flex items-center gap-2 mr-auto">
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'تقرير-تحدي-القراءة.csv',
                      ['اسم الطالب', 'المدرسة', 'الصف', 'الشعبة', 'مشارك في المسابقة', 'النقاط', 'القصص المكتملة'],
                      reportData.studentRows.map((s) => [
                        s.full_name,
                        s.is_external ? s.school_name || 'مدرسة أخرى' : 'مدرسة الصدارة',
                        s.grade_name,
                        s.section,
                        s.is_participant ? 'نعم' : 'لا',
                        s.points,
                        s.completedInFilter,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير CSV / Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة التقرير</span>
                </button>
              </div>
            )}
          </div>

          {reportData && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">الطلبة ضمن النطاق</p>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                    {reportData.summaryMetrics.studentsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">قصص مكتملة</p>
                  <p className="font-mono-num text-2xl font-bold text-emerald-800 mt-1">
                    {reportData.summaryMetrics.completedStories}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">ملخصات مسلمة</p>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                    {reportData.summaryMetrics.submittedSummaries}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">متوسط درجة التلخيص</p>
                  <p className="font-mono-num text-2xl font-bold text-amber-700 mt-1">
                    {reportData.summaryMetrics.avgSummaryScore} / 20
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="font-display font-bold text-base text-slate-900">التقرير حسب الجواز</h3>
                  {reportData.byPassport.map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs py-2 border-b border-slate-100 last:border-0">
                      <span className="font-semibold text-slate-800">{p.title}</span>
                      <span className="font-mono-num text-slate-600">
                        مكتمل: {p.completed} · قيد التنفيذ: {p.inProgress}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="font-display font-bold text-base text-slate-900">التقرير حسب المهارة</h3>
                  {reportData.bySkill.length === 0 ? (
                    <p className="text-xs text-slate-400">لا توجد بيانات إجابات بعد.</p>
                  ) : (
                    reportData.bySkill.map((s) => (
                      <div key={s.skill} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{s.skill}</span>
                          <span className="font-mono-num text-emerald-800 font-bold">{s.rate}%</span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-700" style={{ width: `${s.rate}%` }} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
