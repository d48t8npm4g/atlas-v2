ALTER TABLE "RawMaterial"
ADD CONSTRAINT "RawMaterial_stock_balance_decimal_check"
CHECK (
  "quantity" >= 0
  AND "quantity" < 'Infinity'::double precision
  AND "remaining" >= 0
  AND "remaining" < 'Infinity'::double precision
  AND "reserved" >= 0
  AND "reserved" < 'Infinity'::double precision
  AND "remaining"::numeric + "reserved"::numeric <= "quantity"::numeric
) NOT VALID;

ALTER TABLE "RawMaterial"
VALIDATE CONSTRAINT "RawMaterial_stock_balance_decimal_check";

ALTER TABLE "RawMaterial"
DROP CONSTRAINT "RawMaterial_stock_balance_check";
