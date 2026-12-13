import { useQuery } from "@tanstack/react-query";
import { getMemoryInfo } from "@/services/system.service";

export function useMemoryInfo() {
  return useQuery({
    queryKey: ["system", "memory"],
    queryFn: getMemoryInfo,
    refetchInterval: 1000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
}
