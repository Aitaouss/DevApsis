import { useQuery } from "@tanstack/react-query";
import { getProcessInfo } from "@/services/process.service";

export function useProcessInfo() {
  return useQuery({
    queryKey: ["system", "processes"],
    queryFn: getProcessInfo,
    refetchInterval: 3000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
}
