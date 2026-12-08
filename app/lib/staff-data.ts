import { after } from 'next/server';
import { sql } from './db';
import { audit } from './audit';
import { pushTo } from './push';
import { transportBoards } from './transport';
import { todayStr } from './utils';
import type { Staff } from './api-auth';
import type { SchoolScope } from './session';

// Data for the school staff (director / admin) mobile screens. Every query takes the staff's own school id.
export const scopeOf = (s: Staff): SchoolScope => ({
  userId: s.id, name: s.name, email: s.email, role: s.role, schoolId: s.school_id!, schoolName: s.school_name!,
});

const currentYear = () => sql`(SELECT id FROM academic_years WHERE is_current)`;

export async function unreadMessages(schoolId: string) {
  const [r] = await sql<{ n: string }[]>`
    SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.school_id = ${schoolId} AND m.sender = 'parent' AND m.read_at IS NULL`;
  return Number(r.n);
}

export async function staffSummary(schoolId: string) {
  const today = todayStr();
  const [counts] = await sql<{ students: string; teachers: string; enrolled: string }[]>`
    SELECT (SELECT COUNT(*) FROM students WHERE school_id = ${schoolId} AND status = 'active') AS students,
           (SELECT COUNT(*) FROM teachers WHERE school_id = ${schoolId} AND status = 'active') AS teachers,
           (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id
             WHERE e.school_id = ${schoolId} AND s.status = 'active' AND e.academic_year_id = ${currentYear()}) AS enrolled`;
  const att = await sql<{ status: string; n: string }[]>`
    SELECT a.status, COUNT(*) AS n FROM attendance a JOIN enrollments e ON e.id = a.enrollment_id
    WHERE e.school_id = ${schoolId} AND a.date = ${today}::date GROUP BY a.status`;
  const a = Object.fromEntries(att.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
  const present = a.present ?? 0, late = a.late ?? 0, absent = a.absent ?? 0, excused = a.excused ?? 0;
  const boards = await transportBoards(schoolId, today);
  const all = boards.flatMap((b) => b.students);
  return {
    date: today,
    students: Number(counts.students), teachers: Number(counts.teachers),
    attendance: { enrolled: Number(counts.enrolled), present, late, absent, excused, recorded: present + late + absent + excused },
    transport: { students: all.length, pickedUp: all.filter((s) => s.picked_at).length, droppedOff: all.filter((s) => s.dropped_at).length, routes: boards.length },
    unreadMessages: await unreadMessages(schoolId),
  };
}

/* ───────── conversations ───────── */
export const staffConversations = (schoolId: string) =>
  sql<{ id: string; subject: string; last_message_at: Date; parent_name: string; phone: string; student_name: string | null; last_body: string | null; unread: string }[]>`
    SELECT c.id, c.subject, c.last_message_at, p.name AS parent_name, p.phone, s.full_name AS student_name,
      (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'parent' AND m.read_at IS NULL) AS unread
    FROM conversations c JOIN parents p ON p.id = c.parent_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.school_id = ${schoolId} ORDER BY c.last_message_at DESC LIMIT 200`;

export async function staffThread(schoolId: string, id: string) {
  const [c] = await sql<{ id: string; subject: string; parent_name: string; phone: string; student_name: string | null }[]>`
    SELECT c.id, c.subject, p.name AS parent_name, p.phone, s.full_name AS student_name
    FROM conversations c JOIN parents p ON p.id = c.parent_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.id = ${id} AND c.school_id = ${schoolId}`;
  if (!c) return null;
  await sql`UPDATE messages SET read_at = now() WHERE conversation_id = ${id} AND sender = 'parent' AND read_at IS NULL`;
  const messages = await sql<{ id: string; sender: string; sender_name: string; body: string; created_at: Date }[]>`
    SELECT id, sender, sender_name, body, created_at FROM messages WHERE conversation_id = ${id} ORDER BY created_at`;
  return { ...c, messages };
}

export async function staffReply(scope: SchoolScope, id: string, body: string) {
  const [c] = await sql<{ parent_id: string; subject: string }[]>`SELECT parent_id, subject FROM conversations WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!c) return false;
  await sql.begin(async (tx) => {
    await tx`INSERT INTO messages (conversation_id, sender, sender_name, body) VALUES (${id}, 'school', ${scope.name}, ${body})`;
    await tx`UPDATE conversations SET last_message_at = now() WHERE id = ${id}`;
    await audit(scope, 'create', 'message', id, `رد على رسالة ولي أمر بعنوان «${c.subject}» (من التطبيق)`, null, tx);
  });
  after(() => pushTo('parent', [c.parent_id], { title: scope.schoolName, body: `رد جديد: ${body.slice(0, 80)}`, data: { type: 'message', id } }));
  return true;
}

/* ───────── announcements ───────── */
export const staffGroups = (schoolId: string) =>
  sql<{ id: string; label: string }[]>`
    SELECT g.id, c.name || ' - ' || g.name AS label FROM class_groups g JOIN classes c ON c.id = g.class_id
    WHERE g.school_id = ${schoolId} AND g.academic_year_id = ${currentYear()} ORDER BY c.grade_level, c.track, g.name`;

export const staffAnnouncements = (schoolId: string) =>
  sql<{ id: string; title: string; body: string; created_at: Date; created_by_name: string; group_label: string | null; reads: string }[]>`
    SELECT a.id, a.title, a.body, a.created_at, a.created_by_name,
           CASE WHEN g.id IS NULL THEN NULL ELSE c.name || ' - ' || g.name END AS group_label,
           (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS reads
    FROM announcements a LEFT JOIN class_groups g ON g.id = a.class_group_id LEFT JOIN classes c ON c.id = g.class_id
    WHERE a.school_id = ${schoolId} ORDER BY a.created_at DESC LIMIT 100`;

export async function staffCreateAnnouncement(scope: SchoolScope, title: string, body: string, groupId: string | null) {
  const id = await sql.begin(async (tx) => {
    const [a] = await tx<{ id: string }[]>`
      INSERT INTO announcements (school_id, class_group_id, title, body, created_by_name)
      VALUES (${scope.schoolId}, ${groupId}, ${title}, ${body}, ${scope.name}) RETURNING id`;
    await audit(scope, 'create', 'announcement', a.id, `نشر إعلان «${title}»${groupId ? ' لشعبة محددة' : ' لكل المدرسة'} (من التطبيق)`, null, tx);
    return a.id;
  });
  after(async () => {
    const rows = await sql<{ parent_id: string }[]>`
      SELECT DISTINCT ps.parent_id FROM parent_students ps JOIN students s ON s.id = ps.student_id
      WHERE s.school_id = ${scope.schoolId} AND s.status = 'active'
        AND (${groupId}::uuid IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.class_group_id = ${groupId}::uuid))`;
    await pushTo('parent', rows.map((r) => r.parent_id), { title: scope.schoolName, body: title, data: { type: 'announcement', id } });
  });
  return id;
}

export async function staffDeleteAnnouncement(scope: SchoolScope, id: string) {
  const [a] = await sql<{ title: string }[]>`SELECT title FROM announcements WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!a) return false;
  await sql.begin(async (tx) => {
    await tx`DELETE FROM announcements WHERE id = ${id} AND school_id = ${scope.schoolId}`;
    await audit(scope, 'delete', 'announcement', id, `حذف الإعلان «${a.title}» (من التطبيق)`, null, tx);
  });
  return true;
}

