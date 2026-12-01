import { readTable } from '../statements/spreadsheet.js';
import { type HttpRequest, json, SyncError } from './http.js';
import { encodeXml, findAll, parseXml, type XmlNode } from './xml.js';

/** One record from an outside system: its own id, when it last changed there, its fields, and lines for a journal. */
export interface SourceRecord { id: string; modified?: string; fields: Record<string, string>; lines?: Record<string, string>[] }
export interface FetchResult { records: SourceRecord[]; cursor: string | null }

export interface AdapterContext {
  connectorType: any;
  settings: Record<string, string>;
  credentials: Record<string, string>;
  /** connector_datasets.source_spec: where this dataset is read from. */
  spec: any;
  /** connection_datasets.source_config: the customer's own choice of source, such as a sheet range or entity set. */
  config: Record<string, any>;
  cursor: string | null;
  maxRecords: number;
  file?: { name: string; content: string; encoding: 'text' | 'base64' };
  http(url: string, init?: HttpRequest): Promise<{ status: number; text: string }>;
  log(level: 'INFO' | 'WARN' | 'ERROR', message: string): void;
  /** Platform OAuth client for this connector, from the environment, when the connection has none of its own. */
  oauthClient(): { id: string; secret: string } | null;
}

export interface Adapter {
  test(ctx: AdapterContext): Promise<string>;
  fetch(ctx: AdapterContext): Promise<FetchResult>;
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function pick(obj: any, path: string): unknown {
  if (!path) return undefined;
  if (path in (obj ?? {})) return obj[path];
  return path.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
}

function flat(obj: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v === null || typeof v !== 'object').map(([k, v]) => [k, text(v)]));
}

/** Compares change markers: whole numbers as numbers, dates as instants, anything else as text. */
export function later(a: string, b: string | null) {
  if (b === null || b === '') return true;
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return BigInt(a) > BigInt(b);
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isNaN(ta) || Number.isNaN(tb) ? a > b : ta > tb;
}

/** Keeps records changed after the cursor and returns the newest marker seen. */
function sinceCursor(records: SourceRecord[], cursor: string | null): FetchResult {
  let newest = cursor;
  for (const r of records) if (r.modified && later(r.modified, newest)) newest = r.modified;
  return { records: cursor ? records.filter((r) => !r.modified || later(r.modified, cursor)) : records, cursor: newest };
}

/**
 * Splits a line amount into debit and credit columns, as text. Either a side field names which it is, or the sign does.
 * No arithmetic happens here: the figure is passed on as written, less any minus sign.
 */
function sides(line: Record<string, string>, spec: any): Record<string, string> {
  if (!spec) return line;
  let amount = '';
  let debit = false;
  if (spec.signed) {
    const raw = (line[spec.signed] ?? '').trim();
    const negative = raw.startsWith('-');
    amount = negative ? raw.slice(1) : raw;
    debit = negative === (spec.negative_is === 'DEBIT');
  } else {
    amount = (line[spec.amount] ?? '').trim();
    if (spec.absolute) amount = amount.replace(/^-/, '');
    debit = (line[spec.side] ?? '').toLowerCase() === String(spec.debit_value).toLowerCase();
  }
  return { ...line, _debit: debit ? amount : '', _credit: debit ? '' : amount };
}

function capped(ctx: AdapterContext, count: number) {
  if (count > ctx.maxRecords) throw new SyncError(`The source has more than ${ctx.maxRecords} records for this dataset. Narrow it, or raise the platform limit.`, false);
}

/** Header row plus data rows into records; the id is the row's key column when one is set, else the row's content. */
function tableRecords(rows: string[][], keyColumn?: string): SourceRecord[] {
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).filter((r) => r.some((c) => (c ?? '').trim() !== '')).map((cells, i) => {
    const fields = Object.fromEntries(header.map((h, c) => [h, (cells[c] ?? '').trim()]));
    return { id: keyColumn && fields[keyColumn] ? fields[keyColumn] : `row:${JSON.stringify(cells)}`, fields, _row: i + 2 } as SourceRecord;
  });
}

const files: Adapter = {
  async test() { return 'Files are read when you upload them.'; },
  async fetch(ctx) {
    if (!ctx.file) throw new SyncError('Choose a file to upload.', false);
    let rows: string[][];
    try {
      rows = readTable(ctx.file.name, ctx.file.content, ctx.file.encoding);
    } catch (error) {
      throw new SyncError((error as Error).message, false);
    }
    capped(ctx, rows.length - 1);
    return { records: tableRecords(rows, ctx.config.key_column), cursor: null };
  },
};

