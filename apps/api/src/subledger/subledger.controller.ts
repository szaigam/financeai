import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { parse } from '../http.js';
import { isoDate } from '../ledger/journals.service.js';
import { Paging } from '../ledger/ledger.controllers.js';
import { CreditLimitBody, DocumentBody, DocumentPreview, PartyBody, PartyPatch, PaymentBody, SubledgerService } from './subledger.service.js';

const ListQuery = Paging.extend({ entityId: z.string().min(1), status: z.string().optional() });
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });
const OpenItems = z.object({
  entityId: z.string().min(1), partyId: z.string().min(1), currency: z.string().length(3), excludePaymentId: z.string().optional(),
});
const StatementQuery = z.object({ entityId: z.string().min(1), from: isoDate, to: isoDate });

@Controller('subledger')
export class SubledgerController {
  constructor(@Inject(SubledgerService) private service: SubledgerService) {}

  private code = async (ledger: string) => (await this.service.ledger(ledger)).code as string;

  @Get(':ledger/parties')
  @RequirePermission('ledger.read')
  async parties(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query('entityId') entityId?: string) {
    return this.service.listParties(actor, await this.code(ledger), entityId);
  }

  @Post(':ledger/parties')
  @RequirePermission('subledger.manage')
  async createParty(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Body() body: unknown) {
    return this.service.createParty(actor, await this.code(ledger), parse(PartyBody, body));
  }

  @Patch('parties/:id')
  @RequirePermission('subledger.manage')
  updateParty(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.updateParty(actor, id, parse(PartyPatch, body));
  }

  @Delete('parties/:id')
  @RequirePermission('subledger.manage')
  removeParty(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.removeParty(actor, id);
  }

  @Post('parties/:id/credit-limit')
  @HttpCode(200)
  @RequirePermission('subledger.manage')
  setCreditLimit(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.setCreditLimit(actor, id, parse(CreditLimitBody, body));
  }

  @Get('parties/:id/statement')
  @RequirePermission('ledger.read')
  statement(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) {
    return this.service.statement(actor, id, parse(StatementQuery, query));
  }

  @Post('documents/preview')
  @HttpCode(200)
  @RequirePermission('subledger.manage')
  preview(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.previewDocument(actor, parse(DocumentPreview, body));
  }

  @Post('documents')
  @RequirePermission('subledger.manage')
  createDocument(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createDocument(actor, parse(DocumentBody, body));
  }

  @Get('documents/:id')
  @RequirePermission('ledger.read')
  getDocument(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.getDocument(actor, id);
  }

  @Patch('documents/:id')
  @RequirePermission('subledger.manage')
  updateDocument(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.updateDocument(actor, id, parse(DocumentBody, body));
  }

  @Delete('documents/:id')
  @RequirePermission('subledger.manage')
  deleteDocument(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.deleteDocument(actor, id);
  }

  @Post('documents/:id/submit')
  @HttpCode(200)
  @RequirePermission('subledger.manage')
  submitDocument(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.submitDocument(actor, id);
  }

  @Post('payments/preview')
  @HttpCode(200)
  @RequirePermission('subledger.manage')
  previewPayment(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.previewPayment(actor, parse(PaymentBody, body));
  }

  @Post('payments')
  @RequirePermission('subledger.manage')
  createPayment(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createPayment(actor, parse(PaymentBody, body));
  }

  @Get('payments/:id')
  @RequirePermission('ledger.read')
  getPayment(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.getPayment(actor, id);
  }

  @Patch('payments/:id')
  @RequirePermission('subledger.manage')
  updatePayment(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.updatePayment(actor, id, parse(PaymentBody, body));
  }

  @Delete('payments/:id')
  @RequirePermission('subledger.manage')
  deletePayment(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.deletePayment(actor, id);
  }

  @Post('payments/:id/submit')
  @HttpCode(200)
  @RequirePermission('subledger.manage')
  submitPayment(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.submitPayment(actor, id);
  }

  @Get(':ledger/documents')
  @RequirePermission('ledger.read')
  async documents(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query() query: unknown) {
    return this.service.listDocuments(actor, await this.code(ledger), parse(ListQuery, query));
  }

  @Get(':ledger/payments')
  @RequirePermission('ledger.read')
  async payments(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query() query: unknown) {
    return this.service.listPayments(actor, await this.code(ledger), parse(ListQuery, query));
  }

  @Get(':ledger/open-items')
  @RequirePermission('ledger.read')
  async openItems(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query() query: unknown) {
    return this.service.openItems(actor, await this.code(ledger), parse(OpenItems, query));
  }

  @Get(':ledger/aging')
  @RequirePermission('reports.read')
  async aging(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.service.aging(actor, await this.code(ledger), q.entityId, q.asOf);
  }

  @Get(':ledger/reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Param('ledger') ledger: string, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.service.reconciliation(actor, ledger, q.entityId, q.asOf);
  }
}
