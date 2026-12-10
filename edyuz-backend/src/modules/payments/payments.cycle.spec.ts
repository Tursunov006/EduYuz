import { PaymentsService } from './payments.service';

const D = (s: string) => new Date(s + 'T00:00:00');

describe("To'lov oyi o'quvchi kelgan sanadan", () => {
  it('currentCycle: 25-noyabrda kelgan, 10-dekabr -> 25.11–25.12', () => {
    const c = PaymentsService.currentCycle(D('2026-11-25'), D('2026-12-10'));
    expect(c.start).toEqual(D('2026-11-25'));
    expect(c.end).toEqual(D('2026-12-25'));
    const c2 = PaymentsService.currentCycle(D('2026-11-25'), D('2026-12-25'));
    expect(c2.start).toEqual(D('2026-12-25'));
  });

  it("oy oxiri: 31-yanvar -> 28-fevral", () => {
    expect(PaymentsService.addMonths(D('2027-01-31'), 1)).toEqual(D('2027-02-28'));
  });

  const build = (joinedAt: Date, existing: any = null) => {
    const created: any[] = [];
    const prisma: any = {
      group: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'g1', name: 'Mat', course: { price: 600000 }, students: [{ joinedAt, student: { id: 's', status: 'active', discount: 0 } }] },
        ]),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(existing),
        create: jest.fn((a) => { created.push(a.data); return a; }),
      },
      student: { update: jest.fn(() => ({ balance: 0 })) },
      $transaction: jest.fn((ops) => Promise.all(ops)),
    };
    return { svc: new PaymentsService(prisma, {} as any, {} as any, { get: () => undefined } as any), prisma, created };
  };

  it("davr hali tugamagan bo'lsa yangi oy yechilmaydi (marker = davr boshlangan oy)", async () => {
    jest.useFakeTimers().setSystemTime(D('2026-12-10'));
    const { svc, prisma } = build(D('2026-11-25'), { id: 'old' });
    const res = await svc.chargeMonthly('c');
    expect(prisma.payment.findFirst.mock.calls[0][0].where.OR[0].comment.contains).toBe('[oylik:g1:2026-11]');
    expect(res.count).toBe(0);
    jest.useRealTimers();
  });

  it('yangi davr boshlanganda yechiladi', async () => {
    jest.useFakeTimers().setSystemTime(D('2026-12-26'));
    const { svc, created } = build(D('2026-11-25'));
    await svc.chargeMonthly('c');
    expect(created[0].comment).toContain('[oylik:g1:2026-12]');
    jest.useRealTimers();
  });

  it("davr birinchi kelgan kundan (davomat) boshlanadi: 23-noyabr kelgan, 25-noyabr qo'shilgan", async () => {
    jest.useFakeTimers().setSystemTime(D('2026-12-24'));
    const { svc, prisma, created } = build(D('2026-11-25'));
    prisma.attendance = {
      groupBy: jest.fn().mockResolvedValue([{ groupId: 'g1', studentId: 's', _min: { date: D('2026-11-23') } }]),
    };
    await svc.chargeMonthly('c');
    // 23.12 dan yangi davr: 24-dekabrda yechiladi (25-dekabrni kutmaydi)
    expect(created[0].comment).toContain('[oylik:g1:2026-12]');
    expect(prisma.payment.findFirst.mock.calls[0][0].where.OR[1].paidAt.gte).toEqual(D('2026-12-23'));
    jest.useRealTimers();
  });

  describe('remindUpcomingPayments', () => {
    const mk = (joinedAt: Date, already: any = null, chat: any = 1n) => {
      const logs: any[] = [];
      const tg = { sendMessage: jest.fn().mockResolvedValue(true) };
      const prisma: any = {
        groupStudent: {
          findMany: jest.fn().mockResolvedValue([
            { joinedAt, student: { id: 's', fullName: 'Ali', parentChatId: chat, discount: 0, discountAmount: 400000 },
              group: { id: 'g', name: 'Mat', centerId: 'c', course: { price: 600000 } } },
          ]),
        },
        notificationLog: { findFirst: jest.fn().mockResolvedValue(already), create: jest.fn((a) => logs.push(a.data)) },
      };
      const sms = { isConfigured: () => false };
      return { svc: new PaymentsService(prisma, tg as any, sms as any, {} as any), tg, logs };
    };

    it("muddatga 7 kun qolganda eslatma yuboradi", async () => {
      const { svc, tg, logs } = mk(D('2026-11-25'));
      const r = await svc.remindUpcomingPayments(D('2026-12-18'));
      expect(r.sent).toBe(1);
      expect(tg.sendMessage.mock.calls[0][1]).toContain('25.12.2026');
      expect(tg.sendMessage.mock.calls[0][1]).toContain("200 000 so'm");
      expect(logs[0].kind).toBe('payment_due');
    });

    it("7 kundan ko'p qolgan bo'lsa yoki avval yuborilgan bo'lsa yubormaydi", async () => {
      expect((await mk(D('2026-11-25')).svc.remindUpcomingPayments(D('2026-12-10'))).sent).toBe(0);
      const x = mk(D('2026-11-25'), { id: 'l' });
      expect((await x.svc.remindUpcomingPayments(D('2026-12-20'))).sent).toBe(0);
      expect(x.tg.sendMessage).not.toHaveBeenCalled();
    });
  });
});