/** Zoho Books API v3. Access tokens are short-lived, so each run exchanges the stored refresh token for one. */
const zoho: Adapter = {
  async test(ctx) {
    const { api, token } = await zohoAuth(ctx);
    const body = json((await ctx.http(`${api}/books/v3/organizations`, { headers: { Authorization: `Zoho-oauthtoken ${token}` } })).text, 'Zoho');
    const org = (body.organizations ?? []).find((o: any) => String(o.organization_id) === ctx.settings.organization_id);
    if (!org) throw new SyncError(`Signed in, but organisation ${ctx.settings.organization_id} is not one this Zoho user can open.`, false);
    return `Connected to ${org.name}.`;
  },
  async fetch(ctx) {
    const { api, token } = await zohoAuth(ctx);
    const headers = { Authorization: `Zoho-oauthtoken ${token}` };
    const records: SourceRecord[] = [];
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({ organization_id: ctx.settings.organization_id, page: String(page), per_page: '200', ...(ctx.spec.query ?? {}) });
      const body = json((await ctx.http(`${api}/books/v3/${ctx.spec.path}?${query}`, { headers })).text, 'Zoho');
      if (body.code !== undefined && body.code !== 0) throw new SyncError(`Zoho: ${body.message ?? body.code}`, false);
      for (const item of body[ctx.spec.list_key] ?? []) records.push({ id: text(item[ctx.spec.id]), modified: text(item[ctx.spec.modified]) || undefined, fields: flat(item) });
      capped(ctx, records.length);
      if (!body.page_context?.has_more_page) break;
    }
    const result = sinceCursor(records, ctx.cursor);
    if (ctx.spec.detail) {
      // List responses leave out journal lines, so each new or changed journal is read in full.
      for (const r of result.records) {
        const body = json((await ctx.http(`${api}/books/v3/${ctx.spec.detail.path.replace('{id}', encodeURIComponent(r.id))}?organization_id=${encodeURIComponent(ctx.settings.organization_id)}`, { headers })).text, 'Zoho');
        const detail = body[ctx.spec.detail.key] ?? {};
        r.fields = { ...r.fields, ...flat(detail) };
        r.lines = (detail[ctx.spec.lines.key] ?? []).map((l: any) => sides(flat(l), ctx.spec.lines));
      }
    }
    return result;
  },
};

function zohoHosts(ctx: AdapterContext) {
  const spec = JSON.parse(ctx.connectorType.settings_spec).find((s: any) => s.key === 'data_center');
  const dc = spec?.choices?.find((c: any) => c.value === ctx.settings.data_center);
  if (!dc) throw new SyncError('Choose the Zoho data centre for this organisation.', false);
  return { accounts: dc.accounts as string, api: dc.api as string };
}

export function oauthClientFor(ctx: Pick<AdapterContext, 'credentials' | 'oauthClient'>) {
  if (ctx.credentials.client_id && ctx.credentials.client_secret) return { id: ctx.credentials.client_id, secret: ctx.credentials.client_secret };
  return ctx.oauthClient();
}

async function refreshAccessToken(ctx: AdapterContext, tokenUrl: string, source: string) {
  if (!ctx.credentials.refresh_token) throw new SyncError(`Sign in with ${source} first, or enter a refresh token.`, false);
  const client = oauthClientFor(ctx);
  if (!client) throw new SyncError(`No ${source} OAuth client is set: enter the client ID and secret, or ask the platform operator to configure one.`, false);
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: ctx.credentials.refresh_token, client_id: client.id, client_secret: client.secret });
  const res = json((await ctx.http(tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })).text, source);
  if (!res.access_token) throw new SyncError(`${source} did not issue an access token: ${res.error ?? 'no reason given'}. Sign in again.`, false);
  return res.access_token as string;
}

async function zohoAuth(ctx: AdapterContext) {
  const hosts = zohoHosts(ctx);
  if (!ctx.settings.organization_id) throw new SyncError('Enter the Zoho organisation ID.', false);
  return { api: hosts.api, token: await refreshAccessToken(ctx, `${hosts.accounts}/oauth/v2/token`, 'Zoho') };
}

