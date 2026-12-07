import {
  LayoutDashboard,
  FolderCode,
  Activity,
  Network,
  Terminal,
  Stethoscope,
  Settings,
} from "lucide-react";

export const navigation = [
  {
    title: "Overview",
    path: "/",
    icon: LayoutDashboard,
  },
  {
    title: "Projects",
    path: "/projects",
    icon: FolderCode,
  },
  {
    title: "Processes",
    path: "/processes",
    icon: Activity,
  },
  {
    title: "Ports",
    path: "/ports",
    icon: Network,
  },
  {
    title: "Logs",
    path: "/logs",
    icon: Terminal,
  },
  {
    title: "Doctor",
    path: "/doctor",
    icon: Stethoscope,
  },
];

export const settingsNavigation = {
  title: "Settings",
  path: "/settings",
  icon: Settings,
};
