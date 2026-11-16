import { Delete,
  Body, ConflictException, Controller, Get, Inject, Injectable, NotFoundException, Param, Patch, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { parse, removeRecord } from '../http.js';
import { audit, controlAccount, loadEntity, nextSequence } from '../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../ledger/journals.service.js';
import { Paging } from '../ledger/ledger.controllers.js';
import { uncoveredBalances } from '../ledger/balances.js';

const ItemBody = z.object({
  sku: z.string().min(1).max(48),
  name: z.string().min(1).max(160),
  unit: z.string().min(1).max(16).default('each'),
  itemType: z.string().min(1),
  costingMethod: z.string().min(1),
  inventoryAccountId: z.string().min(1),
  cogsAccountId: z.string().min(1),
});
const NrvBody = z.object({ entityId: z.string().min(1), netRealisableValue: amount.nullable().or(z.literal('').transform(() => null)) });
const ItemPatch = z.object({
  name: z.string().min(1).max(160).optional(),
  isActive: z.boolean().optional(),
});
const WarehouseBody = z.object({ entityId: z.string().min(1), code: z.string().min(1).max(32), name: z.string().min(1).max(160) });
const StockBody = z.object({
  entityId: z.string().min(1),
  typeCode: z.string().min(1),
  documentDate: isoDate,
  reference: z.string().max(64).optional().nullable(),
  narration: z.string().min(1).max(500),
  offsetAccountId: z.string().optional().nullable(),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    warehouseId: z.string().min(1),
    toWarehouseId: z.string().optional().nullable(),
    quantity: amount.default('0'),
    unitCost: amount.optional().nullable(),
    value: amount.optional().nullable(),
  })).min(1).max(200),
});
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });

type StockInput = z.infer<typeof StockBody>;

interface PlannedLine { itemId: string; warehouseId: string; toWarehouseId?: string | null; quantity: string; unitCost: string | null; value: string; consumption: any[] | null }

