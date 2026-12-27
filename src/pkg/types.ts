// Общие типы предметной области. Здесь только структуры данных, без логики:
// расписание, личные записи, вложения, настройки и состояние звонков.

export type WeekType = 'upper' | 'lower';

export type DayCode = 'пн' | 'вт' | 'ср' | 'чт' | 'пт' | 'сб';

// Нормализованная запись пары из CSV. day остаётся строкой: в данных может
// оказаться неизвестный код дня, и группировка просто пропускает такие записи.
export type ScheduleRecord = {
  week: WeekType;
  day: string;
  lectureNumber: number;
  discipline: string;
  format: string;
  teacher: string;
  audience: string;
  subgroup: string;
  cancelDate: string;
  overrideTime: string | null;
  isSelectable: boolean;
  isExtra: boolean;
};

export type ScheduleChange = {
  old: ScheduleRecord | null;
  new: ScheduleRecord | null;
};

// { [week]: { [day]: { [lectureNumber]: { old, new } } } } — только изменившиеся пары.
export type ScheduleChanges = Record<string, Record<string, Record<number, ScheduleChange>>>;

export type Slot = {
  week: string;
  day: string;
  lectureNumber: number;
};

export type ItemKind = 'task' | 'note';

export type Attachment = {
  id: string;
  name: string;
  type: string;
  size: number;
  // Позиция вложения в тексте; у старых записей её нет — вложение считается в конце.
  offset?: number;
};

export type Item = {
  id: string;
  text: string;
  kind?: ItemKind;
  title?: string;
  createdAt?: number;
  deadline?: string;
  archivedAt?: number;
  attachments?: Attachment[];
  html?: string;
};

// Данные из редактора для создания/обновления записи.
export type ItemNote = {
  kind?: ItemKind;
  title?: string;
  text?: string;
  deadline?: string;
  html?: string;
  attachments?: Attachment[];
};

export type RecordsMap = Record<string, Item[]>;

// Блок на экране дисциплины — необязательный плагин поверх заметок. Вид блока
// определяет его данные; пока реализована только посещаемость.
export type AttendanceBlock = {
  id: string;
  type: 'attendance';
  title: string;
  createdAt: number;
  maxPairs: number;
  initialVisited: number;
  pointsPerPair: number | null;
  dates: string[];
};

export type TextBlockVariant = 'score' | 'teacher';

export type TextBlock = {
  id: string;
  type: 'text';
  variant: TextBlockVariant;
  title: string;
  createdAt: number;
  text: string;
  // Только у «Препода»: свободный текст с контактами, необязателен.
  contacts?: string;
};

export type NoteBlock = {
  id: string;
  type: 'note';
  title: string;
  createdAt: number;
  text: string;
  html?: string;
  attachments?: Attachment[];
};

export type Block = AttendanceBlock | TextBlock | NoteBlock;

export type BlocksMap = Record<string, Block[]>;

// Тело записи, разложенное на текст и вложения по позициям (см. noteSegments).
export type NoteSegment =
  { type: 'text'; text: string } | { type: 'attachment'; attachment: Attachment };

// Файл вложения в IndexedDB: метаданные повторяют Attachment, blob хранится отдельно.
export type RecordFile = Attachment & { blob: Blob };

export type ArchiveRetention =
  'immediate' | 'day' | 'week' | 'month' | 'twoMonths' | 'threeMonths' | 'sixMonths' | 'year';

export type ColorSchemeValue = 'auto' | 'light' | 'dark';

// Пользовательские настройки, которые переносятся резервной копией.
export type BackupSettings = {
  homeworkEnabled: boolean;
  archiveRetention: ArchiveRetention;
  colorScheme: ColorSchemeValue;
  deselectedPairs: string[];
  gymPairs: string[];
  disabledExtraDisciplines: string[];
};

export type BackupKind = 'full' | 'homework';

// Вложение в файле копии: метаданные плюс blob в base64 — JSON не умеет двоичные данные.
export type BackupFile = Attachment & { dataBase64: string };

export type BackupPayload = {
  settings?: BackupSettings;
  homework: {
    records: RecordsMap;
    files: BackupFile[];
  };
};

export type BackupEnvelope = {
  app: string;
  formatVersion: number;
  kind: BackupKind;
  exportedAt: string;
  data: BackupPayload;
};

export type LectureStatus = 'ongoing' | 'upcoming';

export type LectureTimeState = {
  num: number;
  status: LectureStatus;
  // Для следующей пары в будущем дне: сколько суток от сегодняшнего.
  dayOffset?: number;
};

export type LectureTimes = Record<number, string>;
