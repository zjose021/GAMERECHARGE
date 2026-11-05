const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CATALOG_SECTIONS,
  maskReviewAuthor,
  getAuthorInitial,
  clampStarRating,
  formatRelativeDaysLabel,
  calculateRealReviewStats,
} = require('./reviewFormatter');

test('clampStarRating enforces minimum 1 star and maximum 5 stars', () => {
  assert.equal(clampStarRating(5), 5);
  assert.equal(clampStarRating(1), 1);
  assert.equal(clampStarRating(0), 1);
  assert.equal(clampStarRating(-3), 1);
  assert.equal(clampStarRating(9), 5);
  assert.equal(clampStarRating('3'), 3);
});

test('maskReviewAuthor formats first 3 chars + **** like reference screenshot', () => {
  assert.equal(maskReviewAuthor('Carlos'), 'Car****');
  assert.equal(maskReviewAuthor('100legit'), '100****');
  assert.equal(maskReviewAuthor('eve'), 'eve****');
  assert.equal(getAuthorInitial('Carlos'), 'C');
});

test('formatRelativeDaysLabel returns HACE X D for past dates', () => {
  const now = new Date('2026-11-05T12:00:00.000Z').getTime();
  const fourteenDaysAgo = new Date('2026-10-22T12:00:00.000Z').toISOString();
  assert.equal(formatRelativeDaysLabel(fourteenDaysAgo, now), 'HACE 14 D');
});

test('calculateRealReviewStats computes real average and star breakdown without fake data', () => {
  const emptyStats = calculateRealReviewStats([]);
  assert.equal(emptyStats.totalCount, 0);
  assert.equal(emptyStats.averageDisplay, '0.0');

  const realStats = calculateRealReviewStats([
    { rating: 5 },
    { rating: 4 },
    { rating: 1 },
  ]);
  assert.equal(realStats.totalCount, 3);
  assert.equal(realStats.countsByStar[5], 1);
  assert.equal(realStats.countsByStar[4], 1);
  assert.equal(realStats.countsByStar[1], 1);
  assert.equal(realStats.averageDisplay, '3.3');
});

test('CATALOG_SECTIONS defines all 6 dedicated catalog pages', () => {
  assert.deepEqual(Object.keys(CATALOG_SECTIONS), [
    'juegos',
    'streaming',
    'giftcards',
    'recargas-cuenta',
    'software',
    'paginas-web',
  ]);
});
