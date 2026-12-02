import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: integer('id').primaryKey(),
  platform_name: text('platform_name').notNull(),
  hero_title: text('hero_title').notNull(),
  hero_subtitle: text('hero_subtitle').notNull(),
  hero_welcome: text('hero_welcome').notNull(),
  hero_cta_text: text('hero_cta_text').notNull(),
  hero_image_url: text('hero_image_url').notNull(),
  hero_image_position: text('hero_image_position').notNull().default('left'),
  hero_image_fit: text('hero_image_fit').notNull().default('cover'),
  logo_url: text('logo_url').notNull().default(''),
  primary_color: text('primary_color').notNull().default('#0F5132'),
  accent_color: text('accent_color').notNull().default('#B45309'),
  school_name: text('school_name').notNull(),
  about_text: text('about_text').notNull(),
  team_members: text('team_members').notNull(),
  sections_config: text('sections_config').notNull(),
  summary_rubric: text('summary_rubric').notNull(),
  summary_rules: text('summary_rules').notNull(),
  points_config: text('points_config').notNull(),
  completion_rules: text('completion_rules').notNull(),
  classroom_sections: text('classroom_sections').notNull().default('["1","2","3","4","5","6","7"]'),
  admin_passcode_hash: text('admin_passcode_hash'),
  gas_webapp_url: text('gas_webapp_url').notNull().default(''),
  gas_sync_secret_hash: text('gas_sync_secret_hash').notNull().default(''),
  gas_auto_sync: integer('gas_auto_sync').notNull().default(1),
  gas_last_synced_at: text('gas_last_synced_at').notNull().default(''),
  github_repo: text('github_repo').notNull().default(''),
  github_branch: text('github_branch').notNull().default('main'),
  github_backup_path: text('github_backup_path').notNull().default('backups/platform-data.json'),
  github_auto_sync: integer('github_auto_sync').notNull().default(1),
  github_last_synced_at: text('github_last_synced_at').notNull().default(''),
  last_sync_event: text('last_sync_event').notNull().default(''),
  google_spreadsheet_id: text('google_spreadsheet_id').notNull().default(''),
  google_spreadsheet_title: text('google_spreadsheet_title').notNull().default(''),
  google_spreadsheet_url: text('google_spreadsheet_url').notNull().default(''),
});

export const grades = pgTable('grades', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  level_order: integer('level_order').notNull().default(1),
  is_active: integer('is_active').notNull().default(1),
  description: text('description').notNull().default(''),
  created_at: timestamp('created_at').defaultNow().notNull(),
});

