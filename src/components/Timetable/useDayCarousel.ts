import {
  type PointerEvent,
  type TransitionEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { shiftDay } from '@/pkg/domain';
import { getMotionDurationMs } from '@/pkg/motion';
import type { DayCode } from '@/pkg/types';

type Gesture = {
  startX: number;
  startY: number;
  axis: 'x' | 'y' | null;
  dir: 'next' | 'prev' | null;
  pointerId: number;
  lastDx: number;
  lastX: number;
  width: number;
};

type UseDayCarouselOptions = {
  isReviewing: boolean;
  selectedDay: DayCode;
  weekOffset: number;
  canGoPrev?: boolean;
  canCommit?: (day: DayCode, weekOffset: number) => boolean;
  onCommit: (day: DayCode, weekOffset: number) => void;
};

// Механика свайпа карусели дней: определение оси (горизонтальный свайп vs вертикальный
// скролл с мёртвой зоной ~8px), клэмп сдвига к ширине панели и решение о коммите
// (переход на соседний день) по порогу. Возвращает обработчики и ref вьюпорта, чтобы
// компонент не знал про pointer capture, drag-состояние и transition-фазу.
// onCommit(day, weekOffset) вызывается после завершения transition к целевому сдвигу.
export function useDayCarousel({
  isReviewing,
  selectedDay,
  weekOffset,
  canGoPrev = true,
  canCommit,
  onCommit,
}: UseDayCarouselOptions) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pendingCommitRef = useRef<{ day: string; weekOffset: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0 });
  const [settling, setSettling] = useState(false);

  const completeSettling = useCallback(() => {
    const commit = pendingCommitRef.current;
    pendingCommitRef.current = null;
    if (commit) onCommit(commit.day as DayCode, commit.weekOffset);
    setSettling(false);
    setDrag({ x: 0 });
  }, [onCommit]);

  useEffect(() => {
    if (!settling) return;
    // transitionend может не прийти, если transform не изменился или анимация отключена.
    // Тогда флаг settling залип бы навсегда и все следующие свайпы перестали бы работать.
    const timeout = setTimeout(completeSettling, getMotionDurationMs() + 120);
    return () => clearTimeout(timeout);
  }, [settling, completeSettling]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (isReviewing || settling) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const width = viewportRef.current?.getBoundingClientRect().width || 0;
    gestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      axis: null,
      dir: null,
      pointerId: e.pointerId,
      lastDx: 0,
      lastX: 0,
      width,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || settling) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    // Пока ось не зафиксирована — ждём, когда движение превысит мёртвую зону (~8px),
    // и решаем: горизонтальный свайп или вертикальная прокрутка.
    if (g.axis === null) {
      if (Math.abs(dx) <= 8 && Math.abs(dy) <= 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (g.axis === 'y') {
        gestureRef.current = null;
        e.currentTarget.releasePointerCapture(g.pointerId);
        return; // вертикальный скролл карточки идёт нативно
      }
    }
    if (g.axis === 'x') {
      const dir = dx < 0 ? 'next' : 'prev';
      if (dir === 'prev' && !canGoPrev) {
        g.dir = dir;
        g.lastDx = 0;
        g.lastX = 0;
        setDrag({ x: 0 });
        return;
      }
      g.dir = dir;
      g.lastDx = dx;
      // Клэмпим к ширине панели, чтобы при сильном уводе пальца не было пустого поля.
      const clamped = Math.max(-g.width, Math.min(g.width, dx));
      g.lastX = clamped;
      setDrag({ x: clamped }); // содержание следует за пальцем 1:1 (transition выключен)
    }
  };

  const onPointerUp = () => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g || settling || g.axis !== 'x') return;
    const width = g.width || 0;
    const threshold = Math.max(50, 0.25 * width);
    let commit: { day: string; weekOffset: number } | null = null;
    if (Math.abs(g.lastDx) > threshold) {
      const candidate = shiftDay(selectedDay, weekOffset, g.dir === 'next' ? 1 : -1);
      if (!canCommit || canCommit(candidate.day as DayCode, candidate.weekOffset)) {
        commit = candidate;
      }
    }
    if (!commit && g.lastDx === 0) {
      setDrag({ x: 0 });
      return;
    }
    pendingCommitRef.current = commit;
    const target = commit ? (g.dir === 'next' ? -width : width) : 0;
    // Палец уже довёл ленту ровно до цели — transform не изменится и transitionend не сработает.
    if (Math.abs(target - g.lastX) < 0.5) {
      completeSettling();
      return;
    }
    setDrag({ x: target });
    setSettling(true); // включает плавный transition к целевому сдвигу
  };

  const onPointerCancel = () => {
    gestureRef.current = null;
    pendingCommitRef.current = null;
    setDrag({ x: 0 });
    setSettling(false);
  };

  const onTransitionEnd = (e: TransitionEvent<HTMLDivElement>) => {
    if (e.propertyName !== 'transform' || !settling) return;
    completeSettling();
  };

  return {
    viewportRef,
    drag,
    settling,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onTransitionEnd,
  };
}
