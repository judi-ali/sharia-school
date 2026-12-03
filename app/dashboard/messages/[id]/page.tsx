import type { Metadata } from 'next';
import clsx from 'clsx';
import { notFound } from 'next/navigation';
import { fetchThread } from '@/app/lib/comms';
import { replyToConversation } from '@/app/lib/comms-actions';
import { formatDateTime, isUuid } from '@/app/lib/utils';
import { PageHeader } from '@/app/ui/kit';
import { FormShell, Textarea } from '@/app/ui/form';

export const metadata: Metadata = { title: 'محادثة' };

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!isUuid(id)) notFound();
  const c = await fetchThread(id);
  if (!c) notFound();
  return (
    <>
      <PageHeader title={c.subject} hint={`${c.parent_name} · ${c.phone}${c.student_name ? ` · بخصوص: ${c.student_name}` : ''}`} />
      <div className="space-y-3 rounded-xl border border-ink-100 bg-white p-4">
        {c.messages.map((m) => (
          <div key={m.id} className={clsx('flex', m.sender === 'school' ? 'justify-start' : 'justify-end')}>
            <div className={clsx('max-w-[85%] rounded-xl px-4 py-2.5 text-sm', m.sender === 'school' ? 'bg-ink-800 text-white' : 'bg-gold-50 text-ink-900')}>
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className={clsx('mt-1 text-[11px]', m.sender === 'school' ? 'text-ink-200' : 'text-ink-600')}>{m.sender_name} · {formatDateTime(m.created_at)}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4">
        <FormShell key={c.messages.length} action={replyToConversation.bind(null, id)} cancelHref="/dashboard/messages" submitLabel="إرسال الرد" bare>
          <Textarea name="body" label="ردّك" rows={4} required maxLength={4000} />
        </FormShell>
      </div>
    </>
  );
}
