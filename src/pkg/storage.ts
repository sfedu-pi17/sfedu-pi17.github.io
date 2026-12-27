// Работа со стором: кэш расписания в localStorage.
// При открытии страницы сначала показываем сохранённые данные, а свежие
// подтягиваем асинхронно в фоне. Храним версию схемы (envelope): если версия
// в localStorage не совпадает с текущей схемой — кэш несовместим, очищаем
// и работаем как будто его нет. Версия схемы не меняется от деплоя,
// поэтому обновление фронта не стирает расписание у офлайн-пользователя.

import { sanitizeBlocksMap } from './blocks';
import { MOTION_SPEED_DEFAULT, MOTION_SPEED_MAX, MOTION_SPEED_MIN } from './motion';
import {
  DEFAULT_ARCHIVE_RETENTION,
  isArchiveRetention,
  isDateKey,
  ITEM_KIND_NOTE,
  sanitizeAttachment as sanitizeRecordAttachment,
} from './records';
import type {
  ArchiveRetention,
  Attachment,
  BackupSettings,
  BlocksMap,
  ColorSchemeValue,
  Item,
  RecordFile,
  RecordsMap,
  ScheduleRecord,
} from './types';

export { sanitizeAttachment } from './records';

const STORAGE_KEY = 'sfedu.schedule';
// Версия ФОРМАТА кэша (схема данных), а не сборки. Растёт только при изменении структуры
// записей; деплой больше не стирает расписание у офлайн-пользователя.
const SCHEMA_VERSION = 1;

export function loadScheduleCache(): ScheduleRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { version?: unknown; data?: unknown };
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.version === SCHEMA_VERSION &&
      Array.isArray(parsed.data)
    ) {
      return parsed.data as ScheduleRecord[];
    }
    // Несовместимый или старый формат (голый массив) — очистить и работать без кэша.
    localStorage.removeItem(STORAGE_KEY);
    return [];
  } catch {
    return [];
  }
}

export function saveScheduleCache(schedule: ScheduleRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SCHEMA_VERSION, data: schedule }));
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Пары, на которые НЕ ходим (исключённые) — список ключей «неделя|день|номер». По умолчанию
// пара считается посещаемой, поэтому храним только «не ходить». Это пользовательское
// предпочтение отдельно от кэша расписания, поэтому свой ключ и без envelope-версии.
// Пустой список не храним.
const DESELECTED_PAIRS_KEY = 'sfedu.deselectedPairs';

