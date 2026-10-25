import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { StockMovementService } from "./stock-movement.service";
import { StockMovementType } from "@prisma/client";

@Controller("raw-materials/:rawMaterialId/stock-movements")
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
  create(
    @Param("rawMaterialId") rawMaterialId: string,
    @Body()
    body: {
      type: StockMovementType;
      quantity: number;
      unit: string;
      referenceNo?: string;
      reason?: string;
      notes?: string;
      movementDate?: string;
    },
  ) {
    return this.stockMovementService.create(
      rawMaterialId,
      {
        type: body.type,
        quantity: Number(body.quantity),
        unit: body.unit,
        referenceNo: body.referenceNo,
        reason: body.reason,
        notes: body.notes,
        movementDate: body.movementDate
          ? new Date(body.movementDate)
          : undefined,
      },
    );
  }
}