import './Timetable.css';

import { Card, Container, Group, Text } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import PullToRefreshSpinner from '@/components/PullToRefresh';
import RecordsScreen from '@/components/Records/RecordsScreen';
import { useBackScreen } from '@/hooks/useBackScreen';
import { useExtraPairs } from '@/hooks/useExtraPairs';
import { useGymPairs } from '@/hooks/useGymPairs';
import { useNow } from '@/hooks/useNow';
import { usePairSelection } from '@/hooks/usePairSelection';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import type { useRecords } from '@/hooks/useRecords';
import { isDayOff } from '@/pkg/calendar';
import {
  buildDayTimes,
  buildReviewSteps,
  dateKey,
  DAY_ORDER,
  getCurrentWeekType,
  getDayDates,
  getLectureTimeState,
  getNextDisciplinePairDate,
  getTodayDayCode,
  groupByWeekDay,
  isCancelledOn,
  shiftDay,
} from '@/pkg/domain';
import type { DayCode, ItemNote, LectureTimeState, RecordFile } from '@/pkg/types';

import ChangesBanner from './ChangesBanner';
import DayBar from './DayBar';
import PaneRows from './PaneRows';
import ScheduleError from './ScheduleError';
import { useDayCarousel } from './useDayCarousel';
import { useScheduleSource } from './useScheduleSource';
import { weekForOffset } from './utils';
import WeekHeader from './WeekHeader';

type RecordsSel = ReturnType<typeof useRecords>;

// Раньше начала учебного периода расписания нет — листать туда запрещено.
const MIN_DATE_KEY = '2026-09-01';

type TimetableProps = {
  recordsEnabled?: boolean;
  recordsSel: RecordsSel;
};

