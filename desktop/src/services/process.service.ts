import { invoke } from "@tauri-apps/api/core";
import type { ProcessSnapshot } from "@/types/process.types";

export async function getProcessInfo(): Promise<ProcessSnapshot> {
  return invoke<ProcessSnapshot>("get_process_info");
}
