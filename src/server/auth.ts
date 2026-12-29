import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { UserProfile, UserRole } from '../shared/glucose.ts';

const BCRYPT_ROUNDS = 12;
export const COOKIE_NAME = 'sweety_session';
const TOKEN_TTL = '7d';

// Ephemeral random secret fallback when JWT_SECRET is not set in environment.
const runtimeSecret = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : runtimeSecret;
}

export interface AuthTokenPayload {
  sub: number;
  email: string;
  role: UserRole;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
    }
  }
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signAuthToken(user: UserProfile): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: TOKEN_TTL });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as unknown as AuthTokenPayload;
    if (
      typeof decoded?.sub !== 'number' ||
      typeof decoded?.email !== 'string' ||
      (decoded?.role !== 'patient' && decoded?.role !== 'doctor')
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isSecure =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = 7 * 24 * 60 * 60;
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isSecure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isSecure =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isSecure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function extractToken(req: Request): { token: string | null; fromCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, fromCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) {
    return { token: cookies[COOKIE_NAME], fromCookie: true };
  }
  return { token: null, fromCookie: false };
}

function passesCsrfCheck(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  // Custom header check (cannot be sent cross-origin without CORS preflight)
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'Sweety') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(',')[0].trim()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const { token, fromCookie } = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }

  if (fromCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site request rejected.' });
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    return;
  }

  req.user = {
    id: payload.sub,
    email: payload.email,
    name: payload.name,
    role: payload.role,
    createdAt: '',
  };
  next();
}

export function requireDoctor(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  if (req.user.role !== 'doctor') {
    res.status(403).json({ error: 'Doctor account access is required.' });
    return;
  }
  next();
}
