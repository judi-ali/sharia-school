'use server';

import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { sql } from './db';
import { audit } from './audit';
import { requireSchool } from './session';
import { back, dbMessage, fail, optText, text, values, type Change } from './action-utils';
import { fetchParent } from './comms';
import { sendPushToParents } from './push';
import { isUuid, normalizePhone } from './utils';
import type { State } from './types';

const PARENTS = '/dashboard/parents';
const PW = z.string().min(8, 'كلمة المرور 8 أحرف على الأقل');
const RELATION = z.enum(['father', 'mother', 'guardian'], { errorMap: () => ({ message: 'اختر صلة القرابة' }) });

// Easy to read out loud: no 0/O/1/l/I
const randomPassword = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[crypto.randomInt(31)]).join('');

/* ───────── parent accounts ───────── */
const NewParent = z.object({
  name: text('الاسم مطلوب'),
  phone: z.string().trim().min(9, 'رقم الهاتف غير صالح'),
  student_id: z.string({ required_error: 'اختر الطالب' }).uuid('اختر الطالب'),
  relation: RELATION,
  password: PW,
});

// Creates the parent account (or links the child to the existing account with the same phone)
export async function createParent(_: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = NewParent.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  const phone = normalizePhone(d.phone);
  try {
    await sql.begin(async (tx) => {
      const [st] = await tx`SELECT full_name FROM students WHERE id = ${d.student_id} AND school_id = ${scope.schoolId}`;
      if (!st) throw new Error('NO_STUDENT');
      let [par] = await tx<{ id: string; name: string }[]>`SELECT id, name FROM parents WHERE phone = ${phone}`;
      const isNew = !par;
      if (!par) {
        [par] = await tx<{ id: string; name: string }[]>`
          INSERT INTO parents (name, phone, password) VALUES (${d.name}, ${phone}, ${await bcrypt.hash(d.password, 10)}) RETURNING id, name`;
      }
      await tx`INSERT INTO parent_students (parent_id, student_id, relation) VALUES (${par.id}, ${d.student_id}, ${d.relation})
               ON CONFLICT (parent_id, student_id) DO UPDATE SET relation = EXCLUDED.relation`;
      await audit(scope, 'create', 'parent', par.id,
        isNew ? `إنشاء حساب ولي الأمر «${par.name}» وربطه بالطالب «${st.full_name}»` : `ربط الطالب «${st.full_name}» بحساب ولي الأمر «${par.name}»`, null, tx);
    });
  } catch (e) {
    const msg = e instanceof Error && e.message === 'NO_STUDENT' ? 'الطالب غير موجود.' : dbMessage(e, 'تعذّر إنشاء الحساب.');
    return { message: msg, values: values(fd) };
  }
  revalidatePath(PARENTS);
  return back(PARENTS) as never;
}

const EditParent = z.object({
  name: text('الاسم مطلوب'),
  phone: z.string().trim().min(9, 'رقم الهاتف غير صالح'),
  email: z.string().trim().email('بريد إلكتروني غير صالح').or(z.literal('')).optional().transform((v) => v || null),
  is_active: z.enum(['1', '0']).optional().transform((v) => v !== '0'),
  new_password: z.string().optional().transform((v) => v || null).refine((v) => v === null || v.length >= 8, 'كلمة المرور 8 أحرف على الأقل'),
});

