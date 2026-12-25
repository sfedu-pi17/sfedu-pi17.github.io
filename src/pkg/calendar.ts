// Учебный календарь 2026/2027: каникулы, сессии и нерабочие праздничные дни.
// Даты включительные, формат — локальный ключ «yyyy-mm-dd».

export type VacationPeriod = {
  id: 'winter' | 'summer';
  title: string;
  start: string;
  end: string;
};

export type ExamSession = {
  id: 'first' | 'second';
  title: string;
  start: string;
  end: string;
};

export type DayOff =
  | { kind: 'vacation'; period: VacationPeriod }
  | { kind: 'exam'; period: ExamSession }
  | { kind: 'holiday'; date: string; newYear: boolean };

export type NonWorkingDay = {
  date: string;
  newYear?: boolean;
};

export const VACATIONS: readonly VacationPeriod[] = [
  {
    id: 'winter',
    title: 'Зимние каникулы',
    start: '2027-01-26',
    end: '2027-02-08',
  },
  {
    id: 'summer',
    title: 'Летние каникулы',
    start: '2027-07-07',
    end: '2027-08-31',
  },
];

export const EXAM_SESSIONS: readonly ExamSession[] = [
  {
    id: 'first',
    title: 'Промежуточная аттестация (1 семестр)',
    start: '2027-01-21',
    end: '2027-01-25',
  },
  {
    id: 'second',
    title: 'Промежуточная аттестация (2 семестр)',
    start: '2027-06-23',
    end: '2027-07-06',
  },
];

export const NON_WORKING_DAYS: readonly NonWorkingDay[] = [
  { date: '2026-11-04' },
  { date: '2026-12-31', newYear: true },
  { date: '2027-01-01', newYear: true },
  { date: '2027-01-02', newYear: true },
  { date: '2027-01-04', newYear: true },
  { date: '2027-01-05', newYear: true },
  { date: '2027-01-06', newYear: true },
  { date: '2027-01-07', newYear: true },
  { date: '2027-01-08', newYear: true },
  { date: '2027-02-23' },
  { date: '2027-03-08' },
  { date: '2027-05-01' },
  { date: '2027-05-10' },
  { date: '2027-06-12' },
];

export function getVacationFor(date: Date): VacationPeriod | null {
  const key = dateKey(date);
  if (!key) return null;
  return VACATIONS.find((period) => key >= period.start && key <= period.end) ?? null;
}

export function getExamSessionFor(date: Date): ExamSession | null {
  const key = dateKey(date);
  if (!key) return null;
  return EXAM_SESSIONS.find((period) => key >= period.start && key <= period.end) ?? null;
}

function findNonWorkingDay(date: Date): NonWorkingDay | null {
  const key = dateKey(date);
  if (!key) return null;
  return NON_WORKING_DAYS.find((day) => day.date === key) ?? null;
}

export function isNonWorkingDay(date: Date): boolean {
  return findNonWorkingDay(date) !== null;
}

export function getDayOff(date: Date): DayOff | null {
  const vacation = getVacationFor(date);
  if (vacation) return { kind: 'vacation', period: vacation };
  const exam = getExamSessionFor(date);
  if (exam) return { kind: 'exam', period: exam };
  const holiday = findNonWorkingDay(date);
  if (holiday) {
    return { kind: 'holiday', date: holiday.date, newYear: Boolean(holiday.newYear) };
  }
  return null;
}

export function isVacation(date: Date): boolean {
  return getVacationFor(date) !== null;
}

export function isDayOff(date: Date): boolean {
  return getDayOff(date) !== null;
}

function dateKey(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
