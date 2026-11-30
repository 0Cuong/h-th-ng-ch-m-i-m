import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { useEffect, useRef, useState, type RefObject } from 'react';

gsap.registerPlugin(useGSAP);

export function useSystemReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return prefersReduced;
}

/**
 * Animates staggered entrance of elements inside a scoped container with automatic GSAP cleanup.
 */
export function useStaggerReveal(
  containerRef: RefObject<HTMLElement | null>,
  selector: string,
  reducedMotion: boolean,
  deps: unknown[] = [],
): void {
  useGSAP(
    () => {
      if (reducedMotion || !containerRef.current) return;
      const targets = containerRef.current.querySelectorAll(selector);
      if (targets.length === 0) return;
      const capped = Array.from(targets).slice(0, 12);
      gsap.fromTo(
        capped,
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.28,
          stagger: 0.04,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      );
    },
    { scope: containerRef, dependencies: [reducedMotion, ...deps] },
  );
}

/**
 * Smoothly transitions numeric KPI counters using a ref without suppressed hook deps.
 */
export function useAnimatedCounter(
  targetValue: number,
  reducedMotion: boolean,
  decimals = 0,
): string {
  const [displayValue, setDisplayValue] = useState(targetValue);
  const currentRef = useRef(targetValue);

  useEffect(() => {
    if (reducedMotion) {
      currentRef.current = targetValue;
      return;
    }
    const obj = { val: currentRef.current };
    const tween = gsap.to(obj, {
      val: targetValue,
      duration: 0.35,
      ease: 'power2.out',
      onUpdate: () => {
        currentRef.current = obj.val;
        setDisplayValue(obj.val);
      },
      onComplete: () => {
        currentRef.current = targetValue;
        setDisplayValue(targetValue);
      },
    });
    return () => {
      tween.kill();
    };
  }, [targetValue, reducedMotion]);

  return (reducedMotion ? targetValue : displayValue).toFixed(decimals);
}