@Injectable()
export class InventoryService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  listItems(actor: Actor) {
    return this.db.query(
      `SELECT i.id, i.sku, i.name, i.unit, i.item_type, i.costing_method, i.is_active, i.inventory_account_id, i.cogs_account_id,
         t.label AS type_label, m.label AS method_label
       FROM items i JOIN item_types t ON t.code = i.item_type JOIN costing_methods m ON m.code = i.costing_method
       WHERE i.tenant_id = ? ORDER BY i.sku`,
      [actor.tenantId],
    );
  }

  async createItem(actor: Actor, input: z.infer<typeof ItemBody>) {
    const [taken] = await this.db.query('SELECT id FROM items WHERE tenant_id = ? AND sku = ?', [actor.tenantId, input.sku]);
    if (taken) throw new ConflictException(`${input.sku} already exists.`);
    const [known] = await this.db.query(
      'SELECT 1 AS ok FROM item_types t JOIN costing_methods m ON m.code = ? WHERE t.code = ?', [input.costingMethod, input.itemType],
    );
    if (!known) throw new UnprocessableEntityException('Unknown item type or costing method.');
    const ids = [...new Set([input.inventoryAccountId, input.cogsAccountId])];
    const found = await this.db.query(`SELECT id FROM accounts WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [actor.tenantId, ...ids]);
    if (found.length !== ids.length) throw new UnprocessableEntityException('One or more accounts are not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO items (id, tenant_id, sku, name, unit, item_type, costing_method, inventory_account_id, cogs_account_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.sku, input.name, input.unit, input.itemType, input.costingMethod, input.inventoryAccountId, input.cogsAccountId, timestamp()],
      );
      await audit(tx, actor, 'item.created', 'item', id, input);
    });
    return { id };
  }

  removeItem(actor: Actor, id: string) {
    return removeRecord(this.db, actor, { table: 'items', id, label: 'Item', subject: 'item', before: ['DELETE FROM item_entity_values WHERE item_id = ?'] });
  }

  async updateItem(actor: Actor, id: string, input: z.infer<typeof ItemPatch>) {
    const [item] = await this.db.query('SELECT * FROM items WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!item) throw new NotFoundException('Item not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE items SET name = ?, is_active = ? WHERE id = ?', [input.name ?? item.name, input.isActive ?? Boolean(item.is_active), id]);
      await audit(tx, actor, 'item.updated', 'item', id, input);
    });
    return { ok: true };
  }

  /** Items are shared across entities, so net realisable value is held per entity, in its functional currency. */
  async setNrv(actor: Actor, id: string, input: z.infer<typeof NrvBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [item] = await this.db.query('SELECT id FROM items WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!item) throw new NotFoundException('Item not found.');
    await this.db.tx(async (tx) => {
      if (input.netRealisableValue === null) {
        await tx.run('DELETE FROM item_entity_values WHERE item_id = ? AND entity_id = ?', [id, input.entityId]);
      } else {
        await tx.run(
          'INSERT INTO item_entity_values (item_id, entity_id, net_realisable_value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE net_realisable_value = VALUES(net_realisable_value)',
          [id, input.entityId, input.netRealisableValue],
        );
      }
      await audit(tx, actor, 'item.nrv_set', 'item', id, input);
    });
    return { ok: true };
  }

  async listWarehouses(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query('SELECT id, code, name, is_active FROM warehouses WHERE entity_id = ? ORDER BY code', [entityId]);
  }

  async createWarehouse(actor: Actor, input: z.infer<typeof WarehouseBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query('SELECT id FROM warehouses WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO warehouses (id, tenant_id, entity_id, code, name, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, actor.tenantId, input.entityId, input.code, input.name, timestamp()]);
      await audit(tx, actor, 'warehouse.created', 'warehouse', id, input);
    });
    return { id };
  }

  private async loadItem(actor: Actor, id: string, entity: any) {
    const [item] = await this.db.query('SELECT * FROM items WHERE id = ? AND tenant_id = ? AND is_active = 1', [id, actor.tenantId]);
    if (!item) throw new UnprocessableEntityException('This item is not available.');
    const allowed = await this.db.query('SELECT standard_code FROM costing_method_standards WHERE method_code = ?', [item.costing_method]);
    if (allowed.length && !allowed.some((a) => a.standard_code === entity.standard_code)) {
      throw new UnprocessableEntityException(`${item.costing_method} costing is not permitted under ${entity.accounting_standard}.`);
    }
    return item;
  }

  private async assertWarehouse(entityId: string, id: string) {
    const [row] = await this.db.query('SELECT id FROM warehouses WHERE id = ? AND entity_id = ? AND is_active = 1', [id, entityId]);
    if (!row) throw new UnprocessableEntityException('This warehouse is not available.');
  }

  private layers(itemId: string, warehouseId: string) {
    return this.db.query(
      `SELECT id, received_on, qty_remaining AS quantity, value_remaining AS value FROM cost_layers
       WHERE item_id = ? AND warehouse_id = ? AND (qty_remaining > 0 OR value_remaining > 0) ORDER BY received_on, created_at`,
      [itemId, warehouseId],
    );
  }

  /** Costing is perpetual: one pending document per item and no backdating, so layers are always consumed in date order. */
  private async assertSequence(itemId: string, warehouseId: string, date: string) {
    const scope = `FROM stock_lines l JOIN stock_documents d ON d.id = l.stock_document_id
      WHERE l.item_id = ? AND (l.warehouse_id = ? OR l.to_warehouse_id = ?)`;
    const [pending] = await this.db.query(`SELECT d.id ${scope} AND d.status = 'SUBMITTED' LIMIT 1`, [itemId, warehouseId, warehouseId]);
    if (pending) throw new ConflictException('Another stock movement for this item is awaiting approval.');
    const [latest] = await this.db.query(`SELECT MAX(d.document_date) AS last_date ${scope} AND d.status = 'POSTED'`, [itemId, warehouseId, warehouseId]);
    if (latest.last_date && date < latest.last_date) throw new UnprocessableEntityException(`Stock for this item is already recorded up to ${latest.last_date}.`);
  }

  private async issueLine(entity: any, item: any, warehouseId: string, quantity: string) {
    const result = await this.calc.call('/v1/inventory/issue', {
      method: item.costing_method, quantity, functional_minor_units: entity.minor_units, layers: await this.layers(item.id, warehouseId),
    });
    if (!result.valid) throw new UnprocessableEntityException(`${item.sku}: ${result.error}`);
    return result;
  }

  private async plan(actor: Actor, entity: any, type: any, input: StockInput): Promise<PlannedLine[]> {
    const seen = new Set<string>();
    const planned: PlannedLine[] = [];
    for (const line of input.lines) {
      const key = `${line.itemId}|${line.warehouseId}`;
      if (seen.has(key)) throw new UnprocessableEntityException('Each item can appear once per warehouse on a document.');
      seen.add(key);
      const item = await this.loadItem(actor, line.itemId, entity);
      await this.assertWarehouse(entity.id, line.warehouseId);
      await this.assertSequence(item.id, line.warehouseId, input.documentDate);
      if (type.flow === 'IN') {
        if (!line.unitCost) throw new UnprocessableEntityException(`${item.sku}: enter a unit cost.`);
        const { values } = await this.calc.call('/v1/inventory/receipt', {
          functional_minor_units: entity.minor_units, lines: [{ quantity: line.quantity, unit_cost: line.unitCost }],
        });
        planned.push({ itemId: item.id, warehouseId: line.warehouseId, quantity: line.quantity, unitCost: line.unitCost, value: values[0], consumption: null });
      } else if (type.flow === 'OUT' || type.flow === 'MOVE') {
        if (type.flow === 'MOVE') {
          if (!line.toWarehouseId || line.toWarehouseId === line.warehouseId) throw new UnprocessableEntityException('Choose a different destination warehouse.');
          await this.assertWarehouse(entity.id, line.toWarehouseId);
          await this.assertSequence(item.id, line.toWarehouseId, input.documentDate);
        }
        const result = await this.issueLine(entity, item, line.warehouseId, line.quantity);
        planned.push({
          itemId: item.id, warehouseId: line.warehouseId, toWarehouseId: line.toWarehouseId, quantity: line.quantity, unitCost: null,
          value: result.value, consumption: result.consumption,
        });
      } else {
        const result = await this.calc.call('/v1/inventory/write-down', {
          amount: line.value ?? '0', functional_minor_units: entity.minor_units, layers: await this.layers(item.id, line.warehouseId),
        });
        if (!result.valid) throw new UnprocessableEntityException(`${item.sku}: ${result.error}`);
        planned.push({ itemId: item.id, warehouseId: line.warehouseId, quantity: '0', unitCost: null, value: line.value!, consumption: result.consumption });
      }
    }
    return planned;
  }

  private async insertDocument(tx: Queryable, actor: Actor, input: {
    entityId: string; typeCode: string; documentDate: string; reference?: string | null; narration: string; offsetAccountId?: string | null;
    status: string; journalId: string | null; sourceDocumentId: string | null;
  }, planned: PlannedLine[], total: string) {
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO stock_documents (id, tenant_id, entity_id, type_code, document_date, reference, narration, offset_account_id, status, journal_id,
         source_document_id, total_value, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.tenantId, input.entityId, input.typeCode, input.documentDate, input.reference ?? null, input.narration, input.offsetAccountId ?? null,
        input.status, input.journalId, input.sourceDocumentId, total, actor.id, timestamp()],
    );
    for (const [index, line] of planned.entries()) {
      await tx.run(
        `INSERT INTO stock_lines (id, stock_document_id, line_no, item_id, warehouse_id, to_warehouse_id, quantity, unit_cost, value, consumption)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), id, index + 1, line.itemId, line.warehouseId, line.toWarehouseId ?? null, line.quantity, line.unitCost, line.value,
          line.consumption ? JSON.stringify(line.consumption) : null],
      );
    }
    return id;
  }

  /** Stock moves when the journal posts, not before. Transfers have no ledger effect and post at once. */
  async submit(actor: Actor, input: StockInput) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [type] = await this.db.query('SELECT * FROM stock_document_types WHERE code = ? AND is_system = 0', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown stock document type.');
    if (type.needs_offset && !input.offsetAccountId) throw new UnprocessableEntityException('Choose the offset account.');
    const planned = await this.plan(actor, entity, type, input);
    const total = (await this.calc.call('/v1/inventory/sum', { values: planned.map((p) => p.value) })).total;

    if (type.flow === 'MOVE') {
      return this.db.tx(async (tx) => {
        const id = await this.insertDocument(tx, actor, { ...input, status: 'SUBMITTED', journalId: null, sourceDocumentId: null }, planned, total);
        await this.post(tx, actor, id);
        return { id, journal_id: null };
      });
    }

    const offset = input.offsetAccountId ?? await controlAccount(this.db, actor.tenantId, 'INVENTORY_ADJUSTMENT');
    const items = await this.listItems(actor);
    const inbound = type.flow === 'IN';
    const lines = planned.filter((p) => Number(p.value) > 0).flatMap((p) => {
      const stock = items.find((i) => i.id === p.itemId)!.inventory_account_id;
      const common = { currency: entity.functional_currency };
      return [
        { ...common, accountId: stock, [inbound ? 'debit' : 'credit']: p.value },
        { ...common, accountId: offset, [inbound ? 'credit' : 'debit']: p.value },
      ];
    });
    const journal = lines.length ? await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: input.documentDate, reference: input.reference, narration: `${type.label}: ${input.narration}`.slice(0, 500), lines,
    }), 'INVENTORY') : null;
    const id = await this.db.tx(async (tx) => {
      const stockId = await this.insertDocument(tx, actor, { ...input, status: 'SUBMITTED', journalId: journal?.id ?? null, sourceDocumentId: null }, planned, total);
      await audit(tx, actor, 'stock.submitted', 'stock_document', stockId, { type: type.code, total });
      if (!journal) await this.post(tx, actor, stockId);
      return stockId;
    });
    if (journal) await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal?.id ?? null };
  }

  private async addLayer(tx: Queryable, actor: Actor, item: any, warehouseId: string, date: string, quantity: string, value: string) {
    if (item.costing_method === 'WEIGHTED_AVERAGE') {
      const changed = await tx.run(
        `UPDATE cost_layers SET qty_remaining = qty_remaining + CAST(? AS DECIMAL(19,4)), value_remaining = value_remaining + CAST(? AS DECIMAL(19,4))
         WHERE item_id = ? AND warehouse_id = ?`,
        [quantity, value, item.id, warehouseId],
      );
      if (changed) return;
    }
    await tx.run(
      `INSERT INTO cost_layers (id, tenant_id, item_id, warehouse_id, received_on, qty_remaining, value_remaining, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), actor.tenantId, item.id, warehouseId, date, quantity, value, timestamp()],
    );
  }

  private async post(tx: Queryable, actor: Actor, id: string) {
    const [doc] = await tx.query(
      `SELECT d.*, t.flow, t.number_prefix FROM stock_documents d JOIN stock_document_types t ON t.code = d.type_code WHERE d.id = ?`, [id],
    );
    const lines = await tx.query('SELECT * FROM stock_lines WHERE stock_document_id = ? ORDER BY line_no', [id]);
    for (const line of lines) {
      const [item] = await tx.query('SELECT id, costing_method FROM items WHERE id = ?', [line.item_id]);
      const consumption = line.consumption ? JSON.parse(line.consumption) : [];
      for (const c of consumption) {
        const [layer] = await tx.query('SELECT received_on, qty_remaining FROM cost_layers WHERE id = ? FOR UPDATE', [c.layer_id]);
        const expected = await tx.run(
          `UPDATE cost_layers SET qty_remaining = ?, value_remaining = ? WHERE id = ? AND qty_remaining >= CAST(? AS DECIMAL(19,4))`,
          [c.remaining_quantity, c.remaining_value, c.layer_id, c.quantity],
        );
        if (!expected) throw new ConflictException('Stock changed since this document was prepared. Resubmit it.');
        if (doc.flow === 'MOVE') await this.addLayer(tx, actor, item, line.to_warehouse_id, layer.received_on, c.quantity, c.value);
      }
      if (doc.flow === 'IN') await this.addLayer(tx, actor, item, line.warehouse_id, doc.document_date, line.quantity, line.value);
    }
    const number = await nextSequence(tx, doc.entity_id, doc.type_code, doc.number_prefix);
    await tx.run(`UPDATE stock_documents SET status = 'POSTED', number = ? WHERE id = ?`, [number, id]);
    await audit(tx, actor, 'stock.posted', 'stock_document', id, { number });
  }

  /** Works out the stock side of an invoice or bill. Returns extra journal lines for cost of sales. */
  async planForDocument(actor: Actor, doc: any, ledgerCode: string) {
    const lines = doc.lines.filter((l: any) => l.item_id);
    if (!lines.length) return null;
    if (doc.direction !== 1) throw new UnprocessableEntityException('Item lines are not supported on credit notes yet. Use a stock adjustment.');
    const entity = await loadEntity(this.db, actor, doc.entity_id);
    const planned: PlannedLine[] = [];
    const extra: any[] = [];
    for (const line of lines) {
      const item = await this.loadItem(actor, line.item_id, entity);
      if (!line.warehouse_id) throw new UnprocessableEntityException(`${item.sku}: choose a warehouse.`);
      await this.assertWarehouse(entity.id, line.warehouse_id);
      await this.assertSequence(item.id, line.warehouse_id, doc.document_date);
      if (ledgerCode === 'AP') {
        planned.push({ itemId: item.id, warehouseId: line.warehouse_id, quantity: line.quantity, unitCost: null, value: line.base_amount, consumption: null });
        continue;
      }
      const result = await this.issueLine(entity, item, line.warehouse_id, line.quantity);
      planned.push({ itemId: item.id, warehouseId: line.warehouse_id, quantity: line.quantity, unitCost: null, value: result.value, consumption: result.consumption });
      extra.push(
        { accountId: item.cogs_account_id, currency: entity.functional_currency, debit: result.value },
        { accountId: item.inventory_account_id, currency: entity.functional_currency, credit: result.value },
      );
    }
    const total = (await this.calc.call('/v1/inventory/sum', { values: planned.map((p) => p.value) })).total;
    return { typeCode: ledgerCode === 'AP' ? 'BILL_RECEIPT' : 'SALE_ISSUE', planned, extra, total };
  }

  recordForDocument(tx: Queryable, actor: Actor, doc: any, plan: NonNullable<Awaited<ReturnType<InventoryService['planForDocument']>>>, journalId: string) {
    return this.insertDocument(tx, actor, {
      entityId: doc.entity_id, typeCode: plan.typeCode, documentDate: doc.document_date, reference: doc.reference,
      narration: doc.narration, status: 'SUBMITTED', journalId, sourceDocumentId: doc.id,
    }, plan.planned, plan.total);
  }

  async list(actor: Actor, q: { entityId: string; limit: number; offset: number }) {
    await loadEntity(this.db, actor, q.entityId);
    const rows = await this.db.query(
      `SELECT d.id, d.number, d.document_date, d.narration, d.status, d.total_value, d.journal_id, t.label AS type_label
       FROM stock_documents d JOIN stock_document_types t ON t.code = d.type_code
       WHERE d.entity_id = ? ORDER BY d.document_date DESC, d.created_at DESC LIMIT ? OFFSET ?`,
      [q.entityId, q.limit, q.offset],
    );
    const [count] = await this.db.query('SELECT COUNT(*) AS total FROM stock_documents WHERE entity_id = ?', [q.entityId]);
    return { rows, total: Number(count.total) };
  }

  async valuation(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT i.id AS item_id, i.sku, i.name, i.unit, w.name AS warehouse, v.net_realisable_value,
         SUM(l.qty_remaining) AS quantity, SUM(l.value_remaining) AS value
       FROM cost_layers l JOIN items i ON i.id = l.item_id JOIN warehouses w ON w.id = l.warehouse_id
       LEFT JOIN item_entity_values v ON v.item_id = i.id AND v.entity_id = w.entity_id
       WHERE w.entity_id = ? AND (l.qty_remaining > 0 OR l.value_remaining > 0)
       GROUP BY i.id, i.sku, i.name, i.unit, w.name, v.net_realisable_value ORDER BY i.sku, w.name`,
      [entityId],
    );
    return this.calc.call('/v1/inventory/valuation', { rows });
  }

  async card(actor: Actor, itemId: string, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const [item] = await this.db.query('SELECT id, sku, name, unit FROM items WHERE id = ? AND tenant_id = ?', [itemId, actor.tenantId]);
    if (!item) throw new NotFoundException('Item not found.');
    const rows = await this.db.query(
      `SELECT d.id, d.number, d.document_date, t.label AS type_label, t.flow, l.quantity, l.value, w.name AS warehouse
       FROM stock_lines l JOIN stock_documents d ON d.id = l.stock_document_id JOIN stock_document_types t ON t.code = d.type_code
       JOIN warehouses w ON w.id = l.warehouse_id
       WHERE l.item_id = ? AND d.entity_id = ? AND d.status = 'POSTED' ORDER BY d.document_date DESC, d.created_at DESC LIMIT 200`,
      [itemId, entityId],
    );
    return { item, rows };
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const [stock] = await this.db.query(
      `SELECT COALESCE(SUM(l.value_remaining), 0) AS total FROM cost_layers l JOIN warehouses w ON w.id = l.warehouse_id WHERE w.entity_id = ?`, [entityId],
    );
    const [gl] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?
         AND l.account_id IN (SELECT inventory_account_id FROM items WHERE tenant_id = ?)`,
      [entityId, asOf, actor.tenantId],
    );
    const items = await this.db.query('SELECT DISTINCT inventory_account_id FROM items WHERE tenant_id = ?', [actor.tenantId]);
    const result = await this.calc.call('/v1/subledger/reconcile', { subledger_total: stock.total, control_debit: gl.debit, control_credit: gl.credit, control_side: 'DEBIT' });
    return { ...result, uncovered: await uncoveredBalances(this.db, entityId, asOf, ['INVENTORY'], items.map((i: any) => i.inventory_account_id)) };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const docs = await tx.query(`SELECT id FROM stock_documents WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    for (const doc of docs) await this.post(tx, actor, doc.id);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const docs = await tx.query(`SELECT id, source_document_id FROM stock_documents WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    for (const doc of docs) {
      await tx.run('DELETE FROM stock_lines WHERE stock_document_id = ?', [doc.id]);
      await tx.run('DELETE FROM stock_documents WHERE id = ?', [doc.id]);
      // A document's journal stays for correction; a standalone stock journal has nothing to return to.
      if (!doc.source_document_id) await this.journals.discard(tx, actor, journal.id);
    }
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [posted] = await this.db.query(`SELECT id FROM stock_documents WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
    if (posted) throw new ConflictException('Stock has already moved. Post a stock adjustment instead of reversing.');
  }
}

