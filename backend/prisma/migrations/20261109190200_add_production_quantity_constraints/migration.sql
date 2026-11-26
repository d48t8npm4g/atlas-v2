ALTER TABLE "ProductionBatch"
ADD CONSTRAINT "ProductionBatch_quantity_bounds_check"
CHECK (
  ("plannedQuantity" IS NULL OR (
    "plannedQuantity" > 0
    AND "plannedQuantity" < 'Infinity'::double precision
  ))
  AND ("actualQuantity" IS NULL OR (
    "actualQuantity" > 0
    AND "actualQuantity" < 'Infinity'::double precision
  ))
) NOT VALID;

ALTER TABLE "ProductionBatch"
VALIDATE CONSTRAINT "ProductionBatch_quantity_bounds_check";
