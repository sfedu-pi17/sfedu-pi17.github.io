// Личные записи по дисциплинам: чистые операции над map вида
// { [discipline]: [{ id, kind?, title?, text, createdAt, deadline?, archivedAt?, attachments? }] }.
// kind — вид записи: задание (по умолчанию) или заметка; у заметки нет чекбокса
// выполнения и дедлайна, поэтому она никогда не уходит в архив. title необязателен,
// text — тело записи, createdAt — момент создания, deadline — календарная дата
// «yyyy-mm-dd» (необязательно), archivedAt — момент выполнения (такие задания уходят
// в архив). Файлы хранятся отдельно (IndexedDB), здесь — только метаданные вложений.
// Без React и браузерных API — логику можно покрыть тестами и переиспользовать.
// Невалидная операция возвращает исходный map по ссылке, чтобы хук не сохранял и
// не перерендеривал зря.

import type {
  ArchiveRetention,
  Attachment,
  Item,
  ItemKind,
  ItemNote,
  NoteSegment,
  RecordsMap,
} from './types';

export const EMPTY_ITEMS: Item[] = Object.freeze([]) as unknown as Item[];
export const EMPTY_ATTACHMENTS: Attachment[] = Object.freeze([]) as unknown as Attachment[];

export const ITEM_KIND_TASK = 'task';
export const ITEM_KIND_NOTE = 'note';

// Физ-ра ставится поверх расписания и не приходит из CSV, поэтому у её записей
// нет названия дисциплины-ключа — используем постоянную подпись.
export const GYM_DISCIPLINE = 'Физ-ра';
const EMPTY_SEGMENTS: NoteSegment[] = Object.freeze([]) as unknown as NoteSegment[];

const DAY_MS = 24 * 60 * 60 * 1000;

// Сроки автоочистки архива. Значения хранятся в localStorage как ключи, поэтому
// пустые сроки не задаём: «месяц» — это 30 дней, а не календарный месяц.
export const ARCHIVE_RETENTION_MS: Readonly<Record<ArchiveRetention, number>> = Object.freeze({
  immediate: 0,
  day: DAY_MS,
  week: 7 * DAY_MS,
  month: 30 * DAY_MS,
  twoMonths: 60 * DAY_MS,
  threeMonths: 90 * DAY_MS,
  sixMonths: 180 * DAY_MS,
  year: 365 * DAY_MS,
});

export const DEFAULT_ARCHIVE_RETENTION: ArchiveRetention = 'month';

export const ARCHIVE_RETENTION_OPTIONS: ReadonlyArray<{ value: ArchiveRetention; label: string }> =
  Object.freeze([
    { value: 'immediate', label: 'Сразу' },
    { value: 'day', label: 'Через день' },
    { value: 'week', label: 'Через неделю' },
    { value: 'month', label: 'Через месяц' },
    { value: 'twoMonths', label: 'Через 2 месяца' },
    { value: 'threeMonths', label: 'Через 3 месяца' },
    { value: 'sixMonths', label: 'Через 6 месяцев' },
    { value: 'year', label: 'Через год' },
  ]);

export function isArchiveRetention(value: unknown): value is ArchiveRetention {
  return typeof value === 'string' && Object.hasOwn(ARCHIVE_RETENTION_MS, value);
}

export function retentionMs(value: unknown): number {
  return isArchiveRetention(value) ? ARCHIVE_RETENTION_MS[value] : ARCHIVE_RETENTION_MS.month;
}

export function normalizeDiscipline(discipline: unknown): string {
  return typeof discipline === 'string' ? discipline.trim() : '';
}

// Календарная дата «yyyy-mm-dd», существующая на самом деле (31.02 не пройдёт).
export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

// Для отсутствующей дисциплины — одна и та же ссылка на пустой массив,
// чтобы потребитель не перерисовывался при каждом вызове.
export function itemsOf(map: RecordsMap | null | undefined, discipline: unknown): Item[] {
  const key = normalizeDiscipline(discipline);
  if (!key) return EMPTY_ITEMS;
  const items = map?.[key];
  return Array.isArray(items) && items.length ? items : EMPTY_ITEMS;
}

export function attachmentsOf(
  item: Item | { attachments?: Attachment[] } | null | undefined,
): Attachment[] {
  return Array.isArray(item?.attachments) && item.attachments.length
    ? item.attachments
    : EMPTY_ATTACHMENTS;
}

