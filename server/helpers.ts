import crypto from 'crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  badges,
  certificates,
  grades,
  passports,
  platformSettings,
  stories,
  studentBadges,
  studentStoryProgress,
  students,
  summaries,
  vocabulary,
} from '../src/db/schema.ts';
import type { Certificate, PlatformSettings, RubricCriterion } from '../src/types.ts';

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.id, 1))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new Error('Platform settings not initialized');
  }
  return {
    platform_name: row.platform_name,
    hero_title: row.hero_title,
    hero_subtitle: row.hero_subtitle,
    hero_welcome: row.hero_welcome,
    hero_cta_text: row.hero_cta_text,
    hero_image_url: row.hero_image_url,
    hero_image_position: (row.hero_image_position as 'left' | 'right' | 'banner') || 'left',
    hero_image_fit: (row.hero_image_fit as 'cover' | 'contain') || 'cover',
    logo_url: row.logo_url || '',
    primary_color: row.primary_color || '#0F5132',
    accent_color: row.accent_color || '#B45309',
    school_name: row.school_name,
    about_text: row.about_text,
    team_members: parseJsonSafe(row.team_members, []),
    sections_config: parseJsonSafe(row.sections_config, []),
    summary_rubric: parseJsonSafe(row.summary_rubric, []),
    summary_rules: parseJsonSafe(row.summary_rules, {
      minWords: 25,
      maxWords: 220,
      allowRevisionRequest: true,
      preventPaste: true,
    }),
    points_config: parseJsonSafe(row.points_config, {
      readingComplete: 20,
      correctAnswer: 10,
      summarySubmit: 30,
      vocabAdd: 10,
      passportComplete: 100,
    }),
    completion_rules: parseJsonSafe(row.completion_rules, {
      minReadPercent: 100,
      requireQuestions: true,
      requireSummary: true,
    }),
    classroom_sections: parseJsonSafe(row.classroom_sections, ['1', '2', '3', '4', '5', '6', '7']),
  };
}

export async function awardPoints(
  studentId: number,
  pointsDelta: number,
  starsDelta = 0
): Promise<void> {
  await db
    .update(students)
    .set({
      points: sql`GREATEST(0, ${students.points} + ${pointsDelta})`,
      stars: sql`GREATEST(0, ${students.stars} + ${starsDelta})`,
      last_active_at: new Date(),
    })
    .where(eq(students.id, studentId));
}

export async function getPassportsForStudent(gradeId: number, track: string) {
  const safeTrack = track === 'hemam' ? 'hemam' : 'general';
  if (safeTrack === 'hemam') {
    return db
      .select()
      .from(passports)
      .where(and(eq(passports.track, 'hemam'), eq(passports.is_hidden, 0)))
      .orderBy(asc(passports.order_index), asc(passports.id));
  }

  let rows = await db
    .select()
    .from(passports)
    .where(and(eq(passports.grade_id, gradeId), eq(passports.track, 'general'), eq(passports.is_hidden, 0)))
    .orderBy(asc(passports.order_index), asc(passports.id));
  if (rows.length === 0) {
    const [existingInGrade] = await db
      .select({ id: passports.id })
      .from(passports)
      .where(and(eq(passports.grade_id, gradeId), eq(passports.track, 'general')))
      .limit(1);
    if (!existingInGrade) {
      const allGeneral = await db
        .select()
        .from(passports)
        .where(and(eq(passports.track, 'general'), eq(passports.is_hidden, 0)))
        .orderBy(asc(passports.grade_id), asc(passports.order_index), asc(passports.id));
      if (allGeneral.length > 0) {
        const fallbackGradeId = allGeneral[0].grade_id;
        rows = allGeneral.filter((p) => p.grade_id === fallbackGradeId);
      }
    }
  }
  return rows;
}

export async function isPassportAccessibleToStudent(
  gradeId: number,
  track: string,
  passportId: number
): Promise<boolean> {
  const allowedPassports = await getPassportsForStudent(gradeId, track);
  return allowedPassports.some((p) => p.id === passportId);
}

