import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { ProjectProvider } from "./state/project.js";

const root = document.getElementById("root");
if (!root) throw new Error(`missing #root. Fix: serve index.html from apps/studio.`);
createRoot(root).render(
  <StrictMode>
    <ProjectProvider>
      <App />
    </ProjectProvider>
  </StrictMode>,
);
