import { invoke } from "@tauri-apps/api/core";
import type { SystemInfo, CpuInfo, DiskSnapshot, MemoryInfo } from "@/types/system.types";

export async function getPlatform(): Promise<string> {
  return invoke<string>("get_platform");
}

export async function getSystemInfo(): Promise<SystemInfo> {
  return invoke<SystemInfo>("get_system_info");
}

export async function getCpuInfo(): Promise<CpuInfo> {
  return invoke<CpuInfo>("get_cpu_info");
}

export async function getMemoryInfo(): Promise<MemoryInfo> {
  return invoke<MemoryInfo>("get_memory_info");
}

export async function getDiskInfo(): Promise<DiskSnapshot> {
  return invoke<DiskSnapshot>("get_disk_info");
}