export const passports = pgTable(
  'passports',
  {
    id: serial('id').primaryKey(),
    grade_id: integer('grade_id')
      .notNull()
      .references(() => grades.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    badge_label: text('badge_label').notNull().default(''),
    color: text('color').notNull().default('#0F5132'),
    icon: text('icon').notNull().default('compass'),
    description: text('description').notNull().default(''),
    difficulty: text('difficulty').notNull().default('مبتدئ'),
    target_skills: text('target_skills').notNull().default('[]'),
    order_index: integer('order_index').notNull().default(1),
    is_open: integer('is_open').notNull().default(1),
    is_hidden: integer('is_hidden').notNull().default(0),
    unlock_condition_min_stories: integer('unlock_condition_min_stories').notNull().default(0),
    reward_title: text('reward_title').notNull().default(''),
    summary_scaffolding_level: integer('summary_scaffolding_level').notNull().default(1),
    summary_hints: text('summary_hints').notNull().default('[]'),
    track: text('track').notNull().default('general'),
  },
  (t) => [index('idx_passports_grade_track').on(t.grade_id, t.track, t.order_index)]
);

export const stories = pgTable(
  'stories',
  {
    id: serial('id').primaryKey(),
    grade_id: integer('grade_id')
      .notNull()
      .references(() => grades.id, { onDelete: 'cascade' }),
    passport_id: integer('passport_id')
      .notNull()
      .references(() => passports.id, { onDelete: 'cascade' }),
    slot_number: integer('slot_number').notNull().default(1),
    title: text('title').notNull(),
    author: text('author').notNull().default(''),
    genre: text('genre').notNull().default('قصة تربوية'),
    difficulty: text('difficulty').notNull().default('مبتدئ'),
    summary_brief: text('summary_brief').notNull().default(''),
    cover_image: text('cover_image').notNull().default(''),
    target_skills: text('target_skills').notNull().default('[]'),
    estimated_minutes: integer('estimated_minutes').notNull().default(5),
    paragraphs: text('paragraphs').notNull().default('[]'),
    key_vocab: text('key_vocab').notNull().default('[]'),
    story_mode: text('story_mode').notNull().default('traditional'),
    pdf_url: text('pdf_url').notNull().default(''),
    interactive_url: text('interactive_url').notNull().default(''),
    interactive_nodes: text('interactive_nodes').notNull().default('[]'),
    status: text('status').notNull().default('draft'),
    reading_requirement: text('reading_requirement').notNull().default('reach_end'),
    created_at: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_stories_passport_status').on(t.passport_id, t.status, t.slot_number)]
);

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    story_id: integer('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    order_index: integer('order_index').notNull().default(1),
    question_type: text('question_type').notNull().default('mcq'),
    prompt: text('prompt').notNull(),
    options: text('options').notNull().default('[]'),
    correct_answer: text('correct_answer').notNull().default(''),
    model_answer: text('model_answer').notNull().default(''),
    feedback_explanation: text('feedback_explanation').notNull().default(''),
    feedback_focus: text('feedback_focus').notNull().default(''),
    skill_tag: text('skill_tag').notNull().default('الفهم القرائي'),
    difficulty: text('difficulty').notNull().default('مبتدئ'),
    is_active: integer('is_active').notNull().default(1),
  },
  (t) => [index('idx_questions_story').on(t.story_id, t.is_active)]
);

export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    full_name: text('full_name').notNull(),
    grade_id: integer('grade_id')
      .notNull()
      .references(() => grades.id, { onDelete: 'cascade' }),
    section: text('section').notNull(),
    pin_hash: text('pin_hash').notNull(),
    student_number: text('student_number'),
    school_name: text('school_name').notNull().default(''),
    school_phone: text('school_phone').notNull().default(''),
    parent_phone: text('parent_phone').notNull().default(''),
    is_external: integer('is_external').notNull().default(0),
    access_code: text('access_code'),
    track: text('track').notNull().default('general'),
    is_participant: integer('is_participant').notNull().default(0),
    stars: integer('stars').notNull().default(0),
    points: integer('points').notNull().default(0),
    last_active_at: timestamp('last_active_at').defaultNow().notNull(),
    created_at: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('idx_students_identity').on(t.full_name, t.grade_id, t.section),
    index('idx_students_number').on(t.student_number),
    index('idx_students_access_code').on(t.access_code),
  ]
);

export const teachers = pgTable('teachers', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  full_name: text('full_name').notNull(),
  password_hash: text('password_hash').notNull(),
  specialty: text('specialty').notNull().default('معلم'),
  assigned_grades: text('assigned_grades').notNull().default('[]'),
  assigned_sections: text('assigned_sections').notNull().default('[]'),
  can_edit_content: integer('can_edit_content').notNull().default(0),
  is_active: integer('is_active').notNull().default(1),
  created_at: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  token_hash: text('token_hash').primaryKey(),
  role: text('role').notNull(),
  user_id: integer('user_id').notNull(),
  user_name: text('user_name').notNull(),
  grade_id: integer('grade_id'),
  section: text('section'),
  can_edit_content: integer('can_edit_content').notNull().default(0),
  expires_at: text('expires_at').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
});

export const studentStoryProgress = pgTable(
  'student_story_progress',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    story_id: integer('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('not_started'),
    current_paragraph: integer('current_paragraph').notNull().default(0),
    max_paragraph_reached: integer('max_paragraph_reached').notNull().default(0),
    read_percent: integer('read_percent').notNull().default(0),
    reading_completed_at: text('reading_completed_at'),
    questions_score: integer('questions_score').notNull().default(0),
    questions_total: integer('questions_total').notNull().default(0),
    questions_completed_at: text('questions_completed_at'),
    is_favorite: integer('is_favorite').notNull().default(0),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('idx_progress_student_story').on(t.student_id, t.story_id)]
);

