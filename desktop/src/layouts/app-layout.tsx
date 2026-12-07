import { Outlet } from "react-router";

import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";

import { TooltipProvider } from "@/components/ui/tooltip";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppHeader } from "@/components/layout/app-header";
import { AppStatusbar } from "@/components/layout/app-statusbar";

import { usePreferencesStore } from "@/stores/preferences.store";

export function AppLayout() {
  const sidebarOpen = usePreferencesStore((state) => state.sidebarOpen);

  const setSidebarOpen = usePreferencesStore((state) => state.setSidebarOpen);

  return (
    <TooltipProvider>
      <SidebarProvider
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        style={
          {
            "--sidebar-width": "15rem",
            "--sidebar-width-icon": "3.5rem",
          } as React.CSSProperties
        }
        className="h-svh overflow-hidden"
      >
        <AppSidebar />

        <SidebarInset className="min-w-0 overflow-hidden">
          <AppHeader />

          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <Outlet />
          </div>

          <AppStatusbar />
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
