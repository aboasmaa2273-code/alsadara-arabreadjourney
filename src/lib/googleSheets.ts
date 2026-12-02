export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: string[];
}

export interface PlatformExportSnapshot {
  exported_at: string;
  grades: Array<{
    id: number;
    name: string;
    level_order: number;
    is_active: boolean;
    description: string;
  }>;
  passports: Array<{
    id: number;
    grade_name?: string;
    title: string;
    track?: string;
    order_index: number;
    difficulty: string;
    is_open: boolean;
    reward_title?: string;
  }>;
  stories: Array<{
    id: number;
    grade_name?: string;
    passport_title?: string;
    slot_number: number;
    title: string;
    author?: string;
    genre?: string;
    story_mode?: string;
    status: string;
  }>;
  questions: Array<{
    id: number;
    story_title?: string;
    order_index: number;
    question_type: string;
    prompt: string;
    correct_answer?: string | null;
    model_answer?: string | null;
    is_active: boolean;
  }>;
  badges: Array<{
    id: number;
    title: string;
    description: string;
    criteria_type: string;
    criteria_value: number;
    points_reward: number;
  }>;
  students: Array<{
    id: number;
    full_name: string;
    grade_name?: string;
    section: string;
    student_number?: string | null;
    school_name?: string;
    school_phone?: string | null;
    parent_phone?: string | null;
    access_code?: string | null;
    track?: string;
    is_participant?: boolean;
    points: number;
    stars: number;
  }>;
  teachers: Array<{
    id: number;
    full_name: string;
    username: string;
    specialty?: string;
    can_edit_content: boolean;
    is_active: boolean;
  }>;
  summaries: Array<{
    id: number;
    student_name?: string;
    story_title?: string;
    status: string;
    word_count: number;
    total_score?: number | null;
    evaluated_by?: string | null;
    content: string;
  }>;
  vocabulary: Array<{
    id: number;
    student_name?: string;
    story_title?: string;
    word: string;
    meaning: string;
    student_sentence?: string | null;
  }>;
  certificates: Array<{
    id: number;
    student_name?: string;
    cert_type: string;
    title: string;
    verification_code: string;
    issued_at: string;
  }>;
}

export class GoogleWorkspaceAuthExpiredError extends Error {
  constructor() {
    super('انتهت صلاحية جلسة Google؛ يرجى تسجيل الدخول بحساب Google مرة أخرى.');
    this.name = 'GoogleWorkspaceAuthExpiredError';
  }
}

async function googleApiFetch<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new GoogleWorkspaceAuthExpiredError();
  }
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const errMsg =
      (data as { error?: { message?: string } })?.error?.message ||
      `تعذر الاتصال بخدمة Google (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function extractSpreadsheetId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,120})/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{15,120}$/.test(trimmed)) return trimmed;
  return null;
}

export async function listUserSpreadsheets(accessToken: string): Promise<DriveSpreadsheetItem[]> {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
  });
  const data = await googleApiFetch<{ files?: DriveSpreadsheetItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const data = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'جدول بيانات Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheets: (data.sheets || [])
      .map((s) => s.properties?.title || '')
      .filter((t) => t.length > 0),
  };
}

const SHEET_TABS = [
  'الطلبة',
  'المعلمون',
  'الصفوف',
  'الجوازات',
  'القصص',
  'الأسئلة',
  'الملخصات',
  'المفردات',
  'الشهادات',
  'الأوسمة',
  'سجل_المزامنة',
] as const;

export async function createPlatformSpreadsheet(
  accessToken: string,
  title = 'منصة مداد MIDAD - بيانات تحدي القراءة العربي'
): Promise<SpreadsheetMetadata> {
  const data = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title, locale: 'ar_AE' },
      sheets: SHEET_TABS.map((tabTitle) => ({
        properties: { title: tabTitle, rightToLeft: true },
      })),
    }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets || []).map((s) => s.properties?.title || '').filter(Boolean),
  };
}

function escapeSheetRange(title: string, cellRange = 'A1:Z'): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'!${cellRange}`;
}

