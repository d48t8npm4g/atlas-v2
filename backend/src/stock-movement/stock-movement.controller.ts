import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { StockMovementService } from "./stock-movement.service";
import { CreateStockMovementDto } from "./dto/create-stock-movement.dto";

@Controller("raw-materials/:rawMaterialId/stock-movements")
@UseGuards(JwtAuthGuard, RolesGuard)
export class StockMovementController {
  constructor(
    private readonly stockMovementService: StockMovementService,
  ) {}

  @Get()
  findByRawMaterial(
    @Param("rawMaterialId") rawMaterialId: string,
  ) {
    return this.stockMovementService.findByRawMaterial(
      rawMaterialId,
    );
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  create(
    @Param("rawMaterialId") rawMaterialId: string,
    @Body() body: CreateStockMovementDto,
  ) {
    return this.stockMovementService.create(
      rawMaterialId,
      {
        type: body.type,
        quantity: body.quantity,
        unit: body.unit,
        referenceNo: body.referenceNo ?? undefined,
        reason: body.reason ?? undefined,
        notes: body.notes ?? undefined,
        movementDate: body.movementDate
          ? new Date(body.movementDate)
          : undefined,
      },
    );
  }
}
