import type { ReactNode } from "react";
import { Toast } from "@base-ui/react/toast";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const appearance = {
  success: { Icon: CircleCheck, className: "text-primary" },
  warning: {
    Icon: CircleAlert,
    className: "text-amber-700 dark:text-amber-400",
  },
  error: { Icon: CircleAlert, className: "text-destructive" },
  info: { Icon: Info, className: "text-muted-foreground" },
};

type ToastType = keyof typeof appearance;

export interface Notification {
  title: string;
  description?: string;
  type: ToastType;
}

export function useToast() {
  const { add } = Toast.useToastManager();
  return (notification: Notification) =>
    add({
      ...notification,
      priority: notification.type === "error" ? "high" : "low",
      timeout:
        notification.type === "warning" || notification.type === "error"
          ? 10000
          : 6000,
    });
}

function ToastViewport() {
  const { toasts } = Toast.useToastManager();

  return (
    <Toast.Portal>
      <Toast.Viewport
        aria-label="Notifications"
        className="pointer-events-none fixed right-3 bottom-11 z-[100] grid w-[min(20rem,calc(100vw-1.5rem))] gap-2 rounded-toast focus-visible:outline-2 focus-visible:outline-ring"
      >
        {toasts.map((toast) => {
          const { Icon, className } =
            appearance[toast.type as ToastType] ?? appearance.info;
          return (
            <Toast.Root
              key={toast.id}
              toast={toast}
              className="pointer-events-auto rounded-toast border border-border bg-popover text-popover-foreground shadow-md data-[limited]:hidden data-[ending-style]:hidden"
            >
              <Toast.Content className="grid grid-cols-[1rem_minmax(0,1fr)_1.5rem] items-center gap-x-2.5 px-3 py-2">
                <Icon aria-hidden="true" className={`size-4 ${className}`} />
                <div>
                  <Toast.Title className="break-words text-sm font-normal leading-5" />
                  {toast.description && (
                    <Toast.Description className="break-words text-xs leading-4 text-muted-foreground" />
                  )}
                </div>
                <Toast.Close
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Dismiss notification"
                    />
                  }
                >
                  <X aria-hidden="true" />
                </Toast.Close>
              </Toast.Content>
            </Toast.Root>
          );
        })}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider limit={3}>
      {children}
      <ToastViewport />
    </Toast.Provider>
  );
}
