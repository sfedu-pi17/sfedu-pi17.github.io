import { describe, expect, it } from 'vitest';

import type { NoteSegment, RecordsMap } from '@/pkg/types';

import {
  activeItems,
  addItem,
  ARCHIVE_RETENTION_MS,
  archivedItems,
  archiveItem,
  attachFiles,
  attachmentIds,
  attachmentsOf,
  DEFAULT_ARCHIVE_RETENTION,
  EMPTY_ATTACHMENTS,
  EMPTY_ITEMS,
  formatFileSize,
  hasUnfinishedDeadlineOn,
  isArchiveRetention,
  isDateKey,
  isNote,
  ITEM_KIND_NOTE,
  ITEM_KIND_TASK,
  itemKind,
  itemsOf,
  moveItem,
  normalizeDiscipline,
  noteSegments,
  pruneArchive,
  removeAttachment,
  removedAttachmentIds,
  removeItem,
  removeItems,
  restoreItem,
  retentionMs,
  unfinishedCount,
  updateItem,
} from './records';

describe('вид записи', () => {
  it('старые записи без kind считаются заданиями', () => {
    expect(itemKind({ id: '1', text: 'a' })).toBe(ITEM_KIND_TASK);
    expect(isNote({ id: '1', text: 'a' })).toBe(false);
    expect(itemKind({ id: '1', text: 'a', kind: ITEM_KIND_NOTE })).toBe(ITEM_KIND_NOTE);
    expect(isNote({ id: '1', text: 'a', kind: ITEM_KIND_NOTE })).toBe(true);
    expect(itemKind(null)).toBe(ITEM_KIND_TASK);
  });
});

describe('normalizeDiscipline', () => {
  it('обрезает пробелы по краям', () => {
    expect(normalizeDiscipline('  Высшая математика \n')).toBe('Высшая математика');
  });

  it('не строка -> пустая строка', () => {
    expect(normalizeDiscipline(null)).toBe('');
    expect(normalizeDiscipline(undefined)).toBe('');
    expect(normalizeDiscipline(42)).toBe('');
  });
});

describe('itemsOf', () => {
  it('для отсутствующей дисциплины возвращает стабильный пустой массив', () => {
    const map = {};
    expect(itemsOf(map, 'Программирование')).toBe(EMPTY_ITEMS);
    expect(itemsOf(map, 'Программирование')).toBe(itemsOf(map, 'Программирование'));
  });

  it('находит список по нормализованному ключу', () => {
    const items = [{ id: '1', text: 'Читать' }];
    expect(itemsOf({ Программирование: items }, ' Программирование ')).toBe(items);
  });
});

