// @vitest-environment node
// jsdom отдаёт localStorage только через getter на window, а тесты подменяют
// globalThis.localStorage своим стором — в node-окружении это делается штатно.
import 'fake-indexeddb/auto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { BackupSettings, RecordsMap, ScheduleRecord } from '@/pkg/types';

import { measureMemory } from './memory';
import { ITEM_KIND_NOTE } from './records';
import {
  applyBackupSettings,
  clearHomeworkData,
  clearScheduleCache,
  clearSchedulePreferences,
  loadAllRecordFiles,
  loadAnimationSpeed,
  loadArchiveRetention,
  loadBackupSettings,
  loadBlocks,
  loadColorScheme,
  loadDataMemoryEnabled,
  loadDeselectedPairs,
  loadDisabledExtraDisciplines,
  loadGymPairs,
  loadHomeworkFiles,
  loadInstallPromptDismissals,
  loadInstallPromptShownAt,
  loadLiquidGlassEnabled,
  loadRecordFile,
  loadRecords,
  loadRecordsEnabled,
  loadScheduleCache,
  persistDisciplineFiles,
  persistRecords,
  replaceHomeworkData,
  resetSettings,
  saveAnimationSpeed,
  saveArchiveRetention,
  saveBlocks,
  saveColorScheme,
  saveDataMemoryEnabled,
  saveDeselectedPairs,
  saveDisabledExtraDisciplines,
  saveGymPairs,
  saveInstallPromptDismissals,
  saveInstallPromptShownAt,
  saveLiquidGlassEnabled,
  saveRecordsEnabled,
  saveScheduleCache,
} from './storage';

// Мок localStorage поднимаем на уровень модуля, чтобы оба describe (кэш и выбор
// иностранной пары) делили один и тот же изолированный стор.
function createStorageMock() {
  const store: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  };
}

function deleteRecordsDb() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('sfedu.homework');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  globalThis.localStorage = createStorageMock() as unknown as Storage;
  await deleteRecordsDb();
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('кэш в localStorage', () => {
  it('сохраняет и загружает расписание', () => {
    // storage не валидирует форму: кэш должен пережить и частичные записи.
    const data = [{ week: 'upper', day: 'пн', lectureNumber: 1 }] as unknown as ScheduleRecord[];
    saveScheduleCache(data);
    expect(loadScheduleCache()).toEqual(data);
  });

  it('пустой кэш -> []', () => {
    expect(loadScheduleCache()).toEqual([]);
  });

  it('кэш с совпадающей версией схемы загружается', () => {
    const data = [{ week: 'upper', day: 'пн', lectureNumber: 1 }];
    localStorage.setItem('sfedu.schedule', JSON.stringify({ version: 1, data }));
    expect(loadScheduleCache()).toEqual(data);
  });

  it('битый JSON -> []', () => {
    localStorage.setItem('sfedu.schedule', '{not json');
    expect(loadScheduleCache()).toEqual([]);
  });

  it('кэш с несовпадающей версией очищается и считается пустым', () => {
    localStorage.setItem(
      'sfedu.schedule',
      JSON.stringify({ version: 2, data: [{ week: 'upper', day: 'пн', lectureNumber: 1 }] }),
    );
    expect(loadScheduleCache()).toEqual([]);
    expect(localStorage.getItem('sfedu.schedule')).toBeNull();
  });

  it('кэш старого формата (голый массив) распознаётся как несовместимый и очищается', () => {
    localStorage.setItem(
      'sfedu.schedule',
      JSON.stringify([{ week: 'upper', day: 'пн', lectureNumber: 1 }]),
    );
    expect(loadScheduleCache()).toEqual([]);
    expect(localStorage.getItem('sfedu.schedule')).toBeNull();
  });
});

describe('исключённые пары (не ходить)', () => {
  it('по умолчанию список пуст', () => {
    expect(loadDeselectedPairs()).toEqual([]);
  });

  it('сохраняет и загружает список ключей', () => {
    saveDeselectedPairs(['upper|пн|1', 'lower|ср|2']);
    expect(loadDeselectedPairs()).toEqual(['upper|пн|1', 'lower|ср|2']);
  });

  it('пустой список -> сбрасывает выбор', () => {
    saveDeselectedPairs(['upper|пн|1']);
    saveDeselectedPairs([]);
    expect(loadDeselectedPairs()).toEqual([]);
    expect(localStorage.getItem('sfedu.deselectedPairs')).toBeNull();
  });
});

