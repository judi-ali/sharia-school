import bcrypt from 'bcrypt';
import { sql } from '@/app/lib/db';
import { json, signToken, TABLE, withAny } from '@/app/lib/api-auth';

// Change password (also the forced first-login change). Other devices are signed out; this one gets a new token.
export const POST = withAny(async (req, who) => {
  const body = (await req.json().catch(() => ({}))) as { currentPassword?: string; newPassword?: string };
  const current = String(body.currentPassword ?? '');
  const next = String(body.newPassword ?? '');
  if (next.length < 8) return json({ error: 'weak_password' }, 400);
  if (next === current) return json({ error: 'same_password' }, 400);
  const table = TABLE[who.role];
  const [row] = await sql<{ password: string }[]>`SELECT password FROM ${sql(table)} WHERE id = ${who.id}`;
  if (!row || !(await bcrypt.compare(current, row.password))) return json({ error: 'wrong_password' }, 403);
  const hash = await bcrypt.hash(next, 10);
  const [u] = who.role === 'staff'
    ? await sql<{ token_version: number }[]>`UPDATE users SET password = ${hash}, token_version = token_version + 1 WHERE id = ${who.id} RETURNING token_version`
    : await sql<{ token_version: number }[]>`
        UPDATE ${sql(table)} SET password = ${hash}, must_change_password = FALSE, token_version = token_version + 1
        WHERE id = ${who.id} RETURNING token_version`;
  return json({ token: signToken(who.role, who.id, u.token_version) });
}, { allowMustChange: true });
