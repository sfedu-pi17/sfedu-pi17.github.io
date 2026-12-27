// Единая скорость анимаций по проекту. Меняем только эту константу: в main.tsx
// она выставляется CSS-переменными --sfedu-motion-duration / --sfedu-motion-easing,
// а Web Animations API берёт значения напрямую. Исключения — бесконечные
// индикаторы и специально поставленные сценарии редактора/свайпов.
export const MOTION_DURATION_MS = 300;
export const MOTION_EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

// Ползунок «Скорость анимации»: 50 — вдвое медленнее, 200 — вдвое быстрее.
export const MOTION_SPEED_MIN = 50;
export const MOTION_SPEED_MAX = 200;
export const MOTION_SPEED_STEP = 25;
export const MOTION_SPEED_DEFAULT = 100;

let currentDurationMs = MOTION_DURATION_MS;

export function motionDurationMsForSpeed(speed: number): number {
  const safeSpeed = Number.isFinite(speed)
    ? Math.min(MOTION_SPEED_MAX, Math.max(MOTION_SPEED_MIN, speed))
    : MOTION_SPEED_DEFAULT;
  return Math.round((MOTION_DURATION_MS * MOTION_SPEED_DEFAULT) / safeSpeed);
}

export function applyMotionSpeed(speed: number): void {
  currentDurationMs = motionDurationMsForSpeed(speed);
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--sfedu-motion-duration', `${currentDurationMs}ms`);
  rootStyle.setProperty('--sfedu-motion-easing', MOTION_EASING);
}

export function getMotionDurationMs(): number {
  return currentDurationMs;
}
