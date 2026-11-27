import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./app.js";
import { ProjectProvider } from "./state/project.js";
import { WorkspaceProvider } from "./router.js";

const root = document.getElementById("root");
if (!root) throw new Error(`missing #root. Fix: serve index.html from apps/studio.`);
createRoot(root).render(
  <StrictMode>
    <WorkspaceProvider>
      <ProjectProvider>
        <App />
      </ProjectProvider>
    </WorkspaceProvider>
  </StrictMode>,
);
