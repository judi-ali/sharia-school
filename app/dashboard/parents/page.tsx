import type { Metadata } from 'next';
import Link from 'next/link';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { fetchParents } from '@/app/lib/comms';
import { formatDateTime } from '@/app/lib/utils';
import { Badge, EmptyRow, LinkButton, PageHeader } from '@/app/ui/kit';
import Search from '@/app/ui/search';
import { btnSecondary, tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'أولياء الأمور' };

export default async function Page(props: { searchParams?: Promise<{ query?: string }> }) {
  const sp = await props.searchParams;
  const parents = await fetchParents(sp?.query ?? '');
  return (
    <>
      <PageHeader title="أولياء الأمور" hint="حسابات تطبيق أولياء الأمور. يدخل ولي الأمر برقم هاتفه ويرى أبناءه المرتبطين به فقط."
        action={
          <div className="flex gap-2">
            <Link href="/dashboard/parents/bulk" className={btnSecondary}>إنشاء تلقائي من الهواتف</Link>
            <LinkButton href="/dashboard/parents/new">إضافة ولي أمر</LinkButton>
          </div>
        } />
      <Search placeholder="ابحث بالاسم أو الهاتف" />
      <div className={tableWrap}>
        <table className="min-w-full text-sm">
          <thead className="border-b border-ink-100 bg-ink-50">
            <tr><th className={th}>ولي الأمر</th><th className={th}>الهاتف</th><th className={th}>الأبناء</th><th className={th}>الحالة</th><th className={th}>آخر دخول</th><th className={th}><span className="sr-only">إجراءات</span></th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {parents.length === 0 && <EmptyRow cols={6}>لا توجد حسابات بعد. أنشئ حساباً أو استخدم الإنشاء التلقائي من أرقام الهواتف المسجّلة.</EmptyRow>}
            {parents.map((p) => (
              <tr key={p.id}>
                <td className={td}><Link href={`/dashboard/parents/${p.id}`} className="font-medium hover:underline">{p.name}</Link></td>
                <td className={td} dir="ltr">{p.phone}</td>
                <td className={td}>{p.children.join('، ')}</td>
                <td className={td}>
                  {!p.is_active ? <Badge tone="bad">معطّل</Badge> : p.must_change_password ? <Badge tone="warn">لم يغيّر كلمة المرور</Badge> : <Badge tone="good">نشط</Badge>}
                </td>
                <td className={`${td} text-xs text-ink-700`}>{p.last_login_at ? formatDateTime(p.last_login_at) : 'لم يسجّل الدخول'}</td>
                <td className={td}>
                  <Link href={`/dashboard/parents/${p.id}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-ink-800 hover:bg-ink-50">
                    <PencilSquareIcon className="h-4 w-4" /> تعديل
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
