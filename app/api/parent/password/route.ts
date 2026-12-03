import bcrypt from 'bcrypt';
import { sql } from '@/app/lib/db';
import { json, signToken, withParent } from '@/app/lib/parent-auth';
import { readJson } from '@/app/lib/parent-api';

// Change password (also the forced first-login change). Other devices are signed out; this one gets a new token.
export const POST = withParent(async (req, parent) => {
  const body = await readJson<{ currentPassword: string; newPassword: string }>(req);
  const current = String(body.currentPassword ?? '');
  const next = String(body.newPassword ?? '');
  if (next.length < 8) return json({ error: 'weak_password' }, 400);
  if (next === current) return json({ error: 'same_password' }, 400);
  const [row] = await sql<{ password: string }[]>`SELECT password FROM parents WHERE id = ${parent.id}`;
  if (!row || !(await bcrypt.compare(current, row.password))) return json({ error: 'wrong_password' }, 403);
  const [u] = await sql<{ token_version: number }[]>`
    UPDATE parents SET password = ${await bcrypt.hash(next, 10)}, must_change_password = FALSE, token_version = token_version + 1
    WHERE id = ${parent.id} RETURNING token_version`;
  return json({ token: signToken(parent.id, u.token_version) });
}, { allowMustChange: true });
