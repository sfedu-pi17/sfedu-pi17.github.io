// Переход между карточкой записи и страницей редактора: тайминги фаз, копия
// заголовка и подъём списка над редактором. Вынесено из RecordEditor.tsx, чтобы
// последовательность фаз читалась отдельно от вёрстки и была общей для открытия
// и закрытия.

// Отладка перехода: множитель для всех длительностей и задержек. 1 — обычная
// скорость, больше — замедление во столько же раз, чтобы разобрать движение
// по кадрам.
const ANIMATION_SLOWDOWN = 1;

// Тайминги перехода (мс, до умножения на замедление). Фазы идут строго друг за
// другом, поэтому задержки складываются из длительностей предыдущих шагов.
export const SWAP_MS = 10;
export const LIST_FADE_MS = 160;
export const MOVE_MS = 260;
export const CONTENT_LAG_MS = 130;
export const CONTENT_FADE_MS = 140;

export const FADE_EASING = 'ease-out';
export const FLY_EASING = 'cubic-bezier(0.2, 1, 0.3, 1)';

export type Rect = { left: number; top: number; width: number; height: number };

// Кегль и межстрочный интервал берём из вычисленных стилей: копия заголовка
// должна совпадать с настоящим, иначе при подмене текст прыгает.
export type TitleStyle = { fontSize: number; fontWeight?: string; lineHeight: string };

// Кегль и интервал, которые анимируются в полёте: интервал здесь числовой,
// в отличие от строки computed style у TitleStyle.
export type FlyStyle = { fontSize: number; lineHeight: number };

type Timing = { duration: number; delay?: number; easing?: string };

export type Transition = {
  animate: (element: Element | null, keyframes: Keyframe[], options: Timing) => Animation | null;
  flyTitle: (from: Rect, text: string, style: TitleStyle) => HTMLElement;
  flyOpacity: (clone: HTMLElement, fadeOutAt: number) => Animation | null;
  flyTo: (
    clone: HTMLElement,
    from: Rect,
    to: Rect,
    fromStyle: FlyStyle,
    toStyle: FlyStyle,
    delay: number,
    options?: { clampHeight?: 'natural' | 'box' | null },
  ) => Animation | null;
  settled: () => Promise<unknown>;
  finish: () => void;
};

export type EditorParts = {
  header: HTMLElement | null;
  deadline: HTMLElement | null;
  body: HTMLElement | null;
  toolbar: HTMLElement | null;
};

// Умножает время, сохраняя порядок шагов: задержки и длительности замедляются
// вместе, иначе последовательность фаз перехода разъедется.
function slowTiming(options: Timing): Timing {
  if (ANIMATION_SLOWDOWN === 1) return options;
  return {
    ...options,
    duration: options.duration * ANIMATION_SLOWDOWN,
    ...(options.delay ? { delay: options.delay * ANIMATION_SLOWDOWN } : {}),
  };
}

// Новый блок попадает в список после сохранения, но React ещё не успевает его
// отрисовать к моменту запуска анимации. Ждём кадр, чтобы у копии заголовка
// была настоящая карточка-цель.
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function findEditorContent(body: Element | null): HTMLElement | null {
  return body?.closest<HTMLElement>('.recordsEditorScreenContent') ?? null;
}

export function findListPaper(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '.recordsScreenContent:not(.recordsEditorScreenContent)',
  );
}

export function elementRect(element: Element | null): Rect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : null;
}

// Карточка задания в списке: по id для существующего, по тексту — для нового,
// у которого на момент закрытия ещё нет id.
export function cardTitleElement(
  id: string | null | undefined,
  text: string,
  exclude?: ReadonlySet<Element>,
): Element | null {
  if (id) {
    const card = document.querySelector(`[data-note-id="${id}"]`);
    const element = card?.querySelector('.recordsTitle, .recordsText');
    if (element) return element;
    const block = document.querySelector(`[data-block-id="${id}"]`);
    return block?.querySelector('.blockRowTitle') ?? null;
  }
  if (!text) return null;
  for (const card of document.querySelectorAll('[data-note-id]')) {
    const element = card.querySelector('.recordsTitle, .recordsText');
    if (element && !exclude?.has(element) && element.textContent?.trim() === text) return element;
  }
  for (const block of document.querySelectorAll('[data-block-id]')) {
    const blockTitle = block.querySelector('.blockRowTitle');
    if (blockTitle && !exclude?.has(blockTitle) && blockTitle.textContent?.trim() === text) {
      return blockTitle;
    }
  }
  return null;
}

