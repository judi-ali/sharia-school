'use server';

import bcrypt from 'bcrypt';
import { z } from 'zod';
import type { Sql } from 'postgres';
import { revalidatePath } from 'next/cache';
import { sql } from './db';
import { audit } from './audit';
import { requireSchool } from './session';
import { back, dbMessage, fail, text, values, type Change } from './action-utils';
import { fetchDriver } from './data';
import { normalizePhone } from './utils';
import type { State } from './types';

const PATH = '/dashboard/drivers';
const Base = z.object({
  name: text('الاسم مطلوب'),
  phone: z.string().trim().min(9, 'رقم الهاتف غير صالح'),
  route_id: z.string().optional().transform((v) => v || null),
});
const pw = z.string().min(8, 'كلمة المرور 8 أحرف على الأقل');

// One driver per bus: the route gets the driver's account (and his name/phone as the display fields)
async function assignRoute(tx: Sql, schoolId: string, driverId: string, routeId: string | null, name: string, phone: string) {
  await tx`UPDATE transport_routes SET driver_id = NULL WHERE driver_id = ${driverId}::uuid AND school_id = ${schoolId}::uuid`;
  if (!routeId) return null;
  const rows = await tx<{ name: string }[]>`
    UPDATE transport_routes SET driver_id = ${driverId}::uuid, driver_name = ${name}, driver_phone = ${phone}
    WHERE id = ${routeId}::uuid AND school_id = ${schoolId}::uuid AND driver_id IS NULL RETURNING name`;
  if (rows.length === 0) throw new Error('ROUTE_TAKEN');
  return rows[0].name;
}
const message = (e: unknown, fallback: string) =>
  e instanceof Error && e.message === 'ROUTE_TAKEN' ? 'هذا الخط مرتبط بسائق آخر.'
    : dbMessage(e, fallback, 'الخط غير تابع لمدرستك.').replace('هذه القيمة مسجّلة مسبقاً.', 'رقم الهاتف مسجّل لسائق آخر.');

export async function createDriver(_: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = Base.extend({ password: pw }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  const phone = normalizePhone(d.phone);
  try {
    await sql.begin(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO drivers (school_id, name, phone, password) VALUES (${scope.schoolId}, ${d.name}, ${phone}, ${await bcrypt.hash(d.password, 10)}) RETURNING id`;
      const route = await assignRoute(tx, scope.schoolId, row.id, d.route_id, d.name, phone);
      await audit(scope, 'create', 'driver', row.id, `إضافة السائق «${d.name}»${route ? ` على خط «${route}»` : ''}`, null, tx);
    });
  } catch (e) {
    return { message: message(e, 'تعذّرت إضافة السائق.'), values: values(fd) };
  }
  revalidatePath(PATH);
  return back(PATH) as never;
}

export async function updateDriver(id: string, _: State, fd: FormData): Promise<State> {
  const scope = await requireSchool();
  const p = Base.extend({
    is_active: z.enum(['1', '0']).optional().transform((v) => v !== '0'),
    new_password: z.string().optional().transform((v) => v || null).refine((v) => v === null || v.length >= 8, 'كلمة المرور 8 أحرف على الأقل'),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error, fd);
  const d = p.data;
  const before = await fetchDriver(id);
  if (!before) return { message: 'السائق غير موجود.' };
  const phone = normalizePhone(d.phone);
  const changes: Change[] = [];
  if (before.name !== d.name) changes.push({ field: 'الاسم', from: before.name, to: d.name });
  if (before.phone !== phone) changes.push({ field: 'رقم الهاتف', from: before.phone, to: phone });
  if (before.is_active !== d.is_active) changes.push({ field: 'الحالة', from: before.is_active ? 'نشط' : 'معطّل', to: d.is_active ? 'نشط' : 'معطّل' });
  if ((before.route_id ?? '') !== (d.route_id ?? '')) changes.push({ field: 'الخط', from: before.route_id ? 'خط سابق' : '—', to: d.route_id ? 'خط جديد' : '—' });
  if (d.new_password) changes.push({ field: 'كلمة المرور', from: '—', to: 'تم التغيير' });
  try {
    await sql.begin(async (tx) => {
      await tx`UPDATE drivers SET name = ${d.name}, phone = ${phone}, is_active = ${d.is_active} WHERE id = ${id} AND school_id = ${scope.schoolId}`;
      if (d.new_password) {
        await tx`UPDATE drivers SET password = ${await bcrypt.hash(d.new_password, 10)}, must_change_password = TRUE, token_version = token_version + 1,
                 failed_attempts = 0, locked_until = NULL WHERE id = ${id}`;
      } else if (before.is_active && !d.is_active) {
        await tx`UPDATE drivers SET token_version = token_version + 1 WHERE id = ${id}`;
      }
      await assignRoute(tx, scope.schoolId, id, d.route_id, d.name, phone);
      if (changes.length) await audit(scope, 'update', 'driver', id, `تعديل السائق «${d.name}»`, changes, tx);
    });
  } catch (e) {
    return { message: message(e, 'تعذّر تعديل السائق.'), values: values(fd) };
  }
  revalidatePath(PATH);
  return back(PATH) as never;
}
