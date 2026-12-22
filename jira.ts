import api, { route } from '@forge/api';
import type { Finding, Tender } from '../engine';
import { UserError } from './errors';
import { claimTask, completeTask, getTask, releaseTask } from './store';

export interface TaskStatus { requirementId: string; issueKey: string; status: string; done: boolean }
export interface Project { id: string; key: string; name: string }

const STALE_CLAIM_MS = 2 * 60 * 1000;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** Every Jira call runs as the current user, so Jira's own permissions apply. */
const jira = (path: ReturnType<typeof route>, init?: { method: string; body: string }) =>
  api.asUser().requestJira(path, { headers: JSON_HEADERS, ...init });

export async function listProjects(): Promise<Project[]> {
  const res = await jira(route`/rest/api/3/project/search?action=create&maxResults=50&orderBy=name`);
  if (!res.ok) throw new UserError(`Jira could not list your projects (${res.status}).`);
  const body = await res.json();
  return (body.values ?? []).map((p: Project) => ({ id: p.id, key: p.key, name: p.name }));
}

async function taskTypeId(projectKey: string): Promise<string> {
  const res = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  if (!res.ok) throw new UserError(`You may not be able to create work items in ${projectKey} (${res.status}).`);
  const body = await res.json();
  const types: { id: string; name: string; subtask: boolean; hierarchyLevel?: number }[] = body.issueTypes ?? body.values ?? [];
  const usable = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const chosen = usable.find((t) => t.name === 'Task') ?? usable[0];
  if (!chosen) throw new UserError(`${projectKey} has no work type that can be used for tasks.`);
  return chosen.id;
}

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const labelFor = (tenderId: string, requirementId: string) => `tenderproof-${tenderId}-${requirementId}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 250);

async function findByLabel(label: string): Promise<string | undefined> {
  const res = await jira(route`/rest/api/3/search/jql?jql=${`labels = "${label}"`}&maxResults=1&fields=status`);
  if (!res.ok) return undefined;
  return (await res.json()).issues?.[0]?.key;
}

async function createIssue(projectKey: string, typeId: string, tender: Tender, finding: Finding): Promise<string> {
  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    issuetype: { id: typeId },
    summary: `${finding.status === 'EXPIRES_TOO_SOON' ? 'Renew' : 'Provide'}: ${finding.title} (${tender.name})`.slice(0, 250),
    description: {
      type: 'doc',
      version: 1,
      content: [
        paragraph(`Tender: ${tender.name}. Deadline: ${tender.deadline}.`),
        { type: 'blockquote', content: [paragraph(finding.quote)] },
        paragraph(`Problem: ${finding.reason}`),
        paragraph(finding.repairDays === undefined
          ? 'No repair time is known yet.'
          : `Expected time needed: ${finding.repairDays} days. Start by ${finding.startBy} at the latest.`),
        paragraph('Closing this work item does not change the bid decision. Update the evidence in TenderProof when the document is ready.'),
      ],
    },
    labels: ['tenderproof', labelFor(tender.id, finding.requirementId)],
    duedate: tender.deadline,
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await jira(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
    if (res.ok) return (await res.json()).key;
    const body = await res.json().catch(() => ({}));
    const errors: Record<string, string> = body.errors ?? {};
    // Some projects hide these optional fields. Everything else is a real failure.
    const optional = Object.keys(errors).filter((f) => (f === 'duedate' || f === 'labels') && f in fields);
    if (res.status !== 400 || optional.length === 0) {
      throw new UserError(`Jira did not create "${finding.title}": ${[...(body.errorMessages ?? []), ...Object.values(errors)].join(' ') || res.status}`);
    }
    optional.forEach((f) => delete fields[f]);
  }
  throw new UserError(`Jira did not create "${finding.title}".`);
}

export interface CreateResult { created: string[]; existing: string[]; failed: string[] }

export async function createTasks(projectKey: string, tender: Tender, findings: Finding[]): Promise<CreateResult> {
  const result: CreateResult = { created: [], existing: [], failed: [] };
  const typeId = await taskTypeId(projectKey);
  for (const finding of findings) {
    const id = finding.requirementId;
    try {
      const current = await getTask(tender.id, id);
      if (current?.state === 'CREATED') { result.existing.push(current.issueKey!); continue; }
      if (current && Date.now() - current.startedAt > STALE_CLAIM_MS) {
        // An earlier attempt stopped half way. Look in Jira before trying again.
        const found = await findByLabel(labelFor(tender.id, id));
        if (found) { await completeTask(tender.id, id, found); result.existing.push(found); continue; }
        await releaseTask(tender.id, id);
      }
      if (!(await claimTask(tender.id, id))) { result.existing.push(finding.title); continue; }
      let key: string;
      try {
        key = await createIssue(projectKey, typeId, tender, finding);
      } catch (error) {
        // Release only when Jira clearly refused. After a lost connection the
        // work item may exist, so the claim stays and is checked by label later.
        if (error instanceof UserError) await releaseTask(tender.id, id);
        throw error;
      }
      await completeTask(tender.id, id, key);
      result.created.push(key);
    } catch (error) {
      result.failed.push(error instanceof UserError ? error.message : `"${finding.title}" could not be confirmed. Try again in two minutes.`);
    }
  }
  return result;
}

export async function taskStatuses(tenderId: string, requirementIds: string[]): Promise<TaskStatus[]> {
  const statuses = await Promise.all(requirementIds.map(async (requirementId): Promise<TaskStatus | undefined> => {
    const task = await getTask(tenderId, requirementId);
    if (!task?.issueKey) return undefined;
    const res = await jira(route`/rest/api/3/issue/${task.issueKey}?fields=status`);
    if (!res.ok) return { requirementId, issueKey: task.issueKey, status: 'Not visible', done: false };
    const { fields } = await res.json();
    return { requirementId, issueKey: task.issueKey, status: fields.status.name, done: fields.status.statusCategory?.key === 'done' };
  }));
  return statuses.filter((s): s is TaskStatus => Boolean(s));
}
