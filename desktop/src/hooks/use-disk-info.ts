import { useQuery } from "@tanstack/react-query";
import { getDiskInfo } from "@/services/system.service";

export function useDiskInfo() {
  return useQuery({
    queryKey: ["system", "disk"],
    queryFn: getDiskInfo,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
}