describe('addItem', () => {
  const id = 'id-1';
  const now = 1000;

  it('обрезает текст и пишет время создания', () => {
    const next = addItem({}, 'Физика', { text: '  Лаба 3 ' }, id, undefined, now);
    expect(next).toEqual({ Физика: [{ id, text: 'Лаба 3', createdAt: now }] });
  });

  it('сохраняет заголовок, тело и дедлайн', () => {
    const next = addItem(
      {},
      'Физика',
      { title: '  Конспект ', text: ' Глава 3 ', deadline: '2026-12-18' },
      id,
      undefined,
      now,
    );
    expect(next.Физика[0]).toEqual({
      id,
      title: 'Конспект',
      text: 'Глава 3',
      createdAt: now,
      deadline: '2026-12-18',
    });
  });

  it('невалидный дедлайн не сохраняется', () => {
    const next = addItem(
      {},
      'Физика',
      { text: 'Лаба', deadline: '2026-02-31' },
      id,
      undefined,
      now,
    );
    expect(next.Физика[0].deadline).toBeUndefined();
  });

  it('заметка только с заголовком валидна', () => {
    const next = addItem({}, 'Физика', { title: 'Конспект' }, id, undefined, now);
    expect(next.Физика[0]).toEqual({ id, title: 'Конспект', text: '', createdAt: now });
  });

  it('дописывает в существующий список дисциплины', () => {
    const map = { Физика: [{ id: 'old', text: 'Лаба 2', archivedAt: 1 }] };
    const next = addItem(map, 'Физика', { text: 'Лаба 3' }, id, undefined, now);
    expect(next.Физика).toHaveLength(2);
    expect(next.Физика[1]).toEqual({ id, text: 'Лаба 3', createdAt: now });
  });

  it('игнорирует пустые заголовок и тело, а также пустую дисциплину', () => {
    const map = {};
    expect(addItem(map, 'Физика', { title: '  ', text: '   ' }, id)).toBe(map);
    expect(addItem(map, 'Физика', {}, id)).toBe(map);
    expect(addItem(map, '  ', { text: 'Лаба' }, id)).toBe(map);
  });

  it('не мутирует исходный map', () => {
    const map = { Физика: [{ id: 'old', text: 'Лаба 2' }] };
    const copy = structuredClone(map);
    addItem(map, 'Физика', { text: 'Лаба 3' }, id);
    expect(map).toEqual(copy);
  });

  it('сохраняет переданные вложения', () => {
    const attachment = { id: 'file-1', name: 'лаб.pdf', type: 'application/pdf', size: 100 };
    const next = addItem({}, 'Физика', { text: 'Лаба 3' }, id, [attachment], now);
    expect(next.Физика[0].attachments).toEqual([attachment]);
  });

  it('без вложений не добавляет пустой массив', () => {
    const next = addItem({}, 'Физика', { text: 'Лаба 3' }, id, undefined, now);
    expect(next.Физика[0]).toEqual({ id, text: 'Лаба 3', createdAt: now });
  });

  it('сохраняет разметку тела, если она передана', () => {
    const html = 'Строка<br><b>жирный</b>';
    const next = addItem({}, 'Физика', { text: 'Строка\nжирный', html }, id, undefined, now);
    expect(next.Физика[0].html).toBe(html);
    expect(
      addItem({}, 'Физика', { text: 'Лаба', html: '   ' }, id, undefined, now).Физика[0].html,
    ).toBeUndefined();
  });

  it('заметка хранит вид, но не дедлайн', () => {
    const next = addItem(
      {},
      'Физика',
      { kind: ITEM_KIND_NOTE, text: 'Конспект', deadline: '2026-12-18' },
      id,
      undefined,
      now,
    );
    expect(next.Физика[0]).toEqual({
      id,
      kind: ITEM_KIND_NOTE,
      text: 'Конспект',
      createdAt: now,
    });
    expect(
      addItem({}, 'Физика', { kind: ITEM_KIND_TASK, text: 'Лаба' }, id, undefined, now).Физика[0]
        .kind,
    ).toBeUndefined();
  });
});

