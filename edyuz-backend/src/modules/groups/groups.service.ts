import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SmsService } from '../sms/sms.service';
import { PaymentsService } from '../payments/payments.service';
import { TelegramService } from '../telegram/telegram.service';
import { CreateGroupDto } from './dto/create-group.dto';
import { UpdateGroupDto } from './dto/update-group.dto';
import { AddStudentToGroupDto } from './dto/add-student.dto';

@Injectable()
export class GroupsService {
  constructor(
    private prisma: PrismaService,
    private telegram: TelegramService,
    private sms?: SmsService,
  ) {}

  // Bitta Telegram chatga shundan ko'p faol o'quvchi ulangan bo'lsa, u ota-onaning shaxsiy chati emas (umumiy chat)
  static readonly SHARED_CHAT_LIMIT = 3;

  async create(dto: CreateGroupDto, creatorId: string) {
    // Markaz controller'da foydalanuvchi tokenidan aniqlanadi.
    // (Avval markaz berilmasa bazadagi "birinchi uchragan" markaz olinardi —
    // ya'ni guruh begona markazga yozilib qolishi mumkin edi.)
    const centerId = dto.centerId;
    if (!centerId) {
      throw new BadRequestException('Markaz aniqlanmadi');
    }

    // Kurs tanlanmagan bo'lsa — shu markazning birinchi kursi yoki standart kurs
    let courseId = dto.courseId;
    if (!courseId) {
      let course = await this.prisma.course.findFirst({ where: { centerId } });
      if (!course) {
        course = await this.prisma.course.create({
          data: { title: 'Dasturlash Asoslari', price: 500000, centerId },
        });
      }
      courseId = course.id;
    }

    // O'qituvchi tanlanmagan bo'lsa — shu markazning birinchi o'qituvchisi,
    // u ham bo'lmasa guruhni yaratayotgan xodimning o'zi.
    // (Avval qat'iy "+998900000001" raqamli, yaroqsiz parol hash'li soxta o'qituvchi
    // yaratilardi; telefon unikal bo'lgani uchun ikkinchi markazda bu xatoga olib kelardi.)
    let teacherId = dto.teacherId;
    if (!teacherId) {
      const teacher = await this.prisma.user.findFirst({
        where: { centerId, role: 'teacher', isActive: true },
      });
      teacherId = teacher?.id || creatorId;
    }

    let formattedDays = dto.days;
    if (typeof dto.days === 'string') {
      formattedDays = dto.days.split(/[-,\/]/).map((s: string) => s.trim());
    }

    return this.prisma.group.create({
      data: {
        centerId,
        courseId,
        teacherId,
        name: dto.name,
        room: dto.room?.trim() || null,
        days: formattedDays || ['Dushanba', 'Chorshanba', 'Juma'],
        startTime: dto.startTime,
        endTime: dto.endTime,
      },
      include: {
        course: true,
        teacher: {
          select: {
            id: true,
            fullName: true,
            phone: true,
          },
        },
      },
    });
  }

