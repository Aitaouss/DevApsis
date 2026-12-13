import { useQuery } from "@tanstack/react-query";
import { monitoringInterval, monitoringQueryDefaults } from "@/lib/monitoring";
import { getMemoryInfo } from "@/services/system.service";

export function useMemoryInfo() {
  return useQuery({
    queryKey: ["system", "memory"],
    queryFn: getMemoryInfo,
    refetchInterval: monitoringInterval.memory,
    ...monitoringQueryDefaults,
  });
}
