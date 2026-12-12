import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { db } from '../src/db/index.ts';
import {
  badges,
  certificates,
  grades,
  passports,
  platformSettings,
  questions,
  sessions,
  stories,
  studentAnswers,
  studentBadges,
  studentStoryProgress,
  students,
  summaries,
  teachers,
  uploadedFiles,
  vocabulary,
} from '../src/db/schema.ts';
import { ensureDatabaseSeeded } from '../src/db/seed.ts';
import { getOrCreateUser } from '../src/db/users.ts';
import { requireFirebaseAuth, type FirebaseAuthRequest } from '../src/middleware/auth.ts';
import {
  createSession,
  getSessionFromHeader,
  hashSecret,
  requireAuth,
  revokeSession,
  verifySecret,
  type AuthenticatedRequest,
} from './auth.js';
import {
  awardPoints,
  checkAndAwardAchievements,
  getPassportsForStudent,
  getSettings,
  invalidateContentCache,
  invalidateSettingsCache,
  isPassportAccessibleToStudent,
  parseJsonSafe,
} from './helpers.js';
import {
  buildGasTemplateScript,
  buildLiveExportPayload,
  pushSnapshotToGitHub,
  triggerAutoExternalSync,
  validateGasWebAppUrl,
  validateGitHubRepo,
} from './integrations.js';

const legacyUploadsDir = path.resolve(process.cwd(), 'data', 'uploads');

const pdfPageCountCache = new Map<string, { count: number | null; cachedAt: number }>();

function scanPdfTextForPages(text: string): { maxPagesCount: number | null; pageLeaves: number } {
  let maxPagesCount: number | null = null;
  const pagesTypeRe = /\/Type\s*\/Pages\b/g;
  let match: RegExpExecArray | null;
  while ((match = pagesTypeRe.exec(text)) !== null) {
    const start = Math.max(0, match.index - 260);
    const end = Math.min(text.length, match.index + 340);
    const snippet = text.slice(start, end);
    const countMatch = /\/Count\s+(\d+)/.exec(snippet);
    if (countMatch) {
      const n = Number(countMatch[1]);
      if (Number.isFinite(n) && n > 0 && n <= 2000) {
        maxPagesCount = maxPagesCount === null ? n : Math.max(maxPagesCount, n);
      }
    }
  }
  const pageLeaves = (text.match(/\/Type\s*\/Page(?![a-zA-Z0-9_])/g) || []).length;
  return { maxPagesCount, pageLeaves };
}

function extractPdfPageCount(buf: Buffer): number | null {
  if (!buf || buf.length < 32) return null;
  if (!buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1').includes('%PDF-')) {
    return null;
  }
  const raw = buf.toString('latin1');
  const direct = scanPdfTextForPages(raw);
  if (direct.maxPagesCount && direct.maxPagesCount > 0) {
    return direct.maxPagesCount;
  }

  let bestPagesCount = direct.maxPagesCount;
  let totalLeaves = direct.pageLeaves;
  const streamRe = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let streamMatch: RegExpExecArray | null;
  let inspectedStreams = 0;

  while ((streamMatch = streamRe.exec(raw)) !== null && inspectedStreams < 250) {
    const body = streamMatch[1];
    if (!body || body.length < 8 || body.length > 1_500_000) continue;
    inspectedStreams++;
    try {
      const inflated = zlib.inflateSync(Buffer.from(body, 'latin1')).toString('latin1');
      const res = scanPdfTextForPages(inflated);
      if (res.maxPagesCount && res.maxPagesCount > 0) {
        bestPagesCount = bestPagesCount === null ? res.maxPagesCount : Math.max(bestPagesCount, res.maxPagesCount);
      }
      totalLeaves += res.pageLeaves;
    } catch {
      // Ignore non-FlateDecode or binary image streams
    }
  }

  if (bestPagesCount && bestPagesCount > 0) return bestPagesCount;
  if (totalLeaves > 0 && totalLeaves <= 2000) return totalLeaves;
  return null;
}

function normalizeRemotePdfFetchUrl(pdfUrl: string): string {
  const driveMatch = /^https?:\/\/drive\.google\.com\/file\/d\/([^/?#]+)/i.exec(pdfUrl) ||
    /^https?:\/\/drive\.google\.com\/open\?[^#]*id=([^&#]+)/i.exec(pdfUrl);
  if (driveMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveMatch[1])}`;
  }
  return pdfUrl;
}

function normalizeExternalEmbedUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) return clean;
  try {
    const u = new URL(clean);
    if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) {
      u.protocol = 'https:';
    }
    const host = u.hostname.toLowerCase();

    // Google Drive file view/edit/open/uc -> /preview
    if (host === 'drive.google.com') {
      const fileMatch = /^\/file\/d\/([^/]+)/.exec(u.pathname);
      const idParam = u.searchParams.get('id');
      const fileId = fileMatch?.[1] || idParam;
      if (fileId) {
        return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
      }
    }

    // Google Docs / Presentations / Spreadsheets -> /preview
    if (host === 'docs.google.com') {
      const docMatch = /^\/(document|presentation|spreadsheets)\/d\/([^/]+)/.exec(u.pathname);
      if (docMatch) {
        return `https://docs.google.com/${docMatch[1]}/d/${encodeURIComponent(docMatch[2])}/preview`;
      }
    }

    // YouTube watch / youtu.be / shorts -> /embed/
    if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      const vId = u.searchParams.get('v');
      if (u.pathname === '/watch' && vId) {
        return `https://www.youtube.com/embed/${encodeURIComponent(vId)}`;
      }
      const shortsMatch = /^\/shorts\/([^/?#]+)/.exec(u.pathname);
      if (shortsMatch) {
        return `https://www.youtube.com/embed/${encodeURIComponent(shortsMatch[1])}`;
      }
    }
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) {
        return `https://www.youtube.com/embed/${encodeURIComponent(id)}`;
      }
    }

    // Vimeo -> player.vimeo.com
    if (host === 'vimeo.com' || host === 'www.vimeo.com') {
      const vm = /^\/(\d+)/.exec(u.pathname);
      if (vm) {
        return `https://player.vimeo.com/video/${vm[1]}`;
      }
    }

    // Canva design view -> append ?embed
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

function isSafePublicExternalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '::1' ||
      h === '[::1]' ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      h.endsWith('.local') ||
      h.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const embedCheckCache = new Map<string, { embedBlocked: boolean; isPdfContent: boolean; cachedAt: number }>();

async function inspectUrlFrameability(
  targetUrl: string
): Promise<{ embedBlocked: boolean; isPdfContent: boolean }> {
  const clean = (targetUrl || '').trim();
  if (!clean || clean.startsWith('/')) {
    return { embedBlocked: false, isPdfContent: clean.toLowerCase().endsWith('.pdf') };
  }
  try {
    const host = new URL(clean).hostname.toLowerCase();
    if (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'www.youtube.com' ||
      host === 'player.vimeo.com'
    ) {
      return { embedBlocked: false, isPdfContent: false };
    }
  } catch {
    return { embedBlocked: true, isPdfContent: false };
  }

  if (!isSafePublicExternalUrl(clean)) {
    return { embedBlocked: true, isPdfContent: false };
  }

  const cached = embedCheckCache.get(clean);
  const now = Date.now();
  if (cached && now - cached.cachedAt < 15 * 60_000) {
    return { embedBlocked: cached.embedBlocked, isPdfContent: cached.isPdfContent };
  }

  let embedBlocked = false;
  let isPdfContent = clean.toLowerCase().includes('.pdf');
  try {
    const resp = await fetch(clean, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(1800),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
      },
    });
    const xfo = (resp.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (resp.headers.get('content-security-policy') || '').toLowerCase();
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/pdf')) {
      isPdfContent = true;
    }

    if (xfo.includes('deny') || xfo.includes('sameorigin')) {
      embedBlocked = true;
    } else if (csp.includes('frame-ancestors')) {
      const faMatch = /frame-ancestors\s+([^;]+)/.exec(csp);
      const policy = (faMatch?.[1] || '').trim();
      if (policy && !policy.includes('*') && !policy.includes('https:') && !policy.includes('http:')) {
        embedBlocked = true;
      }
    }
    try {
      await resp.body?.cancel();
    } catch {
      // Ignore stream cancel errors
    }
  } catch {
    // Do not force-block on transient server fetch timeout; let browser try direct embed
    embedBlocked = false;
  }

  embedCheckCache.set(clean, { embedBlocked, isPdfContent, cachedAt: now });
  return { embedBlocked, isPdfContent };
}

async function resolveStoryMediaConfig(story: {
  id: number;
  story_mode?: string | null;
  pdf_url?: string | null;
  interactive_url?: string | null;
}): Promise<{ embedUrl: string; embedBlocked: boolean }> {
  if (story.story_mode === 'pdf' && story.pdf_url) {
    const raw = story.pdf_url.trim();
    if (raw.startsWith('/api/uploads/')) {
      return { embedUrl: raw, embedBlocked: false };
    }
    const normalized = normalizeExternalEmbedUrl(raw);
    if (normalized.includes('drive.google.com/file/d/') && normalized.endsWith('/preview')) {
      return { embedUrl: normalized, embedBlocked: false };
    }
    const inspected = await inspectUrlFrameability(normalized);
    if (inspected.embedBlocked && inspected.isPdfContent) {
      return { embedUrl: `/api/public/story-pdf/${story.id}`, embedBlocked: false };
    }
    return { embedUrl: normalized, embedBlocked: inspected.embedBlocked };
  }
  if (story.story_mode === 'interactive_link' && story.interactive_url) {
    const normalized = normalizeExternalEmbedUrl(story.interactive_url);
    const inspected = await inspectUrlFrameability(normalized);
    return { embedUrl: normalized, embedBlocked: inspected.embedBlocked };
  }
  return { embedUrl: '', embedBlocked: false };
}

async function resolvePdfPageCount(pdfUrl?: string | null): Promise<number | null> {
  const cleanUrl = (pdfUrl || '').trim();
  if (!cleanUrl) return null;

  const cached = pdfPageCountCache.get(cleanUrl);
  const now = Date.now();
  if (cached) {
    const ttl = cached.count !== null ? 30 * 60_000 : 5 * 60_000;
    if (now - cached.cachedAt < ttl) {
      return cached.count;
    }
  }

  let pageCount: number | null = null;
  try {
    if (cleanUrl.startsWith('/api/uploads/')) {
      const filename = cleanUrl.slice('/api/uploads/'.length).split('?')[0];
      if (/^[a-zA-Z0-9_-]+\.pdf$/i.test(filename)) {
        const [fileRow] = await db
          .select({ data_base64: uploadedFiles.data_base64 })
          .from(uploadedFiles)
          .where(eq(uploadedFiles.filename, filename))
          .limit(1);
        if (fileRow?.data_base64) {
          pageCount = extractPdfPageCount(Buffer.from(fileRow.data_base64, 'base64'));
        } else {
          const resolved = path.resolve(legacyUploadsDir, filename);
          if (resolved.startsWith(legacyUploadsDir + path.sep) && fs.existsSync(resolved)) {
            pageCount = extractPdfPageCount(fs.readFileSync(resolved));
          }
        }
      }
    } else if (/^https?:\/\//i.test(cleanUrl)) {
      const fetchUrl = normalizeRemotePdfFetchUrl(cleanUrl);
      if (isSafePublicExternalUrl(fetchUrl)) {
        const resp = await fetch(fetchUrl, {
          signal: AbortSignal.timeout(2500),
          headers: { Accept: 'application/pdf,*/*' },
        });
        if (resp.ok) {
          const contentLen = Number(resp.headers.get('content-length') || 0);
          if (!contentLen || contentLen <= 15 * 1024 * 1024) {
            const arrBuf = await resp.arrayBuffer();
            if (arrBuf.byteLength > 0 && arrBuf.byteLength <= 15 * 1024 * 1024) {
              pageCount = extractPdfPageCount(Buffer.from(arrBuf));
            }
          }
        }
      }
    }
  } catch {
    pageCount = null;
  }

  pdfPageCountCache.set(cleanUrl, { count: pageCount, cachedAt: now });
  return pageCount;
}

function computeRequiredReadingSeconds(
  story: { story_mode?: string | null; estimated_minutes?: number | null; paragraphs?: string[] },
  track: string,
  pdfPageCount: number | null
): number {
  const isHemam = track === 'hemam';
  const estMins = Math.max(1, Number(story.estimated_minutes || 3));
  if (story.story_mode === 'pdf') {
    if (pdfPageCount && pdfPageCount > 0) {
      const perPage = isHemam ? 18 : 22;
      return Math.max(30, Math.min(pdfPageCount * perPage, 600));
    }
    return Math.max(60, Math.min(estMins * (isHemam ? 30 : 40), 360));
  }
  if (story.story_mode === 'interactive_link') {
    return Math.max(45, Math.min(estMins * (isHemam ? 25 : 35), 300));
  }
  const wordCount = (story.paragraphs || [])
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(8, Math.min(Math.ceil(wordCount / 4), 45));
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res, next)).catch(next);
  };
}

function constantTimeEquals(a: string, b: string): boolean {
  const h1 = crypto.createHash('sha256').update(a).digest();
  const h2 = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(h1, h2);
}

const ACCESS_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

async function generateStudentAccessCode(existingSet?: Set<string>): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    let chars = '';
    for (let i = 0; i < 8; i++) {
      chars += ACCESS_CODE_ALPHABET[crypto.randomInt(0, ACCESS_CODE_ALPHABET.length)];
    }
    const formatted = `SD-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
    if (existingSet) {
      if (!existingSet.has(formatted)) {
        existingSet.add(formatted);
        return formatted;
      }
      continue;
    }
    const [found] = await db
      .select({ id: students.id })
      .from(students)
      .where(eq(students.access_code, formatted))
      .limit(1);
    if (!found) {
      return formatted;
    }
  }
  throw new Error('Failed to generate unique student access code');
}

function normalizeAccessCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 10 && cleaned.startsWith('SD')) {
    return `SD-${cleaned.slice(2, 6)}-${cleaned.slice(6, 10)}`;
  }
  if (cleaned.length === 8) {
    return `SD-${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
  }
  return raw.trim().toUpperCase();
}

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeStudentNumber(raw: string): string {
  return normalizeDigits(raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]+/g, '')
    .trim()
    .toUpperCase();
}

function normalizePinInput(raw: string): string {
  return normalizeDigits(raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]+/g, '')
    .trim();
}

function normalizePhoneInput(raw: string): string {
  return normalizeDigits(raw)
    .trim()
    .replace(/[^\d+]/g, '')
    .replace(/(?!^)\+/g, '');
}

function isValidPhone(cleanPhone: string): boolean {
  const digits = cleanPhone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function phoneDigitsTail(raw: string): string {
  const digits = normalizeDigits(raw).replace(/\D/g, '');
  return digits.length > 9 ? digits.slice(-9) : digits;
}

function normalizeArabicText(raw: string): string {
  return raw
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function deriveDefaultPinFromNumber(studentNumber: string): string {
  const normalized = normalizeStudentNumber(studentNumber);
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length >= 4) {
    return digitsOnly.slice(-4);
  }
  return normalized.slice(-4);
}

function deriveLegacyLeftPinFromNumber(studentNumber: string): string {
  const normalized = normalizeStudentNumber(studentNumber);
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length >= 4) {
    return digitsOnly.slice(0, 4);
  }
  return normalized.slice(0, 4);
}

async function migrateLeft4StudentPins(): Promise<number> {
  const rows = await db
    .select({
      id: students.id,
      student_number: students.student_number,
      pin_hash: students.pin_hash,
    })
    .from(students)
    .where(and(isNotNull(students.student_number), ne(students.student_number, '')));

  let updatedCount = 0;
  for (const row of rows) {
    const cleanNum = normalizeStudentNumber(row.student_number || '');
    if (cleanNum.length < 4) continue;
    const oldLeftPin = deriveLegacyLeftPinFromNumber(cleanNum);
    const newRightPin = deriveDefaultPinFromNumber(cleanNum);
    if (oldLeftPin.length >= 4 && newRightPin.length >= 4 && oldLeftPin !== newRightPin) {
      if (verifySecret(oldLeftPin, row.pin_hash)) {
        await db
          .update(students)
          .set({ pin_hash: hashSecret(newRightPin) })
          .where(eq(students.id, row.id));
        updatedCount += 1;
      }
    }
  }
  return updatedCount;
}

let pinMigrationPromise: Promise<void> | null = null;
function ensureRight4PinsMigrated(): Promise<void> {
  if (!pinMigrationPromise) {
    pinMigrationPromise = migrateLeft4StudentPins()
      .then(() => undefined)
      .catch(() => {
        pinMigrationPromise = null;
      });
  }
  return pinMigrationPromise;
}

let participantSyncPromise: Promise<void> | null = null;
function ensureAutoParticipantsSynced(): Promise<void> {
  if (!participantSyncPromise) {
    participantSyncPromise = db
      .update(students)
      .set({ is_participant: 1 })
      .where(
        and(
          eq(students.is_participant, 0),
          sql`(
            (${students.is_external} = 1 AND coalesce(${students.access_code}, '') <> '')
            OR (
              ${students.is_external} = 0
              AND (
                ${students.last_active_at} > ${students.created_at} + interval '10 seconds'
                OR EXISTS (SELECT 1 FROM student_story_progress p WHERE p.student_id = ${students.id})
                OR EXISTS (SELECT 1 FROM student_answers a WHERE a.student_id = ${students.id})
                OR EXISTS (SELECT 1 FROM summaries sm WHERE sm.student_id = ${students.id})
              )
            )
          )`
        )
      )
      .then(() => undefined)
      .catch(() => {
        participantSyncPromise = null;
      });
  }
  return participantSyncPromise;
}

function matchesSchoolFilter(isExternal: number | boolean | null | undefined, schoolFilter?: string): boolean {
  if (schoolFilter === 'sadara') return !Boolean(isExternal);
  if (schoolFilter === 'external') return Boolean(isExternal);
  return true;
}

const authFailures = new Map<string, { count: number; resetAt: number }>();

function checkAuthThrottle(key: string, maxAttempts = 15, windowMs = 5 * 60 * 1000): boolean {
  const now = Date.now();
  const entry = authFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    return true;
  }
  return entry.count < maxAttempts;
}

function recordAuthFailure(key: string, windowMs = 5 * 60 * 1000): void {
  const now = Date.now();
  const entry = authFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    authFailures.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

function clearAuthFailures(key: string): void {
  authFailures.delete(key);
}

async function getAdminAuthMode(): Promise<{ hasEnvPasscode: boolean; needsSetup: boolean }> {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    return { hasEnvPasscode: true, needsSetup: false };
  }
  const [row] = await db
    .select({ admin_passcode_hash: platformSettings.admin_passcode_hash })
    .from(platformSettings)
    .where(eq(platformSettings.id, 1))
    .limit(1);
  return {
    hasEnvPasscode: false,
    needsSetup: !row?.admin_passcode_hash,
  };
}

async function isTeacherAuthorizedForStudent(
  teacherId: number,
  studentGradeId: number,
  studentSection: string
): Promise<boolean> {
  const [t] = await db
    .select({
      assigned_grades: teachers.assigned_grades,
      assigned_sections: teachers.assigned_sections,
    })
    .from(teachers)
    .where(and(eq(teachers.id, teacherId), eq(teachers.is_active, 1)))
    .limit(1);
  if (!t) return false;
  const gList = parseJsonSafe<number[]>(t.assigned_grades, []);
  const sList = parseJsonSafe<string[]>(t.assigned_sections, []);
  const gradeOk = gList.length === 0 || gList.includes(studentGradeId);
  const secOk = sList.length === 0 || sList.includes(studentSection);
  return gradeOk && secOk;
}

async function getTeacherScopeFilter(teacherId: number): Promise<{
  active: boolean;
  grades: number[];
  sections: string[];
}> {
  const [t] = await db
    .select({
      assigned_grades: teachers.assigned_grades,
      assigned_sections: teachers.assigned_sections,
    })
    .from(teachers)
    .where(and(eq(teachers.id, teacherId), eq(teachers.is_active, 1)))
    .limit(1);
  if (!t) return { active: false, grades: [], sections: [] };
  return {
    active: true,
    grades: parseJsonSafe<number[]>(t.assigned_grades, []),
    sections: parseJsonSafe<string[]>(t.assigned_sections, []),
  };
}

function getPlatformBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