  async findAll(centerId?: string, courseId?: string, teacherId?: string, archived = false) {
    return this.prisma.group.findMany({
      where: {
        archivedAt: archived ? { not: null } : null,
        ...(centerId && { centerId }),
        ...(courseId && { courseId }),
        ...(teacherId && { teacherId }),
      },
      include: {
        course: true,
        teacher: {
          select: {
            id: true,
            fullName: true,
            phone: true,
          },
        },
        _count: {
          select: {
            students: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // "Dars boshlanyapti" xabari guruhdagi har bir faol o'quvchining ota-onasiga yuboriladi:
  // o'z Telegram chati ulangan bo'lsa — Telegram, aks holda (ulanmagan yoki umumiy chat) — SMS (Eskiz sozlangan bo'lsa).
  async notifyLessonStart(groupId: string, source: 'auto' | 'manual' = 'manual', reminder = false) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: { students: { include: { student: true } } },
    });
    if (!group) throw new NotFoundException('Guruh topilmadi');

    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const active = group.students.map((gs) => gs.student).filter((st) => st.status === 'active');
    let sent = 0;
    let failed = 0;
    let noTelegram = 0;
    let smsSent = 0;
    const seen = new Set<string>();

    // Umumiy chatlar: bir chatga SHARED_CHAT_LIMIT dan ko'p faol o'quvchi ulangan
    const chatIds = [...new Set(active.map((st) => st.parentChatId).filter((c): c is bigint => c != null))];
    const shared = new Set<string>();
    if (chatIds.length) {
      const counts = await this.prisma.student
        .groupBy({ by: ['parentChatId'], where: { parentChatId: { in: chatIds }, status: 'active' }, _count: { _all: true } })
        .catch(() => [] as any[]);
      for (const c of counts as any[]) if (c._count._all > GroupsService.SHARED_CHAT_LIMIT) shared.add(String(c.parentChatId));
    }
    const smsOn = !!this.sms?.isConfigured();

    const logs: { studentId: string; studentName: string; status: string }[] = [];
    for (const st of active) {
      const isShared = !!st.parentChatId && shared.has(String(st.parentChatId));
      // Umumiy chatdagilar SMS ishlasagina SMS'ga o'tadi; aks holda avvalgidek umumiy chatga ketadi
      if (!st.parentChatId || (isShared && smsOn && st.parentPhone)) {
        if (smsOn && st.parentPhone) {
          const smsText = reminder
            ? `EduYuz: Farzandingiz ${st.fullName}ning ${group.name} guruhi darsi bugun soat ${group.startTime} da boshlanadi.`
            : `EduYuz: Farzandingiz ${st.fullName}ning ${group.name} guruhi darsi ${group.startTime} da boshlanadi.`;
          const r = await this.sms!.sendSms(st.parentPhone, smsText).catch(() => ({ success: false }));
          if (r.success) smsSent++;
          else failed++;
          logs.push({ studentId: st.id, studentName: st.fullName, status: r.success ? 'sms_sent' : 'sms_failed' });
        } else {
          noTelegram++;
          logs.push({ studentId: st.id, studentName: st.fullName, status: 'no_telegram' });
        }
        continue;
      }
      const text = reminder
        ? `📅 <b>Bugun dars bor!</b>\n\n` +
          `Farzandingiz <b>${esc(st.fullName)}</b>ning <b>${esc(group.name)}</b> guruhi darsi ` +
          `bugun soat <b>${esc(group.startTime)}</b> da boshlanadi.`
        : `⏰ <b>Dars boshlanyapti!</b>\n\n` +
          `Farzandingiz <b>${esc(st.fullName)}</b>ning <b>${esc(group.name)}</b> guruhi darsi ` +
          `<b>${esc(group.startTime)}</b> da boshlanadi.`;
      const key = `${st.parentChatId}:${st.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ok = await this.telegram.sendMessage(st.parentChatId, text).catch(() => false);
      if (ok) sent++;
      else failed++;
      logs.push({ studentId: st.id, studentName: st.fullName, status: ok ? 'sent' : 'failed' });
    }
    if (logs.length) {
      await this.prisma.notificationLog
        .createMany({
          data: logs.map((l) => ({ ...l, centerId: group.centerId, groupId: group.id, kind: reminder ? 'lesson_reminder' : 'lesson_start', source })),
        })
        .catch(() => undefined); // tarix yozilmasa ham xabar yuborilgan bo'ladi
    }

    return {
      sent: sent + smsSent,
      smsSent,
      failed,
      noTelegram,
      total: active.length,
      message:
        sent + smsSent > 0
          ? `${sent + smsSent} ta ota-onaga xabar yuborildi` + (smsSent ? ` (${smsSent} tasi SMS)` : '') + (noTelegram ? `, ${noTelegram} tasiga yetmadi` : '')
          : active.length === 0
            ? "Guruhda faol o'quvchi yo'q"
            : "Xabar yuborilmadi: ota-onalar Telegram botga ulanmagan",
    };
  }

  // Avtomatik eslatma: har kuni soat 09:00 va 12:00 da (Toshkent) bugun darsi bor guruhlarning
  // ota-onalariga "Bugun dars bor" xabari. Dars allaqachon boshlangan guruhlarga yuborilmaydi.
  // Supabase cron har 5 daqiqada chaqiradi; har bir vaqt uchun guruhga faqat bir marta ketadi.
  static readonly REMINDER_HOURS = [9, 12];

  async autoNotifyLessonStarts(now: Date = new Date()) {
    const tk = new Date(now.getTime() + 5 * 60 * 60 * 1000); // Toshkent = UTC+5
    const hour = tk.getUTCHours();
    const nowMin = hour * 60 + tk.getUTCMinutes();
    if (!GroupsService.REMINDER_HOURS.includes(hour) || tk.getUTCMinutes() >= 15) {
      return { checked: 0, notified: 0, results: [] };
    }
    const slot = `${tk.toISOString().slice(5, 10)}@${String(hour).padStart(2, '0')}`; // masalan 12-04@09
    const dayKey = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'][tk.getUTCDay()];

    const groups = await this.prisma.group.findMany({
      where: { archivedAt: null },
      select: { id: true, days: true, startTime: true, lastStartNotifiedOn: true },
    });
    const due = groups.filter((g) => {
      const days = Array.isArray(g.days) ? (g.days as string[]) : String(g.days || '').split(/[-,\s]+/);
      if (!days.includes(dayKey) || g.lastStartNotifiedOn === slot) return false;
      const m = /^(\d{1,2}):(\d{2})$/.exec(g.startTime || '');
      if (!m) return false;
      return Number(m[1]) * 60 + Number(m[2]) > nowMin; // dars hali boshlanmagan
    });

    const results: { groupId: string; sent: number }[] = [];
    for (const g of due) {
      // Bir vaqtda ikki chaqiruv bo'lsa ham faqat bittasi yuboradi
      const claimed = await this.prisma.group.updateMany({
        where: { id: g.id, OR: [{ lastStartNotifiedOn: null }, { lastStartNotifiedOn: { not: slot } }] },
        data: { lastStartNotifiedOn: slot },
      });
      if (claimed.count !== 1) continue;
      const r = await this.notifyLessonStart(g.id, 'auto', true).catch(() => ({ sent: 0 }));
      results.push({ groupId: g.id, sent: r.sent });
    }
    return { checked: groups.length, notified: results.length, results };
  }

  // Guruh bo'yicha oxirgi xabarlar tarixi (yangilari birinchi)
  listNotifications(groupId: string) {
    return this.prisma.notificationLog.findMany({
      where: { groupId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async findOne(id: string) {
    const group = await this.prisma.group.findUnique({
      where: { id },
      include: {
        course: true,
        teacher: {
          select: {
            id: true,
            fullName: true,
            phone: true,
          },
        },
        students: {
          include: {
            student: true,
          },
        },
      },
    });

    if (!group) {
      throw new NotFoundException('Guruh topilmadi');
    }

    // Har bir o'quvchi uchun joriy to'lov oyi qachongacha to'langan (paidUntil):
    // shu davr uchun oylik yechilgan va balans manfiy bo'lmasa — davr tugash sanasi.
    const now = new Date();
    const charges = await this.prisma.payment.findMany({
      where: {
        studentId: { in: group.students.map((gs) => gs.studentId) },
        amount: { lt: 0 },
        comment: { contains: `[oylik:${group.id}:` },
      },
      select: { studentId: true, comment: true, paidAt: true },
    });
    const firstRows = await this.prisma.attendance.groupBy({
      by: ['studentId'],
      where: { groupId: group.id, status: { not: 'absent' } },
      _min: { date: true },
    });
    const first = new Map(firstRows.map((r) => [r.studentId, r._min.date]));
    const students = group.students.map((gs) => {
      // To'lov oyi birinchi kelgan kundan (davomat), bo'lmasa qo'shilgan sanadan
      const cycle = PaymentsService.currentCycle(first.get(gs.studentId) || gs.joinedAt, now);
      const marker = `[oylik:${group.id}:${PaymentsService.periodKey(cycle.start)}]`;
      const charged = charges.some(
        (c) => c.studentId === gs.studentId && (c.comment?.includes(marker) || c.paidAt >= cycle.start),
      );
      const paidUntil = charged && Number(gs.student.balance) >= 0 ? cycle.end : null;
      return { ...gs, paidUntil };
    });

    return { ...group, students };
  }

  async update(id: string, dto: UpdateGroupDto) {
    await this.findOne(id);

    // Kunlar formadan "Dush-Chor-Jum" ko'rinishida keladi: yaratishdagi kabi ro'yxatga aylantiriladi
    const { archived, ...rest } = dto;
    const data: any = { ...rest };
    if (dto.room !== undefined) data.room = dto.room?.trim() || null;
    if (archived !== undefined) {
      data.archivedAt = archived ? new Date() : null;
    }
    if (typeof dto.days === 'string') {
      data.days = dto.days.split(/[-,\/]/).map((s: string) => s.trim()).filter(Boolean);
    }

    return this.prisma.group.update({
      where: { id },
      data,
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    return this.prisma.group.delete({
      where: { id },
    });
  }

  async addStudent(groupId: string, dto: AddStudentToGroupDto) {
    await this.findOne(groupId);

    const student = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
    });
    if (!student) {
      throw new NotFoundException('O\'quvchi topilmadi');
    }

    const existing = await this.prisma.groupStudent.findUnique({
      where: {
        groupId_studentId: {
          groupId,
          studentId: dto.studentId,
        },
      },
    });

    if (existing) {
      throw new ConflictException('O\'quvchi ushbu guruhga allaqachon biriktirilgan');
    }

    return this.prisma.groupStudent.create({
      data: {
        groupId,
        studentId: dto.studentId,
      },
      include: {
        student: true,
      },
    });
  }

  async removeStudent(groupId: string, studentId: string) {
    const record = await this.prisma.groupStudent.findUnique({
      where: {
        groupId_studentId: {
          groupId,
          studentId,
        },
      },
    });

    if (!record) {
      throw new NotFoundException('O\'quvchi ushbu guruhda mavjud emas');
    }

    // Guruhdan chiqarilganda shu guruhdagi bugungi va keyingi kunlar davomati ham o'chiriladi
    // (o'tgan kunlar tarixi saqlanadi). Avval chiqarilgan o'quvchi bugun "keldi" bo'lib qolardi.
    const now = new Date();
    const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const [, removed] = await this.prisma.$transaction([
      this.prisma.attendance.deleteMany({ where: { groupId, studentId, date: { gte: today } } }),
      this.prisma.groupStudent.delete({
        where: { groupId_studentId: { groupId, studentId } },
      }),
    ]);
    return removed;
  }
}
