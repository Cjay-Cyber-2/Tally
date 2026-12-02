'use client';
import { useEffect, useRef } from 'react';

/**
 * Calls fn(signal) immediately and then every intervalMs while enabled.
 * Pauses while the tab is hidden, resumes (with an immediate call) when visible,
 * and aborts any in-flight request on cleanup.
 */
export function usePoll(fn, intervalMs, enabled = true) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let ctrl = null;
    let stopped = false;

    const run = async () => {
      if (stopped || document.visibilityState === 'hidden') return;
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      try {
        await fnRef.current(ctrl.signal);
      } catch {
        /* callers handle their own errors */
      }
    };
    const start = () => {
      if (timer) return;
      run();
      timer = setInterval(run, intervalMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
      if (ctrl) ctrl.abort();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') stop();
      else start();
    };
    document.addEventListener('visibilitychange', onVis);
    if (document.visibilityState !== 'hidden') start();
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVis);
      stop();
    };
  }, [intervalMs, enabled]);
}
