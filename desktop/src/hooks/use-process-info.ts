import { useQuery } from "@tanstack/react-query";
import { isUnsupportedProcessError, monitoringInterval, monitoringQueryDefaults } from "@/lib/monitoring";
import { getProcessInfo } from "@/services/process.service";

export function useProcessInfo() {
  return useQuery({
    queryKey: ["system", "processes"],
    queryFn: getProcessInfo,
    ...monitoringQueryDefaults,
    enabled: (query) => !isUnsupportedProcessError(query.state.error),
    refetchInterval: monitoringInterval.processes,
    retry: (failureCount, error) =>
      !isUnsupportedProcessError(error) && failureCount < monitoringQueryDefaults.retry,
  });
}
