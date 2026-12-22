export type RequirementType = 'VALID_ON_DATE' | 'MIN_VALUE' | 'MIN_COUNT' | 'DOCUMENT' | 'MANUAL';
export type Status = 'MET' | 'GAP' | 'EXPIRES_TOO_SOON' | 'UNCLEAR';
export type Fixability = 'FIXABLE' | 'NOT_FIXABLE' | 'UNKNOWN';
export type Verdict = 'DO_NOT_BID' | 'CLARIFY_FIRST' | 'FIX_THEN_BID' | 'READY' | 'NOT_CHECKED' | 'CLOSED';

/** Dates are plain calendar days: YYYY-MM-DD. */
export type Day = string;

export interface Resolution {
  outcome: 'MET' | 'NOT_MET';
  note: string;
  at: string;
}

export interface Requirement {
  id: string;
  title: string;
  /** Exact words from the tender text. */
  quote: string;
  type: RequirementType;
  /** Which kind of evidence can satisfy this, e.g. "insurance". */
  evidenceType: string;
  mandatory: boolean;
  /** DRAFT requirements are suggestions. They never count until a person confirms them. */
  state: 'DRAFT' | 'CONFIRMED';
  source: 'SAMPLE' | 'RULES' | 'AGENT' | 'PERSON';
  /** Days needed to obtain or renew the evidence. */
  repairDays?: number;
  minValue?: number;
  currency?: string;
  minCount?: number;
  windowYears?: number;
  question?: string;
  resolution?: Resolution;
}

export interface Evidence {
  id: string;
  type: string;
  name: string;
  owner?: string;
  link?: string;
  expiry?: Day;
  value?: number;
  currency?: string;
  completedOn?: Day;
  /** Added while trying a sample tender. Removed when the samples are reset. */
  forSample?: boolean;
}

export interface Tender {
  id: string;
  name: string;
  buyer: string;
  deadline: Day;
  text: string;
  requirements: Requirement[];
  isSample?: boolean;
}

export interface Finding {
  requirementId: string;
  title: string;
  quote: string;
  mandatory: boolean;
  type: RequirementType;
  status: Status;
  reason: string;
  evidenceIds: string[];
  fixability?: Fixability;
  repairDays?: number;
  /** Last calendar day on which work can start and still finish by the deadline. */
  startBy?: Day;
  question?: string;
}

export interface Assessment {
  tenderId: string;
  today: Day;
  deadline: Day;
  daysLeft: number;
  verdict: Verdict;
  explanation: string;
  findings: Finding[];
  counts: Record<Status, number>;
  drafts: number;
}
