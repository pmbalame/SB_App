// Platform billing shared by the platform routes, the salon "Plano e faturação" page and the jobs:
// invoices (setup / weekly / monthly / annual / credits), payments and prepaid booking credits.
const { db, withId, FieldValue } = require('./firebase');
const { getPlatform, invalidateTenant, PERIODS, PLAN_KEYS } = require('./tenant');
const { HttpError, check, round2, today, isDate, addDays } = require('./util');
const { notifyStaff } = require('./notify');

const KINDS = ['setup', 'credits', ...Object.keys(PERIODS)];

/** Adds one period to a date: weekly = +7 days, monthly = +1 month, annual = +1 year (day clamped to month end). */
function extendDate(from, period) {
  const p = PERIODS[period];
  if (p.days) return addDays(from, p.days);
  const [y, m, d] = from.split('-').map(Number);
  const total = y * 12 + (m - 1) + p.months;
  const ny = Math.floor(total / 12); const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Default text of an invoice line. */
function describe(kind, plan, credits) {
  if (kind === 'setup') return `Implementação — plano ${plan.name}`;
  if (kind === 'credits') return `${credits} marcações pré-pagas — plano ${plan.name}`;
  return `Assinatura ${PERIODS[kind].label.toLowerCase()} — plano ${plan.name}`;
}

/**
 * Issues an invoice for a salon. `kind` is setup | weekly | monthly | annual | credits.
 * For credits pass `credits` (a pack size from the plan, or any amount with an explicit `amount`).
 * The amount defaults to the plan price and can be overridden (discounts, symbolic prices).
 * Notifies the salon admins. Returns the invoice.
 */
async function createInvoice({ tenantId, plan: planKey, kind, credits, amount, due_date: due, description, auto = false }) {
  const platform = await getPlatform({ fresh: true });
  const t = withId(await db.collection('tenants').doc(String(tenantId || '')).get());
  check(t, 'Salão não encontrado.', 404);
  planKey = PLAN_KEYS.includes(planKey) ? planKey : (t.plan === 'pro' ? 'professional' : t.plan);
  check(PLAN_KEYS.includes(planKey), 'Escolha o plano a faturar.');
  check(KINDS.includes(kind), 'Tipo de fatura inválido.');
  const plan = platform.plans[planKey];
  let n = 0;
  let price;
  if (kind === 'credits') {
    check(plan.billing === 'prepaid', 'Este plano não usa créditos.');
    n = parseInt(credits, 10) || 0;
    check(n > 0, 'Indique quantas marcações.');
    price = plan.credit_packs.find((p) => p.credits === n)?.price;
    check(price !== undefined || (amount !== undefined && amount !== ''), 'Escolha um pacote ou indique o valor.');
  } else price = kind === 'setup' ? plan.setup_fee : plan.prices[kind];
  const total = round2(amount !== undefined && amount !== null && amount !== '' ? Number(amount) : price);
  check(total >= 0 && Number.isFinite(total), 'Valor inválido.');
  check(kind === 'setup' || kind === 'credits' || total > 0 || amount !== undefined, `O plano ${plan.name} não tem preço ${PERIODS[kind]?.label.toLowerCase() || ''}.`);
  const year = String(today()).slice(0, 4);
  const inv = await db.runTransaction(async (tx) => {
    // Sequential numbering per year (counter document keeps numbers unique under concurrency).
    const cref = db.collection('platform').doc(`invoice_seq_${year}`);
    const c = await tx.get(cref);
    const seq = (c.exists ? c.data().n : (await tx.get(db.collection('invoices').where('year', '==', year))).size) + 1;
    tx.set(cref, { n: seq });
    const ref = db.collection('invoices').doc();
    const data = {
      number: `${year}-${String(seq).padStart(4, '0')}`, year,
      tenant_id: t.id, tenant_name: t.settings?.salon_name || t.name, plan: planKey, plan_name: plan.name, kind, credits: n,
      description: description || describe(kind, plan, n), amount: total, currency: platform.billing_currency, status: 'open', auto,
      due_date: isDate(due) ? due : today(), created_at: new Date().toISOString(),
    };
    tx.set(ref, data);
    return { id: ref.id, ...data };
  });
  await notifyStaff(t.id, {
    title: auto ? 'Carregamento automático: nova fatura' : 'Nova fatura da plataforma',
    body: `${inv.description} · ${inv.amount} ${inv.currency}. Veja os dados de pagamento em "Plano e faturação".`,
    type: 'billing', link: '/gestao/plano',
  }, ['admin']);
  return inv;
}

/**
 * Records a payment and applies it to the salon: switches to the invoice's plan; a period invoice
 * extends paid_until (from today or from the current end, whichever is later); credits are added
 * to the balance; setup marks setup_paid.
 */
async function payInvoice(id, { method = '', ref: payRef = '' } = {}) {
  const ref = db.collection('invoices').doc(id);
  await db.runTransaction(async (tx) => {
    const inv = withId(await tx.get(ref));
    check(inv, 'Fatura não encontrada.', 404);
    check(inv.status === 'open', 'Esta fatura não está em aberto.');
    const tref = db.collection('tenants').doc(inv.tenant_id);
    const t = (await tx.get(tref)).data();
    const upd = { plan: inv.plan, upgrade_request: null };
    if (PERIODS[inv.kind]) {
      const d = today(t.settings?.timezone);
      upd.paid_until = extendDate(t.paid_until && t.paid_until > d ? t.paid_until : d, inv.kind);
      upd.billing_period = inv.kind;
    } else if (inv.kind === 'credits') {
      upd['credits.balance'] = FieldValue.increment(inv.credits);
      upd['credits.low_alerted'] = false;
    } else upd.setup_paid = true;
    tx.update(tref, upd);
    tx.update(ref, { status: 'paid', paid_at: new Date().toISOString(), payment_method: String(method), payment_ref: String(payRef) });
  });
  const inv = withId(await ref.get());
  invalidateTenant(inv.tenant_id);
  await notifyStaff(inv.tenant_id, {
    title: inv.kind === 'credits' ? `Carregamento recebido ✓ +${inv.credits} marcações` : `Pagamento recebido ✓ Plano ${inv.plan_name} ativo`,
    body: `Fatura ${inv.number}. Obrigado!`, type: 'billing', link: '/gestao/plano',
  }, ['admin']);
  return inv;
}

/**
 * Inside a booking transaction: for prepaid salons, uses one credit. Bookings stop (HTTP 402) once
 * the balance is `credit_grace` below zero. Must run before the transaction's writes are queued...
 * so it returns a function that queues the write.
 */
async function reserveCredit(tx, tenant) {
  if (tenant.plan.billing !== 'prepaid') return () => {};
  const platform = await getPlatform();
  const tref = db.collection('tenants').doc(tenant.id);
  const balance = Number((await tx.get(tref)).data()?.credits?.balance) || 0;
  if (balance <= -(platform.credit_grace || 0)) {
    throw new HttpError(402, 'As marcações pré-pagas esgotaram. O salão precisa de carregar mais marcações.');
  }
  return () => tx.update(tref, { 'credits.balance': FieldValue.increment(-1) });
}

/**
 * After a credit was used: when the balance reaches the low mark, alerts the admins once and,
 * if automatic top-up is on, issues the top-up invoice (only if none is open yet).
 */
async function afterCreditUsed(tenantId) {
  const platform = await getPlatform();
  const tref = db.collection('tenants').doc(tenantId);
  const t = (await tref.get()).data();
  const c = t.credits || {};
  if ((c.balance ?? 0) > (platform.credit_low || 0) || c.low_alerted) return;
  await tref.update({ 'credits.low_alerted': true });
  invalidateTenant(tenantId);
  if (c.auto_topup) {
    const open = (await db.collection('invoices').where('tenant_id', '==', tenantId).get()).docs
      .some((d) => d.data().status === 'open' && d.data().kind === 'credits');
    if (!open) {
      await createInvoice({ tenantId, plan: 'prepaid', kind: 'credits', credits: c.auto_topup, auto: true });
      return;
    }
  }
  await notifyStaff(tenantId, {
    title: c.balance <= 0 ? '⚠ As marcações pré-pagas esgotaram' : `Restam ${c.balance} marcações pré-pagas`,
    body: 'Carregue mais marcações em "Plano e faturação" para não interromper as marcações.', type: 'billing', link: '/gestao/plano',
  }, ['admin']);
}

module.exports = { KINDS, extendDate, createInvoice, payInvoice, reserveCredit, afterCreditUsed };
