import { GroupsService } from './groups.service';

describe('GroupsService.autoNotifyLessonStarts (09:00 va 12:00 eslatma)', () => {
  // 2026-12-04 Juma (Jum)
  const at = (tkTime: string) => new Date(`2026-12-04T${tkTime}:00+05:00`);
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
  const groups = () => [
    { id: 'a', days: ['Pay', 'Jum', 'Shan'], startTime: '17:00', lastStartNotifiedOn: null },
    { id: 'b', days: ['Dush', 'Sesh'], startTime: '18:00', lastStartNotifiedOn: null }, // bugun dars yo'q
    { id: 'c', days: 'Dush-Jum', startTime: '11:00', lastStartNotifiedOn: null },
    { id: 'd', days: ['Jum'], startTime: '15:00', lastStartNotifiedOn: '12-04@09' }, // 9:00 da yuborilgan
  ];

  it('09:00 da bugun darsi bor guruhlarga eslatma ketadi', async () => {
    const { svc, notify } = mk(groups());
    await svc.autoNotifyLessonStarts(at('09:03'));
    expect(notify.mock.calls.map((c) => c[0])).toEqual(['a', 'c']);
    expect(notify.mock.calls[0]).toEqual(['a', 'auto', true]);
  });

  it("12:00 da darsi boshlangan guruhga yubormaydi, 9:00 dagi yozuv qayta yuborishga to'sqinlik qilmaydi", async () => {
    const { svc, notify } = mk(groups());
    await svc.autoNotifyLessonStarts(at('12:00'));
    expect(notify.mock.calls.map((c) => c[0])).toEqual(['a', 'd']);
  });

  it('boshqa soatlarda hech narsa qilmaydi (dars vaqtida ham)', async () => {
    const { svc, notify, prisma } = mk(groups());
    await svc.autoNotifyLessonStarts(at('17:00'));
    await svc.autoNotifyLessonStarts(at('09:20'));
    expect(notify).not.toHaveBeenCalled();
    expect(prisma.group.findMany).not.toHaveBeenCalled();
  });

  it("boshqa chaqiruv band qilgan bo'lsa yubormaydi", async () => {
    const { svc, prisma, notify } = mk(groups());
    prisma.group.updateMany.mockResolvedValue({ count: 0 });
    await svc.autoNotifyLessonStarts(at('09:00'));
    expect(notify).not.toHaveBeenCalled();
  });
});
