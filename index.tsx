import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge, Box, Button, ButtonGroup, DatePicker, DynamicTable, EmptyState, Heading, HelperMessage, Inline, Label, Link, LoadingButton, Lozenge,
  Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition, SectionMessage, Select, Spinner, Stack, Strong, Tab, TabList, TabPanel,
  Tabs, Text, TextArea, Textfield, Toggle, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { Evidence, Finding, Requirement, RequirementType, Status, Verdict } from '../engine/types';
import type { TaskStatus } from '../services/jira';
import type { TenderSummary, TenderView } from '../services/tenders';

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const result = (await invoke(name, payload)) as Result<T>;
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

const VERDICT: Record<Verdict, { label: string; box: 'success' | 'warning' | 'error' | 'information'; lozenge: 'success' | 'moved' | 'removed' | 'default' | 'inprogress' }> = {
  READY: { label: 'Ready to bid', box: 'success', lozenge: 'success' },
  FIX_THEN_BID: { label: 'Fix, then bid', box: 'warning', lozenge: 'inprogress' },
  CLARIFY_FIRST: { label: 'Clarify first', box: 'warning', lozenge: 'moved' },
  DO_NOT_BID: { label: 'Do not bid', box: 'error', lozenge: 'removed' },
  NOT_CHECKED: { label: 'Not checked yet', box: 'information', lozenge: 'default' },
  CLOSED: { label: 'Deadline passed', box: 'information', lozenge: 'default' },
};
const STATUS: Record<Status, { label: string; lozenge: 'success' | 'moved' | 'removed' | 'inprogress' }> = {
  MET: { label: 'Met', lozenge: 'success' },
  EXPIRES_TOO_SOON: { label: 'Expires too soon', lozenge: 'moved' },
  GAP: { label: 'Gap', lozenge: 'removed' },
  UNCLEAR: { label: 'Unclear', lozenge: 'inprogress' },
};
const TYPE_LABEL: Record<RequirementType, string> = {
  DOCUMENT: 'A document exists',
  VALID_ON_DATE: 'Valid on the deadline',
  MIN_VALUE: 'Minimum amount',
  MIN_COUNT: 'Minimum number',
  MANUAL: 'A person decides',
};
const TYPE_OPTIONS = Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }));
const ORDER: Status[] = ['GAP', 'EXPIRES_TOO_SOON', 'UNCLEAR', 'MET'];
const card = xcss({ padding: 'space.200', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius', minWidth: '130px' });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Dialog =
  | { kind: 'tender' }
  | { kind: 'requirement'; item: Requirement }
  | { kind: 'decide'; item: Finding }
  | { kind: 'evidence'; item: Partial<Evidence> }
  | { kind: 'tasks' }
  | { kind: 'delete' };

type Submit = (name: string, payload: Record<string, unknown>) => Promise<void>;
type FormProps = { close: () => void; submit: Submit };

function Dialogue({ title, close, save, saveLabel = 'Save', danger, disabled, children }: {
  title: string; close: () => void; save: () => Promise<void>; saveLabel?: string; danger?: boolean; disabled?: boolean; children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await save();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <ModalHeader><ModalTitle>{title}</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
          {children}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ButtonGroup>
          <Button appearance="subtle" onClick={close}>Cancel</Button>
          <LoadingButton appearance={danger ? 'danger' : 'primary'} isLoading={busy} isDisabled={disabled} onClick={run}>{saveLabel}</LoadingButton>
        </ButtonGroup>
      </ModalFooter>
    </Modal>
  );
}

function Field({ id, label, value, set, help, type, placeholder }: {
  id: string; label: string; value: string; set: (v: string) => void; help?: string; type?: string; placeholder?: string;
}) {
  return (
    <Stack>
      <Label labelFor={id}>{label}</Label>
      <Textfield id={id} type={type} defaultValue={value} placeholder={placeholder} onChange={(e: any) => set(e.target.value)} />
      {help ? <HelperMessage>{help}</HelperMessage> : null}
    </Stack>
  );
}

function DateField({ id, label, value, set }: { id: string; label: string; value: string; set: (v: string) => void }) {
  return (
    <Stack>
      <Label labelFor={id}>{label}</Label>
      <DatePicker id={id} defaultValue={value} dateFormat="YYYY-MM-DD" placeholder="Choose a date" onChange={(v: string) => set(v ?? '')} />
    </Stack>
  );
}

function TenderForm({ close, submit }: FormProps) {
  const [name, setName] = useState('');
  const [buyer, setBuyer] = useState('');
  const [deadline, setDeadline] = useState('');
  const [text, setText] = useState('');
  return (
    <Dialogue title="Add a tender" close={close} saveLabel="Find requirements" save={() => submit('addTender', { name, buyer, deadline, text })}>
      <Field id="tender-name" label="Tender name" value="" set={setName} />
      <Field id="tender-buyer" label="Buyer" value="" set={setBuyer} />
      <DateField id="tender-deadline" label="Submission deadline" value="" set={setDeadline} />
      <Label labelFor="tender-text">Tender text</Label>
      <TextArea id="tender-text" minimumRows={8} placeholder="Paste the requirements section here" onChange={(e: any) => setText(e.target.value)} />
      <HelperMessage>TenderProof only suggests requirements. You review each one before it counts.</HelperMessage>
    </Dialogue>
  );
}

function RequirementForm({ close, submit, item, tenderId, types }: FormProps & { item: Requirement; tenderId: string; types: string[] }) {
  const [v, setV] = useState<Record<string, any>>({ ...item });
  const set = (key: string) => (value: unknown) => setV((old) => ({ ...old, [key]: value }));
  const known = Array.from(new Set([item.evidenceType, ...types])).map((t) => ({ value: t, label: t }));
  const asText = (value: unknown) => (value === undefined ? '' : String(value));
  return (
    <Dialogue title={item.state === 'DRAFT' ? 'Review requirement' : 'Edit requirement'} close={close}
      saveLabel={item.state === 'DRAFT' ? 'Confirm' : 'Save'}
      save={() => submit('confirmRequirement', { tenderId, requirementId: item.id, values: v })}>
      <SectionMessage title="From the tender"><Text>{item.quote}</Text></SectionMessage>
      <Field id="req-title" label="Title" value={item.title} set={set('title')} />
      <Label labelFor="req-type">How is it checked?</Label>
      <Select inputId="req-type" options={TYPE_OPTIONS} defaultValue={TYPE_OPTIONS.find((o) => o.value === item.type)} onChange={(o: any) => set('type')(o.value)} />
      <Label labelFor="req-evidence">Evidence type</Label>
      <Select inputId="req-evidence" options={known} defaultValue={known[0]} onChange={(o: any) => set('evidenceType')(o.value)} />
      {v.type === 'MIN_VALUE' ? (
        <Inline space="space.200">
          <Field id="req-min" label="Minimum amount" type="number" value={asText(item.minValue)} set={set('minValue')} />
          <Field id="req-currency" label="Currency" placeholder="USD" value={asText(item.currency)} set={set('currency')} />
        </Inline>
      ) : null}
      {v.type === 'MIN_COUNT' ? (
        <Inline space="space.200">
          <Field id="req-count" label="Minimum number" type="number" value={asText(item.minCount)} set={set('minCount')} />
          <Field id="req-years" label="Within how many years?" type="number" value={asText(item.windowYears)} set={set('windowYears')} />
        </Inline>
      ) : null}
      <Field id="req-repair" label="Days needed to get or renew it" type="number" value={asText(item.repairDays)} set={set('repairDays')} help="This decides whether a gap can be fixed before the deadline." />
      <Inline space="space.100" alignBlock="center">
        <Toggle id="req-mandatory" defaultChecked={item.mandatory} onChange={(e: any) => set('mandatory')(e.target.checked)} />
        <Label labelFor="req-mandatory">Mandatory</Label>
      </Inline>
    </Dialogue>
  );
}

function DecideForm({ close, submit, item, tenderId }: FormProps & { item: Finding; tenderId: string }) {
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const options = [{ value: 'MET', label: 'We meet this' }, { value: 'NOT_MET', label: 'We do not meet this' }];
  return (
    <Dialogue title={item.title} close={close} saveLabel="Save decision" disabled={!outcome}
      save={() => submit('resolveRequirement', { tenderId, requirementId: item.requirementId, outcome, note })}>
      <SectionMessage title="From the tender"><Text>{item.quote}</Text></SectionMessage>
      <Label labelFor="decide">Your decision</Label>
      <Select inputId="decide" options={options} placeholder="Choose" onChange={(o: any) => setOutcome(o?.value ?? '')} />
      <Field id="decide-note" label="Reason" value="" set={setNote} help="For example, what the buyer replied." />
    </Dialogue>
  );
}

function EvidenceForm({ close, submit, item, types }: FormProps & { item: Partial<Evidence>; types: string[] }) {
  const [v, setV] = useState<Record<string, any>>({ ...item });
  const set = (key: string) => (value: unknown) => setV((old) => ({ ...old, [key]: value }));
  const options = Array.from(new Set([...(item.type ? [item.type] : []), ...types])).map((t) => ({ value: t, label: t }));
  return (
    <Dialogue title={item.id ? 'Update evidence' : 'Add evidence'} close={close} save={() => submit('putEvidence', v)}>
      <Label labelFor="ev-type">Evidence type</Label>
      <Select inputId="ev-type" options={options} defaultValue={options.find((o) => o.value === item.type)} placeholder="Choose" onChange={(o: any) => set('type')(o?.value)} />
      <Field id="ev-name" label="Name" value={item.name ?? ''} set={set('name')} />
      <DateField id="ev-expiry" label="Expiry date, if it has one" value={item.expiry ?? ''} set={set('expiry')} />
      {v.type === 'project' ? <DateField id="ev-completed" label="Completion date" value={item.completedOn ?? ''} set={set('completedOn')} /> : null}
      {v.type === 'turnover' ? (
        <Inline space="space.200">
          <Field id="ev-value" label="Amount" type="number" value={String(item.value ?? '')} set={set('value')} />
          <Field id="ev-currency" label="Currency" placeholder="USD" value={item.currency ?? ''} set={set('currency')} />
        </Inline>
      ) : null}
      <Field id="ev-owner" label="Responsible team" placeholder="For example, Finance" value={item.owner ?? ''} set={set('owner')} />
      <Field id="ev-link" label="Link to the document" placeholder="https://" value={item.link ?? ''} set={set('link')} />
    </Dialogue>
  );
}

function TasksForm({ close, submit, gaps, tasks, tenderId }: FormProps & { gaps: Finding[]; tasks: TaskStatus[]; tenderId: string }) {
  const [projects, setProjects] = useState<{ key: string; name: string }[] | null>(null);
  const [problem, setProblem] = useState('');
  const [key, setKey] = useState('');
  useEffect(() => { call<{ key: string; name: string }[]>('projects').then(setProjects).catch((e) => setProblem(e.message)); }, []);
  const fresh = gaps.filter((g) => !tasks.some((t) => t.requirementId === g.requirementId));
  return (
    <Dialogue title="Create Jira work for the gaps" close={close} saveLabel={`Create ${plural(fresh.length, 'work item')}`} disabled={!key || fresh.length === 0}
      save={() => submit('createTasks', { tenderId, projectKey: key })}>
      {problem ? <SectionMessage appearance="error"><Text>{problem}</Text></SectionMessage> : null}
      {fresh.length === 0 ? <Text>Every gap already has a work item.</Text> : null}
      {fresh.map((g) => (
        <Text key={g.requirementId}>
          <Strong>{g.title}</Strong>: {g.repairDays === undefined ? 'repair time unknown' : `needs ${plural(g.repairDays, 'day')}, start by ${g.startBy}`}
        </Text>
      ))}
      <Label labelFor="project">Jira space</Label>
      {projects === null && !problem ? <Spinner label="Loading spaces" /> : (
        <Select inputId="project" placeholder="Choose where to create them" options={(projects ?? []).map((p) => ({ value: p.key, label: `${p.name} (${p.key})` }))} onChange={(o: any) => setKey(o?.value ?? '')} />
      )}
      {projects?.length === 0 ? <HelperMessage>You have no Jira space where you can create work. Create one first.</HelperMessage> : null}
      <HelperMessage>Nothing is created until you press the button. Closing a work item never changes the verdict; only new evidence does.</HelperMessage>
    </Dialogue>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return <Box xcss={card}><Stack space="space.050"><Heading size="large">{String(value)}</Heading><Text>{label}</Text></Stack></Box>;
}

function FixCell({ finding }: { finding: Finding }) {
  if (!finding.fixability) return <Text>-</Text>;
  if (finding.fixability === 'UNKNOWN') return <Lozenge appearance="moved">Repair time needed</Lozenge>;
  return (
    <Stack space="space.050">
      <Lozenge appearance={finding.fixability === 'FIXABLE' ? 'success' : 'removed'}>{finding.fixability === 'FIXABLE' ? 'Fixable in time' : 'Too late to fix'}</Lozenge>
      <Text>{`${plural(finding.repairDays!, 'day')} needed`}</Text>
    </Stack>
  );
}

const App = () => {
  const [list, setList] = useState<TenderSummary[] | null>(null);
  const [selected, setSelected] = useState('');
  const [view, setView] = useState<TenderView | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quote, setQuote] = useState('');
  const [quoteKey, setQuoteKey] = useState(0);
  const [quoteResult, setQuoteResult] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async (want?: string) => {
    const items = await call<TenderSummary[]>('list');
    const id = items.find((t) => t.id === want)?.id ?? items[0]?.id ?? '';
    const next = id ? await call<TenderView>('view', { tenderId: id }) : null;
    setList(items);
    setSelected(id);
    setView(next);
  }, []);

  const attempt = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError('');
    setNotice('');
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  };

  useEffect(() => { refresh().catch((e) => { setError(e.message); setList([]); }); }, [refresh]);

  const submit: Submit = async (name, payload) => {
    const data = await call<any>(name, payload);
    let message = '';
    if (name === 'createTasks') {
      const parts = [];
      if (data.created.length) parts.push(`Created ${data.created.join(', ')}.`);
      if (data.existing.length) parts.push(`Already there: ${data.existing.join(', ')}.`);
      if (data.failed.length) parts.push(data.failed.join(' '));
      message = parts.join(' ');
    }
    setDialog(null);
    setNotice(message);
    setError('');
    await refresh(name === 'addTender' ? data : selected).catch((e) => setError(e.message));
  };

  const loadSamples = () => attempt('samples', async () => { await call('loadSamples'); await refresh(); });
  const act = (label: string, name: string, payload: Record<string, unknown>) => attempt(label, async () => { await call(name, payload); await refresh(selected); });
  const close = () => setDialog(null);

  if (list === null) return <Spinner label="Loading TenderProof" />;

  const messages = (
    <Stack space="space.100">
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
      {notice ? <SectionMessage appearance="success"><Text>{notice}</Text></SectionMessage> : null}
    </Stack>
  );
  const addTender = <ModalTransition>{dialog?.kind === 'tender' ? <TenderForm close={close} submit={submit} /> : null}</ModalTransition>;

  if (!view) {
    return (
      <Stack space="space.200">
        {messages}
        <EmptyState header="Can you win this tender on paper?"
          description="TenderProof checks every requirement against your real evidence and tells you whether the gaps can be fixed before the deadline. Start with two fictional tenders." />
        <Inline alignInline="center">
          <ButtonGroup>
            <LoadingButton appearance="primary" isLoading={busy === 'samples'} onClick={loadSamples}>Load sample tenders</LoadingButton>
            <Button onClick={() => setDialog({ kind: 'tender' })}>Add a tender</Button>
          </ButtonGroup>
        </Inline>
        {addTender}
      </Stack>
    );
  }

  const { tender, assessment: a, evidence, tasks } = view;
  const verdict = VERDICT[a.verdict];
  const drafts = tender.requirements.filter((r) => r.state === 'DRAFT');
  const gaps = a.findings.filter((f) => f.status === 'GAP' || f.status === 'EXPIRES_TOO_SOON');
  const questions = a.findings.filter((f) => f.question);
  const sorted = [...a.findings].sort((x, y) => ORDER.indexOf(x.status) - ORDER.indexOf(y.status));
  const types = Array.from(new Set([...tender.requirements.filter((r) => r.type !== 'MANUAL').map((r) => r.evidenceType), ...evidence.map((e) => e.type)])).sort();
  const requirement = (id: string) => tender.requirements.find((r) => r.id === id)!;
  const taskFor = (id: string) => tasks.find((t) => t.requirementId === id);

  const fixButton = (f: Finding) => {
    if (requirement(f.requirementId).type === 'MANUAL') return <Button spacing="compact" onClick={() => setDialog({ kind: 'decide', item: f })}>{f.status === 'UNCLEAR' ? 'Decide' : 'Change'}</Button>;
    if (f.status === 'MET') return null;
    const old = evidence.find((e) => f.evidenceIds.includes(e.id));
    const replace = old && requirement(f.requirementId).type !== 'MIN_COUNT';
    return (
      <Button spacing="compact" onClick={() => setDialog({ kind: 'evidence', item: replace ? old : { type: requirement(f.requirementId).evidenceType, forSample: tender.isSample } })}>
        {replace ? 'Update evidence' : 'Add evidence'}
      </Button>
    );
  };

  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="end" spread="space-between" shouldWrap>
        <Box xcss={xcss({ minWidth: '320px' })}>
          <Label labelFor="tender">Tender</Label>
          <Select inputId="tender" value={{ value: tender.id, label: tender.name }} options={list.map((t) => ({ value: t.id, label: `${t.name} - ${VERDICT[t.verdict].label}` }))}
            onChange={(o: any) => { setQuoteResult(null); attempt('view', () => refresh(o.value)); }} />
        </Box>
        <ButtonGroup>
          <Button onClick={() => setDialog({ kind: 'tender' })}>Add a tender</Button>
          <LoadingButton isLoading={busy === 'samples'} onClick={loadSamples}>{list.some((t) => t.id.startsWith('hospital-')) ? 'Reset samples' : 'Load samples'}</LoadingButton>
          <LoadingButton isLoading={busy === 'refresh'} onClick={() => attempt('refresh', () => refresh(selected))}>Refresh</LoadingButton>
          <Button appearance="subtle" onClick={() => setDialog({ kind: 'delete' })}>Delete</Button>
        </ButtonGroup>
      </Inline>
      {messages}

      <SectionMessage appearance={verdict.box} title={`${verdict.label.toUpperCase()}: ${a.daysLeft >= 0 ? `${plural(a.daysLeft, 'day')} left` : 'closed'}`}>
        <Text>{a.explanation}</Text>
        <Text>{`Deadline ${tender.deadline}. Buyer: ${tender.buyer}. Decided by fixed rules from the evidence below.`}</Text>
      </SectionMessage>

      <Inline space="space.150" shouldWrap>
        <Count label="Met" value={a.counts.MET} />
        <Count label="Expires too soon" value={a.counts.EXPIRES_TOO_SOON} />
        <Count label="Gaps" value={a.counts.GAP} />
        <Count label="Unclear" value={a.counts.UNCLEAR} />
        {drafts.length ? <Count label="To review" value={drafts.length} /> : null}
      </Inline>

      <Tabs id="main">
        <TabList><Tab>Requirements</Tab><Tab>Evidence</Tab><Tab>Buyer questions</Tab><Tab>Tender text</Tab></TabList>
        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200' })}>
            <Stack space="space.300">
              {drafts.length ? (
                <Stack space="space.100">
                  <Heading size="small">Suggested requirements to review</Heading>
                  <Text>These don't count until you confirm them.</Text>
                  <DynamicTable
                    head={{ cells: [{ key: 'quote', content: 'Exact words in the tender', width: 60 }, { key: 'check', content: 'Suggested check', width: 20 }, { key: 'do', content: '', width: 20 }] }}
                    rows={drafts.map((r) => ({
                      key: r.id,
                      cells: [
                        { key: 'quote', content: <Stack space="space.050"><Text><Strong>{r.title}</Strong></Text><Text>{r.quote}</Text></Stack> },
                        { key: 'check', content: <Inline space="space.050" shouldWrap><Text>{TYPE_LABEL[r.type]}</Text>{r.source === 'AGENT' ? <Badge appearance="primary">Rovo</Badge> : null}</Inline> },
                        { key: 'do', content: <ButtonGroup><Button appearance="primary" spacing="compact" onClick={() => setDialog({ kind: 'requirement', item: r })}>Review</Button><Button appearance="subtle" spacing="compact" isDisabled={Boolean(busy)} onClick={() => act(r.id, 'removeRequirement', { tenderId: tender.id, requirementId: r.id })}>Remove</Button></ButtonGroup> },
                      ],
                    }))} />
                </Stack>
              ) : null}

              <Inline spread="space-between" alignBlock="center">
                <Heading size="small">Checked requirements</Heading>
                <Button appearance="primary" isDisabled={gaps.length === 0} onClick={() => setDialog({ kind: 'tasks' })}>Create Jira work for gaps</Button>
              </Inline>
              {sorted.length === 0 ? <Text>No confirmed requirements yet.</Text> : null}
              <DynamicTable
                head={{ cells: [
                  { key: 'status', content: 'Status', width: 13 }, { key: 'req', content: 'Requirement', width: 32 }, { key: 'why', content: 'Why', width: 23 },
                  { key: 'fix', content: 'Time to fix', width: 12 }, { key: 'jira', content: 'Jira', width: 8 }, { key: 'do', content: '', width: 12 },
                ] }}
                rows={sorted.map((f) => {
                  const task = taskFor(f.requirementId);
                  return {
                    key: f.requirementId,
                    cells: [
                      { key: 'status', content: <Stack space="space.050"><Lozenge appearance={STATUS[f.status].lozenge}>{STATUS[f.status].label}</Lozenge>{f.mandatory ? null : <Text>Optional</Text>}</Stack> },
                      { key: 'req', content: <Stack space="space.050"><Text><Strong>{f.title}</Strong></Text><Text>{`"${f.quote}"`}</Text></Stack> },
                      { key: 'why', content: <Text>{f.reason}</Text> },
                      { key: 'fix', content: <FixCell finding={f} /> },
                      { key: 'jira', content: task ? <Stack space="space.050"><Link href={`/browse/${task.issueKey}`} openNewTab>{task.issueKey}</Link><Lozenge appearance={task.done ? 'success' : 'default'}>{task.status}</Lozenge></Stack> : <Text>-</Text> },
                      { key: 'do', content: <Stack space="space.050">{fixButton(f)}<Button appearance="subtle" spacing="compact" onClick={() => setDialog({ kind: 'requirement', item: requirement(f.requirementId) })}>Edit</Button></Stack> },
                    ],
                  };
                })} />
            </Stack>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200' })}>
            <Stack space="space.200">
              <Inline spread="space-between" alignBlock="center"><Text>One library, shared by every tender on this site.</Text><Button appearance="primary" onClick={() => setDialog({ kind: 'evidence', item: { forSample: tender.isSample } })}>Add evidence</Button></Inline>
              {evidence.length === 0 ? <Text>No evidence yet.</Text> : null}
              <DynamicTable
                head={{ cells: [{ key: 'name', content: 'Evidence', isSortable: true }, { key: 'type', content: 'Type', isSortable: true }, { key: 'detail', content: 'Details' }, { key: 'owner', content: 'Team' }, { key: 'do', content: '' }] }}
                rowsPerPage={20}
                rows={evidence.map((e) => ({
                  key: e.id,
                  cells: [
                    { key: e.name, content: e.link ? <Link href={e.link} openNewTab>{e.name}</Link> : <Text>{e.name}</Text> },
                    { key: e.type, content: <Text>{e.type}</Text> },
                    { key: 'detail', content: <Text>{[e.expiry && `Expires ${e.expiry}`, e.completedOn && `Completed ${e.completedOn}`, e.value !== undefined && `${e.currency ?? ''} ${e.value.toLocaleString('en-US')}`.trim()].filter(Boolean).join(', ') || '-'}</Text> },
                    { key: 'owner', content: <Text>{e.owner ?? '-'}</Text> },
                    { key: 'do', content: <ButtonGroup><Button spacing="compact" onClick={() => setDialog({ kind: 'evidence', item: e })}>Update</Button><Button appearance="subtle" spacing="compact" isDisabled={Boolean(busy)} onClick={() => act(e.id, 'deleteEvidence', { id: e.id })}>Remove</Button></ButtonGroup> },
                  ],
                }))} />
            </Stack>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200' })}>
            {questions.length === 0 ? <Text>There is nothing to ask the buyer.</Text> : (
              <Stack space="space.150">
                <Text>Copy these into your message to the buyer.</Text>
                {questions.map((q, i) => <Text key={q.requirementId}>{`${i + 1}. ${q.question}`}</Text>)}
              </Stack>
            )}
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200' })}>
            <Stack space="space.200">
              <Label labelFor="quote">Add a requirement that was missed</Label>
              <Textfield key={quoteKey} id="quote" placeholder="Paste the exact words from the tender" onChange={(e: any) => setQuote(e.target.value)} />
              <HelperMessage>If the words aren't in the tender, TenderProof rejects them.</HelperMessage>
              <Box><LoadingButton isLoading={busy === 'quote'} isDisabled={!quote.trim()} onClick={() => attempt('quote', async () => {
                setQuoteResult(null);
                try {
                  await call('addRequirement', { tenderId: tender.id, quote });
                } catch (e) {
                  setQuoteResult({ ok: false, text: (e as Error).message });
                  return;
                }
                setQuote('');
                setQuoteKey((k) => k + 1);
                setQuoteResult({ ok: true, text: 'Found in the tender. Review it on the Requirements tab.' });
                await refresh(selected);
              })}>Check and add</LoadingButton></Box>
              {quoteResult ? <SectionMessage appearance={quoteResult.ok ? 'success' : 'error'}><Text>{quoteResult.text}</Text></SectionMessage> : null}
              <Heading size="small">Tender text</Heading>
              {tender.text.split(/\n+/).map((line, i) => <Text key={i}>{line}</Text>)}
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>

      {addTender}
      <ModalTransition>
        {dialog?.kind === 'requirement' ? <RequirementForm close={close} submit={submit} item={dialog.item} tenderId={tender.id} types={types} /> : null}
        {dialog?.kind === 'decide' ? <DecideForm close={close} submit={submit} item={dialog.item} tenderId={tender.id} /> : null}
        {dialog?.kind === 'evidence' ? <EvidenceForm close={close} submit={submit} item={dialog.item} types={types} /> : null}
        {dialog?.kind === 'tasks' ? <TasksForm close={close} submit={submit} gaps={gaps} tasks={tasks} tenderId={tender.id} /> : null}
        {dialog?.kind === 'delete' ? (
          <Dialogue title="Delete this tender?" close={close} saveLabel="Delete" danger save={() => submit('deleteTender', { tenderId: tender.id })}>
            <Text>{`This removes "${tender.name}" and its requirements from TenderProof. Your evidence and Jira work items stay.`}</Text>
          </Dialogue>
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
