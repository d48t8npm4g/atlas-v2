import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { CoaController } from "./coa.controller";
import { CoaService } from "./coa.service";
import { RolesGuard } from "../auth/roles.guard";

@Module({
  imports: [PrismaModule],
  controllers: [CoaController],
  providers: [CoaService, RolesGuard],
})
export class CoaModule {}
