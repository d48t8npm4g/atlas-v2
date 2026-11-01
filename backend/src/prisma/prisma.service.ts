import { Injectable, OnModuleInit } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
    }

    super({
      adapter: new PrismaPg({
        connectionString,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 300000,
      }),
    });
  }

  async onModuleInit() {
    await this.$connect();
  }
}
