import { ActionIcon, Group, Modal, Title } from '@mantine/core';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowLeft,
  IconBold,
  IconCalendarEvent,
  IconChecklist,
  IconH1,
  IconItalic,
  IconPaperclip,
  IconPhoto,
  IconShare,
  IconTrash,
} from '@tabler/icons-react';
import type {
  ChangeEvent,
  ClipboardEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  RefObject,
  UIEvent,
} from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { setThemeColorSurface, useThemeColorOverride } from '@/hooks/useThemeColorSurface';
import { NOTE_BLOCK_TITLE } from '@/pkg/blocks';
import { attachmentsOf, ITEM_KIND_NOTE, ITEM_KIND_TASK, noteSegments } from '@/pkg/records';
import { loadRecordFile } from '@/pkg/storage';
import type { Attachment, Item, ItemKind, ItemNote, RecordFile } from '@/pkg/types';

import {
  cardTitleElement,
  CONTENT_FADE_MS,
  CONTENT_LAG_MS,
  createTransition,
  editorParts,
  elementRect,
  existingCardTitles,
  FADE_EASING,
  findEditorContent,
  findListPaper,
  LIST_FADE_MS,
  MOVE_MS,
  nextFrame,
  prefersReducedMotion,
  type Rect,
  stackListAboveEditor,
  SWAP_MS,
  type TitleStyle,
} from './editorTransition';
import { normalizeStoredHtml } from './legacyMarkup';
import RecordsConfirmDialog from './RecordsConfirmDialog';

// Невидимый символ после чипа: без него в конце пустого блока некуда поставить
// курсор, чтобы продолжить печатать после вложения. При сохранении он вырезается.
const CARET_PAD = '\u200B';

// Классы разметки, которую понимает и редактор, и карточка (RecordsRichText).
const HEADING_CLASS = 'recordsEditorHeading';
const CHECK_CLASS = 'recordsEditorCheck';

// На телефоне движение пальца по чипу — это прокрутка, поэтому перенос
// начинается с удержания; на десктопе достаточно сдвинуть мышь.
const DRAG_HOLD_MS = 320;
const DRAG_MOVE_PX = 8;

// История правок живёт только пока открыт редактор: выход из него очищает и
// стек, и сами снимки. Соседние нажатия в одном поле склеиваются в одно действие.
const HISTORY_LIMIT = 30;
const HISTORY_COALESCE_MS = 700;
// Отступ каретки от панели при открытии клавиатуры: строка под курсором
// остаётся видимой над панелью, как и до появления клавиатуры.
const KEYBOARD_CARET_GAP_PX = 12;

const ICON_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const PAPERCLIP_ICON = `<svg ${ICON_ATTRS}><path d="M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 6 6l6.5 -6.5" /></svg>`;
const CROSS_ICON = `<svg ${ICON_ATTRS}><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg>`;

type Direction = 'backward' | 'forward';
type ActionKind = 'body' | 'title' | 'deadline' | 'format' | 'attachment';

// Запись вложения, которой оперирует редактор: метаданные плюс либо blob в
// IndexedDB, либо уже созданный object URL у только что добавленного файла.
type AttachmentRecord = {
  metadata: Attachment;
  url: string | null;
  blob: Blob | null;
  isNew: boolean;
};

type AttachmentStore = Map<string, AttachmentRecord>;

type Formats = { bold: boolean; italic: boolean; heading: boolean; check: boolean };

type Snapshot = {
  title: string;
  deadline: string;
  text: string;
  attachments: Attachment[];
  html: string;
};

type DragState = {
  chip: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  started: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  clone: HTMLElement | null;
  line: HTMLElement | null;
  range: Range | null;
  offsetX: number;
  offsetY: number;
};

type LineNode = { first: ChildNode; last: ChildNode };
type LineRect = { top: number; bottom: number; height: number };
type EditorPointerEvent = PointerEvent<HTMLDivElement>;

export type EditorOrigin = Rect & TitleStyle & { text: string };

function makeId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isImageAttachment(attachment: { type?: string } | null | undefined) {
  return typeof attachment?.type === 'string' && attachment.type.startsWith('image/');
}

// «дд.мм.гг» — как в плейсхолдере; год из yyyy-mm-dd просто укорачиваем.
function formatDeadlineShort(value: string) {
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return '';
  return `${day}.${month}.${year.slice(-2)}`;
}

function revokeUrls(urls: Set<string>) {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}

function createRemoveButton(className: string, label: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.attachmentRemove = '';
  button.setAttribute('aria-label', label);
  // CROSS_ICON — статический литерал в этом файле, внешних данных в нём нет.
  // eslint-disable-next-line no-unsanitized/property
  button.innerHTML = CROSS_ICON;
  return button;
}

// Чип вложения — неделимая (contenteditable=false) часть текста: его можно
// поставить в любое место потока, но нельзя случайно отредактировать по буквам.
function createAttachmentElement(record: AttachmentRecord) {
  const { metadata, url } = record;
  const image = isImageAttachment(metadata);
  const element = document.createElement('span');
  element.dataset.attachmentId = metadata.id;
  element.contentEditable = 'false';
  element.className = image
    ? 'recordsEditorChip recordsEditorPhoto'
    : 'recordsEditorChip recordsEditorFile';
  if (image) {
    const img = document.createElement('img');
    img.alt = metadata.name;
    img.draggable = false;
    if (url) img.src = url;
    element.appendChild(img);
    element.appendChild(
      createRemoveButton('recordsEditorPhotoRemove', `Удалить фото ${metadata.name}`),
    );
    return element;
  }
  const icon = document.createElement('span');
  icon.className = 'recordsEditorFileIcon';
  // PAPERCLIP_ICON — статический литерал в этом файле, внешних данных в нём нет.
  // eslint-disable-next-line no-unsanitized/property
  icon.innerHTML = PAPERCLIP_ICON;
  element.appendChild(icon);
  const name = document.createElement('span');
  name.className = 'recordsEditorChipName';
  name.textContent = metadata.name;
  element.appendChild(name);
  element.appendChild(
    createRemoveButton('recordsEditorChipRemove', `Удалить файл ${metadata.name}`),
  );
  return element;
}

function syncBodyState(body: HTMLElement | null): boolean {
  if (!body) return false;
  const hasText = Boolean((body.textContent ?? '').replaceAll(CARET_PAD, '').trim());
  const hasAttachments = Boolean(body.querySelector('[data-attachment-id]'));
  const hasChecks = Boolean(body.querySelector(`.${CHECK_CLASS}`));
  body.classList.toggle('recordsEditorBodyEmpty', !hasText && !hasAttachments && !hasChecks);
  return hasText;
}

// Форматирование хранится в разметке тела (html), а не в плоском text: text
// остаётся для превью и поиска, html — для редактора и карточки. Вложения в
// html лежат пустыми заглушками с id, настоящие чипы (с картинкой и крестиком)
// собираются при открытии — blob-URL в хранилище всё равно не переживут.
const ALLOWED_BODY_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'BR', 'SPAN']);

function serializeBody(body: HTMLElement | null): string {
  if (!body) return '';
  const clone = body.cloneNode(true) as HTMLElement;
  for (const chip of clone.querySelectorAll<HTMLElement>('[data-attachment-id]')) {
    const placeholder = document.createElement('span');
    placeholder.dataset.attachmentId = chip.dataset.attachmentId;
    chip.replaceWith(placeholder);
  }
  return clone.innerHTML;
}

// Хранится только наша разметка, но лишнее (например, случайно попавший при
// вставке элемент) вырезаем: неизвестные теги разворачиваем, атрибуты чистим.
function sanitizeStoredBody(body: HTMLElement) {
  for (const element of [...body.querySelectorAll<Element>('*')]) {
    if (!element.isConnected) continue;
    if (!ALLOWED_BODY_TAGS.has(element.tagName)) {
      element.replaceWith(...element.childNodes);
      continue;
    }
    for (const attribute of [...element.attributes]) {
      if (
        attribute.name === 'class' ||
        attribute.name === 'contenteditable' ||
        attribute.name === 'data-checked' ||
        attribute.name === 'data-attachment-id'
      ) {
        continue;
      }
      element.removeAttribute(attribute.name);
    }
  }
}

// Переносы строк в плоском тексте — символы '\n', а строка-заголовок и чеклист
// определяются границами строк. Разбиваем текстовые узлы на <br>, чтобы каждая
// строка стала цепочкой соседних узлов между переносами.
function normalizeLineBreaks(body: HTMLElement) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const node of texts) {
    const value = node.nodeValue;
    if (!value?.includes('\n')) continue;
    const fragment = document.createDocumentFragment();
    value.split('\n').forEach((line, index) => {
      if (index > 0) fragment.appendChild(document.createElement('br'));
      if (line) fragment.appendChild(document.createTextNode(line));
    });
    node.replaceWith(fragment);
  }
}

function checkElement(checked: boolean) {
  const element = document.createElement('span');
  element.className = CHECK_CLASS;
  element.contentEditable = 'false';
  element.dataset.checked = checked ? 'true' : 'false';
  element.setAttribute('role', 'checkbox');
  element.setAttribute('aria-checked', checked ? 'true' : 'false');
  return element;
}

function applyStoredBody(
  body: HTMLElement,
  html: string,
  attachments: Attachment[],
  store: AttachmentStore,
) {
  // Разметку генерирует сам редактор и хранит в IndexedDB; сразу после вставки
  // sanitizeStoredBody вырезает всё, чего нет в ALLOWED_BODY_TAGS.
  // eslint-disable-next-line no-unsanitized/property
  body.innerHTML = normalizeStoredHtml(html);
  sanitizeStoredBody(body);
  const byId = new Map((attachments || []).map((attachment) => [attachment.id, attachment]));
  for (const placeholder of [...body.querySelectorAll<HTMLElement>('[data-attachment-id]')]) {
    const id = placeholder.dataset.attachmentId;
    const attachment = id ? byId.get(id) || store.get(id)?.metadata : undefined;
    if (!id || !attachment) {
      placeholder.remove();
      continue;
    }
    const record: AttachmentRecord = store.get(id) || {
      metadata: attachment,
      url: null,
      blob: null,
      isNew: false,
    };
    record.metadata = attachment;
    store.set(id, record);
    placeholder.replaceWith(createAttachmentElement(record));
  }
  for (const check of body.querySelectorAll<HTMLElement>(`.${CHECK_CLASS}`)) {
    check.contentEditable = 'false';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', check.dataset.checked === 'true' ? 'true' : 'false');
  }
  normalizeLineBreaks(body);
}

