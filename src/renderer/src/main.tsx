// Window entry: apply the saved theme before the first paint, then render.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initTheme } from "./lib/theme";
import { reportWindowFailure } from "./lib/window-errors";
import "./styles/globals.css";

initTheme();

// Spec 47: main logs that the window failed, and where. Never the error itself.
window.addEventListener("error", () => reportWindowFailure("error"));
window.addEventListener("unhandledrejection", () => reportWindowFailure("rejection"));

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
