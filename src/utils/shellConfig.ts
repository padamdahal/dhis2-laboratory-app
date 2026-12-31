import { setBaseUrlByAppName } from "@dhis2/pwa";

export interface DevProxyStatus {
  mode: "disconnected" | "remote" | "mock";
  targetUrl: string;
  username: string;
  displayName: string;
  serverVersion: string;
}

export interface ShellConnectionOptions {
  search: string;
  pathname: string;
  origin: string;
  isDev: boolean;
  envBaseUrl?: string;
  storedBaseUrl?: string | null;
}

export interface ResolvedShellConnection {
  /**
   * URL passed to `@dhis2/app-adapter`.
   * When `undefined`, `@dhis2/app-adapter` loads the saved DHIS2 server from
   * IndexedDB / `localStorage.DHIS2_BASE_URL` or displays the official DHIS2
   * App Shell LoginModal.
   */
  url: string | undefined;
  forceLogin: boolean;
  usingCustomServer: boolean;
}

/**
 * Resolves how `@dhis2/app-adapter` (DHIS2 App Shell) connects to DHIS2.
 */
export function resolveShellConnection(options: ShellConnectionOptions): ResolvedShellConnection {
  const params = new URLSearchParams(options.search || "");
  const forceLogin = params.get("shellLogin") === "1";
  const queryUrl = (params.get("dhis2Url") || params.get("server") || "").trim().replace(/\/$/, "");
  const envUrl = (options.envBaseUrl || "").trim().replace(/\/$/, "");
  const storedUrl = (options.storedBaseUrl || "").trim().replace(/\/$/, "");

  if (forceLogin) {
    return { url: undefined, forceLogin: true, usingCustomServer: false };
  }

  if (queryUrl) {
    return { url: queryUrl, forceLogin: false, usingCustomServer: queryUrl !== options.origin };
  }

  if (envUrl) {
    return { url: envUrl, forceLogin: false, usingCustomServer: envUrl !== options.origin };
  }

  if (options.isDev) {
    if (storedUrl && storedUrl !== options.origin) {
      return { url: undefined, forceLogin: false, usingCustomServer: true };
    }
    return { url: options.origin, forceLogin: false, usingCustomServer: false };
  }

  const appPathMatch = (options.pathname || "").match(/^(.*)\/api\/apps\/[^/]+/);
  if (appPathMatch) {
    return {
      url: `${options.origin}${appPathMatch[1]}`,
      forceLogin: false,
      usingCustomServer: false,
    };
  }

  return { url: options.origin, forceLogin: false, usingCustomServer: false };
}

export async function fetchDevProxyStatus(): Promise<DevProxyStatus> {
  const res = await fetch("/dev-proxy/status", { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as DevProxyStatus;
}

export async function connectRemoteDhis2Server(payload: {
  targetUrl: string;
  username: string;
  password: string;
}): Promise<DevProxyStatus> {
  const res = await fetch("/dev-proxy/connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<DevProxyStatus> & {
    message?: string;
  };
  if (!res.ok) {
    throw new Error(body.message || `Failed to connect (HTTP ${res.status})`);
  }
  return {
    mode: "remote",
    targetUrl: body.targetUrl || payload.targetUrl,
    username: body.username || payload.username,
    displayName: body.displayName || payload.username,
    serverVersion: body.serverVersion || "",
  };
}

export async function enableLocalMockServer(): Promise<DevProxyStatus> {
  const res = await fetch("/dev-proxy/use-mock", {
    method: "POST",
    credentials: "same-origin",
  });
  if (!res.ok) {
    throw new Error(`Failed to enable local mock server (HTTP ${res.status})`);
  }
  return {
    mode: "mock",
    targetUrl: "",
    username: "lab.tech",
    displayName: "Lab Technician",
    serverVersion: "2.41.1",
  };
}

/**
 * Disconnects the current DHIS2 App Shell dev proxy session and reopens the
 * remote DHIS2 server login modal.
 */
export async function openAppShellServerSwitcher(appName: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await fetch("/dev-proxy/disconnect", { method: "POST", credentials: "same-origin" });
  } catch {
    // Ignore if running outside dev server
  }
  try {
    window.localStorage.removeItem("DHIS2_BASE_URL");
    await setBaseUrlByAppName({ appName, baseUrl: "" });
  } catch {
    // Ignore storage cleanup errors
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("dhis2Url");
  url.searchParams.delete("server");
  url.searchParams.delete("shellLogin");
  window.location.assign(url.toString());
}

/**
 * Switches the DHIS2 App Shell dev server directly to the built-in local mock API.
 */
export async function resetToLocalDevServer(appName: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await enableLocalMockServer();
  } catch {
    // Ignore if running outside dev server
  }
  try {
    window.localStorage.removeItem("DHIS2_BASE_URL");
    await setBaseUrlByAppName({ appName, baseUrl: "" });
  } catch {
    // Ignore storage cleanup errors
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("shellLogin");
  url.searchParams.delete("dhis2Url");
  url.searchParams.delete("server");
  window.location.assign(url.toString());
}
