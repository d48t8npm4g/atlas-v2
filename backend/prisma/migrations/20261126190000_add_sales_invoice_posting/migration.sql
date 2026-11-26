CREATE TYPE "SalesInvoiceStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

ALTER TABLE "FinishedProductStockMovement"
  ADD COLUMN "requestHash" VARCHAR(64),
  ADD COLUMN "salesInvoiceLineId" TEXT,
  ADD COLUMN "salesReturnLineId" TEXT;

CREATE TABLE "SalesInvoice" (
  "id" TEXT NOT NULL,
  "factoryId" TEXT NOT NULL,
  "invoiceNo" VARCHAR(100) NOT NULL,
  "invoiceNoKey" VARCHAR(120) NOT NULL,
  "customerName" VARCHAR(200) NOT NULL,
  "customerTaxId" VARCHAR(40),
  "customerEmail" VARCHAR(320),
  "invoiceDate" TIMESTAMP(3) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'TRY',
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "grandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" "SalesInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
  "postingKey" VARCHAR(36),
  "postedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdById" TEXT,
  "postedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalesInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalesInvoice_text_check" CHECK (
    length(btrim("invoiceNo")) > 0 AND length(btrim("invoiceNoKey")) > 0
    AND length(btrim("customerName")) > 0
    AND "currency" ~ '^[A-Z]{3}$'
  ),
  CONSTRAINT "SalesInvoice_amount_check" CHECK (
    "netTotal" >= 0 AND "taxTotal" >= 0 AND "grandTotal" >= 0
    AND "grandTotal" = "netTotal" + "taxTotal"
    AND (("status" = 'DRAFT' AND "postingKey" IS NULL AND "postedAt" IS NULL AND "postedById" IS NULL AND "cancelledAt" IS NULL)
      OR ("status" = 'POSTED' AND "postingKey" IS NOT NULL AND "postedAt" IS NOT NULL AND "postedById" IS NOT NULL AND "cancelledAt" IS NULL)
      OR ("status" = 'CANCELLED' AND "postingKey" IS NULL AND "postedAt" IS NULL AND "postedById" IS NULL AND "cancelledAt" IS NOT NULL))
  )
);

CREATE TABLE "SalesInvoiceLine" (
  "id" TEXT NOT NULL,
  "salesInvoiceId" TEXT NOT NULL,
  "finishedProductLotId" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unit" VARCHAR(24) NOT NULL,
  "unitPrice" DECIMAL(18,4) NOT NULL,
  "taxRate" DECIMAL(6,3) NOT NULL,
  "netAmount" DECIMAL(18,2) NOT NULL,
  "taxAmount" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "SalesInvoiceLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalesInvoiceLine_quantity_check" CHECK (
    "quantity" > 0 AND "quantity" < 'Infinity'::DOUBLE PRECISION
  ),
  CONSTRAINT "SalesInvoiceLine_amount_check" CHECK (
    "unitPrice" >= 0 AND "taxRate" BETWEEN 0 AND 100
    AND "netAmount" >= 0 AND "taxAmount" >= 0
    AND length(btrim("unit")) > 0
  )
);

CREATE TABLE "SalesReturn" (
  "id" TEXT NOT NULL,
  "factoryId" TEXT NOT NULL,
  "salesInvoiceId" TEXT NOT NULL,
  "idempotencyKey" VARCHAR(36) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "note" VARCHAR(500) NOT NULL,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "grandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesReturn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalesReturn_note_check" CHECK (
    length(btrim("note")) > 0 AND length(btrim("idempotencyKey")) > 0
  ),
  CONSTRAINT "SalesReturn_amount_check" CHECK (
    "netTotal" >= 0 AND "taxTotal" >= 0 AND "grandTotal" >= 0
    AND "grandTotal" = "netTotal" + "taxTotal"
  )
);