// Все id вложений в map. Один и тот же файл может упоминаться в нескольких
// записях (например, после импорта одного задания), поэтому удалять blob можно
// только когда на него больше никто не ссылается.
export function attachmentIds(map: RecordsMap | null | undefined): string[] {
  const ids: string[] = [];
  for (const items of Object.values(map || {})) {
    for (const item of items) {
      for (const attachment of attachmentsOf(item)) ids.push(attachment.id);
    }
  }
  return ids;
}

// Файлы, которые были в prev, но больше не упоминаются ни в одной записи next.
export function removedAttachmentIds(prev: RecordsMap, next: RecordsMap): string[] {
  const kept = new Set(attachmentIds(next));
  return [...new Set(attachmentIds(prev).filter((id) => !kept.has(id)))];
}

// Старые записи не знают о виде: всё, что не помечено заметкой, — задание.
export function itemKind(item: Item | null | undefined): ItemKind {
  return item?.kind === ITEM_KIND_NOTE ? ITEM_KIND_NOTE : ITEM_KIND_TASK;
}

export function isNote(item: Item | null | undefined): boolean {
  return item?.kind === ITEM_KIND_NOTE;
}

// Активные записи: задания без archivedAt и все заметки — у заметок чекбокса нет,
// поэтому в архив они не попадают.
export function unfinishedCount(items: Item[]): number {
  return items.reduce((count, item) => (item.archivedAt ? count : count + 1), 0);
}

// Дедлайн незавершённого задания приходится на конкретный день. По этому признаку
// в расписании синим подсвечивается только пара с дедлайном, а счётчик записей
// показывается всегда, независимо от дат. Заметки в подсветке не участвуют.
export function hasUnfinishedDeadlineOn(items: Item[], date: string): boolean {
  if (typeof date !== 'string' || !date) return false;
  return items.some((item) => !item.archivedAt && !isNote(item) && item.deadline === date);
}

export function activeItems(items: Item[]): Item[] {
  return items.some((item) => item.archivedAt) ? items.filter((item) => !item.archivedAt) : items;
}

export function archivedItems(items: Item[]): Item[] {
  return items
    .filter((item) => item.archivedAt)
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
}

// note = { kind?, title?, text, deadline?, html? }. Достаточно заполнить заголовок
// или тело — запись с одним заголовком тоже валидна. html — размеченное тело из
// редактора (жирный, курсив, заголовки, чеклисты); text остаётся плоским для
// превью и поиска. createdAt пишем всегда: по нему в развёрнутой карточке
// показывается дата создания. Заметке дедлайн не нужен: она не участвует в
// подсветке пар, а хранить срок, который никогда не сработает, — обманка.
export function addItem(
  map: RecordsMap,
  discipline: unknown,
  note: ItemNote | null | undefined,
  id: string,
  attachments: Attachment[] = EMPTY_ATTACHMENTS,
  now: number = Date.now(),
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const title = typeof note?.title === 'string' ? note.title.trim() : '';
  const text = typeof note?.text === 'string' ? note.text.trim() : '';
  if (!key || !id || (!title && !text)) return map;
  const kind: ItemKind = note?.kind === ITEM_KIND_NOTE ? ITEM_KIND_NOTE : ITEM_KIND_TASK;
  const item: Item = { id, text, createdAt: now };
  if (kind === ITEM_KIND_NOTE) item.kind = ITEM_KIND_NOTE;
  if (title) item.title = title;
  if (kind === ITEM_KIND_TASK && isDateKey(note?.deadline)) item.deadline = note.deadline;
  if (typeof note?.html === 'string' && note.html.trim()) item.html = note.html.trim();
  // Пустой список вложений не храним, чтобы данные оставались компактными.
  if (attachments.length) item.attachments = [...attachments];
  return { ...map, [key]: [...itemsOf(map, key), item] };
}

// Перестановка активных заданий перетаскиванием: toIndex — место среди активных
// (0..n-1), архивные всегда остаются хвостом списка. Отдельная функция нужна,
// потому что в массиве лежат и активные, и архивные записи.
export function moveItem(
  map: RecordsMap,
  discipline: unknown,
  id: string,
  toIndex: number,
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  if (!Array.isArray(items)) return map;
  const active = items.filter((item) => !item.archivedAt);
  const fromIndex = active.findIndex((item) => item.id === id);
  if (fromIndex === -1) return map;
  const target = Math.max(0, Math.min(active.length - 1, Number(toIndex) || 0));
  if (fromIndex === target) return map;
  const reordered = [...active];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(target, 0, moved);
  return {
    ...map,
    [key]: [...reordered, ...items.filter((item) => item.archivedAt)],
  };
}