export function createApiRouter(): Router {
  const router = express.Router();

  // Lazy single-flight PostgreSQL seeding on first API hit (no startup probes)
  router.use(async (_req, res, next) => {
    try {
      await ensureDatabaseSeeded();
      void ensureRight4PinsMigrated();
      void ensureAutoParticipantsSynced();
      next();
    } catch (err) {
      console.error('Database seed/connection error:', err);
      res.status(500).json({ error: 'تعذر الاتصال بقاعدة البيانات السحابية. يرجى المحاولة بعد قليل.' });
    }
  });

  // ---------------- PUBLIC ENDPOINTS (No PII) ----------------
  router.get(
    '/public/home',
    asyncHandler(async (_req, res) => {
      const [
        settings,
        allGrades,
        allHemamPassports,
        activeBadges,
        storyCounts,
        [studentsCountRow],
        [completedReadsRow],
      ] = await Promise.all([
        getSettings(),
        db
          .select({
            id: grades.id,
            name: grades.name,
            level_order: grades.level_order,
            is_active: grades.is_active,
            description: grades.description,
          })
          .from(grades)
          .orderBy(asc(grades.level_order)),
        db
          .select()
          .from(passports)
          .where(and(eq(passports.track, 'hemam'), eq(passports.is_hidden, 0)))
          .orderBy(asc(passports.order_index)),
        db
          .select({
            id: badges.id,
            title: badges.title,
            description: badges.description,
            icon: badges.icon,
            color: badges.color,
          })
          .from(badges)
          .where(eq(badges.is_active, 1)),
        db
          .select({
            passport_id: stories.passport_id,
            status: stories.status,
            c: sql<number>`count(*)::int`,
          })
          .from(stories)
          .groupBy(stories.passport_id, stories.status),
        db.select({ c: sql<number>`count(*)::int` }).from(students),
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(studentStoryProgress)
          .where(eq(studentStoryProgress.status, 'completed')),
      ]);

      const activeGrade = allGrades.find((g) => g.is_active === 1) || allGrades[0];
      let gradePassports = activeGrade
        ? await db
            .select()
            .from(passports)
            .where(and(eq(passports.grade_id, activeGrade.id), eq(passports.track, 'general'), eq(passports.is_hidden, 0)))
            .orderBy(asc(passports.order_index))
        : [];
      if (gradePassports.length === 0) {
        const hasAnyInActiveGrade = activeGrade
          ? (
              await db
                .select({ id: passports.id })
                .from(passports)
                .where(and(eq(passports.grade_id, activeGrade.id), eq(passports.track, 'general')))
                .limit(1)
            ).length > 0
          : false;
        if (!hasAnyInActiveGrade) {
          const allGeneral = await db
            .select()
            .from(passports)
            .where(and(eq(passports.track, 'general'), eq(passports.is_hidden, 0)))
            .orderBy(asc(passports.grade_id), asc(passports.order_index));
          if (allGeneral.length > 0) {
            const fallbackGradeId = allGeneral[0].grade_id;
            gradePassports = allGeneral.filter((p) => p.grade_id === fallbackGradeId);
          }
        }
      }

      const totalMap = new Map<number, number>();
      const publishedMap = new Map<number, number>();
      let publishedStories = 0;
      let totalStorySlots = 0;

      for (const row of storyCounts) {
        totalStorySlots += row.c;
        totalMap.set(row.passport_id, (totalMap.get(row.passport_id) || 0) + row.c);
        if (row.status === 'published') {
          publishedStories += row.c;
          publishedMap.set(row.passport_id, (publishedMap.get(row.passport_id) || 0) + row.c);
        }
      }

      const mapPassport = (p: typeof gradePassports[number]) => ({
        ...p,
        is_open: Boolean(p.is_open),
        is_hidden: Boolean(p.is_hidden),
        target_skills: parseJsonSafe(p.target_skills, []),
        summary_hints: parseJsonSafe(p.summary_hints, []),
        total_slots: totalMap.get(p.id) || 0,
        published_count: publishedMap.get(p.id) || 0,
      });

      res.json({
        settings,
        grades: allGrades.map((g) => ({ ...g, is_active: Boolean(g.is_active) })),
        passports: gradePassports.map(mapPassport),
        hemamPassports: allHemamPassports.map(mapPassport),
        badges: activeBadges,
        stats: {
          activeGrades: allGrades.filter((g) => g.is_active === 1).length,
          totalPassports: gradePassports.length,
          publishedStories,
          totalStorySlots,
          activeStudents: studentsCountRow?.c || 0,
          completedReads: completedReadsRow?.c || 0,
        },
      });
    })
  );

  // Uploaded images & PDFs stored in Cloud SQL (cross-device & stateless) with legacy disk fallback
  router.get(
    '/uploads/:filename',
    asyncHandler(async (req, res) => {
      const filename = req.params.filename || '';
      if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|pdf)$/.test(filename)) {
        return res.status(400).json({ error: 'اسم ملف غير صالح.' });
      }

      const [fileRow] = await db
        .select({
          mime_type: uploadedFiles.mime_type,
          data_base64: uploadedFiles.data_base64,
        })
        .from(uploadedFiles)
        .where(eq(uploadedFiles.filename, filename))
        .limit(1);

      if (fileRow) {
        const buffer = Buffer.from(fileRow.data_base64, 'base64');
        res.setHeader('Content-Type', fileRow.mime_type);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (filename.toLowerCase().endsWith('.pdf')) {
          res.setHeader('Content-Disposition', 'inline');
        }
        return res.send(buffer);
      }

      const resolved = path.resolve(legacyUploadsDir, filename);
      if (resolved.startsWith(legacyUploadsDir + path.sep) && fs.existsSync(resolved)) {
        if (filename.toLowerCase().endsWith('.pdf')) {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'inline');
        }
        return res.sendFile(resolved);
      }

      return res.status(404).json({ error: 'الملف غير موجود.' });
    })
  );

  // Same-origin inline PDF stream fallback for published external PDF links that block iframes
  router.get(
    '/public/story-pdf/:storyId',
    asyncHandler(async (req, res) => {
      const storyId = Number(req.params.storyId);
      if (!Number.isInteger(storyId) || storyId <= 0) {
        return res.status(400).json({ error: 'معرف القصة غير صالح.' });
      }
      const [story] = await db
        .select({
          id: stories.id,
          story_mode: stories.story_mode,
          pdf_url: stories.pdf_url,
          status: stories.status,
        })
        .from(stories)
        .where(and(eq(stories.id, storyId), eq(stories.status, 'published')))
        .limit(1);

      if (!story || story.story_mode !== 'pdf' || !story.pdf_url) {
        return res.status(404).json({ error: 'ملف القصة غير موجود.' });
      }
      const fetchUrl = normalizeRemotePdfFetchUrl(story.pdf_url.trim());
      if (!isSafePublicExternalUrl(fetchUrl)) {
        return res.status(400).json({ error: 'رابط الملف غير مدعوم.' });
      }
      const resp = await fetch(fetchUrl, {
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/pdf,*/*',
        },
      });
      if (!resp.ok) {
        return res.status(502).json({ error: 'تعذر جلب ملف PDF.' });
      }
      const arrBuf = await resp.arrayBuffer();
      if (arrBuf.byteLength === 0 || arrBuf.byteLength > 15 * 1024 * 1024) {
        return res.status(413).json({ error: 'حجم الملف غير مناسب للعرض المباشر.' });
      }
      const buf = Buffer.from(arrBuf);
      if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
        return res.status(415).json({ error: 'الرابط لا يشير إلى ملف PDF مباشر.' });
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(buf);
    })
  );

  // ---------------- AUTH ENDPOINTS ----------------
  router.get(
    '/auth/me',
    asyncHandler(async (req, res) => {
      const found = await getSessionFromHeader(req);
      if (!found) {
        return res.status(401).json({ error: 'غير مسجل الدخول.' });
      }
      res.json({ user: found.user });
    })
  );

  router.post(
    '/auth/logout',
    asyncHandler(async (req, res) => {
      const found = await getSessionFromHeader(req);
      if (found) {
        await revokeSession(found.token);
      }
      res.json({ ok: true });
    })
  );

  // Firebase Google Auth user sync endpoint (persists linked Firebase users in Cloud SQL)
  router.post(
    '/auth/firebase-sync',
    requireFirebaseAuth,
    asyncHandler(async (req, res) => {
      const fbReq = req as unknown as FirebaseAuthRequest;
      const uid = fbReq.user?.uid;
      const email = fbReq.user?.email || '';
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const syncedUser = await getOrCreateUser(uid, email);
      res.json({ ok: true, account: syncedUser });
    })
  );

  router.get(
    '/auth/admin/status',
    asyncHandler(async (_req, res) => {
      res.json(await getAdminAuthMode());
    })
  );

  router.post(
    '/auth/admin/setup',
    asyncHandler(async (req, res) => {
      const { passcode } = req.body as { passcode?: string };
      const mode = await getAdminAuthMode();
      if (mode.hasEnvPasscode || !mode.needsSetup) {
        return res.status(409).json({ error: 'تم إعداد كلمة مرور الإدارة مسبقًا.' });
      }
      if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 6) {
        return res.status(400).json({ error: 'يرجى اختيار كلمة مرور مكونة من 6 أحرف على الأقل.' });
      }
      const hash = hashSecret(passcode.trim());
      const updated = await db
        .update(platformSettings)
        .set({ admin_passcode_hash: hash })
        .where(and(eq(platformSettings.id, 1), sql`${platformSettings.admin_passcode_hash} IS NULL`))
        .returning({ id: platformSettings.id });

      if (updated.length === 0) {
        return res.status(409).json({ error: 'تم إعداد كلمة مرور الإدارة مسبقًا.' });
      }
      const user = { role: 'admin' as const, userId: 1, name: 'مدير المنصة', canEditContent: true };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  router.post(
    '/auth/admin/login',
    asyncHandler(async (req, res) => {
      const { passcode } = req.body as { passcode?: string };
      const throttleKey = `admin:${req.ip || 'unknown'}`;
      if (!checkAuthThrottle(throttleKey, 20)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها. انتظر بضع دقائق وحاول مجددًا.' });
      }
      if (!passcode || typeof passcode !== 'string') {
        return res.status(400).json({ error: 'يرجى إدخال رمز الإدارة.' });
      }
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      let valid = false;
      if (envPass.length > 0) {
        valid = constantTimeEquals(passcode.trim(), envPass);
      } else {
        const [row] = await db
          .select({ admin_passcode_hash: platformSettings.admin_passcode_hash })
          .from(platformSettings)
          .where(eq(platformSettings.id, 1))
          .limit(1);
        if (!row?.admin_passcode_hash) {
          return res.status(400).json({ error: 'لم يتم إعداد كلمة مرور الإدارة بعد.' });
        }
        valid = verifySecret(passcode.trim(), row.admin_passcode_hash);
      }
      if (!valid) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({ error: 'رمز الدخول غير صحيح.' });
      }
      clearAuthFailures(throttleKey);
      const user = { role: 'admin' as const, userId: 1, name: 'مدير المنصة', canEditContent: true };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  router.post(
    '/auth/student/register',
    asyncHandler(async (req, res) => {
      const {
        fullName,
        gradeId,
        section,
        pin,
        isExternal,
        schoolName,
        schoolPhone,
        parentPhone,
        studentNumber,
        track,
      } = req.body as {
        fullName?: string;
        gradeId?: number;
        section?: string;
        pin?: string;
        isExternal?: boolean;
        schoolName?: string;
        schoolPhone?: string;
        parentPhone?: string;
        studentNumber?: string;
        track?: string;
      };
      const cleanName = (fullName || '').trim().replace(/\s+/g, ' ');
      const externalFlag = Boolean(isExternal);
      const cleanTrack = track === 'hemam' ? 'hemam' : 'general';
      const settingsSchool = (await getSettings()).school_name || 'مدرسة الصدارة';
      const cleanSchoolName = externalFlag ? (schoolName || '').trim().replace(/\s+/g, ' ') : settingsSchool;
      const cleanSchoolPhone = normalizePhoneInput(schoolPhone || '');
      const cleanParentPhone = normalizePhoneInput(parentPhone || '');
      const cleanNumber = normalizeStudentNumber(studentNumber || '');
      const cleanPin = normalizePinInput(pin || '');

      if (cleanName.length < 3) {
        return res.status(400).json({ error: 'يرجى كتابة اسم الطالب الثلاثي أو الثنائي بشكل صحيح.' });
      }
      if (!gradeId || !Number.isInteger(Number(gradeId))) {
        return res.status(400).json({ error: 'يرجى اختيار الصف الدراسي.' });
      }
      if (externalFlag && cleanSchoolName.length < 2) {
        return res.status(400).json({ error: 'يرجى كتابة اسم مدرستك.' });
      }
      if (externalFlag && !isValidPhone(cleanSchoolPhone)) {
        return res.status(400).json({
          error: 'يرجى كتابة رقم هاتف المدرسة بشكل صحيح (7 أرقام على الأقل) لطلبة المدارس الأخرى.',
        });
      }
      if (externalFlag && !isValidPhone(cleanParentPhone)) {
        return res.status(400).json({
          error: 'يرجى كتابة رقم هاتف ولي الأمر بشكل صحيح (7 أرقام على الأقل) للتواصل وإرسال الكود.',
        });
      }
      const cleanSection = externalFlag
        ? `خارجي - ${cleanSchoolName.slice(0, 40)}`
        : (section || '').trim();
      if (!externalFlag && !cleanSection) {
        return res.status(400).json({ error: 'يرجى تحديد الشعبة.' });
      }
      if (cleanPin.length > 0 && !/^\d{4,6}$/.test(cleanPin)) {
        return res.status(400).json({ error: 'رمز الدخول (PIN) يجب أن يكون من 4 إلى 6 أرقام.' });
      }

      const [grade] = await db
        .select()
        .from(grades)
        .where(and(eq(grades.id, Number(gradeId)), eq(grades.is_active, 1)))
        .limit(1);
      if (!grade) {
        return res.status(400).json({ error: 'الصف المختار غير متاح حاليًا.' });
      }

      if (cleanNumber.length > 0) {
        const [numDup] = await db
          .select({ id: students.id })
          .from(students)
          .where(eq(students.student_number, cleanNumber))
          .limit(1);
        if (numDup) {
          return res.status(409).json({
            error: 'رقم الطالب مضاف مسبقًا من إدارة المدرسة. يمكنك الدخول مباشرة برقم الطالب وآخر ٤ أرقام منه (من اليمين).',
          });
        }
      }

      const [duplicate] = await db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.full_name, cleanName),
            eq(students.grade_id, grade.id),
            eq(students.section, cleanSection)
          )
        )
        .limit(1);
      if (duplicate) {
        return res.status(409).json({
          error: 'يوجد حساب مسجل بهذا الاسم والصف والمدرسة مسبقًا. استخدم «الدخول بالكود» أو تواصل مع معلمك.',
        });
      }

      const accessCode = await generateStudentAccessCode();
      const initialPin =
        cleanPin.length > 0
          ? cleanPin
          : cleanNumber.length >= 4
          ? deriveDefaultPinFromNumber(cleanNumber)
          : crypto.randomBytes(16).toString('hex');
      const pinHash = hashSecret(initialPin);

      const [created] = await db
        .insert(students)
        .values({
          full_name: cleanName,
          grade_id: grade.id,
          section: cleanSection,
          pin_hash: pinHash,
          student_number: cleanNumber || null,
          school_name: cleanSchoolName,
          school_phone: cleanSchoolPhone,
          parent_phone: cleanParentPhone,
          is_external: externalFlag ? 1 : 0,
          access_code: accessCode,
          track: cleanTrack,
          is_participant: 1,
        })
        .returning({ id: students.id });

      const user = {
        role: 'student' as const,
        userId: created.id,
        name: cleanName,
        gradeId: grade.id,
        gradeName: grade.name,
        section: cleanSection,
        schoolName: cleanSchoolName,
        schoolPhone: cleanSchoolPhone || null,
        parentPhone: cleanParentPhone || null,
        isExternal: externalFlag,
        studentNumber: cleanNumber || null,
        accessCode,
        track: cleanTrack as 'general' | 'hemam',
        isParticipant: true,
      };
      const token = await createSession(user);
      triggerAutoExternalSync('student_registered');
      res.json({ token, user, accessCode });
    })
  );

  // School student login with student number + rightmost 4 digits PIN
  router.post(
    '/auth/student/login-number',
    asyncHandler(async (req, res) => {
      const { studentNumber, pin } = req.body as { studentNumber?: string; pin?: string };
      const cleanNumber = normalizeStudentNumber(studentNumber || '');
      const cleanPin = normalizePinInput(pin || '');
      const throttleKey = `stnum:${req.ip || 'unknown'}:${cleanNumber}`;
      if (!checkAuthThrottle(throttleKey, 15)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها لهذا الرقم. حاول بعد دقائق.' });
      }

      if (!cleanNumber || !cleanPin) {
        return res.status(400).json({ error: 'يرجى إدخال رقم الطالب وكلمة المرور (آخر ٤ أرقام من رقم الطالب من جهة اليمين).' });
      }

      const [directMatch] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          grade_name: grades.name,
          grade_active: grades.is_active,
          section: students.section,
          pin_hash: students.pin_hash,
          student_number: students.student_number,
          school_name: students.school_name,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.student_number, cleanNumber))
        .limit(1);

      let student: typeof directMatch | undefined = directMatch;
      if (!student) {
        const candidates = await db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            grade_name: grades.name,
            grade_active: grades.is_active,
            section: students.section,
            pin_hash: students.pin_hash,
            student_number: students.student_number,
            school_name: students.school_name,
            is_external: students.is_external,
            access_code: students.access_code,
            track: students.track,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .where(and(isNotNull(students.student_number), ne(students.student_number, '')));
        student = candidates.find((row) => normalizeStudentNumber(row.student_number || '') === cleanNumber);
      }

      if (!student) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({
          error: 'رقم الطالب غير مسجل في قوائم المدرسة. تأكد من الرقم أو اطلب من الإدارة إضافتك في شعبتك.',
        });
      }
      if (!verifySecret(cleanPin, student.pin_hash)) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({
          error: 'كلمة المرور غير صحيحة لهذا الرقم. (كلمة المرور الافتراضية لطلاب المدرسة هي آخر ٤ أرقام من رقم الطالب من جهة اليمين).',
        });
      }
      if (!student.grade_active) {
        return res.status(403).json({ error: 'هذا الصف معطّل حاليًا من قبل الإدارة.' });
      }

      clearAuthFailures(throttleKey);
      const settings = await getSettings();
      await db
        .update(students)
        .set({ last_active_at: new Date(), is_participant: 1 })
        .where(eq(students.id, student.id));

      const user = {
        role: 'student' as const,
        userId: student.id,
        name: student.full_name,
        gradeId: student.grade_id,
        gradeName: student.grade_name,
        section: student.section,
        schoolName: student.school_name || settings.school_name,
        isExternal: Boolean(student.is_external),
        studentNumber: student.student_number,
        accessCode: student.access_code,
        track: (student.track === 'hemam' ? 'hemam' : 'general') as 'general' | 'hemam',
        isParticipant: true,
      };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  // Passwordless student login via unique generated Access Code
  router.post(
    '/auth/student/login-code',
    asyncHandler(async (req, res) => {
      const { code } = req.body as { code?: string };
      const normalized = normalizeAccessCode(code || '');
      const throttleKey = `stcode:${req.ip || 'unknown'}`;
      if (!checkAuthThrottle(throttleKey, 40)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها. يرجى الانتظار بضع دقائق.' });
      }

      if (!normalized || normalized.length < 6) {
        return res.status(400).json({ error: 'يرجى إدخال كود الدخول الخاص بك بشكل صحيح.' });
      }

      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          grade_name: grades.name,
          grade_active: grades.is_active,
          section: students.section,
          student_number: students.student_number,
          school_name: students.school_name,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.access_code, normalized))
        .limit(1);

      if (!student) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({ error: 'كود الدخول غير موجود. تأكد من كتابته كما ظهر لك عند التسجيل.' });
      }
      if (!student.grade_active) {
        return res.status(403).json({ error: 'هذا الصف معطّل حاليًا من قبل الإدارة.' });
      }

      clearAuthFailures(throttleKey);
      const settings = await getSettings();
      await db
        .update(students)
        .set({ last_active_at: new Date(), is_participant: 1 })
        .where(eq(students.id, student.id));

      const user = {
        role: 'student' as const,
        userId: student.id,
        name: student.full_name,
        gradeId: student.grade_id,
        gradeName: student.grade_name,
        section: student.section,
        schoolName: student.school_name || settings.school_name,
        isExternal: Boolean(student.is_external),
        studentNumber: student.student_number,
        accessCode: student.access_code,
        track: (student.track === 'hemam' ? 'hemam' : 'general') as 'general' | 'hemam',
        isParticipant: true,
      };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  // Recover / resend access code by registered phone + student name (for returning external or code-based students)
  router.post(
    '/auth/student/recover-code',
    asyncHandler(async (req, res) => {
      const { phone, fullName } = req.body as { phone?: string; fullName?: string };
      const cleanPhone = normalizePhoneInput(phone || '');
      const cleanDigits = cleanPhone.replace(/\D/g, '');
      const cleanNameNorm = normalizeArabicText(fullName || '');

      const throttleKey = `strecover:${req.ip || 'unknown'}:${cleanDigits.slice(-9)}`;
      if (!checkAuthThrottle(throttleKey, 12)) {
        return res.status(429).json({
          error: 'تم تجاوز عدد محاولات استرجاع الكود. يرجى الانتظار بضع دقائق.',
        });
      }

      if (!isValidPhone(cleanPhone)) {
        return res.status(400).json({
          error: 'يرجى كتابة رقم الهاتف المسجل بشكل صحيح (7 أرقام على الأقل).',
        });
      }
      if (cleanNameNorm.length < 3) {
        return res.status(400).json({
          error: 'يرجى كتابة اسم الطالب المسجل للتحقق قبل إرسال الكود.',
        });
      }

      const targetTail = phoneDigitsTail(cleanPhone);
      const nameParts = cleanNameNorm.split(' ').filter((p) => p.length >= 2);

      const candidates = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          grade_name: grades.name,
          grade_active: grades.is_active,
          section: students.section,
          student_number: students.student_number,
          school_name: students.school_name,
          school_phone: students.school_phone,
          parent_phone: students.parent_phone,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(
          sql`(coalesce(${students.parent_phone}, '') <> '' OR coalesce(${students.school_phone}, '') <> '')`
        );

      const matched = candidates.find((row) => {
        const pTail = phoneDigitsTail(row.parent_phone || '');
        const sTail = phoneDigitsTail(row.school_phone || '');
        const phoneMatches =
          (pTail.length >= 7 && (pTail === targetTail || pTail.endsWith(targetTail) || targetTail.endsWith(pTail))) ||
          (sTail.length >= 7 && (sTail === targetTail || sTail.endsWith(targetTail) || targetTail.endsWith(sTail)));
        if (!phoneMatches) return false;

        const dbNameNorm = normalizeArabicText(row.full_name || '');
        if (dbNameNorm === cleanNameNorm) return true;
        if (nameParts.length >= 2 && nameParts.every((part) => dbNameNorm.includes(part))) {
          return true;
        }
        return false;
      });

      if (!matched) {
        recordAuthFailure(throttleKey);
        return res.status(404).json({
          error: 'لم يتم العثور على حساب طالب مطابق لرقم الهاتف والاسم المدخلين. تأكد من كتابتهما كما سجّلت بهما.',
        });
      }

      if (!matched.grade_active) {
        return res.status(403).json({ error: 'هذا الصف معطّل حاليًا من قبل الإدارة.' });
      }

      clearAuthFailures(throttleKey);
      let activeCode = matched.access_code || '';
      if (!activeCode) {
        activeCode = await generateStudentAccessCode();
        await db
          .update(students)
          .set({ access_code: activeCode, last_active_at: new Date(), is_participant: 1 })
          .where(eq(students.id, matched.id));
      } else {
        await db
          .update(students)
          .set({ last_active_at: new Date(), is_participant: 1 })
          .where(eq(students.id, matched.id));
      }

      const settings = await getSettings();
      const user = {
        role: 'student' as const,
        userId: matched.id,
        name: matched.full_name,
        gradeId: matched.grade_id,
        gradeName: matched.grade_name,
        section: matched.section,
        schoolName: matched.school_name || settings.school_name,
        schoolPhone: matched.school_phone || null,
        parentPhone: matched.parent_phone || null,
        isExternal: Boolean(matched.is_external),
        studentNumber: matched.student_number,
        accessCode: activeCode,
        track: (matched.track === 'hemam' ? 'hemam' : 'general') as 'general' | 'hemam',
        isParticipant: true,
      };
      const token = await createSession(user);
      triggerAutoExternalSync('student_code_recovered');
      res.json({
        ok: true,
        accessCode: activeCode,
        phone: matched.parent_phone || matched.school_phone || cleanPhone,
        user,
        token,
      });
    })
  );

  router.post(
    '/auth/student/login',
    asyncHandler(async (req, res) => {
      const { fullName, gradeId, section, pin } = req.body as {
        fullName?: string;
        gradeId?: number;
        section?: string;
        pin?: string;
      };
      const cleanName = (fullName || '').trim().replace(/\s+/g, ' ');
      const cleanSection = (section || '').trim();
      const cleanPin = normalizePinInput(pin || '');
      const throttleKey = `stlegacy:${req.ip || 'unknown'}:${cleanName}`;
      if (!checkAuthThrottle(throttleKey, 15)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات. حاول بعد دقائق.' });
      }

      if (!cleanName || !gradeId || !cleanSection || !cleanPin) {
        return res.status(400).json({ error: 'يرجى تعبئة الاسم والصف والشعبة ورمز الدخول.' });
      }

      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          grade_name: grades.name,
          grade_active: grades.is_active,
          section: students.section,
          pin_hash: students.pin_hash,
          student_number: students.student_number,
          school_name: students.school_name,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(
          and(
            eq(students.full_name, cleanName),
            eq(students.grade_id, Number(gradeId)),
            eq(students.section, cleanSection)
          )
        )
        .limit(1);

      if (!student || !verifySecret(cleanPin, student.pin_hash)) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({ error: 'بيانات الدخول أو رمز الـ PIN غير صحيحة.' });
      }
      if (!student.grade_active) {
        return res.status(403).json({ error: 'هذا الصف معطّل حاليًا من قبل الإدارة.' });
      }

      clearAuthFailures(throttleKey);
      const settings = await getSettings();
      await db
        .update(students)
        .set({ last_active_at: new Date(), is_participant: 1 })
        .where(eq(students.id, student.id));

      const user = {
        role: 'student' as const,
        userId: student.id,
        name: student.full_name,
        gradeId: student.grade_id,
        gradeName: student.grade_name,
        section: student.section,
        schoolName: student.school_name || settings.school_name,
        isExternal: Boolean(student.is_external),
        studentNumber: student.student_number,
        accessCode: student.access_code,
        track: (student.track === 'hemam' ? 'hemam' : 'general') as 'general' | 'hemam',
        isParticipant: true,
      };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  router.post(
    '/auth/teacher/login',
    asyncHandler(async (req, res) => {
      const { username, password } = req.body as { username?: string; password?: string };
      const cleanUser = (username || '').trim();
      const cleanPassword = normalizeDigits(password || '').trim();
      const throttleKey = `teacher:${req.ip || 'unknown'}:${cleanUser.toLowerCase()}`;
      if (!checkAuthThrottle(throttleKey, 15)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها. حاول بعد دقائق.' });
      }
      if (!cleanUser || !cleanPassword) {
        return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      }
      const [teacher] = await db
        .select()
        .from(teachers)
        .where(
          and(
            sql`LOWER(TRIM(${teachers.username})) = LOWER(${cleanUser})`,
            eq(teachers.is_active, 1)
          )
        )
        .limit(1);

      if (!teacher || !verifySecret(cleanPassword, teacher.password_hash)) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({ error: 'بيانات دخول المعلم غير صحيحة.' });
      }

      clearAuthFailures(throttleKey);
      const user = {
        role: 'teacher' as const,
        userId: teacher.id,
        name: teacher.full_name,
        canEditContent: Boolean(teacher.can_edit_content),
        specialty: teacher.specialty || 'معلم',
      };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  const LEADERSHIP_SPECIALTIES = new Set([
    'مدير مدرسة',
    'مديرة المدرسة',
    'مديرة مدرسة',
    'مساعد مدير',
    'مساعد المدير',
    'مديرة النطاق',
    'مديرة نطاق',
    'عضو قيادة عليا',
    'القيادة العليا بالمدرسة',
    'رئيسة هيئة تدريس المواد العربية',
    'إداري',
  ]);

  router.post(
    '/auth/leadership/login',
    asyncHandler(async (req, res) => {
      const { username, password } = req.body as { username?: string; password?: string };
      const cleanUser = (username || '').trim();
      const cleanPassword = normalizeDigits(password || '').trim();
      const throttleKey = `leadership:${req.ip || 'unknown'}:${cleanUser.toLowerCase()}`;
      if (!checkAuthThrottle(throttleKey, 15)) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها. حاول بعد دقائق.' });
      }
      if (!cleanUser || !cleanPassword) {
        return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      }
      const [member] = await db
        .select()
        .from(teachers)
        .where(
          and(
            sql`LOWER(TRIM(${teachers.username})) = LOWER(${cleanUser})`,
            eq(teachers.is_active, 1)
          )
        )
        .limit(1);

      if (!member || !verifySecret(cleanPassword, member.password_hash)) {
        recordAuthFailure(throttleKey);
        return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      }

      const cleanSpecialty = (member.specialty || '').trim();
      const isLeadershipAllowed =
        cleanUser.toLowerCase() === 'admin1234' ||
        LEADERSHIP_SPECIALTIES.has(cleanSpecialty) ||
        cleanSpecialty.includes('مدير') ||
        cleanSpecialty.includes('نطاق') ||
        cleanSpecialty.includes('قيادة');

      if (!isLeadershipAllowed) {
        return res.status(403).json({
          error: 'هذا الحساب مخصص لبوابة المعلم، ولوحة المتابعة والإشراف الإداري مخصصة للقيادة العليا بالمدرسة ومديري المدرسة والنطاق.',
        });
      }

      clearAuthFailures(throttleKey);
      const user = {
        role: 'leadership' as const,
        userId: member.id,
        name: member.full_name,
        canEditContent: false,
        specialty: cleanSpecialty || 'القيادة العليا بالمدرسة',
      };
      const token = await createSession(user);
      res.json({ token, user });
    })
  );

  // ---------------- STUDENT ROUTES ----------------
  router.get(
    '/student/journey',
    requireAuth(['student', 'teacher', 'leadership', 'admin']),
    asyncHandler(async (req, res) => {
      if (req.sessionUser!.role === 'admin' || req.sessionUser!.role === 'teacher' || req.sessionUser!.role === 'leadership') {
        const previewActor =
          req.sessionUser!.role === 'admin'
            ? 'الإدارة'
            : req.sessionUser!.role === 'leadership'
            ? 'الإشراف الإداري'
            : 'المعلم';
        const requestedGradeId = Number(req.query.gradeId || 0);
        const requestedTrack = req.query.track === 'hemam' ? 'hemam' : 'general';
        const allGrades = await db.select().from(grades).orderBy(asc(grades.level_order));
        const targetGrade =
          allGrades.find((g) => g.id === requestedGradeId) ||
          allGrades.find((g) => g.is_active === 1) ||
          allGrades[0];
        const targetGradeId = targetGrade?.id || 1;
        const [studentPassports, hiddenRows, settings] = await Promise.all([
          getPassportsForStudent(targetGradeId, requestedTrack),
          db
            .select({ id: passports.id, title: passports.title })
            .from(passports)
            .where(
              requestedTrack === 'hemam'
                ? and(eq(passports.track, 'hemam'), eq(passports.is_hidden, 1))
                : and(eq(passports.grade_id, targetGradeId), eq(passports.track, 'general'), eq(passports.is_hidden, 1))
            )
            .orderBy(asc(passports.order_index), asc(passports.id)),
          getSettings(),
        ]);

        const passportIds = studentPassports.map((p) => p.id);
        const totalSlotMap = new Map<number, number>();
        const publishedMap = new Map<number, number>();
        if (passportIds.length > 0) {
          const storyStats = await db
            .select({
              passport_id: stories.passport_id,
              status: stories.status,
              c: sql<number>`count(*)::int`,
            })
            .from(stories)
            .where(inArray(stories.passport_id, passportIds))
            .groupBy(stories.passport_id, stories.status);
          for (const r of storyStats) {
            totalSlotMap.set(r.passport_id, (totalSlotMap.get(r.passport_id) || 0) + r.c);
            if (r.status === 'published') {
              publishedMap.set(r.passport_id, (publishedMap.get(r.passport_id) || 0) + r.c);
            }
          }
        }

        const enrichedPassports = studentPassports.map((p) => ({
          ...p,
          is_open: Boolean(p.is_open),
          target_skills: parseJsonSafe(p.target_skills, []),
          summary_hints: parseJsonSafe(p.summary_hints, []),
          total_slots: totalSlotMap.get(p.id) || 0,
          published_count: publishedMap.get(p.id) || 0,
          completed_count: 0,
          progress_percent: 0,
          status_for_student: (p.is_open ? 'available' : 'locked') as 'locked' | 'available' | 'completed',
        }));

        return res.json({
          isPreview: true,
          previewRole: req.sessionUser!.role,
          hiddenPassports: hiddenRows,
          student: {
            id: 0,
            full_name: `معاينة صفحة الطالب (${previewActor})`,
            grade_id: targetGradeId,
            grade_name: targetGrade?.name || 'الصف الخامس',
            section: '1',
            student_number: null,
            school_name: settings.school_name,
            is_external: 0,
            access_code: null,
            track: requestedTrack,
            stars: 0,
            points: 0,
          },
          platformName: settings.platform_name,
          schoolNameFallback: settings.school_name,
          passports: enrichedPassports,
          certificates: [],
          recentProgress: null,
          counts: { completedStories: 0, vocabCount: 0, badgesCount: 0 },
        });
      }

      const studentId = req.sessionUser!.userId;
      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          section: students.section,
          student_number: students.student_number,
          school_name: students.school_name,
          parent_phone: students.parent_phone,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
          stars: students.stars,
          points: students.points,
          last_active_at: students.last_active_at,
          grade_name: grades.name,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.id, studentId))
        .limit(1);

      if (!student) return res.status(404).json({ error: 'الطالب غير موجود.' });

      const [
        studentPassports,
        recentRows,
        [completedRow],
        [vocabRow],
        [badgesRow],
        certRows,
        settings,
      ] = await Promise.all([
        getPassportsForStudent(student.grade_id, student.track || 'general'),
        db
          .select({
            id: studentStoryProgress.id,
            story_id: studentStoryProgress.story_id,
            read_percent: studentStoryProgress.read_percent,
            status: studentStoryProgress.status,
            story_title: stories.title,
            passport_id: stories.passport_id,
            passport_title: passports.title,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(
            and(
              eq(studentStoryProgress.student_id, studentId),
              eq(stories.status, 'published'),
              eq(passports.is_hidden, 0)
            )
          )
          .orderBy(desc(studentStoryProgress.updated_at))
          .limit(1),
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(studentStoryProgress)
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.status, 'completed'))),
        db.select({ c: sql<number>`count(*)::int` }).from(vocabulary).where(eq(vocabulary.student_id, studentId)),
        db.select({ c: sql<number>`count(*)::int` }).from(studentBadges).where(eq(studentBadges.student_id, studentId)),
        db
          .select()
          .from(certificates)
          .where(eq(certificates.student_id, studentId))
          .orderBy(desc(certificates.issued_at)),
        getSettings(),
      ]);

      const passportIds = studentPassports.map((p) => p.id);
      const totalSlotMap = new Map<number, number>();
      const publishedMap = new Map<number, number>();
      const completedMap = new Map<number, number>();

      if (passportIds.length > 0) {
        const [storyStats, doneStats] = await Promise.all([
          db
            .select({
              passport_id: stories.passport_id,
              status: stories.status,
              c: sql<number>`count(*)::int`,
            })
            .from(stories)
            .where(inArray(stories.passport_id, passportIds))
            .groupBy(stories.passport_id, stories.status),
          db
            .select({
              passport_id: stories.passport_id,
              c: sql<number>`count(*)::int`,
            })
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

        for (const r of storyStats) {
          totalSlotMap.set(r.passport_id, (totalSlotMap.get(r.passport_id) || 0) + r.c);
          if (r.status === 'published') {
            publishedMap.set(r.passport_id, (publishedMap.get(r.passport_id) || 0) + r.c);
          }
        }
        for (const r of doneStats) {
          completedMap.set(r.passport_id, r.c);
        }
      }

      const achievements = await checkAndAwardAchievements(studentId, {
        student: {
          id: student.id,
          full_name: student.full_name,
          grade_id: student.grade_id,
          track: student.track || 'general',
          grade_name: student.grade_name,
        },
        studentPassports,
        settings,
        existingCerts: certRows,
        completedStoriesCount: completedRow?.c || 0,
        vocabCount: vocabRow?.c || 0,
        pubMap: publishedMap,
        doneMap: completedMap,
      });

      const mergedCerts =
        achievements.issuedCertificates.length > 0
          ? [...achievements.issuedCertificates, ...certRows]
          : certRows;

      const finalStudent = {
        ...student,
        points: Math.max(0, (student.points || 0) + achievements.awardedPointsDelta),
        stars: Math.max(0, (student.stars || 0) + achievements.awardedStarsDelta),
      };

      let previousCompletedCount = 0;
      const enrichedPassports = studentPassports.map((p, idx) => {
        const totalSlots = totalSlotMap.get(p.id) || 0;
        const publishedCount = publishedMap.get(p.id) || 0;
        const completedCount = completedMap.get(p.id) || 0;
        const progressPercent = publishedCount > 0 ? Math.round((completedCount / publishedCount) * 100) : 0;

        const unlockReq = Number(p.unlock_condition_min_stories || 0);
        const isUnlocked = Boolean(p.is_open) && (idx === 0 || previousCompletedCount >= unlockReq);
        let statusForStudent: 'locked' | 'available' | 'completed' = 'available';
        if (!isUnlocked) statusForStudent = 'locked';
        else if (publishedCount > 0 && completedCount >= publishedCount) statusForStudent = 'completed';

        previousCompletedCount = completedCount;

        return {
          ...p,
          is_open: Boolean(p.is_open),
          target_skills: parseJsonSafe(p.target_skills, []),
          summary_hints: parseJsonSafe(p.summary_hints, []),
          total_slots: totalSlots,
          published_count: publishedCount,
          completed_count: completedCount,
          progress_percent: progressPercent,
          status_for_student: statusForStudent,
        };
      });

      res.json({
        student: finalStudent,
        platformName: settings.platform_name,
        schoolNameFallback: settings.school_name,
        passports: enrichedPassports,
        certificates: mergedCerts,
        recentProgress: recentRows[0] || null,
        counts: {
          completedStories: completedRow?.c || 0,
          vocabCount: vocabRow?.c || 0,
          badgesCount: (badgesRow?.c || 0) + achievements.newBadges.length,
        },
      });
    })
  );

  router.get(
    '/student/passports/:passportId/stories',
    requireAuth(['student', 'teacher', 'leadership', 'admin']),
    asyncHandler(async (req, res) => {
      const passportId = Number(req.params.passportId);

      if (req.sessionUser!.role === 'admin' || req.sessionUser!.role === 'teacher' || req.sessionUser!.role === 'leadership') {
        const previewActor =
          req.sessionUser!.role === 'admin'
            ? 'الإدارة'
            : req.sessionUser!.role === 'leadership'
            ? 'الإشراف الإداري'
            : 'المعلم';
        const [[passport], settings] = await Promise.all([
          db
            .select()
            .from(passports)
            .where(and(eq(passports.id, passportId), eq(passports.is_hidden, 0)))
            .limit(1),
          getSettings(),
        ]);
        if (!passport) {
          return res.status(404).json({ error: 'الجواز القرائي غير موجود.' });
        }
        const [[gradeRow], passportStories] = await Promise.all([
          db.select({ name: grades.name }).from(grades).where(eq(grades.id, passport.grade_id)).limit(1),
          db
            .select({
              id: stories.id,
              grade_id: stories.grade_id,
              passport_id: stories.passport_id,
              slot_number: stories.slot_number,
              title: stories.title,
              author: stories.author,
              genre: stories.genre,
              difficulty: stories.difficulty,
              summary_brief: stories.summary_brief,
              cover_image: stories.cover_image,
              target_skills: stories.target_skills,
              estimated_minutes: stories.estimated_minutes,
              key_vocab: stories.key_vocab,
              story_mode: stories.story_mode,
              pdf_url: stories.pdf_url,
              interactive_url: stories.interactive_url,
              status: stories.status,
              reading_requirement: stories.reading_requirement,
            })
            .from(stories)
            .where(and(eq(stories.passport_id, passportId), ne(stories.status, 'hidden')))
            .orderBy(asc(stories.slot_number)),
        ]);

        const storyIds = passportStories.map((s) => s.id);
        const questionCountMap = new Map<number, number>();
        if (storyIds.length > 0) {
          const qCountRows = await db
            .select({ story_id: questions.story_id, c: sql<number>`count(*)::int` })
            .from(questions)
            .where(and(inArray(questions.story_id, storyIds), eq(questions.is_active, 1)))
            .groupBy(questions.story_id);
          for (const qr of qCountRows) questionCountMap.set(qr.story_id, qr.c);
        }

        const enriched = passportStories.map((st) => ({
          ...st,
          target_skills: parseJsonSafe(st.target_skills, []),
          paragraphs: [],
          interactive_nodes: [],
          key_vocab: parseJsonSafe(st.key_vocab, []),
          question_count: questionCountMap.get(st.id) || 0,
          student_progress: null,
        }));

        return res.json({
          isPreview: true,
          passport: {
            ...passport,
            is_open: Boolean(passport.is_open),
            target_skills: parseJsonSafe(passport.target_skills, []),
            summary_hints: parseJsonSafe(passport.summary_hints, []),
          },
          stories: enriched,
          passportCertificate: null,
          studentMeta: {
            full_name: `معاينة صفحة الطالب (${previewActor})`,
            section: '1',
            school_name: settings.school_name,
            is_external: 0,
            grade_name: gradeRow?.name || 'الصف الخامس',
            platform_name: settings.platform_name,
            default_school_name: settings.school_name,
          },
        });
      }

      const studentId = req.sessionUser!.userId;

      const [[studentRow], [passport], settings] = await Promise.all([
        db
          .select({ grade_id: students.grade_id, track: students.track })
          .from(students)
          .where(eq(students.id, studentId))
          .limit(1),
        db.select().from(passports).where(eq(passports.id, passportId)).limit(1),
        getSettings(),
      ]);

      const allowed =
        passport &&
        studentRow &&
        (await isPassportAccessibleToStudent(studentRow.grade_id, studentRow.track || 'general', passport.id));
      if (!allowed) {
        return res.status(404).json({ error: 'الجواز القرائي غير موجود.' });
      }

      const [passportStories, [passportCertificate], [studentMeta]] = await Promise.all([
        db
          .select({
            id: stories.id,
            grade_id: stories.grade_id,
            passport_id: stories.passport_id,
            slot_number: stories.slot_number,
            title: stories.title,
            author: stories.author,
            genre: stories.genre,
            difficulty: stories.difficulty,
            summary_brief: stories.summary_brief,
            cover_image: stories.cover_image,
            target_skills: stories.target_skills,
            estimated_minutes: stories.estimated_minutes,
            key_vocab: stories.key_vocab,
            story_mode: stories.story_mode,
            pdf_url: stories.pdf_url,
            interactive_url: stories.interactive_url,
            status: stories.status,
            reading_requirement: stories.reading_requirement,
          })
          .from(stories)
          .where(and(eq(stories.passport_id, passportId), ne(stories.status, 'hidden')))
          .orderBy(asc(stories.slot_number)),
        db
          .select()
          .from(certificates)
          .where(
            and(
              eq(certificates.student_id, studentId),
              eq(certificates.cert_type, 'passport'),
              eq(certificates.achievement_name, passport.title)
            )
          )
          .limit(1),
        db
          .select({
            full_name: students.full_name,
            section: students.section,
            school_name: students.school_name,
            is_external: students.is_external,
            grade_name: grades.name,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .where(eq(students.id, studentId))
          .limit(1),
      ]);

      const storyIds = passportStories.map((s) => s.id);
      const progressMap = new Map<number, typeof studentStoryProgress.$inferSelect>();
      const questionCountMap = new Map<number, number>();

      if (storyIds.length > 0) {
        const [progRows, qCountRows] = await Promise.all([
          db
            .select()
            .from(studentStoryProgress)
            .where(and(eq(studentStoryProgress.student_id, studentId), inArray(studentStoryProgress.story_id, storyIds))),
          db
            .select({ story_id: questions.story_id, c: sql<number>`count(*)::int` })
            .from(questions)
            .where(and(inArray(questions.story_id, storyIds), eq(questions.is_active, 1)))
            .groupBy(questions.story_id),
        ]);
        for (const pr of progRows) progressMap.set(pr.story_id, pr);
        for (const qr of qCountRows) questionCountMap.set(qr.story_id, qr.c);
      }

      const enriched = passportStories.map((st) => {
        const progress = progressMap.get(st.id);
        return {
          ...st,
          target_skills: parseJsonSafe(st.target_skills, []),
          paragraphs: [],
          interactive_nodes: [],
          key_vocab: parseJsonSafe(st.key_vocab, []),
          question_count: questionCountMap.get(st.id) || 0,
          student_progress: progress ? { ...progress, is_favorite: Boolean(progress.is_favorite) } : null,
        };
      });

      res.json({
        passport: {
          ...passport,
          is_open: Boolean(passport.is_open),
          target_skills: parseJsonSafe(passport.target_skills, []),
          summary_hints: parseJsonSafe(passport.summary_hints, []),
        },
        stories: enriched,
        passportCertificate: passportCertificate || null,
        studentMeta: studentMeta
          ? {
              ...studentMeta,
              platform_name: settings.platform_name,
              default_school_name: settings.school_name,
            }
          : null,
      });
    })
  );

  router.get(
    '/student/stories/:storyId',
    requireAuth(['student', 'teacher', 'leadership', 'admin']),
    asyncHandler(async (req, res) => {
      const storyId = Number(req.params.storyId);

      if (req.sessionUser!.role === 'admin' || req.sessionUser!.role === 'teacher' || req.sessionUser!.role === 'leadership') {
        const previewActor =
          req.sessionUser!.role === 'admin'
            ? 'الإدارة'
            : req.sessionUser!.role === 'leadership'
            ? 'الإشراف الإداري'
            : 'المعلم';
        const [[story], settings] = await Promise.all([
          db
            .select()
            .from(stories)
            .where(and(eq(stories.id, storyId), eq(stories.status, 'published')))
            .limit(1),
          getSettings(),
        ]);
        const [passport] = story
          ? await db
              .select()
              .from(passports)
              .where(and(eq(passports.id, story.passport_id), eq(passports.is_hidden, 0)))
              .limit(1)
          : [];
        if (!story || !passport) {
          return res.status(404).json({ error: 'القصة غير متاحة للمعاينة حاليًا.' });
        }

        const [allQRows, [nextStory], [gradeRow]] = await Promise.all([
          db
            .select()
            .from(questions)
            .where(and(eq(questions.story_id, storyId), eq(questions.is_active, 1)))
            .orderBy(asc(questions.order_index)),
          db
            .select({ id: stories.id, title: stories.title, slot_number: stories.slot_number })
            .from(stories)
            .where(
              and(
                eq(stories.passport_id, story.passport_id),
                sql`${stories.slot_number} > ${story.slot_number}`,
                eq(stories.status, 'published')
              )
            )
            .orderBy(asc(stories.slot_number))
            .limit(1),
          db.select({ name: grades.name }).from(grades).where(eq(grades.id, story.grade_id)).limit(1),
        ]);

        const publicQuestions = allQRows.map((q) => ({
          id: q.id,
          story_id: q.story_id,
          order_index: q.order_index,
          question_type: q.question_type,
          prompt: q.prompt,
          options: parseJsonSafe(q.options, []),
          skill_tag: q.skill_tag,
          difficulty: q.difficulty,
        }));

        const parsedParagraphs = parseJsonSafe<string[]>(story.paragraphs, []);
        const [pdfPageCount, mediaEmbed] = await Promise.all([
          story.story_mode === 'pdf' && story.pdf_url ? resolvePdfPageCount(story.pdf_url) : Promise.resolve(null),
          resolveStoryMediaConfig(story),
        ]);
        const requiredReadingSeconds = computeRequiredReadingSeconds(
          {
            story_mode: story.story_mode,
            estimated_minutes: story.estimated_minutes,
            paragraphs: parsedParagraphs,
          },
          passport.track === 'hemam' ? 'hemam' : 'general',
          pdfPageCount
        );

        const effectiveMinWords =
          passport.track === 'hemam'
            ? Math.min(settings.summary_rules.minWords || 25, 10)
            : settings.summary_rules.minWords || 25;

        return res.json({
          isPreview: true,
          story: {
            ...story,
            target_skills: parseJsonSafe(story.target_skills, []),
            paragraphs: parsedParagraphs,
            key_vocab: parseJsonSafe(story.key_vocab, []),
            interactive_nodes: parseJsonSafe(story.interactive_nodes, []),
          },
          passport: {
            ...passport,
            target_skills: parseJsonSafe(passport.target_skills, []),
            summary_hints: parseJsonSafe(passport.summary_hints, []),
          },
          questions: publicQuestions,
          answers: [],
          progress: null,
          summary: null,
          nextStory: nextStory || null,
          rubric: settings.summary_rubric,
          summaryRules: {
            ...settings.summary_rules,
            minWords: effectiveMinWords,
          },
          readingConfig: {
            pdfPageCount,
            requiredReadingSeconds,
            embedUrl: mediaEmbed.embedUrl,
            embedBlocked: mediaEmbed.embedBlocked,
          },
          studentMeta: {
            full_name: `معاينة صفحة الطالب (${previewActor})`,
            section: '1',
            school_name: settings.school_name,
            is_external: 0,
            track: passport.track === 'hemam' ? 'hemam' : 'general',
            grade_name: gradeRow?.name || 'الصف الخامس',
            platform_name: settings.platform_name,
            default_school_name: settings.school_name,
          },
        });
      }

      const studentId = req.sessionUser!.userId;

      const [[studentRow], [story], settings] = await Promise.all([
        db
          .select({ grade_id: students.grade_id, track: students.track })
          .from(students)
          .where(eq(students.id, studentId))
          .limit(1),
        db
          .select()
          .from(stories)
          .where(and(eq(stories.id, storyId), eq(stories.status, 'published')))
          .limit(1),
        getSettings(),
      ]);

      const [passport] = story
        ? await db.select().from(passports).where(eq(passports.id, story.passport_id)).limit(1)
        : [];

      const storyAllowed =
        story &&
        passport &&
        studentRow &&
        (await isPassportAccessibleToStudent(studentRow.grade_id, studentRow.track || 'general', passport.id));
      if (!storyAllowed) {
        return res.status(404).json({ error: 'القصة غير متاحة للقراءة حاليًا.' });
      }

      const [allQRows, existingAnswers, [progress], [summary], [nextStory], [studentMeta]] = await Promise.all([
        db
          .select()
          .from(questions)
          .where(and(eq(questions.story_id, storyId), eq(questions.is_active, 1)))
          .orderBy(asc(questions.order_index)),
        db
          .select({
            question_id: studentAnswers.question_id,
            answer_text: studentAnswers.answer_text,
            is_correct: studentAnswers.is_correct,
            attempts_count: studentAnswers.attempts_count,
          })
          .from(studentAnswers)
          .where(and(eq(studentAnswers.student_id, studentId), eq(studentAnswers.story_id, storyId))),
        db
          .select()
          .from(studentStoryProgress)
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
          .limit(1),
        db
          .select()
          .from(summaries)
          .where(and(eq(summaries.student_id, studentId), eq(summaries.story_id, storyId)))
          .limit(1),
        db
          .select({ id: stories.id, title: stories.title, slot_number: stories.slot_number })
          .from(stories)
          .where(
            and(
              eq(stories.passport_id, story.passport_id),
              sql`${stories.slot_number} > ${story.slot_number}`,
              eq(stories.status, 'published')
            )
          )
          .orderBy(asc(stories.slot_number))
          .limit(1),
        db
          .select({
            full_name: students.full_name,
            section: students.section,
            school_name: students.school_name,
            is_external: students.is_external,
            track: students.track,
            grade_name: grades.name,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .where(eq(students.id, studentId))
          .limit(1),
      ]);

      const questionById = new Map(allQRows.map((q) => [q.id, q]));
      const publicQuestions = allQRows.map((q) => ({
        id: q.id,
        story_id: q.story_id,
        order_index: q.order_index,
        question_type: q.question_type,
        prompt: q.prompt,
        options: parseJsonSafe(q.options, []),
        skill_tag: q.skill_tag,
        difficulty: q.difficulty,
      }));

      const answersWithFeedback = existingAnswers.map((ans) => {
        const fullQ = questionById.get(ans.question_id);
        return {
          ...ans,
          is_correct: Boolean(ans.is_correct),
          feedback_explanation: fullQ?.feedback_explanation || '',
          feedback_focus: fullQ?.feedback_focus || '',
          model_answer: fullQ?.model_answer || '',
        };
      });

      const parsedParagraphs = parseJsonSafe<string[]>(story.paragraphs, []);
      const [pdfPageCount, mediaEmbed] = await Promise.all([
        story.story_mode === 'pdf' && story.pdf_url ? resolvePdfPageCount(story.pdf_url) : Promise.resolve(null),
        resolveStoryMediaConfig(story),
      ]);
      const requiredReadingSeconds = computeRequiredReadingSeconds(
        {
          story_mode: story.story_mode,
          estimated_minutes: story.estimated_minutes,
          paragraphs: parsedParagraphs,
        },
        studentMeta?.track === 'hemam' ? 'hemam' : 'general',
        pdfPageCount
      );

      const effectiveMinWords =
        studentMeta?.track === 'hemam'
          ? Math.min(settings.summary_rules.minWords || 25, 10)
          : settings.summary_rules.minWords || 25;

      res.json({
        story: {
          ...story,
          target_skills: parseJsonSafe(story.target_skills, []),
          paragraphs: parsedParagraphs,
          key_vocab: parseJsonSafe(story.key_vocab, []),
          interactive_nodes: parseJsonSafe(story.interactive_nodes, []),
        },
        passport: {
          ...passport,
          target_skills: parseJsonSafe(passport.target_skills, []),
          summary_hints: parseJsonSafe(passport.summary_hints, []),
        },
        questions: publicQuestions,
        answers: answersWithFeedback,
        progress: progress ? { ...progress, is_favorite: Boolean(progress.is_favorite) } : null,
        summary: summary
          ? {
              ...summary,
              teacher_scores: parseJsonSafe(summary.teacher_scores, {}),
              history: parseJsonSafe(summary.history, []),
            }
          : null,
        nextStory: nextStory || null,
        rubric: settings.summary_rubric,
        summaryRules: {
          ...settings.summary_rules,
          minWords: effectiveMinWords,
        },
        readingConfig: {
          pdfPageCount,
          requiredReadingSeconds,
          embedUrl: mediaEmbed.embedUrl,
          embedBlocked: mediaEmbed.embedBlocked,
        },
        studentMeta: studentMeta
          ? {
              ...studentMeta,
              platform_name: settings.platform_name,
              default_school_name: settings.school_name,
            }
          : null,
      });
    })
  );

  router.post(
    '/student/stories/:storyId/reading-progress',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const storyId = Number(req.params.storyId);
      const { currentParagraph, markCompleted, elapsedSeconds } = req.body as {
        currentParagraph?: number;
        markCompleted?: boolean;
        elapsedSeconds?: number;
      };

      const [[studentRow], [storyRow]] = await Promise.all([
        db
          .select({ grade_id: students.grade_id, track: students.track })
          .from(students)
          .where(eq(students.id, studentId))
          .limit(1),
        db
          .select({
            id: stories.id,
            grade_id: stories.grade_id,
            passport_id: stories.passport_id,
            paragraphs: stories.paragraphs,
            story_mode: stories.story_mode,
            pdf_url: stories.pdf_url,
            estimated_minutes: stories.estimated_minutes,
            passport_track: passports.track,
          })
          .from(stories)
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(and(eq(stories.id, storyId), eq(stories.status, 'published')))
          .limit(1),
      ]);

      if (
        !storyRow ||
        !studentRow ||
        !(await isPassportAccessibleToStudent(studentRow.grade_id, studentRow.track || 'general', storyRow.passport_id))
      ) {
        return res.status(404).json({ error: 'القصة غير موجودة.' });
      }

      const paragraphs = parseJsonSafe<string[]>(storyRow.paragraphs, []);
      const totalParagraphs = Math.max(1, paragraphs.length);
      const safeParagraph = Math.min(Math.max(0, Number(currentParagraph || 0)), totalParagraphs - 1);
      const isExternalMediaMode = storyRow.story_mode === 'pdf' || storyRow.story_mode === 'interactive_link';

      const [existing] = await db
        .select()
        .from(studentStoryProgress)
        .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
        .limit(1);

      let maxReached = Math.max(existing?.max_paragraph_reached || 0, safeParagraph);
      let computedPercent = 0;
      let reachedEnd = false;

      if (isExternalMediaMode) {
        const pdfPageCount =
          storyRow.story_mode === 'pdf' && storyRow.pdf_url ? await resolvePdfPageCount(storyRow.pdf_url) : null;
        const requiredSeconds = computeRequiredReadingSeconds(
          {
            story_mode: storyRow.story_mode,
            estimated_minutes: storyRow.estimated_minutes,
            paragraphs,
          },
          storyRow.passport_track === 'hemam' ? 'hemam' : 'general',
          pdfPageCount
        );
        const safeElapsed = Math.max(0, Math.floor(Number(elapsedSeconds || 0)));
        const alreadyDone = Boolean(existing?.reading_completed_at);
        reachedEnd = alreadyDone || safeElapsed >= requiredSeconds;

        if (markCompleted && !reachedEnd) {
          const remaining = Math.max(1, requiredSeconds - safeElapsed);
          return res.status(400).json({
            error: `يرجى استكمال زمن مطالعة القصة المقدر قبل الانتقال إلى الأسئلة (المتبقي ${remaining} ثانية).`,
            remainingSeconds: remaining,
          });
        }

        maxReached = totalParagraphs - 1;
        const rawPercent = Math.round((safeElapsed / Math.max(1, requiredSeconds)) * 100);
        computedPercent =
          alreadyDone || (Boolean(markCompleted) && reachedEnd)
            ? 100
            : Math.min(99, Math.max(existing?.read_percent || 0, rawPercent));
      } else {
        reachedEnd =
          Boolean(existing?.reading_completed_at) ||
          (totalParagraphs === 1 ? Boolean(markCompleted) : maxReached >= totalParagraphs - 1);
        if (existing?.reading_completed_at || (Boolean(markCompleted) && reachedEnd)) {
          computedPercent = 100;
        } else if (totalParagraphs === 1) {
          computedPercent = Math.max(existing?.read_percent || 0, 20);
        } else {
          const stepPercent = Math.round((maxReached / (totalParagraphs - 1)) * 90);
          computedPercent = Math.min(95, Math.max(existing?.read_percent || 0, stepPercent));
        }
      }

      const shouldCompleteReading = Boolean(markCompleted && reachedEnd);

      let nextStatus = existing?.status || 'reading';
      let readingCompletedAt = existing?.reading_completed_at || null;
      let awardedNow = false;

      if (nextStatus === 'not_started') nextStatus = 'reading';
      if (shouldCompleteReading && !readingCompletedAt) {
        readingCompletedAt = new Date().toISOString();
        if (nextStatus === 'reading' || nextStatus === 'not_started') {
          nextStatus = 'read_completed';
        }
        awardedNow = true;
      }

      let updated: typeof studentStoryProgress.$inferSelect;
      if (!existing) {
        const [inserted] = await db
          .insert(studentStoryProgress)
          .values({
            student_id: studentId,
            story_id: storyId,
            status: nextStatus,
            current_paragraph: safeParagraph,
            max_paragraph_reached: maxReached,
            read_percent: computedPercent,
            reading_completed_at: readingCompletedAt,
            updated_at: new Date(),
          })
          .returning();
        updated = inserted;
      } else {
        const [savedRow] = await db
          .update(studentStoryProgress)
          .set({
            status: nextStatus,
            current_paragraph: safeParagraph,
            max_paragraph_reached: maxReached,
            read_percent: computedPercent,
            reading_completed_at: existing.reading_completed_at || readingCompletedAt,
            updated_at: new Date(),
          })
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
          .returning();
        updated = savedRow;
      }

      if (awardedNow) {
        const settings = await getSettings();
        await awardPoints(studentId, settings.points_config.readingComplete || 20, 1);
      }

      triggerAutoExternalSync('reading_progress_updated');
      res.json({ progress: updated, reachedEnd, awardedNow });
    })
  );

  router.post(
    '/student/stories/:storyId/answer',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const storyId = Number(req.params.storyId);
      const { questionId, answerText } = req.body as { questionId?: number; answerText?: string };

      const cleanAnswer = (answerText || '').trim();
      if (!questionId || !cleanAnswer) {
        return res.status(400).json({ error: 'يرجى كتابة أو اختيار إجابة قبل الإرسال.' });
      }

      const [question] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, Number(questionId)), eq(questions.story_id, storyId), eq(questions.is_active, 1)))
        .limit(1);

      if (!question) {
        return res.status(404).json({ error: 'السؤال غير موجود.' });
      }

      const options = parseJsonSafe<string[]>(question.options, []);
      const isOpenEnded = options.length === 0;
      const isCorrect = isOpenEnded
        ? cleanAnswer.length >= 12
        : cleanAnswer === String(question.correct_answer || '').trim();

      const [existing] = await db
        .select()
        .from(studentAnswers)
        .where(and(eq(studentAnswers.student_id, studentId), eq(studentAnswers.question_id, Number(questionId))))
        .limit(1);

      const newlyCorrect = isCorrect && (!existing || existing.is_correct === 0);

      if (!existing) {
        await db.insert(studentAnswers).values({
          student_id: studentId,
          story_id: storyId,
          question_id: Number(questionId),
          answer_text: cleanAnswer,
          is_correct: isCorrect ? 1 : 0,
          attempts_count: 1,
          updated_at: new Date(),
        });
      } else {
        await db
          .update(studentAnswers)
          .set({
            answer_text: cleanAnswer,
            is_correct: isCorrect ? 1 : existing.is_correct,
            attempts_count: existing.attempts_count + 1,
            updated_at: new Date(),
          })
          .where(eq(studentAnswers.id, existing.id));
      }

      if (newlyCorrect) {
        const settings = await getSettings();
        await awardPoints(studentId, settings.points_config.correctAnswer || 10, 0);
      }

      const [[totalQRow], [answeredRow], [scoreRow], [prog]] = await Promise.all([
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(questions)
          .where(and(eq(questions.story_id, storyId), eq(questions.is_active, 1))),
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .where(
            and(
              eq(studentAnswers.student_id, studentId),
              eq(studentAnswers.story_id, storyId),
              eq(questions.is_active, 1)
            )
          ),
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .where(
            and(
              eq(studentAnswers.student_id, studentId),
              eq(studentAnswers.story_id, storyId),
              eq(questions.is_active, 1),
              eq(studentAnswers.is_correct, 1)
            )
          ),
        db
          .select()
          .from(studentStoryProgress)
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
          .limit(1),
      ]);

      const totalActiveQ = totalQRow?.c || 0;
      const answeredCount = answeredRow?.c || 0;
      const scoreCount = scoreRow?.c || 0;
      const allAnswered = totalActiveQ > 0 && answeredCount >= totalActiveQ;

      if (prog) {
        const nextStatus =
          allAnswered && (prog.status === 'read_completed' || prog.status === 'reading')
            ? 'questions_completed'
            : prog.status;
        await db
          .update(studentStoryProgress)
          .set({
            status: nextStatus,
            questions_score: scoreCount,
            questions_total: totalActiveQ,
            questions_completed_at:
              allAnswered && !prog.questions_completed_at ? new Date().toISOString() : prog.questions_completed_at,
            updated_at: new Date(),
          })
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)));
      }

      triggerAutoExternalSync('question_answered');
      res.json({
        isCorrect,
        isOpenEnded,
        feedbackExplanation: question.feedback_explanation,
        feedbackFocus: question.feedback_focus,
        modelAnswer: isOpenEnded ? question.model_answer : undefined,
        encouragement: isCorrect
          ? 'أحسنت! استنتاج موفق ووعي قرائي متميز.'
          : 'محاولة طيبة! أعد قراءة الفكرة المشار إليها وحاول مرة أخرى.',
        allAnswered,
        scoreCount,
        totalActiveQ,
      });
    })
  );

  router.post(
    '/student/stories/:storyId/summary',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const storyId = Number(req.params.storyId);
      const { content, action } = req.body as { content?: string; action?: 'draft' | 'submit' };

      const [[studentRow], [storyRow], settings] = await Promise.all([
        db
          .select({ grade_id: students.grade_id, track: students.track })
          .from(students)
          .where(eq(students.id, studentId))
          .limit(1),
        db
          .select({
            id: stories.id,
            grade_id: stories.grade_id,
            passport_id: stories.passport_id,
            passport_track: passports.track,
          })
          .from(stories)
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(and(eq(stories.id, storyId), eq(stories.status, 'published')))
          .limit(1),
        getSettings(),
      ]);

      if (
        !storyRow ||
        !studentRow ||
        !(await isPassportAccessibleToStudent(studentRow.grade_id, studentRow.track || 'general', storyRow.passport_id))
      ) {
        return res.status(404).json({ error: 'القصة غير موجودة.' });
      }

      const cleanContent = (content || '').trim();
      const words = cleanContent ? cleanContent.split(/\s+/).filter(Boolean) : [];
      const wordCount = words.length;
      const minRequiredWords =
        studentRow.track === 'hemam'
          ? Math.min(settings.summary_rules.minWords || 25, 10)
          : settings.summary_rules.minWords || 25;

      if (action === 'submit') {
        const [prog] = await db
          .select({ reading_completed_at: studentStoryProgress.reading_completed_at })
          .from(studentStoryProgress)
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
          .limit(1);
        if (!prog?.reading_completed_at) {
          return res.status(400).json({ error: 'يرجى إتمام قراءة القصة أولاً قبل تسليم التلخيص.' });
        }
        if (wordCount < minRequiredWords) {
          return res.status(400).json({
            error: `يرجى كتابة ملخص لا يقل عن ${minRequiredWords} كلمة ليعبّر عن فهمك الكامل.`,
          });
        }
      }

      const [existing] = await db
        .select()
        .from(summaries)
        .where(and(eq(summaries.student_id, studentId), eq(summaries.story_id, storyId)))
        .limit(1);

      const newStatus =
        action === 'submit'
          ? 'submitted'
          : existing?.status === 'revision_requested'
          ? 'revision_requested'
          : 'draft';
      const submittedAt = action === 'submit' ? new Date().toISOString() : existing?.submitted_at || null;
      const firstSubmission = action === 'submit' && !existing?.submitted_at;

      if (!existing) {
        await db.insert(summaries).values({
          student_id: studentId,
          story_id: storyId,
          content: cleanContent,
          word_count: wordCount,
          status: newStatus,
          started_at: new Date().toISOString(),
          submitted_at: submittedAt,
          edit_count: 1,
        });
      } else {
        await db
          .update(summaries)
          .set({
            content: cleanContent,
            word_count: wordCount,
            status: newStatus,
            submitted_at: submittedAt || existing.submitted_at,
            edit_count: existing.edit_count + 1,
          })
          .where(eq(summaries.id, existing.id));
      }

      let achievements: Awaited<ReturnType<typeof checkAndAwardAchievements>> = {
        newBadges: [],
        newCertificates: [],
        issuedCertificates: [],
        awardedPointsDelta: 0,
        awardedStarsDelta: 0,
      };

      if (action === 'submit') {
        await db
          .update(studentStoryProgress)
          .set({ status: 'completed', updated_at: new Date() })
          .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)));

        if (firstSubmission) {
          await awardPoints(studentId, settings.points_config.summarySubmit || 30, 1);
        }
        achievements = await checkAndAwardAchievements(studentId);
        triggerAutoExternalSync('summary_submitted');
      } else {
        triggerAutoExternalSync('summary_draft_saved');
      }

      const [saved] = await db
        .select()
        .from(summaries)
        .where(and(eq(summaries.student_id, studentId), eq(summaries.story_id, storyId)))
        .limit(1);
      res.json({ summary: saved, achievements });
    })
  );

  router.post(
    '/student/stories/:storyId/favorite',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const storyId = Number(req.params.storyId);
      const [existing] = await db
        .select({ id: studentStoryProgress.id, is_favorite: studentStoryProgress.is_favorite })
        .from(studentStoryProgress)
        .where(and(eq(studentStoryProgress.student_id, studentId), eq(studentStoryProgress.story_id, storyId)))
        .limit(1);

      if (!existing) {
        await db.insert(studentStoryProgress).values({
          student_id: studentId,
          story_id: storyId,
          status: 'not_started',
          is_favorite: 1,
        });
        triggerAutoExternalSync('story_favorite_toggled');
        return res.json({ isFavorite: true });
      }
      const next = existing.is_favorite ? 0 : 1;
      await db
        .update(studentStoryProgress)
        .set({ is_favorite: next })
        .where(eq(studentStoryProgress.id, existing.id));
      triggerAutoExternalSync('story_favorite_toggled');
      res.json({ isFavorite: Boolean(next) });
    })
  );

  // Vocabulary Treasure
  router.get(
    '/student/vocabulary',
    requireAuth(['student', 'teacher', 'leadership', 'admin']),
    asyncHandler(async (req, res) => {
      if (req.sessionUser!.role === 'admin' || req.sessionUser!.role === 'teacher' || req.sessionUser!.role === 'leadership') {
        return res.json({ isPreview: true, items: [] });
      }
      const studentId = req.sessionUser!.userId;
      const items = await db
        .select({
          id: vocabulary.id,
          student_id: vocabulary.student_id,
          story_id: vocabulary.story_id,
          word: vocabulary.word,
          meaning: vocabulary.meaning,
          context_quote: vocabulary.context_quote,
          student_sentence: vocabulary.student_sentence,
          created_at: vocabulary.created_at,
          story_title: stories.title,
        })
        .from(vocabulary)
        .leftJoin(stories, eq(stories.id, vocabulary.story_id))
        .where(eq(vocabulary.student_id, studentId))
        .orderBy(desc(vocabulary.created_at));
      res.json({ items });
    })
  );

  router.post(
    '/student/vocabulary',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const { storyId, word, meaning, contextQuote, studentSentence } = req.body as {
        storyId?: number | null;
        word?: string;
        meaning?: string;
        contextQuote?: string;
        studentSentence?: string;
      };

      if (!word?.trim() || !meaning?.trim()) {
        return res.status(400).json({ error: 'يرجى إدخال الكلمة ومعناها.' });
      }

      const [inserted] = await db
        .insert(vocabulary)
        .values({
          student_id: studentId,
          story_id: storyId ? Number(storyId) : null,
          word: word.trim(),
          meaning: meaning.trim(),
          context_quote: (contextQuote || '').trim(),
          student_sentence: (studentSentence || '').trim(),
        })
        .returning({ id: vocabulary.id });

      const settings = await getSettings();
      await awardPoints(studentId, settings.points_config.vocabAdd || 10, 0);
      const achievements = await checkAndAwardAchievements(studentId);

      const [created] = await db
        .select({
          id: vocabulary.id,
          student_id: vocabulary.student_id,
          story_id: vocabulary.story_id,
          word: vocabulary.word,
          meaning: vocabulary.meaning,
          context_quote: vocabulary.context_quote,
          student_sentence: vocabulary.student_sentence,
          created_at: vocabulary.created_at,
          story_title: stories.title,
        })
        .from(vocabulary)
        .leftJoin(stories, eq(stories.id, vocabulary.story_id))
        .where(eq(vocabulary.id, inserted.id))
        .limit(1);
      triggerAutoExternalSync('vocabulary_added');
      res.json({ item: created, achievements });
    })
  );

  router.delete(
    '/student/vocabulary/:id',
    requireAuth(['student']),
    asyncHandler(async (req, res) => {
      const studentId = req.sessionUser!.userId;
      const id = Number(req.params.id);
      const deleted = await db
        .delete(vocabulary)
        .where(and(eq(vocabulary.id, id), eq(vocabulary.student_id, studentId)))
        .returning({ id: vocabulary.id });
      if (deleted.length === 0) return res.status(404).json({ error: 'الكلمة غير موجودة.' });
      triggerAutoExternalSync('vocabulary_deleted');
      res.json({ ok: true });
    })
  );

  // Student Portfolio & Certificates
  router.get(
    '/student/portfolio',
    requireAuth(['student', 'teacher', 'leadership', 'admin']),
    asyncHandler(async (req, res) => {
      if (req.sessionUser!.role === 'admin' || req.sessionUser!.role === 'teacher' || req.sessionUser!.role === 'leadership') {
        const previewActor =
          req.sessionUser!.role === 'admin'
            ? 'الإدارة'
            : req.sessionUser!.role === 'leadership'
            ? 'الإشراف الإداري'
            : 'المعلم';
        const requestedGradeId = Number(req.query.gradeId || 0);
        const requestedTrack = req.query.track === 'hemam' ? 'hemam' : 'general';
        const allGrades = await db.select().from(grades).orderBy(asc(grades.level_order));
        const targetGrade =
          allGrades.find((g) => g.id === requestedGradeId) ||
          allGrades.find((g) => g.is_active === 1) ||
          allGrades[0];
        const targetGradeId = targetGrade?.id || 1;
        const [studentPassports, settings] = await Promise.all([
          getPassportsForStudent(targetGradeId, requestedTrack),
          getSettings(),
        ]);
        const passportIds = studentPassports.map((p) => p.id);
        const pubMap = new Map<number, number>();
        if (passportIds.length > 0) {
          const pubCounts = await db
            .select({ passport_id: stories.passport_id, c: sql<number>`count(*)::int` })
            .from(stories)
            .where(and(inArray(stories.passport_id, passportIds), eq(stories.status, 'published')))
            .groupBy(stories.passport_id);
          for (const r of pubCounts) pubMap.set(r.passport_id, r.c);
        }
        return res.json({
          isPreview: true,
          student: {
            id: 0,
            full_name: `معاينة صفحة الطالب (${previewActor})`,
            grade_id: targetGradeId,
            grade_name: targetGrade?.name || 'الصف الخامس',
            section: '1',
            school_name: settings.school_name,
            is_external: 0,
            track: requestedTrack,
            stars: 0,
            points: 0,
          },
          settings: {
            platform_name: settings.platform_name,
            school_name: settings.school_name,
          },
          passportProgress: studentPassports.map((p) => ({
            id: p.id,
            title: p.title,
            color: p.color,
            published_count: pubMap.get(p.id) || 0,
            completed_count: 0,
            started_count: 0,
            percent: 0,
          })),
          storiesProgress: [],
          summaries: [],
          vocab: [],
          badges: [],
          certificates: [],
          skills: [],
        });
      }

      const studentId = req.sessionUser!.userId;
      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          section: students.section,
          student_number: students.student_number,
          school_name: students.school_name,
          is_external: students.is_external,
          access_code: students.access_code,
          track: students.track,
          stars: students.stars,
          points: students.points,
          last_active_at: students.last_active_at,
          created_at: students.created_at,
          grade_name: grades.name,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.id, studentId))
        .limit(1);

      if (!student) return res.status(404).json({ error: 'الطالب غير موجود.' });

      const [
        studentPassports,
        storiesProgress,
        summaryRows,
        vocab,
        badgeRows,
        certRows,
        skillRows,
        settings,
      ] = await Promise.all([
        getPassportsForStudent(student.grade_id, student.track || 'general'),
        db
          .select({
            id: studentStoryProgress.id,
            student_id: studentStoryProgress.student_id,
            story_id: studentStoryProgress.story_id,
            status: studentStoryProgress.status,
            current_paragraph: studentStoryProgress.current_paragraph,
            max_paragraph_reached: studentStoryProgress.max_paragraph_reached,
            read_percent: studentStoryProgress.read_percent,
            reading_completed_at: studentStoryProgress.reading_completed_at,
            questions_score: studentStoryProgress.questions_score,
            questions_total: studentStoryProgress.questions_total,
            questions_completed_at: studentStoryProgress.questions_completed_at,
            is_favorite: studentStoryProgress.is_favorite,
            updated_at: studentStoryProgress.updated_at,
            story_title: stories.title,
            author: stories.author,
            passport_title: passports.title,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(eq(studentStoryProgress.student_id, studentId))
          .orderBy(desc(studentStoryProgress.updated_at)),
        db
          .select({
            id: summaries.id,
            student_id: summaries.student_id,
            story_id: summaries.story_id,
            content: summaries.content,
            word_count: summaries.word_count,
            status: summaries.status,
            started_at: summaries.started_at,
            submitted_at: summaries.submitted_at,
            edit_count: summaries.edit_count,
            teacher_scores: summaries.teacher_scores,
            total_score: summaries.total_score,
            strengths: summaries.strengths,
            improvements: summaries.improvements,
            teacher_feedback: summaries.teacher_feedback,
            evaluated_by: summaries.evaluated_by,
            evaluated_at: summaries.evaluated_at,
            history: summaries.history,
            story_title: stories.title,
            passport_title: passports.title,
          })
          .from(summaries)
          .innerJoin(stories, eq(stories.id, summaries.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(eq(summaries.student_id, studentId))
          .orderBy(desc(sql`COALESCE(${summaries.submitted_at}, ${summaries.started_at})`)),
        db
          .select({
            id: vocabulary.id,
            student_id: vocabulary.student_id,
            story_id: vocabulary.story_id,
            word: vocabulary.word,
            meaning: vocabulary.meaning,
            context_quote: vocabulary.context_quote,
            student_sentence: vocabulary.student_sentence,
            created_at: vocabulary.created_at,
            story_title: stories.title,
          })
          .from(vocabulary)
          .leftJoin(stories, eq(stories.id, vocabulary.story_id))
          .where(eq(vocabulary.student_id, studentId))
          .orderBy(desc(vocabulary.created_at)),
        db
          .select({
            id: badges.id,
            title: badges.title,
            description: badges.description,
            icon: badges.icon,
            color: badges.color,
            criteria_type: badges.criteria_type,
            criteria_value: badges.criteria_value,
            points_reward: badges.points_reward,
            is_active: badges.is_active,
            awarded_at: studentBadges.awarded_at,
          })
          .from(studentBadges)
          .innerJoin(badges, eq(badges.id, studentBadges.badge_id))
          .where(eq(studentBadges.student_id, studentId))
          .orderBy(desc(studentBadges.awarded_at)),
        db
          .select()
          .from(certificates)
          .where(eq(certificates.student_id, studentId))
          .orderBy(desc(certificates.issued_at)),
        db
          .select({
            skill_tag: questions.skill_tag,
            total: sql<number>`count(*)::int`,
            correct: sql<number>`coalesce(sum(${studentAnswers.is_correct}), 0)::int`,
          })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .where(eq(studentAnswers.student_id, studentId))
          .groupBy(questions.skill_tag),
        getSettings(),
      ]);

      const passportIds = studentPassports.map((p) => p.id);
      const pubMap = new Map<number, number>();
      const doneMap = new Map<number, number>();
      const startedMap = new Map<number, number>();

      if (passportIds.length > 0) {
        const [pubCounts, progCounts] = await Promise.all([
          db
            .select({ passport_id: stories.passport_id, c: sql<number>`count(*)::int` })
            .from(stories)
            .where(and(inArray(stories.passport_id, passportIds), eq(stories.status, 'published')))
            .groupBy(stories.passport_id),
          db
            .select({
              passport_id: stories.passport_id,
              status: studentStoryProgress.status,
              c: sql<number>`count(*)::int`,
            })
            .from(studentStoryProgress)
            .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
            .where(
              and(
                eq(studentStoryProgress.student_id, studentId),
                inArray(stories.passport_id, passportIds),
                eq(stories.status, 'published')
              )
            )
            .groupBy(stories.passport_id, studentStoryProgress.status),
        ]);
        for (const r of pubCounts) pubMap.set(r.passport_id, r.c);
        for (const r of progCounts) {
          startedMap.set(r.passport_id, (startedMap.get(r.passport_id) || 0) + r.c);
          if (r.status === 'completed') {
            doneMap.set(r.passport_id, (doneMap.get(r.passport_id) || 0) + r.c);
          }
        }
      }

      const passportProgress = studentPassports.map((p) => {
        const pub = pubMap.get(p.id) || 0;
        const done = doneMap.get(p.id) || 0;
        const started = startedMap.get(p.id) || 0;
        return {
          id: p.id,
          title: p.title,
          color: p.color,
          published_count: pub,
          completed_count: done,
          started_count: started,
          percent: pub > 0 ? Math.round((done / pub) * 100) : 0,
        };
      });

      const formattedSummaries = summaryRows.map((s) => ({
        ...s,
        teacher_scores: parseJsonSafe(s.teacher_scores, {}),
        history: parseJsonSafe(s.history, []),
      }));

      const skills = skillRows.map((r) => ({
        skill: r.skill_tag,
        total: r.total,
        correct: r.correct,
        rate: r.total > 0 ? Math.round((r.correct / r.total) * 100) : 0,
      }));

      res.json({
        student,
        settings: {
          platform_name: settings.platform_name,
          school_name: settings.school_name,
        },
        passportProgress,
        storiesProgress: storiesProgress.map((s) => ({ ...s, is_favorite: Boolean(s.is_favorite) })),
        summaries: formattedSummaries,
        vocab,
        badges: badgeRows,
        certificates: certRows,
        skills,
      });
    })
  );

  // ---------------- TEACHER ROUTES (RBAC enforced) ----------------
  router.get(
    '/teacher/students',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const { gradeId, section, search, participantFilter, schoolFilter } = req.query as {
        gradeId?: string;
        section?: string;
        search?: string;
        participantFilter?: 'all' | 'participants' | 'non_participants';
        schoolFilter?: 'all' | 'sadara' | 'external';
      };

      const [allStudents, teacherScope] = await Promise.all([
        db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            section: students.section,
            school_name: students.school_name,
            school_phone: students.school_phone,
            parent_phone: students.parent_phone,
            is_external: students.is_external,
            track: students.track,
            is_participant: students.is_participant,
            stars: students.stars,
            points: students.points,
            last_active_at: students.last_active_at,
            grade_name: grades.name,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .orderBy(desc(students.last_active_at)),
        user.role === 'teacher' ? getTeacherScopeFilter(user.userId) : Promise.resolve(null),
      ]);

      const filtered = allStudents.filter((st) => {
        if (teacherScope) {
          if (!teacherScope.active) return false;
          if (teacherScope.grades.length > 0 && !teacherScope.grades.includes(st.grade_id)) return false;
          if (teacherScope.sections.length > 0 && !teacherScope.sections.includes(st.section)) return false;
        }
        if (!matchesSchoolFilter(st.is_external, schoolFilter)) return false;
        if (gradeId && Number(gradeId) !== st.grade_id) return false;
        if (section && section !== st.section) return false;
        if (participantFilter === 'participants' && !st.is_participant) return false;
        if (participantFilter === 'non_participants' && Boolean(st.is_participant)) return false;
        if (search && !st.full_name.includes(search.trim())) return false;
        return true;
      });

      if (filtered.length === 0) {
        return res.json({ students: [] });
      }

      const studentIds = filtered.map((s) => s.id);
      const [
        publishedByGrade,
        completedByStudent,
        summariesByStudent,
        vocabByStudent,
        answerStatsByStudent,
        allPassports,
        passportPubCounts,
        studentPassportDone,
        skillStatsRows,
      ] = await Promise.all([
        db
          .select({ grade_id: stories.grade_id, c: sql<number>`count(*)::int` })
          .from(stories)
          .where(eq(stories.status, 'published'))
          .groupBy(stories.grade_id),
        db
          .select({ student_id: studentStoryProgress.student_id, c: sql<number>`count(*)::int` })
          .from(studentStoryProgress)
          .where(and(inArray(studentStoryProgress.student_id, studentIds), eq(studentStoryProgress.status, 'completed')))
          .groupBy(studentStoryProgress.student_id),
        db
          .select({
            student_id: summaries.student_id,
            total: sql<number>`count(*)::int`,
            pending: sql<number>`count(*) FILTER (WHERE ${summaries.status} = 'submitted')::int`,
            avgScore: sql<number | null>`avg(${summaries.total_score})`,
          })
          .from(summaries)
          .where(
            and(
              inArray(summaries.student_id, studentIds),
              inArray(summaries.status, ['submitted', 'evaluated', 'revision_requested'])
            )
          )
          .groupBy(summaries.student_id),
        db
          .select({ student_id: vocabulary.student_id, c: sql<number>`count(*)::int` })
          .from(vocabulary)
          .where(inArray(vocabulary.student_id, studentIds))
          .groupBy(vocabulary.student_id),
        db
          .select({
            student_id: studentAnswers.student_id,
            total: sql<number>`count(*)::int`,
            correct: sql<number>`coalesce(sum(${studentAnswers.is_correct}), 0)::int`,
            attempts: sql<number>`coalesce(sum(${studentAnswers.attempts_count}), 0)::int`,
          })
          .from(studentAnswers)
          .where(inArray(studentAnswers.student_id, studentIds))
          .groupBy(studentAnswers.student_id),
        db.select({ id: passports.id, grade_id: passports.grade_id }).from(passports),
        db
          .select({ passport_id: stories.passport_id, c: sql<number>`count(*)::int` })
          .from(stories)
          .where(eq(stories.status, 'published'))
          .groupBy(stories.passport_id),
        db
          .select({
            student_id: studentStoryProgress.student_id,
            passport_id: stories.passport_id,
            c: sql<number>`count(*)::int`,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .where(
            and(
              inArray(studentStoryProgress.student_id, studentIds),
              eq(stories.status, 'published'),
              eq(studentStoryProgress.status, 'completed')
            )
          )
          .groupBy(studentStoryProgress.student_id, stories.passport_id),
        db
          .select({
            student_id: studentAnswers.student_id,
            skill_tag: questions.skill_tag,
            total: sql<number>`count(*)::int`,
            correct: sql<number>`coalesce(sum(${studentAnswers.is_correct}), 0)::int`,
          })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .where(inArray(studentAnswers.student_id, studentIds))
          .groupBy(studentAnswers.student_id, questions.skill_tag),
      ]);

      const pubGradeMap = new Map(publishedByGrade.map((r) => [r.grade_id, r.c]));
      const compMap = new Map(completedByStudent.map((r) => [r.student_id, r.c]));
      const sumMap = new Map(summariesByStudent.map((r) => [r.student_id, r]));
      const vocMap = new Map(vocabByStudent.map((r) => [r.student_id, r.c]));
      const ansMap = new Map(answerStatsByStudent.map((r) => [r.student_id, r]));
      const passportPubMap = new Map(passportPubCounts.map((r) => [r.passport_id, r.c]));

      const doneByStudentPassport = new Map<string, number>();
      for (const r of studentPassportDone) {
        doneByStudentPassport.set(`${r.student_id}:${r.passport_id}`, r.c);
      }

      const skillsByStudent = new Map<number, Array<{ skill_tag: string; total: number; correct: number }>>();
      for (const r of skillStatsRows) {
        const list = skillsByStudent.get(r.student_id) || [];
        list.push({ skill_tag: r.skill_tag, total: r.total, correct: r.correct });
        skillsByStudent.set(r.student_id, list);
      }

      const passportsByGrade = new Map<number, number[]>();
      for (const p of allPassports) {
        const list = passportsByGrade.get(p.grade_id) || [];
        list.push(p.id);
        passportsByGrade.set(p.grade_id, list);
      }

      const enriched = filtered.map((st) => {
        const totalPublished = pubGradeMap.get(st.grade_id) || 0;
        const completedStories = compMap.get(st.id) || 0;
        const sumEntry = sumMap.get(st.id);
        const vocabCount = vocMap.get(st.id) || 0;
        const qStats = ansMap.get(st.id) || { total: 0, correct: 0, attempts: 0 };

        const gradePassports = passportsByGrade.get(st.grade_id) || [];
        let completedPassports = 0;
        for (const pid of gradePassports) {
          const pub = passportPubMap.get(pid) || 0;
          if (pub > 0 && (doneByStudentPassport.get(`${st.id}:${pid}`) || 0) >= pub) {
            completedPassports++;
          }
        }

        const skillRows = skillsByStudent.get(st.id) || [];
        const masteredSkills = skillRows
          .filter((r) => r.total > 0 && r.correct / r.total >= 0.7)
          .map((r) => r.skill_tag);
        const supportSkills = skillRows
          .filter((r) => r.total > 0 && r.correct / r.total < 0.7)
          .map((r) => r.skill_tag);

        return {
          ...st,
          school_name: st.school_name || 'مدرسة الصدارة',
          is_external: Boolean(st.is_external),
          is_participant: Boolean(st.is_participant),
          completedStories,
          completedPassports,
          progressPercent: totalPublished > 0 ? Math.round((completedStories / totalPublished) * 100) : 0,
          quizAccuracy: qStats.total > 0 ? Math.round((qStats.correct / qStats.total) * 100) : 0,
          totalAttempts: qStats.attempts,
          summariesCount: sumEntry?.total || 0,
          pendingSummaries: sumEntry?.pending || 0,
          avgSummaryScore: sumEntry?.avgScore != null ? Number(Number(sumEntry.avgScore).toFixed(1)) : null,
          vocabCount,
          masteredSkills,
          supportSkills,
        };
      });

      res.json({ students: enriched });
    })
  );

  router.patch(
    '/teacher/students/:studentId/participant',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        return res.status(400).json({ error: 'معرف الطالب غير صالح.' });
      }
      const { isParticipant } = (req.body || {}) as { isParticipant?: boolean };
      if (typeof isParticipant !== 'boolean') {
        return res.status(400).json({ error: 'يرجى تحديد حالة المشاركة في المسابقة.' });
      }

      const [student] = await db
        .select({ id: students.id, grade_id: students.grade_id, section: students.section })
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);

      if (!student) return res.status(404).json({ error: 'الطالب غير موجود.' });
      if (
        user.role === 'teacher' &&
        !(await isTeacherAuthorizedForStudent(user.userId, student.grade_id, student.section))
      ) {
        return res.status(403).json({ error: 'غير مصرح لك بتعديل حالة هذا الطالب.' });
      }

      await db
        .update(students)
        .set({ is_participant: isParticipant ? 1 : 0 })
        .where(eq(students.id, studentId));

      triggerAutoExternalSync('student_participant_updated');
      res.json({ ok: true, id: studentId, is_participant: isParticipant });
    })
  );

  router.post(
    '/teacher/students/participants/bulk',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const { studentIds, isParticipant } = (req.body || {}) as {
        studentIds?: unknown;
        isParticipant?: unknown;
      };
      if (!Array.isArray(studentIds) || typeof isParticipant !== 'boolean') {
        return res.status(400).json({ error: 'بيانات التحديث غير مكتملة.' });
      }

      const validIds = Array.from(
        new Set(studentIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
      );
      if (validIds.length === 0) {
        return res.status(400).json({ error: 'يرجى تحديد طالب واحد على الأقل.' });
      }

      const [targetRows, teacherScope] = await Promise.all([
        db
          .select({ id: students.id, grade_id: students.grade_id, section: students.section })
          .from(students)
          .where(inArray(students.id, validIds)),
        user.role === 'teacher' ? getTeacherScopeFilter(user.userId) : Promise.resolve(null),
      ]);

      if (targetRows.length === 0) {
        return res.status(404).json({ error: 'لم يتم العثور على الطلبة المحددين.' });
      }

      const authorizedIds = targetRows
        .filter((st) => {
          if (!teacherScope) return true;
          if (!teacherScope.active) return false;
          if (teacherScope.grades.length > 0 && !teacherScope.grades.includes(st.grade_id)) return false;
          if (teacherScope.sections.length > 0 && !teacherScope.sections.includes(st.section)) return false;
          return true;
        })
        .map((st) => st.id);

      if (authorizedIds.length === 0) {
        return res.status(403).json({ error: 'غير مصرح لك بتعديل الطلبة المحددين.' });
      }

      await db
        .update(students)
        .set({ is_participant: isParticipant ? 1 : 0 })
        .where(inArray(students.id, authorizedIds));

      triggerAutoExternalSync('students_participants_bulk_updated');
      res.json({ ok: true, updatedCount: authorizedIds.length, is_participant: isParticipant });
    })
  );

  router.get(
    '/teacher/students/:studentId',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const studentId = Number(req.params.studentId);
      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          section: students.section,
          school_name: students.school_name,
          is_external: students.is_external,
          track: students.track,
          is_participant: students.is_participant,
          stars: students.stars,
          points: students.points,
          last_active_at: students.last_active_at,
          created_at: students.created_at,
          grade_name: grades.name,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.id, studentId))
        .limit(1);

      if (!student) return res.status(404).json({ error: 'الطالب غير موجود.' });
      if (
        user.role === 'teacher' &&
        !(await isTeacherAuthorizedForStudent(user.userId, student.grade_id, student.section))
      ) {
        return res.status(403).json({ error: 'غير مصرح لك بعرض بيانات هذا الطالب.' });
      }

      const [storiesProgress, answers, summaryRows, vocab, badgeRows] = await Promise.all([
        db
          .select({
            id: studentStoryProgress.id,
            student_id: studentStoryProgress.student_id,
            story_id: studentStoryProgress.story_id,
            status: studentStoryProgress.status,
            read_percent: studentStoryProgress.read_percent,
            questions_score: studentStoryProgress.questions_score,
            questions_total: studentStoryProgress.questions_total,
            updated_at: studentStoryProgress.updated_at,
            story_title: stories.title,
            passport_title: passports.title,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(eq(studentStoryProgress.student_id, studentId))
          .orderBy(desc(studentStoryProgress.updated_at)),
        db
          .select({
            id: studentAnswers.id,
            student_id: studentAnswers.student_id,
            story_id: studentAnswers.story_id,
            question_id: studentAnswers.question_id,
            answer_text: studentAnswers.answer_text,
            is_correct: studentAnswers.is_correct,
            attempts_count: studentAnswers.attempts_count,
            updated_at: studentAnswers.updated_at,
            prompt: questions.prompt,
            skill_tag: questions.skill_tag,
            question_type: questions.question_type,
            story_title: stories.title,
          })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .innerJoin(stories, eq(stories.id, studentAnswers.story_id))
          .where(eq(studentAnswers.student_id, studentId))
          .orderBy(desc(studentAnswers.updated_at)),
        db
          .select({
            id: summaries.id,
            student_id: summaries.student_id,
            story_id: summaries.story_id,
            content: summaries.content,
            word_count: summaries.word_count,
            status: summaries.status,
            started_at: summaries.started_at,
            submitted_at: summaries.submitted_at,
            edit_count: summaries.edit_count,
            teacher_scores: summaries.teacher_scores,
            total_score: summaries.total_score,
            strengths: summaries.strengths,
            improvements: summaries.improvements,
            teacher_feedback: summaries.teacher_feedback,
            evaluated_by: summaries.evaluated_by,
            evaluated_at: summaries.evaluated_at,
            history: summaries.history,
            story_title: stories.title,
            passport_title: passports.title,
          })
          .from(summaries)
          .innerJoin(stories, eq(stories.id, summaries.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(eq(summaries.student_id, studentId))
          .orderBy(desc(sql`COALESCE(${summaries.submitted_at}, ${summaries.started_at})`)),
        db
          .select({
            id: vocabulary.id,
            student_id: vocabulary.student_id,
            story_id: vocabulary.story_id,
            word: vocabulary.word,
            meaning: vocabulary.meaning,
            context_quote: vocabulary.context_quote,
            student_sentence: vocabulary.student_sentence,
            created_at: vocabulary.created_at,
            story_title: stories.title,
          })
          .from(vocabulary)
          .leftJoin(stories, eq(stories.id, vocabulary.story_id))
          .where(eq(vocabulary.student_id, studentId))
          .orderBy(desc(vocabulary.created_at)),
        db
          .select({
            id: badges.id,
            title: badges.title,
            description: badges.description,
            icon: badges.icon,
            color: badges.color,
            awarded_at: studentBadges.awarded_at,
          })
          .from(studentBadges)
          .innerJoin(badges, eq(badges.id, studentBadges.badge_id))
          .where(eq(studentBadges.student_id, studentId)),
      ]);

      const formattedSummaries = summaryRows.map((s) => ({
        ...s,
        teacher_scores: parseJsonSafe(s.teacher_scores, {}),
        history: parseJsonSafe(s.history, []),
      }));

      res.json({
        student: {
          ...student,
          school_name: student.school_name || 'مدرسة الصدارة',
          is_external: Boolean(student.is_external),
          is_participant: Boolean(student.is_participant),
        },
        storiesProgress,
        answers,
        summaries: formattedSummaries,
        vocab,
        badges: badgeRows,
      });
    })
  );

  router.get(
    '/teacher/summaries',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const statusFilter = (req.query.status as string) || 'all';
      const schoolFilter = (req.query.schoolFilter as string) || 'all';
      const [rows, settings, teacherScope] = await Promise.all([
        db
          .select({
            id: summaries.id,
            student_id: summaries.student_id,
            story_id: summaries.story_id,
            content: summaries.content,
            word_count: summaries.word_count,
            status: summaries.status,
            started_at: summaries.started_at,
            submitted_at: summaries.submitted_at,
            edit_count: summaries.edit_count,
            teacher_scores: summaries.teacher_scores,
            total_score: summaries.total_score,
            strengths: summaries.strengths,
            improvements: summaries.improvements,
            teacher_feedback: summaries.teacher_feedback,
            evaluated_by: summaries.evaluated_by,
            evaluated_at: summaries.evaluated_at,
            history: summaries.history,
            story_title: stories.title,
            passport_title: passports.title,
            student_name: students.full_name,
            grade_id: students.grade_id,
            section: students.section,
            school_name: students.school_name,
            is_external: students.is_external,
            grade_name: grades.name,
          })
          .from(summaries)
          .innerJoin(students, eq(students.id, summaries.student_id))
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .innerJoin(stories, eq(stories.id, summaries.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(ne(summaries.status, 'draft'))
          .orderBy(desc(sql`COALESCE(${summaries.submitted_at}, ${summaries.started_at})`)),
        getSettings(),
        user.role === 'teacher' ? getTeacherScopeFilter(user.userId) : Promise.resolve(null),
      ]);

      const filtered = rows
        .filter((r) => {
          if (teacherScope) {
            if (!teacherScope.active) return false;
            if (teacherScope.grades.length > 0 && !teacherScope.grades.includes(r.grade_id)) return false;
            if (teacherScope.sections.length > 0 && !teacherScope.sections.includes(r.section)) return false;
          }
          if (!matchesSchoolFilter(r.is_external, schoolFilter)) return false;
          if (statusFilter !== 'all' && r.status !== statusFilter) return false;
          return true;
        })
        .map((r) => ({
          ...r,
          school_name: r.school_name || 'مدرسة الصدارة',
          is_external: Boolean(r.is_external),
          teacher_scores: parseJsonSafe(r.teacher_scores, {}),
          history: parseJsonSafe(r.history, []),
        }));

      res.json({ summaries: filtered, rubric: settings.summary_rubric });
    })
  );

  router.post(
    '/teacher/summaries/:summaryId/evaluate',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const summaryId = Number(req.params.summaryId);
      const { scores, strengths, improvements, teacherFeedback, requestRevision } = req.body as {
        scores?: Record<string, number>;
        strengths?: string;
        improvements?: string;
        teacherFeedback?: string;
        requestRevision?: boolean;
      };

      const [existing] = await db
        .select({
          id: summaries.id,
          student_id: summaries.student_id,
          history: summaries.history,
          grade_id: students.grade_id,
          section: students.section,
        })
        .from(summaries)
        .innerJoin(students, eq(students.id, summaries.student_id))
        .where(eq(summaries.id, summaryId))
        .limit(1);

      if (!existing) return res.status(404).json({ error: 'الملخص غير موجود.' });
      if (
        user.role === 'teacher' &&
        !(await isTeacherAuthorizedForStudent(user.userId, existing.grade_id, existing.section))
      ) {
        return res.status(403).json({ error: 'غير مصرح لك بتقييم ملخص هذا الطالب.' });
      }

      const rubric = (await getSettings()).summary_rubric;
      const sanitizedScores: Record<string, number> = {};
      let totalScore = 0;
      for (const crit of rubric) {
        const val = Math.min(Math.max(0, Number(scores?.[crit.id] ?? 0)), crit.maxScore);
        sanitizedScores[crit.id] = val;
        totalScore += val;
      }

      const newStatus = requestRevision ? 'revision_requested' : 'evaluated';
      const now = new Date().toISOString();
      const history = parseJsonSafe<Array<Record<string, unknown>>>(existing.history, []);
      history.unshift({
        evaluated_at: now,
        evaluated_by: user.name,
        total_score: totalScore,
        teacher_scores: sanitizedScores,
        strengths: (strengths || '').trim(),
        improvements: (improvements || '').trim(),
        teacher_feedback: (teacherFeedback || '').trim(),
        status: newStatus,
      });

      const [updated] = await db
        .update(summaries)
        .set({
          status: newStatus,
          teacher_scores: JSON.stringify(sanitizedScores),
          total_score: totalScore,
          strengths: (strengths || '').trim(),
          improvements: (improvements || '').trim(),
          teacher_feedback: (teacherFeedback || '').trim(),
          evaluated_by: user.name,
          evaluated_at: now,
          history: JSON.stringify(history),
        })
        .where(eq(summaries.id, summaryId))
        .returning();

      const achievements = await checkAndAwardAchievements(existing.student_id);
      triggerAutoExternalSync('summary_evaluated');
      res.json({
        summary: {
          ...updated,
          teacher_scores: sanitizedScores,
          history,
        },
        achievements,
      });
    })
  );

  router.get(
    '/teacher/reports',
    requireAuth(['teacher', 'admin']),
    asyncHandler(async (req, res) => {
      const user = req.sessionUser!;
      const { gradeId, section, participantFilter, schoolFilter, passportId, storyId, fromDate, toDate } = req.query as Record<
        string,
        string | undefined
      >;

      const [allStudents, teacherScope] = await Promise.all([
        db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            section: students.section,
            school_name: students.school_name,
            is_external: students.is_external,
            is_participant: students.is_participant,
            points: students.points,
            stars: students.stars,
            last_active_at: students.last_active_at,
            grade_name: grades.name,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id)),
        user.role === 'teacher' ? getTeacherScopeFilter(user.userId) : Promise.resolve(null),
      ]);

      const scopedStudents = allStudents.filter((s) => {
        if (teacherScope) {
          if (!teacherScope.active) return false;
          if (teacherScope.grades.length > 0 && !teacherScope.grades.includes(s.grade_id)) return false;
          if (teacherScope.sections.length > 0 && !teacherScope.sections.includes(s.section)) return false;
        }
        if (!matchesSchoolFilter(s.is_external, schoolFilter)) return false;
        if (gradeId && Number(gradeId) !== s.grade_id) return false;
        if (section && section !== s.section) return false;
        if (participantFilter === 'participants' && !s.is_participant) return false;
        if (participantFilter === 'non_participants' && Boolean(s.is_participant)) return false;
        return true;
      });

      const studentIds = scopedStudents.map((s) => s.id);
      if (studentIds.length === 0) {
        return res.json({
          summaryMetrics: { studentsCount: 0, completedStories: 0, submittedSummaries: 0, avgSummaryScore: 0 },
          byPassport: [],
          byStory: [],
          bySkill: [],
          studentRows: [],
        });
      }

      const progressConditions = [inArray(studentStoryProgress.student_id, studentIds)];
      if (passportId) progressConditions.push(eq(stories.passport_id, Number(passportId)));
      if (storyId) progressConditions.push(eq(stories.id, Number(storyId)));
      if (fromDate) progressConditions.push(gte(studentStoryProgress.updated_at, new Date(`${fromDate}T00:00:00.000Z`)));
      if (toDate) progressConditions.push(lte(studentStoryProgress.updated_at, new Date(`${toDate}T23:59:59.999Z`)));

      const [progressRows, allPassports, skillRows, [summaryAvgRow]] = await Promise.all([
        db
          .select({
            student_id: studentStoryProgress.student_id,
            story_id: studentStoryProgress.story_id,
            status: studentStoryProgress.status,
            passport_id: stories.passport_id,
            story_title: stories.title,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .where(and(...progressConditions)),
        db.select({ id: passports.id, title: passports.title }).from(passports).orderBy(asc(passports.order_index)),
        db
          .select({
            skill_tag: questions.skill_tag,
            total: sql<number>`count(*)::int`,
            correct: sql<number>`coalesce(sum(${studentAnswers.is_correct}), 0)::int`,
          })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id))
          .where(inArray(studentAnswers.student_id, studentIds))
          .groupBy(questions.skill_tag),
        db
          .select({
            submitted: sql<number>`count(*)::int`,
            avgScore: sql<number | null>`avg(${summaries.total_score})`,
          })
          .from(summaries)
          .where(
            and(
              inArray(summaries.student_id, studentIds),
              inArray(summaries.status, ['submitted', 'evaluated', 'revision_requested'])
            )
          ),
      ]);

      const byPassportMap = new Map<number, { id: number; title: string; completed: number; inProgress: number }>();
      for (const p of allPassports) byPassportMap.set(p.id, { id: p.id, title: p.title, completed: 0, inProgress: 0 });
      for (const r of progressRows) {
        const entry = byPassportMap.get(r.passport_id);
        if (entry) {
          if (r.status === 'completed') entry.completed++;
          else entry.inProgress++;
        }
      }

      const byStoryMap = new Map<number, { id: number; title: string; completed: number; active: number }>();
      for (const r of progressRows) {
        const entry = byStoryMap.get(r.story_id) || { id: r.story_id, title: r.story_title, completed: 0, active: 0 };
        if (r.status === 'completed') entry.completed++;
        else entry.active++;
        byStoryMap.set(r.story_id, entry);
      }

      res.json({
        summaryMetrics: {
          studentsCount: scopedStudents.length,
          completedStories: progressRows.filter((r) => r.status === 'completed').length,
          submittedSummaries: summaryAvgRow?.submitted || 0,
          avgSummaryScore: summaryAvgRow?.avgScore ? Number(Number(summaryAvgRow.avgScore).toFixed(1)) : 0,
        },
        byPassport: Array.from(byPassportMap.values()),
        byStory: Array.from(byStoryMap.values()),
        bySkill: skillRows.map((r) => ({
          skill: r.skill_tag,
          total: r.total,
          correct: r.correct,
          rate: r.total > 0 ? Math.round((r.correct / r.total) * 100) : 0,
        })),
        studentRows: scopedStudents.map((s) => ({
          ...s,
          school_name: s.school_name || 'مدرسة الصدارة',
          is_external: Boolean(s.is_external),
          is_participant: Boolean(s.is_participant),
          completedInFilter: progressRows.filter((r) => r.student_id === s.id && r.status === 'completed').length,
        })),
      });
    })
  );

  // ---------------- LEADERSHIP / EXECUTIVE SUPERVISION ROUTES ----------------
  router.get(
    '/leadership/overview',
    requireAuth(['leadership', 'admin']),
    asyncHandler(async (_req, res) => {
      const [
        settings,
        allGrades,
        allPassports,
        publishedStoryRows,
        allStudents,
        allTeachers,
        allProgress,
        allSummaries,
        allAnswers,
        allVocab,
        allCerts,
      ] = await Promise.all([
        getSettings(),
        db.select().from(grades).orderBy(asc(grades.level_order)),
        db.select().from(passports).orderBy(asc(passports.grade_id), asc(passports.order_index)),
        db
          .select({
            id: stories.id,
            grade_id: stories.grade_id,
            passport_id: stories.passport_id,
            title: stories.title,
            status: stories.status,
          })
          .from(stories)
          .where(eq(stories.status, 'published')),
        db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            grade_name: grades.name,
            section: students.section,
            student_number: students.student_number,
            school_name: students.school_name,
            is_external: students.is_external,
            track: students.track,
            is_participant: students.is_participant,
            stars: students.stars,
            points: students.points,
            last_active_at: students.last_active_at,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .orderBy(desc(students.points), asc(students.full_name)),
        db
          .select({
            id: teachers.id,
            username: teachers.username,
            full_name: teachers.full_name,
            specialty: teachers.specialty,
            can_edit_content: teachers.can_edit_content,
            is_active: teachers.is_active,
          })
          .from(teachers)
          .orderBy(asc(teachers.id)),
        db
          .select({
            student_id: studentStoryProgress.student_id,
            story_id: studentStoryProgress.story_id,
            status: studentStoryProgress.status,
            passport_id: stories.passport_id,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id)),
        db
          .select({
            id: summaries.id,
            student_id: summaries.student_id,
            story_id: summaries.story_id,
            content: summaries.content,
            word_count: summaries.word_count,
            status: summaries.status,
            total_score: summaries.total_score,
            evaluated_by: summaries.evaluated_by,
            evaluated_at: summaries.evaluated_at,
            submitted_at: summaries.submitted_at,
            strengths: summaries.strengths,
            improvements: summaries.improvements,
            teacher_feedback: summaries.teacher_feedback,
          })
          .from(summaries)
          .where(ne(summaries.status, 'draft'))
          .orderBy(desc(sql`COALESCE(${summaries.evaluated_at}, ${summaries.submitted_at})`)),
        db
          .select({
            student_id: studentAnswers.student_id,
            is_correct: studentAnswers.is_correct,
            skill_tag: questions.skill_tag,
          })
          .from(studentAnswers)
          .innerJoin(questions, eq(questions.id, studentAnswers.question_id)),
        db
          .select({
            student_id: vocabulary.student_id,
            c: sql<number>`count(*)::int`,
          })
          .from(vocabulary)
          .groupBy(vocabulary.student_id),
        db
          .select({
            student_id: certificates.student_id,
            cert_type: certificates.cert_type,
          })
          .from(certificates),
      ]);

      const gradeNameById = new Map(allGrades.map((g) => [g.id, g.name]));
      const storyTitleById = new Map(publishedStoryRows.map((s) => [s.id, s.title]));
      const studentById = new Map(allStudents.map((s) => [s.id, s]));

      const vocabMap = new Map(allVocab.map((v) => [v.student_id, v.c]));
      const certCountMap = new Map<number, number>();
      const passportCertMap = new Map<number, number>();
      for (const c of allCerts) {
        certCountMap.set(c.student_id, (certCountMap.get(c.student_id) || 0) + 1);
        if (c.cert_type === 'passport') {
          passportCertMap.set(c.student_id, (passportCertMap.get(c.student_id) || 0) + 1);
        }
      }

      const publishedByGrade = new Map<number, number>();
      const publishedByTrackHemam = publishedStoryRows.filter((s) => {
        const p = allPassports.find((pp) => pp.id === s.passport_id);
        return p?.track === 'hemam';
      }).length;
      for (const st of publishedStoryRows) {
        const p = allPassports.find((pp) => pp.id === st.passport_id);
        if (p?.track !== 'hemam') {
          publishedByGrade.set(st.grade_id, (publishedByGrade.get(st.grade_id) || 0) + 1);
        }
      }

      const completedByStudent = new Map<number, number>();
      const passportProgressById = new Map<number, { completed: number; inProgress: number }>();
      for (const p of allPassports) {
        passportProgressById.set(p.id, { completed: 0, inProgress: 0 });
      }
      for (const pr of allProgress) {
        if (pr.status === 'completed') {
          completedByStudent.set(pr.student_id, (completedByStudent.get(pr.student_id) || 0) + 1);
        }
        const ppEntry = passportProgressById.get(pr.passport_id);
        if (ppEntry) {
          if (pr.status === 'completed') ppEntry.completed++;
          else ppEntry.inProgress++;
        }
      }

      const answersByStudent = new Map<number, { total: number; correct: number }>();
      const skillMap = new Map<string, { total: number; correct: number }>();
      for (const a of allAnswers) {
        const stEntry = answersByStudent.get(a.student_id) || { total: 0, correct: 0 };
        stEntry.total++;
        if (a.is_correct) stEntry.correct++;
        answersByStudent.set(a.student_id, stEntry);

        const skEntry = skillMap.get(a.skill_tag) || { total: 0, correct: 0 };
        skEntry.total++;
        if (a.is_correct) skEntry.correct++;
        skillMap.set(a.skill_tag, skEntry);
      }

      const summariesByStudent = new Map<
        number,
        {
          total: number;
          pending: number;
          evaluated: number;
          scoreSum: number;
          scoreCount: number;
          maxScore: number | null;
        }
      >();
      const evaluatorCountMap = new Map<string, number>();
      let evaluatedCountTotal = 0;
      let pendingCountTotal = 0;
      let evaluatedScoreSumTotal = 0;

      for (const sm of allSummaries) {
        const entry = summariesByStudent.get(sm.student_id) || {
          total: 0,
          pending: 0,
          evaluated: 0,
          scoreSum: 0,
          scoreCount: 0,
          maxScore: null,
        };
        entry.total++;
        if (sm.status === 'submitted') {
          entry.pending++;
          pendingCountTotal++;
        } else if (sm.status === 'evaluated') {
          entry.evaluated++;
          evaluatedCountTotal++;
          if (sm.total_score !== null) {
            entry.scoreSum += sm.total_score;
            entry.scoreCount++;
            entry.maxScore =
              entry.maxScore === null ? sm.total_score : Math.max(entry.maxScore, sm.total_score);
            evaluatedScoreSumTotal += sm.total_score;
          }
        }
        if (sm.evaluated_by) {
          const evalKey = sm.evaluated_by.trim();
          evaluatorCountMap.set(evalKey, (evaluatorCountMap.get(evalKey) || 0) + 1);
        }
        summariesByStudent.set(sm.student_id, entry);
      }

      const enrichedStudents = allStudents.map((st) => {
        const completed = completedByStudent.get(st.id) || 0;
        const trackTotalStories =
          st.track === 'hemam' ? publishedByTrackHemam || 1 : publishedByGrade.get(st.grade_id) || 1;
        const ans = answersByStudent.get(st.id) || { total: 0, correct: 0 };
        const sm = summariesByStudent.get(st.id) || {
          total: 0,
          pending: 0,
          evaluated: 0,
          scoreSum: 0,
          scoreCount: 0,
          maxScore: null,
        };
        return {
          ...st,
          is_external: Boolean(st.is_external),
          is_participant: Boolean(st.is_participant),
          completedStories: completed,
          completedPassports: passportCertMap.get(st.id) || 0,
          progressPercent: Math.min(100, Math.round((completed / trackTotalStories) * 100)),
          quizAccuracy: ans.total > 0 ? Math.round((ans.correct / ans.total) * 100) : 0,
          summariesCount: sm.total,
          pendingSummaries: sm.pending,
          evaluatedSummaries: sm.evaluated,
          avgSummaryScore: sm.scoreCount > 0 ? Number((sm.scoreSum / sm.scoreCount).toFixed(1)) : null,
          maxSummaryScore: sm.maxScore,
          totalSummaryScore: sm.scoreSum,
          vocabCount: vocabMap.get(st.id) || 0,
          certificatesCount: certCountMap.get(st.id) || 0,
        };
      });

      const gradeStats = allGrades.map((g) => {
        const rows = enrichedStudents.filter((s) => s.grade_id === g.id);
        const scored = rows.filter((s) => s.avgSummaryScore !== null);
        return {
          id: g.id,
          name: g.name,
          isActive: Boolean(g.is_active),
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
        };
      });

      const sectionStatsMap = new Map<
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
      for (const s of enrichedStudents) {
        const key = `${s.grade_id}::${s.section}`;
        const existingSec = sectionStatsMap.get(key) || {
          grade_id: s.grade_id,
          grade_name: s.grade_name,
          section: s.section,
          totalStudents: 0,
          participantsCount: 0,
          completedStories: 0,
          submittedSummaries: 0,
          totalPoints: 0,
        };
        existingSec.totalStudents++;
        if (s.is_participant) existingSec.participantsCount++;
        existingSec.completedStories += s.completedStories;
        existingSec.submittedSummaries += s.summariesCount;
        existingSec.totalPoints += s.points;
        sectionStatsMap.set(key, existingSec);
      }

      const recentSummaries = allSummaries.slice(0, 40).map((sm) => {
        const st = studentById.get(sm.student_id);
        return {
          id: sm.id,
          student_id: sm.student_id,
          student_name: st?.full_name || 'طالب',
          grade_name: st?.grade_name || '',
          section: st?.section || '',
          story_title: storyTitleById.get(sm.story_id) || `قصة #${sm.story_id}`,
          status: sm.status,
          word_count: sm.word_count,
          total_score: sm.total_score,
          evaluated_by: sm.evaluated_by,
          evaluated_at: sm.evaluated_at,
          submitted_at: sm.submitted_at,
          content: sm.content,
          strengths: sm.strengths,
          improvements: sm.improvements,
          teacher_feedback: sm.teacher_feedback,
        };
      });

      res.json({
        schoolName: settings.school_name,
        platformName: settings.platform_name,
        kpis: {
          totalStudents: enrichedStudents.length,
          schoolStudents: enrichedStudents.filter((s) => !s.is_external).length,
          externalStudents: enrichedStudents.filter((s) => s.is_external).length,
          hemamStudents: enrichedStudents.filter((s) => s.track === 'hemam').length,
          participantsCount: enrichedStudents.filter((s) => s.is_participant).length,
          completedStories: enrichedStudents.reduce((sum, s) => sum + s.completedStories, 0),
          completedPassports: allCerts.filter((c) => c.cert_type === 'passport').length,
          submittedSummaries: allSummaries.length,
          evaluatedSummaries: evaluatedCountTotal,
          pendingSummaries: pendingCountTotal,
          avgSummaryScore:
            evaluatedCountTotal > 0 ? Number((evaluatedScoreSumTotal / evaluatedCountTotal).toFixed(1)) : 0,
          certificatesCount: allCerts.length,
          totalPoints: enrichedStudents.reduce((sum, s) => sum + s.points, 0),
          activeTeachersCount: allTeachers.filter((t) => Boolean(t.is_active)).length,
        },
        grades: allGrades.map((g) => ({ id: g.id, name: g.name, isActive: Boolean(g.is_active) })),
        gradeStats,
        sectionStats: Array.from(sectionStatsMap.values()).sort(
          (a, b) => a.grade_id - b.grade_id || a.section.localeCompare(b.section, 'ar')
        ),
        passportStats: allPassports.map((p) => {
          const stat = passportProgressById.get(p.id) || { completed: 0, inProgress: 0 };
          return {
            id: p.id,
            title: p.title,
            grade_id: p.grade_id,
            grade_name: gradeNameById.get(p.grade_id) || '',
            track: p.track || 'general',
            color: p.color,
            completedCount: stat.completed,
            inProgressCount: stat.inProgress,
          };
        }),
        skillStats: Array.from(skillMap.entries()).map(([skill, val]) => ({
          skill,
          total: val.total,
          correct: val.correct,
          rate: val.total > 0 ? Math.round((val.correct / val.total) * 100) : 0,
        })),
        teacherStats: allTeachers
          .filter((t) => t.username.toLowerCase() !== 'admin1234')
          .map((t) => ({
            id: t.id,
            full_name: t.full_name,
            username: t.username,
            specialty: t.specialty || 'معلم',
            can_edit_content: Boolean(t.can_edit_content),
            is_active: Boolean(t.is_active),
            evaluatedCount: evaluatorCountMap.get(t.full_name.trim()) || 0,
          })),
        recentSummaries,
        students: enrichedStudents,
      });
    })
  );

  router.get(
    '/leadership/students/:studentId',
    requireAuth(['leadership', 'admin']),
    asyncHandler(async (req, res) => {
      const studentId = Number(req.params.studentId);
      const [student] = await db
        .select({
          id: students.id,
          full_name: students.full_name,
          grade_id: students.grade_id,
          grade_name: grades.name,
          section: students.section,
          student_number: students.student_number,
          school_name: students.school_name,
          is_external: students.is_external,
          track: students.track,
          is_participant: students.is_participant,
          stars: students.stars,
          points: students.points,
          last_active_at: students.last_active_at,
        })
        .from(students)
        .innerJoin(grades, eq(grades.id, students.grade_id))
        .where(eq(students.id, studentId))
        .limit(1);

      if (!student) return res.status(404).json({ error: 'الطالب غير موجود.' });

      const [storiesProgress, summaryRows, vocab, badgeRows, certRows] = await Promise.all([
        db
          .select({
            id: studentStoryProgress.id,
            status: studentStoryProgress.status,
            read_percent: studentStoryProgress.read_percent,
            questions_score: studentStoryProgress.questions_score,
            questions_total: studentStoryProgress.questions_total,
            updated_at: studentStoryProgress.updated_at,
            story_title: stories.title,
            passport_title: passports.title,
          })
          .from(studentStoryProgress)
          .innerJoin(stories, eq(stories.id, studentStoryProgress.story_id))
          .innerJoin(passports, eq(passports.id, stories.passport_id))
          .where(eq(studentStoryProgress.student_id, studentId))
          .orderBy(desc(studentStoryProgress.updated_at)),
        db
          .select({
            id: summaries.id,
            content: summaries.content,
            word_count: summaries.word_count,
            status: summaries.status,
            total_score: summaries.total_score,
            strengths: summaries.strengths,
            improvements: summaries.improvements,
            teacher_feedback: summaries.teacher_feedback,
            evaluated_by: summaries.evaluated_by,
            evaluated_at: summaries.evaluated_at,
            story_title: stories.title,
          })
          .from(summaries)
          .innerJoin(stories, eq(stories.id, summaries.story_id))
          .where(eq(summaries.student_id, studentId))
          .orderBy(desc(sql`COALESCE(${summaries.evaluated_at}, ${summaries.submitted_at})`)),
        db
          .select({
            id: vocabulary.id,
            word: vocabulary.word,
            meaning: vocabulary.meaning,
            story_title: stories.title,
          })
          .from(vocabulary)
          .leftJoin(stories, eq(stories.id, vocabulary.story_id))
          .where(eq(vocabulary.student_id, studentId))
          .orderBy(desc(vocabulary.created_at)),
        db
          .select({
            id: badges.id,
            title: badges.title,
            awarded_at: studentBadges.awarded_at,
          })
          .from(studentBadges)
          .innerJoin(badges, eq(badges.id, studentBadges.badge_id))
          .where(eq(studentBadges.student_id, studentId)),
        db
          .select({
            id: certificates.id,
            cert_type: certificates.cert_type,
            title: certificates.title,
            achievement_name: certificates.achievement_name,
            issued_at: certificates.issued_at,
          })
          .from(certificates)
          .where(eq(certificates.student_id, studentId))
          .orderBy(desc(certificates.issued_at)),
      ]);

      res.json({
        student: {
          ...student,
          is_external: Boolean(student.is_external),
          is_participant: Boolean(student.is_participant),
        },
        storiesProgress,
        summaries: summaryRows,
        vocab,
        badges: badgeRows,
        certificates: certRows,
      });
    })
  );

  // ---------------- ADMIN ROUTES ----------------
  router.get(
    '/admin/overview',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const [
        settings,
        allGrades,
        allPassports,
        allStories,
        qCountRows,
        allBadges,
        allTeachers,
        allStudents,
        allVocab,
      ] = await Promise.all([
        getSettings(),
        db.select().from(grades).orderBy(asc(grades.level_order)),
        db.select().from(passports).orderBy(asc(passports.grade_id), asc(passports.order_index)),
        db.select().from(stories).orderBy(asc(stories.grade_id), asc(stories.passport_id), asc(stories.slot_number)),
        db
          .select({ story_id: questions.story_id, c: sql<number>`count(*)::int` })
          .from(questions)
          .groupBy(questions.story_id),
        db.select().from(badges).orderBy(asc(badges.id)),
        db
          .select({
            id: teachers.id,
            username: teachers.username,
            full_name: teachers.full_name,
            specialty: teachers.specialty,
            assigned_grades: teachers.assigned_grades,
            assigned_sections: teachers.assigned_sections,
            can_edit_content: teachers.can_edit_content,
            is_active: teachers.is_active,
            created_at: teachers.created_at,
          })
          .from(teachers)
          .orderBy(desc(teachers.created_at)),
        db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            section: students.section,
            student_number: students.student_number,
            school_name: students.school_name,
            school_phone: students.school_phone,
            parent_phone: students.parent_phone,
            is_external: students.is_external,
            access_code: students.access_code,
            track: students.track,
            is_participant: students.is_participant,
            stars: students.stars,
            points: students.points,
            last_active_at: students.last_active_at,
            grade_name: grades.name,
          })
          .from(students)
          .innerJoin(grades, eq(grades.id, students.grade_id))
          .orderBy(desc(students.created_at)),
        db
          .select({
            id: vocabulary.id,
            student_id: vocabulary.student_id,
            story_id: vocabulary.story_id,
            word: vocabulary.word,
            meaning: vocabulary.meaning,
            context_quote: vocabulary.context_quote,
            student_sentence: vocabulary.student_sentence,
            created_at: vocabulary.created_at,
            student_name: students.full_name,
            story_title: stories.title,
          })
          .from(vocabulary)
          .innerJoin(students, eq(students.id, vocabulary.student_id))
          .leftJoin(stories, eq(stories.id, vocabulary.story_id))
          .orderBy(desc(vocabulary.created_at))
          .limit(200),
      ]);

      const qCountMap = new Map(qCountRows.map((r) => [r.story_id, r.c]));

      res.json({
        settings,
        grades: allGrades.map((g) => ({ ...g, is_active: Boolean(g.is_active) })),
        passports: allPassports.map((p) => ({
          ...p,
          is_open: Boolean(p.is_open),
          is_hidden: Boolean(p.is_hidden),
          target_skills: parseJsonSafe(p.target_skills, []),
          summary_hints: parseJsonSafe(p.summary_hints, []),
        })),
        stories: allStories.map((s) => ({
          ...s,
          target_skills: parseJsonSafe(s.target_skills, []),
          paragraphs: parseJsonSafe(s.paragraphs, []),
          key_vocab: parseJsonSafe(s.key_vocab, []),
          interactive_nodes: parseJsonSafe(s.interactive_nodes, []),
          question_count: qCountMap.get(s.id) || 0,
        })),
        badges: allBadges.map((b) => ({ ...b, is_active: Boolean(b.is_active) })),
        teachers: allTeachers.map((t) => ({
          ...t,
          specialty: t.specialty || 'معلم',
          assigned_grades: parseJsonSafe(t.assigned_grades, []),
          assigned_sections: parseJsonSafe(t.assigned_sections, []),
          can_edit_content: Boolean(t.can_edit_content),
          is_active: Boolean(t.is_active),
        })),
        students: allStudents.map((st) => ({ ...st, is_participant: Boolean(st.is_participant) })),
        vocabularies: allVocab,
      });
    })
  );

  router.put(
    '/admin/settings',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const body = req.body as Partial<Record<string, unknown>>;
      const current = await getSettings();

      const cleanSections = Array.isArray(body.classroom_sections)
        ? Array.from(
            new Set(
              body.classroom_sections
                .map((s) => String(s).trim())
                .filter((s) => s.length > 0)
            )
          )
        : current.classroom_sections;

      await db
        .update(platformSettings)
        .set({
          platform_name: String(body.platform_name ?? current.platform_name),
          hero_title: String(body.hero_title ?? current.hero_title),
          hero_subtitle: String(body.hero_subtitle ?? current.hero_subtitle),
          hero_welcome: String(body.hero_welcome ?? current.hero_welcome),
          hero_cta_text: String(body.hero_cta_text ?? current.hero_cta_text),
          hero_image_url: body.hero_image_url !== undefined ? String(body.hero_image_url) : current.hero_image_url,
          hero_image_position: String(body.hero_image_position ?? current.hero_image_position),
          hero_image_fit: String(body.hero_image_fit ?? current.hero_image_fit),
          logo_url: body.logo_url !== undefined ? String(body.logo_url) : current.logo_url,
          primary_color: String(body.primary_color ?? current.primary_color),
          accent_color: String(body.accent_color ?? current.accent_color),
          school_name: String(body.school_name ?? current.school_name),
          about_text: String(body.about_text ?? current.about_text),
          team_members: JSON.stringify(body.team_members ?? current.team_members),
          sections_config: JSON.stringify(body.sections_config ?? current.sections_config),
          summary_rubric: JSON.stringify(body.summary_rubric ?? current.summary_rubric),
          summary_rules: JSON.stringify(body.summary_rules ?? current.summary_rules),
          points_config: JSON.stringify(body.points_config ?? current.points_config),
          completion_rules: JSON.stringify(body.completion_rules ?? current.completion_rules),
          classroom_sections: JSON.stringify(
            cleanSections.length > 0 ? cleanSections : ['1', '2', '3', '4', '5', '6', '7']
          ),
        })
        .where(eq(platformSettings.id, 1));

      invalidateSettingsCache();
      triggerAutoExternalSync('settings_updated');
      res.json({ settings: await getSettings() });
    })
  );

  router.post(
    '/admin/change-passcode',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { currentPasscode, newPasscode } = req.body as {
        currentPasscode?: string;
        newPasscode?: string;
      };
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPass.length > 0) {
        return res.status(400).json({
          error: 'تم تعيين كلمة مرور الإدارة عبر متغير البيئة ADMIN_PASSCODE؛ يرجى تعديلها من إعدادات Secrets.',
        });
      }
      if (!currentPasscode || !newPasscode || newPasscode.trim().length < 6) {
        return res.status(400).json({
          error: 'يرجى إدخال كلمة المرور الحالية وكلمة مرور جديدة مكونة من 6 أحرف على الأقل.',
        });
      }
      const [row] = await db
        .select({ admin_passcode_hash: platformSettings.admin_passcode_hash })
        .from(platformSettings)
        .where(eq(platformSettings.id, 1))
        .limit(1);
      if (!row?.admin_passcode_hash || !verifySecret(currentPasscode.trim(), row.admin_passcode_hash)) {
        return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      }
      await db
        .update(platformSettings)
        .set({ admin_passcode_hash: hashSecret(newPasscode.trim()) })
        .where(eq(platformSettings.id, 1));
      res.json({ ok: true });
    })
  );

  // Image upload stored in Cloud SQL uploaded_files table
  router.post(
    '/admin/upload-image',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { dataUrl } = req.body as { dataUrl?: string };
      if (!dataUrl || typeof dataUrl !== 'string') {
        return res.status(400).json({ error: 'يرجى اختيار ملف صورة صالح.' });
      }
      const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        return res.status(400).json({ error: 'صيغة الصورة غير مدعومة. الصيغ المسموحة: PNG, JPG, WEBP.' });
      }
      const rawExt = match[1];
      const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
      const mimeType = `image/${rawExt === 'jpg' ? 'jpeg' : rawExt}`;
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length > 4 * 1024 * 1024) {
        return res.status(400).json({ error: 'حجم الصورة يتجاوز الحد الأقصى (4 ميجابايت).' });
      }
      const filename = `img_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
      await db.insert(uploadedFiles).values({
        filename,
        mime_type: mimeType,
        data_base64: match[2],
      });
      res.json({ url: `/api/uploads/${filename}` });
    })
  );

  // Grades CRUD
  router.post(
    '/admin/grades',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { name, level_order, is_active, description } = req.body as {
        name?: string;
        level_order?: number;
        is_active?: boolean;
        description?: string;
      };
      if (!name?.trim()) return res.status(400).json({ error: 'اسم الصف مطلوب.' });
      try {
        const [created] = await db
          .insert(grades)
          .values({
            name: name.trim(),
            level_order: Number(level_order || 1),
            is_active: is_active ? 1 : 0,
            description: (description || '').trim(),
          })
          .returning({ id: grades.id });
        invalidateContentCache();
        triggerAutoExternalSync('grade_created');
        res.json({ id: created.id });
      } catch {
        res.status(409).json({ error: 'هذا الصف موجود بالفعل.' });
      }
    })
  );

  router.put(
    '/admin/grades/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const { name, level_order, is_active, description } = req.body as {
        name?: string;
        level_order?: number;
        is_active?: boolean;
        description?: string;
      };
      await db
        .update(grades)
        .set({
          name: (name || '').trim(),
          level_order: Number(level_order || 1),
          is_active: is_active ? 1 : 0,
          description: (description || '').trim(),
        })
        .where(eq(grades.id, id));
      invalidateContentCache();
      triggerAutoExternalSync('grade_updated');
      res.json({ ok: true });
    })
  );

  router.delete(
    '/admin/grades/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      await db.delete(grades).where(eq(grades.id, Number(req.params.id)));
      invalidateContentCache();
      triggerAutoExternalSync('grade_deleted');
      res.json({ ok: true });
    })
  );

  // Passports CRUD
  router.post(
    '/admin/passports',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const b = req.body as Record<string, unknown>;
      const trackVal = b.track === 'hemam' ? 'hemam' : 'general';
      const [created] = await db
        .insert(passports)
        .values({
          grade_id: Number(b.grade_id),
          title: String(b.title || 'جواز قرائي جديد'),
          badge_label: String(b.badge_label || '').trim().slice(0, 60),
          color: String(b.color || '#0F5132'),
          icon: String(b.icon || 'compass'),
          description: String(b.description || ''),
          difficulty: String(b.difficulty || 'متوسط'),
          target_skills: JSON.stringify(b.target_skills || []),
          order_index: Number(b.order_index || 1),
          is_open: b.is_open ? 1 : 0,
          is_hidden: b.is_hidden ? 1 : 0,
          unlock_condition_min_stories: Number(b.unlock_condition_min_stories || 0),
          reward_title: String(b.reward_title || ''),
          summary_scaffolding_level: Number(b.summary_scaffolding_level || 1),
          summary_hints: JSON.stringify(b.summary_hints || []),
          track: trackVal,
        })
        .returning({ id: passports.id });
      invalidateContentCache();
      triggerAutoExternalSync('passport_created');
      res.json({ id: created.id });
    })
  );

  router.put(
    '/admin/passports/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const b = req.body as Record<string, unknown>;
      const trackVal = b.track === 'hemam' ? 'hemam' : 'general';
      const updatePayload: Partial<typeof passports.$inferInsert> = {
        grade_id: Number(b.grade_id),
        title: String(b.title || ''),
        badge_label: String(b.badge_label || '').trim().slice(0, 60),
        color: String(b.color || '#0F5132'),
        icon: String(b.icon || 'compass'),
        description: String(b.description || ''),
        difficulty: String(b.difficulty || 'متوسط'),
        target_skills: JSON.stringify(b.target_skills || []),
        order_index: Number(b.order_index || 1),
        is_open: b.is_open ? 1 : 0,
        unlock_condition_min_stories: Number(b.unlock_condition_min_stories || 0),
        reward_title: String(b.reward_title || ''),
        summary_scaffolding_level: Number(b.summary_scaffolding_level || 1),
        summary_hints: JSON.stringify(b.summary_hints || []),
        track: trackVal,
      };
      if (b.is_hidden !== undefined) {
        updatePayload.is_hidden = b.is_hidden ? 1 : 0;
      }
      await db.update(passports).set(updatePayload).where(eq(passports.id, id));
      invalidateContentCache();
      triggerAutoExternalSync('passport_updated');
      res.json({ ok: true });
    })
  );

  router.patch(
    '/admin/passports/:id/visibility',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرف الجواز غير صالح.' });
      }
      const { is_hidden } = (req.body || {}) as { is_hidden?: unknown };
      if (typeof is_hidden !== 'boolean') {
        return res.status(400).json({ error: 'يرجى تحديد حالة الإخفاء أو الإظهار.' });
      }
      const [updated] = await db
        .update(passports)
        .set({ is_hidden: is_hidden ? 1 : 0 })
        .where(eq(passports.id, id))
        .returning({ id: passports.id, is_hidden: passports.is_hidden });
      if (!updated) {
        return res.status(404).json({ error: 'الجواز غير موجود.' });
      }
      invalidateContentCache();
      triggerAutoExternalSync('passport_visibility_updated');
      res.json({ ok: true, id: updated.id, is_hidden: Boolean(updated.is_hidden) });
    })
  );

  router.post(
    '/admin/passports/bulk-visibility',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { gradeId, track, is_hidden } = (req.body || {}) as {
        gradeId?: unknown;
        track?: unknown;
        is_hidden?: unknown;
      };
      if (typeof is_hidden !== 'boolean') {
        return res.status(400).json({ error: 'يرجى تحديد حالة الإخفاء أو الإظهار.' });
      }
      const cleanTrack = track === 'hemam' ? 'hemam' : 'general';
      let updatedRows: Array<{ id: number }>;

      if (cleanTrack === 'hemam') {
        updatedRows = await db
          .update(passports)
          .set({ is_hidden: is_hidden ? 1 : 0 })
          .where(eq(passports.track, 'hemam'))
          .returning({ id: passports.id });
      } else {
        const cleanGradeId = Number(gradeId || 0);
        if (!Number.isInteger(cleanGradeId) || cleanGradeId <= 0) {
          return res.status(400).json({ error: 'يرجى تحديد الصف الدراسي المطلوب.' });
        }
        updatedRows = await db
          .update(passports)
          .set({ is_hidden: is_hidden ? 1 : 0 })
          .where(and(eq(passports.grade_id, cleanGradeId), eq(passports.track, 'general')))
          .returning({ id: passports.id });
      }

      invalidateContentCache();
      triggerAutoExternalSync('passports_bulk_visibility_updated');
      res.json({ ok: true, updatedCount: updatedRows.length, is_hidden });
    })
  );

  router.patch(
    '/admin/passports/:id/rename',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const { title, badge_label } = req.body as { title?: string; badge_label?: string };
      const updateSet: Partial<typeof passports.$inferInsert> = {};

      if (title !== undefined) {
        const cleanTitle = String(title).trim();
        if (cleanTitle.length < 2) {
          return res.status(400).json({ error: 'يرجى إدخال اسم صالح للجواز لا يقل عن حرفين.' });
        }
        updateSet.title = cleanTitle;
      }

      if (badge_label !== undefined) {
        updateSet.badge_label = String(badge_label).trim().slice(0, 60);
      }

      if (Object.keys(updateSet).length === 0) {
        return res.status(400).json({ error: 'يرجى تحديد الاسم الجديد للجواز أو الشارة.' });
      }

      const [updated] = await db
        .update(passports)
        .set(updateSet)
        .where(eq(passports.id, id))
        .returning({ id: passports.id, title: passports.title, badge_label: passports.badge_label });
      if (!updated) {
        return res.status(404).json({ error: 'الجواز غير موجود.' });
      }
      invalidateContentCache();
      triggerAutoExternalSync('passport_renamed');
      res.json({ ok: true, title: updated.title, badge_label: updated.badge_label });
    })
  );

  router.patch(
    '/admin/passports/:id/color',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const { color } = req.body as { color?: string };
      const cleanColor = (color || '').trim().toUpperCase();
      if (!/^#[0-9A-F]{6}$/.test(cleanColor)) {
        return res.status(400).json({ error: 'يرجى اختيار لون صحيح بصيغة Hex (مثل #B91C1C).' });
      }
      const [updated] = await db
        .update(passports)
        .set({ color: cleanColor })
        .where(eq(passports.id, id))
        .returning({ id: passports.id, color: passports.color });
      if (!updated) {
        return res.status(404).json({ error: 'الجواز غير موجود.' });
      }
      invalidateContentCache();
      triggerAutoExternalSync('passport_color_updated');
      res.json({ ok: true, color: updated.color });
    })
  );

  router.post(
    '/admin/passports/apply-official-colors',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { gradeId, track } = (req.body || {}) as {
        gradeId?: number;
        track?: 'general' | 'hemam' | 'all';
      };

      const officialColorSql = sql`CASE ${passports.order_index}
        WHEN 1 THEN '#B91C1C'
        WHEN 2 THEN '#0F5132'
        WHEN 3 THEN '#0369A1'
        WHEN 4 THEN '#94A3B8'
        WHEN 5 THEN '#D97706'
        ELSE ${passports.color}
      END`;

      const conditions = [];
      if (track === 'hemam') {
        conditions.push(eq(passports.track, 'hemam'));
      } else if (track === 'general') {
        conditions.push(eq(passports.track, 'general'));
        if (gradeId) conditions.push(eq(passports.grade_id, Number(gradeId)));
      } else if (gradeId) {
        conditions.push(eq(passports.grade_id, Number(gradeId)));
      }

      if (conditions.length > 0) {
        await db.update(passports).set({ color: officialColorSql }).where(and(...conditions));
      } else {
        await db.update(passports).set({ color: officialColorSql });
      }

      invalidateContentCache();
      triggerAutoExternalSync('passports_official_colors_applied');
      res.json({ ok: true });
    })
  );

  router.delete(
    '/admin/passports/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرف الجواز غير صالح.' });
      }

      const result = await db.transaction(async (tx) => {
        const [target] = await tx
          .select({
            id: passports.id,
            title: passports.title,
            grade_id: passports.grade_id,
            track: passports.track,
          })
          .from(passports)
          .where(eq(passports.id, id))
          .limit(1);

        if (!target) {
          return null;
        }

        const [storyCountRow] = await tx
          .select({ c: sql<number>`count(*)::int` })
          .from(stories)
          .where(eq(stories.passport_id, id));

        await tx.delete(passports).where(eq(passports.id, id));

        const siblings = await tx
          .select({ id: passports.id })
          .from(passports)
          .where(
            target.track === 'hemam'
              ? eq(passports.track, 'hemam')
              : and(eq(passports.grade_id, target.grade_id), eq(passports.track, 'general'))
          )
          .orderBy(asc(passports.order_index), asc(passports.id));

        for (let i = 0; i < siblings.length; i++) {
          await tx
            .update(passports)
            .set({ order_index: i + 1 })
            .where(eq(passports.id, siblings[i].id));
        }

        return {
          deletedId: id,
          title: target.title,
          deletedStories: storyCountRow?.c || 0,
        };
      });

      if (!result) {
        return res.status(404).json({ error: 'الجواز غير موجود.' });
      }

      invalidateContentCache();
      triggerAutoExternalSync('passport_deleted');
      res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/passports/reorder',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { passportId, direction, orderedIds } = (req.body || {}) as {
        passportId?: number;
        direction?: 'up' | 'down';
        orderedIds?: number[];
      };

      if (Array.isArray(orderedIds) && orderedIds.length > 0) {
        const cleanIds = orderedIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
        if (cleanIds.length === 0) {
          return res.status(400).json({ error: 'قائمة الجوازات للترتيب غير صالحة.' });
        }
        await db.transaction(async (tx) => {
          for (let i = 0; i < cleanIds.length; i++) {
            await tx
              .update(passports)
              .set({ order_index: i + 1 })
              .where(eq(passports.id, cleanIds[i]));
          }
        });
        invalidateContentCache();
        triggerAutoExternalSync('passports_reordered');
        return res.json({ ok: true });
      }

      const targetId = Number(passportId || 0);
      if (!targetId || (direction !== 'up' && direction !== 'down')) {
        return res.status(400).json({ error: 'يرجى تحديد الجواز واتجاه الترتيب.' });
      }

      const [target] = await db.select().from(passports).where(eq(passports.id, targetId)).limit(1);
      if (!target) {
        return res.status(404).json({ error: 'الجواز غير موجود.' });
      }

      const siblings = await db
        .select({ id: passports.id, order_index: passports.order_index })
        .from(passports)
        .where(
          target.track === 'hemam'
            ? eq(passports.track, 'hemam')
            : and(eq(passports.grade_id, target.grade_id), eq(passports.track, 'general'))
        )
        .orderBy(asc(passports.order_index), asc(passports.id));

      const idx = siblings.findIndex((p) => p.id === target.id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) {
        return res.json({ ok: true, unchanged: true });
      }

      const reordered = [...siblings];
      const temp = reordered[idx];
      reordered[idx] = reordered[swapIdx];
      reordered[swapIdx] = temp;

      await db.transaction(async (tx) => {
        for (let i = 0; i < reordered.length; i++) {
          await tx
            .update(passports)
            .set({ order_index: i + 1 })
            .where(eq(passports.id, reordered[i].id));
        }
      });

      invalidateContentCache();
      triggerAutoExternalSync('passports_reordered');
      res.json({ ok: true });
    })
  );

  // Copy or Move Passports (with their stories & questions) across Grades and Hemam track
  router.post(
    '/admin/passports/transfer-grade',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const b = req.body as {
        action?: 'copy' | 'move';
        sourceGradeId?: number;
        sourceTrack?: 'general' | 'hemam';
        targetGradeId?: number;
        targetGradeIds?: number[];
        targetHemam?: boolean;
        passportIds?: number[];
        includeStories?: boolean;
        replaceTarget?: boolean;
      };

      const action = b.action === 'move' ? 'move' : 'copy';
      const sourceTrack = b.sourceTrack === 'hemam' ? 'hemam' : 'general';
      const sourceGradeId = Number(b.sourceGradeId || 0);
      const rawTargets =
        Array.isArray(b.targetGradeIds) && b.targetGradeIds.length > 0
          ? b.targetGradeIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
          : b.targetGradeId
          ? [Number(b.targetGradeId)]
          : [];
      const uniqueGradeTargets = Array.from(new Set(rawTargets));
      const targetHemam = Boolean(b.targetHemam);
      const includeStories = b.includeStories !== false;
      const replaceTarget = Boolean(b.replaceTarget);
      const requestedIds = Array.isArray(b.passportIds)
        ? b.passportIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
        : [];

      const allGrades = await db.select().from(grades).orderBy(asc(grades.level_order));
      const fallbackHemamGradeId = sourceGradeId || allGrades[0]?.id || 1;

      const sourcePassports =
        requestedIds.length > 0
          ? await db
              .select()
              .from(passports)
              .where(inArray(passports.id, requestedIds))
              .orderBy(asc(passports.order_index), asc(passports.id))
          : sourceTrack === 'hemam'
          ? await db
              .select()
              .from(passports)
              .where(eq(passports.track, 'hemam'))
              .orderBy(asc(passports.order_index), asc(passports.id))
          : sourceGradeId
          ? await db
              .select()
              .from(passports)
              .where(and(eq(passports.grade_id, sourceGradeId), eq(passports.track, 'general')))
              .orderBy(asc(passports.order_index), asc(passports.id))
          : [];

      if (sourcePassports.length === 0) {
        return res.status(400).json({ error: 'لا توجد جوازات في المصدر المحدد لنقلها أو نسخها.' });
      }

      const effectiveSourceIsHemam =
        sourceTrack === 'hemam' || sourcePassports.every((p) => p.track === 'hemam');

      const targets: Array<{ gradeId: number; track: 'general' | 'hemam' }> = [];
      for (const gId of uniqueGradeTargets) {
        const exists = allGrades.some((g) => g.id === gId);
        if (!exists) {
          return res.status(404).json({ error: 'أحد الصفوف الهدف غير موجود.' });
        }
        // Skip only if copying/moving all general passports from the same grade back onto the exact same grade
        if (!effectiveSourceIsHemam && gId === sourceGradeId && (action === 'move' || requestedIds.length === 0)) {
          continue;
        }
        targets.push({ gradeId: gId, track: 'general' });
      }

      if (targetHemam) {
        if (!(action === 'move' && effectiveSourceIsHemam)) {
          targets.push({ gradeId: fallbackHemamGradeId, track: 'hemam' });
        }
      }

      if (targets.length === 0) {
        return res.status(400).json({
          error: 'يرجى اختيار وجهة واحدة على الأقل (صف دراسي أو ركن الدعم الأكاديمي وأصحاب الهمم) مختلفة عن المصدر.',
        });
      }
      if (action === 'move' && targets.length > 1) {
        return res.status(400).json({
          error: 'عملية النقل تتم إلى وجهة واحدة فقط؛ للنشر في أكثر من صف أو مسار استخدم النسخ.',
        });
      }

      const summary = await db.transaction(async (tx) => {
        let transferredPassports = 0;
        let transferredStories = 0;
        let transferredQuestions = 0;

        if (action === 'move') {
          const singleTarget = targets[0];
          const movedIds = sourcePassports.map((p) => p.id);

          if (replaceTarget) {
            const targetScopeCond =
              singleTarget.track === 'hemam'
                ? eq(passports.track, 'hemam')
                : and(eq(passports.grade_id, singleTarget.gradeId), eq(passports.track, 'general'));
            const existingTargetIds = (
              await tx.select({ id: passports.id }).from(passports).where(targetScopeCond)
            )
              .map((x) => x.id)
              .filter((id) => !movedIds.includes(id));
            if (existingTargetIds.length > 0) {
              await tx.delete(passports).where(inArray(passports.id, existingTargetIds));
            }
          }

          const existingTargetPassports = await tx
            .select({ id: passports.id, order_index: passports.order_index })
            .from(passports)
            .where(
              singleTarget.track === 'hemam'
                ? eq(passports.track, 'hemam')
                : and(eq(passports.grade_id, singleTarget.gradeId), eq(passports.track, 'general'))
            );
          let maxOrder = existingTargetPassports
            .filter((p) => !movedIds.includes(p.id))
            .reduce((max, p) => Math.max(max, Number(p.order_index || 0)), 0);

          for (const p of sourcePassports) {
            const nextOrder = existingTargetPassports.length > 0 ? ++maxOrder : p.order_index;
            await tx
              .update(passports)
              .set({
                grade_id: singleTarget.gradeId,
                track: singleTarget.track,
                order_index: nextOrder,
              })
              .where(eq(passports.id, p.id));
            transferredPassports += 1;
          }

          const updatedStories = await tx
            .update(stories)
            .set({ grade_id: singleTarget.gradeId })
            .where(inArray(stories.passport_id, movedIds))
            .returning({ id: stories.id });
          transferredStories = updatedStories.length;
        } else {
          const srcPassportIds = sourcePassports.map((p) => p.id);
          const allSrcStories = includeStories
            ? await tx
                .select()
                .from(stories)
                .where(inArray(stories.passport_id, srcPassportIds))
                .orderBy(asc(stories.slot_number), asc(stories.id))
            : [];
          const allSrcStoryIds = allSrcStories.map((s) => s.id);
          const allSrcQuestions =
            includeStories && allSrcStoryIds.length > 0
              ? await tx
                  .select()
                  .from(questions)
                  .where(inArray(questions.story_id, allSrcStoryIds))
                  .orderBy(asc(questions.order_index), asc(questions.id))
              : [];

          const storiesByPassport = new Map<number, typeof allSrcStories>();
          for (const s of allSrcStories) {
            const arr = storiesByPassport.get(s.passport_id) || [];
            arr.push(s);
            storiesByPassport.set(s.passport_id, arr);
          }

          const questionsByStory = new Map<number, typeof allSrcQuestions>();
          for (const q of allSrcQuestions) {
            const arr = questionsByStory.get(q.story_id) || [];
            arr.push(q);
            questionsByStory.set(q.story_id, arr);
          }

          for (const tgt of targets) {
            const targetScopeCond =
              tgt.track === 'hemam'
                ? eq(passports.track, 'hemam')
                : and(eq(passports.grade_id, tgt.gradeId), eq(passports.track, 'general'));

            if (replaceTarget) {
              if (requestedIds.length === 0) {
                await tx.delete(passports).where(targetScopeCond);
              } else {
                const ordersToReplace = sourcePassports.map((p) => p.order_index);
                await tx
                  .delete(passports)
                  .where(and(targetScopeCond, inArray(passports.order_index, ordersToReplace)));
              }
            }

            const existingTargetPassports = await tx
              .select({ order_index: passports.order_index })
              .from(passports)
              .where(targetScopeCond);

            let maxOrder = existingTargetPassports.reduce(
              (max, p) => Math.max(max, Number(p.order_index || 0)),
              0
            );

            for (const p of sourcePassports) {
              const nextOrder =
                existingTargetPassports.length > 0 && !replaceTarget ? ++maxOrder : p.order_index;
              const [createdPassport] = await tx
                .insert(passports)
                .values({
                  grade_id: tgt.gradeId,
                  title: p.title,
                  badge_label: p.badge_label || '',
                  color: p.color,
                  icon: p.icon,
                  description: p.description,
                  difficulty: p.difficulty,
                  target_skills: p.target_skills,
                  order_index: nextOrder,
                  is_open: p.is_open,
                  is_hidden: p.is_hidden,
                  unlock_condition_min_stories: p.unlock_condition_min_stories,
                  reward_title: p.reward_title,
                  summary_scaffolding_level: p.summary_scaffolding_level,
                  summary_hints: p.summary_hints,
                  track: tgt.track,
                })
                .returning({ id: passports.id });
              transferredPassports += 1;

              if (includeStories) {
                const pStories = storiesByPassport.get(p.id) || [];
                for (const st of pStories) {
                  const [createdStory] = await tx
                    .insert(stories)
                    .values({
                      grade_id: tgt.gradeId,
                      passport_id: createdPassport.id,
                      slot_number: st.slot_number,
                      title: st.title,
                      author: st.author,
                      genre: st.genre,
                      difficulty: st.difficulty,
                      summary_brief: st.summary_brief,
                      cover_image: st.cover_image,
                      target_skills: st.target_skills,
                      estimated_minutes: st.estimated_minutes,
                      paragraphs: st.paragraphs,
                      key_vocab: st.key_vocab,
                      story_mode: st.story_mode,
                      pdf_url: st.pdf_url || '',
                      interactive_url: st.interactive_url || '',
                      interactive_nodes: st.interactive_nodes,
                      status: st.status,
                      reading_requirement: st.reading_requirement,
                    })
                    .returning({ id: stories.id });
                  transferredStories += 1;

                  const sQuestions = questionsByStory.get(st.id) || [];
                  if (sQuestions.length > 0) {
                    await tx.insert(questions).values(
                      sQuestions.map((q) => ({
                        story_id: createdStory.id,
                        order_index: q.order_index,
                        question_type: q.question_type,
                        prompt: q.prompt,
                        options: q.options,
                        correct_answer: q.correct_answer,
                        model_answer: q.model_answer,
                        feedback_explanation: q.feedback_explanation,
                        feedback_focus: q.feedback_focus,
                        skill_tag: q.skill_tag,
                        difficulty: q.difficulty,
                        is_active: q.is_active,
                      }))
                    );
                    transferredQuestions += sQuestions.length;
                  }
                }
              }
            }
          }
        }

        return { transferredPassports, transferredStories, transferredQuestions };
      });

      invalidateContentCache();
      triggerAutoExternalSync(`passports_${action}_grade`);
      res.json({ ok: true, action, ...summary });
    })
  );

  // Stories CRUD (also accessible to teacher if can_edit_content = true)
  const requireContentEditor = asyncHandler(async (req, res, next) => {
    const found = await getSessionFromHeader(req);
    if (!found) return res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
    if (found.user.role === 'admin' || (found.user.role === 'teacher' && found.user.canEditContent)) {
      req.sessionUser = found.user;
      return next();
    }
    return res.status(403).json({ error: 'ليست لديك صلاحية تعديل المحتوى.' });
  });

  const sanitizeStoryMediaUrl = (raw: unknown): string => {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (val.startsWith('/api/uploads/')) return val;
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return '';
    }
    return '';
  };

  router.post(
    '/admin/upload-pdf',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const { dataUrl } = req.body as { dataUrl?: string };
      if (!dataUrl || typeof dataUrl !== 'string') {
        return res.status(400).json({ error: 'يرجى اختيار ملف PDF صالح.' });
      }
      const match = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        return res.status(400).json({ error: 'يرجى رفع ملف بصيغة PDF فقط.' });
      }
      const buf = Buffer.from(match[1], 'base64');
      if (buf.length > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'حجم ملف PDF يتجاوز الحد الأقصى (15 ميجابايت).' });
      }
      if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return res.status(400).json({ error: 'الملف المرفوع ليس ملف PDF صحيحًا.' });
      }
      const filename = `pdf_${crypto.randomUUID().replace(/-/g, '')}.pdf`;
      await db.insert(uploadedFiles).values({
        filename,
        mime_type: 'application/pdf',
        data_base64: match[1],
      });
      res.json({ url: `/api/uploads/${filename}` });
    })
  );

  router.post(
    '/admin/stories',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const b = req.body as Record<string, unknown>;
      const storyMode = String(b.story_mode || 'traditional');
      const pdfUrl = sanitizeStoryMediaUrl(b.pdf_url);
      const interactiveUrl = sanitizeStoryMediaUrl(b.interactive_url);
      if (storyMode === 'pdf' && !pdfUrl) {
        return res.status(400).json({ error: 'يرجى رفع ملف PDF أو إدخال رابط PDF صالح.' });
      }
      if (storyMode === 'interactive_link' && !interactiveUrl) {
        return res.status(400).json({ error: 'يرجى إدخال رابط القصة التفاعلية (يبدأ بـ https://).' });
      }
      const targetPassportId = Number(b.passport_id);
      const [targetPassport] = await db
        .select({ id: passports.id, grade_id: passports.grade_id, track: passports.track })
        .from(passports)
        .where(eq(passports.id, targetPassportId))
        .limit(1);
      if (!targetPassport) {
        return res.status(404).json({ error: 'الجواز المحدد غير موجود.' });
      }
      const resolvedGradeId =
        targetPassport.track === 'general' ? targetPassport.grade_id : Number(b.grade_id || targetPassport.grade_id);

      const [created] = await db
        .insert(stories)
        .values({
          grade_id: resolvedGradeId,
          passport_id: targetPassport.id,
          slot_number: Number(b.slot_number || 1),
          title: String(b.title || 'قصة جديدة'),
          author: String(b.author || ''),
          genre: String(b.genre || 'قصة تربوية'),
          difficulty: String(b.difficulty || 'مبتدئ'),
          summary_brief: String(b.summary_brief || ''),
          cover_image: String(b.cover_image || ''),
          target_skills: JSON.stringify(b.target_skills || []),
          estimated_minutes: Number(b.estimated_minutes || 5),
          paragraphs: JSON.stringify(b.paragraphs || []),
          key_vocab: JSON.stringify(b.key_vocab || []),
          story_mode: storyMode,
          pdf_url: pdfUrl,
          interactive_url: interactiveUrl,
          interactive_nodes: JSON.stringify(b.interactive_nodes || []),
          status: String(b.status || 'draft'),
        })
        .returning({ id: stories.id });
      invalidateContentCache();
      triggerAutoExternalSync('story_created');
      res.json({ id: created.id });
    })
  );

  router.put(
    '/admin/stories/:id',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const b = req.body as Record<string, unknown>;
      const storyMode = String(b.story_mode || 'traditional');
      const pdfUrl = sanitizeStoryMediaUrl(b.pdf_url);
      const interactiveUrl = sanitizeStoryMediaUrl(b.interactive_url);
      if (storyMode === 'pdf' && !pdfUrl) {
        return res.status(400).json({ error: 'يرجى رفع ملف PDF أو إدخال رابط PDF صالح.' });
      }
      if (storyMode === 'interactive_link' && !interactiveUrl) {
        return res.status(400).json({ error: 'يرجى إدخال رابط القصة التفاعلية (يبدأ بـ https://).' });
      }
      const targetPassportId = Number(b.passport_id);
      const [targetPassport] = await db
        .select({ id: passports.id, grade_id: passports.grade_id, track: passports.track })
        .from(passports)
        .where(eq(passports.id, targetPassportId))
        .limit(1);
      if (!targetPassport) {
        return res.status(404).json({ error: 'الجواز المحدد غير موجود.' });
      }
      const resolvedGradeId =
        targetPassport.track === 'general' ? targetPassport.grade_id : Number(b.grade_id || targetPassport.grade_id);

      await db
        .update(stories)
        .set({
          grade_id: resolvedGradeId,
          passport_id: targetPassport.id,
          slot_number: Number(b.slot_number || 1),
          title: String(b.title || ''),
          author: String(b.author || ''),
          genre: String(b.genre || 'قصة تربوية'),
          difficulty: String(b.difficulty || 'مبتدئ'),
          summary_brief: String(b.summary_brief || ''),
          cover_image: String(b.cover_image || ''),
          target_skills: JSON.stringify(b.target_skills || []),
          estimated_minutes: Number(b.estimated_minutes || 5),
          paragraphs: JSON.stringify(b.paragraphs || []),
          key_vocab: JSON.stringify(b.key_vocab || []),
          story_mode: storyMode,
          pdf_url: pdfUrl,
          interactive_url: interactiveUrl,
          interactive_nodes: JSON.stringify(b.interactive_nodes || []),
          status: String(b.status || 'draft'),
        })
        .where(eq(stories.id, id));
      invalidateContentCache();
      triggerAutoExternalSync('story_updated');
      res.json({ ok: true });
    })
  );

  router.post(
    '/admin/stories/:id/duplicate',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const [src] = await db.select().from(stories).where(eq(stories.id, id)).limit(1);
      if (!src) return res.status(404).json({ error: 'القصة غير موجودة.' });

      const [created] = await db
        .insert(stories)
        .values({
          grade_id: src.grade_id,
          passport_id: src.passport_id,
          slot_number: src.slot_number + 1,
          title: `${src.title} (نسخة)`,
          author: src.author,
          genre: src.genre,
          difficulty: src.difficulty,
          summary_brief: src.summary_brief,
          cover_image: src.cover_image,
          target_skills: src.target_skills,
          estimated_minutes: src.estimated_minutes,
          paragraphs: src.paragraphs,
          key_vocab: src.key_vocab,
          story_mode: src.story_mode,
          pdf_url: src.pdf_url || '',
          interactive_url: src.interactive_url || '',
          interactive_nodes: src.interactive_nodes,
          status: 'draft',
        })
        .returning({ id: stories.id });

      const qs = await db.select().from(questions).where(eq(questions.story_id, id));
      if (qs.length > 0) {
        await db.insert(questions).values(
          qs.map((q) => ({
            story_id: created.id,
            order_index: q.order_index,
            question_type: q.question_type,
            prompt: q.prompt,
            options: q.options,
            correct_answer: q.correct_answer,
            model_answer: q.model_answer,
            feedback_explanation: q.feedback_explanation,
            feedback_focus: q.feedback_focus,
            skill_tag: q.skill_tag,
            difficulty: q.difficulty,
            is_active: q.is_active,
          }))
        );
      }

      invalidateContentCache();
      triggerAutoExternalSync('story_duplicated');
      res.json({ id: created.id });
    })
  );

  router.delete(
    '/admin/stories/:id',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      await db.delete(stories).where(eq(stories.id, Number(req.params.id)));
      invalidateContentCache();
      triggerAutoExternalSync('story_deleted');
      res.json({ ok: true });
    })
  );

  // Bulk Copy, Move, or Delete Stories (single or batch across passports and grades)
  router.post(
    '/admin/stories/bulk-action',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const b = req.body as {
        action?: 'copy' | 'move' | 'delete';
        storyIds?: number[];
        targetPassportId?: number;
        keepStatus?: boolean;
      };

      const action = b.action;
      const storyIds = Array.isArray(b.storyIds)
        ? Array.from(new Set(b.storyIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)))
        : [];

      if (!action || !['copy', 'move', 'delete'].includes(action)) {
        return res.status(400).json({ error: 'يرجى تحديد نوع العملية المطلوبة (نسخ، نقل، أو حذف).' });
      }
      if (storyIds.length === 0) {
        return res.status(400).json({ error: 'يرجى تحديد قصة واحدة على الأقل.' });
      }

      if (action === 'delete') {
        const deleted = await db
          .delete(stories)
          .where(inArray(stories.id, storyIds))
          .returning({ id: stories.id });
        invalidateContentCache();
        triggerAutoExternalSync('stories_bulk_delete');
        return res.json({ ok: true, action, affectedCount: deleted.length });
      }

      const targetPassportId = Number(b.targetPassportId || 0);
      if (!targetPassportId) {
        return res.status(400).json({ error: 'يرجى اختيار الجواز الهدف لنقل أو نسخ القصص إليه.' });
      }

      const [targetPassport] = await db
        .select()
        .from(passports)
        .where(eq(passports.id, targetPassportId))
        .limit(1);

      if (!targetPassport) {
        return res.status(404).json({ error: 'الجواز الهدف غير موجود.' });
      }

      const keepStatus = b.keepStatus !== false;

      const result = await db.transaction(async (tx) => {
        const srcStories = await tx
          .select()
          .from(stories)
          .where(inArray(stories.id, storyIds))
          .orderBy(asc(stories.slot_number), asc(stories.id));

        if (srcStories.length === 0) {
          return { affectedCount: 0, copiedQuestions: 0 };
        }

        const existingTargetStories = await tx
          .select({ id: stories.id, slot_number: stories.slot_number })
          .from(stories)
          .where(eq(stories.passport_id, targetPassport.id));

        const usedSlots = new Set(existingTargetStories.map((s) => s.slot_number));
        let maxSlot = existingTargetStories.reduce((m, s) => Math.max(m, s.slot_number), 0);

        const allocateSlot = (preferred: number): number => {
          if (!usedSlots.has(preferred)) {
            usedSlots.add(preferred);
            maxSlot = Math.max(maxSlot, preferred);
            return preferred;
          }
          maxSlot += 1;
          usedSlots.add(maxSlot);
          return maxSlot;
        };

        let affectedCount = 0;
        let copiedQuestions = 0;

        if (action === 'move') {
          for (const st of srcStories) {
            const nextSlot =
              st.passport_id === targetPassport.id ? st.slot_number : allocateSlot(st.slot_number);
            await tx
              .update(stories)
              .set({
                grade_id: targetPassport.grade_id,
                passport_id: targetPassport.id,
                slot_number: nextSlot,
              })
              .where(eq(stories.id, st.id));
            affectedCount += 1;
          }
        } else {
          const allQs = await tx
            .select()
            .from(questions)
            .where(inArray(questions.story_id, storyIds))
            .orderBy(asc(questions.order_index), asc(questions.id));

          const qByStory = new Map<number, typeof allQs>();
          for (const q of allQs) {
            const arr = qByStory.get(q.story_id) || [];
            arr.push(q);
            qByStory.set(q.story_id, arr);
          }

          for (const st of srcStories) {
            const nextSlot = allocateSlot(st.slot_number);
            const isSamePassport = st.passport_id === targetPassport.id;
            const [created] = await tx
              .insert(stories)
              .values({
                grade_id: targetPassport.grade_id,
                passport_id: targetPassport.id,
                slot_number: nextSlot,
                title: isSamePassport ? `${st.title} (نسخة)` : st.title,
                author: st.author,
                genre: st.genre,
                difficulty: st.difficulty,
                summary_brief: st.summary_brief,
                cover_image: st.cover_image,
                target_skills: st.target_skills,
                estimated_minutes: st.estimated_minutes,
                paragraphs: st.paragraphs,
                key_vocab: st.key_vocab,
                story_mode: st.story_mode,
                pdf_url: st.pdf_url || '',
                interactive_url: st.interactive_url || '',
                interactive_nodes: st.interactive_nodes,
                status: keepStatus ? (isSamePassport ? 'draft' : st.status) : 'draft',
                reading_requirement: st.reading_requirement,
              })
              .returning({ id: stories.id });

            const sQs = qByStory.get(st.id) || [];
            if (sQs.length > 0) {
              await tx.insert(questions).values(
                sQs.map((q) => ({
                  story_id: created.id,
                  order_index: q.order_index,
                  question_type: q.question_type,
                  prompt: q.prompt,
                  options: q.options,
                  correct_answer: q.correct_answer,
                  model_answer: q.model_answer,
                  feedback_explanation: q.feedback_explanation,
                  feedback_focus: q.feedback_focus,
                  skill_tag: q.skill_tag,
                  difficulty: q.difficulty,
                  is_active: q.is_active,
                }))
              );
              copiedQuestions += sQs.length;
            }
            affectedCount += 1;
          }
        }

        return { affectedCount, copiedQuestions };
      });

      invalidateContentCache();
      triggerAutoExternalSync(`stories_bulk_${action}`);
      res.json({ ok: true, action, ...result });
    })
  );

  // Questions CRUD
  router.get(
    '/admin/stories/:storyId/questions',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const storyId = Number(req.params.storyId);
      const rows = await db
        .select()
        .from(questions)
        .where(eq(questions.story_id, storyId))
        .orderBy(asc(questions.order_index));
      res.json({
        questions: rows.map((q) => ({
          ...q,
          options: parseJsonSafe(q.options, []),
          is_active: Boolean(q.is_active),
        })),
      });
    })
  );

  router.post(
    '/admin/questions',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const b = req.body as Record<string, unknown>;
      const [created] = await db
        .insert(questions)
        .values({
          story_id: Number(b.story_id),
          order_index: Number(b.order_index || 1),
          question_type: String(b.question_type || 'mcq'),
          prompt: String(b.prompt || ''),
          options: JSON.stringify(b.options || []),
          correct_answer: String(b.correct_answer || ''),
          model_answer: String(b.model_answer || ''),
          feedback_explanation: String(b.feedback_explanation || ''),
          feedback_focus: String(b.feedback_focus || ''),
          skill_tag: String(b.skill_tag || 'الفهم القرائي'),
          difficulty: String(b.difficulty || 'مبتدئ'),
          is_active: b.is_active !== false ? 1 : 0,
        })
        .returning({ id: questions.id });
      invalidateContentCache();
      triggerAutoExternalSync('question_created');
      res.json({ id: created.id });
    })
  );

  router.put(
    '/admin/questions/:id',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const b = req.body as Record<string, unknown>;
      await db
        .update(questions)
        .set({
          story_id: Number(b.story_id),
          order_index: Number(b.order_index || 1),
          question_type: String(b.question_type || 'mcq'),
          prompt: String(b.prompt || ''),
          options: JSON.stringify(b.options || []),
          correct_answer: String(b.correct_answer || ''),
          model_answer: String(b.model_answer || ''),
          feedback_explanation: String(b.feedback_explanation || ''),
          feedback_focus: String(b.feedback_focus || ''),
          skill_tag: String(b.skill_tag || 'الفهم القرائي'),
          difficulty: String(b.difficulty || 'مبتدئ'),
          is_active: b.is_active !== false ? 1 : 0,
        })
        .where(eq(questions.id, id));
      invalidateContentCache();
      triggerAutoExternalSync('question_updated');
      res.json({ ok: true });
    })
  );

  router.delete(
    '/admin/questions/:id',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      await db.delete(questions).where(eq(questions.id, Number(req.params.id)));
      invalidateContentCache();
      triggerAutoExternalSync('question_deleted');
      res.json({ ok: true });
    })
  );

  function buildStandardQuestionsForStory(storyRow: {
    id: number;
    title: string;
    difficulty: string;
    key_vocab: string;
    track: string;
    level_order: number;
  }) {
    const title = (storyRow.title || 'هذه القصة').trim();
    const isHemam = storyRow.track === 'hemam';
    const isLower = !isHemam && (storyRow.level_order || 5) <= 4;
    const diffLabel = isHemam ? 'ميسّر' : storyRow.difficulty || (isLower ? 'مبتدئ' : 'متوسط');

    const rawVocab = parseJsonSafe<Array<{ word?: string; meaning?: string }>>(storyRow.key_vocab, [])
      .map((v) => ({
        word: String(v?.word || '').trim(),
        meaning: String(v?.meaning || '').trim(),
      }))
      .filter((v) => v.word.length > 0 && v.meaning.length > 0);

    const uniqueVocab: Array<{ word: string; meaning: string }> = [];
    const seenMeanings = new Set<string>();
    for (const v of rawVocab) {
      if (!seenMeanings.has(v.meaning)) {
        seenMeanings.add(v.meaning);
        uniqueVocab.push(v);
      }
    }

    const vocabQuestion =
      uniqueVocab.length >= 3
        ? (() => {
            const target = uniqueVocab[0];
            const d1 = uniqueVocab[1];
            const d2 = uniqueVocab[2];
            const rot = storyRow.id % 3;
            const opts =
              rot === 0
                ? [target.meaning, d1.meaning, d2.meaning]
                : rot === 1
                ? [d1.meaning, target.meaning, d2.meaning]
                : [d1.meaning, d2.meaning, target.meaning];
            return {
              story_id: storyRow.id,
              order_index: 4,
              question_type: 'context_meaning',
              prompt: `ما المعنى الأقرب لكلمة «${target.word}» الواردة في قصة «${title}»؟`,
              options: JSON.stringify(opts),
              correct_answer: target.meaning,
              model_answer: target.meaning,
              feedback_explanation: `أحسنت! تعني كلمة «${target.word}»: ${target.meaning}.`,
              feedback_focus: `مراجعة معنى كلمة «${target.word}» داخل سياق القصة.`,
              skill_tag: 'استنتاج المعاني من السياق',
              difficulty: diffLabel,
              is_active: 1,
            };
          })()
        : {
            story_id: storyRow.id,
            order_index: 4,
            question_type: 'discover_vocab',
            prompt: isHemam
              ? `اختر كلمة جديدة أعجبتك من قصة «${title}» واكتب معناها أو ضعها في جملة قصيرة.`
              : isLower
              ? `استخرج كلمة جديدة من قصة «${title}» واكتب معناها ثم وظّفها في جملة مفيدة.`
              : `اختر مفردةً لافتة من قصة «${title}»، واشرح معناها من السياق ثم وظّفها في جملة فصيحة من إنشائك.`,
            options: '[]',
            correct_answer: '',
            model_answer: 'ذكر الكلمة الجديدة وتوضيح معناها وتوظيفها في جملة سليمة واضحة.',
            feedback_explanation: 'أحسنت! إثراء رصيدك اللغوي بالمفردات وتوظيفها في جمل يزيد من جمال تعبيرك.',
            feedback_focus: 'استخراج مفردة من النص وربطها بجملة من إنشائك.',
            skill_tag: 'إثراء المفردات والتوظيف',
            difficulty: diffLabel,
            is_active: 1,
          };

    if (isHemam) {
      return [
        {
          story_id: storyRow.id,
          order_index: 1,
          question_type: 'main_idea',
          prompt: `ما الفكرة الرئيسة في قصة «${title}»؟ عبّر عنها بجملة بسيطة واضحة.`,
          options: '[]',
          correct_answer: '',
          model_answer: `توضيح الموضوع الأساسي الذي تتحدث عنه قصة «${title}» بعبارة واضحة.`,
          feedback_explanation: 'ممتاز! تحديد الفكرة الرئيسة يساعدك على فهم رسالة القصة بسهولة.',
          feedback_focus: 'التفكير في موضوع القصة العام من البداية إلى النهاية.',
          skill_tag: 'تحديد الفكرة الرئيسة',
          difficulty: diffLabel,
          is_active: 1,
        },
        {
          story_id: storyRow.id,
          order_index: 2,
          question_type: 'analyze_character',
          prompt: `اذكر شخصيةً أعجبتك في قصة «${title}»، وما العمل الجميل الذي قامت به؟`,
          options: '[]',
          correct_answer: '',
          model_answer: 'تسمية إحدى شخصيات القصة وذكر موقف إيجابي أو عمل قامت به.',
          feedback_explanation: 'رائع! التعرّف على الشخصيات وأفعالها يقرّبك أكثر من أحداث القصة.',
          feedback_focus: 'تذكّر أبطال القصة وأبرز موقف لكل شخصية.',
          skill_tag: 'فهم الشخصيات',
          difficulty: diffLabel,
          is_active: 1,
        },
        {
          story_id: storyRow.id,
          order_index: 3,
          question_type: 'value_learned',
          prompt: `ما الدرس الجميل أو القيمة التي تعلّمتها من قصة «${title}»؟`,
          options: '[]',
          correct_answer: '',
          model_answer: 'ذكر قيمة إيجابية مستفادة من القصة مثل التعاون أو الصدق أو المثابرة.',
          feedback_explanation: 'أحسنت! القراءة تزرع فينا القيم الجميلة التي نطبّقها في حياتنا.',
          feedback_focus: 'استخلاص الرسالة التربوية أو السلوك الإيجابي من القصة.',
          skill_tag: 'استخلاص القيم',
          difficulty: diffLabel,
          is_active: 1,
        },
        vocabQuestion,
        {
          story_id: storyRow.id,
          order_index: 5,
          question_type: 'opinion',
          prompt: `هل أعجبتك نهاية قصة «${title}»؟ اذكر السبب بكلماتك الجميلة.`,
          options: '[]',
          correct_answer: '',
          model_answer: 'إبداء الرأي في نهاية القصة مع ذكر سبب بسيط وواضح.',
          feedback_explanation: 'شكرًا لمشاركة رأيك! تعبيرك الشخصي عن القصة دليل على فهمك واستمتاعك بالقراءة.',
          feedback_focus: 'تبرير الرأي الشخصي بذكر سبب واضح من القصة.',
          skill_tag: 'إبداء الرأي والتعبير',
          difficulty: diffLabel,
          is_active: 1,
        },
      ];
    }

    if (isLower) {
      return [
        {
          story_id: storyRow.id,
          order_index: 1,
          question_type: 'main_idea',
          prompt: `عمّن تتحدث قصة «${title}»؟ وما الفكرة الرئيسة التي تدور حولها؟`,
          options: '[]',
          correct_answer: '',
          model_answer: `توضيح الفكرة الأساسية والشخصيات الرئيسة في قصة «${title}» بجملة مترابطة.`,
          feedback_explanation: 'إجابة جميلة! فهم الفكرة الرئيسة هو الخطوة الأولى لقراءة واعية.',
          feedback_focus: 'تلخيص محور القصة في جملة واحدة واضحة.',
          skill_tag: 'تحديد الفكرة الرئيسة',
          difficulty: diffLabel,
          is_active: 1,
        },
        {
          story_id: storyRow.id,
          order_index: 2,
          question_type: 'analyze_event',
          prompt: `اذكر حدثًا مهمًا وقع في قصة «${title}»، وكيف تصرّف أبطالها تجاهه؟`,
          options: '[]',
          correct_answer: '',
          model_answer: 'وصف موقف محوري من أحداث القصة وبيان رد فعل الشخصيات.',
          feedback_explanation: 'أحسنت! تتبّع الأحداث وتصرّفات الشخصيات ينمّي قدرتك على التحليل.',
          feedback_focus: 'الربط بين الحدث المهم وتصرّف الشخصيات.',
          skill_tag: 'تحليل الأحداث والشخصيات',
          difficulty: diffLabel,
          is_active: 1,
        },
        {
          story_id: storyRow.id,
          order_index: 3,
          question_type: 'cause_effect',
          prompt: `اذكر سببًا ونتيجةً لاحظتهما أثناء قراءتك لقصة «${title}».`,
          options: '[]',
          correct_answer: '',
          model_answer: 'ذكر موقف أو فعل (السبب) وما ترتب عليه من أحداث لاحقة (النتيجة).',
          feedback_explanation: 'رائع! إدراك علاقة السبب بالنتيجة يساعدك على فهم تسلسل الحكاية.',
          feedback_focus: 'طرح سؤال: لماذا حدث ذلك؟ وماذا نتج عنه؟',
          skill_tag: 'السبب والنتيجة',
          difficulty: diffLabel,
          is_active: 1,
        },
        vocabQuestion,
        {
          story_id: storyRow.id,
          order_index: 5,
          question_type: 'value_learned',
          prompt: `ما القيمة الإيجابية التي تعلّمتها من قصة «${title}»، وكيف تطبّقها في مدرستك أو بيتك؟`,
          options: '[]',
          correct_answer: '',
          model_answer: 'تحديد قيمة تربوية مستخلصة من القصة مع مثال واقعي لتطبيقها.',
          feedback_explanation: 'ممتاز! ربط القصة بحياتك اليومية يجعل القراءة أكثر فائدة ومتعة.',
          feedback_focus: 'ربط الدرس المستفاد بموقف عملي في حياتك.',
          skill_tag: 'القيم والربط بالحياة',
          difficulty: diffLabel,
          is_active: 1,
        },
      ];
    }

    return [
      {
        story_id: storyRow.id,
        order_index: 1,
        question_type: 'main_idea',
        prompt: `حدّد الفكرة الرئيسة والرسالة المحورية التي تسعى قصة «${title}» إلى إيصالها للقارئ.`,
        options: '[]',
        correct_answer: '',
        model_answer: `صياغة الفكرة المركزية والهدف التربوي أو الإنساني في قصة «${title}» بأسلوب القارئ.`,
        feedback_explanation: 'أحسنت! استخلاص الرسالة المحورية يدل على قراءة عميقة لما بين السطور.',
        feedback_focus: 'التمييز بين الأحداث الفرعية والرسالة الشاملة للقصة.',
        skill_tag: 'تحديد الفكرة الرئيسة',
        difficulty: diffLabel,
        is_active: 1,
      },
      {
        story_id: storyRow.id,
        order_index: 2,
        question_type: 'analyze_character',
        prompt: `حلّل إحدى الشخصيات المؤثرة في قصة «${title}»، مبيّنًا دوافعها وأثر قراراتها في مسار الأحداث.`,
        options: '[]',
        correct_answer: '',
        model_answer: 'تحليل سمات الشخصية ودوافع تصرفها ونتائج قراراتها داخل القصة.',
        feedback_explanation: 'تحليل موفق! ربط دوافع الشخصية بقراراتها يُعمّق فهمك للبناء السردي.',
        feedback_focus: 'تفسير سلوك الشخصية بالاستناد إلى مواقفها في النص.',
        skill_tag: 'تحليل الشخصيات',
        difficulty: diffLabel,
        is_active: 1,
      },
      {
        story_id: storyRow.id,
        order_index: 3,
        question_type: 'cause_effect',
        prompt: `اشرح علاقة سبب ونتيجة بارزة في قصة «${title}»، موضحًا كيف أسهمت في تطوّر الحبكة.`,
        options: '[]',
        correct_answer: '',
        model_answer: 'توضيح حدث سببي محدد والنتيجة المترتبة عليه وأثرهما في تصاعد القصة أو حلّها.',
        feedback_explanation: 'رائع! تتبّع العلاقات السببية يكشف الترابط المنطقي بين أجزاء القصة.',
        feedback_focus: 'بيان كيف قاد الموقف الأول إلى النتيجة النهائية.',
        skill_tag: 'تحديد السبب والنتيجة',
        difficulty: diffLabel,
        is_active: 1,
      },
      vocabQuestion,
      {
        story_id: storyRow.id,
        order_index: 5,
        question_type: 'critique',
        prompt: `أبدِ رأيك النقدي في أحد مواقف قصة «${title}» أو نهايتها مع التعليل، وكيف توظّف قيمتها في حياتك اليومية؟`,
        options: '[]',
        correct_answer: '',
        model_answer: 'تقديم رأي معلّل بدليل من القصة وربطه بموقف حياتي واقعي.',
        feedback_explanation: 'إبداع جميل! الجمع بين النقد المعلّل والربط بالحياة هو جوهر القراءة الناقدة.',
        feedback_focus: 'دعم الرأي بتعليل واضح ومثال واقعي.',
        skill_tag: 'النقد والربط بالحياة',
        difficulty: diffLabel,
        is_active: 1,
      },
    ];
  }

  router.post(
    '/admin/questions/auto-fill',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const b = (req.body || {}) as {
        scope?: 'all' | 'hemam' | 'grade' | 'passport' | 'story';
        gradeId?: number;
        passportId?: number;
        storyId?: number;
        mode?: 'empty_only' | 'replace_all';
      };

      const scope = b.scope || 'all';
      const mode = b.mode === 'replace_all' ? 'replace_all' : 'empty_only';

      const conditions = [];
      if (scope === 'hemam') {
        conditions.push(eq(passports.track, 'hemam'));
      } else if (scope === 'grade') {
        const gId = Number(b.gradeId || 0);
        if (!Number.isInteger(gId) || gId <= 0) {
          return res.status(400).json({ error: 'يرجى اختيار الصف الدراسي المطلوب.' });
        }
        conditions.push(and(eq(stories.grade_id, gId), eq(passports.track, 'general')));
      } else if (scope === 'passport') {
        const pId = Number(b.passportId || 0);
        if (!Number.isInteger(pId) || pId <= 0) {
          return res.status(400).json({ error: 'يرجى اختيار الجواز المطلوب.' });
        }
        conditions.push(eq(stories.passport_id, pId));
      } else if (scope === 'story') {
        const sId = Number(b.storyId || 0);
        if (!Number.isInteger(sId) || sId <= 0) {
          return res.status(400).json({ error: 'يرجى تحديد القصة المطلوبة.' });
        }
        conditions.push(eq(stories.id, sId));
      }

      const matchedStories = await db
        .select({
          id: stories.id,
          title: stories.title,
          difficulty: stories.difficulty,
          key_vocab: stories.key_vocab,
          track: passports.track,
          level_order: grades.level_order,
        })
        .from(stories)
        .innerJoin(passports, eq(passports.id, stories.passport_id))
        .innerJoin(grades, eq(grades.id, stories.grade_id))
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      if (matchedStories.length === 0) {
        return res.status(400).json({ error: 'لا توجد قصص مطابقة للنطاق المحدد.' });
      }

      const matchedIds = matchedStories.map((s) => s.id);
      const countRows = await db
        .select({ story_id: questions.story_id, c: sql<number>`count(*)::int` })
        .from(questions)
        .where(inArray(questions.story_id, matchedIds))
        .groupBy(questions.story_id);
      const countMap = new Map<number, number>(countRows.map((r) => [r.story_id, r.c]));

      const targetStories =
        mode === 'replace_all'
          ? matchedStories
          : matchedStories.filter((s) => (countMap.get(s.id) || 0) === 0);

      if (targetStories.length === 0) {
        return res.json({
          ok: true,
          storiesUpdated: 0,
          questionsCreated: 0,
          skippedStories: matchedStories.length,
        });
      }

      const targetIds = targetStories.map((s) => s.id);
      const toInsert = targetStories.flatMap((s) => buildStandardQuestionsForStory(s));

      await db.transaction(async (tx) => {
        if (mode === 'replace_all') {
          for (let i = 0; i < targetIds.length; i += 500) {
            await tx.delete(questions).where(inArray(questions.story_id, targetIds.slice(i, i + 500)));
          }
        }
        for (let i = 0; i < toInsert.length; i += 400) {
          await tx.insert(questions).values(toInsert.slice(i, i + 400));
        }
      });

      invalidateContentCache();
      triggerAutoExternalSync('questions_auto_filled');
      res.json({
        ok: true,
        storiesUpdated: targetStories.length,
        questionsCreated: toInsert.length,
        skippedStories: matchedStories.length - targetStories.length,
      });
    })
  );

  router.post(
    '/admin/questions/import',
    requireContentEditor,
    asyncHandler(async (req, res) => {
      const b = (req.body || {}) as {
        rows?: Array<{
          storyId?: number;
          gradeName?: string;
          passportTitle?: string;
          slotNumber?: number;
          storyTitle?: string;
          prompt?: string;
          questionType?: string;
          options?: string[];
          correctAnswer?: string;
          modelAnswer?: string;
          feedbackExplanation?: string;
          feedbackFocus?: string;
          skillTag?: string;
          difficulty?: string;
        }>;
        replaceExisting?: boolean;
      };

      const rawRows = Array.isArray(b.rows) ? b.rows : [];
      if (rawRows.length === 0) {
        return res.status(400).json({ error: 'لا توجد صفوف أسئلة صالحة للاستيراد.' });
      }
      if (rawRows.length > 5000) {
        return res.status(400).json({ error: 'الحد الأقصى للدفعة الواحدة هو ٥٠٠٠ سؤال؛ يرجى تقسيم الملف إلى دفعتين.' });
      }

      const replaceExisting = Boolean(b.replaceExisting);

      const normalizeText = (s: string) =>
        normalizeDigits(String(s || ''))
          .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();

      const QUESTION_TYPE_REVERSE: Record<string, string> = {
        'اختيار من متعدد': 'mcq',
        'سؤال مفتوح': 'open',
        'تحديد الفكرة الرئيسة': 'main_idea',
        'تحديد الفكرة الفرعية': 'sub_idea',
        'استنتاج معنى من السياق': 'context_meaning',
        'تفسير موقف': 'interpret_stance',
        'تحليل شخصية': 'analyze_character',
        'تحليل حدث': 'analyze_event',
        'تحديد السبب والنتيجة': 'cause_effect',
        'اختيار دليل من النص': 'text_evidence',
        'إبداء الرأي': 'opinion',
        'تبرير الرأي': 'justify_opinion',
        'نقد موقف أو فكرة': 'critique',
        'الربط بالحياة الواقعية': 'real_life_link',
        'مقارنة بين شخصيتين أو موقفين': 'compare',
        'ترتيب الأحداث': 'order_events',
        'توقع نهاية': 'predict_ending',
        'اقتراح نهاية مختلفة': 'propose_ending',
        'تحديد قيمة مستفادة': 'value_learned',
        'اكتشاف مفردة جديدة': 'discover_vocab',
        'توظيف المفردة في جملة': 'use_vocab_sentence',
        'التفكير الإبداعي': 'creative_thinking',
      };

      const allStories = await db
        .select({
          id: stories.id,
          title: stories.title,
          slot_number: stories.slot_number,
          difficulty: stories.difficulty,
          passport_id: stories.passport_id,
          passport_title: passports.title,
          passport_badge: passports.badge_label,
          passport_order: passports.order_index,
          track: passports.track,
          grade_id: stories.grade_id,
          grade_name: grades.name,
        })
        .from(stories)
        .innerJoin(passports, eq(passports.id, stories.passport_id))
        .innerJoin(grades, eq(grades.id, stories.grade_id));

      const storyById = new Map(allStories.map((s) => [s.id, s]));

      const resolveStory = (r: NonNullable<typeof b.rows>[number]) => {
        const directId = Number(r.storyId || 0);
        if (directId > 0 && storyById.has(directId)) {
          return storyById.get(directId)!;
        }

        const gNorm = normalizeText(r.gradeName || '');
        const pNorm = normalizeText(r.passportTitle || '');
        const stNorm = normalizeText(r.storyTitle || '');
        const slotNum = Number(r.slotNumber || 0);

        let candidates = allStories;
        if (gNorm) {
          const isHemamHint = gNorm.includes('همم') || gNorm.includes('دعم');
          candidates = candidates.filter((s) =>
            isHemamHint ? s.track === 'hemam' : normalizeText(s.grade_name) === gNorm
          );
        }
        if (pNorm && candidates.length > 0) {
          const pNumMatch = pNorm.match(/^(\d+)$/) || pNorm.match(/(?:الجواز|رقم)\s*(\d+)/);
          const pOrder = pNumMatch ? Number(pNumMatch[1]) : 0;
          candidates = candidates.filter(
            (s) =>
              normalizeText(s.passport_title) === pNorm ||
              normalizeText(s.passport_badge) === pNorm ||
              (pOrder > 0 && s.passport_order === pOrder)
          );
        }
        if (stNorm && candidates.length > 0) {
          const byTitle = candidates.filter((s) => normalizeText(s.title) === stNorm);
          if (byTitle.length > 0) return byTitle[0];
        }
        if (slotNum > 0 && candidates.length > 0) {
          const bySlot = candidates.filter((s) => s.slot_number === slotNum);
          if (bySlot.length > 0) return bySlot[0];
        }
        if (!gNorm && !pNorm && stNorm) {
          const globalTitleMatches = allStories.filter((s) => normalizeText(s.title) === stNorm);
          if (globalTitleMatches.length === 1) return globalTitleMatches[0];
        }
        return null;
      };

      const matchedByStory = new Map<
        number,
        Array<{
          prompt: string;
          questionType: string;
          options: string[];
          correctAnswer: string;
          modelAnswer: string;
          feedbackExplanation: string;
          feedbackFocus: string;
          skillTag: string;
          difficulty: string;
        }>
      >();
      let skippedRows = 0;

      for (const r of rawRows) {
        const prompt = String(r.prompt || '').trim();
        const story = resolveStory(r);
        if (!story || prompt.length < 3) {
          skippedRows += 1;
          continue;
        }
        const options = Array.isArray(r.options)
          ? r.options.map((o) => String(o || '').trim()).filter(Boolean)
          : [];
        let correctAnswer = String(r.correctAnswer || '').trim();
        if (options.length > 0) {
          const idxNum = Number(normalizeDigits(correctAnswer));
          if (!options.includes(correctAnswer) && Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= options.length) {
            correctAnswer = options[idxNum - 1];
          } else if (!options.includes(correctAnswer)) {
            const fuzzy = options.find((o) => normalizeText(o) === normalizeText(correctAnswer));
            correctAnswer = fuzzy || options[0];
          }
        }

        const rawType = String(r.questionType || '').trim();
        const mappedType =
          QUESTION_TYPE_REVERSE[rawType] ||
          (rawType && /^[a-z_]+$/.test(rawType) ? rawType : options.length > 0 ? 'mcq' : 'open');

        const arr = matchedByStory.get(story.id) || [];
        arr.push({
          prompt,
          questionType: mappedType,
          options,
          correctAnswer,
          modelAnswer: String(r.modelAnswer || '').trim(),
          feedbackExplanation: String(r.feedbackExplanation || '').trim(),
          feedbackFocus: String(r.feedbackFocus || '').trim(),
          skillTag: String(r.skillTag || '').trim() || 'الفهم القرائي',
          difficulty: String(r.difficulty || '').trim() || story.difficulty || 'متوسط',
        });
        matchedByStory.set(story.id, arr);
      }

      if (matchedByStory.size === 0) {
        return res.status(400).json({
          error: 'تعذر ربط أي صف بقصص المنصة. يرجى استخدام القالب المُنزَّل أو التأكد من معرف/اسم القصة.',
        });
      }

      const targetStoryIds = Array.from(matchedByStory.keys());
      const existingOrderRows = replaceExisting
        ? []
        : await db
            .select({
              story_id: questions.story_id,
              max_order: sql<number>`coalesce(max(${questions.order_index}), 0)::int`,
            })
            .from(questions)
            .where(inArray(questions.story_id, targetStoryIds))
            .groupBy(questions.story_id);
      const maxOrderMap = new Map<number, number>(existingOrderRows.map((r) => [r.story_id, r.max_order]));

      const toInsert: Array<typeof questions.$inferInsert> = [];
      for (const [sId, items] of matchedByStory.entries()) {
        let nextOrder = replaceExisting ? 1 : (maxOrderMap.get(sId) || 0) + 1;
        for (const item of items) {
          toInsert.push({
            story_id: sId,
            order_index: nextOrder++,
            question_type: item.questionType,
            prompt: item.prompt,
            options: JSON.stringify(item.options),
            correct_answer: item.correctAnswer,
            model_answer: item.modelAnswer,
            feedback_explanation: item.feedbackExplanation,
            feedback_focus: item.feedbackFocus,
            skill_tag: item.skillTag,
            difficulty: item.difficulty,
            is_active: 1,
          });
        }
      }

      await db.transaction(async (tx) => {
        if (replaceExisting) {
          for (let i = 0; i < targetStoryIds.length; i += 500) {
            await tx.delete(questions).where(inArray(questions.story_id, targetStoryIds.slice(i, i + 500)));
          }
        }
        for (let i = 0; i < toInsert.length; i += 400) {
          await tx.insert(questions).values(toInsert.slice(i, i + 400));
        }
      });

      invalidateContentCache();
      triggerAutoExternalSync('questions_imported');
      res.json({
        ok: true,
        importedCount: toInsert.length,
        affectedStories: targetStoryIds.length,
        skippedRows,
      });
    })
  );

  // Students Management
  router.post(
    '/admin/students',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { fullName, gradeId, section, pin, studentNumber, schoolName, schoolPhone, parentPhone, isExternal, track, isParticipant } = req.body as {
        fullName?: string;
        gradeId?: number;
        section?: string;
        pin?: string;
        studentNumber?: string;
        schoolName?: string;
        schoolPhone?: string;
        parentPhone?: string;
        isExternal?: boolean;
        track?: string;
        isParticipant?: boolean;
      };
      const cleanName = (fullName || '').trim().replace(/\s+/g, ' ');
      const cleanSection = (section || '').trim() || '1';
      const cleanNumber = normalizeStudentNumber(studentNumber || '');
      const cleanPin = normalizePinInput(pin || '');
      const externalFlag = Boolean(isExternal);
      const cleanTrack = track === 'hemam' ? 'hemam' : 'general';
      const settings = await getSettings();
      const resolvedSchool = externalFlag
        ? (schoolName || '').trim() || 'مدرسة أخرى'
        : (schoolName || '').trim() || settings.school_name || 'مدرسة الصدارة';
      const cleanSchoolPhone = normalizePhoneInput(schoolPhone || '');
      const cleanParentPhone = normalizePhoneInput(parentPhone || '');

      if (!cleanName || !gradeId) {
        return res.status(400).json({ error: 'يرجى إدخال اسم الطالب والصف الدراسي.' });
      }
      if (externalFlag && (!isValidPhone(cleanSchoolPhone) || !isValidPhone(cleanParentPhone))) {
        return res.status(400).json({ error: 'لطلبة المدارس الأخرى، يرجى إدخال رقم هاتف المدرسة ورقم هاتف ولي الأمر بشكل صحيح.' });
      }
      const resolvedPin =
        cleanPin.length > 0
          ? cleanPin
          : cleanNumber.length >= 4
          ? deriveDefaultPinFromNumber(cleanNumber)
          : '';
      if (!/^\d{4,6}$/.test(resolvedPin) && !externalFlag) {
        return res.status(400).json({
          error: 'يرجى إدخال رقم طالب (4 أرقام فأكثر) أو رمز دخول PIN من 4 إلى 6 أرقام.',
        });
      }

      if (cleanNumber.length > 0) {
        const [dupNum] = await db
          .select({ id: students.id })
          .from(students)
          .where(eq(students.student_number, cleanNumber))
          .limit(1);
        if (dupNum) {
          return res.status(409).json({ error: 'رقم الطالب مسجل مسبقًا لطالب آخر.' });
        }
      }

      const accessCode = await generateStudentAccessCode();
      const pinHash = hashSecret(resolvedPin || crypto.randomBytes(16).toString('hex'));

      try {
        const [created] = await db
          .insert(students)
          .values({
            full_name: cleanName,
            grade_id: Number(gradeId),
            section: cleanSection,
            pin_hash: pinHash,
            student_number: cleanNumber || null,
            school_name: resolvedSchool,
            school_phone: cleanSchoolPhone,
            parent_phone: cleanParentPhone,
            is_external: externalFlag ? 1 : 0,
            access_code: accessCode,
            track: cleanTrack,
            is_participant: isParticipant ? 1 : 0,
          })
          .returning({ id: students.id });
        triggerAutoExternalSync('student_created');
        res.json({ id: created.id, accessCode });
      } catch {
        res.status(409).json({ error: 'رقم الطالب أو بياناته مسجلة مسبقًا.' });
      }
    })
  );

  router.post(
    '/admin/students/import',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const {
        rows,
        gradeId: defaultGradeId,
        section: defaultSection,
        schoolName: defaultSchool,
        track: defaultTrack,
        isParticipant: defaultParticipant,
      } = req.body as {
        gradeId?: number;
        section?: string;
        schoolName?: string;
        track?: string;
        isParticipant?: boolean;
        rows?: Array<{
          fullName: string;
          studentNumber?: string;
          gradeId?: number;
          section?: string;
          pin?: string;
          track?: string;
          isParticipant?: boolean;
        }>;
      };
      if (!Array.isArray(rows)) return res.status(400).json({ error: 'بيانات غير صالحة.' });

      const settings = await getSettings();
      const resolvedSchool = (defaultSchool || '').trim() || settings.school_name || 'مدرسة الصدارة';
      const cleanDefaultTrack = defaultTrack === 'hemam' ? 'hemam' : 'general';

      const existingRows = await db
        .select({
          student_number: students.student_number,
          full_name: students.full_name,
          grade_id: students.grade_id,
          section: students.section,
          access_code: students.access_code,
        })
        .from(students);

      const seenNumbers = new Set(
        existingRows.map((r) => (r.student_number ? normalizeStudentNumber(r.student_number) : '')).filter(Boolean)
      );
      const seenIdentities = new Set(existingRows.map((r) => `${r.full_name}::${r.grade_id}::${r.section}`));
      const usedCodes = new Set(existingRows.map((r) => r.access_code || '').filter(Boolean));

      let skipped = 0;
      const toInsert: Array<typeof students.$inferInsert> = [];
      const imported: Array<{ fullName: string; studentNumber: string | null; accessCode: string }> = [];

      for (const r of rows) {
        const cleanName = (r.fullName || '').trim().replace(/\s+/g, ' ');
        const gId = Number(r.gradeId || defaultGradeId || 0);
        const sec = (r.section || defaultSection || '').trim();
        const cleanNum = normalizeStudentNumber(r.studentNumber || '');
        const rawPin = normalizePinInput(r.pin || '');
        const rowTrack = r.track === 'hemam' ? 'hemam' : cleanDefaultTrack;

        if (cleanName.length < 2 || !gId || !sec) {
          skipped++;
          continue;
        }
        const effectivePin = rawPin || (cleanNum.length >= 4 ? deriveDefaultPinFromNumber(cleanNum) : '');
        if (!effectivePin || effectivePin.length < 4) {
          skipped++;
          continue;
        }
        if (cleanNum && seenNumbers.has(cleanNum)) {
          skipped++;
          continue;
        }
        const identityKey = `${cleanName}::${gId}::${sec}`;
        if (seenIdentities.has(identityKey)) {
          skipped++;
          continue;
        }

        if (cleanNum) seenNumbers.add(cleanNum);
        seenIdentities.add(identityKey);

        const accessCode = await generateStudentAccessCode(usedCodes);
        const rowParticipant = r.isParticipant !== undefined ? Boolean(r.isParticipant) : Boolean(defaultParticipant);
        toInsert.push({
          full_name: cleanName,
          grade_id: gId,
          section: sec,
          pin_hash: hashSecret(effectivePin),
          student_number: cleanNum || null,
          school_name: resolvedSchool,
          is_external: 0,
          access_code: accessCode,
          track: rowTrack,
          is_participant: rowParticipant ? 1 : 0,
        });
        imported.push({ fullName: cleanName, studentNumber: cleanNum || null, accessCode });
      }

      if (toInsert.length > 0) {
        await db.insert(students).values(toInsert).onConflictDoNothing();
        triggerAutoExternalSync('students_imported');
      }

      res.json({ added: toInsert.length, skipped, imported });
    })
  );

  router.put(
    '/admin/students/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const {
        fullName,
        gradeId,
        section,
        newPin,
        resetPinToDefault,
        studentNumber,
        schoolName,
        schoolPhone,
        parentPhone,
        isExternal,
        regenerateCode,
        track,
        isParticipant,
      } = req.body as {
        fullName?: string;
        gradeId?: number;
        section?: string;
        newPin?: string;
        resetPinToDefault?: boolean;
        studentNumber?: string;
        schoolName?: string;
        schoolPhone?: string;
        parentPhone?: string;
        isExternal?: boolean;
        regenerateCode?: boolean;
        track?: string;
        isParticipant?: boolean;
      };

      const [existing] = await db.select().from(students).where(eq(students.id, id)).limit(1);
      if (!existing) return res.status(404).json({ error: 'الطالب غير موجود.' });

      const settings = await getSettings();
      const cleanName = (fullName || '').trim().replace(/\s+/g, ' ');
      const cleanSection = (section || '').trim();
      const cleanPin = normalizePinInput(newPin || '');
      const prevNum = normalizeStudentNumber(existing.student_number || '');
      const cleanNum = studentNumber !== undefined ? normalizeStudentNumber(studentNumber) : prevNum;
      const cleanSchool =
        schoolName !== undefined ? schoolName.trim() : existing.school_name || settings.school_name;
      const cleanSchoolPhone =
        schoolPhone !== undefined ? normalizePhoneInput(schoolPhone) : existing.school_phone || '';
      const cleanParentPhone =
        parentPhone !== undefined ? normalizePhoneInput(parentPhone) : existing.parent_phone || '';
      const extFlag = isExternal !== undefined ? (isExternal ? 1 : 0) : existing.is_external;
      const nextTrack = track !== undefined ? (track === 'hemam' ? 'hemam' : 'general') : existing.track || 'general';
      const nextParticipant = isParticipant !== undefined ? (isParticipant ? 1 : 0) : existing.is_participant;

      if (cleanName.length < 2 || !gradeId || !cleanSection) {
        return res.status(400).json({ error: 'يرجى إدخال اسم الطالب والصف والشعبة بشكل صحيح.' });
      }
      if (cleanPin.length > 0 && !/^\d{4,6}$/.test(cleanPin)) {
        return res.status(400).json({ error: 'رمز دخول الطالب (PIN) يجب أن يكون من 4 إلى 6 أرقام.' });
      }

      const nextCode =
        regenerateCode || !existing.access_code ? await generateStudentAccessCode() : existing.access_code;
      const shouldSyncDefaultPin =
        cleanPin.length === 0 && cleanNum.length >= 4 && (Boolean(resetPinToDefault) || !prevNum || cleanNum !== prevNum);
      const effectiveNewPin =
        cleanPin.length > 0 ? cleanPin : shouldSyncDefaultPin ? deriveDefaultPinFromNumber(cleanNum) : '';

      try {
        await db
          .update(students)
          .set({
            full_name: cleanName,
            grade_id: Number(gradeId),
            section: cleanSection,
            ...(effectiveNewPin.length > 0 ? { pin_hash: hashSecret(effectiveNewPin) } : {}),
            student_number: cleanNum || null,
            school_name: cleanSchool,
            school_phone: cleanSchoolPhone,
            parent_phone: cleanParentPhone,
            is_external: extFlag,
            access_code: nextCode,
            track: nextTrack,
            is_participant: nextParticipant,
          })
          .where(eq(students.id, id));
        triggerAutoExternalSync('student_updated');
        res.json({ ok: true, accessCode: nextCode });
      } catch {
        res.status(409).json({ error: 'يوجد طالب آخر مسجل بنفس الرقم أو الاسم في نفس الصف والشعبة.' });
      }
    })
  );

  router.post(
    '/admin/students/sync-right4-pins',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const rows = await db
        .select({
          id: students.id,
          student_number: students.student_number,
        })
        .from(students)
        .where(and(isNotNull(students.student_number), ne(students.student_number, '')));

      let updatedCount = 0;
      for (const row of rows) {
        const cleanNum = normalizeStudentNumber(row.student_number || '');
        if (cleanNum.length < 4) continue;
        const rightPin = deriveDefaultPinFromNumber(cleanNum);
        if (rightPin.length >= 4) {
          await db
            .update(students)
            .set({ pin_hash: hashSecret(rightPin) })
            .where(eq(students.id, row.id));
          updatedCount += 1;
        }
      }
      if (updatedCount > 0) {
        triggerAutoExternalSync('students_pins_synced_right4');
      }
      res.json({ ok: true, updatedCount });
    })
  );

  router.delete(
    '/admin/students/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      await db.delete(students).where(eq(students.id, Number(req.params.id)));
      triggerAutoExternalSync('student_deleted');
      res.json({ ok: true });
    })
  );

  // Teachers / Members Management
  const normalizeMemberSpecialty = (raw: unknown, fallback = 'معلم') => {
    const cleaned = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 100) : '';
    return cleaned || fallback;
  };

  router.post(
    '/admin/teachers',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { username, fullName, password, specialty, assignedGrades, assignedSections, canEditContent } = req.body as {
        username?: string;
        fullName?: string;
        password?: string;
        specialty?: string;
        assignedGrades?: number[];
        assignedSections?: string[];
        canEditContent?: boolean;
      };
      const cleanUser = (username || '').trim();
      const cleanName = (fullName || '').trim().replace(/\s+/g, ' ');
      const cleanPass = normalizeDigits(password || '').trim();
      const cleanSpecialty = normalizeMemberSpecialty(specialty, 'معلم');
      if (!cleanUser || !cleanName || cleanPass.length < 6) {
        return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم والاسم الكامل وكلمة مرور (6 أحرف فأكثر).' });
      }
      const [existingUser] = await db
        .select({ id: teachers.id })
        .from(teachers)
        .where(sql`LOWER(TRIM(${teachers.username})) = LOWER(${cleanUser})`)
        .limit(1);
      if (existingUser) {
        return res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل.' });
      }
      try {
        const [created] = await db
          .insert(teachers)
          .values({
            username: cleanUser,
            full_name: cleanName,
            specialty: cleanSpecialty,
            password_hash: hashSecret(cleanPass),
            assigned_grades: JSON.stringify(assignedGrades || []),
            assigned_sections: JSON.stringify(assignedSections || []),
            can_edit_content: canEditContent ? 1 : 0,
            is_active: 1,
          })
          .returning({ id: teachers.id });
        triggerAutoExternalSync('teacher_created');
        res.json({ id: created.id });
      } catch {
        res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل.' });
      }
    })
  );

  router.post(
    '/admin/teachers/import',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { rows, defaultCanEditContent, defaultSpecialty } = req.body as {
        rows?: Array<{
          fullName: string;
          username: string;
          password: string;
          specialty?: string;
          canEditContent?: boolean;
        }>;
        defaultCanEditContent?: boolean;
        defaultSpecialty?: string;
      };
      if (!Array.isArray(rows)) {
        return res.status(400).json({ error: 'بيانات استيراد الأعضاء غير صالحة.' });
      }

      const fallbackSpecialty = normalizeMemberSpecialty(defaultSpecialty, 'معلم');
      const existingTeachers = await db.select({ username: teachers.username }).from(teachers);
      const seenUsernames = new Set(existingTeachers.map((t) => t.username.trim().toLowerCase()));

      let skipped = 0;
      const toInsert: Array<typeof teachers.$inferInsert> = [];

      for (const r of rows) {
        const cleanFullName = (r.fullName || '').trim().replace(/\s+/g, ' ');
        const cleanUsername = (r.username || '').trim();
        const cleanPassword = normalizeDigits(r.password || '').trim();
        if (cleanFullName.length < 2 || cleanUsername.length < 2 || cleanPassword.length < 6) {
          skipped++;
          continue;
        }
        const key = cleanUsername.toLowerCase();
        if (seenUsernames.has(key)) {
          skipped++;
          continue;
        }
        seenUsernames.add(key);
        const canEdit = r.canEditContent !== undefined ? r.canEditContent : Boolean(defaultCanEditContent);
        const memberSpecialty = normalizeMemberSpecialty(r.specialty, fallbackSpecialty);
        toInsert.push({
          username: cleanUsername,
          full_name: cleanFullName,
          specialty: memberSpecialty,
          password_hash: hashSecret(cleanPassword),
          assigned_grades: '[]',
          assigned_sections: '[]',
          can_edit_content: canEdit ? 1 : 0,
          is_active: 1,
        });
      }

      if (toInsert.length > 0) {
        await db.insert(teachers).values(toInsert).onConflictDoNothing();
        triggerAutoExternalSync('teachers_imported');
      }

      res.json({ added: toInsert.length, skipped });
    })
  );

  router.put(
    '/admin/teachers/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const { username, fullName, password, specialty, assignedGrades, assignedSections, canEditContent, isActive } = req.body as {
        username?: string;
        fullName?: string;
        password?: string;
        specialty?: string;
        assignedGrades?: number[];
        assignedSections?: string[];
        canEditContent?: boolean;
        isActive?: boolean;
      };
      const [existing] = await db.select().from(teachers).where(eq(teachers.id, id)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'حساب العضو غير موجود.' });
      }
      const cleanUsername = (username !== undefined ? username : existing.username).trim();
      const cleanFullName = (fullName || '').trim().replace(/\s+/g, ' ');
      const cleanPassword = normalizeDigits(password || '').trim();
      const cleanSpecialty = normalizeMemberSpecialty(specialty, existing.specialty || 'معلم');

      if (!cleanUsername || !cleanFullName) {
        return res.status(400).json({ error: 'يرجى إدخال الاسم الكامل واسم المستخدم للعضو.' });
      }
      if (cleanPassword.length > 0 && cleanPassword.length < 6) {
        return res.status(400).json({ error: 'كلمة المرور الجديدة للعضو يجب أن تكون 6 أحرف على الأقل.' });
      }

      try {
        await db
          .update(teachers)
          .set({
            username: cleanUsername,
            full_name: cleanFullName,
            specialty: cleanSpecialty,
            ...(cleanPassword.length >= 6 ? { password_hash: hashSecret(cleanPassword) } : {}),
            assigned_grades: JSON.stringify(assignedGrades || []),
            assigned_sections: JSON.stringify(assignedSections || []),
            can_edit_content: canEditContent ? 1 : 0,
            is_active: isActive !== false ? 1 : 0,
          })
          .where(eq(teachers.id, id));

        if (isActive === false) {
          await db.delete(sessions).where(and(eq(sessions.role, 'teacher'), eq(sessions.user_id, id)));
        }
        triggerAutoExternalSync('teacher_updated');
        res.json({ ok: true });
      } catch {
        res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل لحساب آخر.' });
      }
    })
  );

  router.delete(
    '/admin/teachers/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      await db.delete(teachers).where(eq(teachers.id, Number(req.params.id)));
      triggerAutoExternalSync('teacher_deleted');
      res.json({ ok: true });
    })
  );

  // Badges CRUD
  router.post(
    '/admin/badges',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const b = req.body as Record<string, unknown>;
      const [created] = await db
        .insert(badges)
        .values({
          title: String(b.title || ''),
          description: String(b.description || ''),
          icon: String(b.icon || 'award'),
          color: String(b.color || '#B45309'),
          criteria_type: String(b.criteria_type || 'stories_completed'),
          criteria_value: Number(b.criteria_value || 1),
          points_reward: Number(b.points_reward || 25),
          is_active: b.is_active !== false ? 1 : 0,
        })
        .returning({ id: badges.id });
      invalidateContentCache();
      triggerAutoExternalSync('badge_created');
      res.json({ id: created.id });
    })
  );

  router.put(
    '/admin/badges/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const b = req.body as Record<string, unknown>;
      await db
        .update(badges)
        .set({
          title: String(b.title || ''),
          description: String(b.description || ''),
          icon: String(b.icon || 'award'),
          color: String(b.color || '#B45309'),
          criteria_type: String(b.criteria_type || 'stories_completed'),
          criteria_value: Number(b.criteria_value || 1),
          points_reward: Number(b.points_reward || 25),
          is_active: b.is_active !== false ? 1 : 0,
        })
        .where(eq(badges.id, id));
      invalidateContentCache();
      triggerAutoExternalSync('badge_updated');
      res.json({ ok: true });
    })
  );

  router.delete(
    '/admin/badges/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      await db.delete(badges).where(eq(badges.id, Number(req.params.id)));
      invalidateContentCache();
      triggerAutoExternalSync('badge_deleted');
      res.json({ ok: true });
    })
  );

  // Backup Export (JSON)
  router.get(
    '/admin/backup',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const [
        settings,
        allGrades,
        allPassports,
        allStories,
        allQuestions,
        allBadges,
        allStudents,
        allTeachers,
        allProgress,
        allSummaries,
        allVocab,
        allCerts,
      ] = await Promise.all([
        getSettings(),
        db.select().from(grades),
        db.select().from(passports),
        db.select().from(stories),
        db.select().from(questions),
        db.select().from(badges),
        db
          .select({
            id: students.id,
            full_name: students.full_name,
            grade_id: students.grade_id,
            section: students.section,
            student_number: students.student_number,
            school_name: students.school_name,
            is_external: students.is_external,
            access_code: students.access_code,
            track: students.track,
            stars: students.stars,
            points: students.points,
            created_at: students.created_at,
          })
          .from(students),
        db
          .select({
            id: teachers.id,
            username: teachers.username,
            full_name: teachers.full_name,
            specialty: teachers.specialty,
            assigned_grades: teachers.assigned_grades,
            assigned_sections: teachers.assigned_sections,
            can_edit_content: teachers.can_edit_content,
            is_active: teachers.is_active,
          })
          .from(teachers),
        db.select().from(studentStoryProgress),
        db.select().from(summaries),
        db.select().from(vocabulary),
        db.select().from(certificates),
      ]);

      res.json({
        exported_at: new Date().toISOString(),
        settings,
        grades: allGrades,
        passports: allPassports,
        stories: allStories,
        questions: allQuestions,
        badges: allBadges,
        students: allStudents,
        teachers: allTeachers,
        student_story_progress: allProgress,
        summaries: allSummaries,
        vocabulary: allVocab,
        certificates: allCerts,
      });
    })
  );

  // ---------------- EXTERNAL INTEGRATIONS (Google Apps Script, Google Sheets & GitHub) ----------------
  function validateGoogleSpreadsheetUrl(rawUrl: string): string | null {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return null;
      if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
      if (!parsed.pathname.startsWith('/spreadsheets/')) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  async function importRowsFromExternalSheet(opts: {
    type: 'students' | 'teachers';
    rows: Array<Record<string, unknown>>;
    gradeId?: number;
    section?: string;
    track?: string;
    sourceLabel: 'gas_inbound' | 'google_sheets';
  }): Promise<{ ok: true; added: number; skipped: number }> {
    const { type, rows, gradeId, section, track, sourceLabel } = opts;
    if (type === 'students') {
      const allGrades = await db
        .select({ id: grades.id, name: grades.name, is_active: grades.is_active, level_order: grades.level_order })
        .from(grades)
        .orderBy(asc(grades.level_order));
      const defaultGrade = allGrades.find((g) => g.is_active === 1) || allGrades[0];
      const gradeByName = new Map(allGrades.map((g) => [normalizeArabicText(g.name), g.id]));
      const targetGradeId = Number(gradeId || defaultGrade?.id || 1);
      const settings = await getSettings();
      const existing = await db
        .select({
          student_number: students.student_number,
          full_name: students.full_name,
          grade_id: students.grade_id,
          section: students.section,
          access_code: students.access_code,
        })
        .from(students);
      const seenNums = new Set(existing.map((e) => (e.student_number ? normalizeStudentNumber(e.student_number) : '')).filter(Boolean));
      const seenNames = new Set(existing.map((e) => `${e.full_name}::${e.grade_id}::${e.section}`));
      const usedCodes = new Set(existing.map((e) => e.access_code || '').filter(Boolean));

      const toInsert: Array<typeof students.$inferInsert> = [];
      let skipped = 0;
      for (const r of rows) {
        const cleanName = String(r.fullName || '').trim().replace(/\s+/g, ' ');
        const cleanNum = normalizeStudentNumber(String(r.studentNumber || ''));
        const sec = String(r.section || section || '1').trim() || '1';
        const rowGradeName = String(r.gradeName || '').trim();
        const mappedGradeId = rowGradeName ? gradeByName.get(normalizeArabicText(rowGradeName)) : undefined;
        const gId = Number(r.gradeId || mappedGradeId || targetGradeId);
        const rowTrack = r.track === 'hemam' || track === 'hemam' ? 'hemam' : 'general';
        const pin = deriveDefaultPinFromNumber(cleanNum);

        if (cleanName.length < 2 || pin.length < 4 || (cleanNum && seenNums.has(cleanNum)) || seenNames.has(`${cleanName}::${gId}::${sec}`)) {
          skipped++;
          continue;
        }
        if (cleanNum) seenNums.add(cleanNum);
        seenNames.add(`${cleanName}::${gId}::${sec}`);
        toInsert.push({
          full_name: cleanName,
          grade_id: gId,
          section: sec,
          pin_hash: hashSecret(pin),
          student_number: cleanNum || null,
          school_name: settings.school_name,
          is_external: 0,
          access_code: await generateStudentAccessCode(usedCodes),
          track: rowTrack,
          is_participant: r.isParticipant ? 1 : 0,
        });
      }
      if (toInsert.length > 0) {
        await db.insert(students).values(toInsert).onConflictDoNothing();
        triggerAutoExternalSync(`${sourceLabel}_students`);
      }
      return { ok: true, added: toInsert.length, skipped };
    }

    const existing = await db.select({ username: teachers.username }).from(teachers);
    const seen = new Set(existing.map((t) => t.username.trim().toLowerCase()));
    const toInsert: Array<typeof teachers.$inferInsert> = [];
    let skipped = 0;

    for (const r of rows) {
      const cleanName = String(r.fullName || '').trim().replace(/\s+/g, ' ');
      const cleanUser = String(r.username || '').trim();
      const cleanPass = normalizeDigits(String(r.password || '')).trim();
      const cleanSpec = normalizeMemberSpecialty(r.specialty, 'معلم');
      if (cleanName.length < 2 || cleanUser.length < 2 || cleanPass.length < 6 || seen.has(cleanUser.toLowerCase())) {
        skipped++;
        continue;
      }
      seen.add(cleanUser.toLowerCase());
      toInsert.push({
        username: cleanUser,
        full_name: cleanName,
        specialty: cleanSpec,
        password_hash: hashSecret(cleanPass),
        assigned_grades: '[]',
        assigned_sections: '[]',
        can_edit_content: r.canEditContent ? 1 : 0,
        is_active: 1,
      });
    }
    if (toInsert.length > 0) {
      await db.insert(teachers).values(toInsert).onConflictDoNothing();
      triggerAutoExternalSync(`${sourceLabel}_teachers`);
    }
    return { ok: true, added: toInsert.length, skipped };
  }

  router.get(
    '/admin/integrations',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const [row] = await db
        .select({
          gas_webapp_url: platformSettings.gas_webapp_url,
          gas_sync_secret_hash: platformSettings.gas_sync_secret_hash,
          gas_auto_sync: platformSettings.gas_auto_sync,
          gas_last_synced_at: platformSettings.gas_last_synced_at,
          github_repo: platformSettings.github_repo,
          github_branch: platformSettings.github_branch,
          github_backup_path: platformSettings.github_backup_path,
          github_auto_sync: platformSettings.github_auto_sync,
          github_last_synced_at: platformSettings.github_last_synced_at,
          last_sync_event: platformSettings.last_sync_event,
          google_spreadsheet_id: platformSettings.google_spreadsheet_id,
          google_spreadsheet_title: platformSettings.google_spreadsheet_title,
          google_spreadsheet_url: platformSettings.google_spreadsheet_url,
        })
        .from(platformSettings)
        .where(eq(platformSettings.id, 1))
        .limit(1);

      const baseUrl = getPlatformBaseUrl(req);
      res.json({
        gas_webapp_url: row?.gas_webapp_url || '',
        has_gas_secret: Boolean(row?.gas_sync_secret_hash),
        gas_auto_sync: row ? Boolean(row.gas_auto_sync) : true,
        gas_last_synced_at: row?.gas_last_synced_at || '',
        github_repo: row?.github_repo || '',
        github_branch: row?.github_branch || 'main',
        github_backup_path: row?.github_backup_path || 'backups/platform-data.json',
        github_auto_sync: row ? Boolean(row.github_auto_sync) : true,
        github_last_synced_at: row?.github_last_synced_at || '',
        last_sync_event: row?.last_sync_event || '',
        google_spreadsheet_id: row?.google_spreadsheet_id || '',
        google_spreadsheet_title: row?.google_spreadsheet_title || '',
        google_spreadsheet_url: row?.google_spreadsheet_url || '',
        has_github_token: Boolean((process.env.GITHUB_TOKEN || '').trim()),
        gas_script_template: buildGasTemplateScript(baseUrl),
      });
    })
  );

  router.put(
    '/admin/integrations',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const {
        gas_webapp_url,
        gas_auto_sync,
        regenerate_gas_secret,
        custom_gas_secret,
        github_repo,
        github_branch,
        github_backup_path,
        github_auto_sync,
        google_spreadsheet_id,
        google_spreadsheet_title,
        google_spreadsheet_url,
      } = req.body as {
        gas_webapp_url?: string;
        gas_auto_sync?: boolean;
        regenerate_gas_secret?: boolean;
        custom_gas_secret?: string;
        github_repo?: string;
        github_branch?: string;
        github_backup_path?: string;
        github_auto_sync?: boolean;
        google_spreadsheet_id?: string;
        google_spreadsheet_title?: string;
        google_spreadsheet_url?: string;
      };

      const rawGasUrl = (gas_webapp_url || '').trim();
      let safeGasUrl = '';
      if (rawGasUrl) {
        const validated = validateGasWebAppUrl(rawGasUrl);
        if (!validated) {
          return res.status(400).json({
            error: 'رابط Google Apps Script يجب أن يبدأ بـ https://script.google.com أو https://script.googleusercontent.com.',
          });
        }
        safeGasUrl = validated;
      }

      const rawRepo = (github_repo || '').trim();
      let safeRepo = '';
      if (rawRepo) {
        const validatedRepo = validateGitHubRepo(rawRepo);
        if (!validatedRepo) {
          return res.status(400).json({
            error: 'اسم مستودع GitHub يجب أن يكون بصيغة: owner/repository',
          });
        }
        safeRepo = validatedRepo;
      }

      const cleanPath = (github_backup_path || 'backups/platform-data.json').trim().replace(/^\/+/, '');
      if (cleanPath.includes('..') || !/^[A-Za-z0-9_.\-/]+$/.test(cleanPath)) {
        return res.status(400).json({ error: 'مسار النسخة الاحتياطية في GitHub غير صالح.' });
      }

      const spreadsheetUpdate: Partial<typeof platformSettings.$inferInsert> = {};
      if (google_spreadsheet_id !== undefined) {
        const cleanSheetId = google_spreadsheet_id.trim();
        if (cleanSheetId && !/^[A-Za-z0-9_-]{15,120}$/.test(cleanSheetId)) {
          return res.status(400).json({ error: 'معرف جدول Google Sheets غير صالح.' });
        }
        spreadsheetUpdate.google_spreadsheet_id = cleanSheetId;
      }
      if (google_spreadsheet_title !== undefined) {
        spreadsheetUpdate.google_spreadsheet_title = google_spreadsheet_title.trim().slice(0, 200);
      }
      if (google_spreadsheet_url !== undefined) {
        const rawSheetUrl = google_spreadsheet_url.trim();
        if (rawSheetUrl) {
          const validUrl = validateGoogleSpreadsheetUrl(rawSheetUrl);
          if (!validUrl) {
            return res.status(400).json({ error: 'رابط جدول Google Sheets غير صالح.' });
          }
          spreadsheetUpdate.google_spreadsheet_url = validUrl;
        } else {
          spreadsheetUpdate.google_spreadsheet_url = '';
        }
      }

      let generatedSecret: string | undefined;
      let secretHashUpdate: string | undefined;
      if (regenerate_gas_secret) {
        generatedSecret = `GAS_${crypto.randomBytes(18).toString('hex')}`;
        secretHashUpdate = hashSecret(generatedSecret);
      } else if (custom_gas_secret && custom_gas_secret.trim().length >= 8) {
        secretHashUpdate = hashSecret(custom_gas_secret.trim());
      }

      await db
        .update(platformSettings)
        .set({
          gas_webapp_url: safeGasUrl,
          gas_auto_sync: gas_auto_sync !== false ? 1 : 0,
          github_repo: safeRepo,
          github_branch: (github_branch || 'main').trim() || 'main',
          github_backup_path: cleanPath,
          github_auto_sync: github_auto_sync !== false ? 1 : 0,
          ...spreadsheetUpdate,
          ...(secretHashUpdate ? { gas_sync_secret_hash: secretHashUpdate } : {}),
        })
        .where(eq(platformSettings.id, 1));

      triggerAutoExternalSync('integrations_updated');

      res.json({
        ok: true,
        generatedSecret,
        has_gas_secret: Boolean(secretHashUpdate) || undefined,
      });
    })
  );

  router.get(
    '/admin/integrations/snapshot',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const payload = await buildLiveExportPayload();
      res.json(payload);
    })
  );

  router.post(
    '/admin/integrations/sheets/mark-synced',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { spreadsheetId, title, url } = (req.body || {}) as {
        spreadsheetId?: string;
        title?: string;
        url?: string;
      };
      const syncedAt = new Date().toISOString();
      const extra: Partial<typeof platformSettings.$inferInsert> = {};
      if (spreadsheetId && /^[A-Za-z0-9_-]{15,120}$/.test(spreadsheetId.trim())) {
        extra.google_spreadsheet_id = spreadsheetId.trim();
      }
      if (typeof title === 'string' && title.trim()) {
        extra.google_spreadsheet_title = title.trim().slice(0, 200);
      }
      if (typeof url === 'string' && url.trim()) {
        const validUrl = validateGoogleSpreadsheetUrl(url.trim());
        if (validUrl) extra.google_spreadsheet_url = validUrl;
      }

      await db
        .update(platformSettings)
        .set({
          gas_last_synced_at: syncedAt,
          last_sync_event: 'direct_google_sheets_sync',
          ...extra,
        })
        .where(eq(platformSettings.id, 1));

      res.json({ ok: true, syncedAt });
    })
  );

  router.post(
    '/admin/integrations/sheets/import',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { type, rows, gradeId, section, track } = req.body as {
        type?: 'students' | 'teachers';
        gradeId?: number;
        section?: string;
        track?: string;
        rows?: Array<Record<string, unknown>>;
      };

      if (!Array.isArray(rows) || (type !== 'students' && type !== 'teachers')) {
        return res.status(400).json({ error: 'بيانات الاستيراد غير مكتملة.' });
      }

      const result = await importRowsFromExternalSheet({
        type,
        rows,
        gradeId,
        section,
        track,
        sourceLabel: 'google_sheets',
      });
      res.json(result);
    })
  );

  router.post(
    '/admin/integrations/gas/push',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const [row] = await db
        .select({ gas_webapp_url: platformSettings.gas_webapp_url })
        .from(platformSettings)
        .where(eq(platformSettings.id, 1))
        .limit(1);

      const safeUrl = validateGasWebAppUrl(row?.gas_webapp_url || '');
      if (!safeUrl) {
        return res.status(400).json({ error: 'يرجى حفظ رابط Google Apps Script Web App صالح أولاً.' });
      }

      const payload = await buildLiveExportPayload();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const gasRes = await fetch(safeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'manual_full_sync', ...payload }),
          signal: controller.signal,
        });
        if (!gasRes.ok) {
          return res.status(502).json({
            error: `تعذر استجابة Google Apps Script (رمز الحالة ${gasRes.status}). تأكد من نشر السكربت بصلاحية Anyone.`,
          });
        }
        const syncedAt = new Date().toISOString();
        await db
          .update(platformSettings)
          .set({ gas_last_synced_at: syncedAt, last_sync_event: 'manual_full_sync' })
          .where(eq(platformSettings.id, 1));
        res.json({
          ok: true,
          syncedAt,
          studentsCount: payload.students.length,
          teachersCount: payload.teachers.length,
          storiesCount: payload.stories.length,
          summariesCount: payload.summaries.length,
        });
      } catch {
        res.status(502).json({ error: 'تعذر الاتصال برابط Google Apps Script. تحقق من الرابط وإعدادات النشر.' });
      } finally {
        clearTimeout(timer);
      }
    })
  );

  router.post(
    '/admin/integrations/github/push',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const token = (process.env.GITHUB_TOKEN || '').trim();
      if (!token) {
        return res.status(400).json({
          error: 'يرجى إضافة متغير البيئة GITHUB_TOKEN في إعدادات Secrets الخاصة بالمنصة أولاً لرفع النسخة بأمان.',
        });
      }

      const [row] = await db
        .select({
          github_repo: platformSettings.github_repo,
          github_branch: platformSettings.github_branch,
          github_backup_path: platformSettings.github_backup_path,
        })
        .from(platformSettings)
        .where(eq(platformSettings.id, 1))
        .limit(1);

      if (!row?.github_repo) {
        return res.status(400).json({ error: 'يرجى إدخال وحفظ اسم مستودع GitHub (owner/repository) أولاً.' });
      }

      const payload = await buildLiveExportPayload();
      const result = await pushSnapshotToGitHub({
        repo: row.github_repo,
        branch: row.github_branch || 'main',
        filePath: row.github_backup_path || 'backups/platform-data.json',
        token,
        contentJson: JSON.stringify(payload, null, 2),
      });

      const syncedAt = new Date().toISOString();
      await db
        .update(platformSettings)
        .set({ github_last_synced_at: syncedAt })
        .where(eq(platformSettings.id, 1));

      res.json({ ok: true, syncedAt, ...result });
    })
  );

  // Two-way authenticated Google Apps Script inbound webhook
  router.post(
    '/integrations/gas/inbound',
    asyncHandler(async (req, res) => {
      const secretHeader = String(req.headers['x-gas-secret'] || '').trim();
      const bodySecret = typeof req.body?.secret === 'string' ? req.body.secret.trim() : '';
      const providedSecret = secretHeader || bodySecret;

      const [row] = await db
        .select({ gas_sync_secret_hash: platformSettings.gas_sync_secret_hash })
        .from(platformSettings)
        .where(eq(platformSettings.id, 1))
        .limit(1);

      if (!row?.gas_sync_secret_hash || !providedSecret || !verifySecret(providedSecret, row.gas_sync_secret_hash)) {
        return res.status(401).json({ error: 'رمز المزامنة X-GAS-Secret غير صحيح أو غير مفعّل.' });
      }

      const { type, rows, gradeId, section, track } = req.body as {
        type?: 'students' | 'teachers';
        gradeId?: number;
        section?: string;
        track?: string;
        rows?: Array<Record<string, unknown>>;
      };

      if (!Array.isArray(rows) || (type !== 'students' && type !== 'teachers')) {
        return res.status(400).json({ error: 'بيانات المزامنة غير مكتملة.' });
      }

      const result = await importRowsFromExternalSheet({
        type,
        rows,
        gradeId,
        section,
        track,
        sourceLabel: 'gas_inbound',
      });
      res.json(result);
    })
  );

  // Router error handler (sanitized, no stack leakage)
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Route Error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة مرة أخرى.' });
    }
  });

  return router;
}
