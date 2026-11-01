import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";

import { AppController } from "./app.controller";
import { AppService } from "./app.service";

import { AuthModule } from "./auth/auth.module";
import { PrismaModule } from "./prisma/prisma.module";
import { RawMaterialModule } from "./raw-material/raw-material.module";
import { CoaModule } from "./coa/coa.module";
import { AnalysisModule } from "./analysis/analysis.module";
import { ProductionBatchModule } from "./production-batch/production-batch.module";
import { StockMovementModule } from "./stock-movement/stock-movement.module";
import { AuditInterceptor } from "./audit/audit.interceptor";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    RawMaterialModule,
    CoaModule,
    AnalysisModule,
    ProductionBatchModule,
    StockMovementModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService, { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }],
})
export class AppModule {}
