// Shared by the review form and the command-line validation tests.
function money(value, label, optional = false) {
  const text = String(value ?? '').trim();
  if (optional && !text) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) >= 1000000000) {
    throw new Error(`${label} must be a positive amount with up to two decimal places.`);
  }
  return Number(text);
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function receiptPayload(fields, items) {
  if (!fields.storeName.trim()) throw new Error('Enter a store name.');
  if (!validDate(fields.purchaseDate)) throw new Error('Enter a real date as YYYY-MM-DD.');
  const time = fields.purchaseTime.trim();
  if (time && !/^(?:(?:0?[1-9]|1[0-2]):[0-5]\d(?::[0-5]\d)?\s*(?:am|pm)|(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)$/i.test(time)) {
    throw new Error('Enter a time such as 14:30 or 2:30 pm, or leave it blank.');
  }
  if (!items.length) throw new Error('A receipt needs at least one line item.');
  return {
    store_name: fields.storeName.trim(), purchase_date: fields.purchaseDate,
    purchase_time: time || null, location: fields.location.trim() || null,
    total_amount: money(fields.totalAmount, 'Total'),
    discount_total: money(fields.discountTotal, 'Discount', true), currency: 'USD',
    tax_total: String(fields.taxTotal ?? '').trim() ? money(fields.taxTotal, 'Tax') : null,
    items: items.map(item => {
      if (!String(item.standard_name || '').trim()) throw new Error('Every item needs a name.');
      const quantity = Number(item.quantity);
      const packageSize = Number(item.package_size ?? 1);
      if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(packageSize) || packageSize <= 0) {
        throw new Error('Item quantities and package sizes must be positive whole numbers.');
      }
      const weight = item.weight == null || item.weight === '' ? null : Number(item.weight);
      if (weight !== null && (!Number.isFinite(weight) || weight < 0)) throw new Error('Item weight is invalid.');
      return { raw_item_name: item.raw_item_name || item.standard_name,
        standard_name: item.standard_name.trim(), category: item.category || 'Other',
        quantity, package_size: packageSize, weight,
        discount: money(item.discount, 'Item discount', true), price: money(item.price, 'Item price') };
    }),
  };
}

function formatReceiptDate(value) {
  if (!validDate(value || '')) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
module.exports = { money, validDate, receiptPayload, formatReceiptDate };
