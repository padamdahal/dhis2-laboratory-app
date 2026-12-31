declare const config: {
  type: string;
  name: string;
  title: string;
  description?: string;
  direction?: "ltr" | "rtl" | "auto";
  entryPoints?: { app?: string };
  dataStoreNamespace?: string;
  minDHIS2Version?: string;
};

export default config;