// Полное обновление редактируемых полей записи. createdAt и archivedAt — это
// история, а не содержимое, поэтому сохраняются как есть. При переводе задания
// в заметку дедлайн убираем: у заметки нет выполнения, и срок терял бы смысл.
// Невалидную (пустую) запись не сохраняем и возвращаем исходный map по ссылке.
export function updateItem(
  map: RecordsMap,
  discipline: unknown,
  id: string,
  note: ItemNote | null | undefined,
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  const item = items?.find((entry) => entry.id === id);
  if (!item) return map;
  const title = typeof note?.title === 'string' ? note.title.trim() : '';
  const text = typeof note?.text === 'string' ? note.text.trim() : '';
  if (!title && !text) return map;
  const kind: ItemKind = note?.kind === ITEM_KIND_NOTE ? ITEM_KIND_NOTE : ITEM_KIND_TASK;
  const attachments = Array.isArray(note?.attachments) ? note.attachments.filter(Boolean) : [];
  const next: Item = { ...item, text };
  if (kind === ITEM_KIND_NOTE) next.kind = ITEM_KIND_NOTE;
  else delete next.kind;
  if (title) next.title = title;
  else delete next.title;
  if (kind === ITEM_KIND_TASK && isDateKey(note?.deadline)) next.deadline = note.deadline;
  else delete next.deadline;
  const html = typeof note?.html === 'string' ? note.html.trim() : '';
  if (html) next.html = html;
  else delete next.html;
  if (attachments.length) next.attachments = [...attachments];
  else delete next.attachments;
  const unchanged =
    itemKind(item) === kind &&
    next.title === item.title &&
    next.text === item.text &&
    next.deadline === item.deadline &&
    next.html === item.html &&
    sameAttachments(attachmentsOf(item), attachments);
  if (unchanged) return map;
  return { ...map, [key]: items.map((entry) => (entry.id === id ? next : entry)) };
}

function sameAttachments(prev: Attachment[], next: Attachment[]): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((attachment, index) => {
    const other = next[index];
    return (
      attachment.id === other.id &&
      attachment.name === other.name &&
      attachment.type === other.type &&
      attachment.size === other.size &&
      attachment.offset === other.offset
    );
  });
}

// Тело задания — единый поток: текст и вложения идут в том порядке, в котором
// пользователь их вставил. Позиция вложения — offset в символах текста; у старых
// записей его нет, такие вложения считаются дописанными в конец. Функция общая
// для карточки и редактора, поэтому порядок в них всегда совпадает.
export function noteSegments(
  item: { text?: string; attachments?: Attachment[] } | null | undefined,
): NoteSegment[] {
  const text = typeof item?.text === 'string' ? item.text : '';
  const attachments = attachmentsOf(item);
  if (!attachments.length) {
    return text ? [{ type: 'text', text } satisfies NoteSegment] : EMPTY_SEGMENTS;
  }
  const ordered = attachments
    .map((attachment, index) => {
      const rawOffset =
        typeof attachment.offset === 'number' && Number.isFinite(attachment.offset)
          ? Math.trunc(attachment.offset)
          : text.length;
      return {
        attachment,
        index,
        offset: Math.max(0, Math.min(text.length, rawOffset)),
      };
    })
    .sort((a, b) => a.offset - b.offset || a.index - b.index);
  const segments: NoteSegment[] = [];
  let cursor = 0;
  for (const entry of ordered) {
    if (entry.offset > cursor) {
      segments.push({ type: 'text', text: text.slice(cursor, entry.offset) });
      cursor = entry.offset;
    }
    segments.push({ type: 'attachment', attachment: entry.attachment });
  }
  if (cursor < text.length) segments.push({ type: 'text', text: text.slice(cursor) });
  return segments;
}

// Прикрепить файлы к уже существующему заданию.
export function attachFiles(
  map: RecordsMap,
  discipline: unknown,
  itemId: string,
  attachments: Attachment[],
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  if (!Array.isArray(items) || !attachments.length || !items.some((item) => item.id === itemId)) {
    return map;
  }
  return {
    ...map,
    [key]: items.map((item) =>
      item.id === itemId
        ? { ...item, attachments: [...attachmentsOf(item), ...attachments] }
        : item,
    ),
  };
}

export function removeAttachment(
  map: RecordsMap,
  discipline: unknown,
  itemId: string,
  attachmentId: string,
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  const item = items?.find((entry) => entry.id === itemId);
  if (!item || !attachmentsOf(item).some((attachment) => attachment.id === attachmentId)) {
    return map;
  }
  return {
    ...map,
    [key]: items.map((entry) => {
      if (entry.id !== itemId) return entry;
      const rest = attachmentsOf(entry).filter((attachment) => attachment.id !== attachmentId);
      if (rest.length) return { ...entry, attachments: rest };
      const withoutAttachments = { ...entry };
      delete withoutAttachments.attachments;
      return withoutAttachments;
    }),
  };
}