describe('updateItem', () => {
  const createdAt = 1000;
  const archivedAt = 2000;
  const map = {
    Физика: [
      {
        id: '1',
        title: 'Старый заголовок',
        text: 'Старый текст',
        createdAt,
        archivedAt,
        deadline: '2026-12-18',
        attachments: [{ id: 'f1', name: 'a.pdf', type: 'application/pdf', size: 1, offset: 0 }],
      },
    ],
  };

  it('меняет заголовок, текст, дедлайн и вложения, сохраняя историю', () => {
    const attachment = { id: 'f1', name: 'a.pdf', type: 'application/pdf', size: 1, offset: 3 };
    const next = updateItem(map, 'Физика', '1', {
      title: ' Новый ',
      text: ' abc old ',
      deadline: '2026-12-20',
      attachments: [attachment],
    });
    expect(next.Физика[0]).toEqual({
      id: '1',
      title: 'Новый',
      text: 'abc old',
      createdAt,
      archivedAt,
      deadline: '2026-12-20',
      attachments: [attachment],
    });
    expect(map.Физика[0].title).toBe('Старый заголовок');
  });

  it('убирает пустые поля', () => {
    const next = updateItem(map, 'Физика', '1', {
      title: '  ',
      text: 'Только текст',
      deadline: '',
      attachments: [],
    });
    expect(next.Физика[0]).toEqual({
      id: '1',
      text: 'Только текст',
      createdAt,
      archivedAt,
    });
  });

  it('игнорирует невалидный дедлайн', () => {
    const next = updateItem(map, 'Физика', '1', {
      text: 'Текст',
      deadline: '2026-02-31',
    });
    expect(next.Физика[0].deadline).toBeUndefined();
  });

  it('не сохраняет задание без заголовка и текста', () => {
    expect(updateItem(map, 'Физика', '1', { title: '  ', text: '' })).toBe(map);
  });

  it('обновляет и убирает разметку тела', () => {
    const withHtml = updateItem(map, 'Физика', '1', {
      text: 'Старый текст',
      html: '<b>Старый текст</b>',
    });
    expect(withHtml.Физика[0].html).toBe('<b>Старый текст</b>');
    const withoutHtml = updateItem(withHtml, 'Физика', '1', { text: 'Старый текст', html: '' });
    expect(withoutHtml.Физика[0].html).toBeUndefined();
  });

  it('переводит задание в заметку и обратно', () => {
    const asNote = updateItem(map, 'Физика', '1', { kind: ITEM_KIND_NOTE, text: 'Заметка' });
    expect(asNote.Физика[0].kind).toBe(ITEM_KIND_NOTE);
    expect(asNote.Физика[0].deadline).toBeUndefined();

    const asTask = updateItem(asNote, 'Физика', '1', {
      kind: ITEM_KIND_TASK,
      text: 'Заметка',
      deadline: '2026-12-20',
    });
    expect(asTask.Физика[0].kind).toBeUndefined();
    expect(asTask.Физика[0].deadline).toBe('2026-12-20');
  });

  it('возвращает тот же map для неизвестного задания и без изменений', () => {
    expect(updateItem(map, 'Физика', 'nope', { text: 'x' })).toBe(map);
    expect(updateItem({}, 'Физика', '1', { text: 'x' })).toEqual({});
    expect(
      updateItem(map, 'Физика', '1', {
        title: 'Старый заголовок',
        text: 'Старый текст',
        deadline: '2026-12-18',
        attachments: map.Физика[0].attachments,
      }),
    ).toBe(map);
  });
});

// Фрагменты тела проверяются по порядку, поэтому в тестах удобно обращаться
// к тексту и вложению, не сужая тип каждого элемента вручную.
const textOf = (segment: NoteSegment) => (segment.type === 'text' ? segment.text : '');
const attachmentOf = (segment: NoteSegment) =>
  segment.type === 'attachment' ? segment.attachment : null;

describe('noteSegments', () => {
  const image = { id: 'img', name: 'a.png', type: 'image/png', size: 1, offset: 6 };
  const file = { id: 'doc', name: 'b.pdf', type: 'application/pdf', size: 1, offset: 12 };

  it('чередует текст и вложения по offset', () => {
    const segments = noteSegments({ text: 'До фото после файла', attachments: [file, image] });
    expect(segments.map((segment) => segment.type)).toEqual([
      'text',
      'attachment',
      'text',
      'attachment',
      'text',
    ]);
    expect(textOf(segments[0])).toBe('До фот');
    expect(attachmentOf(segments[1])?.id).toBe('img');
    expect(textOf(segments[2])).toBe('о посл');
    expect(attachmentOf(segments[3])?.id).toBe('doc');
    expect(textOf(segments[4])).toBe('е файла');
  });

  it('вложения без offset считаются дописанными в конец', () => {
    const legacy = { id: 'old', name: 'old.txt', type: 'text/plain', size: 1 };
    const segments = noteSegments({
      text: 'Текст',
      attachments: [{ ...image, offset: 3 }, legacy],
    });
    expect(segments.map((segment) => segment.type)).toEqual([
      'text',
      'attachment',
      'text',
      'attachment',
    ]);
    expect(attachmentOf(segments[1])?.id).toBe('img');
    expect(textOf(segments[2])).toBe('ст');
    expect(attachmentOf(segments[3])?.id).toBe('old');
  });

  it('зажимает offset в границы текста', () => {
    const segments = noteSegments({
      text: 'abc',
      attachments: [
        { ...image, id: 'right', offset: 99 },
        { ...image, id: 'left', offset: -5 },
      ],
    });
    expect(attachmentOf(segments[0])?.id).toBe('left');
    expect(textOf(segments[1])).toBe('abc');
    expect(attachmentOf(segments[2])?.id).toBe('right');
  });

  it('без текста отдаёт только вложения, без вложений — только текст', () => {
    expect(noteSegments({ text: '', attachments: [image] })).toEqual([
      { type: 'attachment', attachment: image },
    ]);
    expect(noteSegments({ text: 'abc' })).toEqual([{ type: 'text', text: 'abc' }]);
    expect(noteSegments(null)).toEqual([]);
  });
});

