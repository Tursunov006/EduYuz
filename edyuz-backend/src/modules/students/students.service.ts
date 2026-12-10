import { PaymentsService } from '../payments/payments.service';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { resolveJwtSecret } from '../../common/jwt-secret';
import { AnketaDto } from './dto/anketa.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';

@Injectable()
export class StudentsService {
  constructor(private prisma: PrismaService) {}

  // Bir markazda bir xil ism-familiyali o'quvchi ikkinchi marta qo'shilmasligi uchun tekshiruv
  // (katta-kichik harf va ortiqcha bo'shliqlar e'tiborsiz; arxivdagilar ham hisobga olinadi).
  private async assertNameFree(centerId: string, fullName: string, exceptId?: string) {
    const name = fullName.trim().replace(/\s+/g, ' ');
    const dup = await this.prisma.student.findFirst({
      where: {
        centerId,
        fullName: { equals: name, mode: 'insensitive' },
        ...(exceptId && { id: { not: exceptId } }),
      },
      select: { status: true },
    });
    if (dup) {
      throw new ConflictException(
        `«${name}» ismli o‘quvchi allaqachon qo‘shilgan${dup.status === 'inactive' ? ' (arxivda)' : ''}. Qayta qo‘shib bo‘lmaydi`,
      );
    }
  }

  async create(dto: CreateStudentDto) {
    const center = await this.prisma.center.findUnique({
      where: { id: dto.centerId },
    });
    if (!center) {
      throw new NotFoundException('Markaz topilmadi');
    }
    await this.assertNameFree(dto.centerId, dto.fullName);

    const student = await this.prisma.student.create({
      data: {
        centerId: dto.centerId,
        fullName: dto.fullName,
        phone: dto.phone,
        parentPhone: dto.parentPhone,
        parentChatId: dto.parentChatId ? BigInt(dto.parentChatId) : null,
        balance: dto.balance !== undefined ? dto.balance : 0,
        status: dto.status,
        passport: dto.passport?.trim().toUpperCase() || null,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        address: dto.address?.trim() || null,
        notes: dto.notes?.trim() || null,
        middleName: dto.middleName?.trim() || null,
        kind: dto.kind || 'oquvchi',
        discount: dto.discount ?? 0,
        discountAmount: dto.discountAmount ?? 0,
        direction: dto.direction?.trim() || null,
      },
    });
    // O'quvchi qo'shilishi bilan uning ma'lumotlari Arxivga zaxiralanadi
    await this.backup(student.id);
    return student;
  }

  // Balans = o'quvchining barcha to'lov/yechish yozuvlari yig'indisi bo'lishi kerak.
  // Mos kelmaganlarni qaytaradi; apply=true bo'lsa balansni to'lovlar tarixiga tenglaydi.
  async reconcileBalances(centerId: string | undefined, apply: boolean, studentId?: string) {
    const students = await this.prisma.student.findMany({
      where: { ...(centerId ? { centerId } : {}), ...(studentId ? { id: studentId } : {}) },
      select: { id: true, fullName: true, balance: true },
    });
    const sums = await this.prisma.payment.groupBy({
      by: ['studentId'],
      where: { studentId: { in: students.map((s) => s.id) } },
      _sum: { amount: true },
    });
    const ledger = new Map(sums.map((r) => [r.studentId, Number(r._sum.amount || 0)]));
    const mismatches = students
      .map((s) => ({ id: s.id, fullName: s.fullName, balance: Number(s.balance), ledger: ledger.get(s.id) || 0 }))
      .filter((m) => Math.round(m.balance) !== Math.round(m.ledger));
    if (apply) {
      for (const m of mismatches) {
        await this.prisma.student.update({ where: { id: m.id }, data: { balance: m.ledger } });
        await this.backup(m.id);
      }
    }
    return { checked: students.length, applied: apply, mismatches };
  }

