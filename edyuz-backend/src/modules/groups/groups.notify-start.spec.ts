import { GroupsService } from './groups.service';

const mk = (students: any[], counts: any[] = [], smsOn = false) => {
  const prisma: any = {
    notificationLog: { createMany: jest.fn().mockResolvedValue({}) },
    student: { groupBy: jest.fn().mockResolvedValue(counts) },
    group: { findUnique: jest.fn().mockResolvedValue({ id: 'g1', centerId: 'c1', name: 'IT <01>', startTime: '18:00', students: students.map((student) => ({ student })) }) },
  };
  const telegram: any = { sendMessage: jest.fn().mockResolvedValue(true) };
  const sms: any = { isConfigured: () => smsOn, sendSms: jest.fn().mockResolvedValue({ success: true, status: 'sent' }) };
  return { svc: new GroupsService(prisma, telegram, sms), telegram, sms };
};

describe('GroupsService.notifyLessonStart', () => {
  it("faqat faol va Telegram'ga ulangan ota-onalarga yuboradi, qolganini sanaydi", async () => {
    const { svc, telegram } = mk([
      { id: 'a', fullName: 'Ali', status: 'active', parentChatId: BigInt(11) },
      { id: 'b', fullName: 'Vali', status: 'active', parentChatId: null },
      { id: 'c', fullName: 'Sami', status: 'dropped', parentChatId: BigInt(33) },
      { id: 'd', fullName: 'Hasan', status: 'inactive', parentChatId: BigInt(44) },
    ]);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ sent: 1, failed: 0, noTelegram: 1, total: 2 });
    expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
    const [chat, text] = telegram.sendMessage.mock.calls[0];
    expect(String(chat)).toBe('11');
    expect(text).toContain('Ali');
    expect(text).toContain('18:00');
    expect(text).toContain('IT &lt;01&gt;'); // HTML xavfsiz
  });

  it("Telegram xato qaytarsa 'failed' sanaladi", async () => {
    const { svc, telegram } = mk([{ id: 'a', fullName: 'Ali', status: 'active', parentChatId: BigInt(11) }]);
    telegram.sendMessage.mockResolvedValue(false);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ sent: 0, failed: 1 });
  });

  it("bitta chatga ulangan har bir o'quvchi uchun alohida, ismi bilan xabar ketadi", async () => {
    const { svc, telegram } = mk([
      { id: 'a', fullName: 'Ali', status: 'active', parentChatId: BigInt(99) },
      { id: 'b', fullName: 'Vali', status: 'active', parentChatId: BigInt(99) },
    ]);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ sent: 2, noTelegram: 0 });
    expect(telegram.sendMessage.mock.calls[0][1]).toContain('Ali');
    expect(telegram.sendMessage.mock.calls[1][1]).toContain('Vali');
  });
});

describe('notifyLessonStart SMS zaxira', () => {
  it("Telegram'ga ulanmagan ota-onaga SMS ketadi (SMS sozlangan bo'lsa)", async () => {
    const { svc, telegram, sms } = mk([
      { id: 'a', fullName: 'Ali', status: 'active', parentChatId: BigInt(11), parentPhone: '901111111' },
      { id: 'b', fullName: 'Vali', status: 'active', parentChatId: null, parentPhone: '902222222' },
    ], [], true);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ sent: 2, smsSent: 1, noTelegram: 0 });
    expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
    expect(sms.sendSms).toHaveBeenCalledWith('902222222', expect.stringContaining('Vali'));
  });

  it("umumiy chatdagilar SMS oladi, umumiy chatga yuborilmaydi", async () => {
    const st = (id: string) => ({ id, fullName: id, status: 'active', parentChatId: BigInt(99), parentPhone: '90' + id });
    const { svc, telegram, sms } = mk([st('a'), st('b')], [{ parentChatId: BigInt(99), _count: { _all: 18 } }], true);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ smsSent: 2 });
    expect(telegram.sendMessage).not.toHaveBeenCalled();
    expect(sms.sendSms).toHaveBeenCalledTimes(2);
  });

  it("SMS sozlanmagan bo'lsa umumiy chatga avvalgidek ketadi", async () => {
    const st = (id: string) => ({ id, fullName: id, status: 'active', parentChatId: BigInt(99), parentPhone: '90' + id });
    const { svc, telegram, sms } = mk([st('a'), st('b')], [{ parentChatId: BigInt(99), _count: { _all: 18 } }], false);
    const r = await svc.notifyLessonStart('g1');
    expect(r).toMatchObject({ sent: 2, smsSent: 0 });
    expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
    expect(sms.sendSms).not.toHaveBeenCalled();
  });
});

describe('notifyLessonStart tarixi', () => {
  it("har o'quvchi uchun holatni yozadi", async () => {
    const createMany = jest.fn().mockResolvedValue({});
    const prisma: any = {
      notificationLog: { createMany },
      student: { groupBy: jest.fn().mockResolvedValue([]) },
      group: { findUnique: jest.fn().mockResolvedValue({ id: 'g1', centerId: 'c1', name: 'IT', startTime: '18:00', students: [
        { student: { id: 'a', fullName: 'Ali', status: 'active', parentChatId: BigInt(1) } },
        { student: { id: 'b', fullName: 'Vali', status: 'active', parentChatId: null } },
      ] }) },
    };
    const svc = new GroupsService(prisma, { sendMessage: jest.fn().mockResolvedValue(true) } as any);
    await svc.notifyLessonStart('g1', 'auto');
    expect(createMany.mock.calls[0][0].data).toEqual([
      { studentId: 'a', studentName: 'Ali', status: 'sent', centerId: 'c1', groupId: 'g1', kind: 'lesson_start', source: 'auto' },
      { studentId: 'b', studentName: 'Vali', status: 'no_telegram', centerId: 'c1', groupId: 'g1', kind: 'lesson_start', source: 'auto' },
    ]);
  });
});