describe('isDateKey', () => {
  it('принимает существующие даты', () => {
    expect(isDateKey('2026-12-18')).toBe(true);
    expect(isDateKey('2028-02-29')).toBe(true);
  });

  it('отбрасывает несуществующие даты и мусор', () => {
    expect(isDateKey('2026-02-31')).toBe(false);
    expect(isDateKey('2027-02-29')).toBe(false);
    expect(isDateKey('18.12.2026')).toBe(false);
    expect(isDateKey('')).toBe(false);
    expect(isDateKey(null)).toBe(false);
  });
});

describe('moveItem', () => {
  const map = {
    Физика: [
      { id: '1', text: 'a' },
      { id: '2', text: 'b' },
      { id: '3', text: 'c' },
    ],
    Химия: [{ id: '4', text: 'd' }],
  };

  it('переставляет активное задание на новое место', () => {
    expect(moveItem(map, 'Физика', '1', 2).Физика.map((item) => item.id)).toEqual(['2', '3', '1']);
    expect(moveItem(map, 'Физика', '3', 0).Физика.map((item) => item.id)).toEqual(['3', '1', '2']);
    expect(map.Химия).toEqual([{ id: '4', text: 'd' }]);
  });

  it('архивные остаются хвостом списка', () => {
    const withArchive = {
      Физика: [
        { id: '1', text: 'a' },
        { id: '2', text: 'b', archivedAt: 5 },
        { id: '3', text: 'c' },
      ],
    };
    expect(moveItem(withArchive, 'Физика', '1', 1).Физика.map((item) => item.id)).toEqual([
      '3',
      '1',
      '2',
    ]);
  });

  it('то же место, неизвестный id или архивное -> тот же объект', () => {
    const archived = { Физика: [{ id: '1', text: 'a', archivedAt: 1 }] };
    expect(moveItem(map, 'Физика', '1', 0)).toBe(map);
    expect(moveItem(map, 'Физика', 'nope', 1)).toBe(map);
    expect(moveItem(archived, 'Физика', '1', 0)).toBe(archived);
  });

  it('индекс вне диапазона прижимается к краям', () => {
    expect(moveItem(map, 'Физика', '2', 99).Физика.map((item) => item.id)).toEqual(['1', '3', '2']);
    expect(moveItem(map, 'Физика', '2', -5).Физика.map((item) => item.id)).toEqual(['2', '1', '3']);
  });
});

describe('attachmentsOf', () => {
  it('возвращает стабильный пустой массив без вложений', () => {
    expect(attachmentsOf({ id: '1', text: 'a' })).toBe(EMPTY_ATTACHMENTS);
    expect(attachmentsOf(null)).toBe(EMPTY_ATTACHMENTS);
  });
});

