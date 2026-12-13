import { ChevronDown, Monitor } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSystemInfo } from "@/hooks/use-system-info";
import type { CpuInfo } from "@/types/system.types";

const operatingSystems: Readonly<Record<string, string>> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
};

export function SystemIdentity({ cpu }: { cpu: CpuInfo | undefined }) {
  const { data, isPending, isError, isFetching, refetch } = useSystemInfo();
  const os = data?.os && (operatingSystems[data.os] ?? data.os);
  const fields = [
    { label: "Operating system", value: os ? `${os} ${data?.osVersion ?? "· version unavailable"}` : null },
    { label: "Architecture", value: data?.architecture },
    { label: "Physical cores", value: data?.physicalCores },
    { label: "Logical cores", value: cpu?.logicalCores },
  ];
  const details = [
    { label: "Reported hostname", value: data?.hostname },
    { label: "Kernel version", value: data?.kernelVersion },
    { label: "System family", value: data?.family },
  ];

  return (
    <Card size="sm" className="min-w-0 rounded-lg">
      <CardHeader>
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Monitor aria-hidden="true" className="size-4 text-primary" />
          System identity
        </h2>
      </CardHeader>
      <CardContent className="space-y-2">
        {isError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="text-sm text-destructive">Failed to retrieve system information.</p>
            <Button size="sm" variant="outline" disabled={isFetching}
              aria-label="Retry system information" onClick={() => void refetch({ cancelRefetch: false })}>
              Retry
            </Button>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @lg/overview:grid-cols-3 @2xl/overview:grid-cols-[1.35fr_1.1fr_1fr_1fr_1fr]">
          {[{ label: "Processor", value: cpu?.brand }, ...fields].map(({ label, value }) => (
            <div key={label} className={label === "Processor" ? "col-span-2 min-w-0 @lg/overview:col-span-1" : "min-w-0"}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm font-medium tabular-nums wrap-anywhere">
                {isPending && value == null ? <Skeleton className="my-0.5 h-4 w-16 max-w-full" /> : value ?? "Unavailable"}
              </dd>
            </div>
          ))}
        </dl>
        <details className="group border-t pt-1.5">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm px-1 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden="true" className="size-3.5 group-open:rotate-180" />
            System details
          </summary>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 @lg/overview:grid-cols-3">
            {details.map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-mono text-xs wrap-anywhere">{value ?? "Unavailable"}</dd>
              </div>
            ))}
          </dl>
        </details>
      </CardContent>
    </Card>
  );
}
