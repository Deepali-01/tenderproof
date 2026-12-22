import { randomUUID } from 'crypto';
import { buildSamples } from '../data/samples';
import { assess, describe, extractRequirements, findQuote, isDay, toDay } from '../engine';
import type { Assessment, Evidence, Requirement, RequirementType, Tender } from '../engine';
import { UserError } from './errors';
import { createTasks, taskStatuses, type CreateResult, type TaskStatus } from './jira';
import { getEvidence, getTender, getTenders, removeTender, saveEvidence, saveTender } from './store';

const TYPES: RequirementType[] = ['VALID_ON_DATE', 'MIN_VALUE', 'MIN_COUNT', 'DOCUMENT', 'MANUAL'];
const MAX_TEXT = 30_000;
const MAX_REQUIREMENTS = 80;

/** The calendar day in UTC. */
export const today = () => toDay(new Date());
const newId = () => randomUUID().slice(0, 8);

export interface TenderView { tender: Tender; assessment: Assessment; evidence: Evidence[]; tasks: TaskStatus[] }
export interface TenderSummary { id: string; name: string; deadline: string; verdict: Assessment['verdict'] }

const text = (value: unknown, label: string, max = 200): string => {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) throw new UserError(`${label} is required.`);
  if (clean.length > max) throw new UserError(`${label} is too long (limit ${max} characters).`);
  return clean;
};
const day = (value: unknown, label: string): string => {
  if (!isDay(value)) throw new UserError(`${label} must be a valid date.`);
  return value;
};
const optionalNumber = (value: unknown, label: string, whole = false): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || (whole && !Number.isInteger(n))) throw new UserError(`${label} must be a ${whole ? 'whole ' : ''}number of 0 or more.`);
  return n;
};
const drop = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

async function need(id: unknown): Promise<Tender> {
  const tender = typeof id === 'string' ? await getTender(id) : undefined;
  if (!tender) throw new UserError('That tender no longer exists. Refresh the page.');
  return tender;
}
function needRequirement(tender: Tender, id: unknown): Requirement {
  const found = tender.requirements.find((r) => r.id === id);
  if (!found) throw new UserError('That requirement no longer exists. Refresh the page.');
  return found;
}

export async function listTenders(): Promise<TenderSummary[]> {
  const [tenders, evidence] = await Promise.all([getTenders(), getEvidence()]);
  return tenders.map((t) => ({ id: t.id, name: t.name, deadline: t.deadline, verdict: assess(t, evidence, today()).verdict }));
}

export async function viewTender(id: unknown): Promise<TenderView> {
  const tender = await need(id);
  const evidence = await getEvidence();
  const assessment = assess(tender, evidence, today());
  const tasks = await taskStatuses(tender.id, tender.requirements.map((r) => r.id)).catch(() => []);
  return { tender, assessment, evidence, tasks };
}

export async function loadSamples(): Promise<TenderSummary[]> {
  const { tenders, evidence } = buildSamples(today(), newId());
  for (const old of await getTenders()) if (old.isSample) await removeTender(old.id);
  const own = (await getEvidence()).filter((e) => !e.id.startsWith('ev-') && !e.forSample);
  await saveEvidence([...evidence, ...own]);
  for (const tender of tenders) await saveTender(tender);
  return listTenders();
}

export async function addTender(input: Record<string, unknown>): Promise<string> {
  const body = text(input.text, 'Tender text', MAX_TEXT);
  const tender: Tender = {
    id: `t-${newId()}`,
    name: text(input.name, 'Tender name', 120),
    buyer: text(input.buyer, 'Buyer', 120),
    deadline: day(input.deadline, 'Deadline'),
    text: body,
    requirements: extractRequirements(body).map((s) => ({ ...s, id: newId(), state: 'DRAFT', source: 'RULES' })),
  };
  await saveTender(tender);
  return tender.id;
}

export async function deleteTender(id: unknown): Promise<void> {
  await removeTender((await need(id)).id);
}

/** Adds a DRAFT only when the quote is really in the tender. */
export async function suggestRequirement(tender: Tender, quote: unknown, title: unknown, source: 'AGENT' | 'PERSON'): Promise<{ requirement: Requirement; duplicate: boolean }> {
  const exact = findQuote(tender.text, typeof quote === 'string' ? quote : '');
  if (!exact) throw new UserError('Rejected: that quote is not in the tender text. Copy the exact words, at least 12 characters.');
  const same = tender.requirements.find((r) => r.quote === exact);
  if (same) return { requirement: same, duplicate: true };
  if (tender.requirements.length >= MAX_REQUIREMENTS) throw new UserError(`A tender can have at most ${MAX_REQUIREMENTS} requirements.`);
  const suggestion = describe(exact);
  const requirement: Requirement = {
    ...suggestion,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : suggestion.title,
    id: newId(),
    state: 'DRAFT',
    source,
  };
  await saveTender({ ...tender, requirements: [...tender.requirements, requirement] });
  return { requirement, duplicate: false };
}

