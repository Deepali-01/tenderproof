import type { Requirement } from './types';

export type Suggestion = Omit<Requirement, 'id' | 'state' | 'source'>;

const OBLIGATION = /\b(must|shall|required|requires?|mandatory|minimum|at least|compulsory)\b/i;
const OPTIONAL = /\b(desirable|preferred|optional|advantage(ous)?|should)\b/i;
const VAGUE = /\b(adequate|suitable|appropriate|reasonable|sufficient|satisfactory|good standing)\b/i;

const KINDS: [RegExp, string, string][] = [
  [/insur/i, 'insurance', 'Insurance'],
  [/iso\s?\/?(iec)?\s?27001/i, 'iso-27001', 'ISO 27001 certificate'],
  [/iso\s?9001/i, 'iso-9001', 'ISO 9001 certificate'],
  [/turnover|revenue/i, 'turnover', 'Annual turnover'],
  [/accountant/i, 'accountant-certificate', "Accountant's certificate"],
  [/similar (projects|contracts|works?)|completed (projects|contracts)/i, 'project', 'Similar projects'],
  [/bank/i, 'bank-letter', 'Bank letter'],
  [/safety/i, 'safety-policy', 'Safety policy'],
  [/tax/i, 'tax-certificate', 'Tax certificate'],
  [/declaration/i, 'declaration', 'Signed declaration'],
  [/reference/i, 'reference', 'Client references'],
  [/registration|registered|incorporat/i, 'registration', 'Company registration'],
];

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUM = `(\\d+|${Object.keys(WORDS).join('|')})`;
const toNumber = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);

function readMoney(line: string): { minValue: number; currency: string } | undefined {
  const m = line.match(/\b(USD|EUR|GBP|INR|AUD|CAD|SGD)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(million|lakh|crore))?/i);
  if (!m) return undefined;
  const scale = { million: 1e6, lakh: 1e5, crore: 1e7 }[(m[3] ?? '').toLowerCase()] ?? 1;
  return { currency: m[1].toUpperCase(), minValue: Math.round(Number(m[2].replace(/,/g, '')) * scale * 100) / 100 };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** Turns one exact sentence from the tender into a suggested requirement. */
export function describe(quote: string): Suggestion {
  const kind = KINDS.find(([re]) => re.test(quote));
  const title = kind?.[2] ?? quote.split(/\s+/).slice(0, 7).join(' ').replace(/[.,;:]$/, '');
  const base: Suggestion = {
    title,
    quote,
    type: 'DOCUMENT',
    evidenceType: kind?.[1] ?? (slug(title) || 'other'),
    mandatory: !(OPTIONAL.test(quote) && !/\b(must|shall|mandatory|compulsory)\b/i.test(quote)),
  };
  const amount = readMoney(quote);
  if (amount && kind?.[1] === 'turnover') return { ...base, type: 'MIN_VALUE', ...amount };
  const count = quote.match(new RegExp(`(?:at least|minimum(?: of)?)\\s+${NUM}\\b`, 'i'));
  if (count && (kind?.[1] === 'project' || kind?.[1] === 'reference')) {
    const years = quote.match(new RegExp(`(?:last|past|previous)\\s+${NUM}\\s+years?`, 'i'));
    return { ...base, type: 'MIN_COUNT', minCount: toNumber(count[1]), ...(years ? { windowYears: toNumber(years[1]) } : {}) };
  }
  if (VAGUE.test(quote)) {
    const word = quote.match(VAGUE)![0].toLowerCase();
    return { ...base, title: kind ? base.title : title, type: 'MANUAL', question: `What will you accept as "${word}" in: "${quote}"?` };
  }
  if (/\bvalid\b|\bexpir|\bin force\b|\bcurrent\b/i.test(quote)) return { ...base, type: 'VALID_ON_DATE' };
  return base;
}

/** Finds sentences that look like requirements. These are only suggestions. */
export function extractRequirements(text: string): Suggestion[] {
  const seen = new Set<string>();
  return text
    .split(/\r?\n|(?<=[.;])\s+(?=[A-Z(\d])/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\(?\d+(?:\.\d+)*[.)]?|\(?[a-z][.)])\s+/i, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 12 && line.length <= 600 && (OBLIGATION.test(line) || OPTIONAL.test(line)))
    .filter((line) => !seen.has(line) && seen.add(line))
    .slice(0, 60)
    .map(describe);
}
