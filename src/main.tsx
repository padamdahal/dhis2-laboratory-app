import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import AppAdapter from "@dhis2/app-adapter";
import { CircularLoader } from "@dhis2/ui";
import d2Config from "../d2.config.js";
import App from "./App";
import { RemoteServerLoginModal } from "./components/RemoteServerLoginModal";
import { parseStandaloneOrderParams } from "./utils/labHelpers";
import {
  fetchDevProxyStatus,
  resolveShellConnection,
  type DevProxyStatus,
} from "./utils/shellConfig";
import "./index.css";

const APP_NAME = d2Config.title || "Laboratory";
const APP_SLUG = d2Config.name || "laboratory";
const APP_VERSION = "1.0.0";

const standaloneParams = parseStandaloneOrderParams(
  typeof window !== "undefined" ? window.location.search : "",
  typeof window !== "undefined" ? window.location.pathname : "/"
);

const configuredApiVersion = import.meta.env.VITE_DHIS2_API_VERSION
  ? Number(import.meta.env.VITE_DHIS2_API_VERSION)
  : undefined;

/**
 * Development App Shell Host:
 * Checks whether the same-origin dev server proxy is connected to a remote DHIS2
 * instance (or local mock). If disconnected, shows the DHIS2 remote server login
 * dialog; once signed in, wraps the app in the official `@dhis2/app-adapter`
 * DHIS2 App Shell so all API & HeaderBar requests go to the target DHIS2 instance.
 */
const DevAppShellHost: React.FC = () => {
  const [proxyStatus, setProxyStatus] = useState<DevProxyStatus | null>(null);
  const [checking, setChecking] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    fetchDevProxyStatus()
      .then((status) => {
        if (!cancelled) setProxyStatus(status);
      })
      .catch(() => {
        if (!cancelled) {
          setProxyStatus({
            mode: "mock",
            targetUrl: "",
            username: "",
            displayName: "",
            serverVersion: "",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f5f7]">
        <CircularLoader />
      </div>
    );
  }

  if (!proxyStatus || proxyStatus.mode === "disconnected") {
    return (
      <RemoteServerLoginModal
        appName={APP_NAME}
        onConnected={(nextStatus) => setProxyStatus(nextStatus)}
      />
    );
  }

  const adapterKey = `${proxyStatus.mode}:${proxyStatus.targetUrl}:${proxyStatus.username}`;

  return (
    <AppAdapter
      key={adapterKey}
      appName={APP_NAME}
      appUrlSlug={APP_SLUG}
      appVersion={APP_VERSION}
      url={window.location.origin}
      apiVersion={configuredApiVersion}
      direction={d2Config.direction || "auto"}
      pwaEnabled={false}
      plugin={standaloneParams.embedded}
    >
      <App devProxyStatus={proxyStatus} />
    </AppAdapter>
  );
};

const ProdAppShellHost: React.FC = () => {
  const connection = resolveShellConnection({
    search: typeof window !== "undefined" ? window.location.search : "",
    pathname: typeof window !== "undefined" ? window.location.pathname : "/",
    origin: typeof window !== "undefined" ? window.location.origin : "",
    isDev: false,
    envBaseUrl: import.meta.env.VITE_DHIS2_BASE_URL,
  });

  return (
    <AppAdapter
      appName={APP_NAME}
      appUrlSlug={APP_SLUG}
      appVersion={APP_VERSION}
      url={connection.url}
      apiVersion={configuredApiVersion}
      direction={d2Config.direction || "auto"}
      pwaEnabled={false}
      plugin={standaloneParams.embedded}
    >
      <App />
    </AppAdapter>
  );
};

const useDevProxyHost = import.meta.env.DEV && !import.meta.env.VITE_DHIS2_BASE_URL;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {useDevProxyHost ? <DevAppShellHost /> : <ProdAppShellHost />}
  </React.StrictMode>
);
