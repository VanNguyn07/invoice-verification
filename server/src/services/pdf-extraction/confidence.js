import Decimal from 'decimal.js';

const CRITICAL_KEYS = ['sellerTaxCode', 'sellerName', 'symbol', 'number', 'date', 'total'];

/**
 * Evaluates extracted PDF data quality and decides whether targeted OCR fallback is warranted.
 */
export function evaluateExtractionConfidence(data, pageMethods = []) {
  const missingCritical = CRITICAL_KEYS.filter((k) => !data?.[k]);
  const missingItemsDespiteTotal =
    Boolean(data?.total) &&
    (() => {
      try {
        return new Decimal(data.total).gt(0) && !(data.items || []).length;
      } catch {
        return false;
      }
    })();

  let itemSubtotalMismatch = false;
  if (data?.items?.length && (data.subtotal || data.total)) {
    try {
      const sumItems = data.items.reduce((acc, it) => {
        if (!it.amount) return acc;
        return acc.plus(new Decimal(it.amount));
      }, new Decimal(0));
      const target = new Decimal(data.subtotal || data.total);
      if (target.gt(0) && sumItems.gt(0) && sumItems.minus(target).abs().gt(target.times(0.15).plus(100))) {
        itemSubtotalMismatch = true;
      }
    } catch {
      itemSubtotalMismatch = false;
    }
  }

  const shouldFallbackOcr =
    pageMethods.includes('pdf_text') &&
    (!data?.total ||
      missingCritical.length >= 2 ||
      (!data?.sellerTaxCode && !data?.symbol) ||
      missingItemsDespiteTotal);

  return {
    missingCritical,
    missingItemsDespiteTotal,
    itemSubtotalMismatch,
    shouldFallbackOcr,
  };
}
