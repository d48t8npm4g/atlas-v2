import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PurchaseInvoiceController } from './purchase-invoice.controller.js';
import { PurchaseInvoiceService } from './purchase-invoice.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [PurchaseInvoiceController],
  providers: [PurchaseInvoiceService],
})
export class PurchaseInvoiceModule {}
