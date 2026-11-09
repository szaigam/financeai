import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Req,
  UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { operatorAudit } from './billing-rules.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const IDENTIFIER = /^[a-z][a-z0-9_]*$/;
const PAGE_SIZE = 50;
const MAX_OPTIONS = 1000;

export interface MasterField {
  name: string; label: string; type: 'text' | 'textarea' | 'integer' | 'decimal' | 'boolean' | 'date' | 'datetime';
  maxLength: number | null; required: boolean; isKey: boolean; locked: boolean; generated: boolean;
  options: { value: string; label: string }[] | null;
}

/** Table names reach SQL as identifiers, so each comes from master_definitions and must also pass this. */
function quoted(name: string) {
  if (!IDENTIFIER.test(name)) throw new Error(`Refusing identifier ${name}`);
  return `\`${name}\``;
}

const humanise = (name: string) => {
  const words = name.replace(/_code$/, '').replace(/_/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
};

function fieldType(column: any): MasterField['type'] {
  const data = String(column.DATA_TYPE).toLowerCase();
  if (String(column.COLUMN_TYPE).toLowerCase() === 'tinyint(1)') return 'boolean';
  if (['int', 'bigint', 'smallint', 'tinyint', 'mediumint'].includes(data)) return 'integer';
  if (data === 'decimal') return 'decimal';
  if (data === 'date') return 'date';
  if (['datetime', 'timestamp'].includes(data)) return 'datetime';
  if (['text', 'mediumtext', 'longtext', 'json'].includes(data) || Number(column.CHARACTER_MAXIMUM_LENGTH) >= 255) return 'textarea';
  return 'text';
}

/** The database says why it refused, in a way the operator can act on. Anything else is a real fault. */
function refusal(error: any) {
  const code = error?.code;
  if (code === 'ER_DUP_ENTRY') return new ConflictException('A row with this key already exists.');
  if (code === 'ER_ROW_IS_REFERENCED_2' || code === 'ER_ROW_IS_REFERENCED') return new ConflictException('This row is in use, so it cannot be removed. Switch it off or change its wording instead.');
  if (code === 'ER_NO_REFERENCED_ROW_2' || code === 'ER_NO_REFERENCED_ROW') return new UnprocessableEntityException('One of the chosen values no longer exists.');
  if (code === 'ER_CONSTRAINT_FAILED') return new UnprocessableEntityException('A value is outside what this field allows.');
  if (['ER_DATA_TOO_LONG', 'WARN_DATA_TRUNCATED', 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD', 'ER_WARN_DATA_OUT_OF_RANGE', 'ER_BAD_NULL_ERROR'].includes(code)) {
    return new UnprocessableEntityException('A value does not fit this field.');
  }
  return error;
}

const KeyBody = z.object({ key: z.record(z.string(), z.unknown()) });
const CreateBody = z.object({ values: z.record(z.string(), z.unknown()) });
const UpdateBody = KeyBody.extend({ values: z.record(z.string(), z.unknown()) });
const MatrixBody = z.object({ permissions: z.array(z.string().max(64)).max(500) });

@Injectable()
export class MastersService {
  constructor(@Inject(DB) private db: Db) {}

  async catalogue() {
    const [groups, definitions, sizes] = await Promise.all([
      this.db.query('SELECT code, label FROM master_groups ORDER BY sort_order'),
      this.db.query('SELECT table_name, group_code, label, description, mode FROM master_definitions ORDER BY sort_order, label'),
      this.db.query('SELECT TABLE_NAME AS name, TABLE_ROWS AS approx FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()'),
    ]);
    const approx = new Map(sizes.map((s) => [s.name, Number(s.approx)]));
    return groups.map((g) => ({ ...g, masters: definitions.filter((d) => d.group_code === g.code).map((d) => ({ ...d, approx_rows: approx.get(d.table_name) ?? 0 })) }));
  }

  private async definition(table: string) {
    const [definition] = await this.db.query('SELECT * FROM master_definitions WHERE table_name = ?', [table]);
    if (!definition) throw new NotFoundException('Master not found.');
    return definition;
  }

  private async options(referenced: string, column: string) {
    const columns = (await this.db.query('SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [referenced])).map((c) => c.name as string);
    if (columns.includes('tenant_id')) return null;
    const label = ['label', 'name', 'display_name', 'title', 'description'].find((c) => columns.includes(c));
    const rows = await this.db.query(`SELECT ${quoted(column)} AS value${label ? `, ${quoted(label)} AS label` : ''} FROM ${quoted(referenced)} ORDER BY 1 LIMIT ${MAX_OPTIONS + 1}`);
    if (rows.length > MAX_OPTIONS) return null;
    return rows.map((r) => ({ value: String(r.value), label: label ? `${r.label}` : String(r.value) }));
  }

  /** Reads the fields from the schema, so a new column appears on its master without a code change. */
  private async fields(definition: any): Promise<MasterField[]> {
    const [columns, references] = await Promise.all([
      this.db.query(
        `SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA
         FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`, [definition.table_name],
      ),
      this.db.query(
        `SELECT COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL`, [definition.table_name],
      ),
    ]);
    if (!columns.length) throw new NotFoundException('Master not found.');
    if (columns.some((c) => c.COLUMN_NAME === 'tenant_id')) throw new ForbiddenException('A table holding organisation data cannot be a master.');
    const locked = new Set(String(definition.locked_columns).split(',').map((c) => c.trim()).filter(Boolean));
    return Promise.all(columns.map(async (c): Promise<MasterField> => {
      const isKey = c.COLUMN_KEY === 'PRI';
      const generated = /auto_increment/i.test(c.EXTRA ?? '');
      const reference = references.find((r) => r.COLUMN_NAME === c.COLUMN_NAME);
      const hasDefault = c.COLUMN_DEFAULT !== null && String(c.COLUMN_DEFAULT).toUpperCase() !== 'NULL';
      return {
        name: c.COLUMN_NAME, label: humanise(c.COLUMN_NAME), type: fieldType(c),
        maxLength: c.CHARACTER_MAXIMUM_LENGTH === null ? null : Number(c.CHARACTER_MAXIMUM_LENGTH),
        required: c.IS_NULLABLE === 'NO' && !hasDefault && !generated, isKey, locked: locked.has(c.COLUMN_NAME), generated,
        options: reference ? await this.options(reference.REFERENCED_TABLE_NAME, reference.REFERENCED_COLUMN_NAME) : null,
      };
    }));
  }

  async rows(table: string, search: string, page: number) {
    const definition = await this.definition(table);
    const fields = await this.fields(definition);
    const searchable = fields.filter((f) => ['text', 'textarea'].includes(f.type));
    const where = search && searchable.length ? `WHERE ${searchable.map((f) => `${quoted(f.name)} LIKE ?`).join(' OR ')}` : '';
    const args = where ? searchable.map(() => `%${search}%`) : [];
    const keys = fields.filter((f) => f.isKey).map((f) => quoted(f.name));
    const order = [fields.some((f) => f.name === 'sort_order') ? '`sort_order`' : '', ...keys].filter(Boolean).join(', ');
    const [{ total }] = await this.db.query(`SELECT COUNT(*) AS total FROM ${quoted(table)} ${where}`, args);
    const rows = await this.db.query(`SELECT * FROM ${quoted(table)} ${where} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args);
    return { definition, fields, rows, total: Number(total), page, pageSize: PAGE_SIZE };
  }

  private coerce(field: MasterField, value: unknown) {
    if (value === null || value === undefined || value === '') {
      if (field.required) throw new UnprocessableEntityException(`${field.label} is required.`);
      return null;
    }
    const text = String(value).trim();
    if (field.type === 'boolean') return value === true || value === 1 || text === '1' || text === 'true' ? 1 : 0;
    if (field.type === 'integer' && !/^-?\d+$/.test(text)) throw new UnprocessableEntityException(`${field.label} must be a whole number.`);
    if (field.type === 'decimal' && !/^-?\d+(\.\d+)?$/.test(text)) throw new UnprocessableEntityException(`${field.label} must be a number.`);
    if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new UnprocessableEntityException(`${field.label} must be a date.`);
    if (field.maxLength !== null && text.length > field.maxLength) throw new UnprocessableEntityException(`${field.label} can be at most ${field.maxLength} characters.`);
    if (field.options && !field.options.some((o) => o.value === text)) throw new UnprocessableEntityException(`${field.label} is not one of the available choices.`);
    return text;
  }

  private keyClause(fields: MasterField[], key: Record<string, unknown>) {
    const keys = fields.filter((f) => f.isKey);
    if (!keys.length || keys.some((f) => key[f.name] === undefined || key[f.name] === null)) throw new UnprocessableEntityException('The row key is incomplete.');
    return { sql: keys.map((f) => `${quoted(f.name)} = ?`).join(' AND '), args: keys.map((f) => String(key[f.name])) };
  }

  async create(operator: Operator, table: string, values: Record<string, unknown>) {
    const definition = await this.definition(table);
    if (definition.mode !== 'FULL') throw new ForbiddenException('Rows of this master are defined by the application, so none can be added.');
    const fields = (await this.fields(definition)).filter((f) => !f.generated);
    const unknown = Object.keys(values).find((k) => !fields.some((f) => f.name === k));
    if (unknown) throw new UnprocessableEntityException(`Unknown field ${unknown}.`);
    const supplied = fields.filter((f) => f.required || values[f.name] !== undefined);
    const args = supplied.map((f) => this.coerce(f, values[f.name]));
    try {
      await this.db.tx(async (tx) => {
        await tx.run(`INSERT INTO ${quoted(table)} (${supplied.map((f) => quoted(f.name)).join(', ')}) VALUES (${supplied.map(() => '?').join(', ')})`, args);
        await operatorAudit(tx, operator, 'master.created', 'master', table, { values });
      });
    } catch (error) {
      throw refusal(error);
    }
    return { ok: true };
  }

  async update(operator: Operator, table: string, key: Record<string, unknown>, values: Record<string, unknown>) {
    const definition = await this.definition(table);
    if (definition.mode === 'READ') throw new ForbiddenException('This master is read-only.');
    const fields = await this.fields(definition);
    const where = this.keyClause(fields, key);
    const changing = Object.keys(values).map((name) => {
      const field = fields.find((f) => f.name === name);
      if (!field) throw new UnprocessableEntityException(`Unknown field ${name}.`);
      if (field.isKey || field.locked || field.generated) throw new ForbiddenException(`${field.label} cannot be changed, because behaviour depends on it.`);
      return field;
    });
    if (!changing.length) return { ok: true };
    const args = changing.map((f) => this.coerce(f, values[f.name]));
    const [before] = await this.db.query(`SELECT * FROM ${quoted(table)} WHERE ${where.sql}`, where.args);
    if (!before) throw new NotFoundException('Row not found.');
    try {
      await this.db.tx(async (tx) => {
        await tx.run(`UPDATE ${quoted(table)} SET ${changing.map((f) => `${quoted(f.name)} = ?`).join(', ')} WHERE ${where.sql}`, [...args, ...where.args]);
        await operatorAudit(tx, operator, 'master.updated', 'master', table, { key, before: Object.fromEntries(changing.map((f) => [f.name, before[f.name]])), after: values });
      });
    } catch (error) {
      throw refusal(error);
    }
    return { ok: true };
  }

  async remove(operator: Operator, table: string, key: Record<string, unknown>) {
    const definition = await this.definition(table);
    if (definition.mode !== 'FULL') throw new ForbiddenException('Rows of this master are defined by the application, so none can be removed.');
    const fields = await this.fields(definition);
    const where = this.keyClause(fields, key);
    const [before] = await this.db.query(`SELECT * FROM ${quoted(table)} WHERE ${where.sql}`, where.args);
    if (!before) throw new NotFoundException('Row not found.');
    try {
      await this.db.tx(async (tx) => {
        await tx.run(`DELETE FROM ${quoted(table)} WHERE ${where.sql}`, where.args);
        await operatorAudit(tx, operator, 'master.deleted', 'master', table, { before });
      });
    } catch (error) {
      throw refusal(error);
    }
    return { ok: true };
  }

  async matrix() {
    const [roles, permissions, grants] = await Promise.all([
      this.db.query('SELECT code, name, description FROM roles ORDER BY name'),
      this.db.query('SELECT code, description FROM permissions ORDER BY code'),
      this.db.query('SELECT role_code, permission_code FROM role_permissions'),
    ]);
    return { roles, permissions, grants };
  }

  async setRolePermissions(operator: Operator, role: string, permissions: string[]) {
    if (!(await this.db.query('SELECT code FROM roles WHERE code = ?', [role])).length) throw new NotFoundException('Role not found.');
    const known = new Set((await this.db.query('SELECT code FROM permissions')).map((p) => p.code));
    const unknown = permissions.find((p) => !known.has(p));
    if (unknown) throw new UnprocessableEntityException(`Unknown permission ${unknown}.`);
    const before = (await this.db.query('SELECT permission_code FROM role_permissions WHERE role_code = ?', [role])).map((r) => r.permission_code as string);
    const wanted = [...new Set(permissions)];
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM role_permissions WHERE role_code = ?', [role]);
      for (const permission of wanted) await tx.run('INSERT INTO role_permissions (role_code, permission_code) VALUES (?, ?)', [role, permission]);
      await operatorAudit(tx, operator, 'role.permissions_changed', 'role', role, {
        granted: wanted.filter((p) => !before.includes(p)), revoked: before.filter((p) => !wanted.includes(p)), at: timestamp(),
      });
    });
    return { ok: true };
  }
}

@Public()
@UseGuards(OperatorGuard)
@OperatorArea('configuration')
@Controller('platform')
export class MastersController {
  constructor(@Inject(MastersService) private masters: MastersService) {}

  @Get('masters') catalogue() { return this.masters.catalogue(); }
  @Get('masters/:table') rows(@Param('table') t: string, @Query('search') s?: string, @Query('page') p?: string) { return this.masters.rows(t, (s ?? '').slice(0, 96), Math.max(Number(p) || 1, 1)); }
  @Post('masters/:table') create(@Req() r: any, @Param('table') t: string, @Body() b: unknown) { return this.masters.create(r.operator, t, parse(CreateBody, b).values); }
  @Patch('masters/:table') update(@Req() r: any, @Param('table') t: string, @Body() b: unknown) { const { key, values } = parse(UpdateBody, b); return this.masters.update(r.operator, t, key, values); }
  @Post('masters/:table/delete') @HttpCode(200) remove(@Req() r: any, @Param('table') t: string, @Body() b: unknown) { return this.masters.remove(r.operator, t, parse(KeyBody, b).key); }

  @Get('role-matrix') matrix() { return this.masters.matrix(); }
  @Put('role-matrix/:role') setRole(@Req() r: any, @Param('role') role: string, @Body() b: unknown) { return this.masters.setRolePermissions(r.operator, role, parse(MatrixBody, b).permissions); }
}
