import { ActionIcon, Button, Checkbox, Group, Text } from '@mantine/core';
import { IconCalendarEvent, IconCheck, IconChevronUp, IconPaperclip } from '@tabler/icons-react';
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { attachmentsOf, noteSegments } from '@/pkg/records';
import type { Attachment, Item, NoteSegment } from '@/pkg/types';

import RecordsPhotoStrip from './RecordsPhotoStrip';
import RecordsRichText from './RecordsRichText';

// Выполнение переносим в архив не мгновенно: три секунды видна полоска, и решение
// можно отменить — на случай случайного тапа по чекбоксу.
const ARCHIVE_DELAY_MS = 3000;

// Долгое нажатие включает сортировку активных карточек и режим выделения в
// архиве; сдвиг пальца дальше допуска значит, что это скролл, и режим не
// запускаем.
const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_PX = 8;

// Тапы по этим элементам — это действия, а не открытие редактора.
const INTERACTIVE_SELECTOR = 'button, a, input, textarea, label';

const shortDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
});

const shortDateYearFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

// Год показываем только если он не текущий — иначе дата раздувается без пользы.
function formatShortDate(date: Date): string {
  const formatter =
    date.getFullYear() === new Date().getFullYear() ? shortDateFormatter : shortDateYearFormatter;
  return formatter.format(date);
}

type DeadlineLabel = { text: string; overdue: boolean; today: boolean };

function pluralDays(value: number): string {
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'дня';
  return 'дней';
}

