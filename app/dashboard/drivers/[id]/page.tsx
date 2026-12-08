import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchDriver, fetchFreeRoutes } from '@/app/lib/data';
import { createDriver, updateDriver } from '@/app/lib/driver-actions';
import { isUuid } from '@/app/lib/utils';
import { PageHeader } from '@/app/ui/kit';
import { FormShell, Input, Select } from '@/app/ui/form';

export const metadata: Metadata = { title: 'سائق' };

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const isNew = id === 'new';
  if (!isNew && !isUuid(id)) notFound();
  const driver = isNew ? null : await fetchDriver(id);
  if (!isNew && !driver) notFound();
  const routes = await fetchFreeRoutes(isNew ? null : id);
  return (
    <>
      <PageHeader title={isNew ? 'إضافة سائق' : 'تعديل السائق'}
        hint="يدخل السائق إلى التطبيق برقم هاتفه. كلمة المرور التي تضعها مؤقتة ويُطلب منه تغييرها عند أول دخول." />
      <FormShell action={isNew ? createDriver : updateDriver.bind(null, id)} cancelHref="/dashboard/drivers">
        <Input name="name" label="اسم السائق" defaultValue={driver?.name} required />
        <Input name="phone" label="رقم الهاتف (اسم الدخول)" defaultValue={driver?.phone} ltr required />
        <Select name="route_id" label="خط الحافلة" options={routes} defaultValue={driver?.route_id} empty="بلا خط" />
        {!isNew && <Select name="is_active" label="الحالة" options={[{ value: '1', label: 'نشط' }, { value: '0', label: 'معطّل (يُسجَّل خروجه من التطبيق)' }]} defaultValue={driver?.is_active ? '1' : '0'} />}
        <Input name={isNew ? 'password' : 'new_password'} type="password" ltr autoComplete="new-password" required={isNew}
          label={isNew ? 'كلمة مرور مؤقتة (8 أحرف على الأقل)' : 'كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)'} />
      </FormShell>
    </>
  );
}
