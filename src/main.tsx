import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

const url = import.meta.env.VITE_CONVEX_URL as string | undefined;
const root = createRoot(document.getElementById("root")!);

if (!url) {
  root.render(
    <div className="setup">
      <h1>pokpok</h1>
      <p>
        The database is not connected yet. Set <code>VITE_CONVEX_URL</code> (run <code>npx convex dev</code>) and reload.
      </p>
    </div>,
  );
} else {
  root.render(
    <StrictMode>
      <ConvexProvider client={new ConvexReactClient(url)}>
        <App />
      </ConvexProvider>
    </StrictMode>,
  );
}
