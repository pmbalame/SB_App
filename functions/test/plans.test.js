// Plan catalog merging (no emulator needed): configs saved by older versions keep their edits
// and gain features added later according to the default plans.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mergePlan, DEFAULT_PLANS } = require('../src/tenant');
const { extendDate } = require('../src/billing');

test('legacy saved plans keep prices/edits and gain new features by default', () => {
  const pro = mergePlan('professional', { name: 'Pro', annual_fee: 1000, features: ['logo', 'theme', 'reports'], limits: { professionals: 5, staff: 5 } });
  assert.equal(pro.name, 'Pro');
  assert.equal(pro.prices.annual, 1000);
  assert.equal(pro.prices.weekly, DEFAULT_PLANS.professional.prices.weekly);
  assert.ok(pro.features.includes('api') && pro.features.includes('no_ads'));
  assert.ok(!pro.features.includes('promotions')); // removed by the super admin: stays removed
  const basic = mergePlan('basic', { features: ['logo'] });
  assert.deepEqual(basic.features.sort(), ['logo', 'no_ads']);
  // Once a config records known_features, a removed new feature stays removed
  const later = mergePlan('professional', { features: ['logo'] }, Object.keys(require('../src/tenant').FEATURES));
  assert.deepEqual(later.features, ['logo']);
  assert.equal(mergePlan('free').billing, 'free');
});

test('subscription periods extend the paid date', () => {
  assert.equal(extendDate('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(extendDate('2026-12-28', 'weekly'), '2027-01-04');
  assert.equal(extendDate('2028-02-29', 'annual'), '2029-02-28');
});
