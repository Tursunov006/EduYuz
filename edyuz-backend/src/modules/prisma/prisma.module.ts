import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { AccessService } from '../../common/access/access.service';
import { PortalAccessService } from '../../common/portal/portal-access.service';

@Global()
@Module({
  providers: [PrismaService, AccessService, PortalAccessService],
  exports: [PrismaService, AccessService, PortalAccessService],
})
export class PrismaModule {}
