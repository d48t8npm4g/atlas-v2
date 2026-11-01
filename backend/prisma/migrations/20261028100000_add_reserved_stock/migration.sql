ALTER TABLE "RawMaterial"
ADD COLUMN "reserved" DOUBLE PRECISION NOT NULL DEFAULT 0;

WITH outstanding_reservations AS (
  SELECT
    "rawMaterialId",
    GREATEST(0, SUM(
      CASE
        WHEN "type" = 'RESERVATION' THEN "quantity"
        WHEN "type" = 'RELEASE' THEN -"quantity"
        ELSE 0
      END
    )) AS "reservedQuantity"
  FROM "StockMovement"
  GROUP BY "rawMaterialId"
)
UPDATE "RawMaterial" AS material
SET
  "reserved" = LEAST(material."remaining", reservations."reservedQuantity"),
  "remaining" = material."remaining" - LEAST(material."remaining", reservations."reservedQuantity")
FROM outstanding_reservations AS reservations
WHERE material."id" = reservations."rawMaterialId";
