import { Routes, Route, Navigate } from "react-router";
import { AppLayout } from "@/layouts/app-layout";
import { PagePlaceholder } from "@/components/shared/page-placeholder";
import { SettingsPage } from "@/pages/settings/settings-page";
import { OverviewPage } from "@/pages/overview/overview-page";
import { ProcessesPage } from "@/pages/processes/processes-page";
import { PortsPage } from "@/pages/ports/ports-page";

const pages = [
  {
    path: "/",
    title: "Overview",
    description: "Your development environment at a glance.",
  },
  {
    path: "/projects",
    title: "Projects",
    description: "Discover and manage your development projects.",
  },
  {
    path: "/processes",
    title: "Processes",
    description: "Inspect running processes on your machine.",
  },
  {
    path: "/ports",
    title: "Ports",
    description: "Monitor listening ports and detect conflicts.",
  },
  {
    path: "/logs",
    title: "Logs",
    description: "Monitor development service logs.",
  },
  {
    path: "/doctor",
    title: "Doctor",
    description: "Diagnose development environment problems.",
  },
  {
    path: "/settings",
    title: "Settings",
    description: "Customize your DevApsis experience.",
  },
];

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        {pages.map((page) => (
          <Route
            key={page.path}
            path={page.path}
            element={
              page.path === "/" ? (
                <OverviewPage />
              ) : page.path === "/settings" ? (
                <SettingsPage />
              ) : page.path === "/processes" ? (
                <ProcessesPage />
              ) : page.path === "/ports" ? (
                <PortsPage />
              ) : (
                <PagePlaceholder
                  title={page.title}
                  description={page.description}
                />
              )
            }
          />
        ))}

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default App;
