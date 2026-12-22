import { describe, expect, it } from 'vitest';
import { buildSamples } from '../../data/samples';
import { addDays, addYears, assess, daysBetween, evaluateRequirement, extractRequirements, findQuote, fixabilityOf, isDay } from '..';
import type { Evidence, Requirement, Tender } from '..';

const TODAY = '2026-12-22';
const DEADLINE = addDays(TODAY, 14);
const req = (over: Partial<Requirement>): Requirement => ({
  id: 'r', title: 'R', quote: 'Something must be provided.', type: 'DOCUMENT', evidenceType: 'x', mandatory: true, state: 'CONFIRMED', source: 'PERSON', ...over,
});
const ev = (over: Partial<Evidence>): Evidence => ({ id: 'e', type: 'x', name: 'E', ...over });
const status = (r: Partial<Requirement>, e: Evidence[]) => evaluateRequirement(req(r), e, TODAY, DEADLINE).status;
const tender = (requirements: Requirement[], deadline = DEADLINE): Tender => ({ id: 't', name: 'T', buyer: 'B', deadline, text: '', requirements });
const resolve = (t: Tender): Tender => ({
  ...t,
  requirements: t.requirements.map((r) => (r.type === 'MANUAL' ? { ...r, resolution: { outcome: 'MET', note: '', at: TODAY } } : r)),
});

describe.each(['2026-12-22', '2027-01-05', '2027-02-03', '2028-02-29'])('sample tenders loaded on %s', (today) => {
  const { tenders: [a, b], evidence } = buildSamples(today, 'x');

  it('Tender A: 8 met, 1 expiring, 1 gap, 2 unclear, clarify first', () => {
    const r = assess(a, evidence, today);
    expect(a.requirements).toHaveLength(12);
    expect(r.counts).toEqual({ MET: 8, EXPIRES_TOO_SOON: 1, GAP: 1, UNCLEAR: 2 });
    expect(r.verdict).toBe('CLARIFY_FIRST');
    expect(r.daysLeft).toBe(14);
  });
  it('Tender A moves to FIX THEN BID, then READY', () => {
    const cleared = resolve(a);
    expect(assess(cleared, evidence, today).verdict).toBe('FIX_THEN_BID');
    const fixed = [
      ...evidence.map((e) => (e.type === 'insurance' ? { ...e, expiry: addDays(today, 365) } : e)),
      ev({ id: 'ca', type: 'accountant-certificate' }),
    ];
    expect(assess(cleared, fixed, today).verdict).toBe('READY');
    expect(assess(a, fixed, today).verdict).toBe('CLARIFY_FIRST');
  });
  it('Tender B: do not bid, even with an unclear item', () => {
    const r = assess(b, evidence, today);
    expect(r.counts).toEqual({ MET: 6, EXPIRES_TOO_SOON: 0, GAP: 1, UNCLEAR: 1 });
    expect(r.verdict).toBe('DO_NOT_BID');
    expect(r.explanation).toBe('ISO 27001 certificate needs 45 days, but only 14 are left.');
  });
  it('every sample quote is really in its tender', () => {
    for (const t of [a, b]) for (const r of t.requirements) expect(findQuote(t.text, r.quote)).toBeTruthy();
  });
});

describe('expiry', () => {
  it('accepts expiry exactly on the deadline and rejects one day earlier', () => {
    expect(status({ type: 'VALID_ON_DATE' }, [ev({ expiry: DEADLINE })])).toBe('MET');
    expect(status({ type: 'VALID_ON_DATE' }, [ev({ expiry: addDays(DEADLINE, -1) })])).toBe('EXPIRES_TOO_SOON');
  });
  it('uses the newest document', () => {
    expect(status({ type: 'VALID_ON_DATE' }, [ev({ expiry: TODAY }), ev({ id: 'e2', expiry: addDays(DEADLINE, 9) })])).toBe('MET');
  });
  it('is unclear without a date and a gap without a document', () => {
    expect(status({ type: 'VALID_ON_DATE' }, [ev({})])).toBe('UNCLEAR');
    expect(status({ type: 'VALID_ON_DATE' }, [])).toBe('GAP');
  });
  it('an expired plain document is not accepted', () => {
    expect(status({ type: 'DOCUMENT' }, [ev({ expiry: TODAY })])).toBe('EXPIRES_TOO_SOON');
  });
});

