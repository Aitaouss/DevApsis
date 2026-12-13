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
}

export function UtilizationChart({ history, metric }: UtilizationChartProps) {
  const { points, sampleCount, hasGap, isStale, durationMs, windowStart, windowEnd } = history;
  const label = `${metric} utilization`;
  const chartConfig = {
    value: { label, color: "var(--primary)" },
  } satisfies ChartConfig;
  const ticks = Array.from({ length: 5 }, (_, index) => windowStart + (durationMs * index) / 4);

  return (
    <>
      {sampleCount < 2 ? (
        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
          Collecting {metric} measurements...
        </div>
      ) : (
        <ChartContainer
          config={chartConfig}
          role="group"
          aria-label={`${label} history`}
          className="aspect-auto h-48 w-full"
        >
          <AreaChart
            accessibilityLayer
            data={points}
            margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={[windowStart, windowEnd]}
              ticks={ticks}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => {
                const seconds = Math.round((windowEnd - value) / 1000);
                return seconds === 0 ? "Now" : `${seconds}s ago`;
              }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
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
                      ? `Received at ${new Date(timestamp).toLocaleTimeString()}`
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
              fillOpacity={0.1}
              strokeWidth={2}
              isAnimationActive={false}
              connectNulls={false}
              dot={hasGap ? { r: 2, fill: "var(--color-value)" } : false}
            />
          </AreaChart>
        </ChartContainer>
      )}

      {isStale ? (
        <p className="text-xs text-muted-foreground">Sampling paused. No recent {metric} readings.</p>
      ) : hasGap ? (
        <p className="text-xs text-muted-foreground">Gaps indicate interrupted sampling.</p>
      ) : null}
    </>
  );
}
