export const monitoringInterval = {
  cpu: 1000,
  memory: 1000,
  disk: 5000,
  processes: 3000,
  ports: 5000,
} as const;

export const monitoringQueryDefaults = {
  refetchIntervalInBackground: false,
  staleTime: 0,
  retry: 1,
} as const;

export function isMonitoringTimestamp(
  value: number | null | undefined,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 8_640_000_000_000_000
  );
}

export function getMonitoringFreshness({
  sampledAt,
  now,
  interval,
  available,
  pending = false,
  fetching = false,
  failed = false,
  unsupported = false,
}: {
  sampledAt: number | null | undefined;
  now: number;
  interval: number;
  available: boolean;
  pending?: boolean;
  fetching?: boolean;
  failed?: boolean;
  unsupported?: boolean;
}) {
  if (unsupported) return "unsupported";
  if (failed) return "error";
  if (
    available &&
    isMonitoringTimestamp(sampledAt) &&
    now - sampledAt >= interval * 2
  )
    return "stale";
  if (pending) return "collecting";
  if (fetching) return "refreshing";
  return available ? "available" : "unavailable";
}

export function monitoringRefreshFailed(
  hasData: boolean,
  refetchError: boolean,
  failureCount: number,
) {
  return refetchError || (hasData && failureCount > 0);
}

// The existing get_process_info error contract is a Tauri rejection string.
export function isUnsupportedProcessError(error: unknown): boolean {
  return error === "Process discovery is unavailable on this platform";
}