CREATE TABLE "SalesReturnLine" (
  "id" TEXT NOT NULL,
  "salesReturnId" TEXT NOT NULL,
  "salesInvoiceLineId" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unitPrice" DECIMAL(18,4) NOT NULL,
  "taxRate" DECIMAL(6,3) NOT NULL,
  "netAmount" DECIMAL(18,2) NOT NULL,
  "taxAmount" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "SalesReturnLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalesReturnLine_quantity_check" CHECK (
    "quantity" > 0 AND "quantity" < 'Infinity'::DOUBLE PRECISION
  ),
  CONSTRAINT "SalesReturnLine_amount_check" CHECK (
    "unitPrice" >= 0 AND "taxRate" BETWEEN 0 AND 100
    AND "netAmount" >= 0 AND "taxAmount" >= 0
  )
);

CREATE UNIQUE INDEX "SalesInvoice_postingKey_key" ON "SalesInvoice"("postingKey");
CREATE UNIQUE INDEX "SalesInvoice_factoryId_invoiceNoKey_key"
  ON "SalesInvoice"("factoryId", "invoiceNoKey");
CREATE INDEX "SalesInvoice_factoryId_invoiceDate_id_idx"
  ON "SalesInvoice"("factoryId", "invoiceDate", "id");
CREATE INDEX "SalesInvoice_factoryId_status_invoiceDate_id_idx"
  ON "SalesInvoice"("factoryId", "status", "invoiceDate", "id");
CREATE INDEX "SalesInvoiceLine_salesInvoiceId_id_idx"
  ON "SalesInvoiceLine"("salesInvoiceId", "id");
CREATE INDEX "SalesInvoiceLine_finishedProductLotId_salesInvoiceId_idx"
  ON "SalesInvoiceLine"("finishedProductLotId", "salesInvoiceId");
CREATE UNIQUE INDEX "SalesReturn_idempotencyKey_key" ON "SalesReturn"("idempotencyKey");
CREATE INDEX "SalesReturn_factoryId_createdAt_id_idx"
  ON "SalesReturn"("factoryId", "createdAt", "id");
CREATE INDEX "SalesReturn_salesInvoiceId_createdAt_id_idx"
  ON "SalesReturn"("salesInvoiceId", "createdAt", "id");
CREATE UNIQUE INDEX "SalesReturnLine_salesReturnId_salesInvoiceLineId_key"
  ON "SalesReturnLine"("salesReturnId", "salesInvoiceLineId");
CREATE INDEX "SalesReturnLine_salesInvoiceLineId_salesReturnId_idx"
  ON "SalesReturnLine"("salesInvoiceLineId", "salesReturnId");
CREATE UNIQUE INDEX "FinishedProductStockMovement_salesInvoiceLineId_key"
  ON "FinishedProductStockMovement"("salesInvoiceLineId");
CREATE UNIQUE INDEX "FinishedProductStockMovement_salesReturnLineId_key"
  ON "FinishedProductStockMovement"("salesReturnLineId");

