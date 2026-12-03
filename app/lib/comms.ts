import { sql } from './db';
import { requireSchool } from './session';

// School-side queries for the parents' app features (all scoped to the signed-in user's school)
const sid = async () => (await requireSchool()).schoolId;

/* ───────── parents ───────── */
export async function fetchParents(query: string) {
  const sch = await sid();
  const q = `%${query}%`;
  return sql<{ id: string; name: string; phone: string; is_active: boolean; last_login_at: Date | null; must_change_password: boolean; children: string[] }[]>`
    SELECT p.id, p.name, p.phone, p.is_active, p.last_login_at, p.must_change_password,
      COALESCE((SELECT array_agg(s.full_name::text ORDER BY s.full_name) FROM parent_students ps JOIN students s ON s.id = ps.student_id
                WHERE ps.parent_id = p.id AND s.school_id = ${sch}), '{}'::text[]) AS children
    FROM parents p
    WHERE EXISTS (SELECT 1 FROM parent_students ps JOIN students s ON s.id = ps.student_id WHERE ps.parent_id = p.id AND s.school_id = ${sch})
      AND (p.name ILIKE ${q} OR p.phone ILIKE ${q})
    ORDER BY p.name`;
}

// A parent with at least one child in this school; `exclusive` = all children are in this school (safe to edit/disable)
export async function fetchParent(id: string) {
  const sch = await sid();
  const [p] = await sql<{ id: string; name: string; phone: string; email: string | null; is_active: boolean; exclusive: boolean }[]>`
    SELECT p.id, p.name, p.phone, p.email, p.is_active,
           NOT EXISTS (SELECT 1 FROM parent_students ps JOIN students s ON s.id = ps.student_id
                       WHERE ps.parent_id = p.id AND s.school_id <> ${sch}) AS exclusive
    FROM parents p
    WHERE p.id = ${id}
      AND EXISTS (SELECT 1 FROM parent_students ps JOIN students s ON s.id = ps.student_id WHERE ps.parent_id = p.id AND s.school_id = ${sch})`;
  return p;
}

export async function fetchParentChildren(parentId: string) {
  const sch = await sid();
  return sql<{ id: string; full_name: string; relation: string; group_label: string | null }[]>`
    SELECT s.id, s.full_name, ps.relation,
           (SELECT c.name || ' - ' || g.name FROM enrollments e JOIN class_groups g ON g.id = e.class_group_id JOIN classes c ON c.id = g.class_id
            WHERE e.student_id = s.id AND e.academic_year_id = (SELECT id FROM academic_years WHERE is_current)) AS group_label
    FROM parent_students ps JOIN students s ON s.id = ps.student_id
    WHERE ps.parent_id = ${parentId} AND s.school_id = ${sch} ORDER BY s.full_name`;
}

export async function fetchLinkableStudents(parentId: string | null) {
  const sch = await sid();
  return sql<{ id: string; full_name: string }[]>`
    SELECT s.id, s.full_name FROM students s
    WHERE s.school_id = ${sch} AND s.status = 'active'
      AND (${parentId}::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.student_id = s.id AND ps.parent_id = ${parentId}::uuid))
    ORDER BY s.full_name`;
}

/* ───────── announcements & events ───────── */
export async function fetchAnnouncements() {
  const sch = await sid();
  return sql<{ id: string; title: string; body: string; created_at: Date; created_by_name: string; group_label: string | null; reads: string }[]>`
    SELECT a.id, a.title, a.body, a.created_at, a.created_by_name,
           CASE WHEN g.id IS NULL THEN NULL ELSE c.name || ' - ' || g.name END AS group_label,
           (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS reads
    FROM announcements a LEFT JOIN class_groups g ON g.id = a.class_group_id LEFT JOIN classes c ON c.id = g.class_id
    WHERE a.school_id = ${sch} ORDER BY a.created_at DESC LIMIT 100`;
}

export async function fetchEvents() {
  const sch = await sid();
  return sql<{ id: string; title: string; kind: string; starts_on: string; ends_on: string; group_label: string | null }[]>`
    SELECT ev.id, ev.title, ev.kind, ev.starts_on::text AS starts_on, ev.ends_on::text AS ends_on,
           CASE WHEN g.id IS NULL THEN NULL ELSE c.name || ' - ' || g.name END AS group_label
    FROM school_events ev LEFT JOIN class_groups g ON g.id = ev.class_group_id LEFT JOIN classes c ON c.id = g.class_id
    WHERE ev.school_id = ${sch} ORDER BY ev.starts_on DESC LIMIT 200`;
}

export async function fetchEvent(id: string) {
  const sch = await sid();
  const [e] = await sql<{ id: string; title: string; description: string | null; kind: string; starts_on: string; ends_on: string; class_group_id: string | null }[]>`
    SELECT id, title, description, kind, starts_on::text AS starts_on, ends_on::text AS ends_on, class_group_id
    FROM school_events WHERE id = ${id} AND school_id = ${sch}`;
  return e;
}

/* ───────── conversations ───────── */
export async function fetchConversations() {
  const sch = await sid();
  return sql<{ id: string; subject: string; last_message_at: Date; parent_name: string; phone: string; student_name: string | null; last_body: string | null; unread: string }[]>`
    SELECT c.id, c.subject, c.last_message_at, p.name AS parent_name, p.phone, s.full_name AS student_name,
      (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'parent' AND m.read_at IS NULL) AS unread
    FROM conversations c JOIN parents p ON p.id = c.parent_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.school_id = ${sch} ORDER BY c.last_message_at DESC LIMIT 200`;
}

// Opening a thread marks the parent's messages as read
export async function fetchThread(id: string) {
  const sch = await sid();
  const [c] = await sql<{ id: string; subject: string; parent_name: string; phone: string; student_name: string | null }[]>`
    SELECT c.id, c.subject, p.name AS parent_name, p.phone, s.full_name AS student_name
    FROM conversations c JOIN parents p ON p.id = c.parent_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.id = ${id} AND c.school_id = ${sch}`;
  if (!c) return null;
  await sql`UPDATE messages SET read_at = now() WHERE conversation_id = ${id} AND sender = 'parent' AND read_at IS NULL`;
  const messages = await sql<{ id: string; sender: string; sender_name: string; body: string; created_at: Date }[]>`
    SELECT id, sender, sender_name, body, created_at FROM messages WHERE conversation_id = ${id} ORDER BY created_at`;
  return { ...c, messages };
}
