import { useQuery } from "@tanstack/react-query";
import { getPlatform } from "@/services/system.service";

export function usePlatform() {
  return useQuery({
    queryKey: ["system", "platform"],
    queryFn: getPlatform,
    staleTime: Infinity,
  });
}