ALTER TABLE "SalesInvoice"
  ADD CONSTRAINT "SalesInvoice_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesInvoice_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesInvoice_postedById_fkey"
    FOREIGN KEY ("postedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesInvoiceLine"
  ADD CONSTRAINT "SalesInvoiceLine_salesInvoiceId_fkey"
    FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesInvoiceLine_finishedProductLotId_fkey"
    FOREIGN KEY ("finishedProductLotId") REFERENCES "FinishedProductLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesReturn"
  ADD CONSTRAINT "SalesReturn_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesReturn_salesInvoiceId_fkey"
    FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesReturn_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesReturnLine"
  ADD CONSTRAINT "SalesReturnLine_salesReturnId_fkey"
    FOREIGN KEY ("salesReturnId") REFERENCES "SalesReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SalesReturnLine_salesInvoiceLineId_fkey"
    FOREIGN KEY ("salesInvoiceLineId") REFERENCES "SalesInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductStockMovement"
  ADD CONSTRAINT "FinishedProductStockMovement_salesInvoiceLineId_fkey"
    FOREIGN KEY ("salesInvoiceLineId") REFERENCES "SalesInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinishedProductStockMovement_salesReturnLineId_fkey"
    FOREIGN KEY ("salesReturnLineId") REFERENCES "SalesReturnLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION protect_sales_invoice() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Sales invoices cannot be deleted.' USING ERRCODE = '55000';
  END IF;
  IF OLD."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only draft sales invoices may be changed.' USING ERRCODE = '55000';
  END IF;
  IF NEW."status" NOT IN ('DRAFT', 'POSTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Invalid sales invoice status.';
  END IF;
  IF NEW."status" <> 'DRAFT'
     AND (to_jsonb(NEW) - ARRAY['status', 'postingKey', 'postedAt', 'cancelledAt', 'postedById', 'updatedAt'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'postingKey', 'postedAt', 'cancelledAt', 'postedById', 'updatedAt']) THEN
    RAISE EXCEPTION 'Posting or cancelling cannot edit sales invoice data.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SalesInvoice_immutable_posted"
BEFORE UPDATE OR DELETE ON "SalesInvoice"
FOR EACH ROW EXECUTE FUNCTION protect_sales_invoice();

CREATE FUNCTION ensure_sales_invoice_posting_ledger() RETURNS trigger AS $$
DECLARE
  line_count BIGINT;
  movement_count BIGINT;
  net_total DECIMAL(18,2);
  tax_total DECIMAL(18,2);
BEGIN
  IF NEW."status" = 'POSTED' AND OLD."status" = 'DRAFT' THEN
    SELECT COUNT(*), COALESCE(SUM("netAmount"), 0), COALESCE(SUM("taxAmount"), 0)
      INTO line_count, net_total, tax_total
      FROM "SalesInvoiceLine" WHERE "salesInvoiceId" = NEW."id";
    SELECT COUNT(*) INTO movement_count
      FROM "FinishedProductStockMovement" movement
      JOIN "SalesInvoiceLine" line ON line."id" = movement."salesInvoiceLineId"
      WHERE line."salesInvoiceId" = NEW."id" AND movement."movementType" = 'SALE';
    IF line_count = 0 OR movement_count <> line_count
       OR net_total <> NEW."netTotal" OR tax_total <> NEW."taxTotal" THEN
      RAISE EXCEPTION 'A posted sales invoice must have matching lines, totals, and stock movements.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "SalesInvoice_posting_ledger_guard"
AFTER UPDATE ON "SalesInvoice"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION ensure_sales_invoice_posting_ledger();

CREATE FUNCTION protect_sales_invoice_line() RETURNS trigger AS $$
DECLARE
  invoice_status "SalesInvoiceStatus";
  invoice_factory TEXT;
  lot_factory TEXT;
  lot_unit TEXT;
  line "SalesInvoiceLine"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT "status" INTO invoice_status FROM "SalesInvoice" WHERE "id" = OLD."salesInvoiceId";
    IF invoice_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Posted sales invoice lines cannot be deleted.' USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  line := NEW;
  SELECT "status", "factoryId" INTO invoice_status, invoice_factory
    FROM "SalesInvoice" WHERE "id" = line."salesInvoiceId";
  SELECT "factoryId", "unit" INTO lot_factory, lot_unit
    FROM "FinishedProductLot" WHERE "id" = line."finishedProductLotId";
  IF invoice_status <> 'DRAFT' OR invoice_factory IS DISTINCT FROM lot_factory
     OR line."unit" IS DISTINCT FROM lot_unit THEN
    RAISE EXCEPTION 'Sales invoice line must match a draft invoice and its factory lot.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SalesInvoiceLine_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "SalesInvoiceLine"
FOR EACH ROW EXECUTE FUNCTION protect_sales_invoice_line();

CREATE FUNCTION protect_sales_return() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Sales returns are append-only.' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "SalesInvoice" invoice
    WHERE invoice."id" = NEW."salesInvoiceId"
      AND invoice."factoryId" = NEW."factoryId"
      AND invoice."status" = 'POSTED'
  ) THEN
    RAISE EXCEPTION 'A return must reference a posted invoice in the same factory.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SalesReturn_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "SalesReturn"
FOR EACH ROW EXECUTE FUNCTION protect_sales_return();

CREATE FUNCTION protect_sales_return_line() RETURNS trigger AS $$
DECLARE
  sold_quantity DOUBLE PRECISION;
  returned_quantity DOUBLE PRECISION;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Sales return lines are append-only.' USING ERRCODE = '55000';
  END IF;
  SELECT line."quantity" INTO sold_quantity
    FROM "SalesReturn" r
    JOIN "SalesInvoiceLine" line ON line."id" = NEW."salesInvoiceLineId"
    JOIN "SalesInvoice" invoice ON invoice."id" = line."salesInvoiceId"
    WHERE r."id" = NEW."salesReturnId"
      AND line."salesInvoiceId" = r."salesInvoiceId"
    FOR UPDATE OF invoice;
  IF NOT FOUND OR NEW."quantity" <= 0
     OR NEW."quantity" >= 'Infinity'::DOUBLE PRECISION THEN
    RAISE EXCEPTION 'Sales return line must reference a line from its invoice.';
  END IF;
  SELECT COALESCE(SUM(line."quantity"), 0) INTO returned_quantity
    FROM "SalesReturnLine" line
    WHERE line."salesInvoiceLineId" = NEW."salesInvoiceLineId";
  IF returned_quantity + NEW."quantity" > sold_quantity THEN
    RAISE EXCEPTION 'Return quantity exceeds the unreturned sales quantity.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SalesReturnLine_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "SalesReturnLine"
FOR EACH ROW EXECUTE FUNCTION protect_sales_return_line();

CREATE OR REPLACE FUNCTION validate_finished_product_stock_movement() RETURNS trigger AS $$
DECLARE
  source_lot "FinishedProductLot"%ROWTYPE;
  previous_balance DOUBLE PRECISION;
  sale_line RECORD;
  sale_found BOOLEAN;
  return_line RECORD;
  return_found BOOLEAN;
  returned_quantity DOUBLE PRECISION;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Finished product stock movements are append-only.' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO source_lot FROM "FinishedProductLot"
    WHERE "id" = NEW."lotId" AND "factoryId" = NEW."factoryId" FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Finished product movement lot or factory is invalid.';
  END IF;
  IF NEW."unit" <> source_lot."unit" THEN
    RAISE EXCEPTION 'Finished product movement unit is invalid.';
  END IF;
  SELECT movement."balanceAfter" INTO previous_balance
    FROM "FinishedProductStockMovement" movement
    WHERE movement."lotId" = NEW."lotId"
    ORDER BY movement."ledgerSequence" DESC LIMIT 1;
  previous_balance := COALESCE(previous_balance, 0);
  IF NEW."balanceBefore" IS DISTINCT FROM previous_balance THEN
    RAISE EXCEPTION 'Finished product movement balance does not continue the lot ledger.';
  END IF;

  IF NEW."movementType" = 'QUALITY_RELEASE' THEN
    IF source_lot."qualityStatus" <> 'AVAILABLE'
       OR NEW."qualityEventId" IS NULL
       OR NEW."salesInvoiceLineId" IS NOT NULL
       OR NEW."salesReturnLineId" IS NOT NULL
       OR previous_balance <> 0
       OR NEW."quantity" <> source_lot."quantityProduced"
       OR NEW."balanceAfter" <> NEW."quantity"
       OR NOT EXISTS (
          SELECT 1 FROM "FinishedProductQualityEvent" event
          WHERE event."id" = NEW."qualityEventId"
            AND event."lotId" = NEW."lotId"
            AND event."toStatus" = 'AVAILABLE'
       ) THEN
      RAISE EXCEPTION 'Finished product stock release does not match an approved lot and quality event.';
    END IF;
  ELSIF NEW."movementType" = 'SALE' THEN
    SELECT line."quantity", line."unit", line."finishedProductLotId",
           invoice."factoryId", invoice."status"
      INTO sale_line
      FROM "SalesInvoiceLine" line
      JOIN "SalesInvoice" invoice ON invoice."id" = line."salesInvoiceId"
      WHERE line."id" = NEW."salesInvoiceLineId";
    sale_found := FOUND;
    IF NOT sale_found THEN
      RAISE EXCEPTION 'Sales stock movement must reference a sales invoice line.';
    END IF;
    IF source_lot."qualityStatus" <> 'AVAILABLE'
       OR NEW."qualityEventId" IS NOT NULL
       OR NEW."salesInvoiceLineId" IS NULL
       OR NEW."salesReturnLineId" IS NOT NULL
       OR sale_line."finishedProductLotId" IS DISTINCT FROM NEW."lotId"
       OR sale_line."factoryId" IS DISTINCT FROM NEW."factoryId"
       OR sale_line."status" <> 'POSTED'
       OR sale_line."unit" IS DISTINCT FROM NEW."unit"
       OR sale_line."quantity" IS DISTINCT FROM NEW."quantity"
       OR NEW."quantity" > previous_balance
       OR NEW."balanceAfter" <> previous_balance - NEW."quantity" THEN
      RAISE EXCEPTION 'Finished product sale movement is invalid or exceeds lot stock.';
    END IF;
  ELSIF NEW."movementType" = 'RETURN' THEN
    SELECT return_line."quantity", sale_line."quantity" AS sold_quantity,
           sale_line."unit", sale_line."finishedProductLotId",
           invoice."factoryId", invoice."status"
      INTO return_line
      FROM "SalesReturnLine" return_line
      JOIN "SalesReturn" r ON r."id" = return_line."salesReturnId"
      JOIN "SalesInvoiceLine" sale_line ON sale_line."id" = return_line."salesInvoiceLineId"
      JOIN "SalesInvoice" invoice ON invoice."id" = sale_line."salesInvoiceId"
      WHERE return_line."id" = NEW."salesReturnLineId"
        AND r."salesInvoiceId" = invoice."id";
    return_found := FOUND;
    SELECT COALESCE(SUM(line."quantity"), 0) INTO returned_quantity
      FROM "SalesReturnLine" line
      WHERE line."salesInvoiceLineId" = (
        SELECT "salesInvoiceLineId" FROM "SalesReturnLine" WHERE "id" = NEW."salesReturnLineId"
      );
    IF NOT return_found THEN
      RAISE EXCEPTION 'Return stock movement must reference a valid posted sales line.';
    END IF;
    IF source_lot."qualityStatus" <> 'AVAILABLE'
       OR NEW."qualityEventId" IS NOT NULL
       OR NEW."salesInvoiceLineId" IS NOT NULL
       OR NEW."salesReturnLineId" IS NULL
       OR return_line."finishedProductLotId" IS DISTINCT FROM NEW."lotId"
       OR return_line."factoryId" IS DISTINCT FROM NEW."factoryId"
       OR return_line."status" <> 'POSTED'
       OR return_line."unit" IS DISTINCT FROM NEW."unit"
       OR return_line."quantity" IS DISTINCT FROM NEW."quantity"
       OR returned_quantity > return_line."sold_quantity"
       OR NEW."balanceAfter" <> previous_balance + NEW."quantity" THEN
      RAISE EXCEPTION 'Finished product return movement is invalid or exceeds the sold quantity.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported finished product stock movement type.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION ensure_sales_return_ledger() RETURNS trigger AS $$
DECLARE
  line_count BIGINT;
  movement_count BIGINT;
  net_total DECIMAL(18,2);
  tax_total DECIMAL(18,2);
BEGIN
  SELECT COUNT(*), COALESCE(SUM("netAmount"), 0), COALESCE(SUM("taxAmount"), 0)
    INTO line_count, net_total, tax_total
    FROM "SalesReturnLine" WHERE "salesReturnId" = NEW."id";
  SELECT COUNT(*) INTO movement_count
    FROM "FinishedProductStockMovement" movement
    JOIN "SalesReturnLine" line ON line."id" = movement."salesReturnLineId"
    WHERE line."salesReturnId" = NEW."id" AND movement."movementType" = 'RETURN';
  IF line_count = 0 OR movement_count <> line_count
     OR net_total <> NEW."netTotal" OR tax_total <> NEW."taxTotal" THEN
    RAISE EXCEPTION 'A return must have matching lines, totals, and stock movements.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "SalesReturn_complete_ledger_guard"
AFTER INSERT ON "SalesReturn"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION ensure_sales_return_ledger();