/** Google Sheets API v4, read only. Either an OAuth refresh token or an API key for a sheet shared by link. */
const sheets: Adapter = {
  async test(ctx) {
    const body = json((await sheetsGet(ctx, '?fields=properties.title')).text, 'Google');
    return `Connected to "${body.properties?.title ?? ctx.settings.spreadsheet_id}".`;
  },
  async fetch(ctx) {
    const range = String(ctx.config.range ?? '').trim();
    if (!range) throw new SyncError('Enter the sheet range to read, for example Accounts!A1:F.', false);
    const body = json((await sheetsGet(ctx, `/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`)).text, 'Google');
    const rows: string[][] = (body.values ?? []).map((r: unknown[]) => r.map(text));
    capped(ctx, rows.length - 1);
    return { records: tableRecords(rows, ctx.config.key_column), cursor: null };
  },
};

async function sheetsGet(ctx: AdapterContext, suffix: string) {
  const id = ctx.settings.spreadsheet_id;
  if (!id) throw new SyncError('Enter the spreadsheet ID.', false);
  const oauth = JSON.parse(ctx.connectorType.oauth_spec);
  const base = `${oauth.api}/spreadsheets/${encodeURIComponent(id)}${suffix}`;
  if (ctx.credentials.refresh_token) {
    const token = await refreshAccessToken(ctx, oauth.token, 'Google');
    return ctx.http(base, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (ctx.credentials.api_key) return ctx.http(`${base}${suffix.includes('?') ? '&' : '?'}key=${encodeURIComponent(ctx.credentials.api_key)}`);
  throw new SyncError('Sign in with Google, or enter an API key for a sheet shared by link.', false);
}

/** OData V2 and V4, as SAP Gateway and S/4HANA expose them. Each dataset names its entity set. */
const odata: Adapter = {
  async test(ctx) {
    const res = await ctx.http(odataUrl(ctx, '$metadata', {}), { headers: await odataHeaders(ctx, 'application/xml') });
    const sets = [...res.text.matchAll(/<EntitySet[^>]*Name="([^"]+)"/g)].map((m) => m[1]);
    return sets.length ? `Connected. The service offers ${sets.length} entity sets, including ${sets.slice(0, 5).join(', ')}.` : 'Connected.';
  },
  async fetch(ctx) {
    const set = String(ctx.config.entity_set || ctx.spec.entity_set || '').trim();
    if (!set) throw new SyncError('Enter the OData entity set for this dataset.', false);
    const v4 = ctx.settings.version === 'v4';
    const modified = String(ctx.config.modified_field || ctx.spec.modified || '');
    const filters = [ctx.config.filter, modified && ctx.cursor ? `${modified} gt ${v4 ? ctx.cursor : `datetime'${ctx.cursor.replace(/Z$/, '').slice(0, 19)}'`}` : ''].filter(Boolean);
    const params: Record<string, string> = { $top: '1000', ...(filters.length ? { $filter: filters.map((f) => `(${f})`).join(' and ') } : {}), ...(ctx.config.select ? { $select: ctx.config.select } : {}) };
    if (!v4) params.$format = 'json';
    const headers = await odataHeaders(ctx, 'application/json');
    const rows: any[] = [];
    let url: string | null = odataUrl(ctx, set, params);
    for (let skip = 0; url; ) {
      const body = json((await ctx.http(url, { headers })).text, 'SAP');
      const page: any[] = v4 ? body.value ?? [] : body.d?.results ?? body.d ?? [];
      rows.push(...page);
      capped(ctx, rows.length);
      const next = v4 ? body['@odata.nextLink'] : body.d?.__next;
      if (next) url = new URL(next, odataUrl(ctx, '', {})).toString();
      else if (page.length === 1000) {
        skip += 1000;
        url = odataUrl(ctx, set, { ...params, $skip: String(skip) });
      }
      else url = null;
    }
    const value = (v: unknown) => {
      const t = text(v);
      const ms = t.match(/^\/Date\((-?\d+)(?:[+-]\d+)?\)\/$/);
      return ms ? new Date(Number(ms[1])).toISOString() : t;
    };
    const fields = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== '__metadata' && (v === null || typeof v !== 'object')).map(([k, v]) => [k, value(v)])));
    const idField = String(ctx.config.id_field || ctx.spec.id);
    let records: SourceRecord[];
    if (ctx.spec.line_rows) {
      // Journal entry items arrive one line per row; rows sharing a document number form one journal.
      const groups = new Map<string, SourceRecord>();
      for (const f of fields) {
        const key = [f.CompanyCode, f.FiscalYear, f[idField]].filter(Boolean).join('/');
        const record = groups.get(key) ?? { id: key, modified: modified ? f[modified] : undefined, fields: f, lines: [] };
        record.lines!.push(sides(f, ctx.spec.lines));
        if (modified && f[modified] && later(f[modified], record.modified ?? null)) record.modified = f[modified];
        groups.set(key, record);
      }
      records = [...groups.values()];
    } else {
      records = fields.map((f) => ({ id: f[idField] ?? JSON.stringify(f), modified: modified ? f[modified] : undefined, fields: f }));
    }
    return sinceCursor(records, ctx.cursor);
  },
};

