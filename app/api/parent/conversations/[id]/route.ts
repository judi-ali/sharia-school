import { z } from 'zod';
import { json, withParent } from '@/app/lib/parent-auth';
import { getConversation, sendParentMessage } from '@/app/lib/parent-data';
import { readJson } from '@/app/lib/parent-api';
import { isUuid } from '@/app/lib/utils';

// Opening a conversation marks the school's messages as read
export const GET = withParent(async (_req, parent, ctx) => {
  const { id } = await ctx.params;
  const c = isUuid(id) ? await getConversation(parent.id, id) : null;
  if (!c) return json({ error: 'not_found' }, 404);
  return json({
    id: c.id, subject: c.subject, school: c.school_name, student: c.student_name,
    messages: c.messages.map((m) => ({ id: m.id, fromParent: m.sender === 'parent', name: m.sender_name, body: m.body, createdAt: m.created_at })),
  });
});

const Send = z.object({ body: z.string().trim().min(1).max(4000) });

export const POST = withParent(async (req, parent, ctx) => {
  const { id } = await ctx.params;
  const p = Send.safeParse(await readJson(req));
  if (!p.success || !isUuid(id)) return json({ error: 'invalid_request' }, 400);
  return (await sendParentMessage(parent, id, p.data.body)) ? json({ ok: true }, 201) : json({ error: 'not_found' }, 404);
});