export async function updateParent(id: string, _: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = EditParent.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  const before = await fetchParent(id);
  if (!before) return { message: 'ولي الأمر غير موجود.' };
  if (!before.exclusive) return { message: 'هذا الحساب مرتبط بطلاب في مدرسة أخرى، ولا يمكن تعديله من هنا.' };
  const phone = normalizePhone(d.phone);
  const changes: Change[] = [];
  if (before.name !== d.name) changes.push({ field: 'الاسم', from: before.name, to: d.name });
  if (before.phone !== phone) changes.push({ field: 'رقم الهاتف', from: before.phone, to: phone });
  if ((before.email ?? '') !== (d.email ?? '')) changes.push({ field: 'البريد الإلكتروني', from: before.email ?? '—', to: d.email ?? '—' });
  if (before.is_active !== d.is_active) changes.push({ field: 'الحالة', from: before.is_active ? 'نشط' : 'معطّل', to: d.is_active ? 'نشط' : 'معطّل' });
  if (d.new_password) changes.push({ field: 'كلمة المرور', from: '—', to: 'تم التغيير' });
  try {
    await sql.begin(async (tx) => {
      await tx`UPDATE parents SET name = ${d.name}, phone = ${phone}, email = ${d.email}, is_active = ${d.is_active} WHERE id = ${id}`;
      // a password set by the school must be changed by the parent; disabling or resetting signs the phone out
      if (d.new_password) {
        await tx`UPDATE parents SET password = ${await bcrypt.hash(d.new_password, 10)}, must_change_password = TRUE, token_version = token_version + 1,
                 failed_attempts = 0, locked_until = NULL WHERE id = ${id}`;
      } else if (before.is_active && !d.is_active) {
        await tx`UPDATE parents SET token_version = token_version + 1 WHERE id = ${id}`;
      }
      if (changes.length) await audit(scope, 'update', 'parent', id, `تعديل حساب ولي الأمر «${d.name}»`, changes, tx);
    });
  } catch (e) {
    return { message: dbMessage(e, 'تعذّر تعديل الحساب.').replace('هذه القيمة مسجّلة مسبقاً.', 'رقم الهاتف مسجّل لولي أمر آخر.'), values: values(fd) };
  }
  revalidatePath(PARENTS);
  return back(PARENTS) as never;
}

export async function linkChild(parentId: string, fd: FormData) {
  const scope = await requireSchool();
  const path = `${PARENTS}/${parentId}`;
  const studentId = String(fd.get('student_id') ?? '');
  const relation = RELATION.safeParse(fd.get('relation'));
  if (!isUuid(studentId) || !relation.success) return back(path, 'اختر الطالب وصلة القرابة.');
  const par = await fetchParent(parentId);
  if (!par) return back(path, 'ولي الأمر غير موجود.');
  await sql.begin(async (tx) => {
    const [st] = await tx`SELECT full_name FROM students WHERE id = ${studentId} AND school_id = ${scope.schoolId}`;
    if (!st) return;
    await tx`INSERT INTO parent_students (parent_id, student_id, relation) VALUES (${parentId}, ${studentId}, ${relation.data})
             ON CONFLICT (parent_id, student_id) DO UPDATE SET relation = EXCLUDED.relation`;
    await audit(scope, 'save', 'parent', parentId, `ربط الطالب «${st.full_name}» بولي الأمر «${par.name}»`, null, tx);
  });
  revalidatePath(path);
  return back(path);
}

export async function unlinkChild(parentId: string, studentId: string) {
  const scope = await requireSchool();
  const path = `${PARENTS}/${parentId}`;
  const par = await fetchParent(parentId);
  const [st] = await sql<{ full_name: string }[]>`SELECT full_name FROM students WHERE id = ${studentId} AND school_id = ${scope.schoolId}`;
  if (!par || !st) return back(path, 'السجل غير موجود.');
  await sql.begin(async (tx) => {
    await tx`DELETE FROM parent_students WHERE parent_id = ${parentId} AND student_id = ${studentId}`;
    await audit(scope, 'delete', 'parent', parentId, `إلغاء ربط الطالب «${st.full_name}» بولي الأمر «${par.name}»`, null, tx);
  });
  revalidatePath(path);
  return back(PARENTS);
}

export type BulkRow = { phone: string; parent: string; students: string[]; password: string | null };

