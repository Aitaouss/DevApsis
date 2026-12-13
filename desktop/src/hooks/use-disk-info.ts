import { useQuery } from "@tanstack/react-query";
import { monitoringInterval, monitoringQueryDefaults } from "@/lib/monitoring";
import { getDiskInfo } from "@/services/system.service";

export function useDiskInfo() {
  return useQuery({
    queryKey: ["system", "disk"],
    queryFn: getDiskInfo,
    refetchInterval: monitoringInterval.disk,
    ...monitoringQueryDefaults,
  });
}
