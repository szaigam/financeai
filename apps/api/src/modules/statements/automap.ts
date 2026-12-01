import type { Actor } from '../../auth/auth.js';
import { type Queryable, timestamp } from '../../db/db.js';
import { audit } from '../../ledger/entities.js';
import { accountClassifier } from './classify.js';
import { methodsNeedingReview, saveMapping } from './mapping-store.js';
import { meaningReader } from './meanings.js';
import { lineKey } from './spreadsheet.js';

/** "1010 Cash and Cash Equivalents" → code 1010 and the name; a line without a leading code keeps its whole label. */
export function splitCode(label: string) {
  const m = label.trim().match(/^([0-9][0-9A-Za-z.\-/]{0,31})\s+(.+)$/);
  return m ? { code: m[1], name: m[2].trim() } : { code: null, name: label.trim() };
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** The next free code after the highest numbered account of the kind, or from the start of the kind's range. */
function nextCodeFor(subtype: string, accounts: any[], taken: Set<string>, start: number | null) {
  const numbers = accounts.filter((a) => a.subtype === subtype && /^\d+$/.test(a.code)).map((a) => Number(a.code));
  if (!numbers.length && start === null) return `UP${String(taken.size + 1).padStart(4, '0')}`;
  let next = numbers.length ? Math.max(...numbers) + 1 : start!;
  while (taken.has(String(next))) next++;
  return String(next);
}

export interface AutoMapResult {
  mapped: number; created: { code: string; name: string; subtype: string }[]; unmatched: string[];
  /** Lines mapped by a method that needs a person to confirm it (mapping_methods.needs_review); the upload waits for them. */
  to_review: number;
}

/**
 * Maps each unmapped line of an upload to an account, in this order: an account of the same name; the account holding the
 * role a rule names (retained earnings); an account with the same code, the same kind and a word of its name in common; otherwise a
 * new account with the file's own code and name. The account type a trial balance states limits each step to accounts of
 * that class (accountClassifier). Lines neither the wording nor the type recognises are left for a person. Every choice is saved as
 * the company's mapping with the method that found it. A method marked needs_review (mapping_methods) leaves the mapping
 * waiting for a person, so an uncertain match is never posted unseen; confirmed mappings serve the next upload.
 */
export async function autoMap(db: Queryable, actor: Actor, upload: { id: string; entity_id: string } | Record<string, any>, kindCode: string): Promise<AutoMapResult> {
  const [kind] = await db.query('SELECT code, statement FROM statement_kinds WHERE code = ?', [kindCode]);
  const result: AutoMapResult = { mapped: 0, created: [], unmatched: [], to_review: 0 };
  if (!kind?.statement) return result;
  const [lines, saved, patterns, accounts, controls] = await Promise.all([
    db.query('SELECT line_key, label, source_type FROM statement_import_lines WHERE import_id = ? AND kind_code = ? ORDER BY line_no', [upload.id, kindCode]),
    db.query('SELECT line_key, account_id FROM statement_line_maps WHERE entity_id = ? AND kind_code = ?', [upload.entity_id, kindCode]),
    db.query('SELECT pattern FROM statement_total_patterns'),
    db.query(`SELECT a.id, a.code, a.name, a.subtype, s.statement, a.cash_flow_tag, s.default_cash_flow_tag FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? AND a.is_active = 1 ORDER BY a.code`, [actor.tenantId]),
    db.query(`SELECT c.account_id, c.role_code, r.subledger_only FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ?`, [actor.tenantId]),
  ]);
  const readMeaning = await meaningReader(db);
  const classifier = await accountClassifier(db);
  const subtypes = new Map((await db.query('SELECT code, statement, default_cash_flow_tag, code_start FROM account_subtypes')).map((s) => [s.code, s]));
  const done = new Set(saved.map((m) => m.line_key));
  const fits = (statement: string) => kind.statement === 'TB' || statement === kind.statement;
  // A control account belongs to its process (projects, payroll, consolidation), so an uploaded line never lands on one by code.
  const controlled = new Set(controls.map((c) => c.account_id));
  const words = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length >= 4));
  const shareWord = (a: string, b: string) => { const wa = words(a); return [...words(b)].some((w) => wa.has(w)); };
  const canCreate = actor.permissions.includes('accounts.manage');
  const codes = new Set(accounts.map((a) => a.code));

  const review = await methodsNeedingReview(db);
  const save = async (key: string, treatment: string, accountId: string | null, method: string) => {
    await saveMapping(db, actor, { entityId: upload.entity_id, kindCode, lineKey: key, treatment, accountId, method, importId: upload.id }, review);
    result.mapped++;
    if (review.has(method)) result.to_review++;
  };

  for (const line of lines) {
    if (done.has(line.line_key)) continue;
    const { code, name } = splitCode(line.label);
    const plain = norm(name);
    // A count of shares is a memo line on an income or cash flow statement ("Shares outstanding"); on a balance sheet or
    // trial balance "Common shares" is share capital, an equity account to post.
    const shareCount = (kindCode === 'INCOME' || kindCode === 'CASH_FLOW') && /\bshares\b|share\s*count/i.test(name);
    const isMemoOrRatio = shareCount || /%|percent|margin\s*\(|\bas\s+a\s+%|\bper\s+share\b|\beps\b|\bratio\b/i.test(name) || patterns.some((p) => lineKey(name).startsWith(p.pattern))
      // A total or result line (profit before tax, total assets) is checked against, never posted.
      || Boolean(readMeaning(kindCode, line.line_key)?.is_total);
    if (isMemoOrRatio) { await save(line.line_key, 'IGNORE', null, 'TOTAL_OR_MEMO'); continue; }
    // The account type the file states (a trial balance's "Account Type" column) narrows what the line can be, so an
    // account of the same name but of another class is not taken, and the wording chooses only within the class.
    const classCode = classifier.classOf(line.source_type);
    const within = classifier.subtypesOf(classCode);
    const same = accounts.find((a) => norm(a.name) === plain && fits(a.statement) && (!within || within.has(a.subtype)));
    if (same) { await save(line.line_key, 'ACCOUNT', same.id, 'EXACT_NAME'); continue; }
    const found = classifier.classify(name, line.source_type, kind.statement);
    const subtype = found ? subtypes.get(found.subtype) : null;
    if (!found || !subtype || !fits(subtype.statement)) { result.unmatched.push(line.label); continue; }
    if (found.controlRole) {
      const role = controls.find((c) => c.role_code === found.controlRole);
      if (role) { await save(line.line_key, 'ACCOUNT', role.account_id, 'CONTROL_ROLE'); continue; }
    }
    const byCode = code ? accounts.find((a) => a.code === code && a.subtype === found.subtype && !controlled.has(a.id) && shareWord(a.name, name)) : null;
    if (byCode) { await save(line.line_key, 'ACCOUNT', byCode.id, 'CODE_AND_WORD'); continue; }
    if (!canCreate) { result.unmatched.push(line.label); continue; }
    // The file's own code where it is free, else the same code with a suffix. A line without a code takes the next number
    // after the highest code of its kind, so a new revenue account sits beside the other revenue accounts.
    let newCode = code ?? nextCodeFor(found.subtype, accounts, codes, subtype.code_start ?? null);
    for (let n = 1; codes.has(newCode); n++) newCode = `${code ?? newCode.replace(/-\d+$/, '')}-${n}`;
    const id = crypto.randomUUID();
    await db.run('INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id, actor.tenantId, newCode.slice(0, 32), name.slice(0, 160), found.subtype, subtype.default_cash_flow_tag, timestamp(),
    ]);
    codes.add(newCode);
    accounts.push({ id, code: newCode, name, subtype: found.subtype, statement: subtype.statement, default_cash_flow_tag: subtype.default_cash_flow_tag });
    result.created.push({ code: newCode, name, subtype: found.subtype });
    // Where the file's account type and the wording agree on the kind, the new account is as sure as a matching name;
    // a kind taken from one of them alone waits for a person.
    await save(line.line_key, 'ACCOUNT', id, found.agreed && found.phrase ? 'TYPE_AND_WORDING' : 'NEW_ACCOUNT');
  }
  if (result.mapped || result.created.length) {
    await audit(db, actor, 'statements.auto_mapped', 'statement_import', upload.id, { kind: kindCode, mapped: result.mapped, created: result.created.map((c) => c.code), unmatched: result.unmatched.length, to_review: result.to_review });
  }
  return result;
}
