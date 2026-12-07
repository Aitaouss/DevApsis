import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

import type { CpuSample } from "@/hooks/use-cpu-history";

const chartConfig = {
  usage: {
    label: "CPU usage (%)",
    color: "var(--primary)",
  },
} satisfies ChartConfig;

interface CpuChartProps {
  history: CpuSample[];
}

export function CpuChart({ history }: CpuChartProps) {
  const latestTimestamp = history[history.length - 1]?.timestamp;

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-48 w-full">
      <AreaChart
        accessibilityLayer
        data={history}
        margin={{
          top: 10,
          right: 10,
          left: -15,
          bottom: 0,
        }}
      >
        <CartesianGrid vertical={false} strokeDasharray="3 3" />

        <XAxis
          dataKey="timestamp"
          type="number"
          domain={[(latestTimestamp ?? 0) - 60_000, latestTimestamp ?? 0]}
          tickCount={5}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => {
            const seconds = Math.round(
              ((latestTimestamp ?? value) - value) / 1000,
            );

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
          content={
            <ChartTooltipContent
              labelFormatter={(value) =>
                new Date(Number(value)).toLocaleTimeString()
              }
            />
          }
        />

        <Area
          dataKey="usage"
          type="linear"
          stroke="var(--color-usage)"
          fill="var(--color-usage)"
          fillOpacity={0.1}
          strokeWidth={2}
          isAnimationActive={false}
          dot={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
