import { GroupsService } from './groups.service';

describe('GroupsService.autoNotifyLessonStarts', () => {
  // 2026-12-04 Juma (Jum), Toshkent 18:03 = UTC 13:03
  const now = new Date('2026-12-04T13:03:00Z');
  const mk = (groups: any[]) => {
    const prisma: any = {
      group: {
        findMany: jest.fn().mockResolvedValue(groups),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const svc = new GroupsService(prisma, {} as any);
    const notify = jest.spyOn(svc, 'notifyLessonStart').mockResolvedValue({ sent: 2 } as any);
    return { svc, prisma, notify };
  };

  it("faqat bugun dars bor va vaqti kelgan guruhga yuboradi", async () => {
    const { svc, notify } = mk([
      { id: 'a', days: ['Pay', 'Jum', 'Shan'], startTime: '18:00', lastStartNotifiedOn: null }, // vaqti keldi
      { id: 'b', days: ['Dush', 'Sesh'], startTime: '18:00', lastStartNotifiedOn: null }, // bugun dars yo'q
      { id: 'c', days: ['Jum'], startTime: '19:00', lastStartNotifiedOn: null }, // hali erta
      { id: 'd', days: ['Jum'], startTime: '17:30', lastStartNotifiedOn: null }, // 33 daqiqa o'tgan
      { id: 'e', days: 'Dush-Jum', startTime: '18:00', lastStartNotifiedOn: '2026-12-04' }, // bugun yuborilgan
    ]);
    const r = await svc.autoNotifyLessonStarts(now);
    expect(notify.mock.calls.map((c) => c[0])).toEqual(['a']);
    expect(r.notified).toBe(1);
  });

  it("boshqa chaqiruv allaqachon band qilgan bo'lsa yubormaydi", async () => {
    const { svc, prisma, notify } = mk([{ id: 'a', days: ['Jum'], startTime: '18:00', lastStartNotifiedOn: null }]);
    prisma.group.updateMany.mockResolvedValue({ count: 0 });
    await svc.autoNotifyLessonStarts(now);
    expect(notify).not.toHaveBeenCalled();
  });
});