/* ───────── student card scan ───────── */
export async function lookupStudent(schoolId: string, token: string) {
  const today = todayStr();
  const [s] = await sql<{
    id: string; full_name: string; status: string; address: string | null; guardian_phone: string | null; guardian_phone2: string | null;
    route_name: string | null; group_label: string | null; attendance_today: string | null;
  }[]>`
    SELECT s.id, s.full_name, s.status, s.address, s.guardian_phone, s.guardian_phone2, tr.name AS route_name,
      (SELECT c.name || ' - ' || g.name FROM enrollments e JOIN class_groups g ON g.id = e.class_group_id JOIN classes c ON c.id = g.class_id
        WHERE e.student_id = s.id AND e.academic_year_id = ${currentYear()}) AS group_label,
      (SELECT a.status FROM attendance a JOIN enrollments e ON e.id = a.enrollment_id
        WHERE e.student_id = s.id AND a.date = ${today}::date) AS attendance_today
    FROM students s LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
    WHERE s.qr_token = ${token} AND s.school_id = ${schoolId}`;
  if (!s) return null;
  const [parents, events] = await Promise.all([
    sql<{ name: string; phone: string; relation: string }[]>`
      SELECT p.name, p.phone, ps.relation FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = ${s.id} ORDER BY p.name`,
    sql<{ kind: string; occurred_at: Date }[]>`SELECT kind, occurred_at FROM transport_events WHERE student_id = ${s.id} AND event_date = ${today}::date`,
  ]);
  return { ...s, parents, pickedUpAt: events.find((e) => e.kind === 'picked_up')?.occurred_at ?? null, droppedOffAt: events.find((e) => e.kind === 'dropped_off')?.occurred_at ?? null };
}
