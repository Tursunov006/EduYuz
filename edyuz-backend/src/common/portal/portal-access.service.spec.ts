import { ForbiddenException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { PortalAccessService } from './portal-access.service';

const BOT_TOKEN = '123456:TEST-bot-token';

/** Telegram'ning o'zi kabi initData yasash (testlar uchun). */
function makeInitData(fields: Record<string, string>, botToken = BOT_TOKEN): string {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

describe('PortalAccessService', () => {
  const OLD_ENV = process.env;
  let svc: PortalAccessService;
  const prisma = { groupStudent: { findUnique: jest.fn() } };

  beforeEach(() => {
    process.env = { ...OLD_ENV, PORTAL_SECRET: 'test-portal-secret-1234567890' };
    prisma.groupStudent.findUnique.mockReset();
    svc = new PortalAccessService(prisma as any);
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  describe('sign / verify', () => {
    it('imzolangan token shu o\'quvchi ID sini qaytaradi', () => {
      const t = svc.sign('stu-1');
      expect(svc.verify(t)).toBe('stu-1');
    });

    it('o\'zgartirilgan o\'quvchi ID li token rad etiladi', () => {
      const t = svc.sign('stu-1');
      const forged = t.replace('stu-1', 'stu-2');
      expect(svc.verify(forged)).toBeNull();
    });

    it('muddati o\'tgan token rad etiladi', () => {
      const t = svc.sign('stu-1', 60, Date.now() - 120_000);
      expect(svc.verify(t)).toBeNull();
    });

    it('boshqa kalit bilan imzolangan token rad etiladi', () => {
      const t = svc.sign('stu-1');
      process.env.PORTAL_SECRET = 'another-secret-abcdefghijk';
      expect(new PortalAccessService(prisma as any).verify(t)).toBeNull();
    });

    it('bo\'sh va noto\'g\'ri formatdagi qiymatlar rad etiladi', () => {
      expect(svc.verify(undefined)).toBeNull();
      expect(svc.verify('')).toBeNull();
      expect(svc.verify('stu-1')).toBeNull();
      expect(svc.verify('v1.stu-1.abc.sig')).toBeNull();
    });
  });

  describe('assertStudent', () => {
    it('to\'g\'ri token bilan o\'tadi', () => {
      expect(() => svc.assertStudent(svc.sign('stu-1'), 'stu-1')).not.toThrow();
    });

    it('tokensiz (faqat UUID bilan) so\'rov rad etiladi', () => {
      expect(() => svc.assertStudent(undefined, 'stu-1')).toThrow(ForbiddenException);
    });

    it('boshqa o\'quvchining tokeni bilan rad etiladi', () => {
      expect(() => svc.assertStudent(svc.sign('stu-2'), 'stu-1')).toThrow(ForbiddenException);
    });
  });

  describe('assertGroupMember', () => {
    it('o\'quvchi guruhda bo\'lsa o\'tadi', async () => {
      prisma.groupStudent.findUnique.mockResolvedValue({ groupId: 'g1' });
      await expect(svc.assertGroupMember(svc.sign('stu-1'), 'g1')).resolves.toBeUndefined();
      expect(prisma.groupStudent.findUnique).toHaveBeenCalledWith({
        where: { groupId_studentId: { groupId: 'g1', studentId: 'stu-1' } },
        select: { groupId: true },
      });
    });

    it('o\'quvchi guruhda bo\'lmasa rad etiladi', async () => {
      prisma.groupStudent.findUnique.mockResolvedValue(null);
      await expect(svc.assertGroupMember(svc.sign('stu-1'), 'g2')).rejects.toThrow(ForbiddenException);
    });

    it('tokensiz rad etiladi va bazaga murojaat qilinmaydi', async () => {
      await expect(svc.assertGroupMember(undefined, 'g1')).rejects.toThrow(ForbiddenException);
      expect(prisma.groupStudent.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('verifyTelegramInitData', () => {
    const now = Date.now();
    const fresh = String(Math.floor(now / 1000) - 60);
    const user = JSON.stringify({ id: 987654321, first_name: 'Ota' });

    it('Telegram imzosi to\'g\'ri bo\'lsa foydalanuvchi ID sini qaytaradi', () => {
      const initData = makeInitData({ auth_date: fresh, query_id: 'AAE', user });
      expect(svc.verifyTelegramInitData(initData, BOT_TOKEN, now)).toBe('987654321');
    });

    it('boshqa bot tokeni bilan imzolangan initData rad etiladi', () => {
      const initData = makeInitData({ auth_date: fresh, user }, '999:OTHER');
      expect(svc.verifyTelegramInitData(initData, BOT_TOKEN, now)).toBeNull();
    });

    it('user maydoni o\'zgartirilsa rad etiladi', () => {
      const initData = makeInitData({ auth_date: fresh, user });
      const tampered = initData.replace('987654321', '111111111');
      expect(svc.verifyTelegramInitData(tampered, BOT_TOKEN, now)).toBeNull();
    });

    it('24 soatdan eski initData rad etiladi', () => {
      const old = String(Math.floor(now / 1000) - 2 * 24 * 60 * 60);
      const initData = makeInitData({ auth_date: old, user });
      expect(svc.verifyTelegramInitData(initData, BOT_TOKEN, now)).toBeNull();
    });

    it('hash yo\'q yoki bot tokeni sozlanmagan bo\'lsa rad etiladi', () => {
      expect(svc.verifyTelegramInitData(`auth_date=${fresh}&user=${encodeURIComponent(user)}`, BOT_TOKEN, now)).toBeNull();
      const initData = makeInitData({ auth_date: fresh, user });
      expect(svc.verifyTelegramInitData(initData, undefined, now)).toBeNull();
    });
  });
});