  // O'quvchining joriy ma'lumotlari (guruhlar, sertifikatlar, to'lovlar jami bilan) zaxira jadvaliga yoziladi.
  // Zaxira xatosi asosiy amalni to'xtatmasligi kerak, shuning uchun xato faqat logga yoziladi.
  async backup(studentId: string, deleted = false) {
    try {
      const st = await this.prisma.student.findUnique({
        where: { id: studentId },
        include: {
          groups: { include: { group: { select: { name: true } } } },
          certificates: { orderBy: { issuedAt: 'asc' } },
        },
      });
      if (!st) return;
      const paid = await this.prisma.payment.aggregate({
        where: { studentId, amount: { gt: 0 } },
        _sum: { amount: true },
      });
      const data = {
        fullName: st.fullName,
        middleName: st.middleName,
        kind: st.kind,
        phone: st.phone,
        parentPhone: st.parentPhone,
        passport: st.passport,
        birthDate: st.birthDate ? st.birthDate.toISOString().slice(0, 10) : null,
        address: st.address,
        notes: st.notes,
        status: st.status,
        balance: Number(st.balance),
        discount: st.discount,
        discountAmount: st.discountAmount,
        direction: st.direction,
        totalPaid: Number(paid._sum.amount || 0),
        groups: st.groups.map((g) => g.group?.name).filter(Boolean),
        certificates: st.certificates.map((c) => ({
          number: c.certificateNumber,
          course: c.courseTitle,
          grade: c.grade,
          issuedAt: c.issuedAt.toISOString().slice(0, 10),
        })),
        joinedAt: st.createdAt.toISOString(),
      };
      await this.prisma.studentBackup.upsert({
        where: { studentId },
        create: { studentId, centerId: st.centerId, data, deletedAt: deleted ? new Date() : null },
        update: { data, deletedAt: deleted ? new Date() : null },
      });
    } catch (err) {
      console.error('O\'quvchi zaxirasini yozib bo\'lmadi:', err);
    }
  }

