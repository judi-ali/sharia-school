import type { Metadata } from 'next';
import { fetchAnnouncements } from '@/app/lib/comms';
import { deleteAnnouncement } from '@/app/lib/comms-actions';
import { formatDateTime } from '@/app/lib/utils';
import { Badge, EmptyRow, LinkButton, Notice, PageHeader } from '@/app/ui/kit';
import { DeleteButton } from '@/app/ui/form';
import { tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'الإعلانات' };

export default async function Page(props: { searchParams?: Promise<{ error?: string }> }) {
  const sp = await props.searchParams;
  const items = await fetchAnnouncements();
  return (
    <>
      <PageHeader title="الإعلانات" hint="تصل الإعلانات إلى أولياء الأمور في التطبيق مع إشعار فوري. يمكن توجيه الإعلان لكل المدرسة أو لشعبة محددة."
        action={<LinkButton href="/dashboard/announcements/new">إعلان جديد</LinkButton>} />
      {sp?.error && <Notice>{sp.error}</Notice>}
      <div className={tableWrap}>
        <table className="min-w-full text-sm">
          <thead className="border-b border-ink-100 bg-ink-50">
            <tr><th className={th}>الإعلان</th><th className={th}>الجمهور</th><th className={th}>النشر</th><th className={th}>قُرئ</th><th className={th}><span className="sr-only">إجراءات</span></th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {items.length === 0 && <EmptyRow cols={5}>لا توجد إعلانات بعد.</EmptyRow>}
            {items.map((a) => (
              <tr key={a.id} className="align-top">
                <td className={td}><span className="font-medium">{a.title}</span><span className="mt-0.5 block max-w-md truncate text-xs text-ink-600">{a.body}</span></td>
                <td className={td}><Badge>{a.group_label ?? 'كل المدرسة'}</Badge></td>
                <td className={`${td} text-xs text-ink-700`}>{formatDateTime(a.created_at)}<span className="block">{a.created_by_name}</span></td>
                <td className={td}>{a.reads}</td>
                <td className={td}>
                  <div className="flex justify-end">
                    <DeleteButton action={deleteAnnouncement.bind(null, a.id)} confirm={`حذف الإعلان «${a.title}»؟ سيختفي من تطبيق أولياء الأمور.`} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