function odataUrl(ctx: AdapterContext, path: string, params: Record<string, string>) {
  const base = String(ctx.settings.service_url ?? '').replace(/\/+$/, '');
  if (!base) throw new SyncError('Enter the OData service address.', false);
  const query = new URLSearchParams({ ...params, ...(ctx.settings.sap_client ? { 'sap-client': ctx.settings.sap_client } : {}) });
  const qs = query.toString();
  return `${base}/${path}${qs ? `?${qs}` : ''}`;
}

async function odataHeaders(ctx: AdapterContext, accept: string): Promise<Record<string, string>> {
  const { username, password } = ctx.credentials;
  if (!username || !password) throw new SyncError('Enter the SAP user and password, or the OAuth client ID and secret.', false);
  if (ctx.settings.auth === 'client_credentials') {
    if (!ctx.settings.token_url) throw new SyncError('Enter the OAuth token address.', false);
    const res = json((await ctx.http(ctx.settings.token_url, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    })).text, 'SAP');
    if (!res.access_token) throw new SyncError('SAP did not issue an access token.', false);
    return { Accept: accept, Authorization: `Bearer ${res.access_token}` };
  }
  return { Accept: accept, Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` };
}

/** Tally answers XML requests on its own port, or its XML export is uploaded. Both are read the same way. */
const tally: Adapter = {
  async test(ctx) {
    if (ctx.settings.mode === 'file') return 'Tally exports are read when you upload them.';
    const res = await tallyPost(ctx, `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FinanceAICompanies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FinanceAICompanies" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>NAME</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`);
    const names = findAll(parseXml(res), 'COMPANY').map((c) => c.attrs.NAME ?? field(c, 'NAME'));
    if (ctx.settings.company && !names.includes(ctx.settings.company)) throw new SyncError(`Tally answered, but "${ctx.settings.company}" is not open. Open companies: ${names.join(', ') || 'none'}.`, false);
    return `Connected to Tally. Open companies: ${names.join(', ') || 'none'}.`;
  },
  async fetch(ctx) {
    let xml: string;
    if (ctx.settings.mode === 'file') {
      if (!ctx.file) throw new SyncError('Choose the XML file exported from Tally.', false);
      xml = ctx.file.encoding === 'base64' ? Buffer.from(ctx.file.content, 'base64').toString('utf8') : ctx.file.content;
    } else {
      if (!ctx.settings.company) throw new SyncError('Enter the company name as it appears in Tally.', false);
      const dates = ctx.spec.dated && ctx.settings.from_date
        ? `<SVFROMDATE>${ctx.settings.from_date.replace(/-/g, '')}</SVFROMDATE><SVTODATE>${new Date().toISOString().slice(0, 10).replace(/-/g, '')}</SVTODATE>` : '';
      xml = await tallyPost(ctx, `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FinanceAIExport</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${encodeXml(ctx.settings.company)}</SVCURRENTCOMPANY>${dates}</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FinanceAIExport" ISMODIFY="No"><TYPE>${ctx.spec.collection}</TYPE><FETCH>${ctx.spec.fetch}</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`);
    }
    let root: XmlNode;
    try {
      root = parseXml(xml.replace(/^﻿/, ''));
    } catch (error) {
      throw new SyncError(`The Tally data could not be read: ${(error as Error).message}`, false);
    }
    const nodes = findAll(root, String(ctx.spec.collection).toUpperCase());
    capped(ctx, nodes.length);
    const records = nodes.map((n): SourceRecord => {
      const fields: Record<string, string> = { ...n.attrs };
      for (const c of n.children) if (!c.children.length) fields[c.name] = c.text.trim();
      if (!fields.NAME && n.attrs.NAME) fields.NAME = n.attrs.NAME;
      if (fields.DATE && /^\d{8}$/.test(fields.DATE)) fields.DATE = `${fields.DATE.slice(0, 4)}-${fields.DATE.slice(4, 6)}-${fields.DATE.slice(6, 8)}`;
      const lines = ctx.spec.lines
        ? n.children.filter((c) => c.name === ctx.spec.lines.key).map((c) => sides(Object.fromEntries(c.children.filter((x) => !x.children.length).map((x) => [x.name, x.text.trim()])), ctx.spec.lines))
        : undefined;
      return { id: fields[ctx.spec.id] || fields.NAME || JSON.stringify(fields), modified: fields[ctx.spec.modified] || undefined, fields, lines };
    }).filter((r) => Object.entries(ctx.spec.where ?? {}).every(([k, v]) => r.fields[k] === v));
    return sinceCursor(records, ctx.cursor);
  },
};

