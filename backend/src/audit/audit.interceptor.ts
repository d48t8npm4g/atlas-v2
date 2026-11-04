import { Injectable, Logger, NestInterceptor, type ExecutionContext, type CallHandler } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AuthUserResponse } from "../auth/auth.types.js";
import { mergeMap, from, type Observable } from "rxjs";

type AuditRequest = {
  method: string;
  originalUrl: string;
  body?: unknown;
  params: Record<string, string | undefined>;
  user?: AuthUserResponse;
};

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuditRequest>();
    const method = request.method.toUpperCase();
    const url = request.originalUrl.split("?")[0];
    const user = request.user;

    if (!user || !["POST", "PUT", "PATCH", "DELETE"].includes(method) || url.startsWith("/auth/login") || url.startsWith("/auth/logout")) {
      return next.handle();
    }

    const entityType = this.getEntityType(url);
    const beforePromise = this.captureBefore(entityType, request.params);

    return from(beforePromise).pipe(
      mergeMap((before) =>
        next.handle().pipe(
          mergeMap(async (result: unknown) => {
            const resultRecord = this.asRecord(result);
            const entityId = resultRecord?.id ?? request.params.coaId ?? request.params.analysisId ?? request.params.id ?? request.params.rawMaterialId ?? null;

            try {
              await this.prisma.auditLog.create({
                data: {
                  actorId: user.id,
                  action: `${method} ${url}`.slice(0, 240),
                  entityType,
                  entityId: typeof entityId === "string" ? entityId : null,
                  before: before == null ? undefined : this.toAuditJson(before),
                  after: this.toAuditJson(result),
                },
              });
            } catch (error) {
              this.logger.error(`Could not record ${method} ${entityType} audit event`, error);
            }

            return result;
          }),
        ),
      ),
    );
  }

  private getEntityType(url: string): string {
    if (url.includes("/stock-movements")) return "stock-movement";
    if (url.includes("/production-batches")) return "production-batch";
    if (url.includes("/analysis")) return "analysis";
    if (url.includes("/coa")) return "coa";
    if (url.startsWith("/auth/users")) return "user";
    if (url.startsWith("/raw-materials")) return "raw-material";
    return "unknown";
  }

  private async captureBefore(entityType: string, params: AuditRequest["params"]): Promise<unknown> {
    if (params.id && entityType === "raw-material") return this.prisma.rawMaterial.findUnique({ where: { id: params.id } });
    if (params.coaId) return this.prisma.coaDocument.findFirst({ where: { id: params.coaId, rawMaterialId: params.rawMaterialId } });
    if (params.analysisId) return this.prisma.labAnalysis.findFirst({ where: { id: params.analysisId, rawMaterialId: params.rawMaterialId } });
    if (params.id && entityType === "production-batch") return this.prisma.productionBatch.findUnique({ where: { id: params.id } });
    if (params.id && entityType === "user") return this.prisma.user.findUnique({ where: { id: params.id }, select: { id: true, email: true, name: true, role: true, isActive: true, lastLoginAt: true, createdAt: true } });
    const rawMaterialId = params.rawMaterialId;
    if (entityType === "stock-movement" && rawMaterialId) {
      return this.prisma.rawMaterial.findUnique({
        where: { id: rawMaterialId },
        select: {
          id: true,
          lotNo: true,
          quantity: true,
          remaining: true,
          reserved: true,
          unit: true,
          releaseStatus: true,
          coaStatus: true,
          analysisStatus: true,
        },
      });
    }
    return null;
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }

  private redact(value: unknown): unknown {
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map((item) => this.redact(item));
    const record = this.asRecord(value);
    if (!record) return value;

    return Object.fromEntries(
      Object.entries(record)
        .filter(([key]) => !/password|token|secret|authorization/i.test(key))
        .map(([key, item]) => [key, this.redact(item)]),
    );
  }

  private toAuditJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(this.redact(value))) as Prisma.InputJsonValue;
  }
}