describe('attachFiles', () => {
  const map: RecordsMap = { Физика: [{ id: '1', text: 'Лаба' }] };
  const attachment = { id: 'f1', name: 'лаб.pdf', type: 'application/pdf', size: 10 };

  it('дописывает вложения к нужному заданию', () => {
    const next = attachFiles(map, 'Физика', '1', [attachment]);
    expect(next.Физика[0].attachments).toEqual([attachment]);
    expect(map.Физика[0].attachments).toBeUndefined();
  });

  it('дописывает к существующим вложениям', () => {
    const withFile = attachFiles(map, 'Физика', '1', [attachment]);
    const next = attachFiles(withFile, 'Физика', '1', [{ ...attachment, id: 'f2' }]);
    expect((next.Физика[0].attachments ?? []).map((a) => a.id)).toEqual(['f1', 'f2']);
  });

  it('неизвестное задание или пустой список -> тот же объект', () => {
    expect(attachFiles(map, 'Физика', 'nope', [attachment])).toBe(map);
    expect(attachFiles(map, 'Физика', '1', [])).toBe(map);
  });
});

describe('ссылки на вложения', () => {
  const shared = { id: 'f1', name: 'фото.png', type: 'image/png', size: 10 };
  const map = {
    Физика: [
      { id: '1', text: 'Первое', attachments: [shared] },
      { id: '2', text: 'Второе', attachments: [shared] },
    ],
    Химия: [{ id: '3', text: 'Третье', attachments: [{ ...shared, id: 'f2' }] }],
  };

  it('собирает id вложений по всем дисциплинам', () => {
    expect(attachmentIds(map).sort()).toEqual(['f1', 'f1', 'f2']);
  });

  it('не считает удалённым файл, на который ссылается другая запись', () => {
    const next = removeItem(map, 'Физика', '1');
    expect(removedAttachmentIds(map, next)).toEqual([]);
  });

  it('удаляет файл, когда последняя ссылка ушла', () => {
    const next = removeItems(removeItem(map, 'Физика', '1'), 'Физика', ['2']);
    expect(removedAttachmentIds(map, next)).toEqual(['f1']);
  });
});

describe('removeAttachment', () => {
  const attachment = { id: 'f1', name: 'лаб.pdf', type: 'application/pdf', size: 10 };
  const map: RecordsMap = {
    Физика: [{ id: '1', text: 'Лаба', attachments: [attachment] }],
  };

  it('удаляет вложение и убирает пустой массив', () => {
    const next = removeAttachment(map, 'Физика', '1', 'f1');
    expect(next.Физика[0]).toEqual({ id: '1', text: 'Лаба' });
    expect(map.Физика[0].attachments).toEqual([attachment]);
  });

  it('оставляет остальные вложения', () => {
    const two = attachFiles(map, 'Физика', '1', [{ ...attachment, id: 'f2' }]);
    const next = removeAttachment(two, 'Физика', '1', 'f1');
    expect((next.Физика[0].attachments ?? []).map((a) => a.id)).toEqual(['f2']);
  });

  it('неизвестное задание или вложение -> тот же объект', () => {
    expect(removeAttachment(map, 'Физика', 'nope', 'f1')).toBe(map);
    expect(removeAttachment(map, 'Физика', '1', 'nope')).toBe(map);
  });
});

describe('archiveItem', () => {
  it('помечает только нужный id моментом выполнения', () => {
    const map: RecordsMap = {
      Физика: [
        { id: '1', text: 'Лаба 2' },
        { id: '2', text: 'Лаба 3' },
      ],
    };
    const next = archiveItem(map, 'Физика', '2', 5000);
    expect(next.Физика).toEqual([
      { id: '1', text: 'Лаба 2' },
      { id: '2', text: 'Лаба 3', archivedAt: 5000 },
    ]);
    expect(map.Физика[1].archivedAt).toBeUndefined();
  });

  it('уже выполненное или неизвестное задание -> тот же объект по ссылке', () => {
    const map = { Физика: [{ id: '1', text: 'Лаба 2', archivedAt: 1 }] };
    expect(archiveItem(map, 'Физика', '1')).toBe(map);
    expect(archiveItem(map, 'Физика', 'nope')).toBe(map);
    expect(archiveItem(map, 'Химия', '1')).toBe(map);
  });
});