describe('amounts and counts', () => {
  const r = { type: 'MIN_VALUE' as const, minValue: 500, currency: 'USD' };
  it('compares only the same currency', () => {
    expect(status(r, [ev({ value: 500, currency: 'USD' })])).toBe('MET');
    expect(status(r, [ev({ value: 499.99, currency: 'USD' })])).toBe('GAP');
    expect(status(r, [ev({ value: 9e9, currency: 'INR' })])).toBe('UNCLEAR');
    expect(status(r, [ev({ value: 900 })])).toBe('UNCLEAR');
  });
  it('counts only projects inside the window', () => {
    const c = { type: 'MIN_COUNT' as const, minCount: 2, windowYears: 5 };
    const old = ev({ id: 'o', completedOn: addDays(addYears(DEADLINE, -5), -1) });
    const edge = ev({ id: 'g', completedOn: addYears(DEADLINE, -5) });
    const recent = ev({ id: 'n', completedOn: addYears(TODAY, -1) });
    expect(status(c, [old, recent])).toBe('GAP');
    expect(status(c, [edge, recent])).toBe('MET');
    expect(status(c, [recent, ev({ id: 'u' })])).toBe('UNCLEAR');
    expect(status(c, [recent, ev({ id: 'f', completedOn: addDays(DEADLINE, 1) })])).toBe('GAP');
  });
});

describe('fixability and verdict', () => {
  it('repair time equal to days left is fixable, one more is not', () => {
    expect(fixabilityOf(14, 14)).toBe('FIXABLE');
    expect(fixabilityOf(15, 14)).toBe('NOT_FIXABLE');
    expect(fixabilityOf(undefined, 14)).toBe('UNKNOWN');
  });
  it('an unknown repair time never becomes ready or fixable', () => {
    expect(assess(tender([req({})]), [], TODAY).verdict).toBe('CLARIFY_FIRST');
  });
  it('optional requirements never block', () => {
    expect(assess(tender([req({ mandatory: false, repairDays: 99 }), req({ id: 'k', evidenceType: 'y' })]), [ev({ type: 'y' })], TODAY).verdict).toBe('READY');
  });
  it('unreviewed suggestions prevent READY', () => {
    const r = assess(tender([req({}), req({ id: 'd', state: 'DRAFT' })]), [ev({})], TODAY);
    expect(r.verdict).toBe('CLARIFY_FIRST');
    expect(r.findings).toHaveLength(1);
  });
  it('handles no requirements and a passed deadline', () => {
    expect(assess(tender([]), [], TODAY).verdict).toBe('NOT_CHECKED');
    expect(assess(tender([req({})], addDays(TODAY, -1)), [ev({})], TODAY).verdict).toBe('CLOSED');
  });
  it('a person can decide a requirement is not met', () => {
    const r = req({ type: 'MANUAL', repairDays: 60, resolution: { outcome: 'NOT_MET', note: 'no office', at: TODAY } });
    expect(assess(tender([r]), [], TODAY).verdict).toBe('DO_NOT_BID');
  });
});

describe('quotes', () => {
  const text = 'The bidder must hold   an ISO 27001\ncertificate. Turnover must be at least USD 500,000.';
  it('accepts spacing differences only', () => {
    expect(findQuote(text, 'must hold an ISO 27001 certificate')).toBeTruthy();
    expect(findQuote(text, 'must hold an ISO 9001 certificate')).toBeUndefined();
    expect(findQuote(text, 'Turnover must be at least USD 50,000')).toBeUndefined();
    expect(findQuote(text, 'must')).toBeUndefined();
    expect(findQuote(text, '')).toBeUndefined();
  });
});

describe('suggesting requirements from text', () => {
  it('re-reads both samples and finds every requirement with the same type', () => {
    for (const t of buildSamples(TODAY, 'x').tenders) {
      const found = extractRequirements(t.text);
      expect(found.map((f) => [f.quote, f.type])).toEqual(t.requirements.map((r) => [r.quote, r.type]));
      expect(found.every((f) => findQuote(t.text, f.quote))).toBe(true);
    }
  });
  it('reads amounts, windows and optional wording', () => {
    const [a, b, c] = extractRequirements('1.1 Turnover must be at least INR 2.5 crore.\n(b) At least 4 similar contracts in the past 3 years are required.\nISO 9001 certification is desirable.');
    expect(a).toMatchObject({ type: 'MIN_VALUE', currency: 'INR', minValue: 25_000_000 });
    expect(b).toMatchObject({ type: 'MIN_COUNT', minCount: 4, windowYears: 3 });
    expect(c.mandatory).toBe(false);
  });
  it('ignores text that is not a requirement', () => {
    expect(extractRequirements('Welcome to our tender.\nThe hospital opened in 1980.')).toEqual([]);
  });
});

describe('dates', () => {
  it('rejects impossible dates and handles leap days', () => {
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('22/12/2026')).toBe(false);
    expect(addYears('2028-02-29', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});
