import { beforeAll, describe, expect, it } from 'vitest';
import { handler } from '../src';
import { jira, reset } from './fakes';

/** Runs the real page against the real backend and clicks through it the way a judge would. */
type Node = { type: string; props: any; children: Node[] };
let doc: Node;
const errors: unknown[] = [];

const all = (n: Node = doc): Node[] => [n, ...(n.children ?? []).flatMap((c) => all(c))];
const textOf = (n: Node): string => (n.type === 'String' ? String(n.props.text) : (n.children ?? []).map(textOf).join(' '));
const page = () => textOf(doc);
const buttons = (label: string) => all().filter((n) => /Button$/.test(n.type) && textOf(n).trim() === label);
const settle = () => new Promise((r) => setTimeout(r, 40));
const click = async (label: string, index = 0) => {
  const b = buttons(label)[index];
  if (!b) throw new Error(`No button "${label}". Buttons: ${all().filter((n) => /Button$/.test(n.type)).map(textOf).join(' | ')}`);
  if (b.props.isDisabled) throw new Error(`"${label}" is disabled`);
  b.props.onClick({});
  await settle();
};
const field = (id: string) => all().find((n) => (n.props?.id ?? n.props?.inputId)?.endsWith(`-${id}`))!;
const banner = () => all().filter((n) => n.type === 'SectionMessage').map((n) => n.props.title).filter(Boolean)[0];

beforeAll(async () => {
  reset();
  (globalThis as any).self = globalThis;
  (globalThis as any).__bridge = {
    callBridge: async (cmd: string, data: any) => {
      if (cmd === 'reconcile') { doc = data.forgeDoc; return undefined; }
      if (cmd === 'invoke') return (handler as any)({ call: data, context: {} }, {});
      if (cmd === 'onError') errors.push(data.error);
      return undefined;
    },
  };
  await import('../src/frontend/index');
  await settle();
});

describe('the page', () => {
  it('starts with a clear first step', () => {
    expect(JSON.stringify(all().map((n) => n.props?.header))).toContain('Can you win this tender on paper?');
    expect(buttons('Load sample tenders')).toHaveLength(1);
  });
  it('shows Tender A as clarify first', async () => {
    await click('Load sample tenders');
    expect(banner()).toBe('CLARIFY FIRST: 14 days left');
    expect(page()).toContain('Public liability policy expires on');
  });
  it('lets a person settle the unclear points', async () => {
    for (let i = 0; i < 2; i += 1) {
      const open = all().filter((n) => n.type === 'Lozenge' && textOf(n) === 'Unclear').length;
      expect(open).toBe(2 - i);
      await click('Decide', 0);
      field('decide').props.onChange({ value: 'MET' });
      await settle();
      await click('Save decision');
    }
    expect(banner()).toBe('FIX, THEN BID: 14 days left');
  });
  it('creates Jira work once and shows its live status', async () => {
    await click('Create Jira work for gaps');
    expect(page()).toContain('needs 4 days');
    field('project').props.onChange({ value: 'BID' });
    await settle();
    await click('Create 2 work items');
    expect(jira.issues).toHaveLength(2);
    expect(page()).toContain('Created');
    expect(page()).toContain('To Do');
  });
  it('becomes ready only when the evidence is updated', async () => {
    jira.issues.forEach((i) => { i.status = 'Done'; });
    await click('Refresh');
    expect(banner()).toContain('FIX, THEN BID');
    await click('Update evidence');
    field('ev-expiry').props.onChange('2030-01-01');
    await settle();
    await click('Save');
    await click('Add evidence');
    field('ev-name').props.onChange({ target: { value: 'Signed certificate' } });
    await settle();
    await click('Save');
    expect(banner()).toBe('READY TO BID: 14 days left');
  });
  it('starts over completely after a reset', async () => {
    await click('Reset samples');
    expect(banner()).toBe('CLARIFY FIRST: 14 days left');
    expect(buttons('Decide')).toHaveLength(2);
    expect(buttons('Add evidence').length).toBeGreaterThan(0);
    expect(page()).toContain('No evidence of this type has been added.');
  });
  it('shows Tender B as do not bid', async () => {
    const select = field('tender');
    select.props.onChange(select.props.options[1]);
    await settle();
    expect(banner()).toBe('DO NOT BID: 14 days left');
    expect(page()).toContain('45 days needed');
  });
  it('shows errors inside the form and keeps it open', async () => {
    await click('Add a tender');
    await click('Find requirements');
    expect(page()).toContain('Tender text is required.');
    expect(buttons('Find requirements')).toHaveLength(1);
    await click('Cancel');
  });
  it('shows a rejected quote next to the box', async () => {
    field('quote').props.onChange({ target: { value: 'Bidders must hold an ISO 14001 certificate' } });
    await settle();
    await click('Check and add');
    const messages = all().filter((n) => n.type === 'SectionMessage').map(textOf);
    expect(messages.filter((m) => m.startsWith('Rejected'))).toHaveLength(1);
  });
  it('rendered without any React error', () => expect(errors).toEqual([]));
});
