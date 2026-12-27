// Бизнес-логика расписания: константы и чистые функции.
// Никаких побочных эффектов — без React, без localStorage, без fetch.
// Здесь только правила предметной области:
// порядок дней, время пар, чередование недель, сравнение и группировка записей.

import { isDayOff } from './calendar';
import type {
  DayCode,
  LectureTimes,
  LectureTimeState,
  ScheduleChanges,
  ScheduleRecord,
  Slot,
  WeekType,
} from './types';

export const DAY_ORDER: readonly DayCode[] = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// Актуальное расписание звонков (часы берём из списка, а не из старой схемы).
export const LECTURE_TIMES: LectureTimes = {
  1: '8:00 - 9:35',
  2: '9:50 - 11:25',
  3: '11:55 - 13:30',
  4: '13:45 - 15:20',
  5: '15:50 - 17:25',
  6: '17:40 - 19:15',
};

// Минуты к «ЧЧ:ММ» (переход через час/сутки учитывается, но для расписания это лишь
// прибавка к началу пары, так что часы редко выходят за 0..23).
function addMinutes(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + mins;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const TIME_PATTERN = /^\d{1,2}:\d{2}$/;

// Переопределение времени пары из данных: одно значение («17:00») — только начало,
// конец = +95 мин; два значения («17:00-19:00» или «17:00 – 19:00») — начало и конец.
// Возвращает span-строку в том же виде, что LECTURE_TIMES («17:00 - 18:35»), либо null.
export function normalizeOverrideTime(raw: unknown): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  const times = value
    .split(/\s*[-–—]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const start = times[0];
  // В ячейке бывает текст вроде «по звонку»: такие значения лучше игнорировать,
  // иначе в расписании появится «NaN:NaN».
  if (!start || !TIME_PATTERN.test(start)) return null;
  const end = times.length > 1 ? times[1] : addMinutes(start, 95);
  if (!TIME_PATTERN.test(end)) return null;
  return `${start} - ${end}`;
}

// Минтуы {start, end} из span-строки «17:00 - 19:15»; null при некорректном значении.
function parseSpanMinutes(span: string | null | undefined): { start: number; end: number } | null {
  if (!span) return null;
  const [start, end] = span.split('-').map((part) => {
    const [h, m] = part.trim().split(':').map(Number);
    return h * 60 + m;
  });
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { start, end };
}

// Диапазоны звонков из карты «номер пары -> время» для функций состояния времени.
function buildRanges(times: LectureTimes): Array<{ num: number; start: number; end: number }> {
  return Object.entries(times)
    .map(([num, span]) => {
      const parsed = parseSpanMinutes(span);
      return parsed ? { num: Number(num), ...parsed } : null;
    })
    .filter((range): range is { num: number; start: number; end: number } => range !== null);
}

// Минуты от полуночи -> «ЧЧ:ММ».
function formatTime(mins: number): string {
  return `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

// Минуты от полуночи -> «ЧЧ:ММ - ЧЧ:ММ» для span-строки (начало и конец пары).
function formatSpan(start: number, end: number): string {
  return `${formatTime(start)} - ${formatTime(end)}`;
}

// Актуальное время каждой пары дня с учётом каскадного сдвига. Первое переопределение
// задаёт точку, дальше пары «тащатся» за ним: до него идут по базовому расписанию звонков,
// после — из конца предыдущей + 10 минут перерыва (пара = 95 мин), пока следующая пара
// снова не задаст своё время. dayMap — «номер пары -> record».
export function buildDayTimes(
  dayMap: Partial<Record<number, Pick<ScheduleRecord, 'overrideTime'> | undefined>>,
): LectureTimes {
  const times: LectureTimes = {};
  let prevEnd: number | null = null;
  let cascading = false;
  for (let num = 1; num <= 6; num++) {
    const override = normalizeOverrideTime(dayMap[num]?.overrideTime);
    if (override) {
      times[num] = override;
      prevEnd = parseSpanMinutes(override)?.end ?? null;
      cascading = true;
    } else if (!cascading) {
      // До первого переопределения (и когда его нет) — базовое расписание звонков.
      times[num] = LECTURE_TIMES[num];
      prevEnd = parseSpanMinutes(LECTURE_TIMES[num])?.end ?? null;
    } else {
      const start: number = (prevEnd ?? 0) + 10;
      const end: number = start + 95;
      times[num] = formatSpan(start, end);
      prevEnd = end;
    }
  }
  return times;
}

// Выделить название дисциплины и тип занятия из строки вида
// «Технологии и фронтиры в области комп. наук и ИИ (лекция)».
export function parseDiscipline(raw: string | null | undefined): {
  name: string;
  type: string | null;
} {
  const value = (raw || '').trim();
  const match = value.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (match) {
    return { name: match[1].trim(), type: match[2].trim() };
  }
  return { name: value, type: null };
}

// Привести ФИО преподавателя к виду «Фамилия И. О.»:
// «Каплицкий Иван Олегович» -> «Каплицкий И. О.», «Каплицкий И.О.» -> «Каплицкий И. О.».
// Если имени нет (или в поле не человек, например «индивидуально») — возвращаем как есть.
export function formatTeacher(raw: unknown): string {
  const name = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return '';
  const parts = name.split(' ');
  const surname = parts[0];
  const rest = parts.slice(1);
  if (!rest.length) return surname;

  const initials = rest
    .map((part) => {
      const letters = part.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
      if (!letters) return '';
      // «И. О.» / «И.О.» — несколько инициалов подряд, берём все;
      // «Иван» — полное имя, берём первую букву.
      return part.includes('.') || letters.length === 1 ? letters : letters[0];
    })
    .filter(Boolean)
    .map((seg) => `${seg.toUpperCase().split('').join('. ')}.`)
    .join(' ');
  return initials ? `${surname} ${initials}` : surname;
}

// Первый день недели (понедельник) с обнулённым временем.
function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const diff = (d.getDay() + 6) % 7; // сколько дней прошло с понедельника
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Понедельник недели, которую считаем «текущей» для даты. Для воскресенья это
// понедельник следующей недели: в воскресенье расписание уже открыто под будущую
// неделю (завтра начинается новая), а не под только что закончившуюся — воскресенья
// в расписании нет, и подсвечивать понедельник ушедшей недели некорректно.
function startOfCurrentWeek(date: Date): Date {
  const d = new Date(date);
  const diff = (d.getDay() + 6) % 7; // сколько дней прошло с понедельника этой недели
  d.setDate(d.getDate() - diff);
  if (date.getDay() === 0) d.setDate(d.getDate() + 7); // вс -> пн следующей недели
  d.setHours(0, 0, 0, 0);
  return d;
}

// Какая неделя сейчас: 1 сентября — верхняя, далее чередуется.
// Отсчитываем полные недели от недели, содержащей 1 сентября.
export function getCurrentWeekType(date: Date = new Date()): WeekType {
  const refDate = new Date(date.getFullYear(), 8, 1); // сентябрь = месяц 8
  const refMonday = startOfWeek(refDate);
  const currentMonday = startOfCurrentWeek(date);
  const diffWeeks = Math.round(
    (currentMonday.getTime() - refMonday.getTime()) / (7 * 24 * 60 * 60 * 1000),
  );
  const normalized = ((diffWeeks % 2) + 2) % 2; // всегда 0 или 1, без минусов
  return normalized === 0 ? 'upper' : 'lower';
}

// Код дня недели (пн..сб) для сегодняшней даты; если воскресенье — в расписании его нет,
// возвращаем понедельник как разумное значение по умолчанию.
export function getTodayDayCode(date: Date = new Date()): DayCode {
  const map = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const code = map[date.getDay()];
  return (DAY_ORDER as readonly string[]).includes(code) ? (code as DayCode) : 'пн';
}

// Даты всех дней (пн..сб) для недели со сдвигом offset от текущей:
// 0 — текущая неделя, +1 — следующая, -1 — предыдущая и т.д. (листается в обе стороны).
export function getDayDates(offset: number, date: Date = new Date()): Record<DayCode, Date> {
  const monday = new Date(startOfCurrentWeek(date).getTime() + offset * 7 * 24 * 60 * 60 * 1000);
  return Object.fromEntries(
    DAY_ORDER.map((day, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return [day, d];
    }),
  ) as Record<DayCode, Date>;
}

// Ключ календарной даты «yyyy-mm-dd» по локальному времени: с ним сравниваются
// дедлайны заданий, чтобы не зависеть от часового пояса и времени суток.
export function dateKey(date: Date | null): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// Сколько дней вперёд ищем пару дисциплины: двух недель хватает на чередование
// верхней/нижней недели, остальное — страховка на каникулы и пустые недели.
const NEXT_PAIR_LOOKAHEAD_DAYS = 120;

// Дата ближайшей пары дисциплины начиная с сегодняшних суток (полночь локального
// времени) или null, если пар не нашлось. Используется записями: дедлайн, который
// приходится на день следующей пары, показываем акцентным цветом. Отсчёт от начала
// суток, а не от текущего момента: сегодняшняя пара уже могла закончиться, но
// дедлайн на ней всё ещё «сегодняшний». Отменённые по дате пары пропускаем.
export function getNextDisciplinePairDate(
  schedule: ScheduleRecord[],
  discipline: string,
  now: Date = new Date(),
): Date | null {
  const name = typeof discipline === 'string' ? discipline.trim() : '';
  if (!name || !Array.isArray(schedule) || !schedule.length) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let offset = 0; offset < NEXT_PAIR_LOOKAHEAD_DAYS; offset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    // Воскресенья в расписании нет; getTodayDayCode вернул бы для него «пн».
    if (date.getDay() === 0 || isDayOff(date)) continue;
    const day = getTodayDayCode(date);
    const week = getCurrentWeekType(date);
    const hasPair = schedule.some(
      (entry) =>
        entry?.discipline === name &&
        entry?.week === week &&
        entry?.day === day &&
        !isCancelledOn(entry.cancelDate, date),
    );
    if (hasPair) return date;
  }
  return null;
}

// Соседний день расписания: delta +1 — следующий, −1 — предыдущий.
// На краях недели (сб ↔ пн) сдвигает и weekOffset: сб -> пн следующей недели,
// пн -> сб предыдущей. Неизвестный день возвращаем как есть.
export function shiftDay(
  day: string,
  weekOffset: number,
  delta: number,
): { day: string; weekOffset: number } {
  const idx = DAY_ORDER.indexOf(day as DayCode);
  if (idx === -1) return { day, weekOffset };
  const next = idx + delta;
  if (next < 0) return { day: DAY_ORDER[DAY_ORDER.length - 1], weekOffset: weekOffset - 1 };
  if (next >= DAY_ORDER.length) return { day: DAY_ORDER[0], weekOffset: weekOffset + 1 };
  return { day: DAY_ORDER[next], weekOffset };
}

// Пара отменена, если cancelDate совпадает с датой показа. Поддерживаем форматы
// ISO (yyyy-mm-dd), dd.mm.yyyy, dd.mm.yy (двузначный год) и dd.mm (без года).
export function isCancelledOn(cancelDate: unknown, date: Date): boolean {
  if (!cancelDate) return false;
  const s = String(cancelDate).trim();
  let d: number, m: number, y: number | null;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    [y, m, d] = [+match[1], +match[2], +match[3]];
  } else if ((match = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
  } else if ((match = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2})$/))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
    y = y <= 69 ? 2000 + y : 1900 + y;
  } else if ((match = s.match(/^(\d{1,2})\.(\d{1,2})$/))) {
    [d, m] = [+match[1], +match[2]];
    y = null;
  } else {
    return false;
  }
  if (y !== null && y !== date.getFullYear()) return false;
  return m === date.getMonth() + 1 && d === date.getDate();
}

// Номер пары, которая идёт прямо сейчас (если текущее время попадает в её диапазон),
// иначе null. times — карта «номер пары -> время» (по умолчанию базовое расписание),
// чтобы учитывать переопределение времени отдельной пары.
export function getCurrentLectureNumber(
  date: Date = new Date(),
  times: LectureTimes = LECTURE_TIMES,
): number | null {
  const mins = date.getHours() * 60 + date.getMinutes();
  const found = buildRanges(times).find((r) => mins >= r.start && mins < r.end);
  return found ? found.num : null;
}

// Состояние времени относительно звонков: какая пара идёт сейчас ('ongoing') или
// какая начнётся следующей во время перемены ('upcoming'); null — когда подходящих
// пар больше нет. isAvailable(num) говорит, есть ли у пары запись и не отменена ли
// она; times — карта «номер пары -> время» для учёта переопределения. Пустые и
// отменённые пары пропускаем: если сейчас время отменённой пары или перемена,
// показываем следующую актуальную (upcoming) и подсвечиваем её начало.
export function getLectureTimeState(
  date: Date = new Date(),
  isAvailable: (num: number) => boolean = () => true,
  times: LectureTimes = LECTURE_TIMES,
): LectureTimeState | null {
  const mins = date.getHours() * 60 + date.getMinutes();
  const found = buildRanges(times).find((r) => isAvailable(r.num) && mins < r.end);
  if (!found) return null;
  return { num: found.num, status: mins < found.start ? 'upcoming' : 'ongoing' };
}

// Сколько минут осталось до конца идущей пары ('ongoing') или до начала следующей
// ('upcoming'); null, если время уже вышло. Используется для подписи под временем.
export function getMinutesRemaining(
  state: LectureTimeState | null,
  date: Date = new Date(),
  times: LectureTimes = LECTURE_TIMES,
): number | null {
  if (!state) return null;
  const span = parseSpanMinutes(times[state.num]);
  if (!span) return null;
  const target = state.status === 'ongoing' ? span.end : span.start;
  const targetWithDay = target + (state.dayOffset ?? 0) * 24 * 60;
  const delta = targetWithDay - (date.getHours() * 60 + date.getMinutes());
  return delta > 0 ? delta : null;
}

// Внутренний перерыв пары: пара — это 2 академических часа по 45 минут, короткий
// перерыв внутри через 45 минут от начала. Для идущей пары возвращает
// { time: «ЧЧ:ММ» перерыва, remaining: минуты до него }, либо null, когда время
// пары неизвестно или статус не 'ongoing'. remaining > 0 — перерыв ещё не наступил.
export function getPairBreakInfo(
  state: LectureTimeState | null,
  date: Date = new Date(),
  times: LectureTimes = LECTURE_TIMES,
): { time: string; remaining: number } | null {
  if (state?.status !== 'ongoing') return null;
  const span = parseSpanMinutes(times[state.num]);
  if (!span) return null;
  const breakMin = span.start + 45;
  const nowMin = date.getHours() * 60 + date.getMinutes();
  return { time: formatTime(breakMin), remaining: breakMin - nowMin };
}

// Сравнивает две записи пары по всем содержательным полям.
function entriesEqual(
  a: ScheduleRecord | null | undefined,
  b: ScheduleRecord | null | undefined,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.discipline === b.discipline &&
    a.format === b.format &&
    a.teacher === b.teacher &&
    a.audience === b.audience &&
    a.subgroup === b.subgroup &&
    a.cancelDate === b.cancelDate &&
    a.overrideTime === b.overrideTime &&
    a.isSelectable === b.isSelectable &&
    a.isExtra === b.isExtra &&
    a.week === b.week &&
    a.day === b.day &&
    a.lectureNumber === b.lectureNumber
  );
}

// Возвращает diff между старым и новым расписанием в виде
// { [week]: { [day]: { [lectureNumber]: { old, new } } } } — только изменившиеся пары.
// old / new могут быть null (пара добавлена или удалена).
export function diffSchedule(
  oldList: ScheduleRecord[],
  newList: ScheduleRecord[],
): ScheduleChanges {
  if (!oldList.length) return {}; // старых данных нет — нечего сравнивать

  const newMap = new Map(newList.map((e) => [`${e.week}|${e.day}|${e.lectureNumber}`, e]));
  const oldMap = new Map(oldList.map((e) => [`${e.week}|${e.day}|${e.lectureNumber}`, e]));
  const keys = new Set([...oldMap.keys(), ...newMap.keys()]);

  const result: ScheduleChanges = {};
  for (const key of keys) {
    const oldEntry = oldMap.get(key);
    const newEntry = newMap.get(key);
    if (entriesEqual(oldEntry, newEntry)) continue;

    const [week, day, num] = key.split('|');
    result[week] ||= {};
    result[week][day] ||= {};
    result[week][day][Number(num)] = { old: oldEntry || null, new: newEntry || null };
  }
  return result;
}

// Записи одной недели, сгруппированные по дню и номеру пары:
// { [day]: { [lectureNumber]: record } }.
export function groupByWeekDay(
  schedule: ScheduleRecord[],
  week: WeekType,
): Record<string, Record<number, ScheduleRecord>> {
  const map: Record<string, Record<number, ScheduleRecord>> = Object.fromEntries(
    DAY_ORDER.map((d) => [d, {}]),
  );
  schedule.forEach((item) => {
    if (item.week !== week) return;
    if (!map[item.day]) return;
    map[item.day][item.lectureNumber] = item;
  });
  return map;
}

// Порядок просмотра изменений: сначала текущая неделя (пн..сб), потом следующая (пн..сб),
// только изменённые дни. Так «Далее» при исчерпании недели переходит на следующую.
export function buildReviewSteps(
  changes: ScheduleChanges,
  currentWeek: WeekType,
): Array<{ week: WeekType; day: string }> {
  const otherWeek = currentWeek === 'upper' ? 'lower' : 'upper';
  const daysOf = (w: WeekType) =>
    changes[w]
      ? DAY_ORDER.filter((d) => changes[w][d] && Object.keys(changes[w][d]).length).map((d) => ({
          week: w,
          day: d,
        }))
      : [];
  return [...daysOf(currentWeek), ...daysOf(otherWeek)];
}

// Выбор пар, на которые ходим: у пары есть флаг «селектабельна» — это одна из нескольких
// параллельных (та же дисциплина в разных подгруппах), и пользователь отмечает, на какие
// пойдёт. Выбрать можно сколько угодно пар.
export function isSelectableRecord(record: ScheduleRecord | null | undefined): boolean {
  return !!record?.isSelectable;
}

// Ключ пары для выбора — неделя + день + номер. Верхняя и нижняя недели — отдельные
// пары даже в том же слоте, поэтому выбор по неделям свой.
export function pairKey(record: Pick<ScheduleRecord, 'week' | 'day' | 'lectureNumber'> | Slot) {
  return `${record.week}|${record.day}|${record.lectureNumber}`;
}

// Состояние слота строки расписания: какие действия доступны в меню и как отобразить строку.
// Чистая функция — предикаты выбора пары/физ-ры/добора передаются параметрами, поэтому не
// зависит от стора. Возвращает ключ слота (единый для «не ходить» и физ-ры) и флаги для вёрстки.
// Доборная пара (isExtra) выключается целой дисциплиной, поэтому для неё персональный пункт
// «Убрать <пару>» не показываем: иначе рядом оказались бы два похожих действия с разным охватом.
export type SlotPredicates = {
  week: string;
  day: string;
  lectureNumber: number;
  isActive: (slot: Slot) => boolean;
  isInactive: (slot: Slot) => boolean;
  isGym: (slot: Slot) => boolean;
  isExtraDisabled?: (entry: ScheduleRecord) => boolean;
};

export type SlotState = {
  slot: Slot;
  sel: boolean;
  extra: boolean;
  active: boolean;
  gym: boolean;
  rowMenu: boolean;
  showGymItem: boolean;
  gymItemLabel: string;
  showExtraItem: boolean;
  extraItemLabel: string;
  dimmed: boolean;
};

export function getSlotState(
  entry: ScheduleRecord | null | undefined,
  {
    week,
    day,
    lectureNumber,
    isActive,
    isInactive,
    isGym,
    isExtraDisabled = () => false,
  }: SlotPredicates,
): SlotState {
  const slot = { week, day, lectureNumber };
  const extra = !!entry?.isExtra && !!entry.discipline;
  const sel = isSelectableRecord(entry) && !extra;
  const empty = !entry?.discipline;
  const extraDisabled = extra && entry ? isExtraDisabled(entry) : false;
  // Для добора «активность» хранится не в слоте, а в наборе выключенных дисциплин.
  const active = extra ? !extraDisabled : isActive(slot);
  const inactive = extra ? extraDisabled : isInactive(slot);
  const gym = isGym(slot);
  // Физ-ру можно поставить на пустую пару или «не ходить», убрать — если она стоит.
  const showGymItem = gym || empty || inactive;
  const gymItemLabel = gym ? 'Убрать физ-ру' : 'Поставить физ-ру';
  const showExtraItem = extra;
  // Подпись без названия дисциплины: меню ограничено по ширине, длинное название обрезалось
  // бы многоточием, а действие всё равно относится ко всем парам дисциплины. У пустой/обычной
  // строки entry может не быть вовсе, поэтому подпись собираем только для добора.
  const extraItemLabel = extra
    ? extraDisabled
      ? 'Поставить дисциплину'
      : 'Убрать дисциплину'
    : '';
  // Кнопка-точки нужна, если в меню есть хотя бы одно действие: выбрать пару, поставить
  // физ-ру, выключить добор или освободить слот. Ряд затемняем только когда пара исключена
  // и физ-ры нет.
  const rowMenu = sel || extra || empty || inactive || gym;
  const dimmed = inactive && !gym;
  return {
    slot,
    sel,
    extra,
    active,
    gym,
    rowMenu,
    showGymItem,
    gymItemLabel,
    showExtraItem,
    extraItemLabel,
    dimmed,
  };
}
