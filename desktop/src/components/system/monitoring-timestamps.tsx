import { getMonitoringFreshness, isMonitoringTimestamp } from "@/lib/monitoring";

function Timestamp({ value }: { value: number | null | undefined }) {
  if (!isMonitoringTimestamp(value)) return <>Unavailable</>;
  const date = new Date(value);
  return <time dateTime={date.toISOString()} title={date.toLocaleString()}>{date.toLocaleTimeString()}</time>;
}

export function MonitoringTimestamps({
  sampledAt, receivedAt, now, interval, failed = false, available = true, compact = false,
}: {
  sampledAt: number | null | undefined;
  receivedAt: number;
  now: number;
  interval: number;
  failed?: boolean;
  available?: boolean;
  compact?: boolean;
}) {
  const freshness = getMonitoringFreshness({ sampledAt, now, interval, available, failed });
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
        <span>{compact ? "Collected" : "Native collection"} <Timestamp value={sampledAt} /></span>
        <span>{compact ? "IPC received" : "Last successful IPC receipt"} <Timestamp value={receivedAt} /></span>
      </div>
      {freshness === "stale" && <p role="status">Readings are stale. Waiting for a recent collection.</p>}
    </div>
  );
}
