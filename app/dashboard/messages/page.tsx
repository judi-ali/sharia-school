import type { Metadata } from 'next';
import Link from 'next/link';
import { fetchConversations } from '@/app/lib/comms';
import { formatDateTime } from '@/app/lib/utils';
import { Badge, EmptyRow, PageHeader } from '@/app/ui/kit';
import { tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'الرسائل' };

export default async function Page() {
  const rows = await fetchConversations();
  const unread = rows.reduce((a, r) => a + Number(r.unread), 0);
  return (
    <>
      <PageHeader title="رسائل أولياء الأمور" hint={unread ? `${unread} رسالة جديدة بانتظار الرد.` : 'يبدأ أولياء الأمور المحادثات من التطبيق، وترد عليها من هنا.'} />
      <div className={tableWrap}>
        <table className="min-w-full text-sm">
          <thead className="border-b border-ink-100 bg-ink-50">
            <tr><th className={th}>ولي الأمر</th><th className={th}>الموضوع</th><th className={th}>آخر رسالة</th><th className={th}>الوقت</th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.length === 0 && <EmptyRow cols={4}>لا توجد رسائل بعد.</EmptyRow>}
            {rows.map((c) => (
              <tr key={c.id} className={Number(c.unread) ? 'bg-gold-50/60' : undefined}>
                <td className={td}>{c.parent_name}<span className="block text-xs text-ink-600">{c.student_name ? `بخصوص: ${c.student_name}` : ''}</span></td>
                <td className={td}>
                  <Link href={`/dashboard/messages/${c.id}`} className="font-medium hover:underline">{c.subject}</Link>
                  {Number(c.unread) > 0 && <span className="ms-2"><Badge tone="warn">{c.unread} جديدة</Badge></span>}
                </td>
                <td className={`${td} max-w-xs truncate text-ink-700`}>{c.last_body}</td>
                <td className={`${td} whitespace-nowrap text-xs text-ink-700`}>{formatDateTime(c.last_message_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
