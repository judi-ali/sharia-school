import { z } from 'zod';
import { sql } from '@/app/lib/db';
import { json, withParent } from '@/app/lib/parent-auth';
import { getChildren, unreadCounts } from '@/app/lib/parent-data';
import { mapChild, readJson } from '@/app/lib/parent-api';

export const GET = withParent(async (_req, parent) => {
  const [children, unread] = await Promise.all([getChildren(parent.id), unreadCounts(parent.id)]);
  return json({ parent: { id: parent.id, name: parent.name, phone: parent.phone, email: parent.email }, children: children.map(mapChild), unread });
});

const Profile = z.object({
  name: z.string().trim().min(2).max(255),
  email: z.string().trim().email().max(255).or(z.literal('')).optional(),
});

export const PATCH = withParent(async (req, parent) => {
  const p = Profile.safeParse(await readJson(req));
  if (!p.success) return json({ error: 'invalid_request' }, 400);
  await sql`UPDATE parents SET name = ${p.data.name}, email = ${p.data.email || null} WHERE id = ${parent.id}`;
  return json({ ok: true });
});
