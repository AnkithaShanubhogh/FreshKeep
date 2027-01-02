import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "@fontsource/nunito/900.css";
import "@fontsource/noto-sans-kannada/400.css";
import "@fontsource/noto-sans-kannada/600.css";
import "@fontsource/noto-sans-kannada/700.css";
import "./styles.css";
import "./styles-shell.css";
import "./styles-dashboard.css";
import "./styles-returns.css";
import "./styles-pages.css";
import "./styles-donations.css";
import App from "./App";

registerSW({ immediate: true });

// Number inputs change their value on mouse-wheel scroll while focused, which
// causes accidental quantity/cost edits when a user scrolls a long form.
// Releasing focus on wheel keeps scrolling safe without blocking typing.
document.addEventListener(
  "wheel",
  (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === "number" && document.activeElement === target) {
      target.blur();
    }
  },
  { capture: true, passive: true },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
