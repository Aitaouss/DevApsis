import { lazy, Suspense } from "react";
import { Routes, Route, Navigate } from "react-router";
import { AppLayout } from "@/layouts/app-layout";
import { PagePlaceholder } from "@/components/shared/page-placeholder";
import { PROJECT_DETAILS_ROUTE, PROJECTS_PATH } from "@/pages/projects/project-route";
const OverviewPage = lazy(() =>
  import("@/pages/overview/overview-page").then(({ OverviewPage }) => ({ default: OverviewPage })),
);

const ProjectsPage = lazy(() =>
  import("@/pages/projects/projects-page").then(({ ProjectsPage }) => ({ default: ProjectsPage })),
);
const ProjectDetailsPage = lazy(() =>
  import("@/pages/projects/project-details-page").then(({ ProjectDetailsPage }) => ({ default: ProjectDetailsPage })),
);
const SettingsPage = lazy(() =>
  import("@/pages/settings/settings-page").then(({ SettingsPage }) => ({ default: SettingsPage })),
);
const ProcessesPage = lazy(() =>
  import("@/pages/processes/processes-page").then(({ ProcessesPage }) => ({ default: ProcessesPage })),
);
const PortsPage = lazy(() =>
  import("@/pages/ports/ports-page").then(({ PortsPage }) => ({ default: PortsPage })),
);

const pages = [
  {
    path: "/",
    title: "Overview",
    description: "Your development environment at a glance.",
  },
  {
    path: PROJECTS_PATH,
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

function RouteLoading() {
  return <p role="status" className="text-sm text-muted-foreground">Loading view…</p>;
}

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
                <Suspense fallback={<RouteLoading />}><OverviewPage /></Suspense>
              ) : page.path === PROJECTS_PATH ? (
                <Suspense fallback={<RouteLoading />}><ProjectsPage /></Suspense>
              ) : page.path === "/settings" ? (
                <Suspense fallback={<RouteLoading />}><SettingsPage /></Suspense>
              ) : page.path === "/processes" ? (
                <Suspense fallback={<RouteLoading />}><ProcessesPage /></Suspense>
              ) : page.path === "/ports" ? (
                <Suspense fallback={<RouteLoading />}><PortsPage /></Suspense>
              ) : (
                <PagePlaceholder
                  title={page.title}
                  description={page.description}
                />
              )
            }
          />
        ))}

        <Route path={PROJECT_DETAILS_ROUTE} element={<Suspense fallback={<RouteLoading />}><ProjectDetailsPage /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default App;
