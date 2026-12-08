import { after } from 'next/server';
import { sql } from './db';
import { pushTo, pushToStaff } from './push';
import { todayStr } from './utils';

export type Kind = 'picked_up' | 'dropped_off';
export const QR_PREFIX = 'shq1:';

// 'shq1:<token>' (what the printed QR contains) or a bare token
export const parseQr = (code: string) => {
  const t = code.trim();
  const token = t.startsWith(QR_PREFIX) ? t.slice(QR_PREFIX.length) : t;
  return /^[0-9a-f]{32}$/i.test(token) ? token.toLowerCase() : null;
};

const clock = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Damascus' }).format(d);

/* ───────── recording a scan ───────── */
export async function recordTransportEvent(a: {
  schoolId: string; schoolName: string; routeId: string; routeName: string;
  student: { id: string; name: string }; driverId: string | null; kind: Kind; method: 'qr' | 'manual';
}) {
  const [e] = await sql<{ occurred_at: Date }[]>`
    INSERT INTO transport_events (school_id, route_id, student_id, driver_id, kind, method)
    VALUES (${a.schoolId}, ${a.routeId}, ${a.student.id}, ${a.driverId}, ${a.kind}, ${a.method})
    ON CONFLICT (student_id, kind, event_date) DO NOTHING RETURNING occurred_at`;
  if (!e) {
    const [prev] = await sql<{ occurred_at: Date }[]>`
      SELECT occurred_at FROM transport_events
      WHERE student_id = ${a.student.id} AND kind = ${a.kind} AND event_date = ((now() AT TIME ZONE 'Asia/Damascus')::date)`;
    return { status: 'duplicate' as const, at: prev?.occurred_at ?? new Date() };
  }
  const time = clock(e.occurred_at);
  const parentText = a.kind === 'picked_up'
    ? `ركب «${a.student.name}» الحافلة من محطته وهو في طريقه إلى المدرسة (${time})`
    : `وصل «${a.student.name}» إلى محطته بعد انتهاء الدوام - انصراف (${time})`;
  const staffText = a.kind === 'picked_up'
    ? `خط ${a.routeName}: استُلم «${a.student.name}» من محطته (${time})`
    : `خط ${a.routeName}: أُنزل «${a.student.name}» عند محطته - انصراف (${time})`;
  after(async () => {
    const parents = await sql<{ parent_id: string }[]>`SELECT parent_id FROM parent_students WHERE student_id = ${a.student.id}`;
    await pushTo('parent', parents.map((p) => p.parent_id), { title: a.schoolName, body: parentText, data: { type: 'transport', studentId: a.student.id } });
    await pushToStaff(a.schoolId, 'transport', { title: 'حركة النقل', body: staffText, data: { type: 'transport' } });
  });
  return { status: 'recorded' as const, at: e.occurred_at };
}

/* ───────── boards (driver / staff / dashboard) ───────── */
export type BoardStudent = { id: string; name: string; address: string | null; phone: string | null; picked_at: Date | null; dropped_at: Date | null };

export const routeStudents = (schoolId: string, routeId: string, date = todayStr()) =>
  sql<BoardStudent[]>`
    SELECT s.id, s.full_name AS name, s.address, s.guardian_phone AS phone, pe.occurred_at AS picked_at, de.occurred_at AS dropped_at
    FROM students s
    LEFT JOIN transport_events pe ON pe.student_id = s.id AND pe.kind = 'picked_up' AND pe.event_date = ${date}::date
    LEFT JOIN transport_events de ON de.student_id = s.id AND de.kind = 'dropped_off' AND de.event_date = ${date}::date
    WHERE s.school_id = ${schoolId} AND s.transport_route_id = ${routeId} AND s.status = 'active'
    ORDER BY s.full_name`;

export async function transportBoards(schoolId: string, date = todayStr()) {
  const routes = await sql<{ id: string; name: string; driver_name: string; driver_phone: string | null }[]>`
    SELECT id, name, driver_name, driver_phone FROM transport_routes WHERE school_id = ${schoolId} ORDER BY name`;
  return Promise.all(routes.map(async (r) => ({ ...r, students: await routeStudents(schoolId, r.id, date) })));
}
