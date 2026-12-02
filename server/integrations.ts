import { asc, eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  badges,
  certificates,
  grades,
  passports,
  platformSettings,
  questions,
  stories,
  studentBadges,
  studentStoryProgress,
  students,
  summaries,
  teachers,
  vocabulary,
} from '../src/db/schema.ts';
import { getSettings, parseJsonSafe } from './helpers.js';

export function validateGasWebAppUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'script.google.com' || host === 'script.googleusercontent.com') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildGasTemplateScript(platformBaseUrl: string): string {
  const safeBase = platformBaseUrl.replace(/'/g, '');
  return `// =========================================================================
// Google Apps Script — ربط منصة «مداد MIDAD – رحلتي في تحدي القراءة العربي»
// الصق هذا الكود في: الإضافات (Extensions) > Apps Script داخل ملف Google Sheets
// =========================================================================

const PLATFORM_URL = '${safeBase}';
const SYNC_SECRET = 'ضع_رمز_المزامنة_الذي_أنشأته_في_لوحة_الإدارة';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('منصة مداد القرائية')
    .addItem('إرسال الطلاب من ورقة الطلبة إلى المنصة', 'pushStudentsToPlatform')
    .addItem('إرسال المعلمين من ورقة المعلمين إلى المنصة', 'pushTeachersToPlatform')
    .addToUi();
}

// استقبال جميع التعديلات والإضافات والنسخ الاحتياطي التلقائي من المنصة (نشر كـ Web App)
function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents || '{}');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const eventType = String(data.eventType || 'sync');
    const syncedAt = String(data.exported_at || new Date().toISOString());

    if (Array.isArray(data.students)) {
      writeTable_(
        ss,
        'الطلبة',
        ['المعرف', 'الاسم الكامل', 'الصف', 'الشعبة', 'رقم الطالب', 'المدرسة', 'هاتف المدرسة', 'هاتف ولي الأمر', 'الكود', 'المسار', 'مشارك بالمسابقة', 'النقاط', 'النجوم'],
        data.students.map(function (s) {
          return [
            s.id, s.full_name, s.grade_name || '', s.section, s.student_number || '',
            s.school_name || '', s.school_phone || '', s.parent_phone || '', s.access_code || '', s.track || 'general', s.is_participant ? 'نعم' : 'لا', s.points || 0, s.stars || 0
          ];
        })
      );
    }

    if (Array.isArray(data.teachers)) {
      writeTable_(
        ss,
        'المعلمون',
        ['المعرف', 'الاسم الكامل', 'اسم المستخدم', 'التخصص', 'صلاحية التعديل', 'نشط'],
        data.teachers.map(function (t) {
          return [t.id, t.full_name, t.username, t.specialty || 'معلم', t.can_edit_content ? 'نعم' : 'لا', t.is_active ? 'نعم' : 'لا'];
        })
      );
    }

    if (Array.isArray(data.grades)) {
      writeTable_(
        ss,
        'الصفوف',
        ['المعرف', 'اسم الصف', 'الترتيب', 'مفعل', 'الوصف'],
        data.grades.map(function (g) {
          return [g.id, g.name, g.level_order, g.is_active ? 'نعم' : 'لا', g.description || ''];
        })
      );
    }

    if (Array.isArray(data.passports)) {
      writeTable_(
        ss,
        'الجوازات',
        ['المعرف', 'الصف', 'عنوان الجواز', 'المسار', 'الترتيب', 'المستوى', 'مفتوح', 'الوسام'],
        data.passports.map(function (p) {
          return [p.id, p.grade_name || '', p.title, p.track || 'general', p.order_index, p.difficulty, p.is_open ? 'نعم' : 'لا', p.reward_title || ''];
        })
      );
    }

    if (Array.isArray(data.stories)) {
      writeTable_(
        ss,
        'القصص',
        ['المعرف', 'الصف', 'الجواز', 'الرقم', 'عنوان القصة', 'المؤلف', 'النوع', 'النمط', 'الحالة'],
        data.stories.map(function (st) {
          return [st.id, st.grade_name || '', st.passport_title || '', st.slot_number, st.title, st.author || '', st.genre || '', st.story_mode || 'traditional', st.status];
        })
      );
    }

    if (Array.isArray(data.questions)) {
      writeTable_(
        ss,
        'الأسئلة',
        ['المعرف', 'القصة', 'الترتيب', 'النوع', 'السؤال', 'الإجابة الصحيحة', 'نشط'],
        data.questions.map(function (q) {
          return [q.id, q.story_title || '', q.order_index, q.question_type, q.prompt, q.correct_answer || q.model_answer || '', q.is_active ? 'نعم' : 'لا'];
        })
      );
    }

    if (Array.isArray(data.summaries)) {
      writeTable_(
        ss,
        'الملخصات',
        ['المعرف', 'الطالب', 'القصة', 'الحالة', 'عدد الكلمات', 'الدرجة', 'المقيّم', 'التلخيص'],
        data.summaries.map(function (x) {
          return [x.id, x.student_name || '', x.story_title || '', x.status, x.word_count, x.total_score ?? '', x.evaluated_by || '', x.content];
        })
      );
    }

    if (Array.isArray(data.vocabulary)) {
      writeTable_(
        ss,
        'المفردات',
        ['المعرف', 'الطالب', 'القصة', 'الكلمة', 'المعنى', 'جملة الطالب'],
        data.vocabulary.map(function (v) {
          return [v.id, v.student_name || '', v.story_title || '', v.word, v.meaning, v.student_sentence || ''];
        })
      );
    }

    if (Array.isArray(data.certificates)) {
      writeTable_(
        ss,
        'الشهادات',
        ['المعرف', 'الطالب', 'النوع', 'العنوان', 'الكود', 'تاريخ الإصدار'],
        data.certificates.map(function (c) {
          return [c.id, c.student_name || '', c.cert_type, c.title, c.verification_code, c.issued_at];
        })
      );
    }

    if (Array.isArray(data.badges)) {
      writeTable_(
        ss,
        'الأوسمة',
        ['المعرف', 'الوسام', 'الوصف', 'نوع الشرط', 'القيمة', 'النقاط'],
        data.badges.map(function (b) {
          return [b.id, b.title, b.description, b.criteria_type, b.criteria_value, b.points_reward];
        })
      );
    }

    // سجل التغييرات التلقائي
    const logSheet = getOrCreateSheet_(ss, 'سجل_المزامنة', ['التاريخ والوقت', 'نوع التعديل', 'الطلبة', 'القصص', 'الملخصات']);
    logSheet.insertRowAfter(1);
    logSheet.getRange(2, 1, 1, 5).setValues([[
      syncedAt,
      eventType,
      Array.isArray(data.students) ? data.students.length : 0,
      Array.isArray(data.stories) ? data.stories.length : 0,
      Array.isArray(data.summaries) ? data.summaries.length : 0
    ]]);

    return ContentService.createTextOutput(JSON.stringify({ ok: true, eventType: eventType, syncedAt: new Date().toISOString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// إرسال قائمة طلاب من ورقة "الطلبة" (العمود A: الاسم، العمود B: رقم الطالب، العمود C: الشعبة)
function pushStudentsToPlatform() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('الطلبة');
  if (!sheet) throw new Error('يرجى إنشاء ورقة باسم: الطلبة');
  const values = sheet.getDataRange().getValues().slice(1);
  const rows = values.filter(function (r) { return r[0] && r[1]; }).map(function (r) {
    return {
      fullName: String(r[0]),
      studentNumber: String(r[1]),
      section: String(r[2] || '1'),
    };
  });
  const res = UrlFetchApp.fetch(PLATFORM_URL + '/api/integrations/gas/inbound', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-GAS-Secret': SYNC_SECRET },
    payload: JSON.stringify({ type: 'students', rows: rows }),
  });
  SpreadsheetApp.getUi().alert(res.getContentText());
}

// إرسال قائمة الأعضاء والمعلمين من ورقة "المعلمون" (A: الاسم، B: اسم المستخدم، C: كلمة المرور، D: التخصص)
function pushTeachersToPlatform() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('المعلمون');
  if (!sheet) throw new Error('يرجى إنشاء ورقة باسم: المعلمون');
  const values = sheet.getDataRange().getValues().slice(1);
  const rows = values.filter(function (r) { return r[0] && r[1] && r[2]; }).map(function (r) {
    return {
      fullName: String(r[0]),
      username: String(r[1]),
      password: String(r[2]),
      specialty: r[3] ? String(r[3]) : 'معلم',
    };
  });
  const res = UrlFetchApp.fetch(PLATFORM_URL + '/api/integrations/gas/inbound', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-GAS-Secret': SYNC_SECRET },
    payload: JSON.stringify({ type: 'teachers', rows: rows }),
  });
  SpreadsheetApp.getUi().alert(res.getContentText());
}

function writeTable_(ss, name, headers, rows) {
  const sheet = getOrCreateSheet_(ss, name, headers);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, headers.length).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function getOrCreateSheet_(ss, name, headers) {
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return s;
}
`;
}

export async function buildLiveExportPayload() {
  const [
    settings,
    gradeRows,
    passportRows,
    storyRows,
    questionRows,
    badgeRows,
    studentRows,
    teacherRows,
    progressRows,
    summaryRows,
    vocabRows,
    certRows,
    studentBadgeRows,
  ] = await Promise.all([
    getSettings(),
    db.select().from(grades).orderBy(asc(grades.level_order), asc(grades.id)),
    db.select().from(passports).orderBy(asc(passports.grade_id), asc(passports.order_index), asc(passports.id)),
    db.select().from(stories).orderBy(asc(stories.grade_id), asc(stories.passport_id), asc(stories.slot_number), asc(stories.id)),
    db.select().from(questions).orderBy(asc(questions.story_id), asc(questions.order_index), asc(questions.id)),
    db.select().from(badges).orderBy(asc(badges.id)),
    db
      .select({
        id: students.id,
        full_name: students.full_name,
        grade_id: students.grade_id,
        grade_name: grades.name,
        section: students.section,
        student_number: students.student_number,
        school_name: students.school_name,
        school_phone: students.school_phone,
        parent_phone: students.parent_phone,
        is_external: students.is_external,
        access_code: students.access_code,
        track: students.track,
        is_participant: students.is_participant,
        points: students.points,
        stars: students.stars,
        created_at: students.created_at,
      })
      .from(students)
      .innerJoin(grades, eq(grades.id, students.grade_id))
      .orderBy(asc(students.id)),
    db
      .select({
        id: teachers.id,
        full_name: teachers.full_name,
        username: teachers.username,
        specialty: teachers.specialty,
        assigned_grades: teachers.assigned_grades,
        assigned_sections: teachers.assigned_sections,
        can_edit_content: teachers.can_edit_content,
        is_active: teachers.is_active,
        created_at: teachers.created_at,
      })
      .from(teachers)
      .orderBy(asc(teachers.id)),
    db.select().from(studentStoryProgress).orderBy(asc(studentStoryProgress.id)),
    db
      .select({
        id: summaries.id,
        student_id: summaries.student_id,
        story_id: summaries.story_id,
        status: summaries.status,
        word_count: summaries.word_count,
        total_score: summaries.total_score,
        evaluated_by: summaries.evaluated_by,
        evaluated_at: summaries.evaluated_at,
        submitted_at: summaries.submitted_at,
        content: summaries.content,
      })
      .from(summaries)
      .orderBy(asc(summaries.id)),
    db.select().from(vocabulary).orderBy(asc(vocabulary.id)),
    db.select().from(certificates).orderBy(asc(certificates.id)),
    db.select().from(studentBadges).orderBy(asc(studentBadges.id)),
  ]);

  const gradeNameMap = new Map(gradeRows.map((g) => [g.id, g.name]));
  const passportTitleMap = new Map(passportRows.map((p) => [p.id, p.title]));
  const storyTitleMap = new Map(storyRows.map((s) => [s.id, s.title]));
  const studentNameMap = new Map(studentRows.map((s) => [s.id, s.full_name]));

  return {
    exported_at: new Date().toISOString(),
    settings,
    grades: gradeRows.map((g) => ({
      ...g,
      is_active: Boolean(g.is_active),
    })),
    passports: passportRows.map((p) => ({
      ...p,
      grade_name: gradeNameMap.get(p.grade_id) || '',
      target_skills: parseJsonSafe<string[]>(p.target_skills, []),
      summary_hints: parseJsonSafe<string[]>(p.summary_hints, []),
      is_open: Boolean(p.is_open),
      is_hidden: Boolean(p.is_hidden),
    })),
    stories: storyRows.map((st) => ({
      ...st,
      grade_name: gradeNameMap.get(st.grade_id) || '',
      passport_title: passportTitleMap.get(st.passport_id) || '',
      target_skills: parseJsonSafe<string[]>(st.target_skills, []),
      paragraphs: parseJsonSafe<string[]>(st.paragraphs, []),
      key_vocab: parseJsonSafe<Array<Record<string, unknown>>>(st.key_vocab, []),
      interactive_nodes: parseJsonSafe<Array<Record<string, unknown>>>(st.interactive_nodes, []),
    })),
    questions: questionRows.map((q) => ({
      ...q,
      story_title: storyTitleMap.get(q.story_id) || '',
      options: parseJsonSafe<string[]>(q.options, []),
      is_active: Boolean(q.is_active),
    })),
    badges: badgeRows.map((b) => ({
      ...b,
      is_active: Boolean(b.is_active),
    })),
    students: studentRows.map((s) => ({
      ...s,
      is_external: Boolean(s.is_external),
      is_participant: Boolean(s.is_participant),
    })),
    teachers: teacherRows.map((t) => ({
      ...t,
      assigned_grades: parseJsonSafe<number[]>(t.assigned_grades, []),
      assigned_sections: parseJsonSafe<string[]>(t.assigned_sections, []),
      can_edit_content: Boolean(t.can_edit_content),
      is_active: Boolean(t.is_active),
    })),
    student_story_progress: progressRows,
    summaries: summaryRows.map((sm) => ({
      ...sm,
      student_name: studentNameMap.get(sm.student_id) || '',
      story_title: storyTitleMap.get(sm.story_id) || '',
    })),
    vocabulary: vocabRows.map((v) => ({
      ...v,
      student_name: studentNameMap.get(v.student_id) || '',
      story_title: v.story_id ? storyTitleMap.get(v.story_id) || '' : '',
    })),
    certificates: certRows.map((c) => ({
      ...c,
      student_name: studentNameMap.get(c.student_id) || '',
    })),
    student_badges: studentBadgeRows,
    progress_count: progressRows.length,
  };
}

export function validateGitHubRepo(repo: string): string | null {
  const clean = repo
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) return null;
  return clean;
}

