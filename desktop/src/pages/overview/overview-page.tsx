import { Activity, ArrowUpRight, Network } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router";

import { CpuCard } from "@/components/system/cpu-card";
import { DiskCard } from "@/components/system/disk-card";
import { MemoryCard } from "@/components/system/memory-card";
import { useCpuInfo } from "@/hooks/use-cpu-info";
import { useMonitoringClock } from "@/hooks/use-monitoring-clock";
import { metricHistoryStore } from "@/stores/metric-history.store";

import { SystemIdentity } from "./system-identity";

const shortcuts = [
  { to: "/processes", title: "Processes", description: "Inspect running processes and their resource use.", icon: Activity },
  { to: "/ports", title: "Ports", description: "Inspect local TCP listeners and UDP bindings.", icon: Network },
];

export function OverviewPage() {
  const now = useMonitoringClock();
  const cpu = useCpuInfo();

  useEffect(() => {
    metricHistoryStore.getState().prune(Date.now());
  }, [now]);

  return (
    <div className="@container/overview mx-auto max-w-[90rem] space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">Overview</h1>

      <SystemIdentity cpu={cpu.data} />

      <div className="grid grid-cols-1 gap-3 @[48rem]/overview:grid-cols-2">
        <CpuCard now={now} query={cpu} />
        <MemoryCard now={now} />
      </div>

      <DiskCard now={now} />

      <nav aria-labelledby="developer-tools-heading" className="space-y-2">
        <h2 id="developer-tools-heading" className="text-sm font-medium text-muted-foreground">Developer tools</h2>
        <div className="grid grid-cols-1 gap-3 @lg/overview:grid-cols-2">
          {shortcuts.map(({ to, title, description, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="group flex min-w-0 items-center gap-3 rounded-card border bg-card p-3 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
