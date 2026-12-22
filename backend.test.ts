import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkTender, handler, listGaps, suggest } from '../src';
import { addDays, toDay } from '../src/engine';
import { db, jira, reset } from './fakes';

const invoke = (functionKey: string, payload: object = {}) => (handler as any)({ call: { functionKey, payload }, context: {} }, {});
const ok = async (name: string, payload: object = {}) => {
  const r = await invoke(name, payload);
  expect(r.error).toBeUndefined();
  return r.data;
};
const fail = async (name: string, payload: object = {}) => {
  const r = await invoke(name, payload);
  expect(r.ok).toBe(false);
  return r.error as string;
};
const day = (n: number) => addDays(toDay(new Date()), n);

beforeEach(reset);

const samples = async () => {
  const list = await ok('loadSamples');
  return { a: list[0].id as string, b: list[1].id as string };
};

describe('full bid journey', () => {
  it('goes from clarify, to fix, to ready', async () => {
    const { a, b } = await samples();
    let view = await ok('view', { tenderId: a });
    expect(view.assessment.verdict).toBe('CLARIFY_FIRST');
    expect((await ok('view', { tenderId: b })).assessment.verdict).toBe('DO_NOT_BID');

    for (const id of ['A11', 'A12']) await ok('resolveRequirement', { tenderId: a, requirementId: id, outcome: 'MET', note: 'Buyer confirmed' });
    view = await ok('view', { tenderId: a });
    expect(view.assessment.verdict).toBe('FIX_THEN_BID');
    expect(view.assessment.findings.find((f: any) => f.requirementId === 'A11').reason).toBe('Your team decided this is met: Buyer confirmed');

    const made = await ok('createTasks', { tenderId: a, projectKey: 'BID' });
    expect(made.created).toEqual(['BID-1', 'BID-2']);
    jira.issues.forEach((i) => { i.status = 'Done'; });
    view = await ok('view', { tenderId: a });
    expect(view.tasks.every((t: any) => t.done)).toBe(true);
    expect(view.assessment.verdict).toBe('FIX_THEN_BID'); // finished work is not evidence

    const policy = view.evidence.find((e: any) => e.type === 'insurance');
    await ok('putEvidence', { ...policy, expiry: day(365) });
    await ok('putEvidence', { type: 'accountant-certificate', name: 'Certificate from Rao & Co' });
    expect((await ok('view', { tenderId: a })).assessment.verdict).toBe('READY');
  });

  it('resetting the samples replaces them and keeps your own data', async () => {
    await samples();
    const own = await ok('addTender', { name: 'Mine', buyer: 'B', deadline: day(5), text: 'A signed declaration must be provided.' });
    await ok('putEvidence', { type: 'declaration', name: 'My declaration' });
    await samples();
    const list = await ok('list');
    expect(list).toHaveLength(3);
    expect(list.some((t: any) => t.id === own)).toBe(true);
    const { evidence } = await ok('view', { tenderId: own });
    expect(evidence).toHaveLength(14);
  });
});

describe('resetting the samples', () => {
  it('removes evidence added during the demo, so it starts over', async () => {
    const { a } = await samples();
    await ok('putEvidence', { type: 'accountant-certificate', name: 'Demo certificate', forSample: true });
    expect((await ok('view', { tenderId: a })).assessment.counts.GAP).toBe(0);
    const again = await samples();
    expect((await ok('view', { tenderId: again.a })).assessment.counts).toEqual({ MET: 8, EXPIRES_TOO_SOON: 1, GAP: 1, UNCLEAR: 2 });
  });
});

describe('Jira work', () => {
  it('a double click creates each work item once', async () => {
    const { a } = await samples();
    jira.delay = 5;
    await Promise.all([1, 2, 3].map(() => invoke('createTasks', { tenderId: a, projectKey: 'BID' })));
    await ok('createTasks', { tenderId: a, projectKey: 'BID' });
    expect(jira.issues).toHaveLength(2);
  });
  it('quotes the tender and still works when the due date is hidden', async () => {
    const { a } = await samples();
    jira.hideDueDate = true;
    expect((await ok('createTasks', { tenderId: a, projectKey: 'BID' })).created).toHaveLength(2);
    expect(JSON.stringify(jira.issues[0].fields.description)).toContain('Public liability insurance must be valid');
  });
  it('reports a refusal, and can be retried', async () => {
    const { a } = await samples();
    jira.refuse = true;
    const r = await ok('createTasks', { tenderId: a, projectKey: 'BID' });
    expect(r.failed[0]).toContain('You cannot create work here.');
    jira.refuse = false;
    expect((await ok('createTasks', { tenderId: a, projectKey: 'BID' })).created).toHaveLength(2);
  });
  it('a lost connection never leads to a duplicate', async () => {
    const { a } = await samples();
    jira.dropConnectionAfterCreate = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await ok('createTasks', { tenderId: a, projectKey: 'BID' });
    jira.dropConnectionAfterCreate = false;
    await ok('createTasks', { tenderId: a, projectKey: 'BID' });
    expect(jira.issues).toHaveLength(2);
    for (const [k, v] of db) if (k.startsWith('task:')) db.set(k, JSON.stringify({ ...JSON.parse(v), startedAt: 0 }));
    expect((await ok('createTasks', { tenderId: a, projectKey: 'BID' })).existing).toEqual(['BID-1', 'BID-2']);
    expect(jira.issues).toHaveLength(2);
  });
});

