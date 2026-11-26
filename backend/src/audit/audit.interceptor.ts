import {
  Injectable,
  Logger,
  NestInterceptor,
  type ExecutionContext,
  type CallHandler,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUserResponse } from '../auth/auth.types.js';
import { mergeMap, from, type Observable } from 'rxjs';

type AuditRequest = {
  method: string;
  originalUrl: string;
  body?: unknown;
  params: Record<string, string | undefined>;
  user?: AuthUserResponse;
  factoryId?: string;
};

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuditRequest>();
    const method = request.method.toUpperCase();
    const url = request.originalUrl.split('?')[0];
    const user = request.user;

    if (
      !user ||
      !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ||
      url.startsWith('/auth/login')
    ) {
      return next.handle();
    }

    const entityType = this.getEntityType(url);
    const beforePromise = this.captureBefore(
      entityType,
      request.params,
      user.id,
      request.factoryId,
    ).catch(() => {
      this.logger.warn(
        `Could not capture before-state for ${method} ${entityType} audit event`,
      );
      return null;
    });

    return from(beforePromise).pipe(
      mergeMap((before) =>
        next.handle().pipe(
          mergeMap(async (result: unknown) => {
            const resultRecord = this.asRecord(result);
            let auditFactoryId = request.factoryId;
            if (entityType === 'factory') {
              if (typeof resultRecord?.factoryId === 'string') {
                auditFactoryId = resultRecord.factoryId;
              } else if (typeof resultRecord?.id === 'string') {
                auditFactoryId = resultRecord.id;
              }
            }
            const entityId =
              resultRecord?.id ??
              request.params.factoryId ??
              resultRecord?.factoryId ??
              request.params.stageId ??
              request.params.coaId ??
              request.params.invoiceId ??
              request.params.analysisId ??
              request.params.id ??
              request.params.rawMaterialId ??
              (url.startsWith('/auth/me') ? user.id : null) ??
              null;

            try {
              await this.prisma.auditLog.create({
                data: {
                  actorId: user.id,
                  actorIdSnapshot: user.id,
                  actorEmailSnapshot: user.email,
                  actorNameSnapshot: user.name,
                  actorRoleSnapshot: user.role,
                  factoryId: auditFactoryId,
                  action: `${method} ${url}`.slice(0, 240),
                  entityType,
                  entityId: typeof entityId === 'string' ? entityId : null,
                  before: before == null ? undefined : this.toAuditJson(before),
                  after:
                    result === undefined ? undefined : this.toAuditJson(result),
                },
              });
            } catch (error) {
              this.logger.error(
                `Could not record ${method} ${entityType} audit event`,
                error,
              );
            }

            return result;
          }),
        ),
      ),
    );
  }

  private getEntityType(url: string): string {
    if (url.startsWith('/auth/logout')) return 'auth-session';
    if (url.includes('/stock-movements')) return 'stock-movement';
    if (url.includes('/finished-product-lot/quality-decision'))
      return 'finished-product-lot';
    if (url.includes('/safety-incidents')) return 'production-safety-incident';
    if (url.includes('/production-batches/') && url.includes('/stages'))
      return 'production-stage';
    if (url.includes('/production-batches')) return 'production-batch';
    if (url.startsWith('/production-lines')) return 'production-line';
    if (url.includes('/analysis')) return 'analysis';
    if (url.includes('/coa')) return 'coa';
    if (url.startsWith('/auth/me')) return 'user';
    if (url.startsWith('/auth/users')) return 'user';
    if (url.startsWith('/raw-materials')) return 'raw-material';
    if (url.startsWith('/factories')) return 'factory';
    if (url.startsWith('/purchase-invoices')) return 'purchase-invoice';
    if (url.includes('/sales-invoices/') && url.includes('/returns'))
      return 'sales-return';
    if (url.startsWith('/sales-invoices')) return 'sales-invoice';
    return 'unknown';
  }

  private async captureBefore(
    entityType: string,
    params: AuditRequest['params'],
    userId?: string,
    factoryId?: string,
  ): Promise<unknown> {
    if (params.factoryId && entityType === 'factory') {
      return this.prisma.factory.findUnique({
        where: { id: params.factoryId },
        select: {
          id: true,
          code: true,
          name: true,
          isDefault: true,
          isActive: true,
          updatedAt: true,
        },
      });
    }
    if (params.userId && entityType === 'factory') {
      return this.prisma.factoryMembership.findUnique({
        where: {
          userId_factoryId: {
            userId: params.userId,
            factoryId: factoryId ?? '',
          },
        },
        select: {
          userId: true,
          factoryId: true,
          role: true,
          isActive: true,
          updatedAt: true,
        },
      });
    }
    if (params.id && entityType === 'raw-material')
      return this.prisma.rawMaterial.findUnique({ where: { id: params.id } });
    if (params.coaId)
      return this.prisma.coaDocument.findFirst({
        where: { id: params.coaId, rawMaterialId: params.rawMaterialId },
      });
    if (params.analysisId)
      return this.prisma.labAnalysis.findFirst({
        where: { id: params.analysisId, rawMaterialId: params.rawMaterialId },
      });
    if (params.id && entityType === 'production-batch')
      return this.prisma.productionBatch.findFirst({
        where: { id: params.id, factoryId },
      });
    if (params.id && params.stageId && entityType === 'production-stage')
      return this.prisma.productionBatchStage.findFirst({
        where: {
          id: params.stageId,
          productionBatchId: params.id,
          productionBatch: { factoryId },
        },
      });
    if (params.id && entityType === 'finished-product-lot')
      return this.prisma.finishedProductLot.findFirst({
        where: { productionBatchId: params.id, factoryId },
        include: {
          qualityEvents: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          },
        },
      });
    if (params.invoiceId && entityType === 'purchase-invoice')
      return this.prisma.purchaseInvoice.findFirst({
        where: { id: params.invoiceId, factoryId },
        select: {
          id: true,
          supplier: true,
          invoiceNo: true,
          invoiceDate: true,
          currency: true,
          netTotal: true,
          taxTotal: true,
          grandTotal: true,
          status: true,
        },
      });
    if (params.invoiceId && entityType === 'sales-invoice')
      return this.prisma.salesInvoice.findFirst({
        where: { id: params.invoiceId, factoryId },
        select: {
          id: true,
          invoiceNo: true,
          customerName: true,
          status: true,
          grandTotal: true,
          postedAt: true,
        },
      });
    if (!params.id && entityType === 'user' && userId)
      return this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
    if (params.id && entityType === 'user')
      return this.prisma.user.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
    const rawMaterialId = params.rawMaterialId;
    if (entityType === 'stock-movement' && rawMaterialId) {
      return this.prisma.rawMaterial.findFirst({
        where: { id: rawMaterialId, factoryId },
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
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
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

  private toAuditJson(
    value: unknown,
  ): Prisma.InputJsonValue | typeof Prisma.JsonNull {
    if (value === null) return Prisma.JsonNull;

    const serialized = JSON.stringify(this.redact(value));
    if (serialized === undefined) return Prisma.JsonNull;

    return JSON.parse(serialized) as Prisma.InputJsonValue;
  }
}
