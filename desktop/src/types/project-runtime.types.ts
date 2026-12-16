import type { PortEndpoint } from "./port.types";

export interface RuntimeProcess {
  pid: number;
  startTime: number;
  name: string | null;
  cpuUsage: number | null;
  memoryBytes: number | null;
}

export interface ProjectRuntimeSnapshot {
  processesAvailable: boolean;
  endpointsAvailable: boolean;
  processes: RuntimeProcess[];
  endpoints: PortEndpoint[];
  coverage: {
    unreadableProcesses: number;
    changedProcesses: number;
    processLimitReached: boolean;
    endpointLimitReached: boolean;
    socketCoveragePartial: boolean;
  };
}
