import { sql } from '@/app/lib/db';
import { json, withStaff } from '@/app/lib/api-auth';

// Education director only: overview of all schools
export const GET = withStaff(async (_req, s) => {
  if (s.role !== 'education_director') return json({ error: 'forbidden' }, 403);
  const rows = await sql<{ id: string; name: string; gender: string; is_active: boolean; director: string | null; students: string; teachers: string }[]>`
    SELECT sc.id, sc.name, sc.gender, sc.is_active, d.name AS director,
           (SELECT COUNT(*) FROM students st WHERE st.school_id = sc.id AND st.status = 'active') AS students,
           (SELECT COUNT(*) FROM teachers t WHERE t.school_id = sc.id AND t.status = 'active') AS teachers
    FROM schools sc LEFT JOIN users d ON d.school_id = sc.id AND d.role = 'school_director' ORDER BY sc.name`;
  return json({ schools: rows.map((r) => ({ id: r.id, name: r.name, type: r.gender, active: r.is_active, director: r.director, students: Number(r.students), teachers: Number(r.teachers) })) });
}, { schoolStaffOnly: false });
