import { randomUUID } from 'node:crypto';

const canonicalNumeric = (v) =>
  v == null ? '' : String(v).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');

export async function upsertBill(c, { ownerId, invoiceId, bill, existingBill = null }) {
  const billId = existingBill ? existingBill.id : randomUUID();
  const version = existingBill ? Number(existingBill.data_version) + 1 : 1;
  const payload = {
    sellerName: bill.sellerName || '',
    sellerTaxCode: bill.sellerTaxCode || '',
    currency: 'VND',
    totalAmount: bill.totalAmount,
    source: bill.source,
    sourceFileName: bill.sourceFileName || null,
    items: bill.items,
  };

  if (existingBill) {
    await c.query(
      `UPDATE purchase_bills
       SET data=$2, data_version=$3, seller_name=$4, seller_tax_code=$5, total_amount=$6, source=$7, source_file_name=$8, updated_at=now()
       WHERE id=$1`,
      [
        billId,
        payload,
        version,
        bill.sellerName || null,
        bill.sellerTaxCode || null,
        bill.totalAmount,
        bill.source,
        bill.sourceFileName || null,
      ],
    );
    await c.query('DELETE FROM purchase_bill_items WHERE bill_id=$1', [billId]);
  } else {
    await c.query(
      `INSERT INTO purchase_bills(id, owner_id, invoice_id, data, data_version, seller_name, seller_tax_code, total_amount, source, source_file_name)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        billId,
        ownerId,
        invoiceId,
        payload,
        version,
        bill.sellerName || null,
        bill.sellerTaxCode || null,
        bill.totalAmount,
        bill.source,
        bill.sourceFileName || null,
      ],
    );
  }

  for (const [idx, it] of bill.items.entries()) {
    await c.query(
      `INSERT INTO purchase_bill_items(id, bill_id, position, description, quantity, unit_price, line_total, excel_amount)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        randomUUID(),
        billId,
        idx + 1,
        it.description,
        it.quantity,
        it.unitPrice,
        it.lineTotal,
        it.excelAmount || null,
      ],
    );
  }

  return { id: billId, version };
}

export async function getBillByInvoice(c, invoiceId, ownerId = null, lock = false) {
  const params = [invoiceId];
  let where = 'invoice_id=$1';
  if (ownerId) {
    params.push(ownerId);
    where += ' AND owner_id=$2';
  }
  const bill = (
    await c.query(
      `SELECT * FROM purchase_bills WHERE ${where} ${lock ? 'FOR UPDATE' : ''}`,
      params,
    )
  ).rows[0];
  if (!bill) return null;

  const items = (
    await c.query('SELECT * FROM purchase_bill_items WHERE bill_id=$1 ORDER BY position ASC', [
      bill.id,
    ])
  ).rows.map((it) => ({
    id: it.id,
    position: it.position,
    description: it.description,
    quantity: canonicalNumeric(it.quantity),
    unitPrice: canonicalNumeric(it.unit_price),
    lineTotal: canonicalNumeric(it.line_total),
    excelAmount: it.excel_amount != null ? canonicalNumeric(it.excel_amount) : '',
  }));

  return {
    ...bill,
    sellerName: bill.seller_name || '',
    sellerTaxCode: bill.seller_tax_code || '',
    totalAmount: bill.total_amount != null ? canonicalNumeric(bill.total_amount) : '0',
    dataVersion: bill.data_version,
    sourceFileName: bill.source_file_name || null,
    items,
  };
}

export async function insertReconciliation(c, { invoiceId, billId, userId, result, trigger = 'auto' }) {
  const id = randomUUID();
  const row = (
    await c.query(
      `INSERT INTO bill_reconciliations(
         id, invoice_id, bill_id, user_id, bill_version, invoice_version, status, matched_by,
         reason_code, summary, bill_total, invoice_total, difference_amount, difference_direction,
         bill_snapshot, invoice_snapshot, trigger
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        id,
        invoiceId,
        billId,
        userId,
        result.billVersion,
        result.invoiceVersion,
        result.status,
        result.matchedBy,
        result.reasonCode,
        result.summary,
        result.billTotal,
        result.invoiceTotal,
        result.differenceAmount,
        result.differenceDirection,
        result.billSnapshot,
        result.invoiceSnapshot,
        trigger,
      ],
    )
  ).rows[0];
  return formatReconciliationRow(row);
}

function formatReconciliationRow(r) {
  if (!r) return r;
  return {
    ...r,
    bill_total: r.bill_total != null ? canonicalNumeric(r.bill_total) : null,
    invoice_total: r.invoice_total != null ? canonicalNumeric(r.invoice_total) : null,
    difference_amount: r.difference_amount != null ? canonicalNumeric(r.difference_amount) : null,
  };
}

export async function listReconciliations(c, invoiceId) {
  return (
    await c.query(
      'SELECT * FROM bill_reconciliations WHERE invoice_id=$1 ORDER BY created_at DESC',
      [invoiceId],
    )
  ).rows.map(formatReconciliationRow);
}

export async function latestReconciliationsForInvoices(c, invoiceIds) {
  if (!invoiceIds.length) return { billsByInvoice: new Map(), latestByInvoice: new Map() };

  const [billsRes, recsRes] = await Promise.all([
    c.query('SELECT * FROM purchase_bills WHERE invoice_id = ANY($1::uuid[])', [invoiceIds]),
    c.query(
      `SELECT DISTINCT ON (invoice_id) *
       FROM bill_reconciliations
       WHERE invoice_id = ANY($1::uuid[])
       ORDER BY invoice_id, created_at DESC`,
      [invoiceIds],
    ),
  ]);

  const billsByInvoice = new Map(billsRes.rows.map((b) => [b.invoice_id, b]));
  const latestByInvoice = new Map(recsRes.rows.map((r) => [r.invoice_id, r]));
  return { billsByInvoice, latestByInvoice };
}

export async function deleteBillByInvoice(c, invoiceId, ownerId) {
  const { rowCount } = await c.query(
    'DELETE FROM purchase_bills WHERE invoice_id=$1 AND owner_id=$2',
    [invoiceId, ownerId],
  );
  return rowCount > 0;
}
