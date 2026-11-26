CREATE TYPE "PurchaseInvoiceStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

CREATE TABLE "PurchaseInvoice" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL DEFAULT 'default-factory',
    "supplier" VARCHAR(200) NOT NULL,
    "supplierKey" VARCHAR(200) NOT NULL,
    "invoiceNo" VARCHAR(120) NOT NULL,
    "invoiceNoKey" VARCHAR(120) NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'TRY',
    "additionalCosts" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "documentName" VARCHAR(180),
    "documentFile" VARCHAR(80),
    "status" "PurchaseInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "postingKey" VARCHAR(36),
    "postedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PurchaseInvoice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PurchaseInvoice_supplier_check" CHECK (length(btrim("supplier")) > 0),
    CONSTRAINT "PurchaseInvoice_invoice_no_check" CHECK (length(btrim("invoiceNo")) > 0),
    CONSTRAINT "PurchaseInvoice_amounts_check" CHECK ("additionalCosts" >= 0 AND "netTotal" >= 0 AND "taxTotal" >= 0 AND "grandTotal" >= 0)
);

CREATE TABLE "PurchaseInvoiceLine" (
    "id" TEXT NOT NULL,
    "purchaseInvoiceId" TEXT NOT NULL,
    "rawMaterialId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "taxRate" DECIMAL(6,3) NOT NULL,
    "netAmount" DECIMAL(18,2) NOT NULL,
    "taxAmount" DECIMAL(18,2) NOT NULL,
    "allocatedCosts" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "stockMovementId" TEXT,
    CONSTRAINT "PurchaseInvoiceLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PurchaseInvoiceLine_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "PurchaseInvoiceLine_unit_price_check" CHECK ("unitPrice" >= 0),
    CONSTRAINT "PurchaseInvoiceLine_tax_rate_check" CHECK ("taxRate" >= 0 AND "taxRate" <= 100),
    CONSTRAINT "PurchaseInvoiceLine_amounts_check" CHECK ("netAmount" >= 0 AND "taxAmount" >= 0 AND "allocatedCosts" >= 0)
);

CREATE UNIQUE INDEX "PurchaseInvoice_postingKey_key" ON "PurchaseInvoice"("postingKey");
CREATE UNIQUE INDEX "PurchaseInvoice_factoryId_supplierKey_invoiceNoKey_key" ON "PurchaseInvoice"("factoryId", "supplierKey", "invoiceNoKey");
CREATE INDEX "PurchaseInvoice_factoryId_invoiceDate_id_idx" ON "PurchaseInvoice"("factoryId", "invoiceDate", "id");
CREATE INDEX "PurchaseInvoice_factoryId_status_invoiceDate_id_idx" ON "PurchaseInvoice"("factoryId", "status", "invoiceDate", "id");

