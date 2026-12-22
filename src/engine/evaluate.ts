import { addDays, addYears, daysBetween } from './dates';
import type { Assessment, Day, Evidence, Finding, Fixability, Requirement, Status, Tender } from './types';
import { decideVerdict } from './verdict';

type Check = { status: Status; reason: string; evidenceIds?: string[] };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const money = (n: number, currency?: string) => `${currency ? `${currency} ` : ''}${n.toLocaleString('en-US')}`;

function checkExpiry(items: Evidence[], deadline: Day): Check {
  if (items.length === 0) return { status: 'GAP', reason: 'No evidence of this type has been added.' };
  const dated = items.filter((e) => e.expiry).sort((a, b) => (a.expiry! < b.expiry! ? 1 : -1));
  const best = dated[0];
  if (best && best.expiry! >= deadline) {
    return { status: 'MET', reason: `${best.name} is valid until ${best.expiry}, on or after the deadline.`, evidenceIds: [best.id] };
  }
  const undated = items.find((e) => !e.expiry);
  if (undated) {
    return { status: 'UNCLEAR', reason: `${undated.name} has no expiry date, so its validity can't be checked.`, evidenceIds: [undated.id] };
  }
  const early = daysBetween(best.expiry!, deadline);
  return {
    status: 'EXPIRES_TOO_SOON',
    reason: `${best.name} expires on ${best.expiry}, ${plural(early, 'day')} before the deadline.`,
    evidenceIds: [best.id],
  };
}

function checkValue(req: Requirement, items: Evidence[]): Check {
  if (req.minValue === undefined) return { status: 'UNCLEAR', reason: 'The minimum amount has not been set.' };
  if (items.length === 0) return { status: 'GAP', reason: 'No evidence of this type has been added.' };
  const valued = items.filter((e) => e.value !== undefined);
  if (valued.length === 0) return { status: 'UNCLEAR', reason: 'The evidence has no amount to compare.', evidenceIds: items.map((e) => e.id) };
  const comparable = valued.filter((e) => (e.currency ?? '') === (req.currency ?? ''));
  if (comparable.length === 0) {
    return {
      status: 'UNCLEAR',
      reason: `The tender asks for ${req.currency ?? 'an amount without a currency'} but the evidence is in ${valued[0].currency ?? 'no stated currency'}. Currencies are not converted automatically.`,
      evidenceIds: valued.map((e) => e.id),
    };
  }
  const best = comparable.reduce((a, b) => (b.value! > a.value! ? b : a));
  const met = best.value! >= req.minValue;
  return {
    status: met ? 'MET' : 'GAP',
    reason: `${best.name} shows ${money(best.value!, best.currency)}; the minimum is ${money(req.minValue, req.currency)}.`,
    evidenceIds: [best.id],
  };
}

function checkCount(req: Requirement, items: Evidence[], deadline: Day): Check {
  if (req.minCount === undefined) return { status: 'UNCLEAR', reason: 'The minimum number has not been set.' };
  const from = req.windowYears ? addYears(deadline, -req.windowYears) : undefined;
  const inside = from ? items.filter((e) => e.completedOn && e.completedOn >= from && e.completedOn <= deadline) : items;
  const undated = from ? items.filter((e) => !e.completedOn) : [];
  const window = from ? ` completed since ${from}` : '';
  const reason = `${inside.length} of ${req.minCount} required${window}.`;
  const evidenceIds = inside.map((e) => e.id);
  if (inside.length >= req.minCount) return { status: 'MET', reason, evidenceIds };
  if (inside.length + undated.length >= req.minCount) {
    return { status: 'UNCLEAR', reason: `${reason} ${plural(undated.length, 'more item')} without a completion date.`, evidenceIds };
  }
  const outside = items.length - inside.length - undated.length;
  return { status: 'GAP', reason: outside ? `${reason} ${plural(outside, 'item')} outside the time window not counted.` : reason, evidenceIds };
}

function checkDocument(items: Evidence[], deadline: Day): Check {
  if (items.length === 0) return { status: 'GAP', reason: 'No evidence of this type has been added.' };
  const usable = items.find((e) => !e.expiry || e.expiry >= deadline);
  if (usable) return { status: 'MET', reason: `${usable.name} is on file.`, evidenceIds: [usable.id] };
  return checkExpiry(items, deadline);
}

function check(req: Requirement, evidence: Evidence[], deadline: Day): Check {
  if (req.resolution) {
    const { outcome, note } = req.resolution;
    return {
      status: outcome === 'MET' ? 'MET' : 'GAP',
      reason: `Your team decided this is ${outcome === 'MET' ? 'met' : 'not met'}${note ? `: ${note}` : '.'}`,
    };
  }
  const items = evidence.filter((e) => e.type === req.evidenceType);
  switch (req.type) {
    case 'VALID_ON_DATE': return checkExpiry(items, deadline);
    case 'MIN_VALUE': return checkValue(req, items);
    case 'MIN_COUNT': return checkCount(req, items, deadline);
    case 'DOCUMENT': return checkDocument(items, deadline);
    case 'MANUAL': return { status: 'UNCLEAR', reason: 'The wording has no measurable test. A person must decide or ask the buyer.' };
  }
}

export function fixabilityOf(repairDays: number | undefined, daysLeft: number): Fixability {
  if (repairDays === undefined) return 'UNKNOWN';
  return repairDays <= daysLeft ? 'FIXABLE' : 'NOT_FIXABLE';
}

export function evaluateRequirement(req: Requirement, evidence: Evidence[], today: Day, deadline: Day): Finding {
  const result = check(req, evidence, deadline);
  const finding: Finding = {
    requirementId: req.id,
    title: req.title,
    quote: req.quote,
    mandatory: req.mandatory,
    type: req.type,
    status: result.status,
    reason: result.reason,
    evidenceIds: result.evidenceIds ?? [],
  };
  if (result.status === 'GAP' || result.status === 'EXPIRES_TOO_SOON') {
    finding.fixability = fixabilityOf(req.repairDays, daysBetween(today, deadline));
    if (req.repairDays !== undefined) {
      finding.repairDays = req.repairDays;
      finding.startBy = addDays(deadline, -req.repairDays);
    }
  }
  if (result.status === 'UNCLEAR') {
    finding.question = req.question ?? `Please clarify how "${req.quote}" will be assessed and what evidence you will accept.`;
  }
  return finding;
}

export function assess(tender: Tender, evidence: Evidence[], today: Day): Assessment {
  const confirmed = tender.requirements.filter((r) => r.state === 'CONFIRMED');
  const drafts = tender.requirements.length - confirmed.length;
  const findings = confirmed.map((r) => evaluateRequirement(r, evidence, today, tender.deadline));
  const counts: Record<Status, number> = { MET: 0, GAP: 0, EXPIRES_TOO_SOON: 0, UNCLEAR: 0 };
  findings.forEach((f) => { counts[f.status] += 1; });
  const daysLeft = daysBetween(today, tender.deadline);
  return {
    tenderId: tender.id,
    today,
    deadline: tender.deadline,
    daysLeft,
    ...decideVerdict(findings, daysLeft, drafts),
    findings,
    counts,
    drafts,
  };
}
