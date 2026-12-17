import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db';
import { User, IUser } from '@/models/User';
import { Profile } from '@/types/auth';

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is not configured.');
  }
  return new TextEncoder().encode(secret);
}

export const COOKIE_NAME = 'codebits_token';

// -------------------------------------------------------------
// STRICT DEFENSIVE ZOD SCHEMAS (Blocks Injection & Malformed Data)
// -------------------------------------------------------------
export const RegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100),
  department: z.string().trim().max(80).optional(),
});

export const LoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Identifier is required').max(100),
  password: z.string().min(1, 'Password is required').max(100),
  rememberSession: z.boolean().optional(),
});

// Normalize phone number (removes +91, leading 0, non-digits)
export function sanitizePhone(input: string): string {
  return input.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
}

// -------------------------------------------------------------
// JWT TOKEN MANAGEMENT
// -------------------------------------------------------------
export async function createSessionToken(profile: Profile, remember = true): Promise<string> {
  const exp = remember ? '30d' : '24h';
  return new SignJWT({
    id: profile.id,
    email: profile.email,
    phone: profile.phone,
    role: profile.role,
    full_name: profile.full_name,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<Profile | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    return {
      id: payload.id as string,
      full_name: payload.full_name as string,
      email: payload.email as string,
      phone: payload.phone as string,
      role: (payload.role as 'student' | 'admin') || 'student',
    };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------
// PASSWORD HASHING
// -------------------------------------------------------------
export async function hashPassword(plain: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plain, salt);
}

export async function comparePassword(plain: string, hashed: string): Promise<boolean> {
  return bcrypt.compare(plain, hashed);
}

// -------------------------------------------------------------
// SEED OFFICIAL ADMIN (Requires ADMIN_PASSWORD in env if creating)
// -------------------------------------------------------------
export async function ensureAdminUser(): Promise<void> {
  const adminUsername = (process.env.ADMIN_USERNAME || 'codebits').trim().toLowerCase();
  const adminPhone = sanitizePhone(process.env.ADMIN_PHONE || '');
  const adminEmail = (process.env.ADMIN_EMAIL || 'mrf@codebits.ac.in').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminPassword || !adminPhone) {
    return;
  }

  await connectToDatabase();
  const existingAdmin = await User.findOne({
    $or: [{ username: adminUsername }, { phone: adminPhone }],
  });

  if (!existingAdmin) {
    const passwordHash = await hashPassword(adminPassword);
    await User.create({
      fullName: process.env.ADMIN_FULL_NAME || 'Prof. Rohit Falake (M.R.F)',
      username: adminUsername,
      email: adminEmail,
      phone: adminPhone,
      passwordHash,
      role: 'admin',
      department: 'Computer Engineering',
    });
  }
}
