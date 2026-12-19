import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentType } from '@prisma/client';

import { TelegramService } from '../telegram/telegram.service';
import { SmsService } from '../sms/sms.service';
import { PortalAccessService } from '../../common/portal/portal-access.service';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private prisma: PrismaService,
    private telegramService: TelegramService,
    private smsService: SmsService,
    private configService: ConfigService,
    @Optional() private portalAccess?: PortalAccessService,
  ) {}

  private md5(value: string): string {
    return createHash('md5').update(value).digest('hex');
  }

  // Imzolarni vaqt bo'yicha hujumga chidamli taqqoslash
  private safeEqual(a: string, b: string): boolean {
    const x = Buffer.from(String(a || '').toLowerCase());
    const y = Buffer.from(String(b || '').toLowerCase());
    return x.length === y.length && timingSafeEqual(x, y);
  }

  // To'lov tizimi tranzaksiyasi allaqachon yozilganmi (webhook qayta kelganda ikki marta
  // balans oshmasligi uchun). Tranzaksiya ID izoh ichidagi "(Tr: ...)" belgisi orqali topiladi.
  private async findByExternalRef(studentId: string, ref: string) {
    return this.prisma.payment.findFirst({
      where: { studentId, comment: { contains: `(Tr: ${ref})` } },
    });
  }

  async create(dto: CreatePaymentDto) {
    const student = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
    });
    if (!student) {
      throw new NotFoundException('O\'quvchi topilmadi');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          studentId: dto.studentId,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod,
          comment: dto.comment,
        },
        include: {
          student: true,
        },
      });

      // Talaba balansini oshirish
      const updatedStudent = await tx.student.update({
        where: { id: dto.studentId },
        data: {
          balance: {
            increment: dto.amount,
          },
        },
      });

      return { payment, newBalance: Number(updatedStudent.balance) };
    });

    // Telegramga kvitansiya yuborish
    if (student.parentChatId) {
      await this.telegramService
        .sendPaymentReceipt(
          student.parentChatId,
          student.fullName,
          dto.amount,
          dto.paymentMethod,
          result.newBalance,
          dto.comment,
        )
        .catch((e) => this.logger.error(`Telegram to'lov cheki xatosi: ${e.message}`));
    }

    // SMS orqali kvitansiya yuborish
    if (student.parentPhone && !student.parentChatId) {
      await this.smsService
        .sendPaymentReceipt(
          student.parentPhone,
          student.fullName,
          dto.amount,
          result.newBalance,
        )
        .catch((e) => this.logger.error(`SMS to'lov cheki xatosi: ${e.message}`));
    }

    return result.payment;
  }

  // Oylik avtomatik to'lov yechish (Avtomatik Billing)
  async chargeMonthly(centerId: string, groupId?: string) {
    const groups = await this.prisma.group.findMany({
      // Arxivdagi (kursi tugagan) guruhlardan oylik to'lov yechilmaydi
      where: { centerId, archivedAt: null, ...(groupId ? { id: groupId } : {}) },
      include: {
        course: true,
        students: {
          include: {
            student: true,
          },
        },
      },
    });

    // Har bir o'quvchining to'lov oyi o'zi guruhga qo'shilgan sanadan hisoblanadi:
    // 25-noyabrda kelgan bo'lsa, 25-noyabr–25-dekabr bir oy, keyingisi 25-dekabrdan.
    const now = new Date();

    let count = 0;
    let skipped = 0;
    let totalCharged = 0;
    const first = await this.firstAttendance(groups.map((g) => g.id));

    for (const group of groups) {
      const price = Number(group.course?.price || 0);
      if (price <= 0 || !group.students) continue;

      for (const item of group.students) {
        const student = item.student;
        if (!student || student.status !== 'active') continue;

        // Joriy to'lov davri (o'quvchi kelgan sanadan boshlab) va uning boshlanish oyi
        const cycle = PaymentsService.currentCycle(
          PaymentsService.anchor(first, group.id, student.id, item.joinedAt),
          now,
        );
        const period = PaymentsService.periodKey(cycle.start);
        const monthStart = new Date(cycle.start.getFullYear(), cycle.start.getMonth(), 1);
        const monthEnd = new Date(cycle.start.getFullYear(), cycle.start.getMonth() + 1, 1);
        // Izoh qat'iy formatda: guruh ID si va davr oyi orqali takroriy yechishni aniqlaymiz
        const marker = `[oylik:${group.id}:${period}]`;
        const comment = `${group.name} guruhi uchun oylik to'lov yechildi ${marker}`;

        // O'quvchining shaxsiy chegirmasi (foiz) hisobga olinadi
        const discount = Math.min(100, Math.max(0, Number(student.discount || 0)));
        // Qat'iy summa chegirma (so'm) foizdan keyin ayiriladi
        const discountAmount = Math.max(0, Number(student.discountAmount || 0));
        const amount = Math.max(0, Math.round((price * (100 - discount)) / 100) - discountAmount);
        if (amount <= 0) continue; // 100% chegirma — to'lov yechilmaydi
        const parts = [
          discount > 0 ? `${discount}%` : '',
          discountAmount > 0 ? `${String(discountAmount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm` : '',
        ].filter(Boolean);
        const studentComment = parts.length ? `${comment} (chegirma ${parts.join(' + ')})` : comment;

        // Tugma ikki marta bosilsa yoki so'rov qayta yuborilsa — ikkinchi marta yechilmaydi
        const already = await this.prisma.payment.findFirst({
          where: {
            studentId: student.id,
            amount: { lt: 0 },
            OR: [
              { comment: { contains: marker } },
              // Davr boshlangandan keyin shu guruh uchun yechilgan bo'lsa ham — shu davrniki
              { comment: { contains: `[oylik:${group.id}:` }, paidAt: { gte: cycle.start } },
              // Eski formatdagi (markersiz) yozuvlar bilan ham mos kelishi uchun
              {
                comment: `${group.name} guruhi uchun oylik to'lov yechildi`,
                paidAt: { gte: monthStart, lt: monthEnd },
              },
            ],
          },
          select: { id: true },
        });
        if (already) {
          skipped++;
          continue;
        }

        const [updatedStudent] = await this.prisma.$transaction([
          this.prisma.student.update({
            where: { id: student.id },
            data: {
              balance: {
                decrement: amount,
              },
            },
          }),
          this.prisma.payment.create({
            data: {
              studentId: student.id,
              amount: -amount,
              paymentMethod: PaymentType.cash,
              comment: studentComment,
            },
          }),
        ]);

        if (Number(updatedStudent.balance) < 0 && student.parentChatId) {
          await this.telegramService
            .sendDebtAlert(
              student.parentChatId,
              student.fullName,
              Number(updatedStudent.balance),
              group.name,
            )
            .catch((e) => this.logger.error(`Telegram qarzdorlik xabari xatosi: ${e.message}`));
        }

        if (Number(updatedStudent.balance) < 0 && student.parentPhone && !student.parentChatId) {
          await this.smsService
            .sendDebtAlert(
              student.parentPhone,
              student.fullName,
              Number(updatedStudent.balance),
              group.name,
            )
            .catch((e) => this.logger.error(`SMS qarzdorlik xabari xatosi: ${e.message}`));
        }

        count++;
        totalCharged += amount;
      }
    }

    return {
      success: true,
      count,
      skipped,
      totalCharged,
      message:
        `${count} ta o'quvchidan jami ${totalCharged.toLocaleString()} so'm oylik to'lov yechildi` +
        (skipped > 0 ? ` (${skipped} ta o'quvchidan joriy to'lov oyi uchun avval yechilgan — o'tkazib yuborildi)` : ''),
    };
  }

  // joinedAt sanasiga n oy qo'shadi; oy oxiri bo'lsa qisqa oyga moslashadi (31-yanvar -> 28-fevral)
  static addMonths(base: Date, n: number): Date {
    const y = base.getFullYear();
    const m = base.getMonth() + n;
    const lastDay = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(base.getDate(), lastDay), base.getHours(), base.getMinutes());
  }

  // To'lov davri boshlanishi: o'quvchi guruhda birinchi kelgan (davomat "keldi"/"kechikdi") kun.
  // Davomat hali bo'lmasa — guruhga qo'shilgan sana. Kalit: `${groupId}:${studentId}`.
  async firstAttendance(groupIds: string[]): Promise<Map<string, Date>> {
    const map = new Map<string, Date>();
    if (!groupIds.length || !(this.prisma as any).attendance?.groupBy) return map;
    const rows = await this.prisma.attendance.groupBy({
      by: ['groupId', 'studentId'],
      where: { groupId: { in: groupIds }, status: { not: 'absent' } },
      _min: { date: true },
    });
    for (const r of rows) if (r._min.date) map.set(`${r.groupId}:${r.studentId}`, r._min.date);
    return map;
  }

  static anchor(first: Map<string, Date>, groupId: string, studentId: string, joinedAt: Date): Date {
    return first.get(`${groupId}:${studentId}`) || joinedAt;
  }

  // Hozir qaysi to'lov davri ichidamiz: [start, end)
  static currentCycle(joinedAt: Date, now: Date): { start: Date; end: Date } {
    let j = new Date(joinedAt);
    // Qo'shilgan sana noma'lum bo'lsa — eski usul: kalendar oyi
    if (!joinedAt || isNaN(j.getTime())) j = new Date(now.getFullYear(), now.getMonth(), 1);
    if (now < j) return { start: j, end: PaymentsService.addMonths(j, 1) };
    let k = (now.getFullYear() - j.getFullYear()) * 12 + (now.getMonth() - j.getMonth());
    while (k > 0 && PaymentsService.addMonths(j, k) > now) k--;
    while (PaymentsService.addMonths(j, k + 1) <= now) k++;
    return { start: PaymentsService.addMonths(j, k), end: PaymentsService.addMonths(j, k + 1) };
  }

  static periodKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  static fmtDate(d: Date): string {
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  }

  // Keyingi oy to'lovi muddatidan 7 kun oldin ota-onaga eslatma (kuniga bir marta cron chaqiradi).
  // Har bir to'lov davri uchun bitta eslatma; Telegram ulanmagan bo'lsa SMS (sozlangan bo'lsa).
  static readonly DUE_REMIND_DAYS = 7;

  async remindUpcomingPayments(now: Date = new Date()) {
    const rows = await this.prisma.groupStudent.findMany({
      where: { group: { archivedAt: null }, student: { status: 'active' } },
      include: { student: true, group: { include: { course: true } } },
    });
    let sent = 0;
    let skipped = 0;
    const first = await this.firstAttendance([...new Set(rows.map((r) => r.groupId))]);
    for (const row of rows) {
      const { student, group } = row;
      const price = Number(group.course?.price || 0);
      const discount = Math.min(100, Math.max(0, Number(student.discount || 0)));
      const amount = Math.max(0, Math.round((price * (100 - discount)) / 100) - Math.max(0, Number(student.discountAmount || 0)));
      if (amount <= 0) continue;

      const due = PaymentsService.currentCycle(
        PaymentsService.anchor(first, group.id, student.id, row.joinedAt),
        now,
      ).end;
      const daysLeft = (due.getTime() - now.getTime()) / 86400000;
      if (daysLeft > PaymentsService.DUE_REMIND_DAYS || daysLeft <= 0) continue;

      // Shu davr uchun eslatma avval yuborilganmi
      const already = await this.prisma.notificationLog.findFirst({
        where: {
          studentId: student.id,
          groupId: group.id,
          kind: 'payment_due',
          createdAt: { gte: new Date(due.getTime() - 20 * 86400000) },
        },
        select: { id: true },
      });
      if (already) {
        skipped++;
        continue;
      }

      const sum = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
      const text =
        `Hurmatli ota-ona! ${student.fullName}ning "${group.name}" guruhidagi to'langan oyi ` +
        `${PaymentsService.fmtDate(due)} da tugaydi. Keyingi oy uchun ${sum} so'm to'lovni ` +
        `${PaymentsService.fmtDate(due)} gacha amalga oshirishingizni so'raymiz.`;

      let status = 'no_telegram';
      if (student.parentChatId) {
        const ok = await this.telegramService.sendMessage(student.parentChatId, text).catch(() => false);
        status = ok ? 'sent' : 'failed';
      } else if (student.parentPhone && this.smsService.isConfigured()) {
        const r = await this.smsService
          .sendSms(student.parentPhone, `EduYuz: ${text}`)
          .catch(() => ({ success: false }));
        status = r.success ? 'sms_sent' : 'sms_failed';
      }
      await this.prisma.notificationLog.create({
        data: {
          centerId: group.centerId,
          groupId: group.id,
          studentId: student.id,
          studentName: student.fullName,
          kind: 'payment_due',
          source: 'auto',
          status,
        },
      });
      if (status === 'sent' || status === 'sms_sent') sent++;
    }
    return { checked: rows.length, sent, skipped };
  }

  async findAll(studentId?: string, centerId?: string) {
    return this.prisma.payment.findMany({
      where: {
        ...(studentId ? { studentId } : {}),
        ...(centerId ? { student: { centerId } } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            phone: true,
          },
        },
      },
      orderBy: { paidAt: 'desc' },
    });
  }

  // Qarzdor o'quvchining ota-onasiga Telegram bot orqali to'lov eslatmasini yuborish.
  async remindDebt(studentId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { groups: { include: { group: { select: { name: true } } } } },
    });
    if (!student) throw new NotFoundException("O'quvchi topilmadi");
    const balance = Number(student.balance);
    if (balance >= 0) {
      throw new BadRequestException("Bu o'quvchida qarzdorlik yo'q");
    }
    if (!student.parentChatId) {
      return {
        sent: false,
        message: "Ota-ona Telegram botga ulanmagan. O'quvchilar bo'limidagi Telegram havolasini ota-onaga yuboring.",
      };
    }
    const groupName = student.groups.map((g) => g.group?.name).filter(Boolean).join(', ') || 'kurs';
    const ok = await this.telegramService.sendDebtAlert(student.parentChatId, student.fullName, balance, groupName);
    return ok
      ? { sent: true, message: 'Eslatma ota-onaga Telegram orqali yuborildi' }
      : { sent: false, message: "Telegram xabar yuborilmadi (ota-ona botni bloklagan bo'lishi mumkin)" };
  }

  async updateComment(id: string, comment: string) {
    await this.findOne(id);
    return this.prisma.payment.update({ where: { id }, data: { comment: comment.trim() || null } });
  }

  // To'lovni bekor qilish: yozuv o'chiriladi va uning o'quvchi balansiga ta'siri qaytariladi.
  // Click/Payme orqali kelgan onlayn to'lovlar bekor qilinmaydi (ular to'lov tizimi tomonida qaytariladi).
  async cancel(id: string) {
    const payment = await this.findOne(id);
    if (payment.paymentMethod === PaymentType.click || payment.paymentMethod === PaymentType.payme) {
      throw new BadRequestException("Onlayn (Click/Payme) to'lovni bu yerdan bekor qilib bo'lmaydi");
    }
    const amount = Number(payment.amount);
    const [, student] = await this.prisma.$transaction([
      this.prisma.payment.delete({ where: { id } }),
      this.prisma.student.update({
        where: { id: payment.studentId },
        data: { balance: { decrement: amount } },
      }),
    ]);
    return { cancelled: true, newBalance: Number(student.balance) };
  }

  async findOne(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        student: true,
      },
    });

    if (!payment) {
      throw new NotFoundException('To\'lov topilmadi');
    }

    return payment;
  }

  // ==========================================
  // CLICK INTEGRATSIYASI (WEBHOOK)
  // ==========================================

  /**
   * Click imzosini tekshirish:
   * md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id
   *     + [merchant_prepare_id — faqat complete uchun] + amount + action + sign_time)
   * CLICK_SECRET_KEY sozlanmagan bo'lsa webhook umuman qabul qilinmaydi —
   * aks holda istalgan odam soxta "to'lov o'tdi" so'rovi bilan balansni oshira olardi.
   */
  private verifyClickSign(data: any, isComplete: boolean): boolean {
    const secret = this.configService.get<string>('CLICK_SECRET_KEY');
    if (!secret) {
      this.logger.warn('Click webhook rad etildi: CLICK_SECRET_KEY sozlanmagan');
      return false;
    }
    const serviceId = this.configService.get<string>('CLICK_SERVICE_ID');
    if (serviceId && String(data?.service_id) !== String(serviceId)) return false;

    const expected = this.md5(
      `${data?.click_trans_id}${data?.service_id}${secret}${data?.merchant_trans_id}` +
        (isComplete ? `${data?.merchant_prepare_id}` : '') +
        `${data?.amount}${data?.action}${data?.sign_time}`,
    );
    return this.safeEqual(expected, data?.sign_string);
  }

  private clickError(data: any, error: number, note: string) {
    return {
      click_trans_id: data?.click_trans_id,
      merchant_trans_id: data?.merchant_trans_id,
      error,
      error_note: note,
    };
  }

  async clickPrepare(data: any) {
    if (!this.verifyClickSign(data, false)) {
      return this.clickError(data, -1, 'SIGN CHECK FAILED!');
    }

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return this.clickError(data, -2, 'Incorrect parameter amount');
    }

    // 1. O'quvchini (merchant_trans_id orqali) tekshirish
    const student = await this.prisma.student.findUnique({
      where: { id: String(data.merchant_trans_id) },
    });

    if (!student) {
      this.logger.warn(`Click Prepare: O'quvchi topilmadi (ID: ${data.merchant_trans_id})`);
      return this.clickError(data, -5, "O'quvchi topilmadi");
    }

    return {
      click_trans_id: data.click_trans_id,
      merchant_trans_id: data.merchant_trans_id,
      merchant_prepare_id: Date.now(),
      error: 0,
      error_note: 'Success',
    };
  }

  async clickComplete(data: any) {
    if (!this.verifyClickSign(data, true)) {
      return this.clickError(data, -1, 'SIGN CHECK FAILED!');
    }

    // Agar to'lov bekor qilingan bo'lsa
    if (data.error && Number(data.error) < 0) {
      return this.clickError(data, -9, 'Bekor qilingan');
    }

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return this.clickError(data, -2, 'Incorrect parameter amount');
    }

    // 1. O'quvchini tekshirish
    const student = await this.prisma.student.findUnique({
      where: { id: String(data.merchant_trans_id) },
    });

    if (!student) {
      return this.clickError(data, -5, "O'quvchi topilmadi");
    }

    // 2. Click bitta tranzaksiya uchun webhookni qayta yuborishi mumkin —
    //    ikkinchi marta balans oshirilmaydi.
    const ref = `click-${data.click_trans_id}`;
    const duplicate = await this.findByExternalRef(student.id, ref);
    if (duplicate) {
      return this.clickError(data, -4, 'Already paid');
    }

    // 3. To'lovni bazaga yozish va balansni oshirish
    try {
      await this.create({
        studentId: student.id,
        amount,
        paymentMethod: 'click',
        comment: `Click orqali to'lov (Tr: ${ref})`,
      });

      this.logger.log(`Click Complete: ${student.fullName} balansiga ${amount} so'm qo'shildi.`);

      return {
        click_trans_id: data.click_trans_id,
        merchant_trans_id: data.merchant_trans_id,
        merchant_confirm_id: Date.now(),
        error: 0,
        error_note: 'Success',
      };
    } catch (err: any) {
      this.logger.error(`Click Complete Error: ${err.message}`);
      return this.clickError(data, -7, 'Failed to update user');
    }
  }

  // ==========================================
  // ATMOS (PAYNET/UZCARD/HUMO) INTEGRATSIYASI
  // ==========================================

  async createAtmosInvoice(studentId: string, amount: number) {
    if (!studentId || !Number.isFinite(amount) || amount < 1000) {
      throw new BadRequestException("O'quvchi va to'lov summasi (kamida 1 000 so'm) kiritilishi shart");
    }

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });

    if (!student) {
      throw new NotFoundException("O'quvchi topilmadi");
    }

    const consumerKey = this.configService.get<string>('ATMOS_CONSUMER_KEY');
    const consumerSecret = this.configService.get<string>('ATMOS_CONSUMER_SECRET');
    const storeId = this.configService.get<string>('ATMOS_STORE_ID');
    const portalUrl = this.configService.get<string>('WEB_APP_URL') || 'https://eduyuz.uz';

    // Kalitlar endi kodda emas, .env da. Sozlanmagan bo'lsa soxta havola qaytarilmaydi.
    if (!consumerKey || !consumerSecret || !storeId) {
      throw new ServiceUnavailableException("Onlayn to'lov (Atmos) hali ulanmagan");
    }

    try {
      const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      const tokenRes = await fetch('https://apigw.atmos.uz/token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      const tokenData: any = await tokenRes.json();
      if (!tokenRes.ok || !tokenData?.access_token) {
        throw new Error('Atmos token olinmadi');
      }

      const invoiceRes = await fetch('https://apigw.atmos.uz/checkout/invoice/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          request_id: Date.now().toString(),
          store_id: Number(storeId),
          account: studentId,
          amount: Math.round(amount * 100), // so'mdan tiyinga
          // To'lovdan keyin portalga qaytganda ham ma'lumotlar ochilishi uchun token qo'shiladi
          success_url:
            `${portalUrl}/portal?studentId=${studentId}` +
            (this.portalAccess ? `&t=${encodeURIComponent(this.portalAccess.sign(studentId))}` : ''),
          items: [
            {
              items_id: '1',
              name: "O'quv kursi to'lovi",
              amount: Math.round(amount * 100),
              details: [],
            },
          ],
        }),
      });
      const invoiceData: any = await invoiceRes.json();
      if (!invoiceRes.ok || !invoiceData?.url) {
        throw new Error('Atmos invoys yaratilmadi');
      }

      this.logger.log(`Atmos orqali invoys yaratildi: ${amount} so'm (${student.fullName})`);
      return { url: invoiceData.url };
    } catch (err: any) {
      this.logger.error(`Atmos Invoice Error: ${err.message}`);
      throw new ServiceUnavailableException("Atmos xizmatiga ulanib bo'lmadi");
    }
  }

  async atmosCallback(data: any, signature: string) {
    const apiKey = this.configService.get<string>('ATMOS_API_KEY');

    // Imzo tekshiruvi avval izohga olib qo'yilgan edi — ya'ni istalgan odam bu manzilga
    // so'rov yuborib, istalgan o'quvchi balansini oshira olardi. Endi majburiy.
    if (!apiKey) {
      this.logger.warn('Atmos callback rad etildi: ATMOS_API_KEY sozlanmagan');
      return { status: 0, message: "To'lov tizimi sozlanmagan" };
    }

    // formula: store_id+transaction_id+invoice+amount+api_key
    const expectedSign = this.md5(
      `${data?.store_id}${data?.transaction_id}${data?.invoice}${data?.amount}${apiKey}`,
    );
    if (!this.safeEqual(expectedSign, signature)) {
      this.logger.warn(`Atmos callback: imzo xato (Tr: ${data?.transaction_id})`);
      return { status: 0, message: 'Imzo xato' };
    }

    const amount = Number(data.amount) / 100; // Tiyindan so'mga
    if (!Number.isFinite(amount) || amount <= 0) {
      return { status: 0, message: "Summa noto'g'ri" };
    }

    const student = await this.prisma.student.findUnique({
      where: { id: String(data.account || data.invoice) },
    });

    if (!student) {
      return { status: 0, message: "O'quvchi topilmadi" };
    }

    // Callback qayta kelsa balans ikki marta oshmasligi kerak
    const ref = `atmos-${data.transaction_id}`;
    if (await this.findByExternalRef(student.id, ref)) {
      return { status: 1, message: 'Muvaffaqiyatli' };
    }

    // To'lovni bazaga yozish
    await this.create({
      studentId: student.id,
      amount,
      paymentMethod: 'card',
      comment: `Atmos/Paynet orqali to'lov (Tr: ${ref})`,
    });

    this.logger.log(`Atmos Callback: ${student.fullName} balansiga ${amount} so'm qo'shildi.`);

    return {
      status: 1,
      message: 'Muvaffaqiyatli',
    };
  }
}
