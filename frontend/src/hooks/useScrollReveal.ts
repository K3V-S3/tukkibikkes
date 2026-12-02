import { useEffect } from 'react';

export function useScrollReveal(deps: unknown[] = []): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const elements = Array.from(
      document.querySelectorAll<HTMLElement>('[data-scroll-reveal]'),
    );
    if (elements.length === 0) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      elements.forEach((el) => {
        el.dataset.revealState = 'visible';
      });
      return;
    }

    const vh = window.innerHeight || 800;
    const newlyAddedVisible: HTMLElement[] = [];

    elements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const inView = rect.top < vh - 28 && rect.bottom > 28;
      if (!el.dataset.revealState) {
        if (inView) {
          el.dataset.revealState = 'below';
          newlyAddedVisible.push(el);
        } else {
          el.dataset.revealState = rect.top >= vh - 28 ? 'below' : 'above';
        }
      } else if (inView) {
        el.dataset.revealState = 'visible';
      }
    });

    let raf1 = 0;
    let raf2 = 0;
    if (newlyAddedVisible.length > 0) {
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          newlyAddedVisible.forEach((el) => {
            el.dataset.revealState = 'visible';
          });
        });
      });
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          if (entry.isIntersecting) {
            el.dataset.revealState = 'visible';
          } else {
            const top = entry.boundingClientRect.top;
            el.dataset.revealState = top > 0 ? 'below' : 'above';
          }
        }
      },
      {
        threshold: 0.04,
        rootMargin: '-24px 0px -32px 0px',
      },
    );

    elements.forEach((el) => observer.observe(el));

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
