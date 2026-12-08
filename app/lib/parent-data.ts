import { sql } from './db';
import { SLOTS, defaultLabels, type Slot } from './grading';
import { todayStr } from './utils';
import type { Parent } from './parent-auth';

const currentYear = () => sql`(SELECT id FROM academic_years WHERE is_current)`;
const num = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

/* ───────── children ───────── */
export type Child = {
  id: string; full_name: string; status: string; school_id: string; school_name: string;
  enrollment_id: string | null; group_id: string | null; class_name: string | null; group_name: string | null;
  route_name: string | null; driver_name: string | null; driver_phone: string | null;
};

export const getChildren = (parentId: string) =>
  sql<Child[]>`
    SELECT s.id, s.full_name, s.status, sc.id AS school_id, sc.name AS school_name,
           e.id AS enrollment_id, g.id AS group_id, c.name AS class_name, g.name AS group_name,
           tr.name AS route_name, tr.driver_name, tr.driver_phone
    FROM parent_students ps
    JOIN students s ON s.id = ps.student_id
    JOIN schools sc ON sc.id = s.school_id AND sc.is_active
    LEFT JOIN enrollments e ON e.student_id = s.id AND e.academic_year_id = ${currentYear()}
    LEFT JOIN class_groups g ON g.id = e.class_group_id
    LEFT JOIN classes c ON c.id = g.class_id
    LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
    WHERE ps.parent_id = ${parentId}
    ORDER BY s.full_name`;

// A child of THIS parent (null otherwise)
export async function getChild(parentId: string, studentId: string) {
  return (await getChildren(parentId)).find((c) => c.id === studentId) ?? null;
}

/* ───────── grades ───────── */
type SubjectRow = {
  subject_id: string; name: string; part_of_subject_id: string | null; is_parent: boolean;
  max_total: number | null; pass_mark: number | null;
  oral_max: number | null; homework_max: number | null; activity_max: number | null; quiz_max: number | null;
  quiz2_max: number | null; exam_max: number | null; exam2_max: number | null; labels: Record<string, string> | null;
  semester1_total: string | null; semester2_total: string | null; final_total: string | null;
};
type ComponentRow = { subject_id: string; semester: number } & Record<Slot, string | null>;

