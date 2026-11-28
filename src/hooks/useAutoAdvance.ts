import { useEffect, useRef, useState } from 'react';

/**
 * Counts down `durationSec` seconds while `active && !paused`, then invokes `onAdvance` once.
 * Resets whenever `resetKey` or `active` changes.
 */
export function useAutoAdvance(
  active: boolean,
  durationSec: number,
  paused: boolean,
  resetKey: string | number,
  onAdvance: () => void
): number {
  const [secondsLeft, setSecondsLeft] = useState(durationSec);
  const firedRef = useRef(false);
  const onAdvanceRef = useRef(onAdvance);
  onAdvanceRef.current = onAdvance;

  useEffect(() => {
    firedRef.current = false;
    setSecondsLeft(durationSec);
  }, [active, durationSec, resetKey]);

  useEffect(() => {
    if (!active || paused) return;

    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (!firedRef.current) {
            firedRef.current = true;
            window.setTimeout(() => onAdvanceRef.current(), 0);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [active, paused, resetKey]);

  return secondsLeft;
}