export function loadDeselectedPairs(): string[] {
  try {
    const raw = localStorage.getItem(DESELECTED_PAIRS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDeselectedPairs(keys: string[]): void {
  try {
    if (keys.length) localStorage.setItem(DESELECTED_PAIRS_KEY, JSON.stringify(keys));
    else localStorage.removeItem(DESELECTED_PAIRS_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Пользовательская физ-ра, вставленная в слоты — список ключей «неделя|день|номер».
// Это отдельный слой поверх расписания, независимый от «не ходить». Свой ключ, без envelope.
const GYM_KEY = 'sfedu.gymPairs';

export function loadGymPairs(): string[] {
  try {
    const raw = localStorage.getItem(GYM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGymPairs(keys: string[]): void {
  try {
    if (keys.length) localStorage.setItem(GYM_KEY, JSON.stringify(keys));
    else localStorage.removeItem(GYM_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Дисциплины, доборные пары которых пользователь выключил. Храним названия дисциплин, а не
// слоты: выключение действует на все пары этой дисциплины (обе недели, все дни и подгруппы).
// Отдельный ключ, без envelope — это пользовательское предпочтение, а не кэш расписания.
const DISABLED_EXTRA_DISCIPLINES_KEY = 'sfedu.disabledExtraDisciplines';

export function loadDisabledExtraDisciplines(): string[] {
  try {
    const raw = localStorage.getItem(DISABLED_EXTRA_DISCIPLINES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDisabledExtraDisciplines(names: string[]): void {
  try {
    if (names.length) localStorage.setItem(DISABLED_EXTRA_DISCIPLINES_KEY, JSON.stringify(names));
    else localStorage.removeItem(DISABLED_EXTRA_DISCIPLINES_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Включены ли записи по дисциплинам. По умолчанию выключено; включается из меню настроек.
// Отдельный ключ, без envelope — предпочтение пользователя.
// Имя ключа оставлено старым: смена строки потеряла бы настройку у пользователей.
const RECORDS_ENABLED_KEY = 'sfedu.homeworkEnabled';

export function loadRecordsEnabled(): boolean {
  try {
    return localStorage.getItem(RECORDS_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveRecordsEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(RECORDS_ENABLED_KEY, 'true');
    else localStorage.removeItem(RECORDS_ENABLED_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Включён ли экран «Данные и память» (экспериментальная настройка).
// По умолчанию выключен, как и записи: экспериментальные функции пользователь
// включает сам.
const DATA_MEMORY_ENABLED_KEY = 'sfedu.dataMemoryEnabled';

export function loadDataMemoryEnabled(): boolean {
  try {
    return localStorage.getItem(DATA_MEMORY_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveDataMemoryEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(DATA_MEMORY_ENABLED_KEY, 'true');
    else localStorage.removeItem(DATA_MEMORY_ENABLED_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Экспериментальный эффект «жидкое стекло» на плавающих поверхностях.
// Включён по умолчанию, поэтому в localStorage храним только отключение.
const LIQUID_GLASS_ENABLED_KEY = 'sfedu.liquidGlassEnabled';

export function loadLiquidGlassEnabled(): boolean {
  try {
    return localStorage.getItem(LIQUID_GLASS_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveLiquidGlassEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(LIQUID_GLASS_ENABLED_KEY);
    else localStorage.setItem(LIQUID_GLASS_ENABLED_KEY, 'false');
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Скорость анимаций из настроек: 100 — обычная, меньше — медленнее, больше — быстрее.
// По умолчанию ключа нет — используется MOTION_SPEED_DEFAULT.
const ANIMATION_SPEED_KEY = 'sfedu.animationSpeed';

export function loadAnimationSpeed(): number {
  try {
    const stored = localStorage.getItem(ANIMATION_SPEED_KEY);
    if (stored === null) return MOTION_SPEED_DEFAULT;
    const raw = Number(stored);
    if (!Number.isFinite(raw)) return MOTION_SPEED_DEFAULT;
    return Math.min(MOTION_SPEED_MAX, Math.max(MOTION_SPEED_MIN, raw));
  } catch {
    return MOTION_SPEED_DEFAULT;
  }
}

export function saveAnimationSpeed(speed: number): void {
  try {
    if (speed === MOTION_SPEED_DEFAULT) localStorage.removeItem(ANIMATION_SPEED_KEY);
    else localStorage.setItem(ANIMATION_SPEED_KEY, String(speed));
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Сколько раз пользователь закрыл баннер «Установить приложение». После трёх
// закрытий больше не предлагаем — счётчик живёт в localStorage и переживает
// перезагрузки; сбрасывается только очисткой данных сайта.
const INSTALL_PROMPT_DISMISSED_KEY = 'sfedu.installPromptDismissed';

export const INSTALL_PROMPT_MAX_DISMISSALS = 3;

export function loadInstallPromptDismissals(): number {
  try {
    const raw = Number(localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY));
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
}

export function saveInstallPromptDismissals(count: number): void {
  try {
    if (count > 0) localStorage.setItem(INSTALL_PROMPT_DISMISSED_KEY, String(count));
    else localStorage.removeItem(INSTALL_PROMPT_DISMISSED_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Момент последнего закрытия баннера установки: по нему решаем, показывать ли его
// снова — не чаще раза в день. Пишем только после закрытия, не при показе.
const INSTALL_PROMPT_SHOWN_AT_KEY = 'sfedu.installPromptShownAt';

export function loadInstallPromptShownAt(): number {
  try {
    const raw = Number(localStorage.getItem(INSTALL_PROMPT_SHOWN_AT_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function saveInstallPromptShownAt(timestamp: number): void {
  try {
    if (timestamp > 0) localStorage.setItem(INSTALL_PROMPT_SHOWN_AT_KEY, String(timestamp));
    else localStorage.removeItem(INSTALL_PROMPT_SHOWN_AT_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Блоки на экране дисциплины (посещаемость и будущие плагины) — карта
// «дисциплина -> список блоков». Данных немного, поэтому localStorage, а не IndexedDB.
const BLOCKS_KEY = 'sfedu.blocks';

export function loadBlocks(): BlocksMap {
  try {
    const raw = localStorage.getItem(BLOCKS_KEY);
    if (!raw) return {};
    return sanitizeBlocksMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveBlocks(map: BlocksMap): void {
  try {
    if (Object.keys(map).length) localStorage.setItem(BLOCKS_KEY, JSON.stringify(map));
    else localStorage.removeItem(BLOCKS_KEY);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Срок хранения выполненных заданий в архиве. Значение — ключ из ARCHIVE_RETENTION_MS;
// по умолчанию месяц, поэтому отсутствующий или испорченный ключ не ломает настройку.
const RECORDS_ARCHIVE_RETENTION_KEY = 'sfedu.homeworkArchiveRetention';

export function loadArchiveRetention(): ArchiveRetention {
  try {
    const raw = localStorage.getItem(RECORDS_ARCHIVE_RETENTION_KEY);
    return isArchiveRetention(raw) ? raw : DEFAULT_ARCHIVE_RETENTION;
  } catch {
    return DEFAULT_ARCHIVE_RETENTION;
  }
}

export function saveArchiveRetention(value: unknown): void {
  try {
    if (isArchiveRetention(value)) {
      localStorage.setItem(RECORDS_ARCHIVE_RETENTION_KEY, value);
    } else {
      localStorage.removeItem(RECORDS_ARCHIVE_RETENTION_KEY);
    }
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

// Тема хранится менеджером Mantine под этим ключом; пишем его сами, чтобы
// резервная копия переносила выбор между устройствами.
const COLOR_SCHEME_KEY = 'mantine-color-scheme-value';

export function loadColorScheme(): ColorSchemeValue {
  try {
    const raw = localStorage.getItem(COLOR_SCHEME_KEY);
    return raw === 'light' || raw === 'dark' || raw === 'auto' ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveColorScheme(value: unknown): void {
  try {
    if (value === 'light' || value === 'dark' || value === 'auto') {
      localStorage.setItem(COLOR_SCHEME_KEY, value);
    } else {
      localStorage.removeItem(COLOR_SCHEME_KEY);
    }
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}

export function loadBackupSettings(): BackupSettings {
  return {
    homeworkEnabled: loadRecordsEnabled(),
    archiveRetention: loadArchiveRetention(),
    colorScheme: loadColorScheme(),
    deselectedPairs: loadDeselectedPairs(),
    gymPairs: loadGymPairs(),
    disabledExtraDisciplines: loadDisabledExtraDisciplines(),
  };
}

export function applyBackupSettings(settings: BackupSettings): void {
  saveRecordsEnabled(settings.homeworkEnabled);
  saveArchiveRetention(settings.archiveRetention);
  saveColorScheme(settings.colorScheme);
  saveDeselectedPairs(settings.deselectedPairs);
  saveGymPairs(settings.gymPairs);
  saveDisabledExtraDisciplines(settings.disabledExtraDisciplines);
}

// Личные записи по дисциплинам и прикреплённые к ним файлы — в IndexedDB:
// blob'ы не помещаются в localStorage (лимит ~5 МБ и только строки). Это пользовательские
// данные, а не кэш расписания, поэтому своя БД и без envelope: SCHEMA_VERSION их не затрагивает.
// Две таблицы в одной БД: disciplines (ключ — название дисциплины) и files (ключ — id вложения).
// Имя БД оставлено старым: переименование создало бы новую пустую БД и потеряло записи.
const RECORDS_DB_NAME = 'sfedu.homework';
const RECORDS_DB_VERSION = 2;
const RECORDS_DISCIPLINES_STORE = 'disciplines';
const RECORDS_FILES_STORE = 'files';
// Вложения блока-заметки на экране дисциплины живут отдельно от файлов заданий:
// экран памяти и резервная копия работают только с заданиями и не должны считать
// или стирать чужие вложения.
const DISCIPLINE_FILES_STORE = 'disciplineFiles';

function openRecordsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(RECORDS_DB_NAME, RECORDS_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS_DISCIPLINES_STORE)) {
        db.createObjectStore(RECORDS_DISCIPLINES_STORE, { keyPath: 'discipline' });
      }
      if (!db.objectStoreNames.contains(RECORDS_FILES_STORE)) {
        db.createObjectStore(RECORDS_FILES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DISCIPLINE_FILES_STORE)) {
        db.createObjectStore(DISCIPLINE_FILES_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function sanitizeItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const id = typeof data.id === 'string' ? data.id.trim() : '';
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const text = typeof data.text === 'string' ? data.text.trim() : '';
  if (!id || (!title && !text)) return null;
  const item: Item = { id, text };
  // Задание — это отсутствие kind, поэтому храним только заметку: старые записи
  // без поля остаются заданиями и миграции не требуют.
  if (data.kind === ITEM_KIND_NOTE) item.kind = ITEM_KIND_NOTE;
  if (title) item.title = title;
  if (typeof data.html === 'string' && data.html.trim()) item.html = data.html.trim();
  if (typeof data.createdAt === 'number' && Number.isFinite(data.createdAt) && data.createdAt > 0) {
    item.createdAt = data.createdAt;
  }
  if (isDateKey(data.deadline)) item.deadline = data.deadline;
  if (
    typeof data.archivedAt === 'number' &&
    Number.isFinite(data.archivedAt) &&
    data.archivedAt > 0
  ) {
    item.archivedAt = data.archivedAt;
  }
  if (Array.isArray(data.attachments)) {
    const attachments = data.attachments
      .map(sanitizeRecordAttachment)
      .filter((attachment): attachment is Attachment => attachment !== null);
    if (attachments.length) item.attachments = attachments;
  }
  return item;
}

export async function loadRecords(): Promise<RecordsMap> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction(RECORDS_DISCIPLINES_STORE, 'readonly');
      const records = (await requestResult(
        tx.objectStore(RECORDS_DISCIPLINES_STORE).getAll(),
      )) as unknown[];
      const result: RecordsMap = {};
      for (const record of records) {
        const data = (record ?? {}) as { discipline?: unknown; items?: unknown };
        const discipline = typeof data.discipline === 'string' ? data.discipline.trim() : '';
        if (!discipline || !Array.isArray(data.items)) continue;
        const items = data.items.map(sanitizeItem).filter((item): item is Item => item !== null);
        if (items.length) result[discipline] = items;
      }
      return result;
    } finally {
      db.close();
    }
  } catch {
    return {};
  }
}

// Сохранение целого map плюс blob'ов и удаление файлов — одной транзакцией,
// чтобы задание никогда не ссылалось на ещё не записанный файл (и наоборот).
export async function persistRecords(
  map: RecordsMap,
  files: RecordFile[] = [],
  removedFileIds: string[] = [],
): Promise<void> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction([RECORDS_DISCIPLINES_STORE, RECORDS_FILES_STORE], 'readwrite');
      const disciplines = tx.objectStore(RECORDS_DISCIPLINES_STORE);
      const fileStore = tx.objectStore(RECORDS_FILES_STORE);
      // Данных мало, поэтому список дисциплин переписываем целиком: так удалённые
      // дисциплины не остаются в БД.
      disciplines.clear();
      for (const [discipline, items] of Object.entries(map)) {
        disciplines.put({ discipline, items });
      }
      for (const file of files) fileStore.put(file);
      for (const id of removedFileIds) fileStore.delete(id);
      await transactionDone(tx);
    } finally {
      db.close();
    }
  } catch {
    // приватный режим / квота — не роняем UI
  }
}

export async function persistDisciplineFiles(
  files: RecordFile[] = [],
  removedFileIds: string[] = [],
): Promise<void> {
  if (!files.length && !removedFileIds.length) return;
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction(DISCIPLINE_FILES_STORE, 'readwrite');
      const fileStore = tx.objectStore(DISCIPLINE_FILES_STORE);
      for (const file of files) fileStore.put(file);
      for (const id of removedFileIds) fileStore.delete(id);
      await transactionDone(tx);
    } finally {
      db.close();
    }
  } catch {
    // приватный режим / квота — не роняем UI
  }
}

export async function loadRecordFile(id: string): Promise<RecordFile | null> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction([RECORDS_FILES_STORE, DISCIPLINE_FILES_STORE], 'readonly');
      const [record, disciplineRecord] = await Promise.all([
        requestResult(tx.objectStore(RECORDS_FILES_STORE).get(id)) as Promise<
          RecordFile | undefined
        >,
        requestResult(tx.objectStore(DISCIPLINE_FILES_STORE).get(id)) as Promise<
          RecordFile | undefined
        >,
      ]);
      return record ?? disciplineRecord ?? null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function loadAllRecordFiles(): Promise<RecordFile[]> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction(RECORDS_FILES_STORE, 'readonly');
      const files = (await requestResult(
        tx.objectStore(RECORDS_FILES_STORE).getAll(),
      )) as unknown[];
      return files.filter(
        (file): file is RecordFile =>
          Boolean(file) &&
          typeof file === 'object' &&
          typeof (file as RecordFile).id === 'string' &&
          (file as RecordFile).blob instanceof Blob,
      );
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

// Список файлов без blob'ов — экрану памяти нужны только размеры, а сами blob'ы
// в состоянии React держать не нужно.
export async function loadHomeworkFiles(): Promise<Array<{ id: string; size: number }>> {
  const files = await loadAllRecordFiles();
  return files.map((file) => ({
    id: file.id,
    size: file.blob.size || (Number.isFinite(file.size) ? file.size : 0),
  }));
}

export async function replaceHomeworkData(map: RecordsMap, files: RecordFile[]): Promise<void> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction([RECORDS_DISCIPLINES_STORE, RECORDS_FILES_STORE], 'readwrite');
      const disciplines = tx.objectStore(RECORDS_DISCIPLINES_STORE);
      const fileStore = tx.objectStore(RECORDS_FILES_STORE);
      // Импорт «Заменить» не должен оставить файлы записей, которых больше нет.
      disciplines.clear();
      fileStore.clear();
      for (const [discipline, items] of Object.entries(map)) {
        disciplines.put({ discipline, items });
      }
      for (const file of files) fileStore.put(file);
      await transactionDone(tx);
    } finally {
      db.close();
    }
  } catch {
    // приватный режим / квота — не роняем UI
  }
}

export async function clearHomeworkData(): Promise<void> {
  try {
    const db = await openRecordsDb();
    try {
      const tx = db.transaction([RECORDS_DISCIPLINES_STORE, RECORDS_FILES_STORE], 'readwrite');
      tx.objectStore(RECORDS_DISCIPLINES_STORE).clear();
      tx.objectStore(RECORDS_FILES_STORE).clear();
      await transactionDone(tx);
    } finally {
      db.close();
    }
  } catch {
    // приватный режим / квота — не роняем UI
  }
}

export function clearScheduleCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // приватный режим — игнорируем
  }
}

export function clearSchedulePreferences(): void {
  try {
    localStorage.removeItem(DESELECTED_PAIRS_KEY);
    localStorage.removeItem(GYM_KEY);
    localStorage.removeItem(DISABLED_EXTRA_DISCIPLINES_KEY);
  } catch {
    // приватный режим — игнорируем
  }
}

// Сброс настроек приложения к значениям по умолчанию. Личные данные, задания,
// кэш расписания и пометки пар не затрагиваются.
export function resetSettings(): void {
  try {
    localStorage.removeItem(COLOR_SCHEME_KEY);
    localStorage.removeItem(LIQUID_GLASS_ENABLED_KEY);
    localStorage.removeItem(ANIMATION_SPEED_KEY);
    localStorage.removeItem(RECORDS_ENABLED_KEY);
    localStorage.removeItem(DATA_MEMORY_ENABLED_KEY);
    localStorage.removeItem(RECORDS_ARCHIVE_RETENTION_KEY);
  } catch {
    // приватный режим — игнорируем
  }
}

// Версия «что нового», которую пользователь уже подтвердил. Пишем её при нажатии «ОК»,
// чтобы модалка не показывалась повторно на тот же релиз. Отдельный ключ, без envelope.
const WHATS_NEW_KEY = 'sfedu.whatsNewVersion';

export function loadSeenVersion(): string | null {
  try {
    return localStorage.getItem(WHATS_NEW_KEY) || null;
  } catch {
    return null;
  }
}

export function saveSeenVersion(version: string): void {
  try {
    localStorage.setItem(WHATS_NEW_KEY, version);
  } catch {
    // приватный режим / переполнение хранилища — игнорируем
  }
}
