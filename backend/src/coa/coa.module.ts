import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module.js";
import { CoaController } from "./coa.controller.js";
import { CoaService } from "./coa.service.js";
import { RolesGuard } from "../auth/roles.guard.js";

@Module({
  imports: [PrismaModule],
  controllers: [CoaController],
  providers: [CoaService, RolesGuard],
})
export class CoaModule {}
