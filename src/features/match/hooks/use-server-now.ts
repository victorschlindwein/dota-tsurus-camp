"use client";

import { useEffect, useState } from "react";

/**
 * Relógio do servidor (Date.now() + offset do SSE) que avança a cada
 * `intervalMs` enquanto `active`. Usado nos cronômetros do W.O. e da contagem,
 * sempre calculados a partir dos prazos gravados pelo servidor.
 */
export function useServerNow(
  clockOffsetMs: number,
  active: boolean,
  intervalMs = 1000,
): number {
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now() + clockOffsetMs);
    const immediate = setTimeout(tick, 0);
    const timer = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(immediate);
      clearInterval(timer);
    };
  }, [active, clockOffsetMs, intervalMs]);

  return now;
}
