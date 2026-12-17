import "../content/overlay.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PopupApp } from "./App.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
