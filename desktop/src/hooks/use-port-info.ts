import { useQuery } from "@tanstack/react-query";
import { monitoringInterval, monitoringQueryDefaults } from "@/lib/monitoring";
import { getPortInfo } from "@/services/port.service";

export function usePortInfo() {
  return useQuery({
    queryKey: ["system", "ports"],
    queryFn: getPortInfo,
    refetchInterval: (query) => query.state.data?.availability === "unsupported" ? false : monitoringInterval.ports,
    ...monitoringQueryDefaults,
  });
}
