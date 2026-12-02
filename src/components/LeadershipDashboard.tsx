import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  GraduationCap,
  Medal,
  PenTool,
  Printer,
  RotateCcw,
  Search,
  Trophy,
  Users,
} from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';

interface LeadershipKpis {
  totalStudents: number;
  schoolStudents: number;
  externalStudents: number;
  hemamStudents: number;
  participantsCount: number;
  completedStories: number;
  completedPassports: number;
  submittedSummaries: number;
  evaluatedSummaries: number;
  pendingSummaries: number;
  avgSummaryScore: number;
  certificatesCount: number;
  totalPoints: number;
  activeTeachersCount: number;
}

interface LeadershipGradeStat {
  id: number;
  name: string;
  isActive: boolean;
  totalStudents: number;
  participantsCount: number;
  activeStudents: number;
  completedStories: number;
  submittedSummaries: number;
  evaluatedSummaries: number;
  avgSummaryScore: number;
  totalPoints: number;
}

interface LeadershipSectionStat {
  grade_id: number;
  grade_name: string;
  section: string;
  totalStudents: number;
  participantsCount: number;
  completedStories: number;
  submittedSummaries: number;
  totalPoints: number;
}

interface LeadershipPassportStat {
  id: number;
  title: string;
  grade_id: number;
  grade_name: string;
  track: string;
  color: string;
  completedCount: number;
  inProgressCount: number;
}

interface LeadershipSkillStat {
  skill: string;
  total: number;
  correct: number;
  rate: number;
}

interface LeadershipTeacherStat {
  id: number;
  full_name: string;
  username: string;
  specialty: string;
  can_edit_content: boolean;
  is_active: boolean;
  evaluatedCount: number;
}

interface LeadershipSummaryItem {
  id: number;
  student_id: number;
  student_name: string;
  grade_name: string;
  section: string;
  story_title: string;
  status: string;
  word_count: number;
  total_score: number | null;
  evaluated_by: string;
  evaluated_at: string | null;
  submitted_at: string | null;
  content: string;
  strengths: string;
  improvements: string;
  teacher_feedback: string;
}

interface LeadershipStudentRow {
  id: number;
  full_name: string;
  grade_id: number;
  grade_name: string;
  section: string;
  student_number?: string | null;
  school_name: string;
  is_external: boolean;
  track: 'general' | 'hemam';
  is_participant: boolean;
  stars: number;
  points: number;
  last_active_at: string;
  completedStories: number;
  completedPassports: number;
  progressPercent: number;
  quizAccuracy: number;
  summariesCount: number;
  pendingSummaries: number;
  evaluatedSummaries: number;
  avgSummaryScore: number | null;
  maxSummaryScore?: number | null;
  totalSummaryScore?: number;
  vocabCount: number;
  certificatesCount: number;
}

interface LeadershipOverviewPayload {
  schoolName: string;
  platformName: string;
  kpis: LeadershipKpis;
  grades: Array<{ id: number; name: string; isActive?: boolean }>;
  gradeStats: LeadershipGradeStat[];
  sectionStats: LeadershipSectionStat[];
  passportStats: LeadershipPassportStat[];
  skillStats: LeadershipSkillStat[];
  teacherStats: LeadershipTeacherStat[];
  recentSummaries: LeadershipSummaryItem[];
  students: LeadershipStudentRow[];
}

interface StudentDetailPayload {
  student: LeadershipStudentRow;
  storiesProgress: Array<{
    id: number;
    status: string;
    read_percent: number;
    questions_score: number;
    questions_total: number;
    updated_at: string;
    story_title: string;
    passport_title: string;
  }>;
  summaries: Array<{
    id: number;
    content: string;
    word_count: number;
    status: string;
    total_score: number | null;
    strengths: string;
    improvements: string;
    teacher_feedback: string;
    evaluated_by: string;
    evaluated_at: string | null;
    story_title: string;
  }>;
  vocab: Array<{ id: number; word: string; meaning: string; story_title?: string }>;
  badges: Array<{ id: number; title: string; awarded_at: string }>;
  certificates: Array<{
    id: number;
    cert_type: string;
    title: string;
    achievement_name: string;
    issued_at: string;
  }>;
}

interface LeadershipDashboardProps {
  userName: string;
  userSpecialty?: string;
  classroomSections?: string[];
  onOpenStudentPreview?: () => void;
}

type ScopeFilter = 'all' | 'school' | 'external' | 'hemam';
type TopMetric = 'points' | 'summary' | 'stories';
type TopGrouping = 'overall' | 'by_grade' | 'by_school';
type StudentSort = 'points_desc' | 'summary_desc' | 'stories_desc' | 'accuracy_desc' | 'name_asc';

function compareStudentsByMetric(a: LeadershipStudentRow, b: LeadershipStudentRow, metric: TopMetric): number {
  if (metric === 'summary') {
    const aHas = a.avgSummaryScore !== null && a.avgSummaryScore !== undefined;
    const bHas = b.avgSummaryScore !== null && b.avgSummaryScore !== undefined;
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    const avgDiff = (b.avgSummaryScore ?? -1) - (a.avgSummaryScore ?? -1);
    if (avgDiff !== 0) return avgDiff;
    const maxDiff = (b.maxSummaryScore ?? -1) - (a.maxSummaryScore ?? -1);
    if (maxDiff !== 0) return maxDiff;
    return b.points - a.points || b.completedStories - a.completedStories;
  }
  if (metric === 'stories') {
    return (
      b.completedStories - a.completedStories ||
      b.completedPassports - a.completedPassports ||
      b.points - a.points ||
      (b.avgSummaryScore ?? -1) - (a.avgSummaryScore ?? -1)
    );
  }
  return (
    b.points - a.points ||
    b.completedStories - a.completedStories ||
    (b.avgSummaryScore ?? -1) - (a.avgSummaryScore ?? -1)
  );
}

