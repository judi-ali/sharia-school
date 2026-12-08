import { z } from 'zod';
import { sql } from '@/app/lib/db';
import { json, withStaff } from '@/app/lib/api-auth';
import { unreadMessages } from '@/app/lib/staff-data';

export const GET = withStaff(async (_req, s) => json({
  staff: { id: s.id, name: s.name, email: s.email, role: s.role, school: s.school_name, notifyMessages: s.notify_messages, notifyTransport: s.notify_transport },
  unreadMessages: s.school_id ? await unreadMessages(s.school_id) : 0,
}), { schoolStaffOnly: false });

const Patch = z.object({ name: z.string().trim().min(2).max(255), notifyMessages: z.boolean(), notifyTransport: z.boolean() }).partial();

export const PATCH = withStaff(async (req, s) => {
  const p = Patch.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return json({ error: 'invalid_request' }, 400);
  await sql`
    UPDATE users SET name = ${p.data.name ?? s.name}, notify_messages = ${p.data.notifyMessages ?? s.notify_messages},
                     notify_transport = ${p.data.notifyTransport ?? s.notify_transport} WHERE id = ${s.id}`;
  return json({ ok: true });
}, { schoolStaffOnly: false });
