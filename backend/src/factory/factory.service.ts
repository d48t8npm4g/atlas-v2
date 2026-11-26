import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateFactoryDto } from './dto/create-factory.dto.js';
import { CreateFactoryMembershipDto } from './dto/create-factory-membership.dto.js';
import { UpdateFactoryMembershipDto } from './dto/update-factory-membership.dto.js';
import { UpdateFactoryDto } from './dto/update-factory.dto.js';

@Injectable()
export class FactoryService {
  constructor(private readonly prisma: PrismaService) {}

  async findMemberships(userId: string) {
    const memberships = await this.prisma.factoryMembership.findMany({
      where: {
        userId,
        isActive: true,
        user: { isActive: true },
        factory: { isActive: true },
      },
      orderBy: [
        { factory: { isDefault: 'desc' } },
        { factory: { name: 'asc' } },
      ],
      select: {
        role: true,
        factory: {
          select: { id: true, code: true, name: true, isDefault: true },
        },
      },
    });

    return memberships.map(({ role, factory }) => ({ ...factory, role }));
  }

  async findManagedFactories(userId: string) {
    return this.prisma.factory.findMany({
      where: {
        memberships: {
          some: { userId, role: UserRole.ADMIN, isActive: true },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }, { id: 'asc' }],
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

  async updateFactory(
    factoryId: string,
    actorId: string,
    dto: UpdateFactoryDto,
  ) {
    if (dto.name === undefined && dto.isActive === undefined) {
      throw new BadRequestException('Provide a factory name or active status.');
    }

    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Factory" WHERE "id" = ${factoryId} FOR UPDATE
      `;

      const factory = await transaction.factory.findUnique({
        where: { id: factoryId },
        select: { id: true, isDefault: true },
      });
      if (!factory) throw new NotFoundException('Factory not found.');

      const actorMembership = await transaction.factoryMembership.findUnique({
        where: { userId_factoryId: { userId: actorId, factoryId } },
        select: { role: true, isActive: true },
      });
      if (
        actorMembership?.role !== UserRole.ADMIN ||
        !actorMembership.isActive
      ) {
        throw new ForbiddenException(
          'Only an active administrator of this factory can manage it.',
        );
      }

      if (dto.isActive === false) {
        if (factory.isDefault) {
          throw new BadRequestException(
            'The default factory cannot be deactivated.',
          );
        }

        const otherActiveAdminFactories =
          await transaction.factoryMembership.count({
            where: {
              userId: actorId,
              role: UserRole.ADMIN,
              isActive: true,
              factoryId: { not: factoryId },
              factory: { isActive: true },
            },
          });
        if (otherActiveAdminFactories === 0) {
          throw new BadRequestException(
            'Keep at least one other active factory where you are an administrator before deactivating this one.',
          );
        }
      }

      return transaction.factory.update({
        where: { id: factoryId },
        data: {
          name: dto.name,
          isActive: dto.isActive,
        },
      });
    });
  }

  async createFactory(actorId: string, dto: CreateFactoryDto) {
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const factory = await transaction.factory.create({
          data: { code, name },
        });
        await transaction.factoryMembership.create({
          data: {
            userId: actorId,
            factoryId: factory.id,
            role: UserRole.ADMIN,
          },
        });
        return factory;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A factory with this code already exists.');
      }
      throw error;
    }
  }

  async findCurrentMembers(factoryId: string) {
    const memberships = await this.prisma.factoryMembership.findMany({
      where: {
        factoryId,
        factory: { isActive: true },
      },
      orderBy: [
        { isActive: 'desc' },
        { user: { name: 'asc' } },
        { userId: 'asc' },
      ],
      select: {
        userId: true,
        factoryId: true,
        role: true,
        isActive: true,
        updatedAt: true,
        user: {
          select: { email: true, name: true, isActive: true },
        },
      },
    });

    return memberships.map(({ user, ...membership }) => ({
      ...membership,
      email: user.email,
      name: user.name,
      userIsActive: user.isActive,
    }));
  }

  async addMember(
    factoryId: string,
    actorId: string,
    dto: CreateFactoryMembershipDto,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ lock: string }>>`
        SELECT pg_advisory_xact_lock(27491, 1)::text AS "lock"
      `;

      const user = await transaction.user.findFirst({
        where: {
          email: { equals: dto.email.trim(), mode: 'insensitive' },
          isActive: true,
        },
        select: { id: true },
      });
      if (!user) {
        throw new NotFoundException(
          'An active user with this email was not found.',
        );
      }

      const current = await transaction.factoryMembership.findUnique({
        where: { userId_factoryId: { userId: user.id, factoryId } },
        select: { role: true, isActive: true },
      });
      if (
        user.id === actorId &&
        current?.role === UserRole.ADMIN &&
        current.isActive &&
        dto.role !== UserRole.ADMIN
      ) {
        throw new BadRequestException(
          'You cannot remove your own factory admin access.',
        );
      }

      if (
        current?.role === UserRole.ADMIN &&
        current.isActive &&
        dto.role !== UserRole.ADMIN
      ) {
        const activeAdmins = await transaction.factoryMembership.count({
          where: {
            factoryId,
            role: UserRole.ADMIN,
            isActive: true,
            user: { isActive: true },
          },
        });
        if (activeAdmins <= 1) {
          throw new BadRequestException(
            'At least one active factory administrator must remain.',
          );
        }
      }

      const membership = await transaction.factoryMembership.upsert({
        where: { userId_factoryId: { userId: user.id, factoryId } },
        create: { userId: user.id, factoryId, role: dto.role },
        update: { role: dto.role, isActive: true },
        select: {
          userId: true,
          factoryId: true,
          role: true,
          isActive: true,
          updatedAt: true,
          user: { select: { email: true, name: true, isActive: true } },
        },
      });
      const { user: member, ...savedMembership } = membership;
      return {
        ...savedMembership,
        email: member.email,
        name: member.name,
        userIsActive: member.isActive,
      };
    });
  }

  async updateMember(
    factoryId: string,
    userId: string,
    actorId: string,
    dto: UpdateFactoryMembershipDto,
  ) {
    if (dto.role === undefined && dto.isActive === undefined) {
      throw new BadRequestException(
        'Provide a role or active status to update.',
      );
    }
    if (
      userId === actorId &&
      (dto.isActive === false ||
        (dto.role !== undefined && dto.role !== UserRole.ADMIN))
    ) {
      throw new BadRequestException(
        'You cannot remove your own factory admin access.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ lock: string }>>`
        SELECT pg_advisory_xact_lock(27491, 1)::text AS "lock"
      `;

      const current = await transaction.factoryMembership.findUnique({
        where: { userId_factoryId: { userId, factoryId } },
        select: { role: true, isActive: true },
      });
      if (!current)
        throw new NotFoundException('Factory membership not found.');

      const removesAdmin =
        current.role === UserRole.ADMIN &&
        current.isActive &&
        (dto.isActive === false ||
          (dto.role !== undefined && dto.role !== UserRole.ADMIN));
      if (removesAdmin) {
        const activeAdmins = await transaction.factoryMembership.count({
          where: {
            factoryId,
            role: UserRole.ADMIN,
            isActive: true,
            user: { isActive: true },
          },
        });
        if (activeAdmins <= 1) {
          throw new BadRequestException(
            'At least one active factory administrator must remain.',
          );
        }
      }

      return transaction.factoryMembership
        .update({
          where: { userId_factoryId: { userId, factoryId } },
          data: { role: dto.role, isActive: dto.isActive },
          select: {
            userId: true,
            factoryId: true,
            role: true,
            isActive: true,
            updatedAt: true,
            user: { select: { email: true, name: true, isActive: true } },
          },
        })
        .then(({ user: member, ...membership }) => ({
          ...membership,
          email: member.email,
          name: member.name,
          userIsActive: member.isActive,
        }));
    });
  }
}
