CREATE OR REPLACE FUNCTION validate_finished_product_stock_movement() RETURNS trigger AS $$
DECLARE
  source_lot "FinishedProductLot"%ROWTYPE;
  previous_balance DOUBLE PRECISION;
  sale_quantity DOUBLE PRECISION;
  sale_unit TEXT;
  sale_lot_id TEXT;
  sale_factory_id TEXT;
  sale_status TEXT;
  return_quantity DOUBLE PRECISION;
  sold_quantity DOUBLE PRECISION;
  return_unit TEXT;
  return_lot_id TEXT;
  return_factory_id TEXT;
  return_invoice_line_id TEXT;
  return_invoice_status TEXT;
  sale_found BOOLEAN;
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
           invoice."factoryId", invoice."status"::TEXT
      INTO sale_quantity, sale_unit, sale_lot_id, sale_factory_id, sale_status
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
       OR sale_lot_id IS DISTINCT FROM NEW."lotId"
       OR sale_factory_id IS DISTINCT FROM NEW."factoryId"
       OR sale_status <> 'POSTED'
       OR sale_unit IS DISTINCT FROM NEW."unit"
       OR sale_quantity IS DISTINCT FROM NEW."quantity"
       OR NEW."quantity" > previous_balance
       OR NEW."balanceAfter" <> previous_balance - NEW."quantity" THEN
      RAISE EXCEPTION 'Finished product sale movement is invalid or exceeds lot stock.';
    END IF;
  ELSIF NEW."movementType" = 'RETURN' THEN
    SELECT return_line."quantity", sale_line."quantity",
           sale_line."unit", sale_line."finishedProductLotId",
           invoice."factoryId", return_line."salesInvoiceLineId",
           invoice."status"::TEXT
      INTO return_quantity, sold_quantity, return_unit, return_lot_id,
           return_factory_id, return_invoice_line_id, return_invoice_status
      FROM "SalesReturnLine" return_line
      JOIN "SalesReturn" r ON r."id" = return_line."salesReturnId"
      JOIN "SalesInvoiceLine" sale_line ON sale_line."id" = return_line."salesInvoiceLineId"
      JOIN "SalesInvoice" invoice ON invoice."id" = sale_line."salesInvoiceId"
      WHERE return_line."id" = NEW."salesReturnLineId"
        AND r."salesInvoiceId" = invoice."id"
        AND r."factoryId" = invoice."factoryId";
    return_found := FOUND;
    IF NOT return_found THEN
      RAISE EXCEPTION 'Return stock movement must reference a valid posted sales line.';
    END IF;

    SELECT COALESCE(SUM(line."quantity"), 0) INTO returned_quantity
      FROM "SalesReturnLine" line
      WHERE line."salesInvoiceLineId" = return_invoice_line_id;

    IF source_lot."qualityStatus" <> 'AVAILABLE'
       OR NEW."qualityEventId" IS NOT NULL
       OR NEW."salesInvoiceLineId" IS NOT NULL
       OR NEW."salesReturnLineId" IS NULL
       OR return_lot_id IS DISTINCT FROM NEW."lotId"
       OR return_factory_id IS DISTINCT FROM NEW."factoryId"
       OR return_invoice_status <> 'POSTED'
       OR return_unit IS DISTINCT FROM NEW."unit"
       OR return_quantity IS DISTINCT FROM NEW."quantity"
       OR returned_quantity > sold_quantity
       OR NEW."balanceAfter" <> previous_balance + NEW."quantity" THEN
      RAISE EXCEPTION 'Finished product return movement is invalid or exceeds the sold quantity.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported finished product stock movement type.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
