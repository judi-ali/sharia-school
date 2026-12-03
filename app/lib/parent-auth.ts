import crypto from 'node:crypto';
import { sql } from './db';
import { isUuid } from './utils';

// Signed bearer tokens for the parents' mobile app (HS256 JWT built with node:crypto: no extra dependency).
const secret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is not set');
  return s;
};
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const hmac = (data: string) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function signToken(parentId: string, version: number, days = 90) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'HS256', typ: 'JWT' });
  const body = enc({ sub: parentId, v: version, iat: now, exp: now + days * 86400 });
  return `${head}.${body}.${hmac(`${head}.${body}`)}`;
}

export function verifyToken(token: string): { sub: string; v: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, sig] = parts;
  const a = Buffer.from(sig);
  const e = Buffer.from(hmac(`${h}.${b}`));
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) return null;
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (typeof p.sub !== 'string' || typeof p.v !== 'number' || typeof p.exp !== 'number') return null;
    return p.exp * 1000 > Date.now() ? { sub: p.sub, v: p.v } : null;
  } catch {
    return null;
  }
}

export const json = (data: unknown, status = 200) => Response.json(data, { status });

export type Parent = { id: string; name: string; phone: string; email: string | null; must_change_password: boolean };
type Ctx = { params: Promise<Record<string, string>> };

// Wraps an API handler: valid token + active parent + current token version (a password change signs other devices out)
export function withParent(
  handler: (req: Request, parent: Parent, ctx: Ctx) => Promise<Response>,
  opts: { allowMustChange?: boolean } = {},
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const header = req.headers.get('authorization') ?? '';
      const payload = header.startsWith('Bearer ') ? verifyToken(header.slice(7)) : null;
      if (!payload || !isUuid(payload.sub)) return json({ error: 'unauthorized' }, 401);
      const [p] = await sql<(Parent & { token_version: number })[]>`
        SELECT id, name, phone, email, must_change_password, token_version FROM parents
        WHERE id = ${payload.sub} AND is_active`;
      if (!p || p.token_version !== payload.v) return json({ error: 'unauthorized' }, 401);
      if (p.must_change_password && !opts.allowMustChange) return json({ error: 'password_change_required' }, 403);
      return await handler(req, p, ctx);
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500);
    }
  };
}
