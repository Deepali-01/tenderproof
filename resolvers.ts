import Resolver from '@forge/resolver';
import { UserError } from './services/errors';
import { listProjects } from './services/jira';
import * as tenders from './services/tenders';

type Payload = Record<string, any>;
type Handler = (payload: Payload) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  list: () => tenders.listTenders(),
  view: (p) => tenders.viewTender(p.tenderId),
  loadSamples: () => tenders.loadSamples(),
  addTender: (p) => tenders.addTender(p),
  deleteTender: (p) => tenders.deleteTender(p.tenderId),
  addRequirement: (p) => tenders.addRequirement(p.tenderId, p.quote),
  confirmRequirement: (p) => tenders.confirmRequirement(p.tenderId, p.requirementId, p.values ?? {}),
  removeRequirement: (p) => tenders.removeRequirement(p.tenderId, p.requirementId),
  resolveRequirement: (p) => tenders.resolveRequirement(p.tenderId, p.requirementId, p.outcome, p.note),
  putEvidence: (p) => tenders.putEvidence(p),
  deleteEvidence: (p) => tenders.deleteEvidence(p.id),
  projects: () => listProjects(),
  createTasks: (p) => tenders.createGapTasks(p.tenderId, p.projectKey),
};

const resolver = new Resolver();
for (const [name, run] of Object.entries(handlers)) {
  resolver.define(name, async ({ payload }: { payload?: Payload }) => {
    try {
      return { ok: true, data: (await run(payload ?? {})) ?? null };
    } catch (error) {
      if (error instanceof UserError) return { ok: false, error: error.message };
      // Forge uses its own errors to ask the user for permission. Those must pass through.
      if ((error as Error)?.name === 'NEEDS_AUTHENTICATION_ERR' || (error as Error)?.constructor?.name === 'NeedsAuthenticationError') throw error;
      console.error(`${name} failed`, (error as Error)?.message);
      return { ok: false, error: 'Something went wrong. Please try again.' };
    }
  });
}

export const handler = resolver.getDefinitions();
