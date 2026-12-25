// Promotions ("sales") and price calculation shared by booking, quotes and the service list.
const { col, rows } = require('./firebase');
const { round2, weekday } = require('./util');
const { hasFeature } = require('./tenant');

/** Loads the salon's active promotions (none when its plan doesn't include promotions). */
async function activePromotions(tenant) {
  if (!hasFeature(tenant, 'promotions')) return [];
  return rows(await col(tenant.id, 'promotions').where('active', '==', true).get());
}

/**
 * True when a promotion applies to a service on a date. Code-only promotions need the matching code.
 * Rules: date inside [starts_on, ends_on], weekday allowed, service in service_ids (empty = all services).
 */
function applies(p, serviceId, date, code) {
  if (p.starts_on && date < p.starts_on) return false;
  if (p.ends_on && date > p.ends_on) return false;
  if (p.weekdays?.length && !p.weekdays.includes(weekday(date))) return false;
  if (p.service_ids?.length && !p.service_ids.includes(serviceId)) return false;
  if (p.code && String(p.code).toUpperCase() !== String(code || '').trim().toUpperCase()) return false;
  return true;
}

/** Discount amount a promotion gives on a price ("percent" or "fixed"), never above the price. */
const discountOf = (p, price) => Math.min(price, round2(p.type === 'percent' ? (price * Number(p.value)) / 100 : Number(p.value)));

/**
 * Best price for a service on a date: picks the promotion with the largest discount.
 * Returns { list_price, discount, price, promotion_id, promotion_name }.
 */
function quote(service, promotions, date, code) {
  const list = Number(service.price) || 0;
  let best = null;
  for (const p of promotions) {
    if (!applies(p, service.id, date, code)) continue;
    const d = discountOf(p, list);
    if (!best || d > best.d) best = { p, d };
  }
  return {
    list_price: list,
    discount: best ? best.d : 0,
    price: round2(list - (best ? best.d : 0)),
    promotion_id: best?.p.id || '',
    promotion_name: best?.p.name || '',
  };
}

module.exports = { activePromotions, applies, quote, discountOf };
