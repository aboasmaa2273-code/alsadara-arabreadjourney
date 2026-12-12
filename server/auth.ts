import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../src/db/index.ts';
import { grades, sessions } from '../src/db/schema.ts';
import { ensureDatabaseSeeded } from '../src/db/seed.ts';
import type { SessionUser, UserRole } from '../src/types.ts';

export interface AuthenticatedRequest extends Request {
  sessionUser?: SessionUser;
  authToken?: string;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(secret, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

const SESSION_CACHE_TTL_MS = 30_000;
const SESSION_CACHE_MAX = 500;
const sessionCache = new Map<
  string,
  { user: SessionUser; expiresAtMs: number; cachedAt: number }
>();

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(user: SessionUser): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAtMs = Date.now() + 1000 * 60 * 60 * 12;
  const expiresAt = new Date(expiresAtMs).toISOString();

  await db.insert(sessions).values({
    token_hash: tokenHash,
    role: user.role,
    user_id: user.userId,
    user_name: user.name,
    grade_id: user.gradeId ?? null,
    section: user.section ?? null,
    can_edit_content: user.canEditContent ? 1 : 0,
    expires_at: expiresAt,
  });

  if (sessionCache.size >= SESSION_CACHE_MAX) {
    const oldestKey = sessionCache.keys().next().value;
    if (oldestKey) sessionCache.delete(oldestKey);
  }
  sessionCache.set(tokenHash, {
    user,
    expiresAtMs,
    cachedAt: Date.now(),
  });

  return rawToken;
}

export async function revokeSession(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  sessionCache.delete(tokenHash);
  await db.delete(sessions).where(eq(sessions.token_hash, tokenHash));
}

export async function getSessionFromHeader(
  req: Request
): Promise<{ user: SessionUser; token: string } | null> {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  const tokenHash = hashToken(token);
  const now = Date.now();
  const cached = sessionCache.get(tokenHash);
  if (cached && now - cached.cachedAt < SESSION_CACHE_TTL_MS) {
    if (cached.expiresAtMs < now) {
      sessionCache.delete(tokenHash);
    } else {
      return { token, user: cached.user };
    }
  }

  const rows = await db
    .select({
      role: sessions.role,
      user_id: sessions.user_id,
      user_name: sessions.user_name,
      grade_id: sessions.grade_id,
      grade_name: grades.name,
      section: sessions.section,
      can_edit_content: sessions.can_edit_content,
      expires_at: sessions.expires_at,
    })
    .from(sessions)
    .leftJoin(grades, eq(grades.id, sessions.grade_id))
    .where(eq(sessions.token_hash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (!row) {
    sessionCache.delete(tokenHash);
    return null;
  }
  const expiresAtMs = new Date(row.expires_at).getTime();
  if (expiresAtMs < now) {
    sessionCache.delete(tokenHash);
    await db.delete(sessions).where(eq(sessions.token_hash, tokenHash));
    return null;
  }

  const user: SessionUser = {
    role: row.role as UserRole,
    userId: row.user_id,
    name: row.user_name,
    gradeId: row.grade_id ?? undefined,
    gradeName: row.grade_name ?? undefined,
    section: row.section ?? undefined,
    canEditContent: Boolean(row.can_edit_content),
  };

  if (sessionCache.size >= SESSION_CACHE_MAX) {
    const oldestKey = sessionCache.keys().next().value;
    if (oldestKey) sessionCache.delete(oldestKey);
  }
  sessionCache.set(tokenHash, {
    user,
    expiresAtMs,
    cachedAt: now,
  });

  return { token, user };
}

export function requireAuth(roles?: UserRole[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await ensureDatabaseSeeded();
      const found = await getSessionFromHeader(req);
      if (!found) {
        return res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً للوصول إلى هذه الصفحة.' });
      }
      if (roles && !roles.includes(found.user.role)) {
        return res.status(403).json({ error: 'ليست لديك الصلاحية اللازمة لتنفيذ هذا الإجراء.' });
      }
      req.sessionUser = found.user;
      req.authToken = found.token;
      next();
    } catch (err) {
      console.error('Auth middleware error:', err);
      res.status(500).json({ error: 'تعذر التحقق من الجلسة في قاعدة البيانات.' });
    }
  };
}
