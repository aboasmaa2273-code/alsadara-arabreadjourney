export type UserRole = 'student' | 'teacher' | 'leadership' | 'admin';

export interface TeamMember {
  id: string;
  role: string;
  name: string;
}

export interface SectionConfig {
  key: string;
  label: string;
  visible: boolean;
  order: number;
}

export interface RubricCriterion {
  id: string;
  name: string;
  maxScore: number;
  description: string;
}

export interface SummaryRules {
  minWords: number;
  maxWords: number;
  allowRevisionRequest: boolean;
  preventPaste: boolean;
}

export interface PointsConfig {
  readingComplete: number;
  correctAnswer: number;
  summarySubmit: number;
  vocabAdd: number;
  passportComplete: number;
}

export interface CompletionRules {
  minReadPercent: number;
  requireQuestions: boolean;
  requireSummary: boolean;
}

export interface PlatformSettings {
  platform_name: string;
  hero_title: string;
  hero_subtitle: string;
  hero_welcome: string;
  hero_cta_text: string;
  hero_image_url: string;
  hero_image_position: 'left' | 'right' | 'banner';
  hero_image_fit: 'cover' | 'contain';
  logo_url: string;
  primary_color: string;
  accent_color: string;
  school_name: string;
  about_text: string;
  team_members: TeamMember[];
  sections_config: SectionConfig[];
  summary_rubric: RubricCriterion[];
  summary_rules: SummaryRules;
  points_config: PointsConfig;
  completion_rules: CompletionRules;
  classroom_sections: string[];
}

export interface Grade {
  id: number;
  name: string;
  level_order: number;
  is_active: boolean;
  description: string;
}

export interface Passport {
  id: number;
  grade_id: number;
  title: string;
  badge_label?: string;
  color: string;
  icon: string;
  description: string;
  difficulty: string;
  target_skills: string[];
  order_index: number;
  is_open: boolean;
  is_hidden?: boolean;
  unlock_condition_min_stories: number;
  reward_title: string;
  summary_scaffolding_level: number;
  summary_hints: string[];
  track?: 'general' | 'hemam';
  published_count?: number;
  total_slots?: number;
  completed_count?: number;
  progress_percent?: number;
  status_for_student?: 'locked' | 'available' | 'completed';
}

export interface KeyVocabItem {
  word: string;
  meaning: string;
}

export type StoryStatus = 'published' | 'draft' | 'hidden';
export type StudentStoryStage =
  | 'not_started'
  | 'reading'
  | 'read_completed'
  | 'questions_completed'
  | 'summary_completed'
  | 'completed';

export interface Story {
  id: number;
  grade_id: number;
  passport_id: number;
  slot_number: number;
  title: string;
  author: string;
  genre: string;
  difficulty: string;
  summary_brief: string;
  cover_image: string;
  target_skills: string[];
  estimated_minutes: number;
  paragraphs: string[];
  key_vocab: KeyVocabItem[];
  story_mode: 'traditional' | 'pdf' | 'interactive_link' | 'interactive_branching';
  pdf_url?: string;
  interactive_url?: string;
  interactive_nodes: Record<string, unknown>[];
  status: StoryStatus;
  reading_requirement: string;
  question_count?: number;
  student_progress?: StudentStoryProgress | null;
}

export interface Question {
  id: number;
  story_id: number;
  order_index: number;
  question_type: string;
  prompt: string;
  options: string[];
  correct_answer: string;
  model_answer: string;
  feedback_explanation: string;
  feedback_focus: string;
  skill_tag: string;
  difficulty: string;
  is_active: boolean;
}

export interface StudentStoryProgress {
  id: number;
  student_id: number;
  story_id: number;
  status: StudentStoryStage;
  current_paragraph: number;
  max_paragraph_reached: number;
  read_percent: number;
  reading_completed_at: string | null;
  questions_score: number;
  questions_total: number;
  questions_completed_at: string | null;
  is_favorite: boolean;
  updated_at: string;
}

export interface StudentAnswer {
  id: number;
  student_id: number;
  story_id: number;
  question_id: number;
  answer_text: string;
  is_correct: number;
  attempts_count: number;
  updated_at: string;
}

export interface SummaryEvaluationHistory {
  evaluated_at: string;
  evaluated_by: string;
  total_score: number;
  teacher_scores: Record<string, number>;
  strengths: string;
  improvements: string;
  teacher_feedback: string;
  status: string;
}

export interface StudentSummary {
  id: number;
  student_id: number;
  story_id: number;
  story_title?: string;
  passport_title?: string;
  student_name?: string;
  grade_name?: string;
  section?: string;
  school_name?: string;
  is_external?: boolean;
  content: string;
  word_count: number;
  status: 'draft' | 'submitted' | 'evaluated' | 'revision_requested';
  started_at: string | null;
  submitted_at: string | null;
  edit_count: number;
  teacher_scores: Record<string, number>;
  total_score: number | null;
  strengths: string;
  improvements: string;
  teacher_feedback: string;
  evaluated_by: string;
  evaluated_at: string | null;
  history: SummaryEvaluationHistory[];
}

export interface VocabularyItem {
  id: number;
  student_id: number;
  story_id: number | null;
  story_title?: string;
  word: string;
  meaning: string;
  context_quote: string;
  student_sentence: string;
  created_at: string;
}

export interface Badge {
  id: number;
  title: string;
  description: string;
  icon: string;
  color: string;
  criteria_type: string;
  criteria_value: number;
  points_reward: number;
  is_active: boolean;
  awarded_at?: string;
}

export interface Certificate {
  id: number;
  student_id: number;
  cert_type: 'passport' | 'journey' | 'excellence' | 'skill';
  title: string;
  achievement_name: string;
  grade_name: string;
  issued_at: string;
  verification_code: string;
}

export interface SessionUser {
  role: UserRole;
  userId: number;
  name: string;
  gradeId?: number;
  gradeName?: string;
  section?: string;
  schoolName?: string;
  schoolPhone?: string | null;
  parentPhone?: string | null;
  isExternal?: boolean;
  studentNumber?: string | null;
  accessCode?: string | null;
  track?: 'general' | 'hemam';
  isParticipant?: boolean;
  canEditContent?: boolean;
  specialty?: string;
}
