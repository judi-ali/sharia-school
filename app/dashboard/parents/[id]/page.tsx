import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchLinkableStudents, fetchParent, fetchParentChildren } from '@/app/lib/comms';
import { createParent, linkChild, unlinkChild, updateParent } from '@/app/lib/comms-actions';
import { relationLabel, toOptions } from '@/app/lib/labels';
import { isUuid } from '@/app/lib/utils';
import { EmptyRow, Notice, PageHeader, Section } from '@/app/ui/kit';
import { DeleteButton, FormShell, Input, Select } from '@/app/ui/form';
import { btnPrimary, fieldClass, tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'ولي الأمر' };

export default async function Page(props: { params: Promise<{ id: string }>; searchParams?: Promise<{ error?: string }> }) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const isNew = id === 'new';
  if (!isNew && !isUuid(id)) notFound();

  if (isNew) {
    const students = await fetchLinkableStudents(null);
    return (
      <>
        <PageHeader title="إضافة ولي أمر" hint="إذا كان رقم الهاتف مسجّلاً مسبقاً يُربط الطالب بالحساب الموجود دون تغيير كلمة مروره." />
        <FormShell action={createParent} cancelHref="/dashboard/parents">
          <Input name="name" label="اسم ولي الأمر" required />
          <Input name="phone" label="رقم الهاتف (اسم الدخول)" ltr required />
          <Select name="student_id" label="الطالب" options={students.map((s) => ({ value: s.id, label: s.full_name }))} empty="اختر الطالب" />
          <Select name="relation" label="صلة القرابة" options={toOptions(relationLabel)} defaultValue="guardian" />
          <Input name="password" label="كلمة مرور مؤقتة (8 أحرف على الأقل)" type="password" ltr autoComplete="new-password" required />
        </FormShell>
      </>
    );
  }

  const parent = await fetchParent(id);
  if (!parent) notFound();
  const [children, linkable] = await Promise.all([fetchParentChildren(id), fetchLinkableStudents(id)]);

  return (
    <>
      <PageHeader title={parent.name} />
      {sp?.error && <Notice>{sp.error}</Notice>}
      {parent.exclusive ? (
        <FormShell action={updateParent.bind(null, id)} cancelHref="/dashboard/parents">
          <Input name="name" label="الاسم" defaultValue={parent.name} required />
          <Input name="phone" label="رقم الهاتف (اسم الدخول)" defaultValue={parent.phone} ltr required />
          <Input name="email" label="البريد الإلكتروني (اختياري)" type="email" defaultValue={parent.email} ltr />
          <Select name="is_active" label="الحالة" options={[{ value: '1', label: 'نشط' }, { value: '0', label: 'معطّل (يُسجَّل خروجه من التطبيق)' }]} defaultValue={parent.is_active ? '1' : '0'} />
          <Input name="new_password" type="password" ltr autoComplete="new-password" label="كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)" />
        </FormShell>
      ) : (
        <Notice tone="info">هذا الحساب مرتبط بطلاب في مدرسة أخرى، لذلك لا يمكن تعديل بياناته من هنا ({parent.phone}). تستطيع إدارة أبناء مدرستك فقط.</Notice>
      )}

      <Section title="الأبناء المرتبطون">
        <div className={tableWrap}>
          <table className="min-w-full text-sm">
            <thead className="border-b border-ink-100 bg-ink-50">
              <tr><th className={th}>الطالب</th><th className={th}>الصف والشعبة</th><th className={th}>الصلة</th><th className={th}><span className="sr-only">إجراءات</span></th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {children.length === 0 && <EmptyRow cols={4}>لا يوجد أبناء مرتبطون.</EmptyRow>}
              {children.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{c.full_name}</td>
                  <td className={td}>{c.group_label ?? '—'}</td>
                  <td className={td}>{relationLabel[c.relation]}</td>
                  <td className={td}>
                    <div className="flex justify-end">
                      <DeleteButton action={unlinkChild.bind(null, id, c.id)} label="إلغاء الربط" confirm={`إلغاء ربط «${c.full_name}» بولي الأمر؟`} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={linkChild.bind(null, id)} className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-ink-100 bg-white p-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="student_id" className="mb-1.5 block text-sm font-medium">ربط ابن آخر</label>
            <select id="student_id" name="student_id" required defaultValue="" className={fieldClass} disabled={linkable.length === 0}>
              <option value="" disabled>{linkable.length ? 'اختر الطالب' : 'لا يوجد طلاب آخرون'}</option>
              {linkable.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="relation" className="mb-1.5 block text-sm font-medium">الصلة</label>
            <select id="relation" name="relation" defaultValue="guardian" className={fieldClass}>
              {toOptions(relationLabel).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <button className={btnPrimary} disabled={linkable.length === 0}>ربط</button>
        </form>
      </Section>
    </>
  );
}
