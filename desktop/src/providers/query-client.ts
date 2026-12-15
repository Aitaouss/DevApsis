import { QueryClient } from "@tanstack/react-query";

export function createAppQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5000,
        refetchOnWindowFocus: false,
      },
    },
  });

  // System queries use local Tauri IPC even when the WebView reports offline.
  client.setQueryDefaults(["system"], { networkMode: "always" });
  return client;
}