export async function syncSnapshotToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  snapshot: PlatformExportSnapshot
): Promise<{
  metadata: SpreadsheetMetadata;
  counts: { students: number; teachers: number; stories: number; summaries: number };
}> {
  let metadata = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingSet = new Set(metadata.sheets);
  const missingTabs = SHEET_TABS.filter((tab) => !existingSet.has(tab));

  if (missingTabs.length > 0) {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((tabTitle) => ({
            addSheet: { properties: { title: tabTitle, rightToLeft: true } },
          })),
        }),
      }
    );
    metadata = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  }

  const tables: Array<{ title: string; headers: string[]; rows: Array<Array<string | number>> }> = [
    {
      title: 'الطلبة',
      headers: [
        'المعرف',
        'الاسم الكامل',
        'الصف',
        'الشعبة',
        'رقم الطالب',
        'المدرسة',
        'هاتف المدرسة',
        'هاتف ولي الأمر',
        'الكود',
        'المسار',
        'مشارك بالمسابقة',
        'النقاط',
        'النجوم',
      ],
      rows: snapshot.students.map((s) => [
        s.id,
        s.full_name,
        s.grade_name || '',
        s.section,
        s.student_number || '',
        s.school_name || '',
        s.school_phone || '',
        s.parent_phone || '',
        s.access_code || '',
        s.track || 'general',
        s.is_participant ? 'نعم' : 'لا',
        s.points || 0,
        s.stars || 0,
      ]),
    },
    {
      title: 'المعلمون',
      headers: ['المعرف', 'الاسم الكامل', 'اسم المستخدم', 'التخصص', 'صلاحية التعديل', 'نشط'],
      rows: snapshot.teachers.map((t) => [
        t.id,
        t.full_name,
        t.username,
        t.specialty || 'معلم',
        t.can_edit_content ? 'نعم' : 'لا',
        t.is_active ? 'نعم' : 'لا',
      ]),
    },
    {
      title: 'الصفوف',
      headers: ['المعرف', 'اسم الصف', 'الترتيب', 'مفعل', 'الوصف'],
      rows: snapshot.grades.map((g) => [
        g.id,
        g.name,
        g.level_order,
        g.is_active ? 'نعم' : 'لا',
        g.description || '',
      ]),
    },
    {
      title: 'الجوازات',
      headers: ['المعرف', 'الصف', 'عنوان الجواز', 'المسار', 'الترتيب', 'المستوى', 'مفتوح', 'الوسام'],
      rows: snapshot.passports.map((p) => [
        p.id,
        p.grade_name || '',
        p.title,
        p.track || 'general',
        p.order_index,
        p.difficulty,
        p.is_open ? 'نعم' : 'لا',
        p.reward_title || '',
      ]),
    },
    {
      title: 'القصص',
      headers: ['المعرف', 'الصف', 'الجواز', 'الرقم', 'عنوان القصة', 'المؤلف', 'النوع', 'النمط', 'الحالة'],
      rows: snapshot.stories.map((st) => [
        st.id,
        st.grade_name || '',
        st.passport_title || '',
        st.slot_number,
        st.title,
        st.author || '',
        st.genre || '',
        st.story_mode || 'traditional',
        st.status,
      ]),
    },
    {
      title: 'الأسئلة',
      headers: ['المعرف', 'القصة', 'الترتيب', 'النوع', 'السؤال', 'الإجابة الصحيحة', 'نشط'],
      rows: snapshot.questions.map((q) => [
        q.id,
        q.story_title || '',
        q.order_index,
        q.question_type,
        q.prompt,
        q.correct_answer || q.model_answer || '',
        q.is_active ? 'نعم' : 'لا',
      ]),
    },
    {
      title: 'الملخصات',
      headers: ['المعرف', 'الطالب', 'القصة', 'الحالة', 'عدد الكلمات', 'الدرجة', 'المقيّم', 'التلخيص'],
      rows: snapshot.summaries.map((x) => [
        x.id,
        x.student_name || '',
        x.story_title || '',
        x.status,
        x.word_count,
        x.total_score ?? '',
        x.evaluated_by || '',
        x.content,
      ]),
    },
    {
      title: 'المفردات',
      headers: ['المعرف', 'الطالب', 'القصة', 'الكلمة', 'المعنى', 'جملة الطالب'],
      rows: snapshot.vocabulary.map((v) => [
        v.id,
        v.student_name || '',
        v.story_title || '',
        v.word,
        v.meaning,
        v.student_sentence || '',
      ]),
    },
    {
      title: 'الشهادات',
      headers: ['المعرف', 'الطالب', 'النوع', 'العنوان', 'الكود', 'تاريخ الإصدار'],
      rows: snapshot.certificates.map((c) => [
        c.id,
        c.student_name || '',
        c.cert_type,
        c.title,
        c.verification_code,
        c.issued_at,
      ]),
    },
    {
      title: 'الأوسمة',
      headers: ['المعرف', 'الوسام', 'الوصف', 'نوع الشرط', 'القيمة', 'النقاط'],
      rows: snapshot.badges.map((b) => [
        b.id,
        b.title,
        b.description,
        b.criteria_type,
        b.criteria_value,
        b.points_reward,
      ]),
    },
  ];

  // Clear content in the 10 data tabs before writing updated tables
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: tables.map((t) => escapeSheetRange(t.title, 'A1:Z')),
      }),
    }
  );

  // Write headers and rows across all 10 tabs
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: tables.map((t) => ({
          range: escapeSheetRange(t.title, 'A1'),
          values: [t.headers, ...t.rows],
        })),
      }),
    }
  );

  // Write sync log header (if needed) and append sync row
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(escapeSheetRange('سجل_المزامنة', 'A1:E1'))}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [['التاريخ والوقت', 'نوع التعديل', 'الطلبة', 'القصص', 'الملخصات']],
      }),
    }
  );

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(escapeSheetRange('سجل_المزامنة', 'A:E'))}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [
          [
            snapshot.exported_at,
            'direct_google_sheets_sync',
            snapshot.students.length,
            snapshot.stories.length,
            snapshot.summaries.length,
          ],
        ],
      }),
    }
  );

  return {
    metadata,
    counts: {
      students: snapshot.students.length,
      teachers: snapshot.teachers.length,
      stories: snapshot.stories.length,
      summaries: snapshot.summaries.length,
    },
  };
}