CREATE UNIQUE INDEX "PurchaseInvoiceLine_stockMovementId_key" ON "PurchaseInvoiceLine"("stockMovementId");
CREATE UNIQUE INDEX "PurchaseInvoiceLine_purchaseInvoiceId_rawMaterialId_key" ON "PurchaseInvoiceLine"("purchaseInvoiceId", "rawMaterialId");
CREATE INDEX "PurchaseInvoiceLine_rawMaterialId_purchaseInvoiceId_idx" ON "PurchaseInvoiceLine"("rawMaterialId", "purchaseInvoiceId");

ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_purchaseInvoiceId_fkey" FOREIGN KEY ("purchaseInvoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_rawMaterialId_fkey" FOREIGN KEY ("rawMaterialId") REFERENCES "RawMaterial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_stockMovementId_fkey" FOREIGN KEY ("stockMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION prevent_final_purchase_invoice_mutation() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD."status" <> 'DRAFT' THEN
            RAISE EXCEPTION 'Finalized purchase invoices are immutable; record a corrective document instead.';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD."status" <> 'DRAFT' THEN
        RAISE EXCEPTION 'Finalized purchase invoices are immutable; record a corrective document instead.';
    END IF;
    IF NEW."status" NOT IN ('DRAFT', 'POSTED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Invalid purchase invoice state transition.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
        IF (to_jsonb(NEW) - ARRAY['status', 'postingKey', 'postedAt', 'cancelledAt', 'updatedAt'])
           IS DISTINCT FROM
           (to_jsonb(OLD) - ARRAY['status', 'postingKey', 'postedAt', 'cancelledAt', 'updatedAt']) THEN
            RAISE EXCEPTION 'Finalize draft contents before changing invoice state.';
        END IF;
        IF NEW."status" = 'POSTED'
           AND (NEW."postingKey" IS NULL OR NEW."postedAt" IS NULL OR NEW."cancelledAt" IS NOT NULL) THEN
            RAISE EXCEPTION 'Posted invoices require a posting key and timestamp.';
        END IF;
        IF NEW."status" = 'CANCELLED'
           AND (NEW."postingKey" IS NOT NULL OR NEW."postedAt" IS NOT NULL OR NEW."cancelledAt" IS NULL) THEN
            RAISE EXCEPTION 'Cancelled invoices require a cancellation timestamp and no posting data.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PurchaseInvoice_final_immutable"
BEFORE UPDATE OR DELETE ON "PurchaseInvoice"
FOR EACH ROW EXECUTE FUNCTION prevent_final_purchase_invoice_mutation();

CREATE FUNCTION prevent_final_purchase_invoice_line_mutation() RETURNS trigger AS $$
DECLARE
    invoice_id TEXT;
    invoice_status "PurchaseInvoiceStatus";
BEGIN
    invoice_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."purchaseInvoiceId" ELSE NEW."purchaseInvoiceId" END;
    SELECT "status" INTO invoice_status FROM "PurchaseInvoice" WHERE "id" = invoice_id FOR UPDATE;
    IF invoice_status IS DISTINCT FROM 'DRAFT' THEN
        RAISE EXCEPTION 'Lines of a finalized purchase invoice are immutable.';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PurchaseInvoiceLine_final_immutable"
BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseInvoiceLine"
FOR EACH ROW EXECUTE FUNCTION prevent_final_purchase_invoice_line_mutation();

CREATE FUNCTION enforce_purchase_invoice_line_scope() RETURNS trigger AS $$
DECLARE
    invoice_factory TEXT;
    material_factory TEXT;
    material_unit TEXT;
    movement_material TEXT;
    movement_type "StockMovementType";
BEGIN
    SELECT pi."factoryId", rm."factoryId", rm."unit"
    INTO invoice_factory, material_factory, material_unit
    FROM "PurchaseInvoice" pi
    JOIN "RawMaterial" rm ON rm."id" = NEW."rawMaterialId"
    WHERE pi."id" = NEW."purchaseInvoiceId";

    IF invoice_factory IS NULL OR material_factory IS NULL THEN
        RETURN NEW;
    END IF;
    IF invoice_factory <> material_factory THEN
        RAISE EXCEPTION 'Purchase invoice and raw material must belong to the same factory.';
    END IF;
    IF NEW."unit" <> material_unit THEN
        RAISE EXCEPTION 'Purchase invoice line unit must match the raw material unit.';
    END IF;

    IF NEW."stockMovementId" IS NOT NULL THEN
        SELECT sm."rawMaterialId", sm."type"
        INTO movement_material, movement_type
        FROM "StockMovement" sm
        WHERE sm."id" = NEW."stockMovementId";
        IF movement_material IS DISTINCT FROM NEW."rawMaterialId"
           OR movement_type IS DISTINCT FROM 'IN'::"StockMovementType" THEN
            RAISE EXCEPTION 'Purchase invoice line must link to its own incoming stock movement.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PurchaseInvoiceLine_scope_check"
BEFORE INSERT OR UPDATE ON "PurchaseInvoiceLine"
FOR EACH ROW EXECUTE FUNCTION enforce_purchase_invoice_line_scope();
