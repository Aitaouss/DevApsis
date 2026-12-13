import { invoke } from "@tauri-apps/api/core";
import type { PortSnapshot } from "@/types/port.types";

export async function getPortInfo(): Promise<PortSnapshot> {
  return invoke<PortSnapshot>("get_port_info");
}