export function LeadershipDashboard({
  userName,
  userSpecialty,
  classroomSections = ['1', '2', '3', '4', '5', '6', '7'],
  onOpenStudentPreview,
}: LeadershipDashboardProps) {
  const [tab, setTab] = useState<'overview' | 'students' | 'teachers'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<LeadershipOverviewPayload | null>(null);

  // Overview filters (apply to Grade Comparison, Sections, Passports, KPIs & Top Scorers)
  const [overviewGradeId, setOverviewGradeId] = useState<string>('');
  const [overviewScope, setOverviewScope] = useState<ScopeFilter>('all');
  const [overviewSchoolName, setOverviewSchoolName] = useState<string>('');
  const [overviewParticipant, setOverviewParticipant] = useState<'all' | 'participants'>('all');

  // Top scoring students controls
  const [topMetric, setTopMetric] = useState<TopMetric>('points');
  const [topGrouping, setTopGrouping] = useState<TopGrouping>('overall');

  // Students tab filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterGrade, setFilterGrade] = useState('');
  const [filterSection, setFilterSection] = useState('');
  const [filterParticipant, setFilterParticipant] = useState<'all' | 'participants' | 'non_participants'>('all');
  const [filterScope, setFilterScope] = useState<ScopeFilter>('all');
  const [filterSchoolName, setFilterSchoolName] = useState('');
  const [studentSort, setStudentSort] = useState<StudentSort>('points_desc');

  // Summaries filter in teachers tab
  const [summaryFilter, setSummaryFilter] = useState<'all' | 'submitted' | 'evaluated'>('all');

  // Student detail drill-down view
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentDetail, setStudentDetail] = useState<StudentDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await apiFetch<LeadershipOverviewPayload>('/api/leadership/overview', {
        cache: 'no-store',
      });
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات لوحة المتابعة والإشراف الإداري.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const openStudentDetail = async (studentId: number) => {
    setSelectedStudentId(studentId);
    setDetailLoading(true);
    setStudentDetail(null);
    try {
      const detail = await apiFetch<StudentDetailPayload>(`/api/leadership/students/${studentId}`);
      setStudentDetail(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ملف الطالب.');
      setSelectedStudentId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  // Distinct schools list for Overview & Students dropdowns
  const overviewSchoolOptions = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    const list: Array<{ name: string; isExternal: boolean; count: number }> = [];
    const counts = new Map<string, { isExternal: boolean; count: number }>();
    for (const st of data.students) {
      if (overviewScope === 'school' && st.is_external) continue;
      if (overviewScope === 'external' && !st.is_external) continue;
      if (overviewScope === 'hemam' && st.track !== 'hemam') continue;
      const name = (st.school_name || data.schoolName || '').trim();
      if (!name) continue;
      const prev = counts.get(name) || { isExternal: st.is_external, count: 0 };
      prev.count++;
      counts.set(name, prev);
      if (!seen.has(name)) {
        seen.add(name);
        list.push({ name, isExternal: st.is_external, count: 0 });
      }
    }
    return list
      .map((item) => ({
        ...item,
        count: counts.get(item.name)?.count || 0,
      }))
      .sort((a, b) => Number(a.isExternal) - Number(b.isExternal) || b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  }, [data, overviewScope]);

  const studentsTabSchoolOptions = useMemo(() => {
    if (!data) return [];
    const counts = new Map<string, { isExternal: boolean; count: number }>();
    for (const st of data.students) {
      if (filterScope === 'school' && st.is_external) continue;
      if (filterScope === 'external' && !st.is_external) continue;
      if (filterScope === 'hemam' && st.track !== 'hemam') continue;
      const name = (st.school_name || data.schoolName || '').trim();
      if (!name) continue;
      const prev = counts.get(name) || { isExternal: st.is_external, count: 0 };
      prev.count++;
      counts.set(name, prev);
    }
    return Array.from(counts.entries())
      .map(([name, info]) => ({ name, isExternal: info.isExternal, count: info.count }))
      .sort((a, b) => Number(a.isExternal) - Number(b.isExternal) || b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  }, [data, filterScope]);

  // Clear selected school if it no longer exists under chosen scope
  useEffect(() => {
    if (overviewSchoolName && !overviewSchoolOptions.some((s) => s.name === overviewSchoolName)) {
      setOverviewSchoolName('');
    }
  }, [overviewSchoolName, overviewSchoolOptions]);

  useEffect(() => {
    if (filterSchoolName && !studentsTabSchoolOptions.some((s) => s.name === filterSchoolName)) {
      setFilterSchoolName('');
    }
  }, [filterSchoolName, studentsTabSchoolOptions]);

  const overviewHasFilters =
    Boolean(overviewGradeId) ||
    overviewScope !== 'all' ||
    Boolean(overviewSchoolName) ||
    overviewParticipant !== 'all';

  // Overview filtered students (base without grade vs full with grade)
  const overviewScopeStudents = useMemo(() => {
    if (!data) return [];
    return data.students.filter((st) => {
      if (overviewScope === 'school' && st.is_external) return false;
      if (overviewScope === 'external' && !st.is_external) return false;
      if (overviewScope === 'hemam' && st.track !== 'hemam') return false;
      if (overviewSchoolName && (st.school_name || '').trim() !== overviewSchoolName) return false;
      if (overviewParticipant === 'participants' && !st.is_participant) return false;
      return true;
    });
  }, [data, overviewScope, overviewSchoolName, overviewParticipant]);

  const overviewFilteredStudents = useMemo(() => {
    return overviewScopeStudents.filter((st) => !overviewGradeId || Number(overviewGradeId) === st.grade_id);
  }, [overviewScopeStudents, overviewGradeId]);

  // Dynamic KPIs when Overview filters are active
  const activeOverviewKpis = useMemo(() => {
    if (!data) return null;
    if (tab !== 'overview' || !overviewHasFilters) return data.kpis;
    const rows = overviewFilteredStudents;
    const evalRows = rows.filter((r) => r.avgSummaryScore !== null);
    const totalEvalSummaries = rows.reduce((s, r) => s + r.evaluatedSummaries, 0);
    const totalSubmittedSummaries = rows.reduce((s, r) => s + r.summariesCount, 0);
    const avgScore =
      evalRows.length > 0
        ? Number((evalRows.reduce((s, r) => s + (r.avgSummaryScore || 0), 0) / evalRows.length).toFixed(1))
        : 0;
    return {
      totalStudents: rows.length,
      schoolStudents: rows.filter((r) => !r.is_external).length,
      externalStudents: rows.filter((r) => r.is_external).length,
      hemamStudents: rows.filter((r) => r.track === 'hemam').length,
      participantsCount: rows.filter((r) => r.is_participant).length,
      completedStories: rows.reduce((s, r) => s + r.completedStories, 0),
      completedPassports: rows.reduce((s, r) => s + r.completedPassports, 0),
      submittedSummaries: totalSubmittedSummaries,
      evaluatedSummaries: totalEvalSummaries,
      pendingSummaries: rows.reduce((s, r) => s + r.pendingSummaries, 0),
      avgSummaryScore: avgScore,
      certificatesCount: rows.reduce((s, r) => s + r.certificatesCount, 0),
      totalPoints: rows.reduce((s, r) => s + r.points, 0),
      activeTeachersCount: data.kpis.activeTeachersCount,
    };
  }, [data, tab, overviewHasFilters, overviewFilteredStudents]);

  // Dynamic Grade Comparison table rows (filters to ONLY selected grade when overviewGradeId is chosen!)
  const computedGradeStats = useMemo(() => {
    if (!data) return [];
    const activeGradesMap = new Map(data.gradeStats.map((g) => [g.id, g.isActive]));
    return data.grades
      .filter((g) => {
        if (overviewGradeId) return g.id === Number(overviewGradeId);
        const isActive = g.isActive ?? activeGradesMap.get(g.id) ?? true;
        const hasStudents = overviewScopeStudents.some((st) => st.grade_id === g.id);
        return hasStudents || isActive;
      })
      .map((g) => {
        const rows = overviewScopeStudents.filter((s) => s.grade_id === g.id);
        const scored = rows.filter((s) => s.avgSummaryScore !== null);
        const topStudent =
          rows.length > 0 ? [...rows].sort((a, b) => compareStudentsByMetric(a, b, 'points'))[0] : null;
        return {
          id: g.id,
          name: g.name,
          totalStudents: rows.length,
          participantsCount: rows.filter((s) => s.is_participant).length,
          activeStudents: rows.filter((s) => s.completedStories > 0 || s.summariesCount > 0 || s.points > 0).length,
          completedStories: rows.reduce((sum, s) => sum + s.completedStories, 0),
          submittedSummaries: rows.reduce((sum, s) => sum + s.summariesCount, 0),
          evaluatedSummaries: rows.reduce((sum, s) => sum + s.evaluatedSummaries, 0),
          avgSummaryScore:
            scored.length > 0
              ? Number((scored.reduce((sum, s) => sum + (s.avgSummaryScore || 0), 0) / scored.length).toFixed(1))
              : 0,
          totalPoints: rows.reduce((sum, s) => sum + s.points, 0),
          topStudent,
        };
      });
  }, [data, overviewGradeId, overviewScopeStudents]);

  // Dynamic Sections breakdown from overviewFilteredStudents
  const filteredSections = useMemo(() => {
    const map = new Map<
      string,
      {
        grade_id: number;
        grade_name: string;
        section: string;
        totalStudents: number;
        participantsCount: number;
        completedStories: number;
        submittedSummaries: number;
        totalPoints: number;
      }
    >();
    for (const st of overviewFilteredStudents) {
      const secName = st.section || (st.is_external ? 'خارجي' : '—');
      const key = `${st.grade_id}::${secName}`;
      const entry = map.get(key) || {
        grade_id: st.grade_id,
        grade_name: st.grade_name,
        section: secName,
        totalStudents: 0,
        participantsCount: 0,
        completedStories: 0,
        submittedSummaries: 0,
        totalPoints: 0,
      };
      entry.totalStudents++;
      if (st.is_participant) entry.participantsCount++;
      entry.completedStories += st.completedStories;
      entry.submittedSummaries += st.summariesCount;
      entry.totalPoints += st.points;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.grade_id - b.grade_id || a.section.localeCompare(b.section, 'ar')
    );
  }, [overviewFilteredStudents]);

  const filteredPassports = useMemo(() => {
    if (!data) return [];
    return data.passportStats.filter((p) => {
      if (overviewGradeId && Number(overviewGradeId) !== p.grade_id) return false;
      if (overviewScope === 'hemam' && p.track !== 'hemam') return false;
      return true;
    });
  }, [data, overviewGradeId, overviewScope]);

  // Top-scoring students (Overall ranked, By Grade, By School)
  const rankedTopStudents = useMemo(() => {
    const eligible = overviewFilteredStudents.filter((st) =>
      topMetric === 'summary'
        ? st.avgSummaryScore !== null
        : topMetric === 'stories'
        ? st.completedStories > 0 || st.points > 0
        : st.points > 0 || st.completedStories > 0 || st.avgSummaryScore !== null
    );
    const pool = eligible.length > 0 ? eligible : overviewFilteredStudents;
    return [...pool].sort((a, b) => compareStudentsByMetric(a, b, topMetric));
  }, [overviewFilteredStudents, topMetric]);

  const topStudentsByGrade = useMemo(() => {
    if (!data) return [];
    return computedGradeStats
      .map((g) => {
        const gradeRows = overviewFilteredStudents.filter((st) => st.grade_id === g.id);
        const sorted = [...gradeRows].sort((a, b) => compareStudentsByMetric(a, b, topMetric));
        return {
          gradeId: g.id,
          gradeName: g.name,
          totalStudents: gradeRows.length,
          topRows: sorted.slice(0, 5),
        };
      })
      .filter((group) => group.totalStudents > 0);
  }, [data, computedGradeStats, overviewFilteredStudents, topMetric]);

  const topStudentsBySchool = useMemo(() => {
    if (!data) return [];
    const bySchool = new Map<
      string,
      { schoolName: string; isExternal: boolean; rows: LeadershipStudentRow[] }
    >();
    for (const st of overviewFilteredStudents) {
      const name = (st.school_name || data.schoolName || 'المدرسة').trim();
      const existing = bySchool.get(name) || {
        schoolName: name,
        isExternal: st.is_external,
        rows: [],
      };
      existing.rows.push(st);
      bySchool.set(name, existing);
    }
    return Array.from(bySchool.values())
      .map((group) => {
        const sorted = [...group.rows].sort((a, b) => compareStudentsByMetric(a, b, topMetric));
        const scored = group.rows.filter((r) => r.avgSummaryScore !== null);
        return {
          schoolName: group.schoolName,
          isExternal: group.isExternal,
          totalStudents: group.rows.length,
          totalPoints: group.rows.reduce((s, r) => s + r.points, 0),
          completedStories: group.rows.reduce((s, r) => s + r.completedStories, 0),
          avgSummaryScore:
            scored.length > 0
              ? Number((scored.reduce((s, r) => s + (r.avgSummaryScore || 0), 0) / scored.length).toFixed(1))
              : null,
          topRows: sorted.slice(0, 5),
        };
      })
      .sort(
        (a, b) =>
          Number(a.isExternal) - Number(b.isExternal) ||
          b.totalPoints - a.totalPoints ||
          a.schoolName.localeCompare(b.schoolName, 'ar')
      );
  }, [data, overviewFilteredStudents, topMetric]);

  // Tab 2 filtered + sorted students
  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = data.students.filter((st) => {
      if (filterGrade && Number(filterGrade) !== st.grade_id) return false;
      if (filterSection && filterSection !== st.section) return false;
      if (filterParticipant === 'participants' && !st.is_participant) return false;
      if (filterParticipant === 'non_participants' && st.is_participant) return false;
      if (filterScope === 'school' && st.is_external) return false;
      if (filterScope === 'external' && !st.is_external) return false;
      if (filterScope === 'hemam' && st.track !== 'hemam') return false;
      if (filterSchoolName && (st.school_name || '').trim() !== filterSchoolName) return false;
      if (q) {
        const hay = `${st.full_name} ${st.student_number || ''} ${st.school_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (studentSort === 'summary_desc') return compareStudentsByMetric(a, b, 'summary');
      if (studentSort === 'stories_desc') return compareStudentsByMetric(a, b, 'stories');
      if (studentSort === 'accuracy_desc') {
        return b.quizAccuracy - a.quizAccuracy || b.points - a.points;
      }
      if (studentSort === 'name_asc') {
        return a.full_name.localeCompare(b.full_name, 'ar');
      }
      return compareStudentsByMetric(a, b, 'points');
    });
  }, [
    data,
    searchQuery,
    filterGrade,
    filterSection,
    filterParticipant,
    filterScope,
    filterSchoolName,
    studentSort,
  ]);

  const filteredSummaries = useMemo(() => {
    if (!data) return [];
    return data.recentSummaries.filter((sm) => {
      if (summaryFilter === 'all') return true;
      return sm.status === summaryFilter;
    });
  }, [data, summaryFilter]);

  const handleExportGradeComparisonCsv = () => {
    if (computedGradeStats.length === 0) return;
    downloadCsv(
      'leadership-grade-comparison.csv',
      [
        'الصف الدراسي',
        'عدد الطلبة',
        'المشاركون بالمسابقة',
        'الطلبة النشطون',
        'القصص المكتملة',
        'الملخصات المقدمة',
        'الملخصات المقيمة',
        'متوسط التلخيص / 20',
        'إجمالي النقاط',
      ],
      computedGradeStats.map((g) => [
        g.name,
        g.totalStudents,
        g.participantsCount,
        g.activeStudents,
        g.completedStories,
        g.submittedSummaries,
        g.evaluatedSummaries,
        g.avgSummaryScore > 0 ? g.avgSummaryScore : '-',
        g.totalPoints,
      ])
    );
  };

  const handleExportTopStudentsCsv = () => {
    if (rankedTopStudents.length === 0) return;
    downloadCsv(
      'leadership-top-students.csv',
      [
        'الترتيب',
        'اسم الطالب',
        'المدرسة',
        'فئة المدرسة',
        'الصف',
        'الشعبة',
        'القصص المكتملة',
        'الجوازات المكتملة',
        'متوسط التلخيص / 20',
        'أعلى درجة تلخيص / 20',
        'دقة الأسئلة %',
        'النقاط',
      ],
      rankedTopStudents.slice(0, 50).map((s, idx) => [
        idx + 1,
        s.full_name,
        s.school_name,
        s.is_external ? 'مدارس أخرى' : 'طلاب المدرسة',
        s.grade_name,
        s.section || '—',
        s.completedStories,
        s.completedPassports,
        s.avgSummaryScore ?? '-',
        s.maxSummaryScore ?? '-',
        s.quizAccuracy,
        s.points,
      ])
    );
  };

  const handleExportStudentsCsv = () => {
    if (filteredStudents.length === 0) return;
    downloadCsv(
      'leadership-students-report.csv',
      [
        'اسم الطالب',
        'الصف',
        'الشعبة',
        'المدرسة',
        'فئة المدرسة',
        'المسار',
        'مشارك بالمسابقة',
        'القصص المكتملة',
        'الجوازات المكتملة',
        'نسبة الإنجاز %',
        'دقة الأسئلة %',
        'عدد الملخصات',
        'متوسط التلخيص / 20',
        'أعلى درجة تلخيص / 20',
        'النقاط',
      ],
      filteredStudents.map((s) => [
        s.full_name,
        s.grade_name,
        s.section,
        s.school_name,
        s.is_external ? 'مدارس أخرى' : 'طلاب المدرسة',
        s.track === 'hemam' ? 'الدعم وأصحاب الهمم' : 'المسار العام',
        s.is_participant ? 'نعم' : 'لا',
        s.completedStories,
        s.completedPassports,
        s.progressPercent,
        s.quizAccuracy,
        s.summariesCount,
        s.avgSummaryScore ?? '-',
        s.maxSummaryScore ?? '-',
        s.points,
      ])
    );
  };

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-slate-600">
        جاري تحميل بيانات لوحة المتابعة والإشراف الإداري...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
              <Briefcase className="w-4 h-4 text-emerald-800" />
              <span>{data?.schoolName || 'إدارة المدرسة'}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{userName}</span>
            {userSpecialty && (
              <>
                <span aria-hidden="true">·</span>
                <span>{userSpecialty}</span>
              </>
            )}
          </div>
          <h1 className="font-display font-bold text-2xl text-slate-900">
            لوحة المتابعة والإشراف الإداري
          </h1>
          <p className="text-xs text-slate-600">
            متابعة شاملة لمستوى التقدم في تحدي القراءة العربي عبر الصفوف والشعب والمدارس وأوائل الطلبة ومعاينة تجربة الطالب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenStudentPreview && (
            <button
              type="button"
              onClick={onOpenStudentPreview}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Eye className="w-4 h-4 text-amber-300" />
              <span>معاينة صفحة الطالب</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setTab('overview');
                setSelectedStudentId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'overview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>التقارير والمؤشرات</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('students');
                setSelectedStudentId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'students' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              <span>متابعة الطلبة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('teachers');
                setSelectedStudentId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'teachers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>الهيئة التدريسية والتلخيص</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {data && activeOverviewKpis && (
        <>
          {/* 4-Column Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">
                  {tab === 'overview' && overviewHasFilters ? 'الطلبة ضمن النطاق المحدد' : 'إجمالي الطلبة المسجلين'}
                </span>
                <Users className="w-4 h-4 text-emerald-800" />
              </div>
              <p className="font-mono-num text-3xl font-extrabold text-slate-900 tabular-nums">
                {activeOverviewKpis.totalStudents}
              </p>
              <p className="text-[11px] text-slate-500">
                المدرسة: {activeOverviewKpis.schoolStudents} · مدارس أخرى: {activeOverviewKpis.externalStudents} · دعم
                وهمم: {activeOverviewKpis.hemamStudents}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">المشاركون في المسابقة</span>
                <Trophy className="w-4 h-4 text-amber-700" />
              </div>
              <p className="font-mono-num text-3xl font-extrabold text-emerald-900 tabular-nums">
                {activeOverviewKpis.participantsCount}
              </p>
              <p className="text-[11px] text-slate-500">
                نسبة المشاركة المعتمدة:{' '}
                <span className="font-mono-num font-bold text-slate-800">
                  {activeOverviewKpis.totalStudents > 0
                    ? Math.round((activeOverviewKpis.participantsCount / activeOverviewKpis.totalStudents) * 100)
                    : 0}
                  %
                </span>
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">القصص المكتملة والملخصات</span>
                <PenTool className="w-4 h-4 text-sky-700" />
              </div>
              <p className="font-mono-num text-3xl font-extrabold text-slate-900 tabular-nums">
                {activeOverviewKpis.completedStories}
              </p>
              <p className="text-[11px] text-slate-500">
                ملخص مقيّم: {activeOverviewKpis.evaluatedSummaries} / {activeOverviewKpis.submittedSummaries} · متوسط
                الدرجة:{' '}
                <span className="font-mono-num font-bold text-slate-800">
                  {activeOverviewKpis.avgSummaryScore} / 20
                </span>
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">الجوازات والشهادات الصادرة</span>
                <Award className="w-4 h-4 text-indigo-700" />
              </div>
              <p className="font-mono-num text-3xl font-extrabold text-slate-900 tabular-nums">
                {activeOverviewKpis.certificatesCount}
              </p>
              <p className="text-[11px] text-slate-500">
                جوازات منجزة: {activeOverviewKpis.completedPassports} · إجمالي النقاط:{' '}
                <span className="font-mono-num font-bold text-slate-800">{activeOverviewKpis.totalPoints}</span>
              </p>
            </div>
          </div>

          {/* TAB 1: OVERVIEW & REPORTS */}
          {tab === 'overview' && (
            <div className="space-y-6">
              {/* Filter Bar for Grade & School Comparison */}
              <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-sm text-slate-900">
                      تصفية تقارير المتابعة حسب الصف والمدرسة
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      اختر الصف الدراسي أو فئة الطلبة (طلاب المدرسة / المدارس الأخرى) لتحديث مقارنة الصفوف والشعب وقائمة الأوائل فورًا.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {overviewHasFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setOverviewGradeId('');
                          setOverviewScope('all');
                          setOverviewSchoolName('');
                          setOverviewParticipant('all');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>إعادة ضبط</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة التقرير</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
                  <select
                    aria-label="تصفية التقرير حسب الصف الدراسي"
                    value={overviewGradeId}
                    onChange={(e) => setOverviewGradeId(e.target.value)}
                    className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="">جميع الصفوف الدراسية</option>
                    {data.grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                    {[
                      { id: 'all', label: 'الكل (المدرسة وغيرها)' },
                      { id: 'school', label: 'طلاب المدرسة' },
                      { id: 'external', label: 'المدارس الأخرى' },
                      { id: 'hemam', label: 'الدعم وأصحاب الهمم' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOverviewScope(opt.id as ScopeFilter)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          overviewScope === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {overviewSchoolOptions.length > 1 && (
                    <select
                      aria-label="تصفية حسب المدرسة المحددة"
                      value={overviewSchoolName}
                      onChange={(e) => setOverviewSchoolName(e.target.value)}
                      className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white max-w-[230px]"
                    >
                      <option value="">جميع المدارس ({overviewSchoolOptions.length})</option>
                      {overviewSchoolOptions.map((sch) => (
                        <option key={sch.name} value={sch.name}>
                          {sch.name} ({sch.count})
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label="تصفية حسب المشاركة في المسابقة"
                    value={overviewParticipant}
                    onChange={(e) => setOverviewParticipant(e.target.value as 'all' | 'participants')}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="all">كل الطلبة المسجلين</option>
                    <option value="participants">المشاركون في المسابقة فقط</option>
                  </select>
                </div>
              </div>

              {/* Grade comparison */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-base text-slate-900">
                      مقارنة الإنجاز على مستوى الصفوف الدراسية
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {overviewGradeId
                        ? `عرض بيانات ${data.grades.find((g) => g.id === Number(overviewGradeId))?.name || 'الصف المحدد'} فقط`
                        : 'عرض مقارنة جميع الصفوف الدراسية'}{' '}
                      · اضغط على أي صف للتركيز عليه أو ألغِ التحديد لعرض الكل.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={handleExportGradeComparisonCsv}
                      disabled={computedGradeStats.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير CSV</span>
                    </button>
                  </div>
                </div>

                {computedGradeStats.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لا توجد بيانات صفوف مطابقة لمعايير التصفية الحالية.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-4 font-semibold">الصف الدراسي</th>
                          <th className="py-3 px-3 font-semibold">عدد الطلبة</th>
                          <th className="py-3 px-3 font-semibold">المشاركون بالمسابقة</th>
                          <th className="py-3 px-3 font-semibold">الطلبة النشطون</th>
                          <th className="py-3 px-3 font-semibold">القصص المكتملة</th>
                          <th className="py-3 px-3 font-semibold">الملخصات (المقيّم / الكلي)</th>
                          <th className="py-3 px-3 font-semibold">متوسط التلخيص</th>
                          <th className="py-3 px-3 font-semibold">الأعلى نقاطًا بالصف</th>
                          <th className="py-3 px-4 font-semibold">إجمالي النقاط</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {computedGradeStats.map((g) => {
                          const isSelected = overviewGradeId === String(g.id);
                          return (
                            <tr
                              key={g.id}
                              onClick={() => setOverviewGradeId((prev) => (prev === String(g.id) ? '' : String(g.id)))}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              <td className="py-3 px-4 font-bold text-slate-900">{g.name}</td>
                              <td className="py-3 px-3 font-mono-num tabular-nums">{g.totalStudents}</td>
                              <td className="py-3 px-3 font-mono-num tabular-nums text-emerald-900 font-semibold">
                                {g.participantsCount}
                              </td>
                              <td className="py-3 px-3 font-mono-num tabular-nums">{g.activeStudents}</td>
                              <td className="py-3 px-3 font-mono-num tabular-nums font-bold">{g.completedStories}</td>
                              <td className="py-3 px-3 font-mono-num tabular-nums">
                                {g.evaluatedSummaries} / {g.submittedSummaries}
                              </td>
                              <td className="py-3 px-3 font-mono-num tabular-nums">
                                {g.avgSummaryScore > 0 ? `${g.avgSummaryScore} / 20` : '—'}
                              </td>
                              <td className="py-3 px-3 text-slate-700">
                                {g.topStudent ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-900">{g.topStudent.full_name}</span>
                                    <span className="font-mono-num tabular-nums text-[11px] text-amber-800 font-bold">
                                      ({g.topStudent.points})
                                    </span>
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono-num tabular-nums font-bold text-amber-800">
                                {g.totalPoints}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* TOP-SCORING STUDENTS (By Grade & By School) */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                      <Medal className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>الطلاب الحاصلون على أعلى الدرجات (حسب الصفوف والمدارس)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      عرض وترتيب المتفوقين وفق معيار الدرجات المحدد ضمن التصفية الحالية للصف والمدرسة.
                    </p>
                  </div>

                  <div className="no-print flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                      {[
                        { id: 'overall', label: 'الترتيب العام' },
                        { id: 'by_grade', label: 'أوائل كل صف' },
                        { id: 'by_school', label: 'أوائل كل مدرسة' },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setTopGrouping(mode.id as TopGrouping)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                            topGrouping === mode.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <select
                      aria-label="معيار ترتيب الأوائل"
                      value={topMetric}
                      onChange={(e) => setTopMetric(e.target.value as TopMetric)}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                    >
                      <option value="points">الترتيب حسب: إجمالي النقاط</option>
                      <option value="summary">الترتيب حسب: درجة التلخيص (/ 20)</option>
                      <option value="stories">الترتيب حسب: القصص المكتملة</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleExportTopStudentsCsv}
                      disabled={rankedTopStudents.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير الأوائل</span>
                    </button>
                  </div>
                </div>

                {overviewFilteredStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لا يوجد طلبة مطابقون لمعايير التصفية الحالية لعرض الأوائل.
                  </div>
                ) : topGrouping === 'overall' ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-4 font-semibold">المركز</th>
                          <th className="py-3 px-3 font-semibold">اسم الطالب</th>
                          <th className="py-3 px-3 font-semibold">المدرسة</th>
                          <th className="py-3 px-3 font-semibold">الصف والشعبة</th>
                          <th className="py-3 px-3 font-semibold">القصص / الجوازات</th>
                          <th className="py-3 px-3 font-semibold">متوسط التلخيص</th>
                          <th className="py-3 px-3 font-semibold">أعلى تلخيص</th>
                          <th className="py-3 px-3 font-semibold">دقة الأسئلة</th>
                          <th className="py-3 px-3 font-semibold">النقاط</th>
                          <th className="py-3 px-4 font-semibold no-print">الملف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rankedTopStudents.slice(0, 15).map((st, idx) => (
                          <tr key={st.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono-num tabular-nums font-extrabold text-amber-800">
                              {String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-bold text-slate-900">{st.full_name}</p>
                              <p className="text-[11px] text-slate-500">
                                {st.is_participant ? 'مشارك بالمسابقة' : 'مسجل'}
                                {st.track === 'hemam' ? ' · دعم وهمم' : ''}
                              </p>
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-medium text-slate-800">{st.school_name}</p>
                              <p className="text-[11px] text-slate-500">
                                {st.is_external ? 'مدارس أخرى' : 'طلاب المدرسة'}
                              </p>
                            </td>
                            <td className="py-3 px-3 text-slate-700">
                              {st.grade_name}
                              {st.section ? ` · شعبة ${st.section}` : ''}
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums">
                              {st.completedStories} قصة · {st.completedPassports} جواز
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums font-bold text-emerald-900">
                              {st.avgSummaryScore !== null ? `${st.avgSummaryScore} / 20` : '—'}
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums text-slate-700">
                              {st.maxSummaryScore !== null && st.maxSummaryScore !== undefined
                                ? `${st.maxSummaryScore} / 20`
                                : '—'}
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums">{st.quizAccuracy}%</td>
                            <td className="py-3 px-3 font-mono-num tabular-nums font-extrabold text-amber-800">
                              {st.points}
                            </td>
                            <td className="py-3 px-4 no-print">
                              <button
                                type="button"
                                onClick={() => {
                                  setTab('students');
                                  openStudentDetail(st.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>عرض</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : topGrouping === 'by_grade' ? (
                  <div className="divide-y divide-slate-200">
                    {topStudentsByGrade.map((group) => (
                      <div key={group.gradeId} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display font-bold text-sm text-slate-900">{group.gradeName}</h3>
                          <span className="text-xs text-slate-500 font-mono-num tabular-nums">
                            عدد الطلبة ضمن التصفية: {group.totalStudents}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-right text-xs">
                            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2 px-3 font-semibold">المركز</th>
                                <th className="py-2 px-3 font-semibold">الطالب</th>
                                <th className="py-2 px-3 font-semibold">المدرسة والشعبة</th>
                                <th className="py-2 px-3 font-semibold">القصص المكتملة</th>
                                <th className="py-2 px-3 font-semibold">متوسط التلخيص</th>
                                <th className="py-2 px-3 font-semibold">أعلى تلخيص</th>
                                <th className="py-2 px-3 font-semibold">النقاط</th>
                                <th className="py-2 px-3 font-semibold no-print">الملف</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {group.topRows.map((st, idx) => (
                                <tr key={st.id} className="hover:bg-slate-50/70">
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-extrabold text-amber-800">
                                    {String(idx + 1).padStart(2, '0')}
                                  </td>
                                  <td className="py-2.5 px-3 font-bold text-slate-900">{st.full_name}</td>
                                  <td className="py-2.5 px-3 text-slate-600">
                                    {st.school_name}
                                    {st.section ? ` · شعبة ${st.section}` : ''}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums">{st.completedStories}</td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-bold text-emerald-900">
                                    {st.avgSummaryScore !== null ? `${st.avgSummaryScore} / 20` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums">
                                    {st.maxSummaryScore !== null && st.maxSummaryScore !== undefined
                                      ? `${st.maxSummaryScore} / 20`
                                      : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-extrabold text-amber-800">
                                    {st.points}
                                  </td>
                                  <td className="py-2.5 px-3 no-print">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTab('students');
                                        openStudentDetail(st.id);
                                      }}
                                      className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
                                    >
                                      عرض
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {topStudentsBySchool.map((group) => (
                      <div key={group.schoolName} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-slate-600 shrink-0" />
                            <h3 className="font-display font-bold text-sm text-slate-900">{group.schoolName}</h3>
                            <span className="text-xs text-slate-500">
                              · {group.isExternal ? 'مدرسة مشاركة (خارجية)' : 'المدرسة المستضيفة'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 font-mono-num tabular-nums">
                            الطلبة: {group.totalStudents} · القصص: {group.completedStories} · متوسط التلخيص:{' '}
                            {group.avgSummaryScore !== null ? `${group.avgSummaryScore}/20` : '—'} · النقاط:{' '}
                            <strong className="text-amber-800">{group.totalPoints}</strong>
                          </div>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-right text-xs">
                            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2 px-3 font-semibold">المركز</th>
                                <th className="py-2 px-3 font-semibold">الطالب</th>
                                <th className="py-2 px-3 font-semibold">الصف والشعبة</th>
                                <th className="py-2 px-3 font-semibold">القصص المكتملة</th>
                                <th className="py-2 px-3 font-semibold">متوسط التلخيص</th>
                                <th className="py-2 px-3 font-semibold">أعلى تلخيص</th>
                                <th className="py-2 px-3 font-semibold">النقاط</th>
                                <th className="py-2 px-3 font-semibold no-print">الملف</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {group.topRows.map((st, idx) => (
                                <tr key={st.id} className="hover:bg-slate-50/70">
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-extrabold text-amber-800">
                                    {String(idx + 1).padStart(2, '0')}
                                  </td>
                                  <td className="py-2.5 px-3 font-bold text-slate-900">{st.full_name}</td>
                                  <td className="py-2.5 px-3 text-slate-600">
                                    {st.grade_name}
                                    {st.section ? ` · شعبة ${st.section}` : ''}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums">{st.completedStories}</td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-bold text-emerald-900">
                                    {st.avgSummaryScore !== null ? `${st.avgSummaryScore} / 20` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums">
                                    {st.maxSummaryScore !== null && st.maxSummaryScore !== undefined
                                      ? `${st.maxSummaryScore} / 20`
                                      : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num tabular-nums font-extrabold text-amber-800">
                                    {st.points}
                                  </td>
                                  <td className="py-2.5 px-3 no-print">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTab('students');
                                        openStudentDetail(st.id);
                                      }}
                                      className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
                                    >
                                      عرض
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sections + Skills / Passports */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      متابعة الشعب الدراسية
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      تفصيل الإنجاز والمشاركة داخل كل صف وشعبة وفق التصفية المحددة.
                    </p>
                  </div>
                  {filteredSections.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">لا توجد شعب مسجلة ضمن هذا النطاق.</div>
                  ) : (
                    <div className="overflow-x-auto max-h-96 overflow-y-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">الصف والشعبة</th>
                            <th className="py-2.5 px-3 font-semibold">الطلبة</th>
                            <th className="py-2.5 px-3 font-semibold">المشاركون</th>
                            <th className="py-2.5 px-3 font-semibold">القصص المكتملة</th>
                            <th className="py-2.5 px-3 font-semibold">الملخصات</th>
                            <th className="py-2.5 px-4 font-semibold">النقاط</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredSections.map((sec) => (
                            <tr key={`${sec.grade_id}-${sec.section}`} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 font-semibold text-slate-900">
                                {sec.grade_name} — شعبة {sec.section}
                              </td>
                              <td className="py-2.5 px-3 font-mono-num tabular-nums">{sec.totalStudents}</td>
                              <td className="py-2.5 px-3 font-mono-num tabular-nums text-emerald-900 font-semibold">
                                {sec.participantsCount}
                              </td>
                              <td className="py-2.5 px-3 font-mono-num tabular-nums font-bold">
                                {sec.completedStories}
                              </td>
                              <td className="py-2.5 px-3 font-mono-num tabular-nums">{sec.submittedSummaries}</td>
                              <td className="py-2.5 px-4 font-mono-num tabular-nums font-bold text-amber-800">
                                {sec.totalPoints}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 space-y-6">
                  {/* Skill Mastery */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div>
                      <h3 className="font-display font-bold text-base text-slate-900">
                        نسب إتقان المهارات القرائية
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        متوسط دقة إجابات الطلبة على مستوى المدرسة في كل مهارة.
                      </p>
                    </div>
                    {data.skillStats.length === 0 ? (
                      <p className="text-xs text-slate-500">لم تُسجّل إجابات على الأسئلة بعد.</p>
                    ) : (
                      <div className="space-y-3">
                        {data.skillStats.map((sk) => (
                          <div key={sk.skill} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">{sk.skill}</span>
                              <span className="font-mono-num tabular-nums font-bold text-slate-900">
                                {sk.rate}% ({sk.correct}/{sk.total})
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-700"
                                style={{ width: `${sk.rate}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Passports breakdown */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      تقدم الجوازات القرائية
                    </h3>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {filteredPassports.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 last:border-0 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{p.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {p.grade_name} · {p.track === 'hemam' ? 'الدعم وأصحاب الهمم' : 'المسار العام'}
                            </p>
                          </div>
                          <div className="text-left font-mono-num tabular-nums shrink-0 text-[11px]">
                            <span className="font-bold text-emerald-800">{p.completedCount} منجز</span>
                            <span className="mx-1 text-slate-300">·</span>
                            <span className="text-slate-600">{p.inProgressCount} قيد القراءة</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STUDENTS */}
          {tab === 'students' && !selectedStudentId && (
            <div className="space-y-4">
              <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث باسم الطالب أو رقم الطالب أو المدرسة..."
                      className="w-full pr-9 pl-3 py-2 text-xs border border-slate-200 rounded-xl"
                    />
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  </div>
                  <select
                    aria-label="تصفية حسب الصف"
                    value={filterGrade}
                    onChange={(e) => setFilterGrade(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="">جميع الصفوف</option>
                    {data.grades.map((g) => (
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
                    {classroomSections.map((sec) => (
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
                    className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="all">جميع الطلبة</option>
                    <option value="participants">المشاركون في المسابقة فقط</option>
                    <option value="non_participants">غير المشاركين في المسابقة</option>
                  </select>
                  <select
                    aria-label="تصفية حسب النطاق"
                    value={filterScope}
                    onChange={(e) => setFilterScope(e.target.value as ScopeFilter)}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="all">المدرسة والمدارس الأخرى</option>
                    <option value="school">طلاب المدرسة فقط</option>
                    <option value="external">المدارس الأخرى فقط</option>
                    <option value="hemam">الدعم الأكاديمي وأصحاب الهمم</option>
                  </select>
                  {studentsTabSchoolOptions.length > 1 && (
                    <select
                      aria-label="تصفية حسب المدرسة المحددة"
                      value={filterSchoolName}
                      onChange={(e) => setFilterSchoolName(e.target.value)}
                      className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white max-w-[210px]"
                    >
                      <option value="">جميع المدارس ({studentsTabSchoolOptions.length})</option>
                      {studentsTabSchoolOptions.map((sch) => (
                        <option key={sch.name} value={sch.name}>
                          {sch.name} ({sch.count})
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    aria-label="ترتيب الطلبة"
                    value={studentSort}
                    onChange={(e) => setStudentSort(e.target.value as StudentSort)}
                    className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="points_desc">الأعلى نقاطًا</option>
                    <option value="summary_desc">الأعلى في درجة التلخيص</option>
                    <option value="stories_desc">الأكثر قصصًا مكتملة</option>
                    <option value="accuracy_desc">الأعلى دقة في الأسئلة</option>
                    <option value="name_asc">الاسم أبجديًا</option>
                  </select>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono-num text-slate-600 tabular-nums">
                    المعروضون: <strong className="text-slate-900">{filteredStudents.length}</strong> طالب من أصل{' '}
                    {data.students.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportStudentsCsv}
                      disabled={filteredStudents.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xl cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                {filteredStudents.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    لا يوجد طلبة مطابقون لمعايير البحث والتصفية.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-4 font-semibold">الطالب</th>
                          <th className="py-3 px-3 font-semibold">الصف والشعبة</th>
                          <th className="py-3 px-3 font-semibold">المشاركة بالمسابقة</th>
                          <th className="py-3 px-3 font-semibold">القصص / الجوازات</th>
                          <th className="py-3 px-3 font-semibold">الإنجاز</th>
                          <th className="py-3 px-3 font-semibold">دقة الأسئلة</th>
                          <th className="py-3 px-3 font-semibold">الملخصات والمعدل</th>
                          <th className="py-3 px-3 font-semibold">النقاط</th>
                          <th className="py-3 px-4 font-semibold no-print">الملف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredStudents.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <p className="font-bold text-slate-900">{st.full_name}</p>
                              <p className="text-[11px] text-slate-500">
                                {st.school_name} · {st.is_external ? 'مدارس أخرى' : 'طلاب المدرسة'}
                                {st.track === 'hemam' ? ' · دعم وهمم' : ''}
                              </p>
                            </td>
                            <td className="py-3 px-3 text-slate-700">
                              {st.grade_name}
                              {st.section ? ` · شعبة ${st.section}` : ''}
                            </td>
                            <td className="py-3 px-3">
                              {st.is_participant ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>مشارك</span>
                                </span>
                              ) : (
                                <span className="text-slate-400">غير مشارك</span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums">
                              {st.completedStories} قصة · {st.completedPassports} جواز
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums font-semibold">
                              {st.progressPercent}%
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums">{st.quizAccuracy}%</td>
                            <td className="py-3 px-3 font-mono-num tabular-nums">
                              {st.summariesCount} ({st.avgSummaryScore !== null ? `${st.avgSummaryScore}/20` : '—'})
                            </td>
                            <td className="py-3 px-3 font-mono-num tabular-nums font-bold text-amber-800">
                              {st.points}
                            </td>
                            <td className="py-3 px-4 no-print">
                              <button
                                type="button"
                                onClick={() => openStudentDetail(st.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>عرض</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STUDENT DETAIL DRILL-DOWN (Read-Only) */}
          {tab === 'students' && selectedStudentId && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudentId(null);
                    setStudentDetail(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:underline cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>العودة إلى قائمة الطلبة</span>
                </button>
                {studentDetail && (
                  <div className="text-xs text-slate-600 font-mono-num tabular-nums">
                    {studentDetail.student.grade_name}
                    {studentDetail.student.section ? ` · شعبة ${studentDetail.student.section}` : ''} ·{' '}
                    {studentDetail.student.points} نقطة
                  </div>
                )}
              </div>

              {detailLoading || !studentDetail ? (
                <div className="py-12 text-center text-xs text-slate-500">جاري تحميل ملف إنجاز الطالب...</div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <h2 className="font-display font-bold text-xl text-slate-900">
                      {studentDetail.student.full_name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {studentDetail.student.school_name} ·{' '}
                      {studentDetail.student.is_participant ? 'مشارك معتمد في المسابقة' : 'غير مسجل كمشارك بعد'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h3 className="font-display font-bold text-sm text-slate-900">
                        تقدم القصص ({studentDetail.storiesProgress.length})
                      </h3>
                      {studentDetail.storiesProgress.length === 0 ? (
                        <p className="text-xs text-slate-500">لم يبدأ الطالب قراءة أي قصة بعد.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                          {studentDetail.storiesProgress.map((sp) => (
                            <div key={sp.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <p className="font-bold text-slate-900">{sp.story_title}</p>
                                <p className="text-[11px] text-slate-500">{sp.passport_title}</p>
                              </div>
                              <div className="text-left font-mono-num tabular-nums text-[11px]">
                                <p className="font-semibold text-emerald-800">
                                  {sp.status === 'completed' ? 'مكتملة' : `قراءة ${sp.read_percent}%`}
                                </p>
                                <p className="text-slate-500">
                                  الأسئلة: {sp.questions_score}/{sp.questions_total}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      <h3 className="font-display font-bold text-sm text-slate-900">
                        الملخصات والتقييمات ({studentDetail.summaries.length})
                      </h3>
                      {studentDetail.summaries.length === 0 ? (
                        <p className="text-xs text-slate-500">لم يرسل الطالب ملخصات بعد.</p>
                      ) : (
                        <div className="space-y-3">
                          {studentDetail.summaries.map((sm) => (
                            <div key={sm.id} className="p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">{sm.story_title}</span>
                                <span className="font-mono-num font-bold text-emerald-900">
                                  {sm.total_score !== null ? `${sm.total_score} / 20` : 'بانتظار التقييم'}
                                </span>
                              </div>
                              <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{sm.content}</p>
                              {sm.evaluated_by && (
                                <p className="text-[11px] text-slate-500">
                                  المقيّم: {sm.evaluated_by}
                                  {sm.teacher_feedback ? ` · ${sm.teacher_feedback}` : ''}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: TEACHERS & SUMMARIES SUPERVISION */}
          {tab === 'teachers' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="font-display font-bold text-base text-slate-900">
                    متابعة الهيئة التدريسية والأعضاء ({data.teacherStats.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    تخصصات الأعضاء وحالة التفعيل وعدد الملخصات التي تم تقييمها.
                  </p>
                </div>
                {data.teacherStats.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">لا يوجد أعضاء مسجلون حاليًا.</div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                    {data.teacherStats.map((t) => (
                      <div key={t.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">
                            {t.full_name} {!t.is_active && <span className="text-red-700">(معطّل)</span>}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {t.specialty} · {t.username}
                          </p>
                        </div>
                        <div className="text-left shrink-0 font-mono-num tabular-nums">
                          <p className="font-bold text-emerald-900">{t.evaluatedCount} تقييم</p>
                          <p className="text-[11px] text-slate-500">
                            {t.can_edit_content ? 'صلاحية تعديل المحتوى' : 'متابعة وتقييم'}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-base text-slate-900">
                      سجل متابعة وتقييم التلخيصات
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      بانتظار التقييم: {data.kpis.pendingSummaries} · تم تقييمه: {data.kpis.evaluatedSummaries}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                    {[
                      { id: 'all', label: 'الكل' },
                      { id: 'submitted', label: 'بانتظار التقييم' },
                      { id: 'evaluated', label: 'المقيّمة' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSummaryFilter(opt.id as 'all' | 'submitted' | 'evaluated')}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                          summaryFilter === opt.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredSummaries.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    لا توجد ملخصات ضمن التصنيف المحدد حاليًا.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                    {filteredSummaries.map((sm) => (
                      <div key={sm.id} className="p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-900">{sm.student_name}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-600">
                              {sm.grade_name} / شعبة {sm.section}
                            </span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="font-semibold text-emerald-900">{sm.story_title}</span>
                          </div>
                          <span
                            className={`font-mono-num font-bold ${
                              sm.status === 'evaluated'
                                ? 'text-emerald-800'
                                : sm.status === 'revision_requested'
                                ? 'text-amber-800'
                                : 'text-sky-800'
                            }`}
                          >
                            {sm.status === 'evaluated'
                              ? `مقيّم (${sm.total_score ?? 0} / 20)`
                              : sm.status === 'revision_requested'
                              ? 'مطلوب تحسين'
                              : 'بانتظار التقييم'}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed line-clamp-3">{sm.content}</p>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
                          <span>عدد الكلمات: {sm.word_count}</span>
                          {sm.evaluated_by && (
                            <span>
                              قيّمه: {sm.evaluated_by}
                              {sm.teacher_feedback ? ` — «${sm.teacher_feedback}»` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