describe('restoreItem', () => {
  const map = { Физика: [{ id: '1', text: 'Лаба', archivedAt: 100 }] };

  it('снимает отметку выполнения, не мутируя исходный map', () => {
    const next = restoreItem(map, 'Физика', '1');
    expect(next.Физика[0]).toEqual({ id: '1', text: 'Лаба' });
    expect(map.Физика[0].archivedAt).toBe(100);
  });

  it('активное или неизвестное задание -> тот же объект по ссылке', () => {
    const active = { Физика: [{ id: '1', text: 'Лаба' }] };
    expect(restoreItem(active, 'Физика', '1')).toBe(active);
    expect(restoreItem(map, 'Физика', 'nope')).toBe(map);
    expect(restoreItem(map, 'Химия', '1')).toBe(map);
  });
});

describe('activeItems и archivedItems', () => {
  const items = [
    { id: '1', text: 'a' },
    { id: '2', text: 'b', archivedAt: 100 },
    { id: '3', text: 'c', archivedAt: 200 },
  ];

  it('активные — без archivedAt, исходная ссылка при отсутствии архива', () => {
    const active = [{ id: '1', text: 'a' }];
    expect(activeItems(active)).toBe(active);
    expect(activeItems(items).map((item) => item.id)).toEqual(['1']);
  });

  it('архивные — по убыванию даты выполнения', () => {
    expect(archivedItems(items).map((item) => item.id)).toEqual(['3', '2']);
    expect(archivedItems([{ id: '1', text: 'a' }])).toEqual([]);
  });
});

describe('pruneArchive', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 10 * day;
  const map = {
    Физика: [
      { id: 'active', text: 'активное' },
      { id: 'fresh', text: 'недавно', archivedAt: now - 0.5 * day },
      { id: 'old', text: 'давно', archivedAt: now - 40 * day },
    ],
    Химия: [{ id: 'onlyOld', text: 'давно', archivedAt: now - 40 * day }],
  };

  it('удаляет архивные старше срока и опустевшие дисциплины', () => {
    expect(pruneArchive(map, 'month', now)).toEqual({
      Физика: [
        { id: 'active', text: 'активное' },
        { id: 'fresh', text: 'недавно', archivedAt: now - 0.5 * day },
      ],
    });
  });

  it('активные задания не трогает', () => {
    const active = { Физика: [{ id: '1', text: 'a' }] };
    expect(pruneArchive(active, 'immediate', now)).toBe(active);
  });

  it('«сразу» удаляет только что выполненное задание', () => {
    const justArchived = { Физика: [{ id: '1', text: 'a', archivedAt: now }] };
    expect(pruneArchive(justArchived, 'immediate', now)).toEqual({});
  });

  it('без изменений возвращает тот же объект', () => {
    const fresh = { Физика: [{ id: '1', text: 'a', archivedAt: now - day }] };
    expect(pruneArchive(fresh, 'month', now)).toBe(fresh);
  });

  it('неизвестный или пустой срок работает как месяц', () => {
    expect(retentionMs('nope')).toBe(ARCHIVE_RETENTION_MS.month);
    expect(retentionMs(undefined)).toBe(ARCHIVE_RETENTION_MS.month);
    expect(isArchiveRetention('nope')).toBe(false);
    expect(isArchiveRetention(DEFAULT_ARCHIVE_RETENTION)).toBe(true);
  });
});

describe('removeItem', () => {
  const map = {
    Физика: [
      { id: '1', text: 'Лаба 2' },
      { id: '2', text: 'Лаба 3', archivedAt: 1 },
    ],
    Химия: [{ id: '3', text: 'Задачи' }],
  };

  it('удаляет пункт, оставляя остальные', () => {
    const next = removeItem(map, 'Физика', '1');
    expect(next.Физика).toEqual([{ id: '2', text: 'Лаба 3', archivedAt: 1 }]);
    expect(next.Химия).toEqual(map.Химия);
  });

  it('удаляет ключ дисциплины, когда список опустел', () => {
    const next = removeItem({ Химия: [{ id: '3', text: 'Задачи' }] }, 'Химия', '3');
    expect(next).toEqual({});
    expect('Химия' in next).toBe(false);
  });

  it('неизвестный id -> тот же объект по ссылке', () => {
    expect(removeItem(map, 'Физика', 'nope')).toBe(map);
    expect(removeItem(map, 'Химия', '1')).toBe(map);
  });
});

