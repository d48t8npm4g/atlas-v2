ALTER TABLE "RawMaterial"
ADD CONSTRAINT "RawMaterial_stock_balance_check"
CHECK (
  "quantity" >= 0
  AND "quantity" < 'Infinity'::double precision
  AND "remaining" >= 0
  AND "remaining" < 'Infinity'::double precision
  AND "reserved" >= 0
  AND "reserved" < 'Infinity'::double precision
  AND "remaining" + "reserved" <= "quantity"
) NOT VALID;

ALTER TABLE "StockMovement"
ADD CONSTRAINT "StockMovement_quantity_bounds_check"
CHECK (
  "quantity" >= 0
  AND "quantity" < 'Infinity'::double precision
) NOT VALID;

ALTER TABLE "ProductionBatchMaterial"
ADD CONSTRAINT "ProductionBatchMaterial_quantity_used_check"
CHECK (
  "quantityUsed" > 0
  AND "quantityUsed" < 'Infinity'::double precision
) NOT VALID;

ALTER TABLE "RawMaterial"
VALIDATE CONSTRAINT "RawMaterial_stock_balance_check";

ALTER TABLE "StockMovement"
VALIDATE CONSTRAINT "StockMovement_quantity_bounds_check";

ALTER TABLE "ProductionBatchMaterial"
VALIDATE CONSTRAINT "ProductionBatchMaterial_quantity_used_check";
