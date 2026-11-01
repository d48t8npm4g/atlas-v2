import {
  Controller,
  Get,
  ServiceUnavailableException,
} from "@nestjs/common";

import { PrismaService } from "../prisma/prisma.service.js";

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;

      return {
        application: "Atlas Factory OS",
        status: "ok",
        database: "connected",
      };
    } catch {
      throw new ServiceUnavailableException({
        application: "Atlas Factory OS",
        status: "unavailable",
        database: "unavailable",
      });
    }
  }
}
