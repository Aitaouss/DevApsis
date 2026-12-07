import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferencesStore } from "@/stores/preferences.store";

const themes = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function ThemeSwitcher() {
  const theme = usePreferencesStore((state) => state.theme);
  const setTheme = usePreferencesStore((state) => state.setTheme);

  return (
    <div className="flex gap-2">
      {themes.map((item) => (
        <Button
          key={item.value}
          variant={theme === item.value ? "default" : "outline"}
          onClick={() => setTheme(item.value)}
          aria-pressed={theme === item.value}
        >
          <item.icon className="size-4" />
          {item.label}
        </Button>
      ))}
    </div>
  );
}
