import { Module } from '@nestjs/common';
import { PortalController } from './portal.controller';

// PortalAccessService va PrismaService global PrismaModule orqali keladi
@Module({
  controllers: [PortalController],
})
export class PortalModule {}