export async function getGrades(enrollmentId: string) {
  const subjects = await sql<SubjectRow[]>`
    SELECT s.id AS subject_id, s.name, cu.part_of_subject_id,
      EXISTS (SELECT 1 FROM curriculum k WHERE k.academic_year_id = cu.academic_year_id
                AND k.class_id = cu.class_id AND k.part_of_subject_id = cu.subject_id) AS is_parent,
      COALESCE(gs.total_max, (SELECT MAX(g2.total_max) FROM curriculum k
          JOIN grading_schemes g2 ON g2.class_id = k.class_id AND g2.subject_id = k.subject_id
          WHERE k.academic_year_id = cu.academic_year_id AND k.class_id = cu.class_id AND k.part_of_subject_id = cu.subject_id)) AS max_total,
      COALESCE(gs.pass_mark, (SELECT MAX(g3.pass_mark) FROM curriculum k
          JOIN grading_schemes g3 ON g3.class_id = k.class_id AND g3.subject_id = k.subject_id
          WHERE k.academic_year_id = cu.academic_year_id AND k.class_id = cu.class_id AND k.part_of_subject_id = cu.subject_id)) AS pass_mark,
      gs.oral_max, gs.homework_max, gs.activity_max, gs.quiz_max, gs.quiz2_max, gs.exam_max, gs.exam2_max, gs.labels,
      sr.semester1_total, sr.semester2_total, sr.final_total
    FROM enrollments e
    JOIN curriculum cu ON cu.academic_year_id = e.academic_year_id AND cu.class_id = e.class_id
    JOIN subjects s ON s.id = cu.subject_id
    LEFT JOIN subjects par ON par.id = cu.part_of_subject_id
    LEFT JOIN grading_schemes gs ON gs.class_id = cu.class_id AND gs.subject_id = cu.subject_id
    LEFT JOIN subject_results sr ON sr.enrollment_id = e.id AND sr.subject_id = cu.subject_id
    WHERE e.id = ${enrollmentId}
    ORDER BY COALESCE(par.sort_order, s.sort_order), cu.part_of_subject_id IS NOT NULL, s.sort_order`;
  const comps = await sql<ComponentRow[]>`
    SELECT subject_id, semester, oral, homework, activity, quiz, quiz2, exam, exam2
    FROM grade_results WHERE enrollment_id = ${enrollmentId}`;

  const out = subjects.map((s) => {
    const maxes: Record<Slot, number | null> = {
      oral: s.oral_max, homework: s.homework_max, activity: s.activity_max, quiz: s.quiz_max,
      quiz2: s.quiz2_max, exam: s.exam_max, exam2: s.exam2_max,
    };
    const components = SLOTS.filter((k) => (maxes[k] ?? 0) > 0).map((k) => ({
      key: k,
      label: s.labels?.[k] || defaultLabels[k],
      max: maxes[k] as number,
      sem1: num(comps.find((c) => c.subject_id === s.subject_id && c.semester === 1)?.[k]),
      sem2: num(comps.find((c) => c.subject_id === s.subject_id && c.semester === 2)?.[k]),
    }));
    return {
      id: s.subject_id, name: s.name, partOf: s.part_of_subject_id, computed: s.is_parent,
      max: s.max_total, passMark: s.pass_mark,
      sem1: num(s.semester1_total), sem2: num(s.semester2_total), final: num(s.final_total),
      components,
    };
  });

  // Totals count top-level subjects with a scheme (parts of a computed subject are shown but not counted)
  const counted = out.filter((s) => !s.partOf && s.max);
  const maxSum = counted.reduce((a, s) => a + (s.max ?? 0), 0);
  const totalFor = (k: 'sem1' | 'sem2' | 'final') => {
    const vals = counted.map((s) => s[k]);
    const complete = counted.length > 0 && vals.every((v) => v !== null);
    const total = complete ? Math.round(vals.reduce<number>((a, v) => a + (v ?? 0), 0) * 100) / 100 : null;
    return { total, max: maxSum, percent: total === null || !maxSum ? null : Math.round((total / maxSum) * 1000) / 10, complete };
  };
  return { subjects: out, totals: { sem1: totalFor('sem1'), sem2: totalFor('sem2'), final: totalFor('final') } };
}