// Выполнение задания: помечаем моментом времени, а сам перенос в архив делает
// экран (с задержкой и возможностью отменить).
export function archiveItem(
  map: RecordsMap,
  discipline: unknown,
  id: string,
  now: number = Date.now(),
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  const item = items?.find((entry) => entry.id === id);
  if (!item || item.archivedAt) return map;
  return {
    ...map,
    [key]: items.map((entry) => (entry.id === id ? { ...entry, archivedAt: now } : entry)),
  };
}

// Возврат из архива: снимаем отметку выполнения, задание снова становится активным.
export function restoreItem(map: RecordsMap, discipline: unknown, id: string): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  const item = items?.find((entry) => entry.id === id);
  if (!item || !item.archivedAt) return map;
  return {
    ...map,
    [key]: items.map((entry) => {
      if (entry.id !== id) return entry;
      const restored = { ...entry };
      delete restored.archivedAt;
      return restored;
    }),
  };
}

// Удаляет из архива задания, пролежавшие дольше выбранного срока. «Сразу» —
// нулевой срок, поэтому только что выполненное задание убирается немедленно.
export function pruneArchive(
  map: RecordsMap | null | undefined,
  retention: unknown = DEFAULT_ARCHIVE_RETENTION,
  now: number = Date.now(),
): RecordsMap {
  const cutoff = now - retentionMs(retention);
  let changed = false;
  const next: RecordsMap = {};
  for (const [discipline, items] of Object.entries(map || {})) {
    const kept = items.filter((item) => !item.archivedAt || item.archivedAt > cutoff);
    if (kept.length !== items.length) changed = true;
    if (kept.length) next[discipline] = kept;
  }
  return changed ? next : (map ?? {});
}

// Удаление нескольких заданий одной операцией: из архива можно удалить выделенные
// или сразу все, и не хочется прогонять map через цепочку одиночных удалений.
export function removeItems(
  map: RecordsMap,
  discipline: unknown,
  ids: string[] | null | undefined,
): RecordsMap {
  const key = normalizeDiscipline(discipline);
  const items = map?.[key];
  if (!Array.isArray(items) || !ids?.length) return map;
  const drop = new Set(ids);
  const rest = items.filter((item) => !drop.has(item.id));
  if (rest.length === items.length) return map;
  if (rest.length) return { ...map, [key]: rest };
  // Опустевший список дисциплины в хранилище не держим: удаляем и ключ.
  const next = { ...map };
  delete next[key];
  return next;
}

export function removeItem(
  map: RecordsMap,
  discipline: unknown,
  id: string | null | undefined,
): RecordsMap {
  return removeItems(map, discipline, id ? [id] : []);
}

export function sanitizeAttachment(raw: unknown): Attachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const id = typeof data.id === 'string' ? data.id.trim() : '';
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!id || !name) return null;
  const attachment: Attachment = {
    id,
    name,
    type: typeof data.type === 'string' ? data.type : '',
    size:
      typeof data.size === 'number' && Number.isFinite(data.size) && data.size >= 0 ? data.size : 0,
  };
  // Позиция вложения в тексте (см. noteSegments); у старых записей её нет.
  if (typeof data.offset === 'number' && Number.isFinite(data.offset) && data.offset >= 0) {
    attachment.offset = Math.trunc(data.offset);
  }
  return attachment;
}

// Размер файла для подписей: байты, КБ, МБ, ГБ, ТБ. У дробных единиц один знак
// после запятой, пока значение меньше 100, чтобы не терять мелкие размеры.
const FILE_SIZE_UNITS = ['КБ', 'МБ', 'ГБ', 'ТБ'];

function roundedFileSize(value: number): number {
  return value < 100 ? Math.round(value * 10) / 10 : Math.round(value);
}

export function formatFileSize(bytes: unknown): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} Б`;

  let value = bytes / 1024;
  let unitIndex = 0;
  while (unitIndex < FILE_SIZE_UNITS.length - 1 && roundedFileSize(value) >= 1024) {
    value /= 1024;
    unitIndex += 1;
  }

  let text: string;
  if (value < 100) {
    const fixed = value.toFixed(1).replace('.', ',');
    text = fixed.endsWith(',0') ? fixed.slice(0, -2) : fixed;
  } else {
    text = String(Math.round(value));
  }
  return `${text} ${FILE_SIZE_UNITS[unitIndex]}`;
}
