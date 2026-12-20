/// <reference types="vite/client" />
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { App } from "./App";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { ActiveDocumentProvider } from "./context/ActiveDocumentContext";
import "./index.css";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    let isReloading = false;
    const reloadOnce = () => {
      if (isReloading) {
        return;
      }
      isReloading = true;
      window.location.reload();
    };

    const showUpdateToast = (waiting: ServiceWorker) => {
      toast.info("Versi baru PDF Studio tersedia.", {
        id: "sw-update",
        action: {
          label: "Muat Ulang",
          onClick: () => {
            navigator.serviceWorker.addEventListener(
              "controllerchange",
              reloadOnce,
              { once: true },
            );
            waiting.postMessage({ type: "SKIP_WAITING" });
            window.setTimeout(reloadOnce, 250);
          },
        },
      });
    };

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateToast(reg.waiting);
        }
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) {
            return;
          }
          installing.addEventListener("statechange", () => {
            if (
              installing.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              showUpdateToast(installing);
            }
          });
        });
        return reg.update().catch(() => {});
      })
      .catch(() => {});
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <ConfirmProvider>
      <ActiveDocumentProvider>
        <App />
      </ActiveDocumentProvider>
    </ConfirmProvider>
  </StrictMode>,
);