export async function addRequirement(tenderId: unknown, quote: unknown): Promise<void> {
  const { duplicate } = await suggestRequirement(await need(tenderId), quote, undefined, 'PERSON');
  if (duplicate) throw new UserError('That requirement is already in the list.');
}

/** Saving the review form is the person's confirmation. */
export async function confirmRequirement(tenderId: unknown, requirementId: unknown, input: Record<string, unknown>): Promise<void> {
  const tender = await need(tenderId);
  const current = needRequirement(tender, requirementId);
  const type = TYPES.find((t) => t === input.type);
  if (!type) throw new UserError('Choose how this requirement is checked.');
  const next: Requirement = drop({
    id: current.id,
    quote: current.quote,
    source: current.source,
    question: current.question,
    resolution: type === current.type ? current.resolution : undefined,
    title: text(input.title, 'Title', 120),
    type,
    evidenceType: text(input.evidenceType, 'Evidence type', 60).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    mandatory: input.mandatory !== false,
    state: 'CONFIRMED' as const,
    repairDays: optionalNumber(input.repairDays, 'Days needed to fix', true),
    ...(type === 'MIN_VALUE' ? {
      minValue: optionalNumber(input.minValue, 'Minimum amount'),
      currency: typeof input.currency === 'string' ? input.currency.trim().toUpperCase().slice(0, 3) : undefined,
    } : {}),
    ...(type === 'MIN_COUNT' ? {
      minCount: optionalNumber(input.minCount, 'Minimum number', true),
      windowYears: optionalNumber(input.windowYears, 'Years', true) || undefined,
    } : {}),
  });
  await saveTender({ ...tender, requirements: tender.requirements.map((r) => (r.id === current.id ? next : r)) });
}

export async function removeRequirement(tenderId: unknown, requirementId: unknown): Promise<void> {
  const tender = await need(tenderId);
  needRequirement(tender, requirementId);
  await saveTender({ ...tender, requirements: tender.requirements.filter((r) => r.id !== requirementId) });
}

export async function resolveRequirement(tenderId: unknown, requirementId: unknown, outcome: unknown, note: unknown): Promise<void> {
  const tender = await need(tenderId);
  const current = needRequirement(tender, requirementId);
  if (current.state !== 'CONFIRMED') throw new UserError('Confirm the requirement first.');
  if (outcome !== 'MET' && outcome !== 'NOT_MET' && outcome !== 'CLEAR') throw new UserError('Choose a decision.');
  // A person may settle vague wording, but can't overrule a check that has a measurable answer.
  if (current.type !== 'MANUAL') throw new UserError('This requirement is decided by its evidence. Update the evidence instead.');
  const { resolution: _old, ...rest } = current;
  const next: Requirement = outcome === 'CLEAR' ? rest : {
    ...rest,
    resolution: { outcome, note: typeof note === 'string' ? note.trim().slice(0, 500) : '', at: new Date().toISOString() },
  };
  await saveTender({ ...tender, requirements: tender.requirements.map((r) => (r.id === current.id ? next : r)) });
}

export async function putEvidence(input: Record<string, unknown>): Promise<void> {
  const items = await getEvidence();
  const link = typeof input.link === 'string' ? input.link.trim() : '';
  if (link && !/^https:\/\/\S+$/i.test(link)) throw new UserError('The link must start with https://');
  const current = items.find((e) => e.id === input.id);
  const item: Evidence = drop({
    id: current?.id ?? newId(),
    forSample: (current ? current.forSample : input.forSample === true) || undefined,
    type: text(input.type, 'Evidence type', 60).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: text(input.name, 'Name', 120),
    owner: typeof input.owner === 'string' ? input.owner.trim().slice(0, 80) : undefined,
    link,
    expiry: input.expiry ? day(input.expiry, 'Expiry date') : undefined,
    completedOn: input.completedOn ? day(input.completedOn, 'Completion date') : undefined,
    value: optionalNumber(input.value, 'Amount'),
    currency: typeof input.currency === 'string' ? input.currency.trim().toUpperCase().slice(0, 3) : undefined,
  });
  const exists = items.some((e) => e.id === item.id);
  if (!exists && items.length >= 300) throw new UserError('The evidence library is full (300 items).');
  await saveEvidence(exists ? items.map((e) => (e.id === item.id ? item : e)) : [...items, item]);
}

export async function deleteEvidence(id: unknown): Promise<void> {
  await saveEvidence((await getEvidence()).filter((e) => e.id !== id));
}

export async function createGapTasks(tenderId: unknown, projectKey: unknown): Promise<CreateResult> {
  const tender = await need(tenderId);
  const key = text(projectKey, 'Project', 50);
  const { findings } = assess(tender, await getEvidence(), today());
  const gaps = findings.filter((f) => f.status === 'GAP' || f.status === 'EXPIRES_TOO_SOON');
  if (gaps.length === 0) throw new UserError('There are no gaps to create work for.');
  return createTasks(key, tender, gaps);
}
