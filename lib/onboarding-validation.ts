type DatedWork = { starts_on: string; ends_on: string };
export type OnboardingDateIssue = { message: string; entryIndex?: number };

function day(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

/** Both endpoints are included. Null means the date range is incomplete or reversed. */
export function onboardingWeekdays(start: string, end: string): number | null {
  const first = day(start), last = day(end);
  if (!first || !last || end < start) return null;
  const days = (last.getTime() - first.getTime()) / 86400000 + 1;
  let weekdays = Math.floor(days / 7) * 5;
  for (let i = 0; i < days % 7; i++) {
    const dow = (first.getUTCDay() + i) % 7;
    if (dow !== 0 && dow !== 6) weekdays++;
  }
  return weekdays;
}

type HoursDraft = DatedWork & { hoursOverride: string | null };

export function onboardingHours(entry: HoursDraft): string {
  if (entry.hoursOverride !== null) return entry.hoursOverride;
  const weekdays = onboardingWeekdays(entry.starts_on, entry.ends_on);
  return weekdays === null ? '' : String(weekdays * 8);
}

export function onboardingEntryIssue(work: (HoursDraft & { title: string; kind: string })[]) {
  for (const [entryIndex, entry] of work.entries()) {
    const name = entry.title.trim();
    if (!name) return { entryIndex, field: 'title', message: `Enter a name for entry ${entryIndex + 1}.` };
    const weekdays = onboardingWeekdays(entry.starts_on, entry.ends_on);
    if (weekdays === 0) return { entryIndex, field: 'start', message: `Include at least one weekday for “${name}”.` };
    const raw = onboardingHours(entry), hours = Number(raw);
    if (!raw.trim() || !Number.isFinite(hours) || hours <= 0)
      return { entryIndex, field: 'hours', message: `Enter total hours greater than 0 for “${name}”.` };
    if (Number(hours.toFixed(2)) !== hours)
      return { entryIndex, field: 'hours', message: `Use at most two decimal places for “${name}”.` };
    const dailyLimit = entry.kind === 'LEAVE' ? 8 : 24;
    if (weekdays !== null && hours > weekdays * dailyLimit)
      return { entryIndex, field: 'hours', message: `Enter no more than ${weekdays * dailyLimit} hours for “${name}” (${dailyLimit} hours per weekday).` };
  }
  return null;
}

/** Match the server's date limits without submitting an invalid setup. */
export function onboardingDateIssue(start: string, end: string, work: DatedWork[]): OnboardingDateIssue | null {
  const first = day(start), last = day(end);
  if (!first || !last) return { message: 'Enter valid Period starts and Period ends dates in Current work & leave.' };
  if (end < start) return { message: `Period ends (${end}) must be on or after Period starts (${start}). Correct the confirmation period.` };
  const firstMonday = first.getTime() - ((first.getUTCDay() + 6) % 7) * 86400000;
  const lastSunday = last.getTime() + (6 - (last.getUTCDay() + 6) % 7) * 86400000;
  if ((lastSunday - firstMonday) / 86400000 > 90) {
    return { message: 'The confirmation period can cover at most 13 complete weeks. Choose an earlier Period ends date.' };
  }
  for (const [entryIndex, entry] of work.entries()) {
    const label = `Entry ${entryIndex + 1}`;
    const entryStart = day(entry.starts_on), entryEnd = day(entry.ends_on);
    if (!entryStart || !entryEnd) return { entryIndex, message: `${label}: enter valid Start and End dates.` };
    if (entry.ends_on < entry.starts_on) return { entryIndex, message: `${label}: End (${entry.ends_on}) is before Start (${entry.starts_on}). Set End on or after Start.` };
    if (entry.starts_on < start || entry.ends_on > end) return { entryIndex,
      message: `${label}: ${entry.starts_on} to ${entry.ends_on} falls outside your confirmed period (${start} to ${end}). Change this entry's Start and End dates to fit that period, or extend the confirmation period to include it (up to 13 complete weeks).` };
    if ((entryEnd.getTime() - entryStart.getTime()) / 86400000 > 83) return { entryIndex,
      message: `${label}: ${entry.starts_on} to ${entry.ends_on} is longer than 12 weeks. Split this work or leave into separate entries of at most 12 weeks each.` };
  }
  return null;
}
