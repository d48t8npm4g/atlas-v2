import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RawMaterialController } from './raw-material.controller.js';
import { RawMaterialService } from './raw-material.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [RawMaterialController],
  providers: [RawMaterialService],
})
export class RawMaterialModule {}
