import type { Metadata } from 'next';
import Link from 'next/link';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { fetchDrivers } from '@/app/lib/data';
import { formatDateTime } from '@/app/lib/utils';
import { Badge, EmptyRow, LinkButton, PageHeader } from '@/app/ui/kit';
import { tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'سائقو الحافلات' };

export default async function Page() {
  const drivers = await fetchDrivers();
  return (
    <>
      <PageHeader title="سائقو الحافلات" hint="لكل سائق حساب في تطبيق الأندرويد يمسح به رموز QR لبطاقات الطلاب عند الاستلام من المحطة وعند الانصراف."
        action={<LinkButton href="/dashboard/drivers/new">إضافة سائق</LinkButton>} />
      <div className={tableWrap}>
        <table className="min-w-full text-sm">
          <thead className="border-b border-ink-100 bg-ink-50">
            <tr><th className={th}>السائق</th><th className={th}>الهاتف (اسم الدخول)</th><th className={th}>الخط</th><th className={th}>الحالة</th><th className={th}>آخر دخول</th><th className={th}><span className="sr-only">إجراءات</span></th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {drivers.length === 0 && <EmptyRow cols={6}>لا يوجد سائقون بعد.</EmptyRow>}
            {drivers.map((d) => (
              <tr key={d.id}>
                <td className={td}><Link href={`/dashboard/drivers/${d.id}`} className="font-medium hover:underline">{d.name}</Link></td>
                <td className={td} dir="ltr">{d.phone}</td>
                <td className={td}>{d.route_name ?? <Badge tone="warn">بلا خط</Badge>}</td>
                <td className={td}>{!d.is_active ? <Badge tone="bad">معطّل</Badge> : d.must_change_password ? <Badge tone="warn">لم يغيّر كلمة المرور</Badge> : <Badge tone="good">نشط</Badge>}</td>
                <td className={`${td} text-xs text-ink-700`}>{d.last_login_at ? formatDateTime(d.last_login_at) : 'لم يسجّل الدخول'}</td>
                <td className={td}>
                  <Link href={`/dashboard/drivers/${d.id}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-ink-800 hover:bg-ink-50"><PencilSquareIcon className="h-4 w-4" /> تعديل</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