// One account per guardian phone found on the active students that have no parent yet.
// Passwords are shown once (they are stored hashed); parents must change them at first login.
export async function bulkCreateParents(_: State): Promise<State> {
  const scope = await requireSchool();
  const students = await sql<{ id: string; full_name: string; guardian_name: string | null; guardian_phone: string }[]>`
    SELECT s.id, s.full_name, s.guardian_name, s.guardian_phone FROM students s
    WHERE s.school_id = ${scope.schoolId} AND s.status = 'active' AND s.guardian_phone IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.student_id = s.id)
    ORDER BY s.full_name`;
    const groups = new Map<string, (typeof students)[number][]>();
  for (const s of students) {
    const phone = normalizePhone(s.guardian_phone);
    if (phone.length < 9) continue;
    groups.set(phone, [...(groups.get(phone) ?? []), s]);
  }
  const rows: BulkRow[] = [];
  try {
    await sql.begin(async (tx) => {
      for (const [phone, list] of groups) {
        let [par] = await tx<{ id: string; name: string }[]>`SELECT id, name FROM parents WHERE phone = ${phone}`;
        let password: string | null = null;
        if (!par) {
          password = randomPassword();
          [par] = await tx<{ id: string; name: string }[]>`
            INSERT INTO parents (name, phone, password) VALUES (${list[0].guardian_name || `ولي أمر ${list[0].full_name}`}, ${phone}, ${await bcrypt.hash(password, 10)})
            RETURNING id, name`;
        }
        for (const s of list) {
          await tx`INSERT INTO parent_students (parent_id, student_id) VALUES (${par.id}, ${s.id}) ON CONFLICT DO NOTHING`;
        }
        rows.push({ phone, parent: par.name, students: list.map((s) => s.full_name), password });
      }
      if (rows.length) await audit(scope, 'create', 'parent', null, `إنشاء حسابات أولياء الأمور تلقائياً من أرقام الهواتف (${rows.length} حساب)`, null, tx);
    });
  } catch (e) {
    return { message: dbMessage(e, 'تعذّر إنشاء الحسابات.') };
  }
  revalidatePath(PARENTS);
  return { ok: true, message: rows.length ? `أُنشئت ${rows.length} حساباً. احفظ كلمات المرور الآن فلن تظهر مرة أخرى.` : 'لا توجد أرقام جديدة لإنشاء حسابات لها.', data: rows };
}

/* ───────── announcements ───────── */
const AnnouncementSchema = z.object({
  title: text('العنوان مطلوب').pipe(z.string().max(200, 'العنوان طويل')),
  body: text('نص الإعلان مطلوب').pipe(z.string().max(4000, 'النص طويل')),
  class_group_id: z.string().optional().transform((v) => v || null),
});

export async function createAnnouncement(_: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = AnnouncementSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  if (d.class_group_id && !isUuid(d.class_group_id)) return { message: 'الشعبة غير صالحة.' };
  let id = '';
  try {
    await sql.begin(async (tx) => {
      const [a] = await tx`
        INSERT INTO announcements (school_id, class_group_id, title, body, created_by_name)
        VALUES (${scope.schoolId}, ${d.class_group_id}, ${d.title}, ${d.body}, ${scope.name}) RETURNING id`;
      id = a.id;
      await audit(scope, 'create', 'announcement', a.id, `نشر إعلان «${d.title}»${d.class_group_id ? ' لشعبة محددة' : ' لكل المدرسة'}`, null, tx);
    });
  } catch (e) {
    return { message: dbMessage(e, 'تعذّر نشر الإعلان.', 'الشعبة غير تابعة لمدرستك.'), values: values(fd) };
  }
  // push to the parents concerned (does not block the response)
  after(async () => {
    const rows = await sql<{ parent_id: string }[]>`
      SELECT DISTINCT ps.parent_id FROM parent_students ps JOIN students s ON s.id = ps.student_id
      WHERE s.school_id = ${scope.schoolId} AND s.status = 'active'
        AND (${d.class_group_id}::uuid IS NULL OR EXISTS (
             SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.class_group_id = ${d.class_group_id}::uuid))`;
    await sendPushToParents(rows.map((r) => r.parent_id), { title: scope.schoolName, body: d.title, data: { type: 'announcement', id } });
  });
  revalidatePath('/dashboard/announcements');
  return back('/dashboard/announcements') as never;
}

