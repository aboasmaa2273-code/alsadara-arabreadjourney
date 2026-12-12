import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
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
import { apiFetch, apiFetchCached, invalidateApiCache, prefetchApi, QUESTION_TYPE_LABELS } from '../lib/api';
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

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatArabicDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} ثانية`;
  if (secs === 0) return mins === 1 ? 'دقيقة واحدة' : mins === 2 ? 'دقيقتين' : `${mins} دقائق`;
  const minText = mins === 1 ? 'دقيقة' : mins === 2 ? 'دقيقتين' : `${mins} دقائق`;
  return `${minText} و${secs} ثانية`;
}

function normalizeClientEmbedUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) return clean;
  try {
    const u = new URL(clean);
    if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) {
      u.protocol = 'https:';
    }
    const host = u.hostname.toLowerCase();
    if (host === 'drive.google.com') {
      const fileMatch = /^\/file\/d\/([^/]+)/.exec(u.pathname);
      const fileId = fileMatch?.[1] || u.searchParams.get('id');
      if (fileId) return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
    }
    if (host === 'docs.google.com') {
      const docMatch = /^\/(document|presentation|spreadsheets)\/d\/([^/]+)/.exec(u.pathname);
      if (docMatch) return `https://docs.google.com/${docMatch[1]}/d/${encodeURIComponent(docMatch[2])}/preview`;
    }
    if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      const vId = u.searchParams.get('v');
      if (u.pathname === '/watch' && vId) return `https://www.youtube.com/embed/${encodeURIComponent(vId)}`;
      const shortsMatch = /^\/shorts\/([^/?#]+)/.exec(u.pathname);
      if (shortsMatch) return `https://www.youtube.com/embed/${encodeURIComponent(shortsMatch[1])}`;
    }
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/embed/${encodeURIComponent(id)}`;
    }
    if (host === 'vimeo.com' || host === 'www.vimeo.com') {
      const vm = /^\/(\d+)/.exec(u.pathname);
      if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
    }
    if ((host === 'www.canva.com' || host === 'canva.com') && u.pathname.includes('/design/')) {
      if (!u.searchParams.has('embed')) {
        u.searchParams.set('embed', '');
        return u.toString().replace(/embed=$/, 'embed');
      }
    }
    return u.toString();
  } catch {
    return clean;
  }
}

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

  // Reading integrity & timer state (shared across real student & preview simulation)
  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  const [requiredReadingSeconds, setRequiredReadingSeconds] = useState<number>(60);
  const [embedUrl, setEmbedUrl] = useState<string>('');
  const [embedBlocked, setEmbedBlocked] = useState<boolean>(false);
  const [forceShowBlockedIframe, setForceShowBlockedIframe] = useState<boolean>(false);
  const [elapsedReadingSeconds, setElapsedReadingSeconds] = useState<number>(0);
  const [visitedParagraphs, setVisitedParagraphs] = useState<number[]>([0]);
  const [listenedToEnd, setListenedToEnd] = useState(false);
  const [scrollReachedBottom, setScrollReachedBottom] = useState(false);
  const [previewReadDone, setPreviewReadDone] = useState(false);

  const autoSaveTimer = useRef<number | null>(null);
  const progressSaveTimer = useRef<number | null>(null);
  const readingTimerAnchorMs = useRef<number>(Date.now());
  const lastTimerSyncSecRef = useRef<number>(0);
  const speechAutoPlayRef = useRef<boolean>(false);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);

  const stopSpeech = () => {
    speechAutoPlayRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  useEffect(() => {
    return () => {
      if (progressSaveTimer.current) {
        window.clearTimeout(progressSaveTimer.current);
      }
      if (autoSaveTimer.current) {
        window.clearTimeout(autoSaveTimer.current);
      }
      speechAutoPlayRef.current = false;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    stopSpeech();
  }, [stage, storyId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setAchievementBanner(null);
    setModalCerts(null);

    type StoryPayload = {
      story: Story;
      passport: Passport;
      questions: Question[];
      answers: AnswerFeedbackState[];
      progress: StudentStoryProgress | null;
      summary: StudentSummary | null;
      nextStory: { id: number; title: string; slot_number: number } | null;
      rubric: RubricCriterion[];
      summaryRules: SummaryRules;
      readingConfig?: {
        pdfPageCount: number | null;
        requiredReadingSeconds: number;
        embedUrl?: string;
        embedBlocked?: boolean;
      };
      studentMeta?: CertificateHolderInfo & { default_school_name?: string };
    };

    const applyStoryData = (data: StoryPayload, isBackgroundRefresh = false) => {
      if (!active) return;
      setStory(data.story);
      setPassport(data.passport);
      setQuestions(data.questions);
      if (!isBackgroundRefresh) {
        setProgress(data.progress);
      }
      setSummary(data.summary);
      setNextStory(data.nextStory);
      setRubric(data.rubric);
      setSummaryRules(data.summaryRules);

      const pageCnt = data.readingConfig?.pdfPageCount ?? null;
      const reqSecs = Math.max(8, Number(data.readingConfig?.requiredReadingSeconds || 45));
      setPdfPageCount(pageCnt);
      setRequiredReadingSeconds(reqSecs);

      const fallbackRaw =
        data.story.story_mode === 'pdf' ? data.story.pdf_url || '' : data.story.interactive_url || '';
      setEmbedUrl(data.readingConfig?.embedUrl || normalizeClientEmbedUrl(fallbackRaw));
      setEmbedBlocked(Boolean(data.readingConfig?.embedBlocked));
      if (!isBackgroundRefresh) {
        setForceShowBlockedIframe(false);
      }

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

      if (!isBackgroundRefresh) {
        const ansMap: Record<number, AnswerFeedbackState> = {};
        const drafts: Record<number, string> = {};
        for (const a of data.answers) {
          ansMap[a.question_id] = a;
          drafts[a.question_id] = a.answer_text;
        }
        setAnswers(ansMap);
        setDraftAnswers(drafts);

        const initialPara = data.progress?.current_paragraph || 0;
        const maxReachedSaved = data.progress?.max_paragraph_reached || 0;
        setCurrentParagraph(initialPara);
        setSummaryText(data.summary?.content || '');

        const initialVisited: number[] = [];
        const totalP = Math.max(1, (data.story.paragraphs || []).length);
        for (let i = 0; i <= Math.min(totalP - 1, Math.max(0, maxReachedSaved)); i++) {
          initialVisited.push(i);
        }
        setVisitedParagraphs(initialVisited.length > 0 ? initialVisited : [0]);
        setListenedToEnd(Boolean(data.progress?.reading_completed_at));
        setScrollReachedBottom(Boolean(data.progress?.reading_completed_at));
        setPreviewReadDone(false);

        const alreadyCompleted = Boolean(data.progress?.reading_completed_at);
        const restoredElapsed = alreadyCompleted
          ? reqSecs
          : Math.min(
              Math.max(0, reqSecs - 1),
              Math.floor(((data.progress?.read_percent || 0) / 100) * reqSecs)
            );
        setElapsedReadingSeconds(restoredElapsed);
        readingTimerAnchorMs.current = Date.now() - restoredElapsed * 1000;
        lastTimerSyncSecRef.current = restoredElapsed;

        if (data.summary?.status === 'revision_requested') {
          setStage('summary');
        } else if (data.progress?.reading_completed_at && data.progress?.questions_completed_at) {
          setStage('summary');
        } else if (data.progress?.reading_completed_at) {
          setStage('questions');
        } else {
          setStage('read');
        }
      }

      if (data.nextStory?.id) {
        prefetchApi(`/api/student/stories/${data.nextStory.id}`);
      }
    };

    apiFetchCached<StoryPayload>(`/api/student/stories/${storyId}`, {
      ttlMs: 15_000,
      onFreshData: (fresh) => applyStoryData(fresh, true),
    })
      .then((data) => applyStoryData(data, false))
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
  const isPdfStory = story?.story_mode === 'pdf' && Boolean(story.pdf_url);
  const isInteractiveLinkStory = story?.story_mode === 'interactive_link' && Boolean(story.interactive_url);
  const isExternalMediaStory = isPdfStory || isInteractiveLinkStory;
  const readDoneState = isPreviewMode ? previewReadDone : Boolean(progress?.reading_completed_at);

  // Wall-clock reading timer (works even when opening PDF / external link in another tab)
  useEffect(() => {
    if (loading || !story || stage !== 'read' || readDoneState) return;
    readingTimerAnchorMs.current = Date.now() - elapsedReadingSeconds * 1000;
    const interval = window.setInterval(() => {
      const nextElapsed = Math.max(0, Math.floor((Date.now() - readingTimerAnchorMs.current) / 1000));
      setElapsedReadingSeconds(nextElapsed);

      if (
        !isPreviewMode &&
        isExternalMediaStory &&
        nextElapsed - lastTimerSyncSecRef.current >= 15
      ) {
        lastTimerSyncSecRef.current = nextElapsed;
        apiFetch<{ progress: StudentStoryProgress }>(
          `/api/student/stories/${story.id}/reading-progress`,
          {
            method: 'POST',
            body: JSON.stringify({
              currentParagraph: 0,
              markCompleted: false,
              elapsedSeconds: nextElapsed,
            }),
          }
        )
          .then((res) => {
            if (res?.progress) setProgress(res.progress);
          })
          .catch(() => {});
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [loading, story?.id, stage, readDoneState, isPreviewMode, isExternalMediaStory]);

  // Detect scrolling to the bottom in full-text scroll mode
  useEffect(() => {
    if (viewMode !== 'scroll' || isExternalMediaStory || stage !== 'read' || scrollReachedBottom) return;
    const el = scrollBottomRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setScrollReachedBottom(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setScrollReachedBottom(true);
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [viewMode, isExternalMediaStory, stage, scrollReachedBottom, story?.id]);

  const saveReadingProgress = async (
    targetParagraph: number,
    markCompleted = false,
    options?: { stayOnReadStage?: boolean; elapsedOverride?: number }
  ) => {
    if (!story) return;
    const effectiveElapsed = Math.max(
      elapsedReadingSeconds,
      options?.elapsedOverride ?? 0,
      Math.floor((Date.now() - readingTimerAnchorMs.current) / 1000)
    );

    if (isPreviewMode) {
      if (markCompleted) {
        setPreviewReadDone(true);
        setProgress((prev) => ({
          id: prev?.id || 0,
          student_id: prev?.student_id || 0,
          story_id: story.id,
          status: 'read_completed',
          current_paragraph: targetParagraph,
          max_paragraph_reached: Math.max(prev?.max_paragraph_reached || 0, targetParagraph),
          read_percent: 100,
          reading_completed_at: new Date().toISOString(),
          questions_score: prev?.questions_score || 0,
          questions_total: prev?.questions_total || 0,
          questions_completed_at: prev?.questions_completed_at || null,
          is_favorite: prev?.is_favorite || false,
          updated_at: new Date().toISOString(),
        }));
        if (!options?.stayOnReadStage) {
          setStage('questions');
        }
      }
      return;
    }

    if (markCompleted) {
      if (progressSaveTimer.current) {
        window.clearTimeout(progressSaveTimer.current);
        progressSaveTimer.current = null;
      }
      setSavingProgress(true);
      setError('');
    }
    try {
      const res = await apiFetch<{
        progress: StudentStoryProgress;
        reachedEnd: boolean;
        awardedNow: boolean;
      }>(`/api/student/stories/${story.id}/reading-progress`, {
        method: 'POST',
        body: JSON.stringify({
          currentParagraph: targetParagraph,
          markCompleted,
          elapsedSeconds: effectiveElapsed,
        }),
      });
      setProgress(res.progress);
      invalidateApiCache(`/api/student/stories/${story.id}`);
      if (markCompleted && res.reachedEnd) {
        onRefreshJourney();
        if (!options?.stayOnReadStage) {
          setStage('questions');
        }
      }
    } catch (err) {
      if (markCompleted) {
        setError(err instanceof Error ? err.message : 'تعذر حفظ تقدم القراءة.');
      }
    } finally {
      if (markCompleted) {
        setSavingProgress(false);
      }
    }
  };

  const handleParagraphChange = (nextIdx: number, fromSpeech = false) => {
    if (!fromSpeech && isSpeaking) {
      stopSpeech();
    }
    const bounded = Math.min(Math.max(0, nextIdx), totalParagraphs - 1);
    setCurrentParagraph(bounded);
    setVisitedParagraphs((prev) => (prev.includes(bounded) ? prev : [...prev, bounded]));
    setProgress((prev) => {
      const nextMax = Math.max(prev?.max_paragraph_reached || 0, bounded);
      const nextPercent =
        totalParagraphs === 1
          ? Math.max(prev?.read_percent || 0, 20)
          : Math.min(95, Math.round((nextMax / (totalParagraphs - 1)) * 90));
      if (!prev) {
        return {
          id: 0,
          student_id: 0,
          story_id: storyId,
          status: 'reading',
          current_paragraph: bounded,
          max_paragraph_reached: nextMax,
          read_percent: nextPercent,
          reading_completed_at: null,
          questions_score: 0,
          questions_total: 0,
          questions_completed_at: null,
          is_favorite: false,
          updated_at: new Date().toISOString(),
        };
      }
      return {
        ...prev,
        current_paragraph: bounded,
        max_paragraph_reached: nextMax,
        read_percent: prev.reading_completed_at ? 100 : Math.max(prev.read_percent || 0, nextPercent),
      };
    });
    if (isPreviewMode) return;
    if (progressSaveTimer.current) window.clearTimeout(progressSaveTimer.current);
    progressSaveTimer.current = window.setTimeout(() => {
      void saveReadingProgress(bounded, false);
    }, 450);
  };

  const canUseSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const speakParagraphAt = (idx: number, mode: 'paged' | 'scroll') => {
    if (!canUseSpeech) return;
    const textToRead = mode === 'paged' ? paragraphs[idx] || '' : paragraphs.join(' ');
    if (!textToRead.trim()) {
      stopSpeech();
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.lang = 'ar-AE';
    utterance.rate = studentMeta?.track === 'hemam' ? 0.9 : 0.95;
    const voices = window.speechSynthesis.getVoices();
    const arVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arVoice) utterance.voice = arVoice;

    utterance.onend = () => {
      if (!speechAutoPlayRef.current) return;
      if (mode === 'paged' && idx < totalParagraphs - 1) {
        const nextIdx = idx + 1;
        handleParagraphChange(nextIdx, true);
        speakParagraphAt(nextIdx, 'paged');
      } else {
        speechAutoPlayRef.current = false;
        setIsSpeaking(false);
        setListenedToEnd(true);
        setScrollReachedBottom(true);
        if (!isExternalMediaStory) {
          void saveReadingProgress(totalParagraphs - 1, true, { stayOnReadStage: true });
        }
      }
    };
    utterance.onerror = () => {
      speechAutoPlayRef.current = false;
      setIsSpeaking(false);
    };
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleToggleSpeech = () => {
    if (!canUseSpeech) return;
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    speechAutoPlayRef.current = true;
    const activeMode: 'paged' | 'scroll' = isExternalMediaStory ? 'scroll' : viewMode;
    speakParagraphAt(currentParagraph, activeMode);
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 animate-pulse">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 h-16 flex items-center justify-between">
          <div className="h-5 w-48 bg-slate-200 rounded" />
          <div className="h-8 w-64 bg-slate-100 rounded-xl" />
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <div className="h-6 w-2/3 bg-slate-200 rounded" />
          <div className="h-4 w-1/3 bg-slate-100 rounded" />
          <div className="space-y-2.5 pt-4">
            <div className="h-4 w-full bg-slate-100 rounded" />
            <div className="h-4 w-11/12 bg-slate-100 rounded" />
            <div className="h-4 w-4/5 bg-slate-100 rounded" />
          </div>
        </div>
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

  const readDone = readDoneState;
  const allQuestionsAnswered =
    questions.length === 0 || Object.keys(answers).length >= questions.length;
  const hasTextParagraphs = paragraphs.some((p) => p.trim().length > 0);
  const maxReached = Math.max(progress?.max_paragraph_reached || 0, currentParagraph);
  const visitedSet = new Set(visitedParagraphs);
  const remainingExternalSeconds = Math.max(0, requiredReadingSeconds - elapsedReadingSeconds);
  const singleOrScrollMinSeconds = Math.max(8, Math.min(requiredReadingSeconds, 18));
  const scrollTimerSatisfied = elapsedReadingSeconds >= singleOrScrollMinSeconds;

  const reachedFinalParagraph = isExternalMediaStory
    ? readDone || remainingExternalSeconds === 0
    : readDone ||
      listenedToEnd ||
      (totalParagraphs === 1
        ? scrollTimerSatisfied
        : viewMode === 'paged'
        ? maxReached >= totalParagraphs - 1 && visitedSet.size >= totalParagraphs
        : scrollReachedBottom && scrollTimerSatisfied);

  const readPercent = readDone
    ? 100
    : isExternalMediaStory
    ? Math.min(99, Math.round((elapsedReadingSeconds / Math.max(1, requiredReadingSeconds)) * 100))
    : totalParagraphs === 1
    ? Math.min(95, Math.round((elapsedReadingSeconds / singleOrScrollMinSeconds) * 95))
    : viewMode === 'scroll'
    ? Math.min(
        95,
        Math.round(
          ((scrollReachedBottom ? 0.5 : 0.15) +
            0.5 * Math.min(1, elapsedReadingSeconds / singleOrScrollMinSeconds)) *
            95
        )
      )
    : Math.min(95, Math.round((maxReached / Math.max(1, totalParagraphs - 1)) * 90));

  const encouragingPrompt = readDone
    ? 'أحسنت! أتممت مطالعة القصة وأنت مستعد للتحدي الفكري.'
    : isExternalMediaStory
    ? remainingExternalSeconds > 0
      ? isPdfStory
        ? `طالع صفحات القصة${pdfPageCount ? ` (${pdfPageCount} صفحة)` : ''} بتأنٍّ؛ يُفتح التحدي الفكري خلال ${formatClock(remainingExternalSeconds)}.`
        : `تصفّح القصة التفاعلية بتأنٍّ؛ يُفتح التحدي الفكري خلال ${formatClock(remainingExternalSeconds)}.`
      : 'أتممت زمن المطالعة المقدر! اضغط «أتممت القراءة — انتقل للأسئلة» للبدء.'
    : reachedFinalParagraph
    ? 'وصلت إلى نهاية القصة — اضغط «أتممت القراءة — انتقل للأسئلة» للبدء في التحدي الفكري.'
    : readPercent >= 60
    ? 'اقتربت من نهاية القصة، واصل القراءة بتركيز!'
    : readPercent >= 25
    ? 'لقد تقدمت في القراءة، اكتشف ما تخبئه الصفحات القادمة.'
    : 'ابدأ رحلتك داخل سطور القصة وتأمل أفكارها عبر تقليب صفحاتها أو الاستماع إليها.';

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

      {isPreviewMode && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {previewNotice ||
              'وضع معاينة صفحة الطالب: تحاكي المنصة تجربة الطالب الحقيقية خطوة بخطوة ولا يتم حفظ بيانات في قاعدة الطلبة.'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {stage !== 'questions' && (
              <button
                type="button"
                onClick={() => setStage('questions')}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 font-bold text-[11px] text-amber-950 cursor-pointer"
              >
                معاينة الأسئلة مباشرة
              </button>
            )}
            {stage !== 'summary' && (
              <button
                type="button"
                onClick={() => setStage('summary')}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 font-bold text-[11px] text-amber-950 cursor-pointer"
              >
                معاينة التلخيص مباشرة
              </button>
            )}
          </div>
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
                          stopSpeech();
                          setViewMode('scroll');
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
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={`font-semibold ${readDone ? 'text-emerald-800' : 'text-slate-700'}`}>
                  {encouragingPrompt}
                </span>
                <span className="font-mono-num font-semibold text-slate-700 shrink-0">
                  {readPercent}% · {savingProgress ? 'جاري الحفظ...' : isPreviewMode ? 'معاينة' : 'محفوظ'}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${readDone ? 'bg-emerald-700' : 'bg-amber-600'}`}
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
                (() => {
                  const activePdfSrc = embedUrl || normalizeClientEmbedUrl(story.pdf_url || '');
                  const showPdfFrame = !embedBlocked || forceShowBlockedIframe;
                  return (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950">
                        <div className="space-y-1">
                          <p className="font-semibold">
                            اقرأ ملف القصة بتأنٍّ لإتقان الإجابة عن الأسئلة والتلخيص؛ تم احتساب الزمن المناسب للمطالعة.
                          </p>
                          <p className="text-[11px] font-bold text-rose-800 flex flex-wrap items-center gap-2">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            {pdfPageCount ? <span>عدد الصفحات: {pdfPageCount} صفحة ·</span> : null}
                            <span>المدة المقدرة للقراءة: {formatArabicDuration(requiredReadingSeconds)}</span>
                            {!readDone && remainingExternalSeconds > 0 && (
                              <span className="font-mono-num px-2 py-0.5 rounded bg-white border border-rose-200">
                                المتبقي: {formatClock(remainingExternalSeconds)}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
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

                      {showPdfFrame ? (
                        <div className="space-y-2">
                          <iframe
                            src={activePdfSrc}
                            title={story.title}
                            referrerPolicy={activePdfSrc.startsWith('/') ? undefined : 'no-referrer'}
                            className="w-full h-[70vh] min-h-[500px] rounded-xl border border-slate-200 bg-white"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                            <span>إذا لم يظهر الملف داخل الإطار، افتحه عبر زر «فتح PDF» بالأعلى أو استخدم بطاقة الفتح المباشر.</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEmbedBlocked(true);
                                setForceShowBlockedIframe(false);
                              }}
                              className="font-semibold text-rose-800 hover:underline cursor-pointer"
                            >
                              إخفاء الإطار وعرض بطاقة الفتح المباشر
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 via-white to-amber-50 p-6 sm:p-8 text-center space-y-4">
                          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-100 text-rose-800 flex items-center justify-center">
                            <FileText className="w-6 h-6" />
                          </div>
                          <div className="space-y-1.5 max-w-xl mx-auto">
                            <h3 className="font-display font-bold text-base sm:text-lg text-slate-900">
                              ملف القصة جاهز للقراءة في نافذة واضحة
                            </h3>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              الموقع المستضيف لملف PDF يمنع العرض المضمّن داخل المنصة؛ اضغط على الزر أدناه لقراءة القصة كاملة ثم عد لإكمال الأسئلة والتلخيص.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                            <a
                              href={story.pdf_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-800 hover:bg-rose-900 text-white text-xs sm:text-sm font-bold rounded-xl"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span>افتح ملف القصة الآن</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => setForceShowBlockedIframe(true)}
                              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
                            >
                              محاولة العرض داخل الصفحة
                            </button>
                          </div>
                        </div>
                      )}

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

                      <div className="pt-4 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
                        {!readDone && remainingExternalSeconds > 0 ? (
                          <p className="text-xs text-slate-600 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-700" />
                            <span>
                              سيُفتح زر الانتقال للأسئلة تلقائيًا بعد إتمام وقت القراءة المتبقي ({formatClock(remainingExternalSeconds)}).
                            </span>
                          </p>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          disabled={savingProgress || (!readDone && remainingExternalSeconds > 0)}
                          onClick={() => saveReadingProgress(Math.max(0, totalParagraphs - 1), true)}
                          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {readDone
                              ? 'الانتقال إلى الأسئلة'
                              : remainingExternalSeconds > 0
                              ? `انتظر ${formatClock(remainingExternalSeconds)} لإتمام القراءة`
                              : 'أتممت القراءة — انتقل للأسئلة'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : isInteractiveLinkStory ? (
                (() => {
                  const activeInteractiveSrc = embedUrl || normalizeClientEmbedUrl(story.interactive_url || '');
                  const showInteractiveFrame = !embedBlocked || forceShowBlockedIframe;
                  return (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950">
                        <div className="space-y-1">
                          <p className="font-semibold">
                            {showInteractiveFrame
                              ? 'اقرأ القصة التفاعلية كاملة بتأنٍّ؛ وإذا منع الموقع العرض داخل الإطار افتحها في نافذة مستقلة ثم عد لاستكمال التحدي الفكري.'
                              : 'افتح القصة التفاعلية للقراءة والاستماع في نافذة واضحة، أو اقرأ النص المرفق واستمع إليه مباشرة أدناه.'}
                          </p>
                          <p className="text-[11px] font-bold text-sky-800 flex flex-wrap items-center gap-2">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>المدة المقدرة للمطالعة: {formatArabicDuration(requiredReadingSeconds)}</span>
                            {!readDone && remainingExternalSeconds > 0 && (
                              <span className="font-mono-num px-2 py-0.5 rounded bg-white border border-sky-200">
                                المتبقي: {formatClock(remainingExternalSeconds)}
                              </span>
                            )}
                          </p>
                        </div>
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

                      {!showInteractiveFrame && hasTextParagraphs && (
                        <div className="space-y-3 p-5 rounded-xl bg-white/80 border border-current/10">
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-current/10">
                            <p className="text-xs font-bold text-emerald-900">نص القصة للقراءة والاستماع:</p>
                            {canUseSpeech && (
                              <button
                                type="button"
                                onClick={handleToggleSpeech}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                  isSpeaking
                                    ? 'bg-sky-800 border-sky-900 text-white'
                                    : 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100'
                                }`}
                              >
                                {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                <span>{isSpeaking ? 'إيقاف الصوت' : 'استمع الآن'}</span>
                              </button>
                            )}
                          </div>
                          {paragraphs.map((para, idx) => (
                            <p key={idx} style={{ fontSize: `${fontSize}px`, lineHeight: 1.9 }}>
                              {renderParagraphWithVocab(para)}
                            </p>
                          ))}
                        </div>
                      )}

                      {showInteractiveFrame ? (
                        <div className="space-y-2">
                          <iframe
                            src={activeInteractiveSrc}
                            title={story.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-[70vh] min-h-[520px] rounded-xl border border-slate-200 bg-white"
                            allowFullScreen
                            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                            <span>إذا ظهر مربع رمادي أو تعذر عرض الموقع داخل الصفحة، اضغط على زر «فتح القصة التفاعلية في نافذة مستقلة» بالأعلى.</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEmbedBlocked(true);
                                setForceShowBlockedIframe(false);
                              }}
                              className="font-semibold text-sky-800 hover:underline cursor-pointer"
                            >
                              إخفاء الإطار وعرض بطاقة الفتح المباشر
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-emerald-50 p-6 sm:p-8 text-center space-y-4">
                          <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-100 text-sky-800 flex items-center justify-center">
                            <Globe className="w-6 h-6" />
                          </div>
                          <div className="space-y-1.5 max-w-xl mx-auto">
                            <h3 className="font-display font-bold text-base sm:text-lg text-slate-900">
                              افتح القصة التفاعلية للقراءة والاستماع
                            </h3>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              الموقع المستضيف لهذه القصة لا يسمح بعرضه داخل إطار مضمّن؛ اضغط على الزر أدناه لفتح القصة كاملة بالصوت والصورة في نافذة جديدة، ثم عد لإتمام الأسئلة والتلخيص.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                            <a
                              href={story.interactive_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs sm:text-sm font-bold rounded-xl"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span>افتح القصة الآن للقراءة والاستماع</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => setForceShowBlockedIframe(true)}
                              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
                            >
                              محاولة العرض داخل الإطار
                            </button>
                          </div>
                        </div>
                      )}

                      {showInteractiveFrame && hasTextParagraphs && (
                        <div className="space-y-3 pt-3 border-t border-current/10">
                          <p className="text-xs font-bold opacity-75">نص إرشادي مرفق للقصة:</p>
                          {paragraphs.map((para, idx) => (
                            <p key={idx} style={{ fontSize: `${fontSize}px`, lineHeight: 1.9 }}>
                              {renderParagraphWithVocab(para)}
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="pt-4 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
                        {!readDone && remainingExternalSeconds > 0 ? (
                          <p className="text-xs text-slate-600 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-700" />
                            <span>
                              سيُفتح زر الانتقال للأسئلة بعد إتمام وقت القراءة المتبقي ({formatClock(remainingExternalSeconds)}).
                            </span>
                          </p>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          disabled={savingProgress || (!readDone && remainingExternalSeconds > 0)}
                          onClick={() => saveReadingProgress(Math.max(0, totalParagraphs - 1), true)}
                          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {readDone
                              ? 'الانتقال إلى الأسئلة'
                              : remainingExternalSeconds > 0
                              ? `انتظر ${formatClock(remainingExternalSeconds)} لإتمام القراءة`
                              : 'أتممت القراءة — انتقل للأسئلة'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()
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
                        disabled={savingProgress || !reachedFinalParagraph}
                        onClick={() => saveReadingProgress(totalParagraphs - 1, true)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {readDone
                            ? 'الانتقال إلى الأسئلة'
                            : !reachedFinalParagraph && totalParagraphs === 1
                            ? `تابع القراءة (${formatClock(Math.max(1, singleOrScrollMinSeconds - elapsedReadingSeconds))})`
                            : 'أتممت القراءة — انتقل للأسئلة'}
                        </span>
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
                  <div ref={scrollBottomRef} className="h-1" />
                  <div className="pt-4 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
                    {!reachedFinalParagraph ? (
                      <p className="text-xs opacity-75">
                        اقرأ القصة حتى نهايتها (أو استمع إليها كاملة) لفتح زر الانتقال للأسئلة.
                      </p>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={savingProgress || !reachedFinalParagraph}
                      onClick={() => saveReadingProgress(totalParagraphs - 1, true)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