@Controller('inventory')
export class InventoryController {
  constructor(@Inject(InventoryService) private inventory: InventoryService) {}

  @Get('items')
  @RequirePermission('ledger.read')
  items(@CurrentActor() actor: Actor) {
    return this.inventory.listItems(actor);
  }

  @Post('items')
  @RequirePermission('inventory.manage')
  createItem(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.inventory.createItem(actor, parse(ItemBody, body));
  }

  @Patch('items/:id')
  @RequirePermission('inventory.manage')
  updateItem(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.inventory.updateItem(actor, id, parse(ItemPatch, body));
  }

  @Delete('items/:id')
  @RequirePermission('inventory.manage')
  removeItem(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.inventory.removeItem(actor, id);
  }

  @Post('items/:id/nrv')
  @RequirePermission('inventory.manage')
  setNrv(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.inventory.setNrv(actor, id, parse(NrvBody, body));
  }

  @Get('items/:id/card')
  @RequirePermission('ledger.read')
  card(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('entityId') entityId: string) {
    return this.inventory.card(actor, id, entityId);
  }

  @Get('warehouses')
  @RequirePermission('ledger.read')
  warehouses(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.inventory.listWarehouses(actor, entityId);
  }

  @Post('warehouses')
  @RequirePermission('inventory.manage')
  createWarehouse(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.inventory.createWarehouse(actor, parse(WarehouseBody, body));
  }

  @Get('documents')
  @RequirePermission('ledger.read')
  documents(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.inventory.list(actor, parse(Paging.extend({ entityId: z.string().min(1) }), query));
  }

  @Post('documents')
  @RequirePermission('inventory.manage')
  submit(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.inventory.submit(actor, parse(StockBody, body));
  }

  @Get('valuation')
  @RequirePermission('reports.read')
  valuation(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.inventory.valuation(actor, entityId);
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.inventory.reconciliation(actor, q.entityId, q.asOf);
  }
}