describe('физ-ра в слотах', () => {
  it('по умолчанию список пуст', () => {
    expect(loadGymPairs()).toEqual([]);
  });

  it('сохраняет и загружает список ключей', () => {
    saveGymPairs(['upper|пн|1', 'lower|ср|2']);
    expect(loadGymPairs()).toEqual(['upper|пн|1', 'lower|ср|2']);
  });

  it('пустой список -> сбрасывает выбор', () => {
    saveGymPairs(['upper|пн|1']);
    saveGymPairs([]);
    expect(loadGymPairs()).toEqual([]);
    expect(localStorage.getItem('sfedu.gymPairs')).toBeNull();
  });
});

describe('выключенные доборные пары', () => {
  it('по умолчанию список пуст', () => {
    expect(loadDisabledExtraDisciplines()).toEqual([]);
  });

  it('хранит названия дисциплин, а не слоты', () => {
    saveDisabledExtraDisciplines(['Программирование', 'Иностранный язык']);
    expect(loadDisabledExtraDisciplines()).toEqual(['Программирование', 'Иностранный язык']);
  });

  it('пустой список -> сбрасывает выбор', () => {
    saveDisabledExtraDisciplines(['Программирование']);
    saveDisabledExtraDisciplines([]);
    expect(loadDisabledExtraDisciplines()).toEqual([]);
    expect(localStorage.getItem('sfedu.disabledExtraDisciplines')).toBeNull();
  });
});

describe('настройка «Записи по дисциплинам»', () => {
  it('по умолчанию выключена', () => {
    expect(loadRecordsEnabled()).toBe(false);
  });

  it('включение переживает перезапуск', () => {
    saveRecordsEnabled(true);
    expect(loadRecordsEnabled()).toBe(true);
    expect(localStorage.getItem('sfedu.homeworkEnabled')).toBe('true');
  });

  it('выключение убирает ключ', () => {
    saveRecordsEnabled(true);
    saveRecordsEnabled(false);
    expect(loadRecordsEnabled()).toBe(false);
    expect(localStorage.getItem('sfedu.homeworkEnabled')).toBeNull();
  });
});

describe('настройка «Данные и память»', () => {
  it('по умолчанию выключена', () => {
    expect(loadDataMemoryEnabled()).toBe(false);
  });

  it('включение переживает перезапуск', () => {
    saveDataMemoryEnabled(true);
    expect(loadDataMemoryEnabled()).toBe(true);
    expect(localStorage.getItem('sfedu.dataMemoryEnabled')).toBe('true');
  });

  it('выключение убирает ключ', () => {
    saveDataMemoryEnabled(true);
    saveDataMemoryEnabled(false);
    expect(loadDataMemoryEnabled()).toBe(false);
    expect(localStorage.getItem('sfedu.dataMemoryEnabled')).toBeNull();
  });
});

describe('настройка «Жидкое стекло»', () => {
  it('по умолчанию включена', () => {
    expect(loadLiquidGlassEnabled()).toBe(true);
  });

  it('выключение переживает перезапуск', () => {
    saveLiquidGlassEnabled(false);
    expect(loadLiquidGlassEnabled()).toBe(false);
    expect(localStorage.getItem('sfedu.liquidGlassEnabled')).toBe('false');
  });

  it('включение убирает ключ', () => {
    saveLiquidGlassEnabled(false);
    saveLiquidGlassEnabled(true);
    expect(loadLiquidGlassEnabled()).toBe(true);
    expect(localStorage.getItem('sfedu.liquidGlassEnabled')).toBeNull();
  });
});

