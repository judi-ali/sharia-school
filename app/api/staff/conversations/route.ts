import { json, withStaff } from '@/app/lib/api-auth';
import { staffConversations } from '@/app/lib/staff-data';

export const GET = withStaff(async (_req, s) => {
  const rows = await staffConversations(s.school_id!);
  return json({
    conversations: rows.map((c) => ({
      id: c.id, subject: c.subject, lastMessageAt: c.last_message_at, parent: c.parent_name, phone: c.phone,
      student: c.student_name, lastBody: c.last_body, unread: Number(c.unread),
    })),
  });
});
