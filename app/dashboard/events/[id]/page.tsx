import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchEvent } from '@/app/lib/comms';
import { fetchGroupOptions } from '@/app/lib/data';
import { createEvent, updateEvent } from '@/app/lib/comms-actions';
import { eventKindLabel, toOptions } from '@/app/lib/labels';
import { isUuid } from '@/app/lib/utils';
import { PageHeader } from '@/app/ui/kit';
import { FormShell, Input, Select, Textarea } from '@/app/ui/form';

export const metadata: Metadata = { title: 'حدث' };

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const isNew = id === 'new';
  if (!isNew && !isUuid(id)) notFound();
  const [ev, groups] = await Promise.all([isNew ? null : fetchEvent(id), fetchGroupOptions()]);
  if (!isNew && !ev) notFound();
  return (
    <>
      <PageHeader title={isNew ? 'إضافة حدث' : 'تعديل الحدث'} />
      <FormShell action={isNew ? createEvent : updateEvent.bind(null, id)} cancelHref="/dashboard/events">
        <div className="md:col-span-2"><Input name="title" label="العنوان" defaultValue={ev?.title} required maxLength={200} /></div>
        <Select name="kind" label="النوع" options={toOptions(eventKindLabel)} defaultValue={ev?.kind ?? 'event'} />
        <Select name="class_group_id" label="موجّه إلى" options={groups} defaultValue={ev?.class_group_id} empty="كل المدرسة" />
        <Input name="starts_on" label="من تاريخ" type="date" defaultValue={ev?.starts_on} required />
        <Input name="ends_on" label="إلى تاريخ (اختياري)" type="date" defaultValue={ev && ev.ends_on !== ev.starts_on ? ev.ends_on : ''} />
        <div className="md:col-span-2"><Textarea name="description" label="التفاصيل (اختياري)" defaultValue={ev?.description} rows={4} /></div>
      </FormShell>
    </>
  );
}