describe('настройка «Скорость анимации»', () => {
  it('по умолчанию обычная скорость', () => {
    expect(loadAnimationSpeed()).toBe(100);
  });

  it('значение переживает перезапуск', () => {
    saveAnimationSpeed(75);
    expect(loadAnimationSpeed()).toBe(75);
    expect(localStorage.getItem('sfedu.animationSpeed')).toBe('75');
  });

  it('значение вне диапазона ограничивается', () => {
    localStorage.setItem('sfedu.animationSpeed', '999');
    expect(loadAnimationSpeed()).toBe(200);
    localStorage.setItem('sfedu.animationSpeed', 'abc');
    expect(loadAnimationSpeed()).toBe(100);
  });

  it('обычная скорость убирает ключ', () => {
    saveAnimationSpeed(150);
    saveAnimationSpeed(100);
    expect(loadAnimationSpeed()).toBe(100);
    expect(localStorage.getItem('sfedu.animationSpeed')).toBeNull();
  });
});

describe('сброс настроек', () => {
  it('возвращает настройки к значениям по умолчанию', () => {
    saveRecordsEnabled(true);
    saveDataMemoryEnabled(true);
    saveLiquidGlassEnabled(false);
    saveAnimationSpeed(150);
    saveArchiveRetention('year');
    saveColorScheme('dark');

    resetSettings();

    expect(loadRecordsEnabled()).toBe(false);
    expect(loadDataMemoryEnabled()).toBe(false);
    expect(loadLiquidGlassEnabled()).toBe(true);
    expect(loadAnimationSpeed()).toBe(100);
    expect(loadArchiveRetention()).toBe('month');
    expect(loadColorScheme()).toBe('auto');
  });

  it('не трогает пометки пар и пользовательские данные', () => {
    saveDeselectedPairs(['w1|1|1']);
    saveGymPairs(['w1|2|2']);
    saveDisabledExtraDisciplines(['Программирование']);

    resetSettings();

    expect(loadDeselectedPairs()).toEqual(['w1|1|1']);
    expect(loadGymPairs()).toEqual(['w1|2|2']);
    expect(loadDisabledExtraDisciplines()).toEqual(['Программирование']);
  });
});

describe('закрытия баннера установки', () => {
  it('по умолчанию счётчик пуст', () => {
    expect(loadInstallPromptDismissals()).toBe(0);
  });

  it('счётчик переживает перезапуск', () => {
    saveInstallPromptDismissals(2);
    expect(loadInstallPromptDismissals()).toBe(2);
    expect(localStorage.getItem('sfedu.installPromptDismissed')).toBe('2');
  });

  it('испорченное значение считается нулём', () => {
    localStorage.setItem('sfedu.installPromptDismissed', 'abc');
    expect(loadInstallPromptDismissals()).toBe(0);
  });

  it('ноль убирает ключ', () => {
    saveInstallPromptDismissals(1);
    saveInstallPromptDismissals(0);
    expect(loadInstallPromptDismissals()).toBe(0);
    expect(localStorage.getItem('sfedu.installPromptDismissed')).toBeNull();
  });
});

describe('дата показа баннера установки', () => {
  it('по умолчанию не показывался', () => {
    expect(loadInstallPromptShownAt()).toBe(0);
  });

  it('момент показа переживает перезапуск', () => {
    saveInstallPromptShownAt(1_800_000_000_000);
    expect(loadInstallPromptShownAt()).toBe(1_800_000_000_000);
    expect(localStorage.getItem('sfedu.installPromptShownAt')).toBe('1800000000000');
  });

  it('испорченное значение считается нулём', () => {
    localStorage.setItem('sfedu.installPromptShownAt', 'вчера');
    expect(loadInstallPromptShownAt()).toBe(0);
  });

  it('ноль убирает ключ', () => {
    saveInstallPromptShownAt(1_800_000_000_000);
    saveInstallPromptShownAt(0);
    expect(loadInstallPromptShownAt()).toBe(0);
    expect(localStorage.getItem('sfedu.installPromptShownAt')).toBeNull();
  });
});

describe('срок хранения архива', () => {
  it('по умолчанию — месяц', () => {
    expect(loadArchiveRetention()).toBe('month');
  });

  it('сохраняет и загружает выбранный срок', () => {
    saveArchiveRetention('week');
    expect(loadArchiveRetention()).toBe('week');
    expect(localStorage.getItem('sfedu.homeworkArchiveRetention')).toBe('week');
  });

  it('неизвестное значение не сохраняется и читается как месяц', () => {
    localStorage.setItem('sfedu.homeworkArchiveRetention', 'forever');
    expect(loadArchiveRetention()).toBe('month');
    saveArchiveRetention('forever');
    expect(localStorage.getItem('sfedu.homeworkArchiveRetention')).toBeNull();
  });
});

