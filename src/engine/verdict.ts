import type { Finding, Verdict } from './types';

const names = (items: Finding[]) => items.map((f) => f.title).join(', ');

/**
 * The order matters: one problem that can't be fixed in time ends the bid,
 * however many other questions are still open.
 */
export function decideVerdict(findings: Finding[], daysLeft: number, drafts: number): { verdict: Verdict; explanation: string } {
  if (daysLeft < 0) return { verdict: 'CLOSED', explanation: 'The deadline has passed.' };

  const mandatory = findings.filter((f) => f.mandatory);
  const blocked = mandatory.filter((f) => f.fixability === 'NOT_FIXABLE');
  if (blocked.length > 0) {
    const worst = blocked.reduce((a, b) => (b.repairDays! > a.repairDays! ? b : a));
    return {
      verdict: 'DO_NOT_BID',
      explanation: `${worst.title} needs ${worst.repairDays} days, but only ${daysLeft} are left.`,
    };
  }

  if (findings.length === 0) return { verdict: 'NOT_CHECKED', explanation: 'Confirm at least one requirement first.' };

  const open = mandatory.filter((f) => f.status === 'UNCLEAR' || f.fixability === 'UNKNOWN');
  if (open.length > 0 || drafts > 0) {
    const parts: string[] = [];
    if (open.length > 0) parts.push(`Needs a decision or a repair time: ${names(open)}.`);
    if (drafts > 0) parts.push(`${drafts} suggested requirement${drafts === 1 ? '' : 's'} not reviewed yet.`);
    return { verdict: 'CLARIFY_FIRST', explanation: parts.join(' ') };
  }

  const fixable = mandatory.filter((f) => f.fixability === 'FIXABLE');
  if (fixable.length > 0) {
    return { verdict: 'FIX_THEN_BID', explanation: `Can be fixed within the ${daysLeft} days left: ${names(fixable)}.` };
  }
  return { verdict: 'READY', explanation: 'Every mandatory requirement is met, based on the evidence provided.' };
}
