import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { FactoryController } from './factory.controller.js';
import { FactoryService } from './factory.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [FactoryController],
  providers: [FactoryService],
})
export class FactoryModule {}
