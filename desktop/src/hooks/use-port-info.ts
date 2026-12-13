import { useQuery } from "@tanstack/react-query";
import { getPortInfo } from "@/services/port.service";

export function usePortInfo() {
  return useQuery({
    queryKey: ["system", "ports"],
    queryFn: getPortInfo,
    refetchInterval: (query) => query.state.data?.availability === "unsupported" ? false : 5000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: 1,
  });
}
