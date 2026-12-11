const test = require('node:test');
const assert = require('node:assert/strict');

const { safeErrorMessage, isValidRasterImageDataUrl, isNonNegativeNumber, toFiniteNumber } = require('../src/utils/securityHelpers');

test('user-facing 4xx messages pass through', () => {
  const err = Object.assign(new Error('الكمية غير صالحة'), { status: 400 });
  assert.equal(safeErrorMessage(err), 'الكمية غير صالحة');
  const conflict = Object.assign(new Error('تمت التسوية بالفعل'), { statusCode: 409 });
  assert.equal(safeErrorMessage(conflict), 'تمت التسوية بالفعل');
});

test('database and unexpected errors are replaced by the fallback', () => {
  assert.equal(
    safeErrorMessage(new Error('SQLITE_ERROR: no such column: foo.bar'), 'خطأ عام'),
    'خطأ عام'
  );
  assert.equal(
    safeErrorMessage(Object.assign(new Error('UNIQUE constraint failed: users.username'), { status: 500 }), 'خطأ عام'),
    'خطأ عام'
  );
  assert.equal(safeErrorMessage(null, 'خطأ عام'), 'خطأ عام');
});

test('raster image validation only accepts bounded raster data URIs', () => {
  assert.equal(isValidRasterImageDataUrl('data:image/png;base64,AAAA'), true);
  assert.equal(isValidRasterImageDataUrl('data:image/svg+xml;base64,AAAA'), false);
  assert.equal(isValidRasterImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isValidRasterImageDataUrl(''), true);
  assert.equal(isValidRasterImageDataUrl('', { allowEmpty: false }), false);
});

test('numeric helpers reject junk', () => {
  assert.equal(isNonNegativeNumber('12.5'), true);
  assert.equal(isNonNegativeNumber('-1'), false);
  assert.equal(isNonNegativeNumber('abc'), false);
  assert.equal(toFiniteNumber('7', 0), 7);
  assert.equal(toFiniteNumber(undefined, 5), 5);
});
