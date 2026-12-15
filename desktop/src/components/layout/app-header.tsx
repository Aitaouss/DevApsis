import { matchPath, useLocation } from "react-router";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { PROJECT_DETAILS_ROUTE, PROJECTS_PATH } from "@/pages/projects/project-route";
import { navigation, settingsNavigation } from "@/lib/navigation";

export function AppHeader() {
  const { pathname } = useLocation();

  const section = matchPath(PROJECT_DETAILS_ROUTE, pathname) ? PROJECTS_PATH : pathname;
  const currentPage = [...navigation, settingsNavigation].find(
    (item) => item.path === section,
  );

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
      <SidebarTrigger />

      <Separator orientation="vertical" className="h-5" />

      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Workspace</span>

        <span className="text-muted-foreground">/</span>

        <span className="font-medium">{currentPage?.title ?? "Unknown"}</span>
      </div>
    </header>
  );
}