function fillBody(body: HTMLElement, item: Item | null | undefined, store: AttachmentStore) {
  if (typeof item?.html === 'string' && item.html) {
    applyStoredBody(body, item.html, attachmentsOf(item), store);
  } else {
    body.innerHTML = '';
    for (const segment of noteSegments(item)) {
      if (segment.type === 'text') {
        body.appendChild(document.createTextNode(segment.text));
        continue;
      }
      const attachment = segment.attachment;
      const record = { metadata: attachment, url: null, blob: null, isNew: false };
      store.set(attachment.id, record);
      body.appendChild(createAttachmentElement(record));
      body.appendChild(document.createTextNode(CARET_PAD));
    }
  }
  normalizeLineBreaks(body);
}

// Перерисовка тела из снимка истории. В отличие от fillBody не пересоздаёт
// записи в store: у только что добавленного файла там лежит blob, и без него
// отменённое добавление нельзя было бы ни показать, ни сохранить повторно.
function renderBody(body: HTMLElement, snapshot: Snapshot, store: AttachmentStore) {
  if (typeof snapshot?.html === 'string' && snapshot.html) {
    applyStoredBody(body, snapshot.html, snapshot.attachments, store);
    return;
  }
  body.innerHTML = '';
  for (const segment of noteSegments(snapshot)) {
    if (segment.type === 'text') {
      body.appendChild(document.createTextNode(segment.text));
      continue;
    }
    const attachment = segment.attachment;
    const record = store.get(attachment.id) || {
      metadata: attachment,
      url: null,
      blob: null,
      isNew: false,
    };
    record.metadata = attachment;
    store.set(attachment.id, record);
    body.appendChild(createAttachmentElement(record));
    body.appendChild(document.createTextNode(CARET_PAD));
  }
  normalizeLineBreaks(body);
}

// Границы строки вокруг узла: соседние узлы между двумя <br>. Возвращает null,
// если строка пустая (курсор стоит прямо между переносами).
function lineNodes(body: HTMLElement, node: Node): LineNode | null {
  let top: Node | null = node;
  while (top && top.parentNode && top.parentNode !== body) top = top.parentNode;
  if (!top || top.parentNode !== body) return null;
  let first = top as ChildNode;
  let last = top as ChildNode;
  while (first.previousSibling && first.previousSibling.nodeName !== 'BR') {
    first = first.previousSibling;
  }
  while (last.nextSibling && last.nextSibling.nodeName !== 'BR') {
    last = last.nextSibling;
  }
  return { first, last };
}

function closestInBody(
  node: Node | null | undefined,
  selector: string,
  body: HTMLElement,
): HTMLElement | null {
  const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
  const found = element?.closest<HTMLElement>(selector);
  return found && body.contains(found) ? found : null;
}

// Есть ли до курсора содержимое в текущей строке. Если есть, группе фото нужен
// перенос: вложение начинается с новой строки, но следующие фото встают в ряд.
function lineHasContentBefore(body: HTMLElement, range: Range) {
  let start: Range;
  const line = lineNodes(body, range.startContainer);
  if (line) {
    start = document.createRange();
    start.setStartBefore(line.first);
  } else if (range.startContainer === body) {
    if (range.startOffset === 0) return false;
    let index = range.startOffset;
    while (index > 0 && body.childNodes[index - 1].nodeName !== 'BR') index -= 1;
    start = document.createRange();
    start.setStart(body, index);
  } else {
    start = document.createRange();
    start.setStart(range.startContainer, 0);
  }
  start.setEnd(range.startContainer, range.startOffset);
  if (start.collapsed) return false;
  const fragment = start.cloneContents();
  if (fragment.querySelector('[data-attachment-id]')) return true;
  return (fragment.textContent ?? '').replaceAll(CARET_PAD, '').trim() !== '';
}

type EdgeTarget = { kind: 'text' | 'attachment' | 'break'; node: Node };

// Ближайший видимый узел от узла в направлении direction: буква, перенос строки
// или вложение. Невидимые символы и пустые обёртки пропускаем, но перенос строки
// останавливает поиск: Backspace/Delete у пустой строки должен убрать именно её,
// а не стоящий следом чип.
function edgeTarget(node: Node | null | undefined, direction: Direction): EdgeTarget | null {
  let current: Node | null = node ?? null;
  while (current) {
    if (
      current.nodeType === Node.TEXT_NODE &&
      (current.nodeValue ?? '').replaceAll(CARET_PAD, '')
    ) {
      return { kind: 'text', node: current };
    }
    if (current.nodeType === Node.ELEMENT_NODE) {
      const element = current as Element;
      if (element.nodeName === 'BR') return { kind: 'break', node: current };
      if (element.hasAttribute('data-attachment-id')) {
        return { kind: 'attachment', node: current };
      }
      const inner = edgeTarget(
        direction === 'backward' ? current.lastChild : current.firstChild,
        direction,
      );
      if (inner) return inner;
    }
    current = direction === 'backward' ? current.previousSibling : current.nextSibling;
  }
  return null;
}

// Стирание клавиатурой не должно уносить вложения: Backspace у чипа удаляет его
// целиком, а вернуть файл можно только отменой. Поэтому спрашиваем, что именно
// удалится: вложение отменяем (убирается крестиком), перенос строки убираем сами,
// чтобы браузер заодно не захватил соседний чип.
function deletionTarget(
  body: HTMLElement | null,
  range: Range | null,
  direction: Direction,
): EdgeTarget | null {
  if (!body || !range) return null;
  if (!range.collapsed) {
    const fragment = range.cloneContents();
    if (fragment.querySelector('[data-attachment-id]')) {
      return { kind: 'attachment', node: range.startContainer };
    }
    return null;
  }
  let node: Node | null = range.startContainer;
  let offset = range.startOffset;
  while (node) {
    let target: EdgeTarget | null;
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue ?? '';
      if (value.replaceAll(CARET_PAD, '')) {
        const atEdge = direction === 'backward' ? offset === 0 : offset === value.length;
        // Курсор внутри слова удаляет букву, до вложения дело не дойдёт.
        if (!atEdge) return null;
      }
      target = edgeTarget(
        direction === 'backward' ? node.previousSibling : node.nextSibling,
        direction,
      );
    } else {
      const index = direction === 'backward' ? offset - 1 : offset;
      target = edgeTarget(node.childNodes[index], direction);
    }
    if (target) return target.kind === 'text' ? null : target;
    if (node === body) return null;
    const parent: Node | null = node.parentNode;
    if (!parent) return null;
    offset =
      Array.prototype.indexOf.call(parent.childNodes, node) + (direction === 'backward' ? 0 : 1);
    node = parent;
  }
  return null;
}

const EMPTY_FORMATS: Formats = { bold: false, italic: false, heading: false, check: false };

function sameFormats(a: Formats, b: Formats) {
  return (
    a.bold === b.bold && a.italic === b.italic && a.heading === b.heading && a.check === b.check
  );
}

// Состояние панели форматирования определяем по разметке вокруг начала
// выделения: queryCommandState на границе форматированных блоков врёт и
// подсвечивал жирный там, где его нет.
function formatsAt(body: HTMLElement, range: Range): Formats {
  const bold = Boolean(closestInBody(range.startContainer, 'b, strong', body));
  const italic = Boolean(closestInBody(range.startContainer, 'i, em', body));
  const heading = Boolean(closestInBody(range.startContainer, `.${HEADING_CLASS}`, body));
  let check = false;
  const line = lineNodes(body, range.startContainer);
  if (line) {
    let node: ChildNode | null = line.first;
    while (node) {
      const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : null;
      // Строка может быть обёрнута заголовком, и чекбокс тогда лежит внутри.
      if (element?.classList.contains(CHECK_CLASS) || element?.querySelector(`.${CHECK_CLASS}`)) {
        check = true;
        break;
      }
      if (node === line.last) break;
      node = node.nextSibling;
    }
  }
  return { bold, italic, heading, check };
}

function loadAttachmentImages(body: HTMLElement, store: AttachmentStore, urls: Set<string>) {
  for (const [id, record] of store) {
    if (!isImageAttachment(record.metadata)) continue;
    void loadRecordFile(id).then((file) => {
      if (!file?.blob || store.get(id) !== record || !body.isConnected) return;
      const url = URL.createObjectURL(file.blob);
      record.url = url;
      urls.add(url);
      const element = [...body.querySelectorAll<HTMLElement>('[data-attachment-id]')].find(
        (node) => node.dataset.attachmentId === id,
      );
      const img = element?.querySelector('img');
      if (img) img.src = url;
    });
  }
}

// Разные браузеры вставляют перевод строки по-разному: Chrome/Safari — <div>
// или <br>, поэтому блоки тоже считаются границей строки, иначе на телефоне
// «первая↵вторая» сохранилось бы слитно.
const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'BLOCKQUOTE']);

