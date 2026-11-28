import { fail } from '../lib/errors.js';
import { parseExcelBill } from '../services/excel-bill.service.js';
import * as invoiceService from '../services/invoice.service.js';

export async function importExcel(req, res) {
  if (!req.file) fail('Vui lòng chọn tệp Excel (.xlsx).', 'FILE_REQUIRED');
  const result = parseExcelBill(req.file.buffer, req.file.originalname);
  res.json(result);
}

export async function saveBill(req, res) {
  res.json(await invoiceService.saveBill(req.params.id, req.user.id, req.body));
}

export async function rerunReconciliation(req, res) {
  res
    .status(201)
    .json(await invoiceService.rerunBillReconciliation(req.params.id, req.user.id, req.body));
}
