import { assess, type Tender } from './engine';
import { UserError } from './services/errors';
import { taskStatuses } from './services/jira';
import { getEvidence, getTenders } from './services/store';
import { suggestRequirement, today } from './services/tenders';

/** The same handlers serve the Rovo agent and the MCP tools. */
type Payload = { tender?: string; quote?: string; title?: string };

const LABEL = {
  DO_NOT_BID: 'DO NOT BID', CLARIFY_FIRST: 'CLARIFY FIRST', FIX_THEN_BID: 'FIX THEN BID', READY: 'READY', NOT_CHECKED: 'NOT CHECKED', CLOSED: 'CLOSED',
} as const;

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

async function pick(name: string | undefined): Promise<Tender> {
  const all = await getTenders();
  if (all.length === 0) throw new UserError('No tenders have been added. Open TenderProof in Jira and load the samples.');
  const wanted = words(name ?? '');
  const matches = wanted.length === 0 ? all : all.filter((t) => t.id === name || wanted.every((w) => words(t.name).includes(w)));
  if (matches.length === 1) return matches[0];
  throw new UserError(`Ask the user which tender they mean. Available: ${all.map((t) => t.name).join('; ')}`);
}

async function answer(run: () => Promise<object>): Promise<object> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    console.error('action failed', (error as Error)?.message);
    return { error: 'TenderProof could not complete this. Try again or open the app in Jira.' };
  }
}

export const checkTender = (payload: Payload) => answer(async () => {
  const tender = await pick(payload.tender);
  const a = assess(tender, await getEvidence(), today());
  return {
    tender: tender.name,
    deadline: a.deadline,
    daysLeft: a.daysLeft,
    verdict: LABEL[a.verdict],
    explanation: a.explanation,
    counts: { met: a.counts.MET, expiresTooSoon: a.counts.EXPIRES_TOO_SOON, gaps: a.counts.GAP, unclear: a.counts.UNCLEAR },
    unreviewedSuggestions: a.drafts,
    basis: 'Based only on the evidence recorded in TenderProof.',
  };
});

export const listGaps = (payload: Payload) => answer(async () => {
  const tender = await pick(payload.tender);
  const a = assess(tender, await getEvidence(), today());
  const open = a.findings.filter((f) => f.status !== 'MET');
  const tasks = await taskStatuses(tender.id, open.map((f) => f.requirementId)).catch(() => []);
  return {
    tender: tender.name,
    daysLeft: a.daysLeft,
    problems: open.map((f) => {
      const task = tasks.find((t) => t.requirementId === f.requirementId);
      return {
        requirement: f.title,
        tenderQuote: f.quote,
        mandatory: f.mandatory,
        status: f.status,
        reason: f.reason,
        fixability: f.fixability ?? null,
        daysNeeded: f.repairDays ?? null,
        startBy: f.startBy ?? null,
        questionForBuyer: f.question ?? null,
        jira: task ? { key: task.issueKey, status: task.status } : null,
      };
    }),
  };
});

export const suggest = (payload: Payload) => answer(async () => {
  const tender = await pick(payload.tender);
  const { requirement, duplicate } = await suggestRequirement(tender, payload.quote, payload.title, 'AGENT');
  return {
    result: duplicate ? 'Already in the list. Nothing was added.' : 'Saved as a DRAFT. A person must confirm it in TenderProof before it counts.',
    requirement: requirement.title,
    tenderQuote: requirement.quote,
  };
});
