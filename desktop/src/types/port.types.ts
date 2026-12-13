export type Transport = "tcp" | "udp";
export type BindingScope = "loopback" | "wildcard" | "specific" | "unknown";

export interface PortEndpoint {
  id: string;
  protocol: Transport;
  addressFamily: "ipv4" | "ipv6";
  localAddress: string | null;
  localPort: number;
  socketState: "listening" | "bound";
  ownerPid: number | null;
  ownerName: string | null;
  ownerStartTime: number | null;
  bindingScope: BindingScope;
}

export interface PortCoverage {
  inspectedProcesses: number;
  inaccessibleProcesses: number;
  skippedProcesses: number;
  skippedSocketRecords: number;
  unverifiedOwnerProcesses: number;
  partial: boolean;
}

export interface PortSnapshot {
  availability: "available" | "unsupported";
  endpoints: PortEndpoint[];
  totalCount: number;
  tcpListenerCount: number;
  udpBoundCount: number;
  nonLoopbackCount: number;
  sampledAt: number | null;
  coverage: PortCoverage | null;
}