export function existingCardTitles(): Set<Element> {
  const titles = new Set<Element>();
  for (const card of document.querySelectorAll('[data-note-id]')) {
    const element = card.querySelector('.recordsTitle, .recordsText');
    if (element) titles.add(element);
  }
  for (const block of document.querySelectorAll('[data-block-id]')) {
    const element = block.querySelector('.blockRowTitle');
    if (element) titles.add(element);
  }
  return titles;
}

// Копия заголовка, которая летит между карточкой и страницей редактора. Живёт
// в body поверх модалки: фон страницы проявляется отдельно и не гасит её.
function makeFlyTitle(rect: Rect, text: string, style: TitleStyle): HTMLElement {
  const element = document.createElement('div');
  element.className = 'recordsEditorFlyTitle';
  element.textContent = text;
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.fontSize = `${style.fontSize}px`;
  element.style.fontWeight = style.fontWeight ?? '';
  element.style.lineHeight = style.lineHeight || '';
  document.body.appendChild(element);
  return element;
}

// Элементы страницы редактора, которые появляются и гаснут вместе. Тело
// передаём отдельно: адресуемся к нему по ref, а не поиском по разметке.
export function editorParts(content: HTMLElement, body: HTMLElement | null): EditorParts {
  return {
    header: content.querySelector('.recordsScreenHeader'),
    deadline: content.querySelector('.recordsEditorDeadlineWrap'),
    body,
    toolbar: content.querySelector('.recordsEditorToolbar'),
  };
}

