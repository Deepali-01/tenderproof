import { addDays, addYears } from '../engine/dates';
import type { Day, Evidence, Requirement, Tender } from '../engine/types';

type Seed = Omit<Requirement, 'id' | 'state' | 'source' | 'mandatory'>;

const build = (prefix: string, seeds: Seed[]): Requirement[] =>
  seeds.map((seed, i) => ({ ...seed, id: `${prefix}${i + 1}`, state: 'CONFIRMED', source: 'SAMPLE', mandatory: true }));

const textOf = (intro: string, seeds: Seed[]) => [intro, ...seeds.map((s, i) => `${i + 1}. ${s.quote}`)].join('\n');

const HOSPITAL: Seed[] = [
  { title: 'Company registration', quote: 'Bidders must provide their company registration certificate.', type: 'DOCUMENT', evidenceType: 'registration', repairDays: 5 },
  { title: 'Tax certificate', quote: 'A tax clearance certificate valid on the submission date is required.', type: 'VALID_ON_DATE', evidenceType: 'tax-certificate', repairDays: 7 },
  { title: 'Annual turnover', quote: 'Annual turnover must be at least USD 500,000 in the last financial year.', type: 'MIN_VALUE', evidenceType: 'turnover', minValue: 500000, currency: 'USD', repairDays: 365 },
  { title: 'Similar projects', quote: 'Bidders must have completed at least three similar projects in the last five years.', type: 'MIN_COUNT', evidenceType: 'project', minCount: 3, windowYears: 5, repairDays: 180 },
  { title: 'Public liability insurance', quote: 'Public liability insurance must be valid on the submission date.', type: 'VALID_ON_DATE', evidenceType: 'insurance', repairDays: 4 },
  { title: "Accountant's certificate", quote: "Turnover figures must be supported by an accountant's certificate.", type: 'DOCUMENT', evidenceType: 'accountant-certificate', repairDays: 3 },
  { title: 'Safety policy', quote: 'A written health and safety policy must be included.', type: 'DOCUMENT', evidenceType: 'safety-policy', repairDays: 5 },
  { title: 'Bank letter', quote: 'A letter of good conduct from the bidder\'s bank is required.', type: 'DOCUMENT', evidenceType: 'bank-letter', repairDays: 5 },
  { title: 'Signed declaration', quote: 'The bidder must submit a signed declaration of no conflict of interest.', type: 'DOCUMENT', evidenceType: 'declaration', repairDays: 1 },
  { title: 'Client references', quote: 'At least two client references must be provided.', type: 'MIN_COUNT', evidenceType: 'reference', minCount: 2, repairDays: 5 },
  { title: 'Adequate experience', quote: 'The bidder must show adequate experience in hospital environments.', type: 'MANUAL', evidenceType: 'experience', repairDays: 180, question: 'How many hospital projects, of what size, will you accept as "adequate experience"?' },
  { title: 'Suitable local presence', quote: 'The bidder must maintain a suitable local presence during the contract.', type: 'MANUAL', evidenceType: 'local-presence', repairDays: 60, question: 'Does "suitable local presence" require an office, or is a two-hour response time enough?' },
];

const DATA_CENTRE: Seed[] = [
  { ...HOSPITAL[0] },
  { ...HOSPITAL[1] },
  { title: 'Annual turnover', quote: 'The bidder must have an annual turnover of at least USD 600,000.', type: 'MIN_VALUE', evidenceType: 'turnover', minValue: 600000, currency: 'USD', repairDays: 365 },
  { title: 'ISO 27001 certificate', quote: 'The bidder must hold an ISO 27001 certificate valid on the submission date.', type: 'VALID_ON_DATE', evidenceType: 'iso-27001', repairDays: 45 },
  { title: 'Similar projects', quote: 'At least two similar projects in the past five years must be evidenced.', type: 'MIN_COUNT', evidenceType: 'project', minCount: 2, windowYears: 5, repairDays: 180 },
  { ...HOSPITAL[6] },
  { ...HOSPITAL[8] },
  { title: 'Appropriate staffing', quote: 'Appropriate staffing must be available for night work.', type: 'MANUAL', evidenceType: 'staffing', repairDays: 10, question: 'How many staff, with which qualifications, count as "appropriate staffing" at night?' },
];

/**
 * Every date is counted from `today`, so the demo behaves the same whenever it is loaded.
 * All companies, people and documents are fictional.
 */
export function buildSamples(today: Day, runId: string): { tenders: Tender[]; evidence: Evidence[] } {
  const deadline = addDays(today, 14);
  const evidence: Evidence[] = [
    { id: 'ev-registration', type: 'registration', name: 'Registration certificate', owner: 'Admin' },
    { id: 'ev-tax', type: 'tax-certificate', name: 'Tax clearance certificate', owner: 'Finance', expiry: addDays(today, 200) },
    { id: 'ev-turnover', type: 'turnover', name: 'Last year accounts', owner: 'Finance', value: 820000, currency: 'USD' },
    { id: 'ev-project-1', type: 'project', name: 'Lakeside Clinic rewiring', owner: 'Operations', completedOn: addYears(today, -1) },
    { id: 'ev-project-2', type: 'project', name: 'Northfield School panels', owner: 'Operations', completedOn: addYears(today, -2) },
    { id: 'ev-project-3', type: 'project', name: 'Harbour Offices lighting', owner: 'Operations', completedOn: addYears(today, -4) },
    { id: 'ev-project-4', type: 'project', name: 'Old Mill power upgrade', owner: 'Operations', completedOn: addYears(today, -7) },
    { id: 'ev-insurance', type: 'insurance', name: 'Public liability policy', owner: 'Admin', expiry: addDays(deadline, -5) },
    { id: 'ev-safety', type: 'safety-policy', name: 'Health and safety policy', owner: 'Operations' },
    { id: 'ev-bank', type: 'bank-letter', name: 'Bank conduct letter', owner: 'Finance' },
    { id: 'ev-declaration', type: 'declaration', name: 'Conflict of interest declaration', owner: 'Management' },
    { id: 'ev-ref-1', type: 'reference', name: 'Reference: Lakeside Clinic', owner: 'Sales' },
    { id: 'ev-ref-2', type: 'reference', name: 'Reference: Northfield School', owner: 'Sales' },
  ].map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as unknown as Evidence);

  return {
    evidence,
    tenders: [
      {
        id: `hospital-${runId}`, name: 'City Hospital: electrical maintenance', buyer: 'City Hospital (fictional)', deadline, isSample: true,
        text: textOf('Invitation to tender for electrical maintenance services.', HOSPITAL), requirements: build('A', HOSPITAL),
      },
      {
        id: `datacentre-${runId}`, name: 'Metro Data Centre: power upgrade', buyer: 'Metro Data Centre (fictional)', deadline, isSample: true,
        text: textOf('Invitation to tender for a data centre power upgrade.', DATA_CENTRE), requirements: build('B', DATA_CENTRE),
      },
    ],
  };
}