  // Arxiv bo'limidagi "O'quvchilar bazasi": barcha o'quvchilar (faol, arxivdagi va o'chirilganlar).
  // Bazadagi o'quvchilar har doim joriy holatda olinadi, o'chirilganlar esa zaxiradan.
  async registry(centerId?: string) {
    const where = { ...(centerId && { centerId }) };
    const [students, paidRows, backups] = await Promise.all([
      this.prisma.student.findMany({
        where,
        include: {
          groups: { include: { group: { select: { name: true } } } },
          certificates: { orderBy: { issuedAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.payment.groupBy({
        by: ['studentId'],
        where: { amount: { gt: 0 }, student: where },
        _sum: { amount: true },
      }),
      this.prisma.studentBackup.findMany({ where, orderBy: { updatedAt: 'desc' } }),
    ]);
    const paid = new Map(paidRows.map((p) => [p.studentId, Number(p._sum.amount || 0)]));
    const liveIds = new Set(students.map((s) => s.id));

    const live = students.map((st) => ({
      id: st.id,
      fullName: st.fullName,
      middleName: st.middleName,
      kind: st.kind,
      phone: st.phone,
      parentPhone: st.parentPhone,
      passport: st.passport,
      birthDate: st.birthDate ? st.birthDate.toISOString().slice(0, 10) : null,
      address: st.address,
      notes: st.notes,
      status: st.status,
      balance: Number(st.balance),
      discount: st.discount,
      discountAmount: st.discountAmount,
      direction: st.direction,
      totalPaid: paid.get(st.id) || 0,
      groups: st.groups.map((g) => g.group?.name).filter(Boolean),
      certificates: st.certificates.map((c) => ({
        number: c.certificateNumber,
        course: c.courseTitle,
        grade: c.grade,
        issuedAt: c.issuedAt.toISOString().slice(0, 10),
      })),
      joinedAt: st.createdAt.toISOString(),
      deleted: false,
      deletedAt: null,
    }));
    const removed = backups
      .filter((b) => !liveIds.has(b.studentId))
      .map((b) => ({ id: b.studentId, ...(b.data as any), deleted: true, deletedAt: b.deletedAt || b.updatedAt }));
    return [...live, ...removed];
  }

  // --- O'quvchi o'zi to'ldiradigan anketa ---
  // Havola: /anketa/<id>?k=<kalit>. Kalit server sirida imzolangan, uni taxmin qilib bo'lmaydi
  // va faqat shu o'quvchiga tegishli. Anketa orqali faqat shaxsiy ma'lumotlar o'zgaradi.
  anketaKey(studentId: string): string {
    return createHmac('sha256', resolveJwtSecret()).update(`anketa:${studentId}`).digest('hex').slice(0, 32);
  }

  private checkAnketaKey(studentId: string, key?: string) {
    const a = Buffer.from(String(key || ''));
    const b = Buffer.from(this.anketaKey(studentId));
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      // 404: havola noto'g'ri bo'lsa o'quvchi mavjudligini ham bildirmaymiz
      throw new NotFoundException('Havola noto‘g‘ri yoki eskirgan');
    }
  }

  async getAnketa(studentId: string, key?: string) {
    this.checkAnketaKey(studentId, key);
    const st = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: {
        fullName: true,
        middleName: true,
        phone: true,
        parentPhone: true,
        passport: true,
        birthDate: true,
        address: true,
        center: { select: { name: true } },
      },
    });
    if (!st) throw new NotFoundException('Havola noto‘g‘ri yoki eskirgan');
    return {
      ...st,
      birthDate: st.birthDate ? st.birthDate.toISOString().slice(0, 10) : null,
      centerName: st.center?.name || null,
      center: undefined,
    };
  }

  async saveAnketa(studentId: string, key: string | undefined, dto: AnketaDto) {
    this.checkAnketaKey(studentId, key);
    const exists = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, parentChatId: true } });
    if (!exists) throw new NotFoundException('Havola noto‘g‘ri yoki eskirgan');
    await this.prisma.student.update({
      where: { id: studentId },
      data: {
        fullName: dto.fullName.trim(),
        middleName: dto.middleName?.trim() || null,
        phone: dto.phone?.trim() || null,
        parentPhone: dto.parentPhone.trim(),
        passport: dto.passport?.trim().toUpperCase() || null,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        address: dto.address?.trim() || null,
      },
    });
    await this.backup(studentId);
    // linked: ota-ona Telegram botga allaqachon ulanganmi (ulanmagan bo'lsa anketa oxirida QR chiqadi)
    return { success: true, linked: exists.parentChatId != null };
  }

  async findAll(centerId?: string, search?: string) {
    const students = await this.prisma.student.findMany({
      where: {
        ...(centerId && { centerId }),
        ...(search && {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } },
            { parentPhone: { contains: search } },
          ],
        }),
      },
      include: {
        groups: {
          include: {
            group: {
              include: {
                course: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return this.withPaidUntil(students);
  }

  // Har bir o'quvchi uchun joriy to'lov oyi qachongacha to'langan (guruhlar bo'yicha eng kechi).
  // Guruh sahifasidagi hisob bilan bir xil: davr birinchi davomatdan (bo'lmasa qo'shilgan sanadan),
  // shu davr uchun oylik yechilgan va balans manfiy bo'lmasa — davr tugash sanasi.
  private async withPaidUntil<T extends { id: string; balance: any; groups: { groupId: string; joinedAt: Date }[] }>(
    students: T[],
  ): Promise<(T & { paidUntil: Date | null })[]> {
    const ids = students.map((s) => s.id);
    if (!ids.length) return students.map((s) => ({ ...s, paidUntil: null }));
    const now = new Date();
    const [charges, firstRows] = await Promise.all([
      this.prisma.payment.findMany({
        where: { studentId: { in: ids }, amount: { lt: 0 }, comment: { contains: '[oylik:' } },
        select: { studentId: true, comment: true, paidAt: true },
      }),
      (this.prisma as any).attendance?.groupBy
        ? this.prisma.attendance.groupBy({
            by: ['groupId', 'studentId'],
            where: { studentId: { in: ids }, status: { not: 'absent' } },
            _min: { date: true },
          })
        : Promise.resolve([] as any[]),
    ]);
    const first = new Map<string, Date>(
      (firstRows as any[]).map((r) => [`${r.groupId}:${r.studentId}`, r._min.date]),
    );
    return students.map((s) => {
      let paidUntil: Date | null = null;
      if (Number(s.balance) >= 0) {
        for (const gs of s.groups || []) {
          const cycle = PaymentsService.currentCycle(first.get(`${gs.groupId}:${s.id}`) || gs.joinedAt, now);
          const marker = `[oylik:${gs.groupId}:${PaymentsService.periodKey(cycle.start)}]`;
          const charged = charges.some(
            (c) =>
              c.studentId === s.id &&
              (c.comment?.includes(marker) ||
                (c.comment?.includes(`[oylik:${gs.groupId}:`) && c.paidAt >= cycle.start)),
          );
          if (charged && (!paidUntil || cycle.end > paidUntil)) paidUntil = cycle.end;
        }
      }
      return { ...s, paidUntil };
    });
  }

  // Portal uchun: ota-ona telefoni, Telegram chat ID kabi ichki maydonlarsiz
  async findOnePublic(id: string) {
    const student = await this.findOne(id);
    const { parentPhone, parentChatId, phone, centerId, passport, birthDate, address, notes, ...safe } = student as any;
    return safe;
  }

  async findOne(id: string) {
    const student = await this.prisma.student.findUnique({
      where: { id },
      include: {
        groups: {
          include: {
            group: {
              include: {
                course: true,
                teacher: {
                  select: {
                    id: true,
                    fullName: true,
                  },
                },
              },
            },
          },
        },
        payments: {
          orderBy: { paidAt: 'desc' },
          take: 10,
        },
        attendances: {
          orderBy: { date: 'desc' },
          take: 10,
        },
        certificates: { orderBy: { issuedAt: 'desc' } },
      },
    });

    if (!student) {
      throw new NotFoundException('O\'quvchi topilmadi');
    }

    return student;
  }

  async update(id: string, dto: UpdateStudentDto) {
    const current: any = await this.findOne(id);
    // Faqat ism o'zgartirilganda tekshiriladi (eski takrorlangan yozuvlarni tahrirlash to'sib qolmasin)
    const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
    if (dto.fullName && current?.centerId && norm(dto.fullName) !== norm(current.fullName || '')) {
      await this.assertNameFree(current.centerId, dto.fullName, id);
    }

    const dataToUpdate: any = {
      fullName: dto.fullName,
      phone: dto.phone,
      parentPhone: dto.parentPhone,
      status: dto.status,
    };
    if (dto.passport !== undefined) dataToUpdate.passport = dto.passport?.trim().toUpperCase() || null;
    if (dto.birthDate !== undefined) dataToUpdate.birthDate = dto.birthDate ? new Date(dto.birthDate) : null;
    if (dto.address !== undefined) dataToUpdate.address = dto.address?.trim() || null;
    if (dto.notes !== undefined) dataToUpdate.notes = dto.notes?.trim() || null;
    if (dto.middleName !== undefined) dataToUpdate.middleName = dto.middleName?.trim() || null;
    if (dto.kind !== undefined) dataToUpdate.kind = dto.kind;
    if (dto.discount !== undefined) dataToUpdate.discount = dto.discount;
    if (dto.discountAmount !== undefined) dataToUpdate.discountAmount = dto.discountAmount;
    if (dto.direction !== undefined) dataToUpdate.direction = dto.direction?.trim() || null;

    if (dto.parentChatId !== undefined) {
      dataToUpdate.parentChatId = dto.parentChatId ? BigInt(dto.parentChatId) : null;
    }

    // Balans bu yerda o'zgartirilmaydi: u faqat Moliya bo'limidagi to'lov/yechish yozuvlari orqali o'zgaradi.
    // Aks holda eski ma'lumot bilan ochilgan tahrirlash oynasi saqlanganda yechilgan oylik "yo'qolib" qolardi
    // va balans to'lovlar tarixiga mos kelmay qolardi.

    const updated = await this.prisma.student.update({
      where: { id },
      data: dataToUpdate,
    });
    await this.backup(id);
    return updated;
  }

  async remove(id: string) {
    await this.findOne(id);
    // O'chirishdan oldin oxirgi holat zaxiraga yoziladi: Arxivda "o'chirilgan" bo'lib qoladi
    await this.backup(id, true);

    // Prisma schema da payments Restrict qilingani uchun avval to'lovlar tozalanadi.
    // Ikkala amal bitta tranzaksiyada: o'rtada xato bo'lsa to'lovlar yo'qolib qolmaydi.
    const [, deleted] = await this.prisma.$transaction([
      this.prisma.payment.deleteMany({ where: { studentId: id } }),
      this.prisma.student.delete({ where: { id } }),
    ]);
    return deleted;
  }
}