// Набор анимаций одного перехода: их разом отменяют при размонтировании и в
// конце закрытия, а копии заголовка живут столько же, сколько сам переход.
export function createTransition(): Transition {
  const animations: Animation[] = [];
  const clones: HTMLElement[] = [];

  const animate = (element: Element | null, keyframes: Keyframe[], options: Timing) => {
    if (!element) return null;
    const animation = element.animate(keyframes, {
      fill: 'both',
      ...slowTiming(options),
    });
    animations.push(animation);
    return animation;
  };

  const flyTitle = (from: Rect, text: string, style: TitleStyle) => {
    const clone = makeFlyTitle(from, text, style);
    clones.push(clone);
    return clone;
  };

  // Прозрачность копии — одна анимация на весь переход: подмена на старте,
  // ровное свечение до fadeOutAt и подмена в конце. Две отдельные анимации
  // конфликтовали бы при наложении — fill:both у поздней перебивал старт.
  const flyOpacity = (clone: HTMLElement, fadeOutAt: number) => {
    const total = fadeOutAt + SWAP_MS;
    const animation = animate(
      clone,
      [
        { opacity: 0, offset: 0 },
        { opacity: 1, offset: SWAP_MS / total },
        { opacity: 1, offset: fadeOutAt / total },
        { opacity: 0, offset: 1 },
      ],
      { duration: total, easing: 'linear' },
    );
    animation?.finished.then(
      () => clone.remove(),
      () => {},
    );
    return animation;
  };

  // Высота, которая нужна тексту копии при заданной ширине и вёрстке (кегль и
  // межстрочный интервал). Меряем на самой копии: у неё та же разметка, что и у
  // заголовка.
  const naturalHeightAt = (clone: HTMLElement, width: number, style: FlyStyle) => {
    const previous = {
      width: clone.style.width,
      fontSize: clone.style.fontSize,
      lineHeight: clone.style.lineHeight,
    };
    clone.style.width = `${width}px`;
    clone.style.fontSize = `${style.fontSize}px`;
    clone.style.lineHeight = `${style.lineHeight}px`;
    const height = clone.getBoundingClientRect().height;
    clone.style.width = previous.width;
    clone.style.fontSize = previous.fontSize;
    clone.style.lineHeight = previous.lineHeight;
    return height;
  };

  // Копия едет углом в угол. Ширину, кегль и межстрочный интервал анимируем, а
  // не масштабируем через scale: при масштабе переносы строк оставались бы
  // прежними, и многострочный заголовок в полёте выглядел бы однострочным.
  // Интервал тоже едет к значению цели — иначе в последнем кадре строки стоят
  // на несколько пикселей иначе, чем у настоящего заголовка, и при подмене текст
  // прыгает. clampHeight подрезает копию по высоте, как карточка: 'natural' —
  // раскрыться до полной высоты текста, 'box' — сжаться до высоты видимого
  // заголовка карточки.
  const flyTo = (
    clone: HTMLElement,
    from: Rect,
    to: Rect,
    fromStyle: FlyStyle,
    toStyle: FlyStyle,
    delay: number,
    { clampHeight = null }: { clampHeight?: 'natural' | 'box' | null } = {},
  ) => {
    const endHeight =
      clampHeight === 'natural'
        ? naturalHeightAt(clone, to.width, toStyle)
        : clampHeight === 'box'
          ? to.height
          : null;
    return animate(
      clone,
      [
        {
          transform: 'translate(0, 0)',
          width: `${from.width}px`,
          fontSize: `${fromStyle.fontSize}px`,
          lineHeight: `${fromStyle.lineHeight}px`,
          ...(endHeight === null ? {} : { height: `${from.height}px` }),
        },
        {
          transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)`,
          width: `${to.width}px`,
          fontSize: `${toStyle.fontSize}px`,
          lineHeight: `${toStyle.lineHeight}px`,
          ...(endHeight === null ? {} : { height: `${endHeight}px` }),
        },
      ],
      { duration: MOVE_MS, delay, easing: FLY_EASING },
    );
  };

  const settled = () =>
    Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));

  const finish = () => {
    clones.forEach((clone) => clone.remove());
    animations.forEach((animation) => animation.cancel());
  };

  return { animate, flyTitle, flyOpacity, flyTo, settled, finish };
}

// Список дисциплины живёт в отдельной модалке под страницей редактора. На время
// появления списка поднимаем его внутренний слой над редактором и скрываем
// затемнение: иначе прозрачность списка осталась бы невидимой, а на месте белой
// страницы проступила бы тёмная подложка. restore возвращает всё как было.
export function stackListAboveEditor(content: Element) {
  const listPaper = findListPaper();
  const listHeader = listPaper?.querySelector<HTMLElement>('.recordsScreenHeader');
  const listBody = listPaper?.querySelector<HTMLElement>('.recordsScreenBody');
  // Эффекты открытия снимаем: список должен появиться в своём цвете и с полным
  // контентом, а не с полупрозрачной шапкой посреди анимации.
  for (const element of [listPaper, listHeader, listBody]) {
    element?.getAnimations().forEach((animation) => animation.cancel());
  }

  // z-index модалки держит не root (он static), а внутренний слой.
  const listInner = listPaper?.closest<HTMLElement>('.mantine-Modal-inner');
  const editorInner = content.closest<HTMLElement>('.mantine-Modal-inner');
  const overlay = listPaper
    ?.closest<HTMLElement>('.mantine-Modal-root')
    ?.querySelector<HTMLElement>('.mantine-Modal-overlay');
  const saved = {
    zIndex: listInner?.style.zIndex ?? '',
    pointerEvents: listInner?.style.pointerEvents ?? '',
    overlayVisibility: overlay?.style.visibility ?? '',
  };

  if (listPaper) listPaper.style.opacity = '0';
  if (listInner && editorInner) {
    const editorZ = parseInt(getComputedStyle(editorInner).zIndex, 10);
    listInner.style.zIndex = String((Number.isFinite(editorZ) ? editorZ : 200) + 1);
    listInner.style.pointerEvents = 'none';
  }
  if (overlay) overlay.style.visibility = 'hidden';

  const restore = () => {
    if (listInner) {
      listInner.style.zIndex = saved.zIndex;
      listInner.style.pointerEvents = saved.pointerEvents;
    }
    if (overlay) overlay.style.visibility = saved.overlayVisibility;
  };

  return { listPaper, listHeader, listBody, restore };
}
