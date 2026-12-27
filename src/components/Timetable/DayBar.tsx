import { Group } from '@mantine/core';

import { dateKey, DAY_ORDER } from '@/pkg/domain';
import type { DayCode } from '@/pkg/types';

import { DAY_LABELS, formatDayDate } from './utils';

type DayBarProps = {
  todayDay: DayCode | null;
  selectedDay: DayCode;
  isCurrentWeek: boolean;
  dayDates: Record<DayCode, Date>;
  minDateKey?: string;
  dayChanged: (day: DayCode) => boolean;
  onSelectDay: (day: DayCode) => void;
};

// Ряд кнопок-чипов с выбором дня недели; сегодняшний день подсвечен отдельно,
// изменённые дни — жёлтым, выбранный — обводкой.
export default function DayBar({
  todayDay,
  selectedDay,
  isCurrentWeek,
  dayDates,
  minDateKey,
  dayChanged,
  onSelectDay,
}: DayBarProps) {
  return (
    <Group gap={8} className="dayBar">
      {DAY_ORDER.map((day) => {
        const isToday = day === todayDay;
        const isSelected = day === selectedDay;
        const isChanged = dayChanged(day);
        const isBeforeMin = minDateKey ? dateKey(dayDates[day]) < minDateKey : false;
        return (
          <button
            key={day}
            type="button"
            className={[
              'dayChip',
              isCurrentWeek && isToday && !isSelected ? 'dayToday' : '',
              isSelected ? 'daySelected' : '',
              isChanged ? 'dayChanged' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            disabled={isBeforeMin}
            onClick={() => onSelectDay(day)}
            aria-pressed={isSelected}
          >
            <span className="dayLabel">{DAY_LABELS[day]}</span>
            <span className="dayDate">{formatDayDate(dayDates[day])}</span>
          </button>
        );
      })}
    </Group>
  );
}
