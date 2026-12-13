import { useQuery } from "@tanstack/react-query";
import { monitoringInterval, monitoringQueryDefaults } from "@/lib/monitoring";
import { getCpuInfo } from "@/services/system.service";

export function useCpuInfo() {
  return useQuery({
    queryKey: ["system", "cpu"],
    queryFn: getCpuInfo,
    refetchInterval: monitoringInterval.cpu,
    ...monitoringQueryDefaults,
  });
}
