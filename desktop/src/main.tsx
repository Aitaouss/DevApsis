import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router";

import { AppProvider } from "@/providers/app-provider";
import { ThemeProvider } from "@/providers/theme-provider";

import App from "./App";
import "./App.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppProvider>
      <ThemeProvider>
        <HashRouter>
          <App />
        </HashRouter>
      </ThemeProvider>
    </AppProvider>
  </React.StrictMode>,
);
