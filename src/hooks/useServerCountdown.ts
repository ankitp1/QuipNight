import { useEffect, useRef, useState } from 'react';
import { getEstimatedServerNow } from '../lib/firebase';

export function useServerCountdown(
  deadlineAt: number | null | undefined,
  paused: boolean | undefined,
  pausedRemainingMs: number | null | undefined,
  onExpire?: () => void
): { remainingMs: number; remainingSec: number } {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  const computeRemaining = (): number => {
    if (paused && typeof pausedRemainingMs === 'number') {
      return Math.max(0, pausedRemainingMs);
    }
    if (typeof deadlineAt !== 'number') return 0;
    return Math.max(0, deadlineAt - getEstimatedServerNow());
  };

  const [remainingMs, setRemainingMs] = useState<number>(computeRemaining);

  useEffect(() => {
    let fired = false;

    const tick = () => {
      const next = computeRemaining();
      setRemainingMs(next);
      if (!paused && typeof deadlineAt === 'number' && next <= 0 && !fired) {
        fired = true;
        onExpireRef.current?.();
      }
    };

    tick();
    if (paused || typeof deadlineAt !== 'number') return;

    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineAt, paused, pausedRemainingMs]);

  return {
    remainingMs,
    remainingSec: Math.ceil(remainingMs / 1000),
  };
}