export default function Timetable({ recordsEnabled = false, recordsSel }: TimetableProps) {
  // Данные (кэш + фоновая догрузка CSV + diff) и индикаторы загрузки/ошибки — в хуке.
  const { schedule, error, toastVisible, changes, showNotif, refresh, commitChanges } =
    useScheduleSource();
  // Текущее время: тикает каждую минуту и при возврате к приложению.
  const [now, refreshNow] = useNow();
  // Выбранные пары, на которые ходим (из стора); выбрать можно сколько угодно.
  const pairSel = usePairSelection();
  // Пользовательская физ-ра, вставленная в слоты; показывается поверх расписания.
  const gymSel = useGymPairs();
  // Выключенные доборные пары: флаг хранится по дисциплине, а не по слоту.
  const extraSel = useExtraPairs();
  // Состояние записей приходит из App (оно же нужно меню настроек); здесь — только
  // открытая дисциплина. useBackScreen добавляет запись в историю: системный жест
  // «назад» (Android/iOS) закрывает экран, а не уводит со страницы.
  const [recordsDiscipline, openRecords, closeRecords] = useBackScreen<string>({ slide: true });

  // Обновление свайпом вниз: нативный pull-to-refresh отключён из-за overscroll-behavior: none,
  // поэтому делаем свой. Свайп из любого места (но только сверху прокрутки). Вместо сдвига
  // контента — закруглённая стрелочка: едет за пальцем и крутится пропорционально тяге. Перетянул
  // порог и отпустил — перезагрузка, иначе стрелочка возвращается. Задержка перед reload,
  // чтобы индикатор успел отрисоваться в момент отпускания.
  const pullToRefresh = usePullToRefresh(() => {
    setTimeout(() => window.location.reload(), 400);
  });

  // По умолчанию — текущая неделя и текущий день.
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState<DayCode>(() => getTodayDayCode());
  // Режим просмотра diff; навигация (weekOffset/selectedDay) и данные с commitChanges
  // живут раздельно: этот флаг — про показ, а не про хранение расписания.
  const [isReviewing, setIsReviewing] = useState(false);

  // Даты/неделя зависят от now: смена суток или недели отслеживается без перезагрузки.
  // В воскресенье сегодняшнего дня в расписании нет: getTodayDayCode подставляет
  // понедельник только для показа, но подсвечивать его как «сегодня» нельзя.
  const todayDay = useMemo<DayCode | null>(
    () => (now.getDay() === 0 ? null : getTodayDayCode(now)),
    [now],
  );
  const currentWeek = useMemo(() => getCurrentWeekType(now), [now]);
  // Тип показанной недели для расписания: чётный сдвиг — та же, нечётный — противоположная.
  const week = weekOffset % 2 === 0 ? currentWeek : currentWeek === 'upper' ? 'lower' : 'upper';
  // Зелёная обводка дня недели актуальна только когда показана текущая неделя.
  const isCurrentWeek = weekOffset === 0;

  // В воскресенье сегодняшнего дня нет, но следующая пара — первая доступная
  // в понедельник (он же показывается по умолчанию).
  const isNextDayView = isCurrentWeek && todayDay === null && selectedDay === 'пн';
  // Подсветка текущей/следующей пары осмысленна только для сегодняшнего дня в текущей неделе.
  const isTodayView = isCurrentWeek && todayDay !== null && selectedDay === todayDay;

  // Автообновление при возврате к приложению: почти то же, что ручная перезагрузка —
  // пересчитываем время/даты и дотягиваем свежий CSV.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const trigger = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh();
        refreshNow();
      }, 1500); // дебаунс: не спамить при частых переключениях вкладок
    };
    const onVisible = () => {
      if (!document.hidden) trigger();
    };
    window.addEventListener('focus', trigger);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', trigger);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', trigger);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', trigger);
    };
  }, [refresh, refreshNow]);

  // --- Карусель дней: состояние жеста и соседние панели ---
  const canNavigateTo = useCallback(
    (day: DayCode, off: number) => dateKey(getDayDates(off, now)[day]) >= MIN_DATE_KEY,
    [now],
  );
  const onCommitDay = useCallback(
    (day: DayCode, off: number) => {
      if (!canNavigateTo(day, off)) return;
      setSelectedDay(day);
      setWeekOffset(off);
    },
    [canNavigateTo],
  );
  const prevTarget = shiftDay(selectedDay, weekOffset, -1);
  const canGoPrev = canNavigateTo(prevTarget.day as DayCode, prevTarget.weekOffset);
  const {
    viewportRef,
    drag,
    settling,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onTransitionEnd,
  } = useDayCarousel({
    isReviewing,
    selectedDay,
    weekOffset,
    canGoPrev,
    canCommit: canNavigateTo,
    onCommit: onCommitDay,
  });

  // Записи текущей недели, сгруппированные по дню и номеру пары.
  const weekDayMap = useMemo(() => groupByWeekDay(schedule, week), [schedule, week]);

  // Даты дней для отображаемой недели (под подписями пн..сб).
  const dayDates = useMemo(() => getDayDates(weekOffset), [weekOffset]);

  // Соседние дни для панелей: [предыдущий, текущий, следующий]. Каждая панель — свой
  // день/неделя со своими dayWeekMap/dayDates, даже если это соседняя неделя; times —
  // актуальное время каждой пары дня с учётом каскадного сдвига переопределений.
  const panes = useMemo(() => {
    const mk = (day: DayCode, off: number) => {
      const w = weekForOffset(off, currentWeek);
      const dayMap = groupByWeekDay(schedule, w);
      return {
        day,
        weekOffset: off,
        week: w,
        weekDayMap: dayMap,
        dayDates: getDayDates(off),
        times: buildDayTimes(dayMap[day]),
      };
    };
    const prev = shiftDay(selectedDay, weekOffset, -1);
    const next = shiftDay(selectedDay, weekOffset, +1);
    return [
      mk(prev.day as DayCode, prev.weekOffset),
      mk(selectedDay, weekOffset),
      mk(next.day as DayCode, next.weekOffset),
    ];
  }, [schedule, currentWeek, selectedDay, weekOffset]);

  // Пара доступна, если на этот день есть запись и она не отменена; пустые и
  // отменённые пропускаем при подсветке, показывая следующую актуальную.
  const isAvailableLecture = (day: DayCode, num: number) => {
    if (isDayOff(dayDates[selectedDay])) return false;
    const slot = { week, day, lectureNumber: num };
    // Физ-ра — посещаемая активность поверх расписания: на такой паре «ходим», даже если
    // слота нет (пара пустая) или пара исключена («не ходить»), поэтому подсвечиваем её как
    // текущую/следующую — человек в это время идёт в спортзал.
    if (gymSel.isGym(slot)) return true;
    const entry = weekDayMap[day][num];
    if (!entry?.discipline) return false;
    if (isCancelledOn(entry.cancelDate, dayDates[day])) return false;
    // Исключённые пары («не ходить») не показываем как текущую/следующую и не считаем
    // «до начала»: активными считаются только те, на которые ходим. Добор управляется
    // отдельно — по дисциплине, поэтому персональный выбор слота к нему не применяем.
    if (!entry.isExtra && pairSel.isInactive(entry)) return false;
    if (extraSel.isExtraDisabled(entry)) return false;
    return true;
  };
  // Во время перемены это будет следующая пара со статусом 'upcoming'.
  // times панели выбранного дня — чтобы подсветка шла по реальному (возможно сдвинутому) времени.
  const firstAvailableLecture = (day: DayCode): LectureTimeState | null => {
    for (let num = 1; num <= 6; num += 1) {
      if (isAvailableLecture(day, num)) return { num, status: 'upcoming', dayOffset: 1 };
    }
    return null;
  };
  const lectureState = isTodayView
    ? getLectureTimeState(now, (num) => isAvailableLecture(selectedDay, num), panes[1].times)
    : isNextDayView
      ? firstAvailableLecture(selectedDay)
      : null;
  // Изменённые дни/пары для текущей отображаемой недели.
  const weekChanges = changes[week] || {};
  const dayChanged = (day: string) => {
    const dd = weekChanges[day];
    return !!dd && Object.keys(dd).length > 0;
  };

  const prevWeekDates = getDayDates(weekOffset - 1, now);
  const canGoPrevWeek = DAY_ORDER.some((day) => dateKey(prevWeekDates[day]) >= MIN_DATE_KEY);
  const prevWeek = () => {
    const targetOffset = weekOffset - 1;
    const dates = getDayDates(targetOffset, now);
    if (dateKey(dates[selectedDay]) >= MIN_DATE_KEY) {
      setWeekOffset(targetOffset);
      return;
    }
    const firstAllowed = DAY_ORDER.find((day) => dateKey(dates[day]) >= MIN_DATE_KEY);
    if (!firstAllowed) return;
    setSelectedDay(firstAllowed);
    setWeekOffset(targetOffset);
  };
  const nextWeek = () => setWeekOffset((o) => o + 1);
  const isUpper = week === 'upper';

  // Быстрый переход к текущей неделе и текущему дню.
  const goToday = () => {
    setWeekOffset(0);
    setSelectedDay(getTodayDayCode());
  };

  // Порядок просмотра изменений: сначала текущая неделя (пн..сб), потом следующая (пн..сб),
  // только изменённые дни. Так «Далее» при исчерпании недели переходит на следующую.
  const reviewSteps = useMemo(() => buildReviewSteps(changes, currentWeek), [changes, currentWeek]);

  // Запуск просмотра изменений: переходим на текущую неделю, к первому изменённому дню.
  const startReview = () => {
    setIsReviewing(true);
    if (reviewSteps[0]) {
      setWeekOffset(reviewSteps[0].week === currentWeek ? 0 : 1);
      setSelectedDay(reviewSteps[0].day as DayCode);
    } else {
      setWeekOffset(0);
      setSelectedDay('пн');
    }
  };

  // Завершение режима сравнения («ОК») — сохраняем новое расписание (в хуке), выходим из диффа.
  const dismissChanges = () => {
    commitChanges();
    setIsReviewing(false);
  };

  // Индекс текущего шага в общем порядке просмотра обеих недель.
  const currentStepIndex = reviewSteps.findIndex((s) => s.week === week && s.day === selectedDay);

  // «Далее» — переходим к следующему изменённому дню (при смене недели — переключаем и её).
  const nextDay = () => {
    if (currentStepIndex !== -1 && currentStepIndex < reviewSteps.length - 1) {
      const { week: w, day: d } = reviewSteps[currentStepIndex + 1];
      setWeekOffset(w === currentWeek ? 0 : 1);
      setSelectedDay(d as DayCode);
    }
  };

  // Есть ли ещё изменённые дни после текущего (для блокировки «Далее»).
  const hasNextChangedDay = currentStepIndex !== -1 && currentStepIndex < reviewSteps.length - 1;

  // День следующей пары открытой дисциплины: дедлайны, попадающие на него,
  // подсвечиваются на странице дисциплины. now в зависимостях — к следующему дню список
  // должен пересчитаться сам.
  const nextPairKey = useMemo(() => {
    if (!recordsDiscipline) return null;
    const nextPair = getNextDisciplinePairDate(schedule, recordsDiscipline, now);
    return nextPair ? dateKey(nextPair) : null;
  }, [schedule, recordsDiscipline, now]);

  // Преподаватель открытой дисциплины из расписания: блок «Препод» показывает
  // полное ФИО, чтобы его не переписывать вручную. Нет данных — пустая строка.
  const disciplineTeacher = useMemo(() => {
    if (!recordsDiscipline) return '';
    const entry = schedule.find(
      (record) => record.discipline === recordsDiscipline && record.teacher,
    );
    return entry ? entry.teacher.trim() : '';
  }, [schedule, recordsDiscipline]);

  // Нет ни кэша, ни свежих данных и произошла ошибка — показываем сообщение о сбое.
  if (!schedule.length && error) {
    return <ScheduleError />;
  }

  return (
    <Container size="md" px="0" className="timetableContainer">
      <div className="ptrWrap">
        <Card
          withBorder
          radius="xl"
          py="sm"
          px="0"
          className="timetableCard"
          {...pullToRefresh.handlers}
        >
          {/* Уведомление об изменениях в расписании */}
          {showNotif && (
            <ChangesBanner
              isReviewing={isReviewing}
              hasNextChangedDay={hasNextChangedDay}
              onShow={startReview}
              onNext={nextDay}
              onDismiss={dismissChanges}
            />
          )}

          {/* Шапка: неделя по центру, «Сегодня» в правом углу */}
          <WeekHeader
            isUpper={isUpper}
            canGoPrev={canGoPrevWeek}
            onPrevWeek={prevWeek}
            onNextWeek={nextWeek}
            isTodayView={isTodayView || isNextDayView}
            onGoToday={goToday}
          />

          {/* Выбор дня недели; сегодняшний день подсвечен отдельно, изменённые — жёлтым */}
          <DayBar
            todayDay={todayDay}
            selectedDay={selectedDay}
            isCurrentWeek={isCurrentWeek}
            dayDates={dayDates}
            minDateKey={MIN_DATE_KEY}
            dayChanged={dayChanged}
            onSelectDay={(day) => {
              if (canNavigateTo(day, weekOffset)) setSelectedDay(day);
            }}
          />

          {/* Расписание на выбранный день: grid-разметка (вместо table) */}
          <div className="scheduleTable" role="table">
            <div className="scheduleHead" role="row">
              <div role="columnheader" className="colNumTime">
                <span className="headNum">№</span>
                <span className="headTime">Время</span>
              </div>
              <div role="columnheader" className="subjectCell">
                Дисциплина
              </div>
              <div role="columnheader" className="colAud">
                <span className="audFull">Аудитория</span>
                <span className="audShort">Ауд.</span>
              </div>
            </div>
            {/* Вьюпорт строк: свайпается на соседний день, шапка над ним остаётся на месте */}
            <div
              className="scheduleRows"
              role="rowgroup"
              ref={viewportRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
            >
              <div
                className={`scheduleTrack${!settling && drag.x === 0 ? ' isResting' : ''}${settling ? ' isSettling' : ''}`}
                role="rowgroup"
                onTransitionEnd={onTransitionEnd}
                style={{
                  // Покой показывает среднюю панель (текущий день): базовый сдвиг -100%
                  // (на ширину одной панели), палец поверх добавляет drag.x в пикселях.
                  transform: `translateX(calc(-100% + ${drag.x}px))`,
                  transitionDuration: settling ? undefined : '0ms',
                }}
              >
                <div role="rowgroup" className="schedulePane">
                  <PaneRows
                    pane={panes[0]}
                    changes={changes}
                    now={now}
                    pairSel={pairSel}
                    gymSel={gymSel}
                    extraSel={extraSel}
                    recordsSel={recordsSel}
                    recordsEnabled={recordsEnabled}
                    onOpenRecords={openRecords}
                  />
                </div>
                <div role="rowgroup" className="schedulePane">
                  <PaneRows
                    pane={panes[1]}
                    changes={changes}
                    now={now}
                    highlight={lectureState}
                    pairSel={pairSel}
                    gymSel={gymSel}
                    extraSel={extraSel}
                    recordsSel={recordsSel}
                    recordsEnabled={recordsEnabled}
                    onOpenRecords={openRecords}
                  />
                </div>
                <div role="rowgroup" className="schedulePane">
                  <PaneRows
                    pane={panes[2]}
                    changes={changes}
                    now={now}
                    pairSel={pairSel}
                    gymSel={gymSel}
                    extraSel={extraSel}
                    recordsSel={recordsSel}
                    recordsEnabled={recordsEnabled}
                    onOpenRecords={openRecords}
                  />
                </div>
              </div>
            </div>
          </div>
        </Card>

        <PullToRefreshSpinner {...pullToRefresh} />
      </div>

      {recordsEnabled && (
        <RecordsScreen
          discipline={recordsDiscipline}
          items={recordsDiscipline ? recordsSel.itemsFor(recordsDiscipline) : []}
          archivedItems={recordsDiscipline ? recordsSel.archivedFor(recordsDiscipline) : []}
          nextPairKey={nextPairKey}
          teacher={disciplineTeacher}
          archiveRetention={recordsSel.retention}
          onChangeArchiveRetention={recordsSel.setRetention}
          onAdd={(note: ItemNote, files: RecordFile[], id?: string) =>
            recordsSel.add(recordsDiscipline ?? '', note, files, id)
          }
          onUpdate={(id: string, note: ItemNote, files: RecordFile[], removedFileIds: string[]) =>
            recordsSel.update(recordsDiscipline ?? '', id, note, files, removedFileIds)
          }
          onReorder={(id: string, toIndex: number) =>
            recordsSel.reorder(recordsDiscipline ?? '', id, toIndex)
          }
          onArchive={(id: string) => recordsSel.archive(recordsDiscipline ?? '', id)}
          onRestore={(id: string) => recordsSel.restore(recordsDiscipline ?? '', id)}
          onRemove={(id: string) => recordsSel.remove(recordsDiscipline ?? '', id)}
          onRemoveMany={(ids: string[]) => recordsSel.removeMany(recordsDiscipline ?? '', ids)}
          onClose={closeRecords}
        />
      )}

      {/* Всплывающее уведомление об ошибке обновления — скрывается через 10 секунд */}
      {toastVisible && (
        <Group className="errorToast" gap={8} align="center">
          <IconAlertCircle size={20} />
          <Text size="sm">Не удалось обновить данные.</Text>
        </Group>
      )}
    </Container>
  );
}
