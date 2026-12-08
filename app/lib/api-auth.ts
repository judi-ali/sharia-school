import crypto from 'node:crypto';
import { sql } from './db';
import { isUuid } from './utils';

// Bearer tokens for the mobile app (parents, bus drivers, school staff): HS256 JWT built with node:crypto.
export type Role = 'parent' | 'driver' | 'staff';
export type StaffRole = 'school_director' | 'school_admin' | 'education_director';

const secret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is not set');
  return s;
};
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const hmac = (data: string) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function signToken(role: Role, id: string, version: number, days = 90) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'HS256', typ: 'JWT' });
  const body = enc({ role, sub: id, v: version, iat: now, exp: now + days * 86400 });
  return `${head}.${body}.${hmac(`${head}.${body}`)}`;
}

export function verifyToken(token: string): { role: Role; sub: string; v: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, sig] = parts;
  const a = Buffer.from(sig);
  const e = Buffer.from(hmac(`${h}.${b}`));
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) return null;
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (!['parent', 'driver', 'staff'].includes(p.role) || typeof p.sub !== 'string' || typeof p.v !== 'number' || typeof p.exp !== 'number') return null;
    return p.exp * 1000 > Date.now() ? { role: p.role, sub: p.sub, v: p.v } : null;
  } catch {
    return null;
  }
}

export const json = (data: unknown, status = 200) => Response.json(data, { status });

export type Parent = { id: string; name: string; phone: string; email: string | null; must_change_password: boolean };
export type Driver = {
  id: string; name: string; phone: string; school_id: string; school_name: string; must_change_password: boolean;
  route_id: string | null; route_name: string | null;
};
export type Staff = {
  id: string; name: string; email: string; role: StaffRole; school_id: string | null; school_name: string | null;
  notify_messages: boolean; notify_transport: boolean;
};
type Ctx = { params: Promise<Record<string, string>> };

// The signed-in account, re-read from the database (active flag, school, token version)
async function load(role: Role, id: string, version: number): Promise<Parent | Driver | Staff | null> {
  if (!isUuid(id)) return null;
  if (role === 'parent') {
    const [p] = await sql<(Parent & { token_version: number })[]>`
      SELECT id, name, phone, email, must_change_password, token_version FROM parents WHERE id = ${id} AND is_active`;
    return p && p.token_version === version ? p : null;
  }
  if (role === 'driver') {
    const [d] = await sql<(Driver & { token_version: number })[]>`
      SELECT d.id, d.name, d.phone, d.school_id, s.name AS school_name, d.must_change_password, d.token_version,
             r.id AS route_id, r.name AS route_name
      FROM drivers d JOIN schools s ON s.id = d.school_id AND s.is_active
      LEFT JOIN transport_routes r ON r.driver_id = d.id
      WHERE d.id = ${id} AND d.is_active`;
    return d && d.token_version === version ? d : null;
  }
  const [u] = await sql<(Staff & { token_version: number })[]>`
    SELECT u.id, u.name, u.email, u.role, u.school_id, sc.name AS school_name, u.notify_messages, u.notify_transport, u.token_version
    FROM users u LEFT JOIN schools sc ON sc.id = u.school_id
    WHERE u.id = ${id} AND u.is_active AND (u.school_id IS NULL OR sc.is_active)`;
  return u && u.token_version === version ? u : null;
}

async function identify(req: Request) {
  const header = req.headers.get('authorization') ?? '';
  const payload = header.startsWith('Bearer ') ? verifyToken(header.slice(7)) : null;
  if (!payload) return null;
  const who = await load(payload.role, payload.sub, payload.v);
  return who ? { role: payload.role, who } : null;
}

function wrap<T>(role: Role, handler: (req: Request, who: T, ctx: Ctx) => Promise<Response>, opts: { allowMustChange?: boolean; schoolStaffOnly?: boolean } = {}) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const a = await identify(req);
      if (!a || a.role !== role) return json({ error: 'unauthorized' }, 401);
      const mustChange = (a.who as { must_change_password?: boolean }).must_change_password;
      if (mustChange && !opts.allowMustChange) return json({ error: 'password_change_required' }, 403);
      if (opts.schoolStaffOnly && !(a.who as Staff).school_id) return json({ error: 'forbidden' }, 403);
      return await handler(req, a.who as T, ctx);
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500);
    }
  };
}

export const withParent = (h: (req: Request, p: Parent, ctx: Ctx) => Promise<Response>, o?: { allowMustChange?: boolean }) => wrap<Parent>('parent', h, o);
export const withDriver = (h: (req: Request, d: Driver, ctx: Ctx) => Promise<Response>, o?: { allowMustChange?: boolean }) => wrap<Driver>('driver', h, o);
// schoolStaffOnly = directors and admins of a school (not the education director)
export const withStaff = (h: (req: Request, s: Staff, ctx: Ctx) => Promise<Response>, o?: { schoolStaffOnly?: boolean }) =>
  wrap<Staff>('staff', h, { schoolStaffOnly: true, ...o });

// Any signed-in account (change password, register for push)
export function withAny(handler: (req: Request, who: { role: Role; id: string; mustChange: boolean }) => Promise<Response>, opts: { allowMustChange?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    try {
      const a = await identify(req);
      if (!a) return json({ error: 'unauthorized' }, 401);
      const mustChange = !!(a.who as { must_change_password?: boolean }).must_change_password;
      if (mustChange && !opts.allowMustChange) return json({ error: 'password_change_required' }, 403);
      return await handler(req, { role: a.role, id: (a.who as { id: string }).id, mustChange });
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500);
    }
  };
}

export const TABLE: Record<Role, 'parents' | 'drivers' | 'users'> = { parent: 'parents', driver: 'drivers', staff: 'users' };
