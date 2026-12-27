import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDayCarousel } from './useDayCarousel';

function setup(overrides: Partial<Parameters<typeof useDayCarousel>[0]> = {}) {
  const onCommit = vi.fn();
  const { result, unmount } = renderHook(() =>
    useDayCarousel({
      isReviewing: false,
      selectedDay: 'чт',
      weekOffset: 0,
      onCommit,
      ...overrides,
    }),
  );
  const viewport = document.createElement('div');
  viewport.getBoundingClientRect = () => ({ width: 300 }) as DOMRect;
  result.current.viewportRef.current = viewport;
  const currentTarget = {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  };

  const down = (clientX: number, pointerId = 1) =>
    act(() =>
      result.current.onPointerDown({
        pointerType: 'touch',
        button: 0,
        pointerId,
        clientX,
        clientY: 100,
        currentTarget,
      } as never),
    );
  const move = (clientX: number) =>
    act(() => result.current.onPointerMove({ clientX, clientY: 100 } as never));
  const up = () =>
    act(() => {
      result.current.onPointerUp();
    });

  return { result, onCommit, down, move, up, unmount };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useDayCarousel', () => {
  it('коммитит свайп сразу, если лента уже у края панели', () => {
    const { result, onCommit, down, move, up } = setup();

    down(350);
    move(50);
    up();

    expect(onCommit).toHaveBeenCalledWith('пт', 0);
    expect(result.current.settling).toBe(false);
    expect(result.current.drag.x).toBe(0);

    down(250, 2);
    move(100);
    up();
    expect(result.current.settling).toBe(true);
    act(() => result.current.onTransitionEnd({ propertyName: 'transform' } as never));
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('завершает свайп по таймеру, если transitionend не пришёл', () => {
    vi.useFakeTimers();
    const { result, onCommit, down, move, up } = setup();

    down(250);
    move(100);
    up();

    expect(result.current.settling).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onCommit).toHaveBeenCalledWith('пт', 0);
    expect(result.current.settling).toBe(false);
    expect(result.current.drag.x).toBe(0);
  });

  it('не листает раньше доступного дня при свайпе назад', () => {
    const { result, onCommit, down, move, up } = setup({ canGoPrev: false });

    down(50);
    move(250);
    up();

    expect(onCommit).not.toHaveBeenCalled();
    expect(result.current.drag.x).toBe(0);
    expect(result.current.settling).toBe(false);
  });
});
