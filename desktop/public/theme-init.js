(() => {
  let theme = "dark";

  try {
    const saved = JSON.parse(
      localStorage.getItem("devapsis-preferences") || "{}",
    );

    theme = saved.state?.theme || "dark";
  } catch {
    theme = "dark";
  }

  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;

  document.documentElement.classList.toggle("dark", resolved === "dark");

  document.documentElement.style.colorScheme = resolved;
})();