const field = (n: XmlNode, name: string) => n.children.find((c) => c.name === name)?.text.trim() ?? '';

async function tallyPost(ctx: AdapterContext, body: string) {
  if (!ctx.settings.url) throw new SyncError('Enter the address Tally listens on, for example http://192.168.1.20:9000.', false);
  return (await ctx.http(ctx.settings.url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8' }, body })).text;
}

/** Daily closing prices from a provider the customer licenses. The response shape is described in the settings. */
const market: Adapter = {
  async test(ctx) {
    const symbol = symbols(ctx)[0];
    const prices = await marketPrices(ctx, symbol);
    return `Connected. ${prices.length} prices returned for ${symbol}.`;
  },
  async fetch(ctx) {
    const records: SourceRecord[] = [];
    for (const symbol of symbols(ctx)) {
      for (const p of await marketPrices(ctx, symbol)) {
        records.push({ id: `${symbol}:${p.date}`, modified: p.date, fields: { symbol, date: p.date, close: p.close, currency: ctx.settings.currency ?? '' } });
      }
      capped(ctx, records.length);
    }
    return sinceCursor(records, ctx.cursor);
  },
};

function symbols(ctx: AdapterContext) {
  const list = String(ctx.settings.symbols ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) throw new SyncError('Enter at least one symbol.', false);
  return list;
}

async function marketPrices(ctx: AdapterContext, symbol: string): Promise<{ date: string; close: string }[]> {
  const template = String(ctx.settings.url_template ?? '');
  if (!template.includes('{symbol}')) throw new SyncError('The price address must contain {symbol}.', false);
  const key = ctx.credentials.api_key ?? '';
  const url = template.replace('{symbol}', encodeURIComponent(symbol)).replace('{apikey}', encodeURIComponent(key));
  const headers: Record<string, string> = ctx.settings.key_header ? { [ctx.settings.key_header]: key } : {};
  const res = (await ctx.http(url, { headers })).text;
  const { date_field: dateField, close_field: closeField } = ctx.settings;
  if (ctx.settings.format === 'csv') {
    return tableRecords(readTable('prices.csv', res, 'text')).map((r) => ({ date: r.fields[dateField], close: r.fields[closeField] }));
  }
  const body = json(res, ctx.settings.provider || 'The provider');
  const at = ctx.settings.records_path ? pick(body, ctx.settings.records_path) : body;
  if (ctx.settings.format === 'json-keyed') {
    if (!at || typeof at !== 'object') throw new SyncError(`No prices at "${ctx.settings.records_path}" in the response for ${symbol}.`, false);
    return Object.entries(at as Record<string, any>).map(([date, v]) => ({ date, close: text(pick(v, closeField)) }));
  }
  if (!Array.isArray(at)) throw new SyncError(`No list of prices at "${ctx.settings.records_path || 'the top level'}" in the response for ${symbol}.`, false);
  return at.map((v) => ({ date: text(pick(v, dateField)).slice(0, 10), close: text(pick(v, closeField)) }));
}

/** Outbound: nothing is fetched. The feed is read by the reporting tool with the connection's token. */
const feed: Adapter = {
  async test() { return 'The feed answers whenever Power BI calls it with the token.'; },
  async fetch() { throw new SyncError('Power BI reads this connection; there is nothing to fetch.', false); },
};

/** PDF statements go through the statement upload; the connection holds no data source of its own. */
const pdf: Adapter = {
  async test() { return 'PDF statements are read when you upload them.'; },
  async fetch() { throw new SyncError('Upload PDF statements from the PDF documents page.', false); },
};

/** QuickBooks Online Accounting API v3 (OAuth 2.0). */
const quickbooks: Adapter = {
  async test(ctx) {
    const realmId = ctx.settings.realm_id || ctx.credentials.realm_id;
    if (!realmId) throw new SyncError('Enter the QuickBooks Company ID (Realm ID).', false);
    const oauth = JSON.parse(ctx.connectorType.oauth_spec || '{}');
    const token = await refreshAccessToken(ctx, oauth.token || 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', 'QuickBooks');
    const res = await ctx.http(`https://quickbooks.api.intuit.com/v3/company/${encodeURIComponent(realmId)}/companyinfo/${encodeURIComponent(realmId)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    const body = json(res.text, 'QuickBooks');
    return `Connected to QuickBooks: ${body.CompanyInfo?.CompanyName || realmId}.`;
  },
  async fetch(ctx) {
    const realmId = ctx.settings.realm_id || ctx.credentials.realm_id;
    if (!realmId) throw new SyncError('Enter the QuickBooks Company ID (Realm ID).', false);
    const oauth = JSON.parse(ctx.connectorType.oauth_spec || '{}');
    const token = await refreshAccessToken(ctx, oauth.token || 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', 'QuickBooks');
    const query = ctx.spec.query || `select * from ${ctx.spec.entity || 'Account'} maxresults 1000`;
    const res = await ctx.http(`https://quickbooks.api.intuit.com/v3/company/${encodeURIComponent(realmId)}/query?query=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    const body = json(res.text, 'QuickBooks');
    const entityKey = ctx.spec.entity || Object.keys(body.QueryResponse || {}).find((k) => k !== 'startPosition' && k !== 'maxResults') || 'Account';
    const items: any[] = body.QueryResponse?.[entityKey] ?? [];
    capped(ctx, items.length);
    const records = items.map((item): SourceRecord => ({
      id: String(item.Id ?? JSON.stringify(item)),
      modified: item.MetaData?.LastUpdatedTime ? new Date(item.MetaData.LastUpdatedTime).toISOString() : undefined,
      fields: flat(item),
      lines: item.Line ? item.Line.map((l: any) => ({ ...flat(l), amount: String(l.Amount ?? 0) })) : undefined,
    }));
    return sinceCursor(records, ctx.cursor);
  },
};

/** Xero Accounting API v2.0 (OAuth 2.0). */
const xero: Adapter = {
  async test(ctx) {
    const oauth = JSON.parse(ctx.connectorType.oauth_spec || '{}');
    const token = await refreshAccessToken(ctx, oauth.token || 'https://identity.xero.com/connect/token', 'Xero');
    const tenantId = ctx.settings.xero_tenant_id || ctx.credentials.xero_tenant_id;
    const res = await ctx.http('https://api.xero.com/api.xro/2.0/Organisation', {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(tenantId ? { 'xero-tenant-id': tenantId } : {}) },
    });
    const body = json(res.text, 'Xero');
    const name = body.Organisations?.[0]?.Name ?? 'Xero Organisation';
    return `Connected to ${name}.`;
  },
  async fetch(ctx) {
    const oauth = JSON.parse(ctx.connectorType.oauth_spec || '{}');
    const token = await refreshAccessToken(ctx, oauth.token || 'https://identity.xero.com/connect/token', 'Xero');
    const tenantId = ctx.settings.xero_tenant_id || ctx.credentials.xero_tenant_id;
    const endpoint = String(ctx.spec.endpoint || 'Accounts');
    const res = await ctx.http(`https://api.xero.com/api.xro/2.0/${endpoint}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(tenantId ? { 'xero-tenant-id': tenantId } : {}) },
    });
    const body = json(res.text, 'Xero');
    const items: any[] = body[endpoint] ?? [];
    capped(ctx, items.length);
    const idKey = ctx.spec.id || `${endpoint.replace(/s$/, '')}ID`;
    const records = items.map((item): SourceRecord => ({
      id: String(item[idKey] ?? item.AccountID ?? JSON.stringify(item)),
      modified: item.UpdatedDateUTC ? item.UpdatedDateUTC : undefined,
      fields: flat(item),
      lines: item.JournalLines ? item.JournalLines.map((l: any) => ({ ...flat(l), amount: String(l.NetAmount ?? l.GrossAmount ?? 0) })) : undefined,
    }));
    return sinceCursor(records, ctx.cursor);
  },
};

export const ADAPTERS: Record<string, Adapter> = { files, zoho, sheets, odata, tally, market, feed, pdf, quickbooks, xero };
