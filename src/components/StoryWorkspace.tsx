import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Heart,
  HelpCircle,
  Lightbulb,
  Minus,
  Moon,
  PenTool,
  Plus,
  Send,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, QUESTION_TYPE_LABELS } from '../lib/api';
import { CertificateModal, type CertificateHolderInfo } from './CertificateCard';
import type {
  Certificate,
  Passport,
  Question,
  RubricCriterion,
  Story,
  StudentStoryProgress,
  StudentSummary,
  SummaryRules,
} from '../types';

interface StoryWorkspaceProps {
  storyId: number;
  isPreviewMode?: boolean;
  onBackToPassport: (passportId: number) => void;
  onOpenStory: (storyId: number) => void;
  onRefreshJourney: () => void;
}

interface AnswerFeedbackState {
  question_id: number;
  answer_text: string;
  is_correct: boolean;
  attempts_count: number;
  feedback_explanation: string;
  feedback_focus: string;
  model_answer?: string;
  encouragement?: string;
}

type Stage = 'read' | 'questions' | 'summary';

export function StoryWorkspace({
  storyId,
  isPreviewMode = false,
  onBackToPassport,
  onOpenStory,
  onRefreshJourney,
}: StoryWorkspaceProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');

  const [story, setStory] = useState<Story | null>(null);
  const [passport, setPassport] = useState<Passport | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<number, AnswerFeedbackState>>({});
  const [progress, setProgress] = useState<StudentStoryProgress | null>(null);
  const [summary, setSummary] = useState<StudentSummary | null>(null);
  const [nextStory, setNextStory] = useState<{ id: number; title: string; slot_number: number } | null>(null);
  const [rubric, setRubric] = useState<RubricCriterion[]>([]);
  const [summaryRules, setSummaryRules] = useState<SummaryRules>({
    minWords: 25,
    maxWords: 220,
    allowRevisionRequest: true,
    preventPaste: true,
  });

  const [stage, setStage] = useState<Stage>('read');

  // Reader settings
  const [fontSize, setFontSize] = useState(19);
  const [readerTheme, setReaderTheme] = useState<'paper' | 'light' | 'night'>('paper');
  const [viewMode, setViewMode] = useState<'paged' | 'scroll'>('paged');
  const [currentParagraph, setCurrentParagraph] = useState(0);
  const [savingProgress, setSavingProgress] = useState(false);

  // Selected vocabulary tooltip
  const [selectedVocab, setSelectedVocab] = useState<{ word: string; meaning: string } | null>(null);
  const [vocabSentence, setVocabSentence] = useState('');
  const [vocabSavedMsg, setVocabSavedMsg] = useState('');

  // Question draft inputs
  const [draftAnswers, setDraftAnswers] = useState<Record<number, string>>({});
  const [submittingQ, setSubmittingQ] = useState<number | null>(null);

  // Summary state
  const [summaryText, setSummaryText] = useState('');
  const [pasteNotice, setPasteNotice] = useState('');
  const [summarySaving, setSummarySaving] = useState(false);
  const [summaryMessage, setSummaryMessage] = useState('');
  const [achievementBanner, setAchievementBanner] = useState<{
    newBadges: string[];
    newCertificates: string[];
    issuedCertificates: Certificate[];
  } | null>(null);
  const [studentMeta, setStudentMeta] = useState<(CertificateHolderInfo & { track?: 'general' | 'hemam' }) | null>(null);
  const [modalCerts, setModalCerts] = useState<Certificate[] | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const autoSaveTimer = useRef<number | null>(null);

  const stopSpeech = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    stopSpeech();
  }, [stage, currentParagraph, storyId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setAchievementBanner(null);
    setModalCerts(null);

    apiFetch<{
      story: Story;
      passport: Passport;
      questions: Question[];
      answers: AnswerFeedbackState[];
      progress: StudentStoryProgress | null;
      summary: StudentSummary | null;
      nextStory: { id: number; title: string; slot_number: number } | null;
      rubric: RubricCriterion[];
      summaryRules: SummaryRules;
      studentMeta?: CertificateHolderInfo & { default_school_name?: string };
    }>(`/api/student/stories/${storyId}`)
      .then((data) => {
        if (!active) return;
        setStory(data.story);
        setPassport(data.passport);
        setQuestions(data.questions);
        setProgress(data.progress);
        setSummary(data.summary);
        setNextStory(data.nextStory);
        setRubric(data.rubric);
        setSummaryRules(data.summaryRules);
        if (data.studentMeta) {
          const metaObj = {
            ...data.studentMeta,
            school_name: data.studentMeta.school_name || data.studentMeta.default_school_name,
          } as CertificateHolderInfo & { track?: 'general' | 'hemam' };
          setStudentMeta(metaObj);
          if (metaObj.track === 'hemam') {
            setFontSize(22);
          }
        }

        const ansMap: Record<number, AnswerFeedbackState> = {};
        const drafts: Record<number, string> = {};
        for (const a of data.answers) {
          ansMap[a.question_id] = a;
          drafts[a.question_id] = a.answer_text;
        }
        setAnswers(ansMap);
        setDraftAnswers(drafts);

        setCurrentParagraph(data.progress?.current_paragraph || 0);
        setSummaryText(data.summary?.content || '');

        if (data.summary?.status === 'revision_requested') {
          setStage('summary');
        } else if (data.progress?.reading_completed_at && data.progress?.questions_completed_at) {
          setStage('summary');
        } else if (data.progress?.reading_completed_at) {
          setStage('questions');
        } else {
          setStage('read');
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل القصة.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [storyId]);

  const paragraphs = story?.paragraphs || [];
  const totalParagraphs = Math.max(1, paragraphs.length);

  const saveReadingProgress = async (targetParagraph: number, markCompleted = false) => {
    if (!story) return;
    if (isPreviewMode) {
      if (markCompleted) {
        setStage('questions');
      }
      return;
    }
    setSavingProgress(true);
    try {
      const res = await apiFetch<{
        progress: StudentStoryProgress;
        reachedEnd: boolean;
        awardedNow: boolean;
      }>(`/api/student/stories/${story.id}/reading-progress`, {
        method: 'POST',
        body: JSON.stringify({ currentParagraph: targetParagraph, markCompleted }),
      });
      setProgress(res.progress);
      if (markCompleted && res.reachedEnd) {
        onRefreshJourney();
        setStage('questions');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تقدم القراءة.');
    } finally {
      setSavingProgress(false);
    }
  };

  const handleParagraphChange = (nextIdx: number) => {
    const bounded = Math.min(Math.max(0, nextIdx), totalParagraphs - 1);
    setCurrentParagraph(bounded);
    saveReadingProgress(bounded, false);
  };

  const canUseSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const handleToggleSpeech = () => {
    if (!canUseSpeech) return;
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    const textToRead =
      viewMode === 'paged' ? paragraphs[currentParagraph] || '' : paragraphs.join(' ');
    if (!textToRead.trim()) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.lang = 'ar-AE';
    utterance.rate = studentMeta?.track === 'hemam' ? 0.9 : 0.95;
    const voices = window.speechSynthesis.getVoices();
    const arVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arVoice) utterance.voice = arVoice;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleAnswerSubmit = async (qId: number) => {
    if (!story) return;
    const answerText = (draftAnswers[qId] || '').trim();
    if (!answerText) return;
    if (isPreviewMode) {
      setPreviewNotice('أنت في وضع المعاينة — يمكنك استعراض القصة والأسئلة والتلخيص دون حفظ تغييرات في بيانات الطلبة.');
      setAnswers((prev) => ({
        ...prev,
        [qId]: {
          question_id: qId,
          answer_text: answerText,
          is_correct: true,
          attempts_count: (prev[qId]?.attempts_count || 0) + 1,
          feedback_explanation: 'معاينة تجريبية من الإدارة (لم يتم التسجيل في قاعدة البيانات).',
          feedback_focus: '',
        },
      }));
      return;
    }
    setSubmittingQ(qId);
    setError('');
    try {
      const res = await apiFetch<{
        isCorrect: boolean;
        isOpenEnded: boolean;
        feedbackExplanation: string;
        feedbackFocus: string;
        modelAnswer?: string;
        encouragement: string;
        allAnswered: boolean;
        scoreCount: number;
        totalActiveQ: number;
      }>(`/api/student/stories/${story.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({ questionId: qId, answerText }),
      });
      setAnswers((prev) => ({
        ...prev,
        [qId]: {
          question_id: qId,
          answer_text: answerText,
          is_correct: res.isCorrect,
          attempts_count: (prev[qId]?.attempts_count || 0) + 1,
          feedback_explanation: res.feedbackExplanation,
          feedback_focus: res.feedbackFocus,
          model_answer: res.modelAnswer,
          encouragement: res.encouragement,
        },
      }));
      if (res.allAnswered) {
        setProgress((prev) =>
          prev
            ? {
                ...prev,
                questions_score: res.scoreCount,
                questions_total: res.totalActiveQ,
                questions_completed_at: prev.questions_completed_at || new Date().toISOString(),
                status: prev.status === 'completed' ? 'completed' : 'questions_completed',
              }
            : prev
        );
      }
      onRefreshJourney();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الإجابة.');
    } finally {
      setSubmittingQ(null);
    }
  };

  const handleSaveVocabFromStory = async () => {
    if (!story || !selectedVocab) return;
    if (isPreviewMode) {
      setVocabSavedMsg('وضع المعاينة: حفظ المفردات متاح لحساب الطالب فقط.');
      return;
    }
    try {
      await apiFetch('/api/student/vocabulary', {
        method: 'POST',
        body: JSON.stringify({
          storyId: story.id,
          word: selectedVocab.word,
          meaning: selectedVocab.meaning,
          contextQuote: paragraphs.find((p) => p.includes(selectedVocab.word)) || '',
          studentSentence: vocabSentence,
        }),
      });
      setVocabSavedMsg(`تم حفظ «${selectedVocab.word}» في كنز المفردات!`);
      setVocabSentence('');
      onRefreshJourney();
    } catch (err) {
      setVocabSavedMsg(err instanceof Error ? err.message : 'تعذر الحفظ.');
    }
  };

  const wordCount = useMemo(() => {
    const t = summaryText.trim();
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  }, [summaryText]);

  const handleSummaryChange = (val: string) => {
    setSummaryText(val);
    setSummaryMessage('');
    if (isPreviewMode) return;
    if (autoSaveTimer.current) window.clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = window.setTimeout(() => {
      if (story && val.trim().length > 0 && summary?.status !== 'evaluated') {
        apiFetch(`/api/student/stories/${story.id}/summary`, {
          method: 'POST',
          body: JSON.stringify({ content: val, action: 'draft' }),
        })
          .then(() => setSummaryMessage('تم الحفظ التلقائي للمسودة'))
          .catch(() => {});
      }
    }, 1500);
  };

  const handleSummaryAction = async (action: 'draft' | 'submit') => {
    if (!story) return;
    if (isPreviewMode) {
      setSummaryMessage('أنت في وضع المعاينة — إرسال الملخصات متاح لحسابات الطلبة فقط.');
      return;
    }
    setSummarySaving(true);
    setError('');
    setSummaryMessage('');
    try {
      const res = await apiFetch<{
        summary: StudentSummary;
        achievements: { newBadges: string[]; newCertificates: string[]; issuedCertificates?: Certificate[] };
      }>(`/api/student/stories/${story.id}/summary`, {
        method: 'POST',
        body: JSON.stringify({ content: summaryText, action }),
      });
      setSummary(res.summary);
      if (action === 'submit') {
        setProgress((prev) => (prev ? { ...prev, status: 'completed' } : prev));
        setSummaryMessage('تم تسليم التلخيص وتسجيل إتمام القصة بنجاح!');
        const issued = res.achievements.issuedCertificates || [];
        if (res.achievements.newBadges.length > 0 || res.achievements.newCertificates.length > 0) {
          setAchievementBanner({
            newBadges: res.achievements.newBadges,
            newCertificates: res.achievements.newCertificates,
            issuedCertificates: issued,
          });
        }
        if (issued.length > 0) {
          setModalCerts(issued);
        }
        onRefreshJourney();
      } else {
        setSummaryMessage('تم حفظ المسودة بنجاح.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التلخيص.');
    } finally {
      setSummarySaving(false);
    }
  };

  const toggleFavorite = async () => {
    if (!story) return;
    if (isPreviewMode) {
      setPreviewNotice('وضع المعاينة: زر المفضلة للعرض فقط ولا يتم حفظه.');
      return;
    }
    const res = await apiFetch<{ isFavorite: boolean }>(`/api/student/stories/${story.id}/favorite`, {
      method: 'POST',
    });
    setProgress((prev) => (prev ? { ...prev, is_favorite: res.isFavorite } : prev));
  };

  const renderParagraphWithVocab = (text: string) => {
    const vocabList = story?.key_vocab || [];
    if (vocabList.length === 0) return text;

    const escaped = vocabList.map((v) => v.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(${escaped.join('|')})`, 'g');
    const parts = text.split(regex);

    return parts.map((part, idx) => {
      const match = vocabList.find((v) => v.word === part);
      if (!match) return <span key={idx}>{part}</span>;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => {
            setSelectedVocab(match);
            setVocabSavedMsg('');
          }}
          className="inline px-1 mx-0.5 rounded underline decoration-amber-600/70 decoration-2 underline-offset-4 bg-amber-500/15 hover:bg-amber-500/25 font-semibold cursor-pointer"
          title="اضغط لعرض معنى المفردة"
        >
          {part}
        </button>
      );
    });
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-slate-500">
        جاري تجهيز واجهة القصة والتحدي...
      </div>
    );
  }

  if (!story || !passport) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-sm text-red-700">{error || 'تعذر العثور على القصة.'}</p>
        <button
          type="button"
          onClick={() => onBackToPassport(passport?.id || 1)}
          className="px-4 py-2 text-sm font-semibold bg-slate-900 text-white rounded-xl cursor-pointer"
        >
          العودة
        </button>
      </div>
    );
  }

  const readDone = Boolean(isPreviewMode) || Boolean(progress?.reading_completed_at);
  const allQuestionsAnswered =
    Boolean(isPreviewMode) || questions.length === 0 || Object.keys(answers).length >= questions.length;
  const isPdfStory = story.story_mode === 'pdf' && Boolean(story.pdf_url);
  const isInteractiveLinkStory = story.story_mode === 'interactive_link' && Boolean(story.interactive_url);
  const isExternalMediaStory = isPdfStory || isInteractiveLinkStory;
  const hasTextParagraphs = paragraphs.some((p) => p.trim().length > 0);
  const maxReached = Math.max(progress?.max_paragraph_reached || 0, currentParagraph);
  const readPercent = isExternalMediaStory
    ? 100
    : Math.min(100, Math.round(((maxReached + 1) / totalParagraphs) * 100));
  const reachedFinalParagraph = isExternalMediaStory || maxReached >= totalParagraphs - 1 || viewMode === 'scroll';

  const encouragingPrompt = isExternalMediaStory
    ? readDone
      ? 'أحسنت! أتممت مطالعة القصة وأنت مستعد للتحدي الفكري.'
      : isPdfStory
      ? 'اقرأ ملف القصة (PDF) ثم اضغط «أتممت القراءة — انتقل للأسئلة».'
      : 'تصفّح القصة التفاعلية ثم اضغط «أتممت القراءة — انتقل للأسئلة».'
    : readPercent >= 95
    ? 'أحسنت! وصلت إلى نهاية القصة وأنت مستعد للتحدي الفكري.'
    : readPercent >= 60
    ? 'اقتربت من نهاية القصة، واصل القراءة بتركيز!'
    : readPercent >= 30
    ? 'لقد تقدمت في القراءة، اكتشف ما تخبئه الفقرات القادمة.'
    : 'ابدأ رحلتك داخل سطور القصة وتأمل أفكارها.';

  const readerSurfaceClass =
    readerTheme === 'night'
      ? 'bg-slate-900 text-slate-100 border-slate-800'
      : readerTheme === 'paper'
      ? 'bg-[#FCF9F2] text-slate-900 border-amber-200/70'
      : 'bg-white text-slate-900 border-slate-200';

  return (
    <>
      <div className={`max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 ${modalCerts ? 'no-print' : ''}`}>
      {/* Top Breadcrumb & Stage Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onBackToPassport(passport.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للجواز</span>
          </button>
          <div className="min-w-0">
            <p className="text-xs text-slate-500 truncate">{passport.title}</p>
            <h1 className="font-display font-bold text-base sm:text-lg text-slate-900 truncate">{story.title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFavorite}
            className={`p-2 rounded-lg border text-xs cursor-pointer ${
              progress?.is_favorite
                ? 'bg-rose-50 border-rose-200 text-rose-600'
                : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
            }`}
            title="إضافة إلى القصص المفضلة"
          >
            <Heart className={`w-4 h-4 ${progress?.is_favorite ? 'fill-current' : ''}`} />
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setStage('read')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                stage === 'read' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>١. القراءة</span>
            </button>
            <button
              type="button"
              disabled={!readDone}
              onClick={() => setStage('questions')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                stage === 'questions' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>٢. الأسئلة</span>
            </button>
            <button
              type="button"
              disabled={!readDone || !allQuestionsAnswered}
              onClick={() => setStage('summary')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                stage === 'summary' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>٣. التلخيص</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {previewNotice && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-950">
          {previewNotice}
        </div>
      )}

      {achievementBanner && (
        <div className="p-5 rounded-2xl bg-emerald-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-display font-bold text-base flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-300" />
              <span>إنجاز جديد في ملفك القرائي!</span>
            </p>
            <p className="text-xs text-emerald-100">
              {achievementBanner.newBadges.length > 0 && `أوسمة مكتسبة: ${achievementBanner.newBadges.join(' · ')} `}
              {achievementBanner.newCertificates.length > 0 &&
                `· شهادات صادرة: ${achievementBanner.newCertificates.join(' · ')}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {achievementBanner.issuedCertificates.length > 0 && (
              <button
                type="button"
                onClick={() => setModalCerts(achievementBanner.issuedCertificates)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white text-emerald-950 hover:bg-emerald-50 text-xs font-bold rounded-xl cursor-pointer"
              >
                <span>عرض وطباعة الشهادة</span>
              </button>
            )}
            {nextStory && (
              <button
                type="button"
                onClick={() => onOpenStory(nextStory.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl cursor-pointer"
              >
                <span>الانتقال إلى القصة التالية: {nextStory.title}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* STAGE 1: READING */}
      {stage === 'read' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {/* Reader Controls */}
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              {isExternalMediaStory ? (
                <>
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    {isPdfStory ? (
                      <>
                        <FileText className="w-4 h-4 text-rose-700" />
                        <span>قصة بصيغة ملف PDF</span>
                      </>
                    ) : (
                      <>
                        <Globe className="w-4 h-4 text-sky-700" />
                        <span>قصة تفاعلية عبر رابط خارجي</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canUseSpeech && hasTextParagraphs && (
                      <button
                        type="button"
                        onClick={handleToggleSpeech}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          isSpeaking
                            ? 'bg-sky-800 border-sky-900 text-white'
                            : 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100'
                        }`}
                        title="قراءة صوتية للنص المرفق"
                      >
                        {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        <span>{isSpeaking ? 'إيقاف القراءة' : 'استمع إلى القصة'}</span>
                      </button>
                    )}

                    <a
                      href={isPdfStory ? story.pdf_url : story.interactive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{isPdfStory ? 'فتح ملف PDF في نافذة مستقلة' : 'فتح القصة في نافذة مستقلة'}</span>
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFontSize((s) => Math.max(15, s - 2))}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      title="تصغير الخط"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-mono-num text-xs text-slate-600 px-1">{fontSize}px</span>
                    <button
                      type="button"
                      onClick={() => setFontSize((s) => Math.min(26, s + 2))}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      title="تكبير الخط"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReaderTheme('paper')}
                      className={`px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                        readerTheme === 'paper' ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold' : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      قراءة مريحة
                    </button>
                    <button
                      type="button"
                      onClick={() => setReaderTheme('light')}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        readerTheme === 'light' ? 'bg-slate-100 border-slate-400 text-slate-900' : 'border-slate-200 text-slate-600'
                      }`}
                      title="وضع نهاري"
                    >
                      <Sun className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReaderTheme('night')}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        readerTheme === 'night' ? 'bg-slate-900 border-slate-900 text-white' : 'border-slate-200 text-slate-600'
                      }`}
                      title="وضع ليلي"
                    >
                      <Moon className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {canUseSpeech && (
                      <button
                        type="button"
                        onClick={handleToggleSpeech}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          isSpeaking
                            ? 'bg-sky-800 border-sky-900 text-white'
                            : 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100'
                        }`}
                        title="قراءة صوتية للنص"
                      >
                        {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        <span>{isSpeaking ? 'إيقاف القراءة' : 'استمع إلى القصة'}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                      <button
                        type="button"
                        onClick={() => setViewMode('paged')}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          viewMode === 'paged' ? 'bg-white text-slate-900 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        فقرات متدرجة
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('scroll');
                          saveReadingProgress(totalParagraphs - 1, false);
                        }}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          viewMode === 'scroll' ? 'bg-white text-slate-900 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        النص كاملًا
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Progress Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-emerald-800">{encouragingPrompt}</span>
                <span className="font-mono-num font-semibold text-slate-700">
                  {readPercent}% · {savingProgress ? 'جاري الحفظ...' : 'محفوظ'}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-700 transition-all duration-300"
                  style={{ width: `${readPercent}%` }}
                />
              </div>
            </div>

            {/* Reading Canvas */}
            <article className={`border rounded-2xl p-6 sm:p-10 space-y-6 transition-colors ${readerSurfaceClass}`}>
              {story.cover_image && (
                <div className="rounded-xl overflow-hidden max-h-64 border border-black/10">
                  <img
                    src={story.cover_image}
                    alt={story.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-64 object-cover"
                  />
                </div>
              )}

              <header className="space-y-2 border-b border-current/10 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs opacity-70">
                  <span>{story.genre}</span>
                  <span>·</span>
                  <span>{story.author || 'فريق اللغة العربية'}</span>
                  <span>·</span>
                  <span>{story.estimated_minutes} دقائق قراءة</span>
                </div>
                <h2 className="font-display font-bold text-2xl sm:text-3xl">{story.title}</h2>
              </header>

              {isPdfStory ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950">
                    <span className="font-semibold">
                      يمكنك قراءة ملف القصة أدناه أو فتحه في نافذة مستقلة عند الحاجة.
                    </span>
                    <div className="flex items-center gap-2">
                      <a
                        href={story.pdf_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-rose-300 text-rose-900 font-bold rounded-lg hover:bg-rose-100"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح PDF</span>
                      </a>
                      <a
                        href={story.pdf_url}
                        download
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-800 text-white font-bold rounded-lg hover:bg-rose-900"
                      >
                        <span>تحميل الملف</span>
                      </a>
                    </div>
                  </div>

                  <iframe
                    src={story.pdf_url}
                    title={story.title}
                    className="w-full h-[70vh] min-h-[500px] rounded-xl border border-slate-200 bg-white"
                  />

                  {hasTextParagraphs && (
                    <div className="space-y-3 pt-3 border-t border-current/10">
                      <p className="text-xs font-bold opacity-75">ملخص أو نص مرفق للقصة:</p>
                      {paragraphs.map((para, idx) => (
                        <p key={idx} style={{ fontSize: `${fontSize}px`, lineHeight: 1.9 }}>
                          {renderParagraphWithVocab(para)}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="pt-4 border-t border-current/10 flex justify-end">
                    <button
                      type="button"
                      disabled={savingProgress}
                      onClick={() => saveReadingProgress(Math.max(0, totalParagraphs - 1), true)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{readDone ? 'الانتقال إلى الأسئلة' : 'أتممت القراءة — انتقل للأسئلة'}</span>
                    </button>
                  </div>
                </div>
              ) : isInteractiveLinkStory ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950">
                    <span className="font-semibold">
                      إذا لم يظهر الموقع التفاعلي داخل الإطار بسبب إعدادات الحماية الخارجية، افتح القصة في نافذة مستقلة ثم عد للإجابة عن الأسئلة.
                    </span>
                    <a
                      href={story.interactive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-800 hover:bg-sky-900 text-white font-bold rounded-lg shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>فتح القصة التفاعلية في نافذة مستقلة</span>
                    </a>
                  </div>

                  <iframe
                    src={story.interactive_url}
                    title={story.title}
                    className="w-full h-[70vh] min-h-[520px] rounded-xl border border-slate-200 bg-white"
                    allowFullScreen
                    allow="autoplay; fullscreen"
                  />

                  {hasTextParagraphs && (
                    <div className="space-y-3 pt-3 border-t border-current/10">
                      <p className="text-xs font-bold opacity-75">نص إرشادي مرفق للقصة:</p>
                      {paragraphs.map((para, idx) => (
                        <p key={idx} style={{ fontSize: `${fontSize}px`, lineHeight: 1.9 }}>
                          {renderParagraphWithVocab(para)}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="pt-4 border-t border-current/10 flex justify-end">
                    <button
                      type="button"
                      disabled={savingProgress}
                      onClick={() => saveReadingProgress(Math.max(0, totalParagraphs - 1), true)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{readDone ? 'الانتقال إلى الأسئلة' : 'أتممت القراءة — انتقل للأسئلة'}</span>
                    </button>
                  </div>
                </div>
              ) : viewMode === 'paged' ? (
                <div className="space-y-6">
                  <p className="text-xs opacity-60 font-mono-num">
                    الفقرة {currentParagraph + 1} من {totalParagraphs}
                  </p>
                  <p style={{ fontSize: `${fontSize}px`, lineHeight: 1.95 }} className="font-normal">
                    {renderParagraphWithVocab(paragraphs[currentParagraph] || '')}
                  </p>

                  <div className="flex items-center justify-between pt-4 border-t border-current/10">
                    <button
                      type="button"
                      disabled={currentParagraph === 0}
                      onClick={() => handleParagraphChange(currentParagraph - 1)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl border border-current/20 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>الفقرة السابقة</span>
                    </button>

                    {currentParagraph < totalParagraphs - 1 ? (
                      <button
                        type="button"
                        onClick={() => handleParagraphChange(currentParagraph + 1)}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-xl hover:bg-emerald-900 cursor-pointer"
                      >
                        <span>الفقرة التالية</span>
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => saveReadingProgress(totalParagraphs - 1, true)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{readDone ? 'الانتقال إلى الأسئلة' : 'أتممت القراءة — انتقل للأسئلة'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {paragraphs.map((para, idx) => (
                    <p key={idx} style={{ fontSize: `${fontSize}px`, lineHeight: 1.95 }}>
                      {renderParagraphWithVocab(para)}
                    </p>
                  ))}
                  <div className="pt-4 border-t border-current/10 flex justify-end">
                    <button
                      type="button"
                      disabled={!reachedFinalParagraph}
                      onClick={() => saveReadingProgress(totalParagraphs - 1, true)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{readDone ? 'الانتقال إلى الأسئلة' : 'أتممت القراءة — انتقل للأسئلة'}</span>
                    </button>
                  </div>
                </div>
              )}
            </article>
          </div>

          {/* Side Vocab Explorer */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-amber-700" />
                <span>مفردات مميزة في القصة</span>
              </h3>
              <p className="text-xs text-slate-500">
                اضغط على أي كلمة مسطّرة داخل النص أو اخترها هنا لحفظها في «كنز المفردات».
              </p>
              <div className="space-y-2">
                {(story.key_vocab || []).map((v) => (
                  <button
                    key={v.word}
                    type="button"
                    onClick={() => {
                      setSelectedVocab(v);
                      setVocabSavedMsg('');
                    }}
                    className={`w-full text-right p-3 rounded-xl border text-xs transition-colors cursor-pointer ${
                      selectedVocab?.word === v.word
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <p className="font-bold text-slate-900">{v.word}</p>
                    <p className="text-slate-600 mt-0.5">{v.meaning}</p>
                  </button>
                ))}
                {(story.key_vocab || []).length === 0 && (
                  <p className="text-xs text-slate-400">لا توجد مفردات مضافة لهذه القصة بعد.</p>
                )}
              </div>

              {selectedVocab && (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <p className="text-xs font-bold text-emerald-900">أضف «{selectedVocab.word}» إلى كنزك:</p>
                  <input
                    type="text"
                    value={vocabSentence}
                    onChange={(e) => setVocabSentence(e.target.value)}
                    placeholder="اكتب جملة من إنشائك توظف فيها الكلمة (اختياري)"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                  <button
                    type="button"
                    onClick={handleSaveVocabFromStory}
                    className="w-full py-2 px-3 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    حفظ في كنز المفردات
                  </button>
                  {vocabSavedMsg && <p className="text-xs text-emerald-700 font-medium">{vocabSavedMsg}</p>}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <h4 className="font-display font-bold text-xs text-slate-700">المهارات المستهدفة</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                {(story.target_skills || []).join(' · ') || 'الفهم والتحليل والتلخيص'}
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* STAGE 2: INTERACTIVE QUESTIONS */}
      {stage === 'questions' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900">التحدي الفكري — أسئلة الفهم والتحليل</h2>
              <p className="text-xs text-slate-600 mt-1">
                أجب عن جميع الأسئلة لتتعرف على نقاط القوة وتنتقل إلى ركن التلخيص الإلزامي.
              </p>
            </div>
            <div className="font-mono-num text-sm font-semibold text-emerald-800">
              المُجاب عليها: {Object.keys(answers).length} / {questions.length}
            </div>
          </div>

          <div className="space-y-4">
            {questions.map((q, idx) => {
              const saved = answers[q.id];
              const isMcq = q.options && q.options.length > 0;
              return (
                <div key={q.id} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      السؤال {idx + 1} · {QUESTION_TYPE_LABELS[q.question_type] || q.question_type} · {q.skill_tag}
                    </span>
                    <span>المستوى: {q.difficulty}</span>
                  </div>

                  <h3 className="font-display font-bold text-base sm:text-lg text-slate-900 leading-relaxed">
                    {q.prompt}
                  </h3>

                  {isMcq ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt) => {
                        const selected = draftAnswers[q.id] === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setDraftAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                            className={`text-right px-4 py-3 rounded-xl border text-sm transition-colors cursor-pointer ${
                              selected
                                ? 'bg-emerald-50 border-emerald-700 text-emerald-950 font-semibold'
                                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      rows={3}
                      value={draftAnswers[q.id] || ''}
                      onChange={(e) => setDraftAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder="اكتب إجابتك وتبريرك بوضوح..."
                      className="w-full p-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={submittingQ === q.id || !(draftAnswers[q.id] || '').trim()}
                      onClick={() => handleAnswerSubmit(q.id)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{saved ? 'تحديث الإجابة' : 'اعتماد الإجابة'}</span>
                    </button>
                    {saved && (
                      <span className="text-xs text-slate-500 font-mono-num">
                        المحاولات: {saved.attempts_count}
                      </span>
                    )}
                  </div>

                  {saved && (
                    <div
                      className={`p-4 rounded-xl border text-xs space-y-1.5 leading-relaxed ${
                        saved.is_correct
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                          : 'bg-amber-50 border-amber-200 text-amber-950'
                      }`}
                    >
                      <p className="font-bold">
                        {saved.is_correct ? 'صحيح — أحسنت!' : 'يحتاج إلى مراجعة'}
                      </p>
                      {saved.feedback_explanation && <p>{saved.feedback_explanation}</p>}
                      {saved.feedback_focus && (
                        <p className="opacity-85">
                          <strong>انتبه إلى:</strong> {saved.feedback_focus}
                        </p>
                      )}
                      {saved.model_answer && (
                        <p className="opacity-90 pt-1 border-t border-current/15">
                          <strong>نموذج استرشادي للمقارنة:</strong> {saved.model_answer}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStage('read')}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              مراجعة نص القصة
            </button>
            <button
              type="button"
              disabled={!allQuestionsAnswered}
              onClick={() => setStage('summary')}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xl disabled:opacity-45 cursor-pointer"
            >
              <span>الانتقال إلى ركن التلخيص الإلزامي</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 3: MANDATORY SUMMARY STUDIO */}
      {stage === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-xl text-slate-900">
                    ركن التلخيص — عبّر بأسلوبك الخاص
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    القصة: {story.title} · مستوى المساعدة: المرحلة {passport.summary_scaffolding_level}
                  </p>
                </div>
                <div className="font-mono-num text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700">
                  عدد الكلمات: {wordCount} / الحد الأدنى {summaryRules.minWords}
                </div>
              </div>

              {summary?.status === 'revision_requested' && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <p className="font-bold">طلب المعلم إعادة تحسين التلخيص:</p>
                  <p>{summary.teacher_feedback || 'يرجى مراجعة الملاحظات وتحسين الملخص ثم إعادة التسليم.'}</p>
                </div>
              )}

              {summary?.status === 'evaluated' && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-sm">تم تقييم ملخصك من قبل {summary.evaluated_by}</p>
                    <span className="font-mono-num text-base font-extrabold">
                      {summary.total_score} / {rubric.reduce((s, r) => s + r.maxScore, 0)}
                    </span>
                  </div>
                  {summary.strengths && (
                    <p>
                      <strong>نقاط القوة:</strong> {summary.strengths}
                    </p>
                  )}
                  {summary.improvements && (
                    <p>
                      <strong>جوانب التطوير:</strong> {summary.improvements}
                    </p>
                  )}
                  {summary.teacher_feedback && (
                    <p>
                      <strong>ملاحظة المعلم:</strong> {summary.teacher_feedback}
                    </p>
                  )}
                </div>
              )}

              {/* Progressive Scaffolding Hints */}
              {(passport.summary_hints || []).length > 0 && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Lightbulb className="w-4 h-4 text-amber-600" />
                    <span>توجيهات مساعدة في هذا الجواز:</span>
                  </p>
                  <ul className="space-y-1 text-xs text-slate-600 list-disc list-inside">
                    {passport.summary_hints.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}

              {pasteNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {pasteNotice}
                </div>
              )}

              <textarea
                rows={9}
                value={summaryText}
                readOnly={summary?.status === 'evaluated'}
                onChange={(e) => handleSummaryChange(e.target.value)}
                onPaste={(e) => {
                  if (summaryRules.preventPaste) {
                    e.preventDefault();
                    setPasteNotice('التدريب يعتمد على الكتابة الذاتية؛ اللصق غير متاح داخل صندوق التلخيص. اكتب ملخصك بأسلوبك الجميل.');
                  }
                }}
                onDrop={(e) => {
                  if (summaryRules.preventPaste) {
                    e.preventDefault();
                    setPasteNotice('سحب النص وإفلاته غير متاح هنا لتشجيعك على الصياغة الذاتية.');
                  }
                }}
                onContextMenu={(e) => {
                  if (summaryRules.preventPaste) {
                    e.preventDefault();
                    setPasteNotice('استخدم لوحة المفاتيح للكتابة والتحرير الطبيعي بأسلوبك الخاص.');
                  }
                }}
                placeholder="اكتب ملخص القصة بأسلوبك الخاص: ابدأ بالفكرة الرئيسة، ثم أهم الأحداث والشخصيات مترابطة، واختم بالقيمة أو العبرة المستفادة..."
                className="w-full p-4 text-sm leading-relaxed border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700 read-only:bg-slate-50"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  {summaryMessage && <span className="text-emerald-700 font-semibold">{summaryMessage}</span>}
                </div>

                {summary?.status !== 'evaluated' && (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={summarySaving}
                      onClick={() => handleSummaryAction('draft')}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      حفظ مسودة
                    </button>
                    <button
                      type="button"
                      disabled={summarySaving}
                      onClick={() => handleSummaryAction('submit')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>تسليم التلخيص وإتمام القصة</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {progress?.status === 'completed' && nextStory && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-emerald-700 font-semibold">القصة مكتملة</p>
                  <p className="font-display font-bold text-base text-slate-900">
                    جاهز للمحطة القادمة: {nextStory.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenStory(nextStory.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-xl hover:bg-emerald-900 cursor-pointer"
                >
                  <span>القصة التالية</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* 20-Point Rubric Sidebar */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display font-bold text-sm text-slate-900">معايير تقييم التلخيص</h3>
              <span className="font-mono-num text-xs font-bold text-emerald-800">
                {rubric.reduce((s, r) => s + r.maxScore, 0)} درجة
              </span>
            </div>
            <div className="space-y-3">
              {rubric.map((crit) => (
                <div key={crit.id} className="space-y-0.5 pb-2.5 border-b border-slate-100 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>{crit.name}</span>
                    <span className="font-mono-num text-emerald-800">{crit.maxScore}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">{crit.description}</p>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}
      </div>

      {modalCerts && studentMeta && (
        <CertificateModal
          certificates={modalCerts}
          student={studentMeta}
          initialIndex={
            modalCerts.findIndex((c) => c.cert_type === 'journey') >= 0
              ? modalCerts.findIndex((c) => c.cert_type === 'journey')
              : 0
          }
          onClose={() => setModalCerts(null)}
        />
      )}
    </>
  );
}
