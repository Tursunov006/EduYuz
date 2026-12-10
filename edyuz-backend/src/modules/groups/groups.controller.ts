import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { RoleType } from '@prisma/client';
import { GroupsService } from './groups.service';
import { PaymentsService } from '../payments/payments.service';
import { CreateGroupDto } from './dto/create-group.dto';
import { UpdateGroupDto } from './dto/update-group.dto';
import { AddStudentToGroupDto } from './dto/add-student.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessService, AuthUser } from '../../common/access/access.service';
import { Public } from '../../common/decorators/public.decorator';

@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groupsService: GroupsService,
    private readonly access: AccessService,
    private readonly payments: PaymentsService,
  ) {}

  // Supabase cron har 5 daqiqada chaqiradi. Ochiq, lekin zararsiz: faqat vaqti kelgan
  // guruhlarga kuniga bir marta yuboradi, takroriy chaqiruv hech narsa qilmaydi.
  @Public()
  @Post('cron/lesson-start')
  async cronLessonStart() {
    const lessons = await this.groupsService.autoNotifyLessonStarts();
    // Kuniga bir marta (Toshkent 10:00–10:14): to'lov muddatiga 7 kun qolganlarga eslatma.
    // Takroriy chaqiruvlar xavfsiz — har davr uchun eslatma bir marta yoziladi.
    const tk = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const paymentDue =
      tk.getUTCHours() === 10 && tk.getUTCMinutes() < 15
        ? await this.payments.remindUpcomingPayments().catch(() => null)
        : null;
    return { ...lessons, paymentDue };
  }

  @Roles(RoleType.admin)
  @Post()
  async create(@Body() dto: CreateGroupDto, @CurrentUser() user: AuthUser) {
    dto.centerId = this.access.centerForCreate(user, dto.centerId);
    // Kurs va o'qituvchi ham shu markazga tegishli bo'lishi shart
    if (dto.courseId) await this.access.course(user, dto.courseId);
    if (dto.teacherId) await this.access.staff(user, dto.teacherId);
    return this.groupsService.create(dto, user.id);
  }

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('centerId') centerId?: string,
    @Query('courseId') courseId?: string,
    @Query('teacherId') teacherId?: string,
    @Query('archived') archived?: string,
  ) {
    return this.groupsService.findAll(
      this.access.scopeCenter(user, centerId),
      courseId,
      teacherId,
      archived === 'true',
    );
  }

  // "Bugun dars bor" eslatmasini qo'lda yuborish (admin)
  @Roles(RoleType.admin)
  @Post(':id/notify-today')
  async notifyToday(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.access.group(user, id);
    return this.groupsService.notifyLessonStart(id, 'manual', true);
  }

  // Guruh ota-onalariga yuborilgan xabarlar tarixi
  @Get(':id/notifications')
  async notifications(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.access.group(user, id);
    return this.groupsService.listNotifications(id);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.access.group(user, id);
    return this.groupsService.findOne(id);
  }

  @Roles(RoleType.admin)
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateGroupDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.access.group(user, id);
    if (dto.courseId) await this.access.course(user, dto.courseId);
    if (dto.teacherId) await this.access.staff(user, dto.teacherId);
    return this.groupsService.update(id, dto);
  }

  @Roles(RoleType.admin)
  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.access.group(user, id);
    return this.groupsService.remove(id);
  }

  // Guruh ota-onalariga Telegram botdan "dars boshlanyapti" xabari (admin tugma bosganda)
  @Roles(RoleType.admin)
  @Post(':id/notify-start')
  async notifyStart(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.access.group(user, id);
    return this.groupsService.notifyLessonStart(id);
  }

  @Roles(RoleType.admin)
  @Post(':id/students')
  async addStudent(
    @Param('id') groupId: string,
    @Body() dto: AddStudentToGroupDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.access.group(user, groupId);
    await this.access.student(user, dto.studentId);
    return this.groupsService.addStudent(groupId, dto);
  }

  @Roles(RoleType.admin)
  @Delete(':id/students/:studentId')
  async removeStudent(
    @Param('id') groupId: string,
    @Param('studentId') studentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.access.group(user, groupId);
    return this.groupsService.removeStudent(groupId, studentId);
  }
}
