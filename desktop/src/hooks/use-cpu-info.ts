import { useQuery } from "@tanstack/react-query";
import { getCpuInfo } from "@/services/system.service";

export function useCpuInfo() {
  return useQuery({
    queryKey: ["system", "cpu"],
    queryFn: getCpuInfo,
    refetchInterval: 1000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
}
