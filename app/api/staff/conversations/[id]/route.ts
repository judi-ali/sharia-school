import { z } from 'zod';
import { json, withStaff } from '@/app/lib/api-auth';
import { scopeOf, staffReply, staffThread } from '@/app/lib/staff-data';
import { isUuid } from '@/app/lib/utils';

export const GET = withStaff(async (_req, s, ctx) => {
  const { id } = await ctx.params;
  const c = isUuid(id) ? await staffThread(s.school_id!, id) : null;
  if (!c) return json({ error: 'not_found' }, 404);
  return json({
    id: c.id, subject: c.subject, parent: c.parent_name, phone: c.phone, student: c.student_name,
    messages: c.messages.map((m) => ({ id: m.id, fromSchool: m.sender === 'school', name: m.sender_name, body: m.body, createdAt: m.created_at })),
  });
});

const Reply = z.object({ body: z.string().trim().min(1).max(4000) });

export const POST = withStaff(async (req, s, ctx) => {
  const { id } = await ctx.params;
  const p = Reply.safeParse(await req.json().catch(() => ({})));
  if (!p.success || !isUuid(id)) return json({ error: 'invalid_request' }, 400);
  return (await staffReply(scopeOf(s), id, p.data.body)) ? json({ ok: true }, 201) : json({ error: 'not_found' }, 404);
});