export async function readSheetRows(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<{ headers: string[]; rows: string[][] }> {
  const data = await googleApiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(escapeSheetRange(sheetTitle, 'A1:Z1000'))}`,
    accessToken
  );
  const all = data.values || [];
  if (all.length === 0) return { headers: [], rows: [] };
  const [headers, ...rows] = all;
  return {
    headers: headers.map((h) => String(h || '').trim()),
    rows: rows.filter((r) => r.some((cell) => String(cell || '').trim().length > 0)),
  };
}

export function parseStudentsFromSheet(headers: string[], rows: string[][]) {
  const findCol = (candidates: string[], fallbackIndex: number): number => {
    const idx = headers.findIndex((h) => candidates.some((c) => h.toLowerCase().includes(c.toLowerCase())));
    return idx >= 0 ? idx : fallbackIndex;
  };

  // Support both exported 12-column format (`الاسم الكامل`, `الصف`, `الشعبة`, `رقم الطالب`)
  // and simplified 3-column sheet (`الاسم`, `رقم الطالب`, `الشعبة`)
  const hasIdFirst = headers[0] === 'المعرف' || headers[0]?.toLowerCase() === 'id';
  const nameIdx = findCol(['الاسم الكامل', 'الاسم', 'fullName', 'name'], hasIdFirst ? 1 : 0);
  const gradeIdx = findCol(['الصف', 'gradeName', 'grade'], hasIdFirst ? 2 : -1);
  const secIdx = findCol(['الشعبة', 'section'], hasIdFirst ? 3 : 2);
  const numIdx = findCol(['رقم الطالب', 'الرقم', 'studentNumber'], hasIdFirst ? 4 : 1);
  const trackIdx = findCol(['المسار', 'track'], -1);
  const participantIdx = findCol(['مشارك بالمسابقة', 'مشارك', 'participant'], -1);

  return rows
    .map((r) => ({
      fullName: String(r[nameIdx] || '').trim(),
      studentNumber: String(numIdx >= 0 ? r[numIdx] || '' : '').trim(),
      section: String(secIdx >= 0 ? r[secIdx] || '1' : '1').trim() || '1',
      gradeName: String(gradeIdx >= 0 ? r[gradeIdx] || '' : '').trim(),
      track: String(trackIdx >= 0 ? r[trackIdx] || '' : '').trim(),
      isParticipant:
        participantIdx >= 0
          ? ['نعم', 'true', '1', 'yes', 'مشارك'].includes(String(r[participantIdx] || '').trim().toLowerCase())
          : undefined,
    }))
    .filter((item) => item.fullName.length >= 2 && item.studentNumber.length >= 4);
}

export function parseTeachersFromSheet(headers: string[], rows: string[][]) {
  const findCol = (candidates: string[], fallbackIndex: number): number => {
    const idx = headers.findIndex((h) => candidates.some((c) => h.toLowerCase().includes(c.toLowerCase())));
    return idx >= 0 ? idx : fallbackIndex;
  };

  const hasIdFirst = headers[0] === 'المعرف' || headers[0]?.toLowerCase() === 'id';
  const nameIdx = findCol(['الاسم الكامل', 'الاسم', 'fullName', 'name'], hasIdFirst ? 1 : 0);
  const userIdx = findCol(['اسم المستخدم', 'username'], hasIdFirst ? 2 : 1);
  const passIdx = findCol(['كلمة المرور', 'password'], hasIdFirst ? -1 : 2);
  const specialtyIdx = findCol(['التخصص', 'الصفة', 'specialty', 'role'], -1);
  const editIdx = findCol(['صلاحية التعديل', 'canEditContent'], -1);

  return rows
    .map((r) => ({
      fullName: String(r[nameIdx] || '').trim(),
      username: String(r[userIdx] || '').trim(),
      password: String(passIdx >= 0 ? r[passIdx] || '' : '').trim(),
      specialty: specialtyIdx >= 0 ? String(r[specialtyIdx] || '').trim() || 'معلم' : 'معلم',
      canEditContent:
        editIdx >= 0 ? ['نعم', 'true', '1', 'yes'].includes(String(r[editIdx] || '').trim().toLowerCase()) : false,
    }))
    .filter((item) => item.fullName.length >= 2 && item.username.length >= 2 && item.password.length >= 6);
}
