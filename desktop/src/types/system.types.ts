export interface SystemInfo {
  os: string;
  architecture: string;
  family: string;
  osVersion: string | null;
  kernelVersion: string | null;
  hostname: string | null;
  physicalCores: number | null;
}

export interface CpuInfo {
  sampledAt: number | null;
  usage: number | null;
  logicalCores: number;
  brand: string | null;
}

export interface MemoryInfo {
  sampledAt: number | null;
  total: number;
  used: number;
  available: number;
  free: number;
  usage: number | null;
  swapTotal: number;
  swapUsed: number;
}

export interface DiskInfo {
  name: string | null;
  mountPoint: string | null;
  fileSystem: string | null;
  kind: "ssd" | "hdd" | null;
  total: number | null;
  available: number | null;
  used: number | null;
  usage: number | null;
  isRemovable: boolean;
  isReadOnly: boolean;
}

export interface DiskSnapshot {
  disks: DiskInfo[];
  sampledAt: number | null;
}