export const studentAnswers = pgTable(
  'student_answers',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    story_id: integer('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    question_id: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    answer_text: text('answer_text').notNull(),
    is_correct: integer('is_correct').notNull().default(0),
    attempts_count: integer('attempts_count').notNull().default(1),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('idx_answers_student_question').on(t.student_id, t.question_id),
    index('idx_answers_student_story').on(t.student_id, t.story_id),
  ]
);

export const summaries = pgTable(
  'summaries',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    story_id: integer('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    content: text('content').notNull().default(''),
    word_count: integer('word_count').notNull().default(0),
    status: text('status').notNull().default('draft'),
    started_at: text('started_at'),
    submitted_at: text('submitted_at'),
    edit_count: integer('edit_count').notNull().default(0),
    teacher_scores: text('teacher_scores').notNull().default('{}'),
    total_score: doublePrecision('total_score'),
    strengths: text('strengths').notNull().default(''),
    improvements: text('improvements').notNull().default(''),
    teacher_feedback: text('teacher_feedback').notNull().default(''),
    evaluated_by: text('evaluated_by').notNull().default(''),
    evaluated_at: text('evaluated_at'),
    history: text('history').notNull().default('[]'),
  },
  (t) => [uniqueIndex('idx_summaries_student_story').on(t.student_id, t.story_id)]
);

export const vocabulary = pgTable(
  'vocabulary',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    story_id: integer('story_id').references(() => stories.id, { onDelete: 'set null' }),
    word: text('word').notNull(),
    meaning: text('meaning').notNull(),
    context_quote: text('context_quote').notNull().default(''),
    student_sentence: text('student_sentence').notNull().default(''),
    created_at: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_vocab_student').on(t.student_id)]
);

export const badges = pgTable('badges', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  icon: text('icon').notNull().default('award'),
  color: text('color').notNull().default('#B45309'),
  criteria_type: text('criteria_type').notNull().default('stories_completed'),
  criteria_value: integer('criteria_value').notNull().default(1),
  points_reward: integer('points_reward').notNull().default(25),
  is_active: integer('is_active').notNull().default(1),
});

export const studentBadges = pgTable(
  'student_badges',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    badge_id: integer('badge_id')
      .notNull()
      .references(() => badges.id, { onDelete: 'cascade' }),
    awarded_at: timestamp('awarded_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('idx_student_badges_unique').on(t.student_id, t.badge_id)]
);

export const certificates = pgTable(
  'certificates',
  {
    id: serial('id').primaryKey(),
    student_id: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    cert_type: text('cert_type').notNull(),
    title: text('title').notNull(),
    achievement_name: text('achievement_name').notNull(),
    grade_name: text('grade_name').notNull(),
    issued_at: timestamp('issued_at').defaultNow().notNull(),
    verification_code: text('verification_code').notNull().unique(),
  },
  (t) => [index('idx_certificates_student').on(t.student_id)]
);

export const uploadedFiles = pgTable('uploaded_files', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull().unique(),
  mime_type: text('mime_type').notNull(),
  data_base64: text('data_base64').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
});

// Drizzle Relations
export const gradesRelations = relations(grades, ({ many }) => ({
  passports: many(passports),
  stories: many(stories),
  students: many(students),
}));

export const passportsRelations = relations(passports, ({ one, many }) => ({
  grade: one(grades, { fields: [passports.grade_id], references: [grades.id] }),
  stories: many(stories),
}));

export const storiesRelations = relations(stories, ({ one, many }) => ({
  grade: one(grades, { fields: [stories.grade_id], references: [grades.id] }),
  passport: one(passports, { fields: [stories.passport_id], references: [passports.id] }),
  questions: many(questions),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  grade: one(grades, { fields: [students.grade_id], references: [grades.id] }),
  progress: many(studentStoryProgress),
  answers: many(studentAnswers),
  summaries: many(summaries),
  vocabularies: many(vocabulary),
  badges: many(studentBadges),
  certificates: many(certificates),
}));
