import { Text } from '@mantine/core';
import { type MouseEvent, useLayoutEffect, useRef } from 'react';

import { formatStorageSize, type MemoryCategory, type MemoryCategoryId } from '@/pkg/memory';
import { getMotionDurationMs, MOTION_EASING } from '@/pkg/motion';

type MemoryRingProps = {
  categories: MemoryCategory[];
  total: number;
  selectedId?: MemoryCategoryId | null;
  onSelect?: (id: MemoryCategoryId) => void;
};

type RingSegment = {
  key: string;
  ids: MemoryCategoryId[];
  color: string;
  from: number;
  length: number;
};

const RING_CENTER = 50;
const RING_RADIUS = 38;
// Минимальный видимый угловой размер сегмента и расширенная зона нажатия:
// иначе доля в сотые процента превращается в волосок, по которому не попасть.
const MIN_SEGMENT_PERCENT = 3 / 3.6;
const MIN_HALF_HIT_ANGLE = 10;
const GAP_HALF_PERCENT = 2.4 / 3.6;
const SMALL_SHARE = 0.01;

function makeSegment(
  key: string,
  ids: MemoryCategoryId[],
  color: string,
  start: number,
  span: number,
): RingSegment {
  const gap = Math.min(GAP_HALF_PERCENT, span / 4);
  const length = Math.max(span - gap * 2, MIN_SEGMENT_PERCENT);
  let from = start + (span - length) / 2;
  if (from < 0) from = 0;
  if (from + length > 100) from = 100 - length;
  return { key, ids, color, from, length };
}

// Проценты кольца считаются от занятого объёма, а не от квоты: свободное место
// ничего не рассказывает о данных приложения. Сегменты рисуются SVG-дугами, а не
// conic-gradient: так края остаются сглаженными. Доли меньше 1% сливаются в один
// сегмент «Остальное», иначе они превращаются в невидимые волоски.
function buildSegments(categories: MemoryCategory[]): RingSegment[] {
  const major = categories.filter((category) => category.fraction >= SMALL_SHARE);
  const minor = categories.filter(
    (category) => category.fraction > 0 && category.fraction < SMALL_SHARE,
  );
  const segments: RingSegment[] = [];
  let cursor = 0;
  for (const category of major) {
    const span = category.fraction * 100;
    segments.push(makeSegment(category.id, [category.id], category.color, cursor, span));
    cursor += span;
  }
  if (minor.length) {
    const span = minor.reduce((sum, category) => sum + category.fraction, 0) * 100;
    const ids = [...minor].sort((a, b) => b.size - a.size).map((category) => category.id);
    segments.push(makeSegment('other', ids, 'var(--memory-series-other)', cursor, span));
  }
  return segments;
}

// Сегмент под точкой нажатия определяем по углу от центра и даём маленьким
// сегментам минимальный угловой сектор, чтобы в них можно было попасть пальцем.
function categoryAt(
  segments: RingSegment[],
  event: MouseEvent<HTMLDivElement>,
): MemoryCategoryId | null {
  const rect = event.currentTarget.getBoundingClientRect();
  const radius = Math.min(rect.width, rect.height) / 2;
  if (!radius) return null;

  const dx = event.clientX - (rect.left + rect.width / 2);
  const dy = event.clientY - (rect.top + rect.height / 2);
  const distance = Math.hypot(dx, dy);
  if (distance > radius || distance < radius * 0.48) return null;

  const clickAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const angle = (clickAngle + 90 + 360) % 360;

  let best: { id: MemoryCategoryId; distance: number } | null = null;
  for (const segment of segments) {
    const span = segment.length * 3.6;
    const center = ((segment.from + segment.length / 2) * 3.6) % 360;
    const half = Math.max(span / 2, MIN_HALF_HIT_ANGLE);
    let diff = Math.abs(angle - center);
    diff = Math.min(diff, 360 - diff);
    if (diff <= half && (!best || diff < best.distance)) {
      best = { id: segment.ids[0], distance: diff };
    }
  }
  return best?.id ?? null;
}

export default function MemoryRing({ categories, total, selectedId, onSelect }: MemoryRingProps) {
  const segments = buildSegments(categories);
  const selectedCategory = selectedId
    ? categories.find((category) => category.id === selectedId)
    : undefined;
  const selectedSegment = selectedId
    ? segments.find((segment) => segment.ids.includes(selectedId))
    : undefined;
  const selectedFrom = selectedSegment?.from;
  const selectedLength = selectedSegment?.length;
  // Если выбран один из мелких элементов, весь сегмент «Остальное» красится
  // цветом выбранной категории.
  const selectedColor = selectedCategory?.color ?? selectedSegment?.color;

  const description = categories
    .filter((category) => category.size > 0)
    .map((category) => `${category.label}: ${formatStorageSize(category.size)}`)
    .join(', ');

  const selectionRef = useRef<SVGGElement>(null);

  // Атрибуты выбранного сегмента выставляем напрямую, а не через JSX: при снятии
  // выделения React не должен стирать дугу, иначе CSS-переход не виден.
  useLayoutEffect(() => {
    const group = selectionRef.current;
    const arc = group?.querySelector('circle');
    if (
      !group ||
      !arc ||
      selectedFrom === undefined ||
      selectedLength === undefined ||
      !selectedColor
    ) {
      return;
    }
    arc.style.stroke = selectedColor;
    arc.setAttribute('stroke-dasharray', `${selectedLength} ${100 - selectedLength}`);
    arc.setAttribute('stroke-dashoffset', `${-selectedFrom}`);
  }, [selectedFrom, selectedLength, selectedColor]);

  useLayoutEffect(() => {
    if (!selectedId || selectedFrom === undefined) return;
    const group = selectionRef.current;
    if (!group || typeof group.animate !== 'function') return;
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;
    group.animate(
      [
        { opacity: 0, transform: 'scale(1)' },
        { opacity: 1, offset: 0.65, transform: 'scale(1.075)' },
        { opacity: 1, transform: 'scale(1.06)' },
      ],
      { duration: getMotionDurationMs(), easing: MOTION_EASING },
    );
  }, [selectedId, selectedFrom]);

  return (
    <div
      className={onSelect ? 'memoryRingWrap memoryRingWrapInteractive' : 'memoryRingWrap'}
      role="img"
      aria-label={`Занято ${formatStorageSize(total)}${description ? `. ${description}` : ''}`}
      onClick={
        onSelect
          ? (event) => {
              const id = categoryAt(segments, event);
              if (id) onSelect(id);
            }
          : undefined
      }
    >
      <svg className="memoryRing" viewBox="0 0 100 100" aria-hidden>
        <circle className="memoryRingTrack" cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS} />
        <g transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
          {segments.map((segment) => (
            <circle
              key={segment.key}
              className="memoryRingArc"
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS}
              pathLength={100}
              strokeDasharray={`${segment.length} ${100 - segment.length}`}
              strokeDashoffset={-segment.from}
              style={{ stroke: segment.color }}
            />
          ))}
        </g>
        <g
          ref={selectionRef}
          className={
            selectedSegment
              ? 'memoryRingSelection memoryRingSelectionActive'
              : 'memoryRingSelection'
          }
          aria-hidden
        >
          <g transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
            <circle
              className="memoryRingArc"
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS}
              pathLength={100}
            />
          </g>
        </g>
      </svg>
      <div className="memoryRingCenter">
        <Text className="memoryRingValue">{formatStorageSize(total)}</Text>
        <Text className="memoryRingLabel">занято</Text>
      </div>
    </div>
  );
}
