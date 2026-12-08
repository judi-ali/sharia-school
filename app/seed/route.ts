import bcrypt from 'bcrypt';
import { sql } from '../lib/db';
import { schema, dropAll } from '../lib/schema';
import {
  academicYear, admin, educationDirector, schoolDirector, classes, subjects, gradingSchemes, compositeSubjects, defaultBellSchedule,
} from '../lib/placeholder-data';
import {
  school, students, groups, attendance, transportRoutes, classRequests, inventory, textbooks,
  teachers, teachingAssignments, timetable,
} from '../lib/school-data';

const GRADE = 'السابع'; // the only class opened so far

export async function GET(request: Request) {
  // Protect the route: /seed?secret=<SEED_SECRET>   (add &reset=1 to drop and rebuild all tables)
  const url = new URL(request.url);
  if (!process.env.SEED_SECRET || url.searchParams.get('secret') !== process.env.SEED_SECRET) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const report = await sql.begin(async (tx) => {
      if (url.searchParams.get('reset') === '1') await tx.unsafe(dropAll);
      await tx.unsafe(schema);

      // 1. Accounts, academic year, the school and its bell schedule
      const hash = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? admin.password, 10);
      await tx`INSERT INTO users (name, email, password, role) VALUES (${educationDirector.name}, ${educationDirector.email}, ${hash}, 'education_director')
               ON CONFLICT (email) DO NOTHING`;
      await tx`
        INSERT INTO academic_years (name, start_date, end_date, is_current, periods_per_day, period_minutes, school_days_per_week)
        VALUES (${academicYear.name}, ${academicYear.start_date}, ${academicYear.end_date}, TRUE,
                ${academicYear.periods_per_day}, ${academicYear.period_minutes}, ${academicYear.school_days_per_week})
        ON CONFLICT (name) DO NOTHING`;
      await tx`INSERT INTO schools (name, gender) VALUES (${school.name}, ${school.gender}) ON CONFLICT (name) DO NOTHING`;
      const [{ id: schoolId }] = await tx`SELECT id FROM schools WHERE name = ${school.name}`;
      await tx`INSERT INTO users (name, email, password, role, school_id) VALUES (${schoolDirector.name}, ${schoolDirector.email}, ${hash}, 'school_director', ${schoolId})
               ON CONFLICT (email) DO NOTHING`;
      await tx`INSERT INTO users (name, email, password, role, school_id) VALUES (${admin.name}, ${admin.email}, ${hash}, 'school_admin', ${schoolId})
               ON CONFLICT (email) DO NOTHING`;
      await tx`
        INSERT INTO bell_schedule (school_id, academic_year_id, position, kind, period_no, label, starts_at, ends_at, note)
        SELECT ${schoolId}::uuid, y.id, r.position, r.kind, r.period_no, r.label, r.starts_at::time, r.ends_at::time, r.note
        FROM jsonb_to_recordset(${tx.json(defaultBellSchedule)})
          AS r(position int, kind text, period_no int, label text, starts_at text, ends_at text, note text)
        JOIN academic_years y ON y.name = ${academicYear.name}
        ON CONFLICT DO NOTHING`;

      // 2. Classes (all levels of the plan) — class groups only where the school opened them
      await tx`INSERT INTO classes ${tx(classes, 'name', 'grade_level', 'track')} ON CONFLICT (name) DO NOTHING`;
      for (const g of groups) {
        await tx`
          INSERT INTO class_groups (school_id, class_id, academic_year_id, name)
          SELECT ${schoolId}::uuid, c.id, y.id, ${g}::text FROM classes c, academic_years y
          WHERE c.name = ${GRADE} AND y.name = ${academicYear.name}
          ON CONFLICT DO NOTHING`;
      }

      // 3. Subjects, curriculum (official plan, incl. computed Social Studies), grading schemes
      const subjectRows = subjects.map((s, i) => ({ ...s, sort_order: i + 1 }));
      await tx`INSERT INTO subjects ${tx(subjectRows, 'name', 'category', 'sort_order')} ON CONFLICT (name) DO NOTHING`;
      const plan = [
        ...classes.flatMap((c) =>
          subjects.filter((s) => s.periods[c.plan] > 0)
            .map((s) => ({ cls: c.name, subject: s.name, periods: s.periods[c.plan], part_of: null as string | null })),
        ),
        ...compositeSubjects.classes.flatMap((cls) =>
          compositeSubjects.parts.map((subject) => ({ cls, subject, periods: 0, part_of: compositeSubjects.parent as string | null })),
        ),
      ];
      await tx`
        INSERT INTO curriculum (academic_year_id, class_id, subject_id, weekly_periods, part_of_subject_id)
        SELECT y.id, c.id, s.id, r.periods, p.id
        FROM jsonb_to_recordset(${tx.json(plan)}) AS r(cls text, subject text, periods int, part_of text)
        JOIN classes c ON c.name = r.cls JOIN subjects s ON s.name = r.subject
        JOIN academic_years y ON y.name = ${academicYear.name}
        LEFT JOIN subjects p ON p.name = r.part_of
        ON CONFLICT DO NOTHING`;

      const schemeRows = gradingSchemes.map((g) => ({
        cls: g.cls, subject: g.subject, oral: g.oral, homework: g.homework, activity: g.activity, quiz: g.quiz,
        quiz2: g.quiz2, exam: g.exam, exam2: g.exam2, total: g.total, pass_mark: g.pass_mark, provisional: g.provisional, labels: g.labels,
      }));
      const [{ n }] = await tx`
        SELECT COUNT(*)::int AS n FROM jsonb_to_recordset(${tx.json(schemeRows)}) AS r(cls text, subject text)
        JOIN classes c ON c.name = r.cls JOIN subjects s ON s.name = r.subject`;
      if (n !== schemeRows.length) throw new Error('A grading scheme refers to an unknown class or subject.');
      await tx`
        INSERT INTO grading_schemes (class_id, subject_id, oral_max, homework_max, activity_max, quiz_max, quiz2_max,
                                     exam_max, exam2_max, total_max, pass_mark, is_provisional, labels)
        SELECT c.id, s.id, r.oral, r.homework, r.activity, r.quiz, r.quiz2, r.exam, r.exam2, r.total, r.pass_mark, r.provisional, r.labels
        FROM jsonb_to_recordset(${tx.json(schemeRows)})
          AS r(cls text, subject text, oral int, homework int, activity int, quiz int, quiz2 int, exam int, exam2 int,
               total int, pass_mark int, provisional boolean, labels jsonb)
        JOIN classes c ON c.name = r.cls JOIN subjects s ON s.name = r.subject
        ON CONFLICT DO NOTHING`;

      // 4. Teachers, buses, students (+ enrollment, bus), teaching assignments
      await tx`
        INSERT INTO teachers (school_id, full_name)
        SELECT ${schoolId}::uuid, r.full_name FROM jsonb_array_elements_text(${tx.json(teachers)}) AS r(full_name)
        WHERE NOT EXISTS (SELECT 1 FROM teachers t WHERE t.school_id = ${schoolId}::uuid AND t.full_name = r.full_name)`;
      await tx`
        INSERT INTO transport_routes (school_id, name, driver_name, driver_phone)
        SELECT ${schoolId}::uuid, r.name, r.driver_name, r.driver_phone
        FROM jsonb_to_recordset(${tx.json(transportRoutes)}) AS r(name text, driver_name text, driver_phone text)
        WHERE NOT EXISTS (SELECT 1 FROM transport_routes t WHERE t.school_id = ${schoolId}::uuid AND t.name = r.name)`;

      // bus drivers (app accounts): temporary password = SEED_ADMIN_PASSWORD, changed at first login
      await tx`
        INSERT INTO drivers (school_id, name, phone, password)
        SELECT ${schoolId}::uuid, r.driver_name, r.driver_phone, ${hash}
        FROM jsonb_to_recordset(${tx.json(transportRoutes)}) AS r(name text, driver_name text, driver_phone text)
        WHERE r.driver_phone IS NOT NULL ON CONFLICT (phone) DO NOTHING`;
      await tx`
        UPDATE transport_routes t SET driver_id = d.id FROM drivers d
        WHERE t.school_id = ${schoolId}::uuid AND d.school_id = t.school_id AND d.phone = t.driver_phone AND t.driver_id IS NULL`;

      const studentRows = students.map((s) => ({ ...s, route_name: s.route === null ? null : transportRoutes[s.route].name }));
      await tx`
        INSERT INTO students (school_id, full_name, status, registration_status, missing_documents, address,
                              guardian_phone, guardian_phone2, transport_route_id)
        SELECT ${schoolId}::uuid, r.full_name, r.status, r.registration_status, r.missing_documents, r.address,
               r.guardian_phone, r.guardian_phone2, tr.id
        FROM jsonb_to_recordset(${tx.json(studentRows)})
          AS r(full_name text, status text, registration_status text, missing_documents text, address text,
               guardian_phone text, guardian_phone2 text, route_name text)
        LEFT JOIN transport_routes tr ON tr.name = r.route_name AND tr.school_id = ${schoolId}::uuid
        WHERE NOT EXISTS (SELECT 1 FROM students s WHERE s.school_id = ${schoolId}::uuid AND s.full_name = r.full_name)`;
      await tx`
        INSERT INTO enrollments (school_id, student_id, class_group_id, academic_year_id, class_id)
        SELECT g.school_id, st.id, g.id, g.academic_year_id, g.class_id
        FROM jsonb_to_recordset(${tx.json(studentRows)}) AS r(full_name text, grp text)
        JOIN students st ON st.full_name = r.full_name AND st.school_id = ${schoolId}::uuid
        JOIN classes c ON c.name = ${GRADE}
        JOIN class_groups g ON g.class_id = c.id AND g.name = r.grp AND g.school_id = ${schoolId}::uuid
        JOIN academic_years y ON y.id = g.academic_year_id AND y.is_current
        ON CONFLICT DO NOTHING`;
      await tx`
        INSERT INTO teaching_assignments (school_id, teacher_id, class_group_id, academic_year_id, class_id, subject_id)
        SELECT g.school_id, t.id, g.id, g.academic_year_id, g.class_id, s.id
        FROM jsonb_to_recordset(${tx.json(teachingAssignments)}) AS r(subject text, teacher text)
        JOIN teachers t ON t.full_name = r.teacher AND t.school_id = ${schoolId}::uuid
        JOIN subjects s ON s.name = r.subject
        JOIN classes c ON c.name = ${GRADE}
        JOIN class_groups g ON g.class_id = c.id AND g.school_id = ${schoolId}::uuid
        JOIN academic_years y ON y.id = g.academic_year_id AND y.is_current
        ON CONFLICT DO NOTHING`;

      // 5. Weekly timetable (each slot needs an assignment: composite FK)
      await tx`
        INSERT INTO timetable_entries (school_id, class_group_id, academic_year_id, day_of_week, period_no, subject_id, teacher_id)
        SELECT g.school_id, g.id, g.academic_year_id, r.day, r.period, s.id, ta.teacher_id
        FROM jsonb_to_recordset(${tx.json(timetable)}) AS r(grp text, day int, period int, subject text)
        JOIN classes c ON c.name = ${GRADE}
        JOIN class_groups g ON g.class_id = c.id AND g.name = r.grp AND g.school_id = ${schoolId}::uuid
        JOIN subjects s ON s.name = r.subject
        JOIN teaching_assignments ta ON ta.class_group_id = g.id AND ta.subject_id = s.id
        ON CONFLICT DO NOTHING`;

      // 6. Attendance from the school's sheets (م present, غ absent, خ excused)
      await tx`
        INSERT INTO attendance (enrollment_id, date, status)
        SELECT e.id, r.on_date::date, r.status
        FROM jsonb_to_recordset(${tx.json(attendance)}) AS r(student text, on_date text, status text)
        JOIN students st ON st.full_name = r.student AND st.school_id = ${schoolId}::uuid
        JOIN enrollments e ON e.student_id = st.id
        ON CONFLICT DO NOTHING`;

      // 7. Textbooks, class-opening requests, inventory
      await tx`
        INSERT INTO textbooks (class_id, subject_id, title)
        SELECT c.id, s.id, r.title
        FROM jsonb_to_recordset(${tx.json(textbooks)}) AS r(title text, subject text)
        JOIN classes c ON c.name = ${GRADE}
        LEFT JOIN subjects s ON s.name = r.subject
        ON CONFLICT DO NOTHING`;
      await tx`
        INSERT INTO class_requests (school_id, class_id, full_name, phone, status)
        SELECT ${schoolId}::uuid, c.id, r.full_name, r.phone, r.status
        FROM jsonb_to_recordset(${tx.json(classRequests)}) AS r(cls text, full_name text, phone text, status text)
        JOIN classes c ON c.name = r.cls
        WHERE NOT EXISTS (SELECT 1 FROM class_requests q WHERE q.school_id = ${schoolId}::uuid AND q.class_id = c.id AND q.full_name = r.full_name)`;
      await tx`
        INSERT INTO inventory_items (school_id, name, unit, quantity, condition)
        SELECT ${schoolId}::uuid, r.name, r.unit, r.quantity, r.condition
        FROM jsonb_to_recordset(${tx.json(inventory)}) AS r(name text, unit text, quantity int, condition text)
        WHERE NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.school_id = ${schoolId}::uuid AND i.name = r.name AND i.unit IS NOT DISTINCT FROM r.unit)`;

      // 8. DEMO for the parents' app: one parent (phone 0999000000) with two children, a welcome announcement and an event.
      //    Delete the demo parent before going live. Add &demo=1 to the seed URL to also create sample semester-1 grades for them.
      const demoKids = [students.find((s) => s.grp === groups[0])!.full_name, students.find((s) => s.grp === groups[1])!.full_name];
      await tx`INSERT INTO parents (name, phone, password, must_change_password) VALUES ('ولي أمر تجريبي', '0999000000', ${hash}, FALSE)
               ON CONFLICT (phone) DO NOTHING`;
      await tx`
        INSERT INTO parent_students (parent_id, student_id, relation)
        SELECT p.id, s.id, 'guardian' FROM parents p
        JOIN students s ON s.school_id = ${schoolId}::uuid AND s.full_name IN (SELECT jsonb_array_elements_text(${tx.json(demoKids)}))
        WHERE p.phone = '0999000000' ON CONFLICT DO NOTHING`;
      await tx`
        INSERT INTO announcements (school_id, title, body, created_by_name)
        SELECT ${schoolId}::uuid, 'مرحباً بكم في تطبيق أولياء الأمور',
               'يمكنكم من هذا التطبيق متابعة الحضور والعلامات والجدول الأسبوعي لأبنائكم، والتواصل مع إدارة المدرسة.', ${schoolDirector.name}
        WHERE NOT EXISTS (SELECT 1 FROM announcements WHERE school_id = ${schoolId}::uuid)`;
      await tx`
        INSERT INTO school_events (school_id, title, description, kind, starts_on, ends_on)
        SELECT ${schoolId}::uuid, 'اجتماع أولياء الأمور', 'اجتماع عام في قاعة المدرسة.', 'meeting',
               (now() AT TIME ZONE 'Asia/Damascus')::date + 14, (now() AT TIME ZONE 'Asia/Damascus')::date + 14
        WHERE NOT EXISTS (SELECT 1 FROM school_events WHERE school_id = ${schoolId}::uuid)`;
      if (url.searchParams.get('demo') === '1') {
        await tx`
          INSERT INTO grades (enrollment_id, academic_year_id, class_id, subject_id, semester, oral, homework, activity, quiz, quiz2, exam, exam2)
          SELECT e.id, e.academic_year_id, e.class_id, cu.subject_id, 1,
            CASE WHEN gs.oral_max     > 0 THEN ROUND(gs.oral_max     * (0.60 + ((x.h / 1)  % 35)::numeric / 100), 2) END,
            CASE WHEN gs.homework_max > 0 THEN ROUND(gs.homework_max * (0.60 + ((x.h / 3)  % 35)::numeric / 100), 2) END,
            CASE WHEN gs.activity_max > 0 THEN ROUND(gs.activity_max * (0.60 + ((x.h / 7)  % 35)::numeric / 100), 2) END,
            CASE WHEN gs.quiz_max     > 0 THEN ROUND(gs.quiz_max     * (0.60 + ((x.h / 11) % 35)::numeric / 100), 2) END,
            CASE WHEN gs.quiz2_max    > 0 THEN ROUND(gs.quiz2_max    * (0.60 + ((x.h / 13) % 35)::numeric / 100), 2) END,
            CASE WHEN gs.exam_max     > 0 THEN ROUND(gs.exam_max     * (0.60 + ((x.h / 17) % 35)::numeric / 100), 2) END,
            CASE WHEN gs.exam2_max    > 0 THEN ROUND(gs.exam2_max    * (0.60 + ((x.h / 19) % 35)::numeric / 100), 2) END
          FROM enrollments e
          JOIN students st ON st.id = e.student_id AND st.school_id = ${schoolId}::uuid
                          AND st.full_name IN (SELECT jsonb_array_elements_text(${tx.json(demoKids)}))
          JOIN curriculum cu ON cu.academic_year_id = e.academic_year_id AND cu.class_id = e.class_id
          JOIN grading_schemes gs ON gs.class_id = cu.class_id AND gs.subject_id = cu.subject_id
          CROSS JOIN LATERAL (SELECT abs(hashtext(e.id::text || cu.subject_id::text)) AS h) x
          WHERE NOT EXISTS (SELECT 1 FROM curriculum k WHERE k.academic_year_id = cu.academic_year_id
                              AND k.class_id = cu.class_id AND k.part_of_subject_id = cu.subject_id)
          ON CONFLICT DO NOTHING`;
      }

      // 9. Self-checks
      const bad = await tx`
        SELECT c.name, l.total_periods FROM class_weekly_load l
        JOIN classes c ON c.id = l.class_id JOIN academic_years y ON y.id = l.academic_year_id
        WHERE l.total_periods <> y.periods_per_day * y.school_days_per_week`;
      if (bad.length > 0) throw new Error('Weekly periods do not add up: ' + JSON.stringify(bad));
      const gaps = await tx`
        SELECT g.name AS grp, s.name AS subject, l.planned, l.scheduled
        FROM timetable_load l JOIN class_groups g ON g.id = l.class_group_id JOIN subjects s ON s.id = l.subject_id
        WHERE l.scheduled <> l.planned`;
      if (gaps.length > 0) throw new Error('Timetable differs from the plan: ' + JSON.stringify(gaps));

      const noScheme = await tx`
        SELECT c.name AS cls, s.name AS subject FROM curriculum_without_scheme m
        JOIN classes c ON c.id = m.class_id JOIN subjects s ON s.id = m.subject_id`;
      const [{ provisional }] = await tx`SELECT COUNT(*)::int AS provisional FROM grading_schemes WHERE is_provisional`;
      const [counts] = await tx`
        SELECT (SELECT COUNT(*) FROM students)::int AS students, (SELECT COUNT(*) FROM attendance)::int AS attendance,
               (SELECT COUNT(*) FROM timetable_entries)::int AS timetable_slots`;
      return { ...counts, provisional_schemes: provisional, subjects_without_scheme: noScheme.length,
        accounts: [educationDirector.email, schoolDirector.email, admin.email], parent_app_demo_login: '0999000000', driver_logins: transportRoutes.map((t) => t.driver_phone) };
    });

    return Response.json({ message: 'Database seeded successfully', ...report });
  } catch (error) {
    console.error(error);
    return Response.json({ error: String(error) }, { status: 500 });
  }
}
