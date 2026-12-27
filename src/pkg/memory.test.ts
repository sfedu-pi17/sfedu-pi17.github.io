// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  buildMemoryCategories,
  formatStorageSize,
  type MemoryParts,
  memoryTotal,
  ringStops,
} from './memory';

describe('formatStorageSize', () => {
  it('ноль и мусор — 0 Б', () => {
    expect(formatStorageSize(0)).toBe('0 Б');
    expect(formatStorageSize(-5)).toBe('0 Б');
    expect(formatStorageSize(Number.NaN)).toBe('0 Б');
    expect(formatStorageSize('12')).toBe('0 Б');
  });

  it('байты, килобайты, мегабайты и гигабайты', () => {
    expect(formatStorageSize(512)).toBe('512 Б');
    expect(formatStorageSize(1536)).toBe('1,5 КБ');
    expect(formatStorageSize(12 * 1024)).toBe('12 КБ');
    expect(formatStorageSize(12 * 1024 * 1024)).toBe('12 МБ');
    expect(formatStorageSize(10240 * 1024 * 1024)).toBe('10 ГБ');
  });
});

describe('buildMemoryCategories', () => {
  const parts: MemoryParts = {
    scheduleCache: 100,
    appShell: 300,
    schedulePrefs: 0,
    homework: 600,
    archive: 0,
  };

  it('считает долю от суммы категорий', () => {
    const categories = buildMemoryCategories(parts);
    expect(categories.map((category) => category.id)).toEqual([
      'scheduleCache',
      'appShell',
      'schedulePrefs',
      'homework',
      'archive',
    ]);
    expect(categories.map((category) => category.percent)).toEqual([10, 30, 0, 60, 0]);
    expect(categories.map((category) => category.percentLabel)).toEqual([
      '10%',
      '30%',
      '0%',
      '60%',
      '0%',
    ]);
    expect(categories[0].fraction).toBeCloseTo(0.1);
    expect(categories[0].safe).toBe(true);
    expect(categories[3].safe).toBe(false);
  });

  it('маленькую долю показывает как «<1%», а не «0%»', () => {
    const categories = buildMemoryCategories({
      ...parts,
      schedulePrefs: 1,
      scheduleCache: 999,
      appShell: 0,
      homework: 0,
      archive: 0,
    });
    const tiny = categories.find((category) => category.id === 'schedulePrefs');
    expect(tiny?.percentLabel).toBe('<1%');
    expect(tiny?.size).toBe(1);
  });

  it('не показывает 100%, если в памяти есть другие категории', () => {
    const categories = buildMemoryCategories({
      scheduleCache: 996,
      appShell: 0,
      schedulePrefs: 4,
      homework: 0,
      archive: 0,
    });
    expect(categories[0].percentLabel).toBe('99%');
    expect(categories[2].percentLabel).toBe('<1%');
  });

  it('единственная непустая категория — 100%', () => {
    const categories = buildMemoryCategories({
      scheduleCache: 0,
      appShell: 0,
      schedulePrefs: 5,
      homework: 0,
      archive: 0,
    });
    expect(categories[2].percentLabel).toBe('100%');
  });

  it('при нулевой сумме доли нулевые', () => {
    const categories = buildMemoryCategories({
      scheduleCache: 0,
      appShell: 0,
      schedulePrefs: 0,
      homework: 0,
      archive: 0,
    });
    expect(categories.every((category) => category.fraction === 0)).toBe(true);
    expect(categories.every((category) => category.percentLabel === '0%')).toBe(true);
    expect(
      memoryTotal({ scheduleCache: 0, appShell: 0, schedulePrefs: 0, homework: 0, archive: 0 }),
    ).toBe(0);
  });

  it('отрицательные и отсутствующие размеры не ломают сумму', () => {
    const categories = buildMemoryCategories({
      scheduleCache: -10,
      appShell: 50,
      schedulePrefs: 0,
      homework: 50,
      archive: 0,
    });
    expect(categories[0].size).toBe(0);
    expect(categories.map((category) => category.percent)).toEqual([0, 50, 0, 50, 0]);
  });
});

describe('ringStops', () => {
  it('пустой список при нулевых размерах', () => {
    expect(
      ringStops(
        buildMemoryCategories({
          scheduleCache: 0,
          appShell: 0,
          schedulePrefs: 0,
          homework: 0,
          archive: 0,
        }),
      ),
    ).toEqual([]);
  });

  it('один сегмент занимает всё кольцо', () => {
    const stops = ringStops(
      buildMemoryCategories({
        scheduleCache: 100,
        appShell: 0,
        schedulePrefs: 0,
        homework: 0,
        archive: 0,
      }),
    );
    expect(stops).toHaveLength(1);
    expect(stops[0].from).toBe(0);
    expect(stops[0].to).toBeCloseTo(100);
    expect(stops[0].color).toBe('var(--memory-series-cache)');
  });

  it('сегменты идут подряд без разрывов', () => {
    const stops = ringStops(
      buildMemoryCategories({
        scheduleCache: 100,
        appShell: 300,
        schedulePrefs: 0,
        homework: 600,
        archive: 0,
      }),
    );
    expect(stops).toHaveLength(3);
    expect(stops[0].from).toBe(0);
    expect(stops[1].from).toBeCloseTo(stops[0].to);
    expect(stops[2].from).toBeCloseTo(stops[1].to);
    expect(stops[2].to).toBeCloseTo(100);
    expect(stops.map((stop) => stop.color)).toEqual([
      'var(--memory-series-cache)',
      'var(--memory-series-shell)',
      'var(--memory-series-homework)',
    ]);
  });
});
