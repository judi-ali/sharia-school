import type { Metadata } from 'next';
import Link from 'next/link';
import { fetchEvents } from '@/app/lib/comms';
import { deleteEvent } from '@/app/lib/comms-actions';
import { eventKindLabel } from '@/app/lib/labels';
import { Badge, EmptyRow, LinkButton, Notice, PageHeader, RowActions } from '@/app/ui/kit';
import { tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'الأحداث' };

export default async function Page(props: { searchParams?: Promise<{ error?: string }> }) {
  const sp = await props.searchParams;
  const events = await fetchEvents();
  return (
    <>
      <PageHeader title="الأحداث والمواعيد" hint="امتحانات وفعاليات وعطل واجتماعات تظهر لأولياء الأمور في التطبيق."
        action={<LinkButton href="/dashboard/events/new">إضافة حدث</LinkButton>} />
      {sp?.error && <Notice>{sp.error}</Notice>}
      <div className={tableWrap}>
        <table className="min-w-full text-sm">
          <thead className="border-b border-ink-100 bg-ink-50">
            <tr><th className={th}>الحدث</th><th className={th}>النوع</th><th className={th}>التاريخ</th><th className={th}>الجمهور</th><th className={th}><span className="sr-only">إجراءات</span></th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {events.length === 0 && <EmptyRow cols={5}>لا توجد أحداث.</EmptyRow>}
            {events.map((e) => (
              <tr key={e.id}>
                <td className={td}><Link href={`/dashboard/events/${e.id}`} className="font-medium hover:underline">{e.title}</Link></td>
                <td className={td}><Badge tone={e.kind === 'exam' ? 'warn' : e.kind === 'holiday' ? 'good' : 'neutral'}>{eventKindLabel[e.kind]}</Badge></td>
                <td className={td} dir="ltr">{e.starts_on === e.ends_on ? e.starts_on : `${e.starts_on} → ${e.ends_on}`}</td>
                <td className={td}>{e.group_label ?? 'كل المدرسة'}</td>
                <td className={td}><RowActions editHref={`/dashboard/events/${e.id}`} onDelete={deleteEvent.bind(null, e.id)} confirm={`حذف الحدث «${e.title}»؟`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
