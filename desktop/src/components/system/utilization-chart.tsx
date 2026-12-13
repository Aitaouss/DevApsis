import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { MetricHistory } from "@/lib/metric-history";

interface UtilizationChartProps {
  history: MetricHistory;
  metric: "CPU" | "RAM";
  unavailable: boolean;
}

export function UtilizationChart({ history, metric, unavailable }: UtilizationChartProps) {
  const { points, sampleCount, hasGap, isStale, durationMs, windowStart, windowEnd } = history;
  const label = `${metric} utilization`;
  const chartConfig = {
    value: { label, color: "var(--primary)" },
  } satisfies ChartConfig;
  const ticks = [windowStart, windowStart + durationMs / 2, windowEnd];

  return (
    <>
      {sampleCount === 0 ? (
        <div className="flex h-32 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
          {isStale ? `No recent ${metric} measurements.` : unavailable ? `${metric} history is unavailable.` : `Collecting ${metric} measurements…`}
        </div>
      ) : (
        <ChartContainer
          config={chartConfig}
          role="group"
          aria-label={`${label} history. Use the arrow keys to inspect samples.`}
          // Recharts still renders a regular dot for a one-point series with dot={false}.
          className="aspect-auto h-32 min-w-0 w-full [&_.recharts-area-dot]:hidden [&_.recharts-wrapper:focus-visible]:outline-2 [&_.recharts-wrapper:focus-visible]:outline-ring [&_.recharts-surface:focus-visible]:outline-2 [&_.recharts-surface:focus-visible]:outline-ring"
        >
          <AreaChart
            accessibilityLayer
            data={points}
            margin={{ top: 10, right: 18, bottom: 0, left: 8 }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={[windowStart, windowEnd]}
              ticks={ticks}
              height={22}
              tickMargin={6}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => {
                const seconds = Math.round((windowEnd - value) / 1000);
                return seconds === 0 ? "Now" : `−${seconds}s`;
              }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              width={40}
              tickMargin={7}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value) => `${value}%`}
            />
            <ChartTooltip
              isAnimationActive={false}
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const timestamp = payload[0]?.payload?.timestamp;
                    return typeof timestamp === "number"
                      ? `Collected at ${new Date(timestamp).toLocaleTimeString()}`
                      : null;
                  }}
                  formatter={(value) => typeof value === "number" && (
                    <div className="flex flex-1 items-center justify-between gap-3">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-medium tabular-nums">{value.toFixed(1)}%</span>
                    </div>
                  )}
                />
              }
            />
            <Area
              dataKey="value"
              type="linear"
              stroke="var(--color-value)"
              fill="var(--color-value)"
              fillOpacity={0.13}
              strokeWidth={2}
              isAnimationActive={false}
              connectNulls={false}
              dot={false}
              activeDot={{ fill: "var(--color-value)", stroke: "var(--card)" }}
            />
          </AreaChart>
        </ChartContainer>
      )}

      {sampleCount > 0 && isStale ? (
        <p className="text-xs text-muted-foreground">No recent {metric} measurements.</p>
      ) : hasGap ? (
        <p className="text-xs text-muted-foreground">Gaps indicate interrupted sampling.</p>
      ) : sampleCount === 1 ? (
        <p className="text-xs text-muted-foreground">Collecting more {metric} measurements…</p>
      ) : null}
    </>
  );
}
