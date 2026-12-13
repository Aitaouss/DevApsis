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
  usage: number | null;
  logicalCores: number;
  brand: string | null;
}

export interface MemoryInfo {
  total: number;
  used: number;
  available: number;
  free: number;
  usage: number | null;
  swapTotal: number;
  swapUsed: number;
}
