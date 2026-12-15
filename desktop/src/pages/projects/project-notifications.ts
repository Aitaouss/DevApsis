import type { Notification } from "@/components/ui/toast";
import type { ProjectScan } from "@/services/project.service";

export function discoveryNotification(scan: ProjectScan | null): Notification | null {
  if (!scan) return null;
  const count = scan.candidates.length;
  const incomplete = scan.truncated || scan.skipped > 0;
  const results = count === 1 ? "Found 1 project." : `Found ${count} projects.`;
  return {
    title: incomplete ? "Scan incomplete" : count === 0 ? "No projects found" : "Discovery complete",
    type: incomplete ? "warning" : "success",
    description: incomplete ? `${results} See discovery results for scan limits or skipped folders.`
      : count === 0 ? "The scanned folders contained no supported project markers."
      : `${results} Select the ones you want to register.`,
  };
}

export function bulkRegistrationNotification(registered: number, failed: number): Notification {
  if (registered === 0) {
    return {
      type: "error",
      title: "No projects registered",
      description: `Failed: ${failed}. See discovery results for details.`,
    };
  }
  if (failed > 0) {
    return {
      type: "warning",
      title: "Some projects registered",
      description: `Registered: ${registered}. Failed: ${failed}. See discovery results for details.`,
    };
  }
  return {
    type: "success",
    title: "Registration complete",
    description: registered === 1 ? "Added 1 project to your registry." : `Added ${registered} projects to your registry.`,
  };
}
