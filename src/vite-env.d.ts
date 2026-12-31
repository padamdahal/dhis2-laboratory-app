/// <reference types="vite/client" />

declare module "@dhis2/app-adapter" {
  import type React from "react";

  export interface AppAdapterProps {
    appName: string;
    appUrlSlug: string;
    appVersion: string;
    apiVersion?: number;
    url?: string;
    direction?: "ltr" | "rtl" | "auto";
    pwaEnabled?: boolean;
    plugin?: boolean;
    loginApp?: boolean;
    parentAlertsAdd?: (...args: unknown[]) => void;
    showAlertsInPlugin?: boolean;
    onPluginError?: (error: Error) => void;
    clearPluginError?: () => void;
    children?: React.ReactElement;
  }

  const AppAdapter: React.FC<AppAdapterProps>;
  export default AppAdapter;
}

declare module "@dhis2/pwa" {
  export function getBaseUrlByAppName(appName: string): Promise<string | undefined>;
  export function setBaseUrlByAppName(input: { appName: string; baseUrl: string }): Promise<void>;
  export function checkForSWUpdateAndReload(): void;
}