describe('adding your own tender', () => {
  it('suggestions count only after a person confirms them', async () => {
    const id = await ok('addTender', { name: 'New', buyer: 'B', deadline: day(10), text: 'Welcome.\n1. Bidders must hold an ISO 9001 certificate valid on the closing date.' });
    let view = await ok('view', { tenderId: id });
    expect(view.assessment.findings).toHaveLength(0);
    expect(view.assessment.verdict).toBe('NOT_CHECKED');
    const draft = view.tender.requirements[0];
    await ok('confirmRequirement', { tenderId: id, requirementId: draft.id, values: { ...draft, repairDays: '30', quote: 'changed', state: 'DRAFT' } });
    view = await ok('view', { tenderId: id });
    expect(view.assessment.verdict).toBe('DO_NOT_BID');
    expect(view.tender.requirements[0].quote).toBe('Bidders must hold an ISO 9001 certificate valid on the closing date.');
  });
  it('gives clear errors for bad input', async () => {
    expect(await fail('addTender', { name: 'x', buyer: 'y', deadline: '2026-02-31', text: 'abc' })).toBe('Deadline must be a valid date.');
    expect(await fail('addTender', { buyer: 'y' })).toBe('Tender text is required.');
    expect(await fail('putEvidence', { type: 'a', name: 'b', link: 'javascript:alert(1)' })).toContain('https://');
    expect(await fail('view', { tenderId: 'nope' })).toContain('no longer exists');
  });
  it("a person can't overrule a measurable check", async () => {
    const { b } = await samples();
    expect(await fail('resolveRequirement', { tenderId: b, requirementId: 'B4', outcome: 'MET' })).toContain('Update the evidence');
  });
});

describe('Rovo agent and MCP actions', () => {
  it('explains why Tender B is not worth bidding for', async () => {
    await samples();
    expect(await checkTender({ tender: 'metro data centre' })).toMatchObject({ verdict: 'DO NOT BID', daysLeft: 14, counts: { met: 6, gaps: 1, unclear: 1 } });
    const { problems } = await listGaps({ tender: 'Metro' }) as any;
    expect(problems[0]).toMatchObject({ tenderQuote: 'The bidder must hold an ISO 27001 certificate valid on the submission date.', daysNeeded: 45, fixability: 'NOT_FIXABLE' });
  });
  it('asks which tender when the name is missing or unknown', async () => {
    expect(await checkTender({})).toMatchObject({ error: expect.stringContaining('No tenders') });
    await samples();
    expect(await checkTender({})).toMatchObject({ error: expect.stringContaining('City Hospital') });
    expect(await checkTender({ tender: 'school' })).toMatchObject({ error: expect.stringContaining('Available') });
  });
  it('rejects an invented quote and saves a real one only as a draft', async () => {
    const text = 'A signed declaration must be provided. Vehicles used on site are to be electric.';
    const id = await ok('addTender', { name: 'Fleet', buyer: 'B', deadline: day(9), text });
    expect(await suggest({ tender: 'Fleet', quote: 'Bidders must hold an ISO 14001 certificate.' })).toMatchObject({ error: expect.stringContaining('Rejected') });
    expect(await suggest({ tender: 'Fleet', quote: 'Vehicles used on site are to be electric.', title: 'Electric vehicles' })).toMatchObject({ result: expect.stringContaining('DRAFT') });
    expect(await suggest({ tender: 'Fleet', quote: 'Vehicles used on site are to be electric.' })).toMatchObject({ result: expect.stringContaining('Already') });
    const { tender } = await ok('view', { tenderId: id });
    expect(tender.requirements).toHaveLength(2);
    expect(tender.requirements.every((r: any) => r.state === 'DRAFT')).toBe(true);
  });
});
