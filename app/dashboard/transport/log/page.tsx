import type { Metadata } from 'next';
import { requireSchool } from '@/app/lib/session';
import { transportBoards } from '@/app/lib/transport';
import { formatDate, todayStr } from '@/app/lib/utils';
import { AutoDate } from '@/app/ui/filters';
import { Badge, EmptyRow, PageHeader } from '@/app/ui/kit';
import { tableWrap, td, th } from '@/app/ui/styles';

export const metadata: Metadata = { title: 'حركة النقل' };

const clock = (d: Date | null) => (d ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Damascus' }).format(d) : null);

export default async function Page(props: { searchParams?: Promise<{ date?: string }> }) {
  const sp = await props.searchParams;
  const scope = await requireSchool();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp?.date ?? '') ? sp!.date! : todayStr();
  const boards = await transportBoards(scope.schoolId, date);
  return (
    <>
      <PageHeader title="حركة النقل" hint="من استُلم من محطته ومن انصرف عند محطته، بحسب مسح السائقين لرموز QR. يصل إشعار فوري لولي الأمر وللإدارة." />
      <form method="get" className="flex flex-wrap items-end gap-4 rounded-xl border border-ink-100 bg-white p-4">
        <AutoDate name="date" label="اليوم" defaultValue={date} />
        <p className="pb-2 text-sm text-ink-700">{formatDate(date)}</p>
      </form>
      {boards.length === 0 && <p className="mt-6 text-sm text-ink-700">لا توجد خطوط نقل.</p>}
      {boards.map((b) => {
        const picked = b.students.filter((s) => s.picked_at).length, dropped = b.students.filter((s) => s.dropped_at).length;
        return (
          <section key={b.id} className="mt-6">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-lg font-bold">{b.name}</h2>
              <span className="text-sm text-ink-700">السائق: {b.driver_name}</span>
              <Badge tone={picked === b.students.length && picked > 0 ? 'good' : 'neutral'}>استُلم {picked} / {b.students.length}</Badge>
              <Badge tone={dropped === b.students.length && dropped > 0 ? 'good' : 'neutral'}>انصرف {dropped} / {b.students.length}</Badge>
            </div>
            <div className={tableWrap}>
              <table className="min-w-full text-sm">
                <thead className="border-b border-ink-100 bg-ink-50">
                  <tr><th className={th}>الطالب</th><th className={th}>الاستلام من المحطة</th><th className={th}>الانصراف عند المحطة</th></tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {b.students.length === 0 && <EmptyRow cols={3}>لا يوجد ركاب على هذا الخط.</EmptyRow>}
                  {b.students.map((s) => (
                    <tr key={s.id}>
                      <td className={td}>{s.name}</td>
                      <td className={td} dir="ltr">{clock(s.picked_at) ?? <span className="text-ink-200">—</span>}</td>
                      <td className={td} dir="ltr">{clock(s.dropped_at) ?? <span className="text-ink-200">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
