import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Smooth FLIP (First-Last-Invert-Play) vertical shuffle animation for reordered
 * table rows or cards. Respects `prefers-reduced-motion`.
 */
export function useFlipListAnimation(orderedIds: readonly string[]) {
  const nodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number> | null>(null);
  const [movedId, setMovedId] = useState<string | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const registerNode = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) {
        nodesRef.current.set(id, el);
      } else {
        nodesRef.current.delete(id);
      }
    },
    [],
  );

  const capturePositions = useCallback((highlightId?: string) => {
    const tops = new Map<string, number>();
    for (const [id, el] of nodesRef.current.entries()) {
      tops.set(id, el.getBoundingClientRect().top);
    }
    prevTopsRef.current = tops;

    if (highlightId) {
      setMovedId(highlightId);
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => {
        setMovedId(null);
        clearTimerRef.current = null;
      }, 420);
    }
  }, []);

  const orderKey = orderedIds.join('|');

  useLayoutEffect(() => {
    const prevTops = prevTopsRef.current;
    if (!prevTops) return;
    prevTopsRef.current = null;

    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const animated: HTMLElement[] = [];
    for (const [id, el] of nodesRef.current.entries()) {
      const prevTop = prevTops.get(id);
      if (prevTop === undefined) continue;
      const newTop = el.getBoundingClientRect().top;
      const dy = prevTop - newTop;
      if (Math.abs(dy) < 0.5) continue;

      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      animated.push(el);
    }

    if (animated.length === 0) return;

    // Force single layout flush, then play smooth slide into final slots
    void document.body.offsetHeight;
    for (const el of animated) {
      el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = '';
    }

    const cleanup = window.setTimeout(() => {
      for (const el of animated) {
        el.style.transition = '';
      }
    }, 300);

    return () => window.clearTimeout(cleanup);
  }, [orderKey]);

  return { registerNode, capturePositions, movedId };
}
