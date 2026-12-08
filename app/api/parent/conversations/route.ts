import { z } from 'zod';
import { after } from 'next/server';
import { pushToStaff } from '@/app/lib/push';
import { json, withParent } from '@/app/lib/parent-auth';
import { createConversation, listConversations } from '@/app/lib/parent-data';
import { readJson } from '@/app/lib/parent-api';

export const GET = withParent(async (_req, parent) => {
  const rows = await listConversations(parent.id);
  return json({
    conversations: rows.map((c) => ({
      id: c.id, subject: c.subject, lastMessageAt: c.last_message_at, school: c.school_name,
      student: c.student_name, lastBody: c.last_body, unread: Number(c.unread),
    })),
  });
});

const New = z.object({ studentId: z.string().uuid(), subject: z.string().trim().min(3).max(200), body: z.string().trim().min(1).max(4000) });

export const POST = withParent(async (req, parent) => {
  const p = New.safeParse(await readJson(req));
  if (!p.success) return json({ error: 'invalid_request' }, 400);
  const r = await createConversation(parent, p.data.studentId, p.data.subject, p.data.body);
  if (!r) return json({ error: 'not_found' }, 404);
  after(() => pushToStaff(r.schoolId, 'messages', { title: 'رسالة جديدة من ولي أمر', body: `${parent.name}: ${p.data.subject}`, data: { type: 'message', id: r.id } }));
  return json({ id: r.id }, 201);
});
