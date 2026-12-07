import { useQuery } from "@tanstack/react-query";
import { getSystemInfo } from "@/services/system.service";

export function useSystemInfo() {
  return useQuery({
    queryKey: ["system", "info"],
    queryFn: getSystemInfo,
    staleTime: Infinity,
  });
}