export async function pushSnapshotToGitHub(opts: {
  repo: string;
  branch: string;
  filePath: string;
  token: string;
  contentJson: string;
  commitMessage?: string;
}): Promise<{ commitUrl?: string; htmlUrl?: string }> {
  const cleanRepo = validateGitHubRepo(opts.repo);
  if (!cleanRepo) {
    throw new Error('صيغة مستودع GitHub غير صالحة. استخدم الصيغة: username/repository');
  }
  const cleanPath = opts.filePath.trim().replace(/^\/+/, '') || 'backups/platform-data.json';
  if (cleanPath.includes('..') || !/^[A-Za-z0-9_.\-/]+$/.test(cleanPath)) {
    throw new Error('مسار الملف داخل GitHub غير صالح.');
  }
  const cleanBranch = opts.branch.trim() || 'main';
  const apiUrl = `https://api.github.com/repos/${cleanRepo}/contents/${cleanPath}`;
  const headers = {
    Authorization: `Bearer ${opts.token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'Midad-Reading-Platform',
  };

  const fetchLatestSha = async (): Promise<string | undefined> => {
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cleanBranch)}`, { headers });
    if (getRes.ok) {
      const existingData = (await getRes.json()) as { sha?: string };
      return existingData.sha;
    }
    return undefined;
  };

  const attemptPut = async (sha?: string): Promise<Response> =>
    fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: opts.commitMessage || `Sync platform snapshot (${new Date().toISOString()})`,
        content: Buffer.from(opts.contentJson, 'utf-8').toString('base64'),
        branch: cleanBranch,
        ...(sha ? { sha } : {}),
      }),
    });

  let existingSha = await fetchLatestSha();
  let putRes = await attemptPut(existingSha);
  if (putRes.status === 409) {
    existingSha = await fetchLatestSha();
    putRes = await attemptPut(existingSha);
  }

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`تعذر الرفع إلى GitHub (${putRes.status}): ${errText.slice(0, 180)}`);
  }

  const result = (await putRes.json()) as { content?: { html_url?: string }; commit?: { html_url?: string } };
  return {
    htmlUrl: result.content?.html_url,
    commitUrl: result.commit?.html_url,
  };
}

