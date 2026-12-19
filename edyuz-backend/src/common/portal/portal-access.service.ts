import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../modules/prisma/prisma.service';
import { resolveJwtSecret } from '../jwt-secret';

/**
 * O'quvchi / ota-ona portali (va Telegram Mini App) uchun kirish nazorati.
 *
 * Avval portal API'lari (o'quvchi profili, davomat, to'lovlar, sertifikatlar, LMS,
 * vazifa topshirish) o'quvchining UUID'sini bilgan har qanday odamga loginsiz ochiq edi.
 * Endi anonim so'rov `X-Portal-Token` sarlavhasida shu o'quvchi uchun imzolangan
 * token bo'lsagina bajariladi.
 *
 * Token qayerdan olinadi:
 *  1. Bot yuboradigan "Mini ilova" / "Portal" havolalarida (`?studentId=...&t=...`).
 *  2. Telegram Mini App ichida: frontend `initData` ni `POST /portal/session` ga yuboradi,
 *     server Telegram imzosini tekshiradi va shu chatga ulangan farzandlar uchun token beradi.
 *
 * Token formati: `v1.<studentId>.<expiresAtSec>.<imzo>` — serverda saqlanmaydi (stateless),
 * imzo HMAC-SHA256 bilan PORTAL_SECRET (bo'lmasa JWT_SECRET) kalitida olinadi.
 */
@Injectable()
export class PortalAccessService {
  static readonly HEADER = 'x-portal-token';
  /** Havola tokeni amal qilish muddati: bot xabaridagi tugma uzoq vaqt ishlashi kerak. */
  static readonly LINK_TTL_SEC = 180 * 24 * 60 * 60;
  /** Telegram initData eskirgan hisoblanadigan muddat. */
  static readonly INIT_DATA_MAX_AGE_SEC = 24 * 60 * 60;

  private readonly logger = new Logger(PortalAccessService.name);

  constructor(private readonly prisma: PrismaService) {}

  private key(): string {
    const own = process.env.PORTAL_SECRET?.trim();
    return own && own.length >= 16 ? own : `portal:${resolveJwtSecret()}`;
  }

  private signature(studentId: string, exp: number): string {
    return createHmac('sha256', this.key())
      .update(`portal:v1:${studentId}:${exp}`)
      .digest('base64url')
      .slice(0, 32);
  }

  /** O'quvchi uchun portal tokeni yaratish. */
  sign(studentId: string, ttlSec = PortalAccessService.LINK_TTL_SEC, now = Date.now()): string {
    const exp = Math.floor(now / 1000) + ttlSec;
    return `v1.${studentId}.${exp}.${this.signature(studentId, exp)}`;
  }

  /** Token to'g'ri va muddati o'tmagan bo'lsa — o'quvchi ID, aks holda null. */
  verify(token: string | null | undefined, now = Date.now()): string | null {
    if (!token || typeof token !== 'string' || token.length > 200) return null;
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const [, studentId, expRaw, sig] = parts;
    const exp = Number(expRaw);
    if (!studentId || !Number.isInteger(exp)) return null;
    if (exp * 1000 < now) return null;
    const expected = Buffer.from(this.signature(studentId, exp));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    return studentId;
  }

  /** Anonim so'rov shu o'quvchi uchun tokenga ega ekanini talab qiladi. */
  assertStudent(token: string | null | undefined, studentId: string | null | undefined): void {
    const owner = this.verify(token);
    if (!owner || !studentId || owner !== studentId) {
      throw new ForbiddenException(
        "Portal havolasi yaroqsiz yoki eskirgan. Iltimos, havolani bot orqali qayta oching.",
      );
    }
  }

  /** Anonim so'rov: token egasi shu guruhda o'qishi kerak (LMS darslari uchun). */
  async assertGroupMember(token: string | null | undefined, groupId: string): Promise<void> {
    const owner = this.verify(token);
    if (owner) {
      const link = await this.prisma.groupStudent.findUnique({
        where: { groupId_studentId: { groupId, studentId: owner } },
        select: { groupId: true },
      });
      if (link) return;
    }
    throw new ForbiddenException(
      "Portal havolasi yaroqsiz yoki eskirgan. Iltimos, havolani bot orqali qayta oching.",
    );
  }

  /**
   * Telegram Mini App `initData` imzosini tekshiradi (Telegram rasmiy algoritmi):
   *   secret = HMAC_SHA256(key="WebAppData", msg=bot_token)
   *   hash   = hex(HMAC_SHA256(key=secret, msg=data_check_string))
   * data_check_string — `hash` dan boshqa barcha maydonlar, kalit bo'yicha saralangan,
   * `key=value` ko'rinishida `\n` bilan qo'shilgan.
   *
   * @returns Telegram foydalanuvchi ID (chat ID) yoki imzo noto'g'ri/eskirgan bo'lsa null.
   */
  verifyTelegramInitData(
    initData: string | null | undefined,
    botToken: string | null | undefined,
    now = Date.now(),
  ): string | null {
    if (!initData || !botToken || initData.length > 4096) return null;
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(initData);
    } catch {
      return null;
    }
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;

    const dataCheckString = [...params.entries()]
      .filter(([k]) => k !== 'hash')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(dataCheckString).digest();
    const given = Buffer.from(hash, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(expected, given)) return null;

    const authDate = Number(params.get('auth_date'));
    if (!Number.isFinite(authDate) || now / 1000 - authDate > PortalAccessService.INIT_DATA_MAX_AGE_SEC) {
      return null;
    }

    try {
      const user = JSON.parse(params.get('user') || 'null');
      const id = user?.id;
      if (typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id))) return String(id);
    } catch {
      this.logger.warn('Telegram initData: user maydoni o\'qilmadi');
    }
    return null;
  }
}
