import { useEffect, useState } from "react";

// A route-local display clock. It does not fetch or write measurements.
export function useMonitoringClock() {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const advance = () => setNow(Date.now());
    let timer: number | undefined;
    const syncVisibility = () => {
      window.clearInterval(timer);
      if (!document.hidden) {
        advance();
        timer = window.setInterval(advance, 1000);
      }
    };

    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  return now;
}