export async function deleteAnnouncement(id: string) {
  const scope = await requireSchool();
  const path = '/dashboard/announcements';
  const [a] = await sql<{ title: string }[]>`SELECT title FROM announcements WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!a) return back(path, 'الإعلان غير موجود.');
  await sql.begin(async (tx) => {
    await tx`DELETE FROM announcements WHERE id = ${id} AND school_id = ${scope.schoolId}`;
    await audit(scope, 'delete', 'announcement', id, `حذف الإعلان «${a.title}»`, null, tx);
  });
  revalidatePath(path);
  return back(path);
}

/* ───────── events ───────── */
const EventSchema = z.object({
  title: text('العنوان مطلوب').pipe(z.string().max(200, 'العنوان طويل')),
  kind: z.enum(['event', 'exam', 'holiday', 'meeting'], { errorMap: () => ({ message: 'اختر النوع' }) }),
  starts_on: z.string({ required_error: 'تاريخ البداية مطلوب' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ البداية مطلوب'),
  ends_on: z.string().optional().transform((v) => v || null),
  class_group_id: z.string().optional().transform((v) => v || null),
  description: optText,
}).superRefine((d, ctx) => {
  if (d.ends_on && d.ends_on < d.starts_on) ctx.addIssue({ code: 'custom', path: ['ends_on'], message: 'تاريخ النهاية قبل البداية' });
});

export async function createEvent(_: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = EventSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  try {
    await sql.begin(async (tx) => {
      const [ev] = await tx`
        INSERT INTO school_events (school_id, class_group_id, title, description, kind, starts_on, ends_on)
        VALUES (${scope.schoolId}, ${d.class_group_id}, ${d.title}, ${d.description}, ${d.kind}, ${d.starts_on}, ${d.ends_on ?? d.starts_on}) RETURNING id`;
      await audit(scope, 'create', 'event', ev.id, `إضافة حدث «${d.title}» بتاريخ ${d.starts_on}`, null, tx);
    });
  } catch (e) {
    return { message: dbMessage(e, 'تعذّرت إضافة الحدث.', 'الشعبة غير تابعة لمدرستك.'), values: values(fd) };
  }
  after(async () => {
    const rows = await sql<{ parent_id: string }[]>`
      SELECT DISTINCT ps.parent_id FROM parent_students ps JOIN students s ON s.id = ps.student_id
      WHERE s.school_id = ${scope.schoolId} AND s.status = 'active'
        AND (${d.class_group_id}::uuid IS NULL OR EXISTS (
             SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.class_group_id = ${d.class_group_id}::uuid))`;
    await sendPushToParents(rows.map((r) => r.parent_id), { title: scope.schoolName, body: `حدث جديد: ${d.title} (${d.starts_on})`, data: { type: 'event' } });
  });
  revalidatePath('/dashboard/events');
  return back('/dashboard/events') as never;
}

export async function updateEvent(id: string, _: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = EventSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  try {
    await sql.begin(async (tx) => {
      const r = await tx`
        UPDATE school_events SET class_group_id = ${d.class_group_id}, title = ${d.title}, description = ${d.description},
          kind = ${d.kind}, starts_on = ${d.starts_on}, ends_on = ${d.ends_on ?? d.starts_on}
        WHERE id = ${id} AND school_id = ${scope.schoolId} RETURNING id`;
      if (r.length === 0) throw new Error('NOT_FOUND');
      await audit(scope, 'update', 'event', id, `تعديل الحدث «${d.title}»`, null, tx);
    });
  } catch (e) {
    return { message: e instanceof Error && e.message === 'NOT_FOUND' ? 'الحدث غير موجود.' : dbMessage(e, 'تعذّر تعديل الحدث.'), values: values(fd) };
  }
  revalidatePath('/dashboard/events');
  return back('/dashboard/events') as never;
}

export async function deleteEvent(id: string) {
  const scope = await requireSchool();
  const path = '/dashboard/events';
  const [ev] = await sql<{ title: string }[]>`SELECT title FROM school_events WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!ev) return back(path, 'الحدث غير موجود.');
  await sql.begin(async (tx) => {
    await tx`DELETE FROM school_events WHERE id = ${id} AND school_id = ${scope.schoolId}`;
    await audit(scope, 'delete', 'event', id, `حذف الحدث «${ev.title}»`, null, tx);
  });
  revalidatePath(path);
  return back(path);
}

/* ───────── replying to a parent ───────── */
export async function replyToConversation(id: string, _: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = z.object({ body: text('اكتب الرد').pipe(z.string().max(4000, 'الرد طويل')) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const [c] = await sql<{ parent_id: string; subject: string }[]>`SELECT parent_id, subject FROM conversations WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!c) return { message: 'المحادثة غير موجودة.' };
  try {
    await sql.begin(async (tx) => {
      await tx`INSERT INTO messages (conversation_id, sender, sender_name, body) VALUES (${id}, 'school', ${scope.name}, ${p.data.body})`;
      await tx`UPDATE conversations SET last_message_at = now() WHERE id = ${id}`;
      await audit(scope, 'create', 'message', id, `رد على رسالة ولي أمر بعنوان «${c.subject}»`, null, tx);
    });
  } catch (e) {
    return { message: dbMessage(e, 'تعذّر إرسال الرد.') };
  }
  after(() => sendPushToParents([c.parent_id], { title: scope.schoolName, body: `رد جديد: ${p.data.body.slice(0, 80)}`, data: { type: 'message', id } }));
  revalidatePath(`/dashboard/messages/${id}`);
  return { ok: true, message: 'تم إرسال الرد.' };
}
