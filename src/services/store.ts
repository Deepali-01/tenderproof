import { kvs } from '@forge/kvs';
import type { Evidence, Tender } from '../engine';

/** One Jira work item per tender requirement. The key is the duplicate guard. */
export interface TaskRecord {
  state: 'CREATING' | 'CREATED';
  issueKey?: string;
  startedAt: number;
}

const INDEX = 'tender-index';
const EVIDENCE = 'evidence-library';
const tenderKey = (id: string) => `tender:${id}`;
const taskKey = (tenderId: string, requirementId: string) => `task:${tenderId}:${requirementId}`;

export const getEvidence = async (): Promise<Evidence[]> => (await kvs.get<Evidence[]>(EVIDENCE)) ?? [];
export const saveEvidence = (items: Evidence[]) => kvs.set(EVIDENCE, items);

export const getTenderIds = async (): Promise<string[]> => (await kvs.get<string[]>(INDEX)) ?? [];
export const getTender = (id: string): Promise<Tender | undefined> => kvs.get<Tender>(tenderKey(id));

export async function getTenders(): Promise<Tender[]> {
  const found = await Promise.all((await getTenderIds()).map(getTender));
  return found.filter((t): t is Tender => Boolean(t));
}

export async function saveTender(tender: Tender): Promise<void> {
  await kvs.set(tenderKey(tender.id), tender);
  const ids = await getTenderIds();
  if (!ids.includes(tender.id)) await kvs.set(INDEX, [...ids, tender.id]);
}

export async function removeTender(id: string): Promise<void> {
  await kvs.set(INDEX, (await getTenderIds()).filter((x) => x !== id));
  await kvs.delete(tenderKey(id));
}

export const getTask = (tenderId: string, requirementId: string): Promise<TaskRecord | undefined> =>
  kvs.get<TaskRecord>(taskKey(tenderId, requirementId));

/** Atomic: only one caller can claim a requirement, even on a double click. */
export async function claimTask(tenderId: string, requirementId: string): Promise<boolean> {
  const record: TaskRecord = { state: 'CREATING', startedAt: Date.now() };
  try {
    await kvs.set(taskKey(tenderId, requirementId), record, { keyPolicy: 'FAIL_IF_EXISTS' });
    return true;
  } catch (error) {
    if (await getTask(tenderId, requirementId)) return false;
    throw error;
  }
}

export const completeTask = (tenderId: string, requirementId: string, issueKey: string) =>
  kvs.set(taskKey(tenderId, requirementId), { state: 'CREATED', issueKey, startedAt: Date.now() } satisfies TaskRecord);

export const releaseTask = (tenderId: string, requirementId: string) => kvs.delete(taskKey(tenderId, requirementId));