export async function checkAndAwardAchievements(studentId: number): Promise<{
  newBadges: string[];
  newCertificates: string[];
  issuedCertificates: Certificate[];
}> {
  const newBadges: string[] = [];
  const newCertificates: string[] = [];
  const issuedCertificates: Certificate[] = [];

  const [student] = await db
    .select({
      id: students.id,
      full_name: students.full_name,
      grade_id: students.grade_id,
      track: students.track,
      grade_name: grades.name,
    })
    .from(students)
    .innerJoin(grades, eq(grades.id, students.grade_id))
    .where(eq(students.id, studentId))
    .limit(1);

  if (!student) return { newBadges, newCertificates, issuedCertificates };

  const [
    [completedRow],
    [submittedRow],
    [vocabRow],
    [maxScoreRow],
    studentPassports,
    existingCerts,
    activeBadges,
    existingBadgeRows,
    settings,
  ] = await Promise.all([
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(studentStoryProgress)
      .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.status, 'completed'))),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(summaries)
      .where(and(eq(summaries.student_id, studentId), inArray(summaries.status, ['submitted', 'evaluated']))),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(vocabulary)
      .where(eq(vocabulary.student_id, studentId)),
    db
      .select({ m: sql<number>`coalesce(max(${summaries.total_score}), 0)::double precision` })
      .from(summaries)
      .where(eq(summaries.student_id, studentId)),
    getPassportsForStudent(student.grade_id, student.track || 'general'),
    db
      .select()
      .from(certificates)
      .where(eq(certificates.student_id, studentId)),
    db.select().from(badges).where(eq(badges.is_active, 1)),
    db
      .select({ badge_id: studentBadges.badge_id })
      .from(studentBadges)
      .where(eq(studentBadges.student_id, studentId)),
    getSettings(),
  ]);

  const completedStoriesCount = completedRow?.c ?? 0;
  const submittedSummariesCount = submittedRow?.c ?? 0;
  const vocabCount = vocabRow?.c ?? 0;
  const maxSummaryScore = maxScoreRow?.m ?? 0;

  const passportIds = studentPassports.map((p) => p.id);
  const pubMap = new Map<number, number>();
  const doneMap = new Map<number, number>();

  if (passportIds.length > 0) {
    const [pubCounts, doneCounts] = await Promise.all([
      db
        .select({ passport_id: stories.passport_id, c: sql<number>`count(*)::int` })
        .from(stories)
        .where(and(inArray(stories.passport_id, passportIds), eq(stories.status, 'published')))
        .groupBy(stories.passport_id),
      db
        .select({ passport_id: stories.passport_id, c: sql<number>`count(*)::int` })
        .from(studentStoryProgress)
        .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
        .where(
          and(
            eq(studentStoryProgress.student_id, studentId),
            inArray(stories.passport_id, passportIds),
            eq(stories.status, 'published'),
            eq(studentStoryProgress.status, 'completed')
          )
        )
        .groupBy(stories.passport_id),
    ]);
    for (const r of pubCounts) pubMap.set(r.passport_id, r.c);
    for (const r of doneCounts) doneMap.set(r.passport_id, r.c);
  }

  let completedPassportsCount = 0;
  let publishedPassportsCount = 0;

  for (const p of studentPassports) {
    const publishedStories = pubMap.get(p.id) ?? 0;
    if (publishedStories > 0) {
      publishedPassportsCount++;
      const doneInPassport = doneMap.get(p.id) ?? 0;
      if (doneInPassport >= publishedStories) {
        completedPassportsCount++;
        const hasCert = existingCerts.some(
          (c) => c.cert_type === 'passport' && c.achievement_name === p.title
        );
        if (!hasCert) {
          const code = `SADARA-${studentId}-${p.id}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const [created] = await db
            .insert(certificates)
            .values({
              student_id: studentId,
              cert_type: 'passport',
              title: 'شهادة شكر وتقدير',
              achievement_name: p.title,
              grade_name: student.grade_name,
              verification_code: code,
            })
            .returning();
          if (created) {
            issuedCertificates.push({
              ...created,
              cert_type: created.cert_type as Certificate['cert_type'],
              issued_at: created.issued_at.toISOString(),
            });
          }
          newCertificates.push(`شهادة شكر وتقدير — ${p.title}`);
          await awardPoints(studentId, settings.points_config.passportComplete || 100, 3);
        }
      }
    }
  }

  const requiredPassports = Math.max(5, studentPassports.length);
  if (
    studentPassports.length >= 5 &&
    publishedPassportsCount >= requiredPassports &&
    completedPassportsCount >= requiredPassports
  ) {
    const hasJourney = existingCerts.some((c) => c.cert_type === 'journey');
    if (!hasJourney) {
      const code = `JOURNEY5-${studentId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const [created] = await db
        .insert(certificates)
        .values({
          student_id: studentId,
          cert_type: 'journey',
          title: 'شهادة الإنجاز لجميع الجوازات الخمسة',
          achievement_name: 'إتمام جميع الجوازات القرائية الخمسة في تحدي أبطال الصدارة',
          grade_name: student.grade_name,
          verification_code: code,
        })
        .returning();
      if (created) {
        issuedCertificates.push({
          ...created,
          cert_type: created.cert_type as Certificate['cert_type'],
          issued_at: created.issued_at.toISOString(),
        });
      }
      newCertificates.push('شهادة الإنجاز لجميع الجوازات الخمسة');
      await awardPoints(studentId, 250, 5);
    }
  }

  const ownedBadgeIds = new Set(existingBadgeRows.map((b) => b.badge_id));
  for (const b of activeBadges) {
    let earned = false;
    if (b.criteria_type === 'stories_completed' && completedStoriesCount >= b.criteria_value) earned = true;
    if (b.criteria_type === 'summaries_submitted' && submittedSummariesCount >= b.criteria_value) earned = true;
    if (b.criteria_type === 'vocab_count' && vocabCount >= b.criteria_value) earned = true;
    if (b.criteria_type === 'passport_completed' && completedPassportsCount >= b.criteria_value) earned = true;
    if (b.criteria_type === 'high_summary_score' && maxSummaryScore >= b.criteria_value) earned = true;

    if (earned && !ownedBadgeIds.has(b.id)) {
      await db
        .insert(studentBadges)
        .values({ student_id: studentId, badge_id: b.id })
        .onConflictDoNothing();
      await awardPoints(studentId, b.points_reward || 25, 1);
      newBadges.push(b.title);
    }
  }

  return { newBadges, newCertificates, issuedCertificates };
}

export function getRubricMaxTotal(rubric: RubricCriterion[]): number {
  return rubric.reduce((sum, r) => sum + Number(r.maxScore || 0), 0);
}

export function parseJsonSafe<T>(val: string | null | undefined, fallback: T): T {
  if (!val) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}
