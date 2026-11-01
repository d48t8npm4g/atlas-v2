import { Module } from "@nestjs/common";
import { AnalysisController } from "./analysis.controller";
import { AnalysisService } from "./analysis.service";
import { RolesGuard } from "../auth/roles.guard";

@Module({
  controllers: [AnalysisController],
  providers: [AnalysisService, RolesGuard],
  exports: [AnalysisService],
})
export class AnalysisModule {}
