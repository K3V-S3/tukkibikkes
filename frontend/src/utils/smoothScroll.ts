const WHEEL_SMOOTHING_SPEED = 11.5; // higher = snappier, lower = floatier

let wheelInitDone = false;
let targetY = 0;
let currentY = 0;
let wheelRafId: number | null = null;
let lastFrameTime = 0;

let programmaticAnim: {
  startY: number;
  endY: number;
  startTime: number;
  durationMs: number;
} | null = null;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function getMaxScroll(): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0;
  return Math.max(
    0,
    Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) -
      window.innerHeight,
  );
}

function getCurrentScrollY(): number {
  if (typeof window === 'undefined') return 0;
  return window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
}

function clampScrollY(y: number): number {
  return Math.max(0, Math.min(y, getMaxScroll()));
}

function stopLoop(): void {
  if (wheelRafId !== null) {
    window.cancelAnimationFrame(wheelRafId);
    wheelRafId = null;
  }
  lastFrameTime = 0;
}

function tick(now: number): void {
  if (lastFrameTime === 0) {
    lastFrameTime = now;
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (programmaticAnim) {
    const { startY, endY, startTime, durationMs } = programmaticAnim;
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / durationMs);
    const eased = easeInOutCubic(progress);
    currentY = startY + (endY - startY) * eased;
    targetY = currentY;
    window.scrollTo({ top: currentY, behavior: 'instant' as ScrollBehavior });

    if (progress < 1) {
      wheelRafId = window.requestAnimationFrame(tick);
      return;
    }

    currentY = endY;
    targetY = endY;
    programmaticAnim = null;
    stopLoop();
    return;
  }

  const maxScroll = getMaxScroll();
  targetY = Math.max(0, Math.min(targetY, maxScroll));

  const diff = targetY - currentY;
  if (Math.abs(diff) < 0.5) {
    currentY = targetY;
    window.scrollTo({ top: currentY, behavior: 'instant' as ScrollBehavior });
    stopLoop();
    return;
  }

  const factor = 1 - Math.exp(-WHEEL_SMOOTHING_SPEED * dt);
  currentY += diff * factor;
  window.scrollTo({ top: currentY, behavior: 'instant' as ScrollBehavior });
  wheelRafId = window.requestAnimationFrame(tick);
}

function ensureLoopRunning(): void {
  if (wheelRafId === null) {
    lastFrameTime = performance.now();
    wheelRafId = window.requestAnimationFrame(tick);
  }
}

function canElementScroll(el: HTMLElement, deltaY: number): boolean {
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  const isScrollableStyle =
    overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
  if (!isScrollableStyle) return false;

  if (el.scrollHeight <= el.clientHeight + 1) return false;
  if (deltaY < 0 && el.scrollTop > 0) return true;
  if (deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
  return false;
}

function hasScrollableAncestor(target: EventTarget | null, deltaY: number): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const tag = node.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA') {
      if (node.scrollHeight > node.clientHeight + 1) return true;
    }
    if (canElementScroll(node, deltaY)) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function initSmoothWheelScroll(): () => void {
  if (typeof window === 'undefined' || wheelInitDone) return () => {};
  wheelInitDone = true;

  currentY = getCurrentScrollY();
  targetY = currentY;

  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.ctrlKey) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // Normalize wheel delta across pixel / line / page modes
    let deltaY = event.deltaY;
    if (event.deltaMode === 1) {
      deltaY *= 36;
    } else if (event.deltaMode === 2) {
      deltaY *= window.innerHeight * 0.85;
    }

    // Ignore horizontal-dominant gestures
    if (Math.abs(event.deltaX) > Math.abs(deltaY)) return;
    if (Math.abs(deltaY) < 0.5) return;

    // Allow nested scrollable panels/modals/textareas to scroll natively
    if (hasScrollableAncestor(event.target, deltaY)) return;

    event.preventDefault();

    if (programmaticAnim) {
      if (Math.abs(deltaY) < 4) return;
      programmaticAnim = null;
      currentY = getCurrentScrollY();
      targetY = currentY;
    } else if (wheelRafId === null) {
      currentY = getCurrentScrollY();
      targetY = currentY;
    }

    targetY = clampScrollY(targetY + deltaY);
    ensureLoopRunning();
  };

  const onTouchOrKeySync = () => {
    if (programmaticAnim) {
      programmaticAnim = null;
      stopLoop();
    }
    currentY = getCurrentScrollY();
    targetY = currentY;
  };

  const onNativeScrollSync = () => {
    // Keep internal targets aligned when scrollbar thumb or browser anchor jumps
    if (wheelRafId === null && !programmaticAnim) {
      const y = getCurrentScrollY();
      currentY = y;
      targetY = y;
    }
  };

  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('touchstart', onTouchOrKeySync, { passive: true });
  window.addEventListener('scroll', onNativeScrollSync, { passive: true });

  return () => {
    wheelInitDone = false;
    stopLoop();
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('touchstart', onTouchOrKeySync);
    window.removeEventListener('scroll', onNativeScrollSync);
  };
}

export function smoothScrollToY(rawTargetY: number, durationMs = 820): void {
  if (typeof window === 'undefined') return;

  const clampedTarget = clampScrollY(rawTargetY);
  const startY = getCurrentScrollY();
  const distance = clampedTarget - startY;

  if (Math.abs(distance) < 2) {
    programmaticAnim = null;
    stopLoop();
    currentY = clampedTarget;
    targetY = clampedTarget;
    window.scrollTo({ top: clampedTarget, behavior: 'instant' as ScrollBehavior });
    return;
  }

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced || durationMs <= 0) {
    programmaticAnim = null;
    stopLoop();
    currentY = clampedTarget;
    targetY = clampedTarget;
    window.scrollTo({ top: clampedTarget, behavior: 'instant' as ScrollBehavior });
    return;
  }

  programmaticAnim = {
    startY,
    endY: clampedTarget,
    startTime: performance.now(),
    durationMs,
  };
  currentY = startY;
  targetY = clampedTarget;
  ensureLoopRunning();
}

export function smoothScrollToElement(
  elementId: string,
  offsetPx = 68,
  durationMs = 860,
): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(elementId);
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const desiredY = Math.max(0, rect.top + getCurrentScrollY() - offsetPx);
  smoothScrollToY(desiredY, durationMs);
  return true;
}