describe('записи в IndexedDB', () => {
  it('по умолчанию пустой объект', async () => {
    expect(await loadRecords()).toEqual({});
  });

  it('сохраняет и загружает списки по дисциплинам', async () => {
    const map = {
      Физика: [{ id: '1', text: 'Лаба 3' }],
      Химия: [{ id: '2', text: 'Задачи', archivedAt: 100 }],
    };
    await persistRecords(map);
    expect(await loadRecords()).toEqual(map);
  });

  it('сохраняет вид «заметка» при загрузке', async () => {
    const map = {
      Физика: [{ id: 'n1', text: 'Конспект', kind: ITEM_KIND_NOTE }],
    } as unknown as RecordsMap;
    await persistRecords(map);
    expect(await loadRecords()).toEqual(map);
  });

  it('удаляет из БД дисциплины, которых больше нет в map', async () => {
    const chemistry = [{ id: '2', text: 'Задачи', archivedAt: 100 }];
    await persistRecords({
      Физика: [{ id: '1', text: 'Лаба 3' }],
      Химия: chemistry,
    });
    await persistRecords({ Химия: chemistry });
    expect(await loadRecords()).toEqual({ Химия: chemistry });
  });

  it('отбрасывает невалидные записи, обрезает ключи, текст и метаданные файлов', async () => {
    await persistRecords({
      '  Физика  ': [
        {
          id: ' 1 ',
          title: '  Конспект ',
          text: '  Лаба 3 ',
          html: '  <b>Лаба 3</b>  ',
          archivedAt: 12345,
          attachments: [
            { id: ' f1 ', name: ' файл.pdf ', type: 'application/pdf', size: 12, offset: 4 },
            { id: '', name: 'без id' },
            { id: 'f3', name: '   ' },
            { id: 'f4', name: 'bad-size', size: -5, offset: -1 },
          ],
        },
        { id: '2', title: '  Только заголовок ' },
        { id: '2b', text: 'Пустая разметка', html: '   ' },
        { id: '', text: 'без id' },
        { id: '3', text: '   ' },
        'not an object',
        null,
      ],
      Химия: 'not an array',
      '   ': [{ id: '3', text: 'пустой ключ' }],
      Биология: [],
    } as unknown as RecordsMap);
    expect(await loadRecords()).toEqual({
      Физика: [
        {
          id: '1',
          title: 'Конспект',
          text: 'Лаба 3',
          html: '<b>Лаба 3</b>',
          archivedAt: 12345,
          attachments: [
            { id: 'f1', name: 'файл.pdf', type: 'application/pdf', size: 12, offset: 4 },
            { id: 'f4', name: 'bad-size', type: '', size: 0 },
          ],
        },
        { id: '2', title: 'Только заголовок', text: '' },
        { id: '2b', text: 'Пустая разметка' },
      ],
    });
  });

  it('сохраняет createdAt и валидный дедлайн, отбрасывает невалидный', async () => {
    await persistRecords({
      Физика: [
        { id: '1', text: 'Лаба', createdAt: 12345, deadline: '2026-12-18' },
        { id: '2', text: 'Лаба 2', createdAt: -5, deadline: '2026-02-31' },
      ],
    });
    expect(await loadRecords()).toEqual({
      Физика: [
        { id: '1', text: 'Лаба', createdAt: 12345, deadline: '2026-12-18' },
        { id: '2', text: 'Лаба 2' },
      ],
    });
  });

  it('сохраняет и отдаёт содержимое файла', async () => {
    const blob = new Blob(['hello'], { type: 'text/plain' });
    await persistRecords(
      {
        Физика: [
          {
            id: '1',
            text: 'Лаба',
            attachments: [{ id: 'f1', name: 'note.txt', type: 'text/plain', size: 5 }],
          },
        ],
      },
      [{ id: 'f1', name: 'note.txt', type: 'text/plain', size: 5, blob }],
    );
    const record = await loadRecordFile('f1');
    expect(record?.name).toBe('note.txt');
    expect(await record?.blob.text()).toBe('hello');
  });

  it('удаляет файл по id', async () => {
    const blob = new Blob(['hello'], { type: 'text/plain' });
    await persistRecords({}, [{ id: 'f1', name: 'note.txt', type: 'text/plain', size: 5, blob }]);
    await persistRecords({}, [], ['f1']);
    expect(await loadRecordFile('f1')).toBeNull();
  });

  it('неизвестный файл -> null', async () => {
    expect(await loadRecordFile('nope')).toBeNull();
  });

  it('вложение заметки дисциплины хранится отдельно от файлов заданий', async () => {
    const blob = new Blob(['photo'], { type: 'image/png' });
    await persistDisciplineFiles([
      { id: 'note-file', name: 'photo.png', type: 'image/png', size: 5, blob },
    ]);

    expect((await loadRecordFile('note-file'))?.name).toBe('photo.png');
    expect(await loadAllRecordFiles()).toEqual([]);
    expect(await loadHomeworkFiles()).toEqual([]);

    await persistRecords({ Физика: [{ id: '1', text: 'Лаба' }] }, [
      { id: 'task-file', name: 'task.txt', type: 'text/plain', size: 4, blob: new Blob(['task']) },
    ]);
    await clearHomeworkData();
    expect(await loadRecordFile('note-file')).not.toBeNull();
    await replaceHomeworkData({}, []);
    expect(await loadRecordFile('note-file')).not.toBeNull();

    await persistDisciplineFiles([], ['note-file']);
    expect(await loadRecordFile('note-file')).toBeNull();
  });
});

