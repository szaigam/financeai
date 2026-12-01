import type { Queryable } from '../../db/db.js';

/** Lower case, "&" as "and", everything else that is not a letter or digit as a space, padded for whole-word tests. */
export const wordsOf = (s: string) => ` ${(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()} `;

export interface Classification {
  subtype: string;
  /** The account class the file's own account type names, when it names one. */
  classCode: string | null;
  /** The wording rule that chose the kind, or null when the class's default was taken. */
  phrase: string | null;
  controlRole: string | null;
  /** The file's account type and the wording name the same kind of account. */
  agreed: boolean;
}

/**
 * Says what kind of account a line is from its name and, when the file gives one, its account type. The type narrows
 * the kinds the line can be (account_classes, account_class_subtypes, account_class_aliases); the wording rules
 * (statement_line_rules) then choose within it, a phrase matching from the start of a word, so "rent" is not found in
 * "current". An account code alone never decides anything. Null when neither says.
 */
export async function accountClassifier(db: Queryable) {
  const [rules, classes, allowed, aliases, subtypes] = await Promise.all([
    db.query('SELECT phrase, subtype_code, control_role FROM statement_line_rules ORDER BY priority, LENGTH(phrase) DESC'),
    db.query('SELECT code, statement, balance_side, default_subtype FROM account_classes'),
    db.query('SELECT class_code, subtype_code FROM account_class_subtypes'),
    db.query('SELECT phrase, class_code FROM account_class_aliases'),
    db.query('SELECT code, label, statement FROM account_subtypes'),
  ]);
  const kinds = new Map<string, Set<string>>();
  for (const a of allowed) kinds.set(a.class_code, (kinds.get(a.class_code) ?? new Set()).add(a.subtype_code));
  const classByCode = new Map(classes.map((c: any) => [c.code as string, c]));
  const phrases = rules.map((r: any) => ({ ...r, words: wordsOf(r.phrase).trimEnd() }));
  const aliasWords = aliases.map((a: any) => ({ words: wordsOf(a.phrase), code: a.class_code as string })).sort((a: any, b: any) => b.words.length - a.words.length);
  // A type written as a kind of account itself (CASH, Other current assets) is taken as that kind.
  const subtypeByWords = new Map<string, string>();
  for (const s of subtypes) { subtypeByWords.set(wordsOf(s.code.replace(/_/g, ' ')), s.code); subtypeByWords.set(wordsOf(s.label), s.code); }
  const statementOf = new Map<string, string>(subtypes.map((s: any) => [s.code, s.statement]));

  const classOf = (type: string | null | undefined) => {
    if (!type?.trim()) return null;
    const w = wordsOf(type);
    if (classByCode.has(type.trim().toUpperCase().replace(/[^A-Z]+/g, '_'))) return type.trim().toUpperCase().replace(/[^A-Z]+/g, '_');
    return aliasWords.find((a: any) => a.words === w)?.code ?? aliasWords.find((a: any) => w.includes(a.words))?.code ?? null;
  };
  const subtypesOf = (classCode: string | null) => (classCode ? kinds.get(classCode) ?? null : null);

  return {
    classOf,
    subtypesOf,
    /**
     * statement (PL or BS) limits the kinds to that statement's: a balance sheet's "Building, net of depreciation" is a
     * fixed asset, not the depreciation expense its wording also names. A trial balance (TB) holds both, so no limit.
     */
    classify(name: string, type?: string | null, statement?: string | null): Classification | null {
      const onStatement = (subtype: string) => !statement || statement === 'TB' || statementOf.get(subtype) === statement;
      const direct = type ? subtypeByWords.get(wordsOf(type)) : undefined;
      const classCode = classOf(type);
      const within = subtypesOf(classCode);
      const w = wordsOf(name);
      const rule = phrases.find((r: any) => w.includes(r.words) && onStatement(r.subtype_code) && (!within || within.has(r.subtype_code)) && (!direct || r.subtype_code === direct));
      if (rule) return { subtype: rule.subtype_code, classCode, phrase: rule.phrase, controlRole: rule.control_role ?? null, agreed: Boolean(classCode || direct) };
      if (direct) return { subtype: direct, classCode, phrase: null, controlRole: null, agreed: false };
      if (classCode) return { subtype: classByCode.get(classCode)!.default_subtype, classCode, phrase: null, controlRole: null, agreed: false };
      return null;
    },
    /** The side a balance of the class normally sits on, for spotting an abnormal balance. */
    balanceSide: (classCode: string | null) => (classCode ? (classByCode.get(classCode)?.balance_side as 'DEBIT' | 'CREDIT' | undefined) ?? null : null),
  };
}

export type AccountClassifier = Awaited<ReturnType<typeof accountClassifier>>;
