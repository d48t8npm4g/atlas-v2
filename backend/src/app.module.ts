import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { AuthModule } from './auth/auth.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RawMaterialModule } from './raw-material/raw-material.module.js';
import { CoaModule } from './coa/coa.module.js';
import { AnalysisModule } from './analysis/analysis.module.js';
import { ProductionBatchModule } from './production-batch/production-batch.module.js';
import { StockMovementModule } from './stock-movement/stock-movement.module.js';
import { AuditInterceptor } from './audit/audit.interceptor.js';
import { HealthController } from './health/health.controller.js';
import { FactoryModule } from './factory/factory.module.js';
import { PurchaseInvoiceModule } from './purchase-invoice/purchase-invoice.module.js';
import { SalesModule } from './sales/sales.module.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    RawMaterialModule,
    CoaModule,
    AnalysisModule,
    ProductionBatchModule,
    StockMovementModule,
    FactoryModule,
    PurchaseInvoiceModule,
    SalesModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
