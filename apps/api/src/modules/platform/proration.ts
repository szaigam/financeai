import { Body, Controller, HttpCode, Inject, Injectable, NotFoundException, Post, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { BillingService } from './billing.js';
import { operatorAudit, today } from './billing-rules.js';
import { CreditNoteService } from './credit-notes.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';
import { lockSubscription, recordSubscriptionChange } from './subscription-events.js';

const ProrationBody = z.object({ tenantId: z.string().uuid(), targetPlanCode: z.string().min(1).max(32) });

/**
 * A plan change inside a paid period. The period and what was paid for it come from the paid invoice that covers
 * today; the arithmetic is the engine's. A positive net is invoiced, a negative net is a credit note on the paid
 * invoice (which can then be refunded). Nothing is assumed when there is no paid invoice: the change is refused.
 */
@Injectable()
export class ProrationService {
  constructor(
    @Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient,
    @Inject(BillingService) private billing: BillingService, @Inject(CreditNoteService) private credits: CreditNoteService,
  ) {}

  private async work(tx: Queryable, tenantId: string, targetPlanCode: string) {
    const on = today();
    const [[tenant], [sub], [target]] = await Promise.all([
      tx.query('SELECT id, name FROM tenants WHERE id = ?', [tenantId]),
      tx.query('SELECT s.plan_code, p.name AS plan_name, p.price, p.currency FROM tenant_subscriptions s JOIN plans p ON p.code = s.plan_code WHERE s.tenant_id = ?', [tenantId]),
      tx.query('SELECT code, name, price, currency FROM plans WHERE code = ? AND is_active = 1', [targetPlanCode]),
    ]);
    if (!tenant) throw new NotFoundException('Organisation not found.');
    if (!sub) throw new UnprocessableEntityException('This organisation has no subscription.');
    if (!target) throw new UnprocessableEntityException('Unknown or inactive target plan.');
    if (target.code === sub.plan_code) throw new UnprocessableEntityException('The organisation is already on this plan.');
    const [invoice] = await tx.query(
      `SELECT * FROM subscription_invoices WHERE tenant_id = ? AND status IN ('PAID','CREDITED') AND period_start <= ? AND period_end >= ?
       ORDER BY issued_at DESC LIMIT 1`, [tenantId, on, on],
    );
    if (!invoice) throw new UnprocessableEntityException('No paid invoice covers today, so there is nothing to prorate. Change the plan from the organisation page.');
    if (invoice.currency !== target.currency) {
      throw new UnprocessableEntityException(`The paid invoice is in ${invoice.currency} and the target plan is priced in ${target.currency}; proration needs one currency.`);
    }
    const [{ open_subtotal: paidSubtotal }] = await tx.query(
      'SELECT CAST(? AS DECIMAL(19,4)) - COALESCE(SUM(subtotal), 0) AS open_subtotal FROM subscription_credit_notes WHERE invoice_id = ?', [invoice.subtotal, invoice.id],
    );
    const [currency] = await tx.query('SELECT minor_units FROM currencies WHERE code = ?', [invoice.currency]);
    const [y, m, d] = String(invoice.period_end).split('-').map(Number);
    const renewsOn = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    const calculation = await this.calc.call('/v1/platform/proration', {
      paid_subtotal: String(paidSubtotal), target_price: String(target.price), period_start: invoice.period_start, renews_on: renewsOn, on, minor_units: currency.minor_units,
    });
    let document: { kind: 'INVOICE' | 'CREDIT_NOTE' | 'NONE'; subtotal: string; tax_amount: string; total: string } = { kind: 'NONE', subtotal: '0', tax_amount: '0', total: '0' };
    const [sign] = await tx.query('SELECT CAST(? AS DECIMAL(19,4)) > 0 AS payable, CAST(? AS DECIMAL(19,4)) > 0 AS credit', [calculation.net_payable, calculation.net_credit]);
    if (Number(sign.payable)) {
      const q = await this.billing.quoteSubtotal(tx, tenantId, calculation.net_payable, invoice.currency);
      document = { kind: 'INVOICE', subtotal: q.subtotal, tax_amount: q.tax_amount, total: q.total };
    } else if (Number(sign.credit)) {
      const q = await this.calc.call('/v1/platform/invoice-total', { subtotal: calculation.net_credit, tax_rate_percent: String(invoice.tax_rate), minor_units: currency.minor_units });
      document = { kind: 'CREDIT_NOTE', subtotal: q.subtotal, tax_amount: q.tax_amount, total: q.total };
    }
    return {
      tenant_id: tenantId, tenant_name: tenant.name, on,
      current_plan: { code: sub.plan_code, name: sub.plan_name, price: String(sub.price), currency: sub.currency },
      target_plan: { code: target.code, name: target.name, price: String(target.price), currency: target.currency },
      paid_invoice: { id: invoice.id, number: invoice.number, period_start: invoice.period_start, period_end: invoice.period_end, subtotal: String(paidSubtotal), tax_rate: String(invoice.tax_rate) },
      calculation: { ...calculation, currency: invoice.currency },
      document,
      upgrade: Number(sign.payable) === 1,
    };
  }

  preview(input: z.infer<typeof ProrationBody>) {
    return this.work(this.db, input.tenantId, input.targetPlanCode);
  }

  async apply(operator: Operator, input: z.infer<typeof ProrationBody>) {
    return this.db.tx(async (tx) => {
      const before = await lockSubscription(tx, input.tenantId);
      if (!before) throw new UnprocessableEntityException('This organisation has no subscription.');
      const p = await this.work(tx, input.tenantId, input.targetPlanCode);
      let issued: { kind: string; id: string; number: string } | null = null;
      if (p.document.kind === 'INVOICE') {
        const quote = await this.billing.quoteSubtotal(tx, input.tenantId, p.calculation.net_payable, p.calculation.currency);
        const invoice = await this.billing.issueInvoice(tx, input.tenantId, p.target_plan.code, quote, p.on, p.paid_invoice.period_end, 'ISSUED');
        issued = { kind: 'INVOICE', id: invoice.id, number: invoice.number };
      } else if (p.document.kind === 'CREDIT_NOTE') {
        const note = await this.credits.issueIn(tx, operator, p.paid_invoice.id, {
          reasonCode: 'DOWNGRADE', note: `Plan change from ${p.current_plan.code} to ${p.target_plan.code}, ${p.calculation.days_remaining} of ${p.calculation.days_in_period} days left`,
          full: false, subtotal: p.calculation.net_credit,
        });
        issued = { kind: 'CREDIT_NOTE', id: note.id, number: note.number };
      }
      await tx.run('UPDATE tenant_subscriptions SET plan_code = ? WHERE tenant_id = ?', [p.target_plan.code, input.tenantId]);
      await recordSubscriptionChange(tx, input.tenantId, before, 'PLAN_CHANGED', 'OPERATOR', `Platform operator ${operator.name}`,
        { prorated: true, net: p.calculation.net, document: issued?.number ?? null });
      const detail = { from: p.current_plan.code, to: p.target_plan.code, net: p.calculation.net, currency: p.calculation.currency, document: issued };
      await operatorAudit(tx, operator, 'billing.proration_applied', 'tenant', input.tenantId, detail);
      await audit(tx, { id: operator.id, tenantId: input.tenantId, name: `Platform operator ${operator.name}` }, 'billing.plan_prorated', 'tenant', input.tenantId, detail);
      return { ...p, issued };
    });
  }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform/billing/proration')
export class ProrationController {
  constructor(@Inject(ProrationService) private s: ProrationService) {}

  @OperatorArea('billing') @Post('preview') @HttpCode(200) preview(@Body() b: unknown) { return this.s.preview(parse(ProrationBody, b)); }
  @OperatorArea('billing') @Post('apply') @HttpCode(200) apply(@Req() r: any, @Body() b: unknown) { return this.s.apply(r.operator, parse(ProrationBody, b)); }
}
