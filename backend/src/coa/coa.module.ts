import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { CoaController } from "./coa.controller";
import { CoaService } from "./coa.service";

@Module({
  imports: [PrismaModule],
  controllers: [CoaController],
  providers: [CoaService],
})
export class CoaModule {}