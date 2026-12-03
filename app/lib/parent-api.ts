import { isUuid } from './utils';
import { getChild, type Child } from './parent-data';
import type { Parent } from './parent-auth';

// The child with this id, only if linked to this parent
export async function ownChild(parent: Parent, id: string): Promise<Child | null> {
  return isUuid(id) ? getChild(parent.id, id) : null;
}

export const mapChild = (c: Child) => ({
  id: c.id, name: c.full_name, status: c.status, school: c.school_name,
  enrolled: !!c.enrollment_id, className: c.class_name, groupName: c.group_name,
  transport: c.route_name ? { route: c.route_name, driver: c.driver_name, phone: c.driver_phone } : null,
});

export const readJson = async <T>(req: Request): Promise<Partial<T>> => ((await req.json().catch(() => null)) ?? {}) as Partial<T>;