/* ───────── attendance ───────── */
export async function getAttendance(enrollmentId: string, month: string) {
  const from = `${month}-01`;
  const records = await sql<{ date: string; status: string; note: string | null }[]>`
    SELECT date::text AS date, status, note FROM attendance
    WHERE enrollment_id = ${enrollmentId} AND date >= ${from}::date AND date < (${from}::date + INTERVAL '1 month')
    ORDER BY date`;
  const counts = await sql<{ status: string; n: string }[]>`
    SELECT status, COUNT(*) AS n FROM attendance WHERE enrollment_id = ${enrollmentId} GROUP BY status`;
  const c = Object.fromEntries(counts.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
  const present = c.present ?? 0, late = c.late ?? 0, absent = c.absent ?? 0, excused = c.excused ?? 0;
  const total = present + late + absent + excused;
  return {
    month, records,
    summary: { present, late, absent, excused, total, rate: total ? Math.round(((present + late) / total) * 1000) / 10 : null },
  };
}

/* ───────── timetable ───────── */
export async function getTimetable(groupId: string, schoolId: string) {
  const [bell, entries] = await Promise.all([
    sql<{ position: number; kind: string; period_no: number | null; label: string; starts_at: string; ends_at: string; note: string | null }[]>`
      SELECT position, kind, period_no, label, to_char(starts_at, 'HH24:MI') AS starts_at, to_char(ends_at, 'HH24:MI') AS ends_at, note
      FROM bell_schedule WHERE school_id = ${schoolId} AND academic_year_id = ${currentYear()} ORDER BY position`,
    sql<{ day: number; period: number; subject: string; teacher: string }[]>`
      SELECT t.day_of_week AS day, t.period_no AS period, s.name AS subject, te.full_name AS teacher
      FROM timetable_entries t JOIN subjects s ON s.id = t.subject_id JOIN teachers te ON te.id = t.teacher_id
      WHERE t.class_group_id = ${groupId} AND t.school_id = ${schoolId}`,
  ]);
  return { bell, entries };
}

// 0 = Sunday … 4 = Thursday; null on the weekend
export const todayIndex = () => {
  const d = new Date(`${todayStr()}T00:00:00Z`).getUTCDay();
  return d <= 4 ? d : null;
};

/* ───────── announcements & events (visible to the parent's schools / groups) ───────── */
// An item is visible when the parent has a child in that school and (school-wide or the child is in that group)
const visibleAnnouncement = (parentId: string) => sql`
  EXISTS (SELECT 1 FROM parent_students ps JOIN students st ON st.id = ps.student_id
          WHERE ps.parent_id = ${parentId} AND st.school_id = a.school_id
            AND (a.class_group_id IS NULL OR EXISTS (
                 SELECT 1 FROM enrollments e WHERE e.student_id = st.id AND e.class_group_id = a.class_group_id)))`;
const visibleEvent = (parentId: string) => sql`
  EXISTS (SELECT 1 FROM parent_students ps JOIN students st ON st.id = ps.student_id
          WHERE ps.parent_id = ${parentId} AND st.school_id = ev.school_id
            AND (ev.class_group_id IS NULL OR EXISTS (
                 SELECT 1 FROM enrollments e WHERE e.student_id = st.id AND e.class_group_id = ev.class_group_id)))`;

export const listAnnouncements = (parentId: string) =>
  sql<{ id: string; title: string; body: string; created_at: Date; created_by_name: string; school_name: string; group_name: string | null; read: boolean }[]>`
    SELECT a.id, a.title, a.body, a.created_at, a.created_by_name, sc.name AS school_name, g.name AS group_name,
           (r.parent_id IS NOT NULL) AS read
    FROM announcements a
    JOIN schools sc ON sc.id = a.school_id
    LEFT JOIN class_groups g ON g.id = a.class_group_id
    LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.parent_id = ${parentId}
    WHERE ${visibleAnnouncement(parentId)}
    ORDER BY a.created_at DESC LIMIT 100`;

export async function markAnnouncementRead(parentId: string, id: string) {
  await sql`
    INSERT INTO announcement_reads (announcement_id, parent_id)
    SELECT a.id, ${parentId}::uuid FROM announcements a WHERE a.id = ${id} AND ${visibleAnnouncement(parentId)}
    ON CONFLICT DO NOTHING`;
}

export const listEvents = (parentId: string) =>
  sql<{ id: string; title: string; description: string | null; kind: string; starts_on: string; ends_on: string; school_name: string; group_name: string | null }[]>`
    SELECT ev.id, ev.title, ev.description, ev.kind, ev.starts_on::text AS starts_on, ev.ends_on::text AS ends_on,
           sc.name AS school_name, g.name AS group_name
    FROM school_events ev
    JOIN schools sc ON sc.id = ev.school_id
    LEFT JOIN class_groups g ON g.id = ev.class_group_id
    WHERE ev.ends_on >= ((now() AT TIME ZONE 'Asia/Damascus')::date - 7) AND ${visibleEvent(parentId)}
    ORDER BY ev.starts_on, ev.title LIMIT 100`;

export async function unreadCounts(parentId: string) {
  const [a] = await sql<{ n: string }[]>`
    SELECT COUNT(*) AS n FROM announcements a
    WHERE ${visibleAnnouncement(parentId)}
      AND NOT EXISTS (SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.parent_id = ${parentId})`;
  const [m] = await sql<{ n: string }[]>`
    SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.parent_id = ${parentId} AND m.sender = 'school' AND m.read_at IS NULL`;
  return { announcements: Number(a.n), messages: Number(m.n) };
}

/* ───────── conversations ───────── */
export const listConversations = (parentId: string) =>
  sql<{ id: string; subject: string; last_message_at: Date; school_name: string; student_name: string | null; last_body: string | null; unread: string }[]>`
    SELECT c.id, c.subject, c.last_message_at, sc.name AS school_name, s.full_name AS student_name,
      (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'school' AND m.read_at IS NULL) AS unread
    FROM conversations c JOIN schools sc ON sc.id = c.school_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.parent_id = ${parentId} ORDER BY c.last_message_at DESC LIMIT 100`;

export async function getConversation(parentId: string, id: string) {
  const [c] = await sql<{ id: string; subject: string; school_name: string; student_name: string | null }[]>`
    SELECT c.id, c.subject, sc.name AS school_name, s.full_name AS student_name
    FROM conversations c JOIN schools sc ON sc.id = c.school_id LEFT JOIN students s ON s.id = c.student_id
    WHERE c.id = ${id} AND c.parent_id = ${parentId}`;
  if (!c) return null;
  await sql`UPDATE messages SET read_at = now() WHERE conversation_id = ${id} AND sender = 'school' AND read_at IS NULL`;
  const messages = await sql<{ id: string; sender: string; sender_name: string; body: string; created_at: Date }[]>`
    SELECT id, sender, sender_name, body, created_at FROM messages WHERE conversation_id = ${id} ORDER BY created_at`;
  return { ...c, messages };
}

export async function getTransportToday(studentId: string) {
  const rows = await sql<{ kind: string; occurred_at: Date }[]>`
    SELECT kind, occurred_at FROM transport_events
    WHERE student_id = ${studentId} AND event_date = ((now() AT TIME ZONE 'Asia/Damascus')::date)`;
  return {
    pickedUpAt: rows.find((r) => r.kind === 'picked_up')?.occurred_at ?? null,
    droppedOffAt: rows.find((r) => r.kind === 'dropped_off')?.occurred_at ?? null,
  };
}

export async function createConversation(parent: Parent, studentId: string, subject: string, body: string) {
  return sql.begin(async (tx) => {
    const [st] = await tx<{ school_id: string }[]>`
      SELECT s.school_id FROM parent_students ps JOIN students s ON s.id = ps.student_id
      WHERE ps.parent_id = ${parent.id} AND s.id = ${studentId}`;
    if (!st) return null;
    const [c] = await tx<{ id: string }[]>`
      INSERT INTO conversations (school_id, parent_id, student_id, subject) VALUES (${st.school_id}, ${parent.id}, ${studentId}, ${subject}) RETURNING id`;
    await tx`INSERT INTO messages (conversation_id, sender, sender_name, body) VALUES (${c.id}, 'parent', ${parent.name}, ${body})`;
    return { id: c.id, schoolId: st.school_id };
  });
}

export async function sendParentMessage(parent: Parent, conversationId: string, body: string) {
  return sql.begin(async (tx) => {
    const [c] = await tx<{ school_id: string; subject: string }[]>`SELECT school_id, subject FROM conversations WHERE id = ${conversationId} AND parent_id = ${parent.id}`;
    if (!c) return null;
    await tx`INSERT INTO messages (conversation_id, sender, sender_name, body) VALUES (${conversationId}, 'parent', ${parent.name}, ${body})`;
    await tx`UPDATE conversations SET last_message_at = now() WHERE id = ${conversationId}`;
    return { schoolId: c.school_id, subject: c.subject };
  });
}
