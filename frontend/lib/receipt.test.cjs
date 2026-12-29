const { test } = require('node:test');
const assert = require('node:assert/strict');
const { money, validDate, receiptPayload, formatReceiptDate } = require('./receipt');

test('reject malformed, nonfinite and negative amounts instead of silently using zero', () => {
  for (const value of ['', 'abc', '12abc', '-1', 'Infinity', '1.234']) {
    assert.throws(() => money(value, 'Total'));
  }
  assert.equal(money('0', 'Total'), 0);
  assert.equal(money('', 'Discount', true), 0);
});
test('validate actual calendar dates', () => {
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2026-2-2'), false);
});
test('date-only receipts preserve the calendar day in western time zones', () => {
  process.env.TZ = 'America/New_York';
  assert.equal(formatReceiptDate('2026-10-22'), 'Oct 22');
});
const fields = { storeName: ' Shop ', purchaseDate: '2026-10-22', purchaseTime: '',
  location: '', totalAmount: '0', discountTotal: '', taxTotal: '' };
const item = { standard_name: 'Apple', quantity: '1', price: '0' };
test('zero-value receipts are valid; item defaults and currency are explicit', () => {
  const payload = receiptPayload(fields, [item]);
  assert.equal(payload.store_name, 'Shop');
  assert.equal(payload.total_amount, 0);
  assert.equal(payload.currency, 'USD');
  assert.equal(payload.tax_total, null);
  assert.equal(payload.items[0].quantity, 1);
});
test('reject missing items, invalid quantities, names and time', () => {
  assert.throws(() => receiptPayload(fields, []));
  for (const quantity of ['0', '-1', '1.5', 'abc']) {
    assert.throws(() => receiptPayload(fields, [{ ...item, quantity }]));
  }
  assert.throws(() => receiptPayload({ ...fields, purchaseTime: '25:90' }, [item]));
  assert.throws(() => receiptPayload(fields, [{ ...item, standard_name: ' ' }]));
});
