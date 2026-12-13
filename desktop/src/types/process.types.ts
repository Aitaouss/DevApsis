export type ProcessStatus = "running" | "sleeping" | "idle" | "stopped" | "zombie" | "waiting" | "other";

export interface ProcessInfo {
  pid: number;
  parentPid: number | null;
  name: string | null;
  cpuUsage: number | null;
  memoryBytes: number | null;
  status: ProcessStatus | null;
  startTime: number | null;
  runtimeSeconds: number | null;
  executableBasename: string | null;
}

export interface ProcessSnapshot {
  processes: ProcessInfo[];
  totalCount: number;
  runningCount: number | null;
  sampledAt: number | null;
}
