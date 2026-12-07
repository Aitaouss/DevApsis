import { useEffect, useState } from "react";

export interface CpuSample {
  timestamp: number;
  usage: number;
}

const HISTORY_DURATION = 60_000;
const MAX_SAMPLES = 60;

export function useCpuHistory(usage: number | null, updatedAt: number) {
  const [history, setHistory] = useState<CpuSample[]>([]);

  useEffect(() => {
    if (usage === null || !Number.isFinite(usage) || updatedAt === 0) {
      return;
    }

    setHistory((previous) => {
      if (previous[previous.length - 1]?.timestamp === updatedAt) {
        return previous;
      }

      return [
        ...previous.filter(
          (sample) => sample.timestamp > updatedAt - HISTORY_DURATION,
        ),
        {
          timestamp: updatedAt,
          usage,
        },
      ].slice(-MAX_SAMPLES);
    });
  }, [usage, updatedAt]);

  const average = history.length
    ? history.reduce((sum, sample) => sum + sample.usage, 0) / history.length
    : null;

  const peak = history.length
    ? Math.max(...history.map((sample) => sample.usage))
    : null;

  return {
    history,
    average,
    peak,
  };
}
