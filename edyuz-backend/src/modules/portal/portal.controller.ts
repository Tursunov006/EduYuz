import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { PortalAccessService } from '../../common/portal/portal-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { PortalSessionDto } from './portal-session.dto';

/**
 * Telegram Mini App uchun kirish: ota-ona botdagi "Mini ilova" tugmasini bosganda
 * frontend `initData` ni shu yerga yuboradi. Imzo to'g'ri bo'lsa, shu Telegram chatiga
 * ulangan farzandlar ro'yxati va har biri uchun portal tokeni qaytariladi.
 */
@Controller('portal')
export class PortalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly portal: PortalAccessService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('session')
  async session(@Body() dto: PortalSessionDto) {
    const botToken = this.config.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    const chatId = this.portal.verifyTelegramInitData(dto.initData, botToken);
    if (!chatId) {
      throw new UnauthorizedException("Telegram ma'lumotlari tasdiqlanmadi. Ilovani bot orqali qayta oching.");
    }

    const students = await this.prisma.student.findMany({
      where: { parentChatId: BigInt(chatId), status: 'active' },
      select: { id: true, fullName: true },
      orderBy: { createdAt: 'asc' },
      take: 10,
    });

    return {
      students: students.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        token: this.portal.sign(s.id),
      })),
    };
  }
}