// Текст и вложения читаются в том порядке, в котором стоят в DOM: offset вложения
// — длина уже пройденного текста без служебных символов.
function readBody(body: HTMLElement, store: AttachmentStore) {
  let text = '';
  const found: (Attachment & { offset: number })[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += (node.nodeValue ?? '').replaceAll(CARET_PAD, '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    const attachmentId = element.dataset.attachmentId;
    if (attachmentId) {
      const record = store.get(attachmentId);
      if (record) found.push({ ...record.metadata, offset: text.length });
      return;
    }
    // Чекбокс чеклиста — элемент без текста, но в плоском превью ему нужно
    // место: «☐ » / «☑ » сохраняются в text, а из html при открытии
    // разворачивается обратно в элемент.
    if (element.classList.contains(CHECK_CLASS)) {
      text += element.dataset.checked === 'true' ? '☑ ' : '☐ ';
      return;
    }
    if (element.tagName === 'BR') {
      text += '\n';
      return;
    }
    if (BLOCK_TAGS.has(element.tagName)) {
      if (text && !text.endsWith('\n')) text += '\n';
      for (const child of element.childNodes) walk(child);
      if (!text.endsWith('\n')) text += '\n';
      return;
    }
    for (const child of element.childNodes) walk(child);
  };
  walk(body);
  const leading = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const attachments = found.map((attachment) => ({
    ...attachment,
    offset: Math.max(0, Math.min(trimmed.length, attachment.offset - leading)),
  }));
  return { text: trimmed, attachments };
}

// Точка вставки под пальцем или курсором. Внутри чипа курсор не нужен: вложение —
// неделимый блок, поэтому точка заменяется на позицию перед ним или после него.
type DocumentWithCaret = Document & {
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
};

function pointRange(x: number, y: number): Range | null {
  const doc = document as DocumentWithCaret;
  if (typeof doc.caretRangeFromPoint === 'function') {
    return doc.caretRangeFromPoint(x, y);
  }
  if (typeof doc.caretPositionFromPoint === 'function') {
    const position = doc.caretPositionFromPoint(x, y);
    if (!position) return null;
    const range = document.createRange();
    range.setStart(position.offsetNode, position.offset);
    range.collapse(true);
    return range;
  }
  return null;
}

function dropRangeAt(body: HTMLElement, x: number, y: number): Range | null {
  const bodyRect = body.getBoundingClientRect();
  const edge = document.createRange();
  if (y < bodyRect.top) {
    edge.setStart(body, 0);
    edge.collapse(true);
    return edge;
  }
  if (y > bodyRect.bottom) {
    edge.selectNodeContents(body);
    edge.collapse(false);
    return edge;
  }
  const range = pointRange(x, y);
  if (!range || !body.contains(range.startContainer)) return null;
  const element =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  const chip = element?.closest('[data-attachment-id]');
  if (chip) {
    const chipRect = chip.getBoundingClientRect();
    if (y < chipRect.top + chipRect.height / 2) range.setStartBefore(chip);
    else range.setStartAfter(chip);
    range.collapse(true);
    return range;
  }
  const node = range.startContainer;
  if (node.nodeType === Node.TEXT_NODE) {
    // Вложение — блок, поэтому точку внутри абзаца притягиваем к его границе:
    // иначе чип разрывал бы слово на две строки. Верхняя половина строки —
    // перед абзацем, нижняя — после.
    const { rect } = rangeLine(range, body);
    const value = node.nodeValue ?? '';
    let offset;
    if (y < rect.top + rect.height / 2) {
      const prev = value.lastIndexOf('\n', range.startOffset - 1);
      offset = prev === -1 ? 0 : prev + 1;
    } else {
      const next = value.indexOf('\n', range.startOffset);
      offset = next === -1 ? value.length : next;
    }
    range.setStart(node, offset);
  }
  range.collapse(true);
  return range;
}

function nodeRect(node: Node | null | undefined): DOMRect | null {
  if (node?.nodeType === Node.ELEMENT_NODE) {
    const rect = (node as Element).getBoundingClientRect();
    return rect.height ? rect : null;
  }
  if (node?.nodeType === Node.TEXT_NODE) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.height) return rect;
    }
  }
  return null;
}

// У пустого range в конце строки getBoundingClientRect может быть нулевым,
// поэтому линия-указатель ищет подходящий прямоугольник с запасом. side говорит,
// рисовать линию над целью (перед) или под ней (после).
function rangeLine(range: Range, body: HTMLElement): { rect: LineRect; side: 'before' | 'after' } {
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.height) return { rect, side: 'before' };
  }
  const node = range.startContainer;
  // Range между детьми тела (например, перед чипом) не имеет своего
  // прямоугольника — берём прямоугольник соседнего видимого узла.
  if (node.nodeType === Node.ELEMENT_NODE) {
    const after = nodeRect(node.childNodes[range.startOffset]);
    if (after) return { rect: after, side: 'before' };
    const before = nodeRect(node.childNodes[range.startOffset - 1]);
    if (before) return { rect: before, side: 'after' };
  }
  const rect = nodeRect(node);
  if (rect) return { rect, side: 'before' };
  const bodyRect = body.getBoundingClientRect();
  return { rect: { top: bodyRect.top, bottom: bodyRect.top, height: 20 }, side: 'before' };
}

// Редактор задания — страница как в заметках: крупный заголовок, мета-строка
// дедлайна и тело прямо на фоне, без карточки и подписей-полей.
function caretLineRect(body: HTMLElement): DOMRect | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!range.collapsed || !body.contains(range.startContainer)) return null;
  const rect = range.getBoundingClientRect();
  if (rect.height > 0) return rect;
  for (const lineRect of range.getClientRects()) {
    if (lineRect.height > 0) return lineRect;
  }
  return null;
}

type RecordEditorProps = {
  opened: boolean;
  item: Item | null;
  origin: EditorOrigin | null;
  exitRef: RefObject<(() => unknown) | null>;
  onSave: (note: ItemNote, newFiles: RecordFile[], removedFileIds: string[]) => void;
  onShare?: (note: ItemNote, newFiles: RecordFile[]) => void;
  onOpenImage?: (
    attachment: Attachment & { previewUrl?: string },
    photos: (Attachment & { previewUrl?: string })[],
  ) => void;
  onClose: () => void;
  onDelete?: () => void;
  // Блок-заметка на экране дисциплины: заголовок и тело, без дедлайна.
  variant?: 'record' | 'block';
};

