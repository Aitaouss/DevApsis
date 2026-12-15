import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router";

import { ToastProvider } from "@/components/ui/toast";
import { AppProvider } from "@/providers/app-provider";
import { ThemeProvider } from "@/providers/theme-provider";

import App from "./App";
import "./App.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppProvider>
      <ThemeProvider>
        <ToastProvider>
          <HashRouter>
            <App />
          </HashRouter>
        </ToastProvider>
      </ThemeProvider>
    </AppProvider>
  </React.StrictMode>,
);