describe('очистка хранилища', () => {
  it('удаляет кэш расписания', () => {
    saveScheduleCache([{ week: 'upper', day: 'пн', lectureNumber: 1 }] as ScheduleRecord[]);
    clearScheduleCache();
    expect(localStorage.getItem('sfedu.schedule')).toBeNull();
    expect(loadScheduleCache()).toEqual([]);
  });

  it('удаляет пометки пар, не трогая настройку ДЗ и срок архива', () => {
    saveDeselectedPairs(['upper|пн|1']);
    saveGymPairs(['lower|ср|2']);
    saveDisabledExtraDisciplines(['Программирование']);
    saveRecordsEnabled(true);
    saveArchiveRetention('week');

    clearSchedulePreferences();

    expect(loadDeselectedPairs()).toEqual([]);
    expect(loadGymPairs()).toEqual([]);
    expect(loadDisabledExtraDisciplines()).toEqual([]);
    expect(loadRecordsEnabled()).toBe(true);
    expect(loadArchiveRetention()).toBe('week');
  });

  it('loadHomeworkFiles отдаёт размеры без blob', async () => {
    await persistRecords({}, [
      { id: 'f1', name: 'a.txt', type: 'text/plain', size: 3, blob: new Blob(['abc']) },
      { id: 'f2', name: 'b.txt', type: 'text/plain', size: 5, blob: new Blob(['hello']) },
    ]);

    const files = (await loadHomeworkFiles()).sort((a, b) => a.id.localeCompare(b.id));
    expect(files).toEqual([
      { id: 'f1', size: 3 },
      { id: 'f2', size: 5 },
    ]);
    expect('blob' in files[0]).toBe(false);
  });

  it('loadAllRecordFiles отдаёт blob для резервной копии', async () => {
    await persistRecords({}, [
      { id: 'f1', name: 'a.txt', type: 'text/plain', size: 3, blob: new Blob(['abc']) },
    ]);

    const files = await loadAllRecordFiles();
    expect(files).toHaveLength(1);
    expect(files[0].blob).toBeInstanceOf(Blob);
    expect(await files[0].blob.text()).toBe('abc');
  });

  it('clearHomeworkData очищает записи и файлы', async () => {
    await persistRecords({ Физика: [{ id: '1', text: 'Лаба' }] }, [
      { id: 'f1', name: 'a.txt', type: 'text/plain', size: 3, blob: new Blob(['abc']) },
    ]);

    await clearHomeworkData();

    expect(await loadRecords()).toEqual({});
    expect(await loadAllRecordFiles()).toEqual([]);
  });

  it('replaceHomeworkData меняет обе таблицы целиком', async () => {
    await persistRecords({ Физика: [{ id: 'old', text: 'Старая' }] }, [
      { id: 'old-file', name: 'old.txt', type: 'text/plain', size: 3, blob: new Blob(['old']) },
    ]);

    await replaceHomeworkData({ Химия: [{ id: 'new', text: 'Новая' }] }, [
      { id: 'new-file', name: 'new.txt', type: 'text/plain', size: 3, blob: new Blob(['new']) },
    ]);

    expect(await loadRecords()).toEqual({ Химия: [{ id: 'new', text: 'Новая' }] });
    expect(await loadRecordFile('old-file')).toBeNull();
    const file = await loadRecordFile('new-file');
    expect(file?.name).toBe('new.txt');
    expect(await file?.blob.text()).toBe('new');
  });
});

