import { PROJECT_DETAILS_ROUTE, PROJECTS_PATH } from "@/pages/projects/project-route";
import { matchPath, NavLink, useLocation } from "react-router";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";

import { navigation, settingsNavigation } from "@/lib/navigation";

import logo from "@/assets/branding/symbol-emerald.svg";

export function AppSidebar() {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex h-12 items-center gap-3 overflow-hidden px-2">
          <img src={logo} alt="DevApsis" className="size-8 shrink-0" />

          <div className="flex flex-col group-data-[collapsible=icon]:hidden">
            <span className="text-base font-semibold">DevApsis</span>

            <span className="text-xs text-muted-foreground">
              Local workspace
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarSeparator />

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>

          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {navigation.map((item) => (
                <SidebarMenuItem key={item.path}>
                  <SidebarMenuButton
                    isActive={pathname === item.path || (item.path === PROJECTS_PATH && Boolean(matchPath(PROJECT_DETAILS_ROUTE, pathname)))}
                    tooltip={item.title}
                    render={
                      <NavLink
                        to={item.path}
                        end={item.path === "/"}
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <item.icon />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Settings"
              isActive={pathname === "/settings"}
              render={
                <NavLink
                  to={settingsNavigation.path}
                  onClick={() => setOpenMobile(false)}
                />
              }
            >
              <settingsNavigation.icon />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <SidebarSeparator />

        <div className="px-2 py-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          DevApsis v0.1.0
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
