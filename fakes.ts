/** In-memory stand-ins for Forge storage and Jira, used only by tests. */
export const db = new Map<string, string>();
export const kvs = {
  get: async (key: string) => (db.has(key) ? JSON.parse(db.get(key)!) : undefined),
  set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && db.has(key)) throw new Error('KEY_EXISTS');
    db.set(key, JSON.stringify(value));
  },
  delete: async (key: string) => { db.delete(key); },
};

export const jira = {
  issues: [] as { key: string; fields: any; status: string }[],
  hideDueDate: false,
  refuse: false,
  dropConnectionAfterCreate: false,
  delay: 0,
};
export const reset = () => { db.clear(); Object.assign(jira, { issues: [], hideDueDate: false, refuse: false, dropConnectionAfterCreate: false, delay: 0 }); };

export const route = (parts: TemplateStringsArray, ...values: string[]) =>
  parts.reduce((all, part, i) => all + part + (i < values.length ? encodeURIComponent(values[i]) : ''), '');

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

async function requestJira(path: string, init: { method?: string; body?: string } = {}) {
  if (jira.delay) await new Promise((r) => setTimeout(r, jira.delay));
  if (path.startsWith('/rest/api/3/project/search')) return reply(200, { values: [{ id: '1', key: 'BID', name: 'Bids' }] });
  if (path.includes('/createmeta/')) return reply(200, { issueTypes: [{ id: '9', name: 'Epic', subtask: false, hierarchyLevel: 1 }, { id: '3', name: 'Task', subtask: false, hierarchyLevel: 0 }] });
  if (path.startsWith('/rest/api/3/search/jql')) {
    const label = decodeURIComponent(path).match(/labels = "([^"]+)"/)![1];
    return reply(200, { issues: jira.issues.filter((i) => i.fields.labels?.includes(label)).map((i) => ({ key: i.key })) });
  }
  if (path === '/rest/api/3/issue' && init.method === 'POST') {
    const { fields } = JSON.parse(init.body!);
    if (jira.refuse) return reply(403, { errorMessages: ['You cannot create work here.'] });
    if (jira.hideDueDate && 'duedate' in fields) return reply(400, { errors: { duedate: 'Field cannot be set.' } });
    const key = `BID-${jira.issues.length + 1}`;
    jira.issues.push({ key, fields, status: 'To Do' });
    if (jira.dropConnectionAfterCreate) throw new Error('socket hang up');
    return reply(201, { key });
  }
  const issue = jira.issues.find((i) => path.includes(`/issue/${i.key}?`));
  return issue
    ? reply(200, { fields: { status: { name: issue.status, statusCategory: { key: issue.status === 'Done' ? 'done' : 'new' } } } })
    : reply(404, {});
}
export default { asUser: () => ({ requestJira }) };
