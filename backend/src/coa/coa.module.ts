import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CoaController } from './coa.controller.js';
import { CoaService } from './coa.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [CoaController],
  providers: [CoaService],
})
export class CoaModule {}