describe('removeItems', () => {
  const map = {
    Физика: [
      { id: '1', text: 'a', archivedAt: 1 },
      { id: '2', text: 'b', archivedAt: 2 },
      { id: '3', text: 'c' },
    ],
    Химия: [{ id: '4', text: 'd', archivedAt: 3 }],
  };

  it('удаляет пачку и не трогает остальные', () => {
    expect(removeItems(map, 'Физика', ['1', '3'])).toEqual({
      Физика: [{ id: '2', text: 'b', archivedAt: 2 }],
      Химия: map.Химия,
    });
  });

  it('удаление всех заданий дисциплины убирает ключ', () => {
    expect(removeItems(map, 'Химия', ['4'])).toEqual({ Физика: map.Физика });
  });

  it('неизвестные id или пустой список -> тот же объект', () => {
    expect(removeItems(map, 'Физика', ['nope'])).toBe(map);
    expect(removeItems(map, 'Физика', [])).toBe(map);
    expect(removeItems(map, 'Химия', ['1'])).toBe(map);
  });
});

describe('unfinishedCount', () => {
  it('считает только неархивные', () => {
    expect(
      unfinishedCount([
        { id: '1', text: 'a' },
        { id: '2', text: 'b', archivedAt: 1 },
        { id: '3', text: 'c' },
      ]),
    ).toBe(2);
  });

  it('пустой список -> 0', () => {
    expect(unfinishedCount(EMPTY_ITEMS)).toBe(0);
  });
});

describe('hasUnfinishedDeadlineOn', () => {
  const items = [
    { id: '1', text: 'a', deadline: '2026-12-15' },
    { id: '2', text: 'b', deadline: '2026-12-16' },
    { id: '3', text: 'c', deadline: '2026-12-15', archivedAt: 1 },
  ];

  it('находит незавершённое задание с дедлайном на день', () => {
    expect(hasUnfinishedDeadlineOn(items, '2026-12-15')).toBe(true);
    expect(hasUnfinishedDeadlineOn(items, '2026-12-16')).toBe(true);
    expect(hasUnfinishedDeadlineOn(items, '2026-12-17')).toBe(false);
  });

  it('архивные задания не считаются', () => {
    expect(
      hasUnfinishedDeadlineOn(
        [{ id: '1', text: 'a', deadline: '2026-12-15', archivedAt: 1 }],
        '2026-12-15',
      ),
    ).toBe(false);
  });

  it('заметки подсветку не включают', () => {
    expect(
      hasUnfinishedDeadlineOn(
        [{ id: '1', text: 'a', kind: ITEM_KIND_NOTE, deadline: '2026-12-15' }],
        '2026-12-15',
      ),
    ).toBe(false);
  });

  it('пустая дата и пустой список -> false', () => {
    expect(hasUnfinishedDeadlineOn(items, '')).toBe(false);
    expect(hasUnfinishedDeadlineOn(EMPTY_ITEMS, '2026-12-15')).toBe(false);
  });
});

describe('formatFileSize', () => {
  it('байты, килобайты, мегабайты, гигабайты', () => {
    expect(formatFileSize(0)).toBe('');
    expect(formatFileSize(500)).toBe('500 Б');
    expect(formatFileSize(1536)).toBe('1,5 КБ');
    expect(formatFileSize(20 * 1024)).toBe('20 КБ');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 МБ');
    expect(formatFileSize(10240 * 1024 * 1024)).toBe('10 ГБ');
    expect(formatFileSize(1024 ** 3)).toBe('1 ГБ');
  });

  it('невалидное значение -> пусто', () => {
    expect(formatFileSize(-1)).toBe('');
    expect(formatFileSize(null)).toBe('');
    expect(formatFileSize('12')).toBe('');
  });
});
