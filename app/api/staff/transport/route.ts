import { json, withStaff } from '@/app/lib/api-auth';
import { transportBoards } from '@/app/lib/transport';
import { todayStr } from '@/app/lib/utils';

// Today's buses with every student's pick-up / drop-off time
export const GET = withStaff(async (_req, s) => {
  const boards = await transportBoards(s.school_id!);
  return json({
    date: todayStr(),
    routes: boards.map((b) => ({
      id: b.id, name: b.name, driver: b.driver_name, driverPhone: b.driver_phone,
      students: b.students.map((x) => ({ id: x.id, name: x.name, address: x.address, pickedUpAt: x.picked_at, droppedOffAt: x.dropped_at })),
    })),
  });
});