describe('замер памяти', () => {
  it('пустые списки и записи ничего не занимают', async () => {
    const parts = await measureMemory();
    expect(parts.scheduleCache).toBe(0);
    expect(parts.schedulePrefs).toBe(0);
    expect(parts.homework).toBe(0);
  });

  it('считает сохранённые пометки пар и задания', async () => {
    saveDeselectedPairs(['upper|пн|1']);
    await persistRecords({ Физика: [{ id: '1', text: 'Лаба' }] });

    const parts = await measureMemory();
    expect(parts.schedulePrefs).toBeGreaterThan(0);
    expect(parts.homework).toBeGreaterThan(0);
  });
});

describe('настройки резервной копии', () => {
  const settings: BackupSettings = {
    homeworkEnabled: true,
    archiveRetention: 'twoMonths',
    colorScheme: 'dark',
    deselectedPairs: ['upper|пн|1'],
    gymPairs: ['lower|ср|2'],
    disabledExtraDisciplines: ['Программирование'],
  };

  it('по умолчанию читает безопасные значения', () => {
    expect(loadBackupSettings()).toEqual({
      homeworkEnabled: false,
      archiveRetention: 'month',
      colorScheme: 'auto',
      deselectedPairs: [],
      gymPairs: [],
      disabledExtraDisciplines: [],
    });
  });

  it('сохраняет и читает все шесть настроек', () => {
    applyBackupSettings(settings);
    expect(loadBackupSettings()).toEqual(settings);
    expect(localStorage.getItem('mantine-color-scheme-value')).toBe('dark');
  });

  it('невалидные значения не записываются', () => {
    saveColorScheme('dark');
    applyBackupSettings({
      ...settings,
      archiveRetention: 'forever' as BackupSettings['archiveRetention'],
      colorScheme: 'neon' as BackupSettings['colorScheme'],
    });
    expect(loadArchiveRetention()).toBe('month');
    expect(loadColorScheme()).toBe('auto');
  });
});

describe('блоки на экране дисциплины', () => {
  const block = {
    id: 'block-1',
    type: 'attendance' as const,
    title: 'Лекции',
    createdAt: 1_000,
    maxPairs: 18,
    initialVisited: 2,
    pointsPerPair: 2,
    dates: ['2026-09-03'],
  };

  it('по умолчанию блоков нет', () => {
    expect(loadBlocks()).toEqual({});
  });

  it('сохраняет и читает блоки по дисциплинам', () => {
    saveBlocks({ 'Физ-ра': [block] });
    expect(loadBlocks()).toEqual({ 'Физ-ра': [block] });
  });

  it('битый JSON -> пустая карта', () => {
    localStorage.setItem('sfedu.blocks', '{not json');
    expect(loadBlocks()).toEqual({});
  });

  it('невалидные блоки отбрасываются при чтении', () => {
    localStorage.setItem(
      'sfedu.blocks',
      JSON.stringify({ 'Физ-ра': [{ id: '', type: 'attendance', maxPairs: 18 }, block] }),
    );
    expect(loadBlocks()['Физ-ра']).toHaveLength(1);
    expect(loadBlocks()['Физ-ра']?.[0]?.id).toBe('block-1');
  });

  it('пустая карта удаляет ключ', () => {
    saveBlocks({ 'Физ-ра': [block] });
    saveBlocks({});
    expect(localStorage.getItem('sfedu.blocks')).toBeNull();
  });
});