// Debounced, single-flight serialized queue so rapid edits/additions/deletions
// never race or hit GitHub SHA 409 conflicts, while updating both GAS & GitHub immediately.
const pendingEvents = new Set<string>();
let debounceTimer: NodeJS.Timeout | null = null;
let syncInFlight: Promise<void> | null = null;

async function flushExternalSync(): Promise<void> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      while (pendingEvents.size > 0) {
        const events = Array.from(pendingEvents);
        pendingEvents.clear();
        const eventSummary = events.join(',');

        const [row] = await db
          .select({
            gas_webapp_url: platformSettings.gas_webapp_url,
            gas_auto_sync: platformSettings.gas_auto_sync,
            github_repo: platformSettings.github_repo,
            github_branch: platformSettings.github_branch,
            github_backup_path: platformSettings.github_backup_path,
            github_auto_sync: platformSettings.github_auto_sync,
          })
          .from(platformSettings)
          .where(eq(platformSettings.id, 1))
          .limit(1);

        if (!row) continue;

        const safeGasUrl = row.gas_auto_sync ? validateGasWebAppUrl(row.gas_webapp_url || '') : null;
        const githubToken = (process.env.GITHUB_TOKEN || '').trim();
        const safeGitHubRepo =
          row.github_auto_sync && githubToken ? validateGitHubRepo(row.github_repo || '') : null;

        if (!safeGasUrl && !safeGitHubRepo) {
          continue;
        }

        const payload = await buildLiveExportPayload();
        const nowIso = new Date().toISOString();
        const updates: Partial<typeof platformSettings.$inferInsert> = {};

        const tasks: Array<Promise<void>> = [];

        if (safeGasUrl) {
          tasks.push(
            (async () => {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 12000);
              try {
                const res = await fetch(safeGasUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ eventType: eventSummary, ...payload }),
                  signal: controller.signal,
                });
                if (res.ok) {
                  updates.gas_last_synced_at = nowIso;
                  updates.last_sync_event = eventSummary;
                } else {
                  console.warn(`Auto Google Apps Script sync returned HTTP ${res.status}`);
                }
              } catch (err) {
                console.warn('Auto Google Apps Script sync skipped:', err);
              } finally {
                clearTimeout(timer);
              }
            })()
          );
        }

        if (safeGitHubRepo) {
          tasks.push(
            (async () => {
              try {
                await pushSnapshotToGitHub({
                  repo: safeGitHubRepo,
                  branch: row.github_branch || 'main',
                  filePath: row.github_backup_path || 'backups/platform-data.json',
                  token: githubToken,
                  contentJson: JSON.stringify(payload, null, 2),
                  commitMessage: `Auto-sync [${eventSummary}] (${nowIso})`,
                });
                updates.github_last_synced_at = nowIso;
                updates.last_sync_event = eventSummary;
              } catch (err) {
                console.warn('Auto GitHub sync skipped:', err);
              }
            })()
          );
        }

        await Promise.all(tasks);

        if (Object.keys(updates).length > 0) {
          await db.update(platformSettings).set(updates).where(eq(platformSettings.id, 1));
        }
      }
    } catch (err) {
      console.warn('External auto-sync worker error:', err);
    } finally {
      syncInFlight = null;
      if (pendingEvents.size > 0) {
        scheduleFlush(400);
      }
    }
  })();

  return syncInFlight;
}

function scheduleFlush(delayMs = 1000): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void flushExternalSync();
  }, delayMs);
}

export function triggerAutoExternalSync(eventType: string): void {
  const cleanEvent = eventType.trim() || 'platform_updated';
  pendingEvents.add(cleanEvent);
  scheduleFlush(1000);
}

export function triggerAutoGasSync(eventType: string): void {
  triggerAutoExternalSync(eventType);
}