export default function RecordEditor({
  opened,
  item,
  origin,
  exitRef,
  onSave,
  onShare,
  onOpenImage,
  onClose,
  onDelete,
  variant = 'record',
}: RecordEditorProps) {
  const isBlock = variant === 'block';
  const kind: ItemKind = isBlock ? ITEM_KIND_NOTE : ITEM_KIND_TASK;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState('');
  const [deadlineFocused, setDeadlineFocused] = useState(false);
  const [bodyReady, setBodyReady] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [formats, setFormats] = useState<Formats>(EMPTY_FORMATS);
  const [scrolled, setScrolled] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLTextAreaElement | null>(null);
  const openedKeyRef = useRef<string | null>(null);
  useThemeColorOverride(opened);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const storeRef = useRef<AttachmentStore>(new Map());
  const urlsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef<string | null>(null);
  // Снимки для отмены/повтора: currentRef — состояние после последней правки,
  // undo/redo — стеки. Живут только в пределах открытого редактора.
  const currentRef = useRef<Snapshot | null>(null);
  const undoRef = useRef<Snapshot[]>([]);
  const redoRef = useRef<Snapshot[]>([]);
  const lastActionRef = useRef<{ kind: string; at: number }>({ kind: '', at: 0 });
  // Закрытие могло запроситься дважды (стрелка и системный жест подряд):
  // сохраняем только один раз за сеанс.
  const savedRef = useRef(false);

  const focusBodyEnd = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    body.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(body);
    range.collapse(false);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    savedRangeRef.current = range.cloneRange();
  }, []);

  // Mantine монтирует содержимое модалки не в тот же коммит, в котором opened
  // становится true, поэтому заполнять тело можно только после появления ref.
  // Новое тело — это и новый сеанс: история предыдущего не переживает выход.
  const attachBody = useCallback((node: HTMLDivElement | null) => {
    bodyRef.current = node;
    setBodyReady(Boolean(node));
    if (!node) return;
    const content = node.closest<HTMLElement>('.recordsEditorScreenContent');
    content?.classList.remove('recordsScrolled');
    content?.style.removeProperty('--records-scroll-progress');
    setScrolled(false);
    currentRef.current = null;
    undoRef.current = [];
    redoRef.current = [];
    lastActionRef.current = { kind: '', at: 0 };
    savedRef.current = false;
    setCanUndo(false);
    setCanRedo(false);
    setFormats(EMPTY_FORMATS);
  }, []);

  // При появлении клавиатуры не даём браузеру уводить каретку в середину:
  // поджимаем прокрутку ровно настолько, чтобы строка курсора осталась над
  // плавающей панелью (с запасом в одну строку снизу, если она есть).
  useEffect(() => {
    if (!opened) return undefined;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    let previousHeight = viewport.height;
    let frame = 0;

    const alignCaret = (onlyIfBelow: boolean) => {
      const body = bodyRef.current;
      const scroll = scrollRef.current;
      if (!body || !scroll || document.activeElement !== body) return false;
      const rect = caretLineRect(body);
      if (!rect) return false;
      const content = scroll.closest<HTMLElement>('.recordsEditorScreenContent');
      const toolbar = content?.querySelector<HTMLElement>('.recordsEditorToolbar');
      const toolbarTop =
        toolbar?.getBoundingClientRect().top ?? scroll.getBoundingClientRect().bottom;
      const bodyRect = body.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(body).lineHeight) || 25;
      const below = Math.max(0, bodyRect.bottom - rect.bottom);
      const reserve = Math.min(below, lineHeight);
      const targetBottom = toolbarTop - KEYBOARD_CARET_GAP_PX - reserve;
      const delta = rect.bottom - targetBottom;
      if (onlyIfBelow ? delta <= 0 : Math.abs(delta) <= 1) return false;
      scroll.scrollTop += delta;
      return true;
    };

    const onResize = () => {
      const height = viewport.height;
      const shrank = height < previousHeight - 1;
      previousHeight = height;
      if (!shrank) return;
      const moved = alignCaret(true);
      if (!moved) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        alignCaret(false);
      });
    };

    viewport.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', onResize);
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) {
      initializedRef.current = null;
      // Память о правках не переживает выход из редактора.
      currentRef.current = null;
      undoRef.current = [];
      redoRef.current = [];
      lastActionRef.current = { kind: '', at: 0 };
      return;
    }
    if (!bodyReady) return;
    const key = item?.id || 'new';
    if (initializedRef.current === key) return;
    const body = bodyRef.current;
    if (!body) return;
    initializedRef.current = key;
    revokeUrls(urlsRef.current);
    storeRef.current.clear();
    savedRangeRef.current = null;
    const initialTitle = item?.title || (!item && isBlock ? NOTE_BLOCK_TITLE : '');
    setTitle(initialTitle);
    setDeadline(item?.deadline || '');
    setDeadlineFocused(false);
    fillBody(body, item, storeRef.current);
    loadAttachmentImages(body, storeRef.current, urlsRef.current);
    syncBodyState(body);
    currentRef.current = {
      title: initialTitle,
      deadline: item?.deadline || '',
      ...readBody(body, storeRef.current),
      html: serializeBody(body),
    };
    undoRef.current = [];
    redoRef.current = [];
    lastActionRef.current = { kind: '', at: 0 };
    if (!item) {
      if (isBlock) {
        focusBodyEnd();
      } else {
        const input = titleInputRef.current;
        if (input) {
          input.focus({ preventScroll: true });
          input.setSelectionRange(0, 0);
        }
      }
    }
  }, [opened, item, bodyReady, isBlock, focusBodyEnd]);

  // Правка начинается со снимка текущего состояния — именно к нему вернёт
  // отмена. Снимок берётся до изменения: у поля ввода React ещё хранит прежнее
  // значение, а у тела DOM читается до мутации. Непрерывный набор в одном поле
  // не плодит по снимку на символ, а склеивается в одно действие.
  const beginAction = (kind: ActionKind) => {
    const base = currentRef.current;
    if (!base) return;
    const now = performance.now();
    const last = lastActionRef.current;
    // Форматирование и вложения — отдельные шаги: два нажатия «жирного» подряд
    // должны отменяться по одному.
    const coalesce =
      (kind === 'body' || kind === 'title' || kind === 'deadline') &&
      last.kind === kind &&
      now - last.at < HISTORY_COALESCE_MS;
    lastActionRef.current = { kind, at: now };
    if (coalesce) return;
    const undo = undoRef.current;
    undo.push({
      ...base,
      attachments: base.attachments.map((attachment) => ({ ...attachment })),
    });
    if (undo.length > HISTORY_LIMIT) undo.shift();
    redoRef.current = [];
    setCanUndo(true);
    setCanRedo(false);
  };

  const restoreSnapshot = (snapshot: Snapshot) => {
    const body = bodyRef.current;
    if (!body) return;
    setTitle(snapshot.title);
    setDeadline(snapshot.deadline);
    renderBody(body, snapshot, storeRef.current);
    syncBodyState(body);
    currentRef.current = {
      title: snapshot.title,
      deadline: snapshot.deadline,
      text: snapshot.text,
      attachments: snapshot.attachments.map((attachment) => ({ ...attachment })),
      html: serializeBody(body),
    };
  };

  const handleUndo = () => {
    const undo = undoRef.current;
    if (!undo.length) return;
    const previous = undo.pop();
    if (!previous) return;
    if (currentRef.current) redoRef.current.push(currentRef.current);
    lastActionRef.current = { kind: '', at: 0 };
    restoreSnapshot(previous);
    setCanUndo(undo.length > 0);
    setCanRedo(true);
  };

  const handleRedo = () => {
    const redo = redoRef.current;
    if (!redo.length) return;
    const next = redo.pop();
    if (!next) return;
    if (currentRef.current) {
      undoRef.current.push(currentRef.current);
      if (undoRef.current.length > HISTORY_LIMIT) undoRef.current.shift();
    }
    lastActionRef.current = { kind: '', at: 0 };
    restoreSnapshot(next);
    setCanUndo(true);
    setCanRedo(redo.length > 0);
  };

  // Открытие идёт тремя последовательными фазами, каждая заканчивается до
  // начала следующей: копия заголовка выходит наверх без движения, затем список
  // тает и обнажает страницу редактора, и только потом копия летит к заголовку
  // редактора, а вместе с ней проявляется контент.
  useLayoutEffect(() => {
    if (!opened) {
      openedKeyRef.current = null;
      return undefined;
    }
    const key = item?.id || 'new';
    if (openedKeyRef.current === key) return undefined;
    openedKeyRef.current = key;
    if (prefersReducedMotion()) return undefined;

    const content = findEditorContent(bodyRef.current);
    const titleElement = titleInputRef.current;
    if (!content) return undefined;

    // Цель меряем до анимации заголовка: у него ещё нет transform, и top — это
    // его финальное место на странице.
    const titleTarget = elementRect(titleElement);
    const transition = createTransition();
    const { animate } = transition;

    // Фаза 1: подмена заголовка без движения. Настоящий заголовок и копия
    // синхронно меняют прозрачность за короткий шаг — в кадре всегда ровно один
    // текст, а движение начинается только после подмены.
    const cardTitle = cardTitleElement(item?.id, origin?.text || item?.title || '');
    const cardTitleFade = animate(cardTitle, [{ opacity: 1 }, { opacity: 0 }], {
      duration: SWAP_MS,
      easing: 'linear',
    });

    // Фаза 2: содержимое списка тает, а его подложка перекрашивается в цвет
    // страницы редактора. Подложка остаётся непрозрачной — иначе в середине
    // перехода сквозь два полупрозрачных слоя проступало бы расписание под
    // экраном дисциплины. Фаза стартует после подмены заголовков.
    const listPaper = findListPaper();
    const surfaceBg = getComputedStyle(content).backgroundColor;
    const listBg = listPaper ? getComputedStyle(listPaper).backgroundColor : surfaceBg;
    if (listPaper) {
      animate(listPaper, [{ backgroundColor: listBg }, { backgroundColor: surfaceBg }], {
        duration: LIST_FADE_MS,
        delay: SWAP_MS,
        easing: FADE_EASING,
      });
      animate(listPaper.querySelector('.recordsScreenHeader'), [{ opacity: 1 }, { opacity: 0 }], {
        duration: LIST_FADE_MS,
        delay: SWAP_MS,
        easing: FADE_EASING,
      });
      animate(listPaper.querySelector('.recordsScreenBody'), [{ opacity: 1 }, { opacity: 0 }], {
        duration: LIST_FADE_MS,
        delay: SWAP_MS,
        easing: FADE_EASING,
      });
    }
    animate(content, [{ opacity: 0 }, { opacity: 1 }], {
      duration: LIST_FADE_MS,
      delay: SWAP_MS,
      easing: FADE_EASING,
    });

    // Фаза 3: копия летит и растёт к заголовку редактора, контент появляется с
    // небольшой задержкой — взгляд успевает поймать копию раньше остального.
    const flyStart = SWAP_MS + LIST_FADE_MS;
    const flyEnd = flyStart + MOVE_MS;
    if (origin && titleTarget && titleElement) {
      const clone = transition.flyTitle(origin, origin.text || item?.title || '', origin);
      const titleStyle = getComputedStyle(titleElement);
      const titleFontSize = parseFloat(titleStyle.fontSize) || 24;
      const fromFontSize = origin.fontSize || titleFontSize;
      transition.flyTo(
        clone,
        origin,
        titleTarget,
        {
          fontSize: fromFontSize,
          lineHeight: parseFloat(origin.lineHeight) || fromFontSize * 1.2,
        },
        {
          fontSize: titleFontSize,
          lineHeight: parseFloat(titleStyle.lineHeight) || titleFontSize * 1.2,
        },
        flyStart,
        { clampHeight: origin.height ? 'natural' : null },
      );
      transition.flyOpacity(clone, flyEnd);
    }
    const titleReveal = animate(titleElement, [{ opacity: 0 }, { opacity: 1 }], {
      duration: SWAP_MS,
      delay: flyEnd,
      easing: 'linear',
    });
    // Копия уже стоит на месте заголовка, а страница редактора перекрывает
    // список — можно вернуть заголовку карточки его прозрачность.
    titleReveal?.finished.then(() => cardTitleFade?.cancel()).catch(() => {});

    // Контент только проявляется, без сдвигов: страница под заголовком пустая,
    // и любое движение отвлекало бы от летящей копии.
    const contentDelay = flyStart + CONTENT_LAG_MS;
    const parts = editorParts(content, bodyRef.current);
    const fadeIn = (element: Element | null, duration: number, extraDelay = 0) =>
      animate(element, [{ opacity: 0 }, { opacity: 1 }], {
        duration,
        delay: contentDelay + extraDelay,
        easing: FADE_EASING,
      });
    fadeIn(parts.header, 160);
    // Дедлайн проявляется, когда копия заголовка уже села на место: иначе она
    // пролетает поверх него и строки на миг накладываются.
    fadeIn(parts.deadline, 200, flyEnd - contentDelay + 20);
    fadeIn(parts.body, 180, 40);
    fadeIn(parts.toolbar, 200, 20);

    return transition.finish;
  }, [opened, item, origin, isBlock]);

  // Отдельной кнопки сохранения нет: запись уходит при любом выходе из
  // редактора — по стрелке, Esc и системному «назад». Пустое новое задание не
  // сохраняем, иначе в списке появлялись бы карточки без текста.
  const saveNote = useCallback(() => {
    if (savedRef.current) return;
    const body = bodyRef.current;
    if (!body) return;
    savedRef.current = true;
    const { text, attachments } = readBody(body, storeRef.current);
    const html = serializeBody(body);
    const trimmedTitle = title.trim();
    const kept = new Set(attachments.map((attachment) => attachment.id));
    const removedFileIds = attachmentsOf(item)
      .map((attachment) => attachment.id)
      .filter((id) => !kept.has(id));
    const newFiles = attachments
      .map((attachment): RecordFile | null => {
        const record = storeRef.current.get(attachment.id);
        return record?.isNew && record.blob ? { ...attachment, blob: record.blob } : null;
      })
      .filter((file): file is RecordFile => file !== null);
    if (isBlock) {
      const hasChecks = Boolean(body.querySelector(`.${CHECK_CLASS}`));
      if (!text && !attachments.length && !hasChecks) {
        // Очищенную существующую заметку тоже сохраняем — она должна исчезнуть,
        // а не остаться прежним текстом после закрытия редактора.
        if (item) {
          onSave(
            { kind: ITEM_KIND_NOTE, title: '', text: '', deadline: '', attachments: [], html: '' },
            newFiles,
            removedFileIds,
          );
        }
        return;
      }
      onSave(
        { kind: ITEM_KIND_NOTE, title: trimmedTitle, text, deadline: '', attachments, html },
        newFiles,
        removedFileIds,
      );
      return;
    }
    if (!trimmedTitle && !text) return;
    onSave(
      { kind, title: trimmedTitle, text, deadline, attachments, html },
      newFiles,
      removedFileIds,
    );
  }, [deadline, item, isBlock, kind, onSave, title]);

  // Делимся тем, что сейчас на экране, включая ещё не сохранённые правки:
  // иначе отправленный файл отличался бы от того, что видит пользователь.
  const shareCurrent = useCallback(() => {
    const body = bodyRef.current;
    if (!body || !onShare) return;
    const { text, attachments } = readBody(body, storeRef.current);
    const trimmedTitle = title.trim();
    if (!trimmedTitle && !text) return;
    const newFiles = attachments
      .map((attachment): RecordFile | null => {
        const record = storeRef.current.get(attachment.id);
        return record?.isNew && record.blob ? { ...attachment, blob: record.blob } : null;
      })
      .filter((file): file is RecordFile => file !== null);
    onShare(
      { kind, title: trimmedTitle, text, deadline, attachments, html: serializeBody(body) },
      newFiles,
    );
  }, [deadline, kind, onShare, title]);

  // Закрытие идёт в обратном порядке шаг за шагом: сначала гаснет контент
  // страницы, затем копия заголовка летит к карточке, после этого проявляется
  // список, и в конце заголовки меняются местами. useBackScreen ждёт этот
  // promise, поэтому слой не пропадёт раньше времени (работает и при системном
  // «назад»).
  const playClose = useCallback(async (): Promise<void> => {
    // Сначала снимаем фокус с активного поля: клавиатура и каретка должны
    // исчезнуть до старта анимации, иначе кадры считаются по старой высоте.
    const activeElement = document.activeElement;
    const activeContent = findEditorContent(bodyRef.current);
    if (activeElement instanceof HTMLElement && activeContent?.contains(activeElement)) {
      activeElement.blur();
    }
    // Для новой записи запоминаем заголовки уже существующих карточек: после
    // сохранения новая карточка находится только среди появившихся, а не по
    // совпадению текста с чужой (например, обе называются «Заметка»).
    const previousCardTitles = item ? undefined : existingCardTitles();
    // Любой выход — это сохранение: отдельной галочки в шапке больше нет.
    saveNote();
    if (prefersReducedMotion()) {
      setThemeColorSurface('page');
      return undefined;
    }
    // Даём кадр на blur и отрисовку новой карточки: без этого копия заголовка
    // летела бы в пустоту или мерила ещё не обновлённую раскладку.
    await nextFrame();
    const content = findEditorContent(bodyRef.current);
    const titleElement = titleInputRef.current;
    if (!content) {
      setThemeColorSurface('page');
      return undefined;
    }

    const titleRect = titleElement?.getBoundingClientRect();
    const text = titleElement?.value.trim() || origin?.text || '';
    const titleStyle = titleElement ? getComputedStyle(titleElement) : null;
    const cardTitle = cardTitleElement(item?.id, text, previousCardTitles);
    const transition = createTransition();
    const { animate } = transition;

    if (!cardTitle) {
      // Возвращаться некуда (например, пустую новую заметку не сохранили):
      // просто гасим содержимое редактора и проявляем список, без полёта и
      // подмены заголовка.
      const { listPaper, listHeader, listBody, restore } = stackListAboveEditor(content);
      const parts = editorParts(content, bodyRef.current);
      const editorBody = content.querySelector('.recordsScreenBody');
      animate(parts.header, [{ opacity: 1 }, { opacity: 0 }], {
        duration: CONTENT_FADE_MS,
        easing: FADE_EASING,
      });
      animate(editorBody, [{ opacity: 1 }, { opacity: 0 }], {
        duration: CONTENT_FADE_MS,
        easing: FADE_EASING,
      });
      animate(listPaper, [{ opacity: 0 }, { opacity: 1 }], {
        duration: LIST_FADE_MS,
        delay: CONTENT_FADE_MS,
        easing: FADE_EASING,
      });
      const totalCloseMs = CONTENT_FADE_MS + LIST_FADE_MS;
      let barSwitched = false;
      const switchBarColor = () => {
        if (barSwitched) return;
        barSwitched = true;
        setThemeColorSurface('page');
      };
      const barTimer = window.setTimeout(switchBarColor, Math.round((totalCloseMs * 2) / 3));
      return transition.settled().then(() => {
        window.clearTimeout(barTimer);
        switchBarColor();
        content.style.visibility = 'hidden';
        if (listPaper) listPaper.style.opacity = '';
        for (const element of [listPaper, listHeader, listBody]) {
          element?.getAnimations().forEach((animation) => animation.cancel());
        }
        transition.finish();
        requestAnimationFrame(() => requestAnimationFrame(restore));
      });
    }

    const target = elementRect(cardTitle) || origin;

    // Фаза 1: заголовок редактора меняется местами с копией без движения —
    // обе прозрачности идут навстречу коротким шагом. Затем контент страницы
    // гаснет, остаются фон редактора и копия заголовка, и только после этого
    // копия начинает путь к карточке.
    let clone: HTMLElement | null = null;
    if (titleRect && titleStyle && text) {
      clone = transition.flyTitle(titleRect, text, {
        fontSize: parseFloat(titleStyle.fontSize) || 24,
        fontWeight: titleStyle.fontWeight || '700',
        lineHeight: titleStyle.lineHeight,
      });
      animate(titleElement, [{ opacity: 1 }, { opacity: 0 }], {
        duration: SWAP_MS,
        easing: 'linear',
      });
    } else if (titleElement) {
      titleElement.style.visibility = 'hidden';
    }

    const parts = editorParts(content, bodyRef.current);
    for (const element of Object.values(parts)) {
      animate(element, [{ opacity: 1 }, { opacity: 0 }], {
        duration: CONTENT_FADE_MS,
        delay: SWAP_MS,
        easing: FADE_EASING,
      });
    }

    // Копия трогается с места только после того, как контент погас: сначала
    // страница пустеет, и лишь затем заголовок отправляется в карточку.
    const flyStart = SWAP_MS + CONTENT_FADE_MS;
    const flyEnd = flyStart + MOVE_MS;
    if (clone && titleRect && titleStyle) {
      // Без цели (карточки нет в списке) копия уходит чуть вниз, как бы в список.
      const to = target || {
        left: titleRect.left,
        top: titleRect.top + 60,
        width: titleRect.width,
        height: titleRect.height,
      };
      const cardStyle = cardTitle ? getComputedStyle(cardTitle) : null;
      const cardFontSize = cardStyle ? parseFloat(cardStyle.fontSize) : 0;
      const titleFontSize = parseFloat(titleStyle.fontSize) || 24;
      const targetFontSize = cardFontSize || origin?.fontSize || titleFontSize;
      // Высоту подрезаем, только если летит сам заголовок: у пустого заголовка
      // копия показывает текст карточки и не должна обрезаться одной строкой.
      transition.flyTo(
        clone,
        titleRect,
        to,
        {
          fontSize: titleFontSize,
          lineHeight: parseFloat(titleStyle.lineHeight) || titleFontSize * 1.2,
        },
        {
          fontSize: targetFontSize,
          lineHeight:
            (cardStyle && parseFloat(cardStyle.lineHeight)) ||
            parseFloat(origin?.lineHeight ?? '') ||
            targetFontSize * 1.2,
        },
        flyStart,
        { clampHeight: titleElement?.value.trim() ? 'box' : null },
      );
    }

    // Фаза 2: список появляется уже после того, как копия встала на своё место.
    const { listPaper, listHeader, listBody, restore } = stackListAboveEditor(content);
    animate(listPaper, [{ opacity: 0 }, { opacity: 1 }], {
      duration: LIST_FADE_MS,
      delay: flyEnd,
      easing: FADE_EASING,
    });

    // Фаза 3: список на месте, и заголовки снова меняются местами — копия тает,
    // настоящий заголовок карточки проявляется.
    const swapAt = flyEnd + LIST_FADE_MS;
    if (clone) transition.flyOpacity(clone, swapAt);
    if (cardTitle) {
      // Заголовок карточки спрятан с первого кадра и проявляется только после
      // того, как список появился: в кадре всегда один текст.
      const total = swapAt + SWAP_MS;
      animate(
        cardTitle,
        [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: swapAt / total },
          { opacity: 1, offset: 1 },
        ],
        { duration: total, easing: 'linear' },
      );
    }

    // Системная панель не перекрывается анимацией страницы, поэтому меняем её
    // цвет, когда большая часть перехода уже прошла, но переход ещё не оборван.
    const totalCloseMs = swapAt + SWAP_MS;
    let barSwitched = false;
    const switchBarColor = () => {
      if (barSwitched) return;
      barSwitched = true;
      setThemeColorSurface('page');
    };
    const barTimer = window.setTimeout(switchBarColor, Math.round((totalCloseMs * 2) / 3));

    return transition.settled().then(() => {
      window.clearTimeout(barTimer);
      switchBarColor();
      if (titleElement) titleElement.style.visibility = '';
      // Отмена анимаций возвращает контенту полную непрозрачность, а модалка
      // редактора снимается следующим кадром — без этой маски успевал мелькнуть
      // кадр с самим редактором поверх уже проявленного списка.
      content.style.visibility = 'hidden';
      // Inline-ноль снимаем до отмены анимации появления списка: иначе после
      // отмены список стал бы прозрачным и на кадр проступило бы расписание.
      if (listPaper) listPaper.style.opacity = '';
      for (const element of [cardTitle, listPaper, listHeader, listBody]) {
        element?.getAnimations().forEach((animation) => animation.cancel());
      }
      transition.finish();
      // Слой списка опускаем только после того, как редактор точно снят.
      requestAnimationFrame(() => requestAnimationFrame(restore));
    });
  }, [item, origin, saveNote]);

  useEffect(() => {
    if (!exitRef) return undefined;
    exitRef.current = playClose;
    return () => {
      if (exitRef.current === playClose) exitRef.current = null;
    };
  }, [exitRef, playClose]);

  useEffect(
    () => () => {
      document.querySelectorAll('.recordsEditorFlyTitle').forEach((node) => node.remove());
    },
    [],
  );

  // Позиция курсора запоминается на каждое изменение выделения: нажатие на
  // кнопку «Фото»/«Файл» уводит фокус из тела, но вставка должна попасть туда,
  // где пользователь печатал.
  useEffect(() => {
    if (!opened) return undefined;
    const remember = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (bodyRef.current?.contains(range.startContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, [opened]);

  useEffect(
    () => () => {
      revokeUrls(urlsRef.current);
    },
    [],
  );

  // После любой правки тела обновляем и видимость плейсхолдера, и снимок
  // текущего состояния — следующий beginAction возьмёт уже его.
  const refreshBody = () => {
    const body = bodyRef.current;
    if (!body) return;
    syncBodyState(body);
    const { text, attachments } = readBody(body, storeRef.current);
    // html снимается после каждой правки: снимок истории должен уметь вернуть
    // и разметку, а не только плоский текст.
    currentRef.current = { title, deadline, text, attachments, html: serializeBody(body) };
    const range = currentRange();
    const next = range ? formatsAt(body, range) : EMPTY_FORMATS;
    setFormats((prev) => (sameFormats(prev, next) ? prev : next));
  };

  // Живое выделение внутри тела запоминаем, чтобы кнопка форматирования в
  // панели работала и после того, как тап по ней увёл фокус. Заодно обновляем
  // подсветку кнопок: пользователь должен видеть, что выделенное уже жирное.
  useEffect(() => {
    if (!bodyReady) return undefined;
    const body = bodyRef.current;
    if (!body) return undefined;
    const track = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount) {
        setFormats(EMPTY_FORMATS);
        return;
      }
      const range = selection.getRangeAt(0);
      if (!body.contains(range.startContainer)) {
        setFormats(EMPTY_FORMATS);
        return;
      }
      savedRangeRef.current = range.cloneRange();
      const next = formatsAt(body, range);
      setFormats((prev) => (sameFormats(prev, next) ? prev : next));
    };
    document.addEventListener('selectionchange', track);
    return () => document.removeEventListener('selectionchange', track);
  }, [bodyReady]);

  const currentRange = (): Range | null => {
    const body = bodyRef.current;
    if (!body) return null;
    const saved = savedRangeRef.current;
    const savedOk = saved ? body.contains(saved.startContainer) : false;
    const selection = window.getSelection();
    if (selection?.rangeCount) {
      const live = selection.getRangeAt(0);
      if (body.contains(live.startContainer)) {
        // Тап по панели на телефоне может свернуть выделение внутри тела ещё до
        // клика. В таком случае для форматирования берём последнее выделение.
        if (live.collapsed && savedOk && saved && !saved.collapsed) return saved;
        return live;
      }
    }
    return savedOk && saved ? saved : null;
  };

  const selectRange = (range: Range) => {
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const applyInlineFormat = (command: string) => {
    const body = bodyRef.current;
    if (!body) return;
    const range = currentRange();
    if (!range) return;
    body.focus({ preventScroll: true });
    selectRange(range);
    // onInput от execCommand сам положит снимок в историю.
    document.execCommand(command);
    refreshBody();
  };

  // Заголовок — строка целиком: первая кнопка нажатия оборачивает её в span,
  // повторная — снимает обёртку. Строку определяем по <br>, на которые
  // разбиваются переносы при загрузке.
  const toggleHeading = () => {
    const body = bodyRef.current;
    if (!body) return;
    const range = currentRange();
    if (!range) return;
    beginAction('format');
    const heading = closestInBody(range.startContainer, `.${HEADING_CLASS}`, body);
    if (heading) {
      heading.replaceWith(...heading.childNodes);
      refreshBody();
      return;
    }
    const line = lineNodes(body, range.startContainer);
    const span = document.createElement('span');
    span.className = HEADING_CLASS;
    if (!line) {
      span.appendChild(document.createTextNode(CARET_PAD));
      range.insertNode(span);
    } else {
      const lineRange = document.createRange();
      lineRange.setStartBefore(line.first);
      lineRange.setEndAfter(line.last);
      span.appendChild(lineRange.extractContents());
      if (!span.textContent && !span.querySelector('[data-attachment-id]')) {
        span.appendChild(document.createTextNode(CARET_PAD));
      }
      lineRange.insertNode(span);
    }
    const caret = document.createRange();
    caret.selectNodeContents(span);
    caret.collapse(false);
    selectRange(caret);
    savedRangeRef.current = caret.cloneRange();
    body.focus({ preventScroll: true });
    refreshBody();
  };

  // Чеклист — чекбокс в начале текущей строки. Повторное нажатие убирает его;
  // отметка ставится тапом по самому чекбоксу.
  const toggleChecklist = () => {
    const body = bodyRef.current;
    if (!body) return;
    const range = currentRange();
    if (!range) return;
    beginAction('format');
    const line = lineNodes(body, range.startContainer);
    let existing: HTMLElement | null = null;
    if (line) {
      let node: ChildNode | null = line.first;
      while (node && node !== line.last.nextSibling) {
        const element = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
        if (element) {
          if (element.classList.contains(CHECK_CLASS)) {
            existing = element;
            break;
          }
          // Строка-заголовок прячет чекбокс внутри своей обёртки.
          const nested = element.querySelector<HTMLElement>(`.${CHECK_CLASS}`);
          if (nested) {
            existing = nested;
            break;
          }
          if (element.nodeName !== 'BR') break;
        } else if (node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? '').trim()) {
          break;
        }
        node = node.nextSibling;
      }
    }
    if (existing) {
      const after = existing.nextSibling;
      existing.remove();
      const afterText = after?.nodeType === Node.TEXT_NODE ? after.nodeValue : null;
      if (after && afterText?.startsWith(' ')) {
        if (afterText.length > 1) after.nodeValue = afterText.slice(1);
        else after.remove();
      }
      refreshBody();
      return;
    }
    const check = checkElement(false);
    const space = document.createTextNode(' ');
    const at = document.createRange();
    if (line) at.setStartBefore(line.first);
    else at.setStart(range.startContainer, range.startOffset);
    at.collapse(true);
    at.insertNode(space);
    at.insertNode(check);
    const caret = document.createRange();
    caret.setStart(space, 1);
    caret.collapse(true);
    selectRange(caret);
    savedRangeRef.current = caret.cloneRange();
    body.focus({ preventScroll: true });
    refreshBody();
  };

  const stopDrag = () => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.timer) clearTimeout(drag.timer);
    drag.clone?.remove();
    drag.line?.remove();
    drag.chip?.classList.remove('recordsEditorChipGhost');
    bodyRef.current?.classList.remove('recordsEditorDragging');
    dragRef.current = null;
  };

  const moveDrag = (drag: DragState, x: number, y: number) => {
    drag.lastX = x;
    drag.lastY = y;
    if (drag.clone) {
      drag.clone.style.left = `${x - drag.offsetX}px`;
      drag.clone.style.top = `${y - drag.offsetY}px`;
    }
    const body = bodyRef.current;
    if (!body) return;
    // Копия висит ровно под пальцем; прячем её на время поиска точки вставки,
    // чтобы caretRangeFromPoint не попал в неё вместо текста.
    if (drag.clone) drag.clone.style.visibility = 'hidden';
    const range = dropRangeAt(body, x, y);
    if (drag.clone) drag.clone.style.visibility = '';
    drag.range = range;
    const line = drag.line;
    if (!line) return;
    if (!range) {
      line.style.display = 'none';
      return;
    }
    const { rect, side } = rangeLine(range, body);
    const bodyRect = body.getBoundingClientRect();
    line.style.display = 'block';
    line.style.left = `${bodyRect.left}px`;
    line.style.top = `${(side === 'after' ? rect.bottom : rect.top) - 1}px`;
    line.style.width = `${bodyRect.width}px`;
  };

  const beginDrag = (drag: DragState, x: number, y: number) => {
    const body = bodyRef.current;
    const chip = drag.chip;
    if (!body || !chip) return;
    if (drag.timer) clearTimeout(drag.timer);
    drag.timer = null;
    const rect = chip.getBoundingClientRect();
    drag.started = true;
    drag.offsetX = rect.width / 2;
    drag.offsetY = rect.height / 2;
    const clone = chip.cloneNode(true) as HTMLElement;
    clone.classList.add('recordsEditorChipClone');
    clone.setAttribute('aria-hidden', 'true');
    for (const button of clone.querySelectorAll('[data-attachment-remove]')) button.remove();
    clone.style.width = `${rect.width}px`;
    clone.style.height = `${rect.height}px`;
    document.body.appendChild(clone);
    drag.clone = clone;
    chip.classList.add('recordsEditorChipGhost');
    const line = document.createElement('div');
    line.className = 'recordsEditorDropLine';
    document.body.appendChild(line);
    drag.line = line;
    body.classList.add('recordsEditorDragging');
    try {
      body.setPointerCapture(drag.pointerId);
    } catch {
      // Без захвата перенос просто закончится, когда палец покинет тело.
    }
    moveDrag(drag, x, y);
  };

  const finishDrag = (drag: DragState, x: number, y: number) => {
    const body = bodyRef.current;
    const chip = drag.chip;
    moveDrag(drag, x, y);
    const range = drag.range;
    stopDrag();
    if (!body || !chip || !range) return;
    beginAction('attachment');
    range.deleteContents();
    range.insertNode(chip);
    body.focus({ preventScroll: true });
    const caret = document.createRange();
    caret.setStartAfter(chip);
    caret.collapse(true);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(caret);
    }
    savedRangeRef.current = caret.cloneRange();
    refreshBody();
  };

  const handleBodyPointerDown = (event: EditorPointerEvent) => {
    const target = event.target as Element | null;
    const chip = target?.closest<HTMLElement>('[data-attachment-id]');
    if (!chip || !bodyRef.current?.contains(chip)) return;
    // Крестик удаления — обычная кнопка, а не ручка переноса.
    if (target?.closest('[data-attachment-remove]')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    stopDrag();
    const drag: DragState = {
      chip,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      started: false,
      timer: null,
      clone: null,
      line: null,
      range: null,
      offsetX: 0,
      offsetY: 0,
    };
    dragRef.current = drag;
    if (event.pointerType === 'mouse') {
      // Иначе браузер начнёт выделять текст прямо из чипа.
      event.preventDefault();
      return;
    }
    drag.timer = setTimeout(() => {
      drag.timer = null;
      if (dragRef.current === drag && !drag.started) {
        beginDrag(drag, drag.lastX, drag.lastY);
      }
    }, DRAG_HOLD_MS);
  };

  const handleBodyPointerMove = (event: EditorPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.started) {
      const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (moved <= DRAG_MOVE_PX) return;
      if (drag.timer || event.pointerType !== 'mouse') {
        // Палец пошёл раньше, чем сработало удержание: это прокрутка.
        if (drag.timer) clearTimeout(drag.timer);
        dragRef.current = null;
        return;
      }
      beginDrag(drag, event.clientX, event.clientY);
      return;
    }
    event.preventDefault();
    moveDrag(drag, event.clientX, event.clientY);
  };

  // Фото задания в порядке чипов в теле — просмотрщик листает их стрелками.
  const photosInBody = () => {
    const body = bodyRef.current;
    const store = storeRef.current;
    if (!body) return [];
    const photos: (Attachment & { previewUrl?: string })[] = [];
    for (const chip of body.querySelectorAll<HTMLElement>('[data-attachment-id]')) {
      const record = chip.dataset.attachmentId ? store.get(chip.dataset.attachmentId) : undefined;
      if (!record || !isImageAttachment(record.metadata)) continue;
      photos.push({ ...record.metadata, previewUrl: record.url || undefined });
    }
    return photos;
  };

  // Тап/клик по фото (без переноса) открывает его на весь экран. Пока задание не
  // сохранено, blob живёт только в памяти — отдаём уже созданный object URL.
  const openChipPhoto = (chip: HTMLElement | null) => {
    if (!onOpenImage || !chip) return;
    const record = chip.dataset.attachmentId
      ? storeRef.current.get(chip.dataset.attachmentId)
      : undefined;
    if (!record || !isImageAttachment(record.metadata)) return;
    const photos = photosInBody();
    if (!photos.length) return;
    onOpenImage({ ...record.metadata, previewUrl: record.url || undefined }, photos);
  };

  const handleBodyPointerUp = (event: EditorPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.timer) clearTimeout(drag.timer);
    if (!drag.started) {
      dragRef.current = null;
      openChipPhoto(drag.chip);
      return;
    }
    event.preventDefault();
    finishDrag(drag, event.clientX, event.clientY);
  };

  const handleBodyPointerCancel = (event: EditorPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    stopDrag();
  };

  // React навешивает touchmove пассивно, поэтому preventDefault там не сработает.
  // Свой непассивный слушатель гасит прокрутку только после начала переноса:
  // до удержания тело должно скроллиться как обычно.
  useEffect(() => {
    if (!bodyReady) return undefined;
    const body = bodyRef.current;
    if (!body) return undefined;
    const handleTouchMove = (event: TouchEvent) => {
      if (dragRef.current?.started) event.preventDefault();
    };
    body.addEventListener('touchmove', handleTouchMove, { passive: false });
    return () => body.removeEventListener('touchmove', handleTouchMove);
  }, [bodyReady]);

  // React не транслирует нативный beforeinput (его onBeforeInput собирается из
  // других событий и про удаление не сообщает), поэтому слушаем событие сами:
  // так удаление вложения можно отменить до того, как оно произойдёт.
  const handleBeforeInput = (event: InputEvent) => {
    const body = bodyRef.current;
    const type = event.inputType;
    if (!body || !type?.startsWith('delete')) return;
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.startContainer)) return;
    const direction: Direction = type.includes('Forward') ? 'forward' : 'backward';
    const target = deletionTarget(body, range, direction);
    if (!target) return;
    event.preventDefault();
    if (target.kind !== 'break') return;
    const breakNode = target.node;
    const parent = breakNode.parentNode;
    if (!parent) return;
    beginAction('body');
    const index = Array.prototype.indexOf.call(parent.childNodes, breakNode);
    parent.removeChild(breakNode);
    const caret = document.createRange();
    caret.setStart(parent, Math.min(index, parent.childNodes.length));
    caret.collapse(true);
    selectRange(caret);
    savedRangeRef.current = caret.cloneRange();
    body.focus({ preventScroll: true });
    refreshBody();
  };
  const beforeInputRef = useRef(handleBeforeInput);
  useEffect(() => {
    beforeInputRef.current = handleBeforeInput;
  });
  useEffect(() => {
    if (!bodyReady) return undefined;
    const body = bodyRef.current;
    if (!body) return undefined;
    const listener = (event: InputEvent) => beforeInputRef.current(event);
    body.addEventListener('beforeinput', listener);
    return () => body.removeEventListener('beforeinput', listener);
  }, [bodyReady]);

  useEffect(
    () => () => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.timer) clearTimeout(drag.timer);
      drag.clone?.remove();
      drag.line?.remove();
      drag.chip?.classList.remove('recordsEditorChipGhost');
      bodyRef.current?.classList.remove('recordsEditorDragging');
      dragRef.current = null;
    },
    [],
  );

  const insertNodes = (nodes: Node[], { blockStart = false }: { blockStart?: boolean } = {}) => {
    const body = bodyRef.current;
    if (!body) return;
    const selection = window.getSelection();
    // Живое выделение актуальнее запомненного, когда фокус ещё в теле (Enter,
    // вставка из буфера); после клика по кнопке «Фото»/«Файл» оно уже снаружи.
    // Снимаем его до focus(): focus мог бы переставить курсор в начало тела.
    let range: Range | null = null;
    if (selection?.rangeCount) {
      const current = selection.getRangeAt(0);
      if (body.contains(current.startContainer)) range = current;
    }
    if (!range) range = savedRangeRef.current;
    if (range && !body.contains(range.startContainer)) range = null;
    body.focus({ preventScroll: true });
    // Вставка внутри чипа разорвала бы его; в таком случае дописываем в конец.
    const anchor = range?.startContainer;
    const anchorElement =
      anchor?.nodeType === Node.ELEMENT_NODE ? (anchor as Element) : anchor?.parentElement;
    if (anchorElement?.closest('[data-attachment-id]')) range = null;
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(body);
      range.collapse(false);
    }
    if (blockStart && lineHasContentBefore(body, range)) {
      nodes = [document.createElement('br'), ...nodes];
    }
    range.deleteContents();
    const fragment = document.createDocumentFragment();
    const last = nodes[nodes.length - 1];
    for (const node of nodes) fragment.appendChild(node);
    range.insertNode(fragment);
    if (last) {
      // Курсор внутри текстового узла стабильнее, чем «после узла»: Chrome может
      // нормализовать его обратно за <br>, и следующий символ окажется выше.
      if (last.nodeType === Node.TEXT_NODE) {
        range.setStart(last, (last.nodeValue ?? '').length);
      } else {
        range.setStartAfter(last);
      }
      range.collapse(true);
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      savedRangeRef.current = range.cloneRange();
    }
    refreshBody();
  };

  // Текстовый узел с «\n» браузер схлопывает и при наборе возвращает курсор
  // перед ним, поэтому строки разделяем настоящими <br>.
  const makeTextNodes = (value: string) => {
    const nodes: Node[] = [];
    value.split('\n').forEach((line, index) => {
      if (index > 0) nodes.push(document.createElement('br'));
      if (line) nodes.push(document.createTextNode(line));
    });
    return nodes;
  };

  const insertText = (value: string) => {
    const nodes = makeTextNodes(value);
    if (nodes.length) insertNodes(nodes);
  };

  const insertFiles = (files: File[]) => {
    if (!files.length) return;
    beginAction('attachment');
    const nodes: Node[] = [];
    for (const file of files) {
      const metadata: Attachment = {
        id: makeId(),
        name: file.name,
        type: file.type || '',
        size: file.size || 0,
      };
      const record: AttachmentRecord = { metadata, blob: file, isNew: true, url: null };
      if (isImageAttachment(metadata)) {
        record.url = URL.createObjectURL(file);
        urlsRef.current.add(record.url);
      }
      storeRef.current.set(metadata.id, record);
      nodes.push(createAttachmentElement(record), document.createTextNode(CARET_PAD));
    }
    insertNodes(nodes, { blockStart: isImageAttachment({ type: files[0].type }) });
  };

  const handleFilesPicked = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (picked.length) insertFiles(picked);
  };

  const pickFiles = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = '';
    input.click();
  };

  const handleTitleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.currentTarget.value;
    beginAction('title');
    setTitle(value);
    if (currentRef.current) currentRef.current = { ...currentRef.current, title: value };
  };

  // Enter в заголовке не создаёт новую строку: карточка показывает заголовок
  // одним абзацем, а перенос на экране и так даёт сам textarea. Вместо переноса
  // курсор переходит в тело записи.
  const handleTitleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    focusBodyEnd();
  };

  const handleScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const content = event.currentTarget.closest<HTMLElement>('.recordsEditorScreenContent');
    if (!content) return;
    const scrollTop = event.currentTarget.scrollTop;
    const progress = Math.min(scrollTop / 24, 1);
    content.style.setProperty('--records-scroll-progress', String(progress));
    content.classList.toggle('recordsScrolled', scrollTop > 0);
    setScrolled(scrollTop > 0);
  }, []);

  const handleDeadlineChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    beginAction('deadline');
    setDeadline(value);
    if (currentRef.current) currentRef.current = { ...currentRef.current, deadline: value };
  };

  const handleBodyInput = () => {
    beginAction('body');
    refreshBody();
  };

  const handleBodyKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    beginAction('body');
    // Enter внутри заголовка даёт обычную строку: перенос ставим за пределами
    // span, иначе следующая строка тоже окажется крупной.
    const body = bodyRef.current;
    const heading =
      body && closestInBody(currentRange()?.startContainer, `.${HEADING_CLASS}`, body);
    if (heading) {
      const after = document.createRange();
      after.setStartAfter(heading);
      after.collapse(true);
      selectRange(after);
    }
    // Невидимый символ после <br> — точка опоры для курсора на новой строке.
    insertNodes([document.createElement('br'), document.createTextNode(CARET_PAD)]);
  };

  const handleBodyPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData?.getData('text/plain') || '';
    if (pasted) {
      beginAction('body');
      insertText(pasted);
    }
  };

  // Долгое нажатие на фото на телефоне иначе открыло бы системное меню
  // «сохранить изображение» прямо во время переноса.
  const handleBodyContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element | null;
    if (target?.closest('[data-attachment-id]')) event.preventDefault();
  };

  const handleBodyClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element | null;
    const check = target?.closest<HTMLElement>(`.${CHECK_CLASS}`);
    if (check && bodyRef.current?.contains(check)) {
      event.preventDefault();
      event.stopPropagation();
      beginAction('format');
      const next = check.dataset.checked !== 'true';
      check.dataset.checked = next ? 'true' : 'false';
      check.setAttribute('aria-checked', String(next));
      refreshBody();
      return;
    }
    const removeButton = target?.closest('[data-attachment-remove]');
    if (!removeButton) return;
    event.preventDefault();
    event.stopPropagation();
    const chip = removeButton.closest('[data-attachment-id]');
    if (!chip) return;
    beginAction('attachment');
    // Запись в store не трогаем: по ней отмена вернёт вложение, а у нового
    // файла там же лежит blob — без него повторное добавление не сохранить.
    chip.remove();
    refreshBody();
  };

  const autoFocus = !item ? (isBlock ? 'body' : 'title') : null;

  return (
    <>
      <Modal
        opened={opened}
        onClose={onClose}
        fullScreen
        withCloseButton={false}
        // Переход рисуем сами (Web Animations API): встроенный slide-left не знает
        // про место карточки и не даёт растворить заголовок в фоне.
        transitionProps={{ duration: 0 }}
        overlayProps={{ backgroundOpacity: 0 }}
        zIndex={isBlock ? 300 : undefined}
        title={
          <Group justify="space-between" wrap="nowrap" w="100%">
            <Group gap="xs" wrap="nowrap">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={36}
                className={scrolled ? 'glassSurface' : undefined}
                onClick={onClose}
                aria-label="Назад"
              >
                <IconArrowLeft size={24} />
              </ActionIcon>
              {isBlock && (
                <Title order={3} className="recordsScreenTitle">
                  Заметка
                </Title>
              )}
            </Group>
            <Group gap={2} wrap="nowrap">
              {isBlock && onDelete && (
                <ActionIcon
                  variant="transparent"
                  color="red"
                  size={36}
                  className={scrolled ? 'recordsHistoryBtn glassSurface' : 'recordsHistoryBtn'}
                  onClick={() => setConfirmDelete(true)}
                  aria-label="Удалить заметку"
                >
                  <IconTrash size={24} />
                </ActionIcon>
              )}
              {!isBlock && (
                <ActionIcon
                  variant="transparent"
                  color="gray"
                  size={36}
                  className={scrolled ? 'recordsHistoryBtn glassSurface' : 'recordsHistoryBtn'}
                  onClick={shareCurrent}
                  aria-label="Поделиться заданием"
                >
                  <IconShare size={24} />
                </ActionIcon>
              )}
              <ActionIcon
                variant="transparent"
                color="gray"
                size={36}
                className={scrolled ? 'recordsHistoryBtn glassSurface' : 'recordsHistoryBtn'}
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="Отменить"
              >
                <IconArrowBackUp size={24} />
              </ActionIcon>
              <ActionIcon
                variant="transparent"
                color="gray"
                size={36}
                className={scrolled ? 'recordsHistoryBtn glassSurface' : 'recordsHistoryBtn'}
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="Повторить"
              >
                <IconArrowForwardUp size={24} />
              </ActionIcon>
            </Group>
          </Group>
        }
        classNames={{
          content: 'recordsScreenContent recordsPinnedContent recordsEditorScreenContent',
          header: 'recordsScreenHeader',
          body: 'recordsScreenBody recordsPinnedBody',
        }}
      >
        <div className="recordsPinnedLayout">
          {/* Mantine фокусит первый элемент модалки. У нового задания это заголовок,
            у новой заметки — тело, а в остальных случаях якорь, чтобы клавиатура
            не всплывала сама и «Enter» не срабатывал на кнопке «Назад». */}
          {!autoFocus && <div className="recordsEditorFocusAnchor" data-autofocus tabIndex={-1} />}
          <div ref={scrollRef} className="recordsPinnedScroll" onScroll={handleScroll}>
            <div className={isBlock ? 'recordsEditor recordsEditorBlock' : 'recordsEditor'}>
              <div className="recordsEditorTitleWrap">
                {/* Невидимая копия текста задаёт высоту строки: textarea сама по
                    себе её не меняет, а ручной замер scrollHeight на телефонах
                    отставал от реального переноса и дедлайн наезжал на заголовок. */}
                <span className="recordsEditorTitleSizer" aria-hidden="true">
                  {title || ' '}
                </span>
                <textarea
                  ref={titleInputRef}
                  className="recordsEditorTitle"
                  placeholder={isBlock ? 'Заметка' : 'Заголовок'}
                  value={title}
                  onChange={handleTitleChange}
                  onKeyDown={handleTitleKeyDown}
                  rows={1}
                  aria-label={isBlock ? 'Название заметки' : 'Заголовок'}
                  data-autofocus={autoFocus === 'title' ? '' : undefined}
                />
              </div>
              {!isBlock && (
                <div
                  className={
                    deadline || deadlineFocused
                      ? 'recordsEditorDeadlineWrap recordsEditorDeadlineActive'
                      : 'recordsEditorDeadlineWrap'
                  }
                >
                  {/* Место под иконку зарезервировано всегда: при появлении календаря
                    строка не дёргается и не смещается. */}
                  <span className="recordsEditorDeadline">
                    <span>
                      {deadline ? `Дедлайн: ${formatDeadlineShort(deadline)}` : 'Дедлайн: дд.мм.гг'}
                    </span>
                    <span className="recordsEditorDeadlineIcon" aria-hidden="true">
                      <IconCalendarEvent size={16} />
                    </span>
                  </span>
                  {/* Прозрачный нативный date-инпут поверх строки: на телефоне сам
                    открывает системный календарь, своего пикера не держим. */}
                  <input
                    type="date"
                    className="recordsEditorDateInput"
                    value={deadline}
                    onChange={handleDeadlineChange}
                    onFocus={() => setDeadlineFocused(true)}
                    onBlur={() => setDeadlineFocused(false)}
                    aria-label="Дедлайн"
                  />
                </div>
              )}
              <div
                ref={attachBody}
                className="recordsEditorBody"
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label={isBlock ? 'Заметка о дисциплине' : 'Текст задания'}
                data-placeholder={isBlock ? 'Заметка о дисциплине…' : 'Текст задания…'}
                onInput={handleBodyInput}
                onKeyDown={handleBodyKeyDown}
                onPaste={handleBodyPaste}
                onPointerDown={handleBodyPointerDown}
                onPointerMove={handleBodyPointerMove}
                onPointerUp={handleBodyPointerUp}
                onPointerCancel={handleBodyPointerCancel}
                onClick={handleBodyClick}
                onContextMenu={handleBodyContextMenu}
                data-autofocus={autoFocus === 'body' ? '' : undefined}
              />
            </div>
          </div>
          {/* Панель плавает над клавиатурой: страница привязана к visualViewport,
            поэтому панель остаётся видимой при вводе. Все кнопки — иконки
            одинакового размера: с подписями шесть кнопок не помещаются по ширине.
            preventDefault на mousedown не даёт кнопке отобрать выделение у тела. */}
          <div className="recordsEditorToolbar glassSurface">
            <button
              type="button"
              className={
                formats.bold
                  ? 'recordsEditorTool recordsEditorToolIcon recordsEditorToolOn'
                  : 'recordsEditorTool recordsEditorToolIcon'
              }
              aria-pressed={formats.bold}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyInlineFormat('bold')}
              aria-label="Жирный"
              title="Жирный"
            >
              <IconBold size={20} />
            </button>
            <button
              type="button"
              className={
                formats.italic
                  ? 'recordsEditorTool recordsEditorToolIcon recordsEditorToolOn'
                  : 'recordsEditorTool recordsEditorToolIcon'
              }
              aria-pressed={formats.italic}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyInlineFormat('italic')}
              aria-label="Курсив"
              title="Курсив"
            >
              <IconItalic size={20} />
            </button>
            <button
              type="button"
              className={
                formats.heading
                  ? 'recordsEditorTool recordsEditorToolIcon recordsEditorToolOn'
                  : 'recordsEditorTool recordsEditorToolIcon'
              }
              aria-pressed={formats.heading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggleHeading}
              aria-label="Заголовок"
              title="Заголовок"
            >
              <IconH1 size={20} />
            </button>
            <button
              type="button"
              className={
                formats.check
                  ? 'recordsEditorTool recordsEditorToolIcon recordsEditorToolOn'
                  : 'recordsEditorTool recordsEditorToolIcon'
              }
              aria-pressed={formats.check}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggleChecklist}
              aria-label="Чеклист"
              title="Чеклист"
            >
              <IconChecklist size={20} />
            </button>
            <span className="recordsEditorToolbarDivider" aria-hidden="true" />
            <button
              type="button"
              className="recordsEditorTool recordsEditorToolIcon"
              onClick={() => pickFiles(photoInputRef.current)}
              aria-label="Добавить фото"
              title="Добавить фото"
            >
              <IconPhoto size={20} />
            </button>
            <button
              type="button"
              className="recordsEditorTool recordsEditorToolIcon"
              onClick={() => pickFiles(fileInputRef.current)}
              aria-label="Добавить файл"
              title="Добавить файл"
            >
              <IconPaperclip size={20} />
            </button>
          </div>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={handleFilesPicked}
          />
          <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesPicked} />
        </div>
      </Modal>
      <RecordsConfirmDialog
        request={confirmDelete ? { ids: [item?.id ?? 'block'] } : null}
        title="Удалить заметку?"
        message="Заметка и её вложения будут удалены без возможности восстановления."
        zIndex={isBlock ? 350 : undefined}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete?.();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