// Дедлайн хранится как «yyyy-mm-dd» (без времени и часового пояса).
function formatDeadlineLabel(value: string): DeadlineLabel | null {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const diff = Math.round(
    (Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      (24 * 60 * 60 * 1000),
  );
  if (diff < 0) {
    const overdueDays = -diff;
    return {
      text: `Просрочено на ${overdueDays} ${pluralDays(overdueDays)}`,
      overdue: true,
      today: false,
    };
  }
  if (diff === 0) return { text: 'Сегодня', overdue: false, today: true };
  if (diff === 1) return { text: 'Завтра', overdue: false, today: false };
  return { text: formatShortDate(date), overdue: false, today: false };
}

// Старые задания без html: тело раскладывается на текст и вложения, а идущие
// подряд фото собираются в карусель так же, как в RecordsRichText.
function renderSegments(
  segments: NoteSegment[],
  onOpenImage?: (attachment: Attachment, photos: Attachment[]) => void,
  onDownloadAttachment?: (attachment: Attachment) => void,
): ReactNode[] {
  const output: ReactNode[] = [];
  let photos: Attachment[] = [];
  const flushPhotos = () => {
    if (!photos.length) return;
    output.push(
      <RecordsPhotoStrip
        key={`photos-${output.length}`}
        attachments={photos}
        onOpenImage={onOpenImage}
      />,
    );
    photos = [];
  };
  segments.forEach((segment, index) => {
    if (segment.type === 'text') {
      if (!segment.text) return;
      flushPhotos();
      output.push(<span key={`text-${index}`}>{segment.text}</span>);
      return;
    }
    const { attachment } = segment;
    if (attachment.type.startsWith('image/')) {
      photos.push(attachment);
      return;
    }
    flushPhotos();
    output.push(
      <button
        key={attachment.id}
        type="button"
        className="recordsInlineFile"
        title={attachment.name}
        onClick={() => onDownloadAttachment?.(attachment)}
      >
        <IconPaperclip size={12} />
        <span className="recordsFileName">{attachment.name}</span>
      </button>,
    );
  });
  flushPhotos();
  return output;
}

// Фото задания в том порядке, в котором они видны в теле: для новых записей —
// по html, для старых — по порядку вложений. Просмотрщик листает этот список
// стрелками.
function photoAttachments(item: Item, attachments: Attachment[]): Attachment[] {
  if (item.html) {
    const doc = new DOMParser().parseFromString(item.html, 'text/html');
    const byId = new Map(attachments.map((attachment) => [attachment.id, attachment]));
    const photos: Attachment[] = [];
    for (const node of doc.querySelectorAll('[data-attachment-id]')) {
      const id = (node as HTMLElement).dataset.attachmentId;
      if (!id) continue;
      const attachment = byId.get(id);
      if (attachment?.type?.startsWith('image/')) photos.push(attachment);
    }
    if (photos.length) return photos;
  }
  return attachments.filter((attachment) => attachment.type?.startsWith('image/'));
}

// Карточка задания. В свёрнутом виде заголовок крупным шрифтом
// и одна строка-превью тела (без заголовка тело занимает две строки); полное тело
// с вложениями раскрывается стрелкой. Тап по карточке открывает редактор; в архиве
// вместо этого карточка либо ничего не делает, либо переключает выделение.
type SortPoint = { x: number; y: number };

type RecordCardProps = {
  item: Item;
  archived?: boolean;
  dragging?: boolean;
  sortOffset?: { dx: number; dy: number } | null;
  sortShift?: number;
  dueOnNextPair?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onLongPress?: (id: string) => void;
  onSortStart?: (point: SortPoint) => void;
  onSortMove?: (x: number, y: number) => void;
  onSortEnd?: (point: SortPoint | null) => void;
  onSelectToggle?: (id: string) => void;
  onArchive?: (id: string) => void;
  onEdit?: (id: string) => void;
  onOpenImage?: (attachment: Attachment, photos: Attachment[]) => void;
  onDownloadAttachment?: (attachment: Attachment) => void;
};

export default function RecordCard({
  item,
  archived = false,
  dragging = false,
  sortOffset = null,
  sortShift = 0,
  dueOnNextPair = false,
  selectionMode = false,
  selected = false,
  onLongPress,
  onSortStart,
  onSortMove,
  onSortEnd,
  onSelectToggle,
  onArchive,
  onEdit,
  onOpenImage,
  onDownloadAttachment,
}: RecordCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [excerptOverflows, setExcerptOverflows] = useState(false);
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Долгое нажатие: таймер, стартовая точка и флаг «после долгого нажатия
  // браузер пришлёт click, его нужно проглотить, иначе выделение сразу снимется».
  // holdRef живёт от нажатия до отпускания: у активной карточки после срабатывания
  // таймера он переводит жест в режим сортировки.
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartRef = useRef<SortPoint | null>(null);
  const holdRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    active: boolean;
  } | null>(null);
  const skipClickRef = useRef(false);
  const skipClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const title = item.title || '';
  const text = item.text || '';
  const attachments = attachmentsOf(item);
  const segments = expanded ? noteSegments(item) : [];
  const photos = useMemo(() => photoAttachments(item, attachments), [item, attachments]);
  const openPhoto = useCallback(
    (attachment: Attachment) => onOpenImage?.(attachment, photos),
    [onOpenImage, photos],
  );

  useEffect(
    () => () => {
      clearTimeout(timerRef.current ?? undefined);
      clearTimeout(pressTimerRef.current ?? undefined);
      clearTimeout(skipClickTimerRef.current ?? undefined);
    },
    [],
  );

  // React навешивает touchmove пассивно, поэтому preventDefault там не сработает.
  // Свой непассивный слушатель гасит прокрутку списка только после того, как
  // долгое нажатие превратило жест в сортировку; до этого список скроллится.
  useEffect(() => {
    const element = cardRef.current;
    if (!element) return undefined;
    const handleTouchMove = (event: TouchEvent) => {
      if (holdRef.current?.active) event.preventDefault();
    };
    element.addEventListener('touchmove', handleTouchMove, { passive: false });
    return () => element.removeEventListener('touchmove', handleTouchMove);
  }, []);

  // Замер только свёрнутого вида: в развёрнутом текст не обрезан, и проверка
  // «не помещается в превью» всегда давала бы false. После сворачивания пересчёт.
  useEffect(() => {
    if (expanded) return undefined;
    const element = textRef.current;
    if (!element) return undefined;
    // clientHeight 0 бывает в момент, когда карточка скрыта или переезжает
    // вместе с анимацией слоя; такое измерение не должно включать стрелку.
    const check = () => {
      if (!element.clientHeight) return;
      setExcerptOverflows(element.scrollHeight > element.clientHeight + 1);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, title, text]);

  const startArchive = () => {
    if (archiving) return;
    setArchiving(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setArchiving(false);
      onArchive?.(item.id);
    }, ARCHIVE_DELAY_MS);
  };

  const cancelArchive = () => {
    clearTimeout(timerRef.current ?? undefined);
    timerRef.current = null;
    setArchiving(false);
  };

  const cancelPress = () => {
    clearTimeout(pressTimerRef.current ?? undefined);
    pressTimerRef.current = null;
    pressStartRef.current = null;
  };

  const skipNextClick = () => {
    skipClickRef.current = true;
    clearTimeout(skipClickTimerRef.current ?? undefined);
    skipClickTimerRef.current = setTimeout(() => {
      skipClickRef.current = false;
    }, 800);
  };

  const handleCardPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!onLongPress && !onSortStart) return;
    // Кнопки внутри карточки (стрелка, чекбокс, файлы) работают как обычно и не
    // должны запускать сортировку или выделение.
    if ((event.target as Element).closest(INTERACTIVE_SELECTOR)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pressStartRef.current = { x: event.clientX, y: event.clientY };
    holdRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
    };
    clearTimeout(pressTimerRef.current ?? undefined);
    pressTimerRef.current = setTimeout(() => {
      pressTimerRef.current = null;
      pressStartRef.current = null;
      // Отпускание после долгого нажатия браузер обычно отмечает ещё и click —
      // без этого флага он сразу снял бы только что поставленное выделение.
      // Таймер на случай, если click так и не придёт (меню долгого нажатия).
      skipNextClick();
      const hold = holdRef.current;
      if (!hold) return;
      if (onSortStart) {
        hold.active = true;
        // Захват держит pointermove на карточке, даже когда палец уходит за её
        // пределы; без него жест обрывался бы на границе карточки.
        try {
          cardRef.current?.setPointerCapture(hold.pointerId);
        } catch {
          // Без захвата сортировка просто закончится, когда палец покинет карточку.
        }
        onSortStart({ x: hold.lastX, y: hold.lastY });
        return;
      }
      if (typeof navigator.vibrate === 'function') navigator.vibrate(10);
      onLongPress?.(item.id);
    }, LONG_PRESS_MS);
  };

  const handleCardPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const hold = holdRef.current;
    if (hold?.active) {
      hold.lastX = event.clientX;
      hold.lastY = event.clientY;
      onSortMove?.(event.clientX, event.clientY);
      return;
    }
    const start = pressStartRef.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_MOVE_PX) {
      cancelPress();
    }
  };

  const handleCardPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const hold = holdRef.current;
    if (!hold) return;
    if (event.pointerId !== hold.pointerId) return;
    holdRef.current = null;
    if (!hold.active) {
      cancelPress();
      return;
    }
    skipNextClick();
    // У pointercancel координаты могут быть нулевыми — тогда доверяем
    // последней позиции из pointermove, а не пересчитываем по точке (0, 0).
    onSortEnd?.(event.type === 'pointercancel' ? null : { x: event.clientX, y: event.clientY });
  };

  const handleCardClick = (event: MouseEvent<HTMLDivElement>) => {
    if (skipClickRef.current) {
      skipClickRef.current = false;
      return;
    }
    if (selectionMode) {
      onSelectToggle?.(item.id);
      return;
    }
    if (!onEdit || archiving) return;
    if ((event.target as Element).closest(INTERACTIVE_SELECTOR)) return;
    onEdit(item.id);
  };

  // Свёрнутая карточка показывает превью тела (одна строка под заголовком или две
  // строки без него). Раскрывать имеет смысл только когда есть что показать сверх
  // превью: тело не помещается, есть вложения или разметка.
  const expandable = excerptOverflows || attachments.length > 0 || Boolean(item.html?.trim());
  let bodyClass = 'recordsText';
  if (!expanded) bodyClass += title ? ' recordsPreview' : ' recordsExcerpt';

  let itemClass = 'recordsItem';
  if (archiving) itemClass += ' recordsItemArchiving';
  if (dragging) itemClass += ' recordsItemDragging';
  if (selectionMode && selected) itemClass += ' recordsItemSelected';
  if (onLongPress || onSortStart) itemClass += ' recordsItemSelectable';

  // Свободные карточки разъезжаются относительным top: он анимируется отдельно
  // от анимации покачивания, которая живёт в transform.
  const deadlineLabel = item.deadline ? formatDeadlineLabel(item.deadline) : null;
  const cardStyle: CSSProperties = {};
  if (sortShift) cardStyle.top = sortShift;
  // Без масштаба: увеличенная карточка при переносе к краю вылезала за экран.
  if (dragging && sortOffset) {
    cardStyle.transform = `translate(${sortOffset.dx}px, ${sortOffset.dy}px)`;
  }

  return (
    <div
      ref={cardRef}
      className={itemClass}
      style={cardStyle}
      data-note-id={item.id}
      onPointerDown={handleCardPointerDown}
      onPointerMove={handleCardPointerMove}
      onPointerUp={handleCardPointerUp}
      onPointerCancel={handleCardPointerUp}
      onClick={handleCardClick}
    >
      <Group wrap="nowrap" align="flex-start" gap="sm">
        {archived ? (
          <button
            type="button"
            className="recordsSelectBtn"
            onClick={(event) => {
              event.stopPropagation();
              onSelectToggle?.(item.id);
            }}
            aria-label={selected ? 'Снять выбор' : 'Выбрать задание'}
            aria-pressed={selected}
          >
            <span
              className={selected ? 'recordsSelectMark recordsSelectMarkOn' : 'recordsSelectMark'}
              aria-hidden="true"
            >
              {selected && <IconCheck size={12} />}
            </span>
          </button>
        ) : (
          <Checkbox
            checked={archiving}
            onChange={startArchive}
            disabled={archiving}
            radius="xl"
            aria-label="Задание выполнено"
            mt={2}
          />
        )}
        <div className="recordsNoteContent">
          {title && (
            <Text fw={700} className="recordsTitle" title={title}>
              {title}
            </Text>
          )}
          {expanded && item.html ? (
            <Text size="sm" className={bodyClass}>
              <RecordsRichText
                html={item.html}
                attachments={attachments}
                onOpenImage={openPhoto}
                onDownloadAttachment={onDownloadAttachment}
              />
            </Text>
          ) : expanded && segments.length > 0 ? (
            <Text size="sm" className={bodyClass}>
              {renderSegments(segments, openPhoto, onDownloadAttachment)}
            </Text>
          ) : (
            text && (
              <Text
                ref={textRef}
                size="sm"
                c={!expanded && title ? 'dimmed' : undefined}
                className={bodyClass}
              >
                {text}
              </Text>
            )
          )}
        </div>
        {/* Стрелка раскрытия — единственное действие в строке заголовка */}
        {!selectionMode && expandable && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            className="recordsChevron"
            onClick={() => setExpanded((value) => !value)}
            disabled={archiving}
            aria-label={expanded ? 'Свернуть' : 'Развернуть'}
            mt={2}
          >
            <IconChevronUp
              size={20}
              // Шеврон широкий у основания, поэтому геометрический центр
              // кажется выше/ниже оптического — сдвигаем на 1px к острию.
              style={{
                transform: expanded ? 'translateY(-1px)' : 'rotate(180deg) translateY(-1px)',
              }}
            />
          </ActionIcon>
        )}
      </Group>
      {item.deadline && deadlineLabel && (
        <span
          className={
            deadlineLabel.overdue
              ? 'recordsDeadline recordsDeadlineOverdue'
              : dueOnNextPair || deadlineLabel.today
                ? 'recordsDeadline recordsDeadlineUrgent'
                : 'recordsDeadline'
          }
        >
          <IconCalendarEvent size={12} />
          {deadlineLabel.text}
          {dueOnNextPair ? ' · следующая пара' : ''}
        </span>
      )}
      {archiving && (
        <div className="recordsArchiveRow">
          <span className="recordsArchiveBar" />
          <Button variant="subtle" color="gray" size="compact-xs" onClick={cancelArchive}>
            Отменить
          </Button>
        </div>
      )}
      {expanded && (item.createdAt ?? 0) > 0 && (
        <Text size="xs" c="dimmed" className="recordsCreatedDate">
          Создано {formatShortDate(new Date(item.createdAt ?? 0))}
        </Text>
      )}
      {archived && (item.archivedAt ?? 0) > 0 && (
        <Text size="xs" c="dimmed" className="recordsArchivedDate">
          Выполнено {formatShortDate(new Date(item.archivedAt ?? 0))}
        </Text>
      )}
    </div>
  );
}
