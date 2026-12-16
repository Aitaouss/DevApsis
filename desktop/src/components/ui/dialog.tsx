import { Dialog } from "@base-ui/react/dialog";
import { cn } from "cn";

export function DialogPopup({ className, ...props }: Dialog.Popup.Props) {
  return (
    <Dialog.Popup
      className={cn(
        "fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-dialog border bg-popover p-4 text-popover-foreground shadow-lg",
        className,
      )}
      {...props}
    />
  );
}
