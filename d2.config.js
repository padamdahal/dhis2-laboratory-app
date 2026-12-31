/**
 * Standard DHIS2 App Platform configuration (d2.config.js)
 * Used when packaging/deploying with @dhis2/cli-app-scripts or build.sh.
 */
const config = {
  type: "app",
  name: "laboratory",
  title: "Laboratory",
  description: "Laboratory workflow for DHIS2 Tracker — worklist, sample collection, result entry, verification, and clinical ordering",
  entryPoints: {
    app: "./src/App.tsx",
  },
  dataStoreNamespace: "laboratory",
  minDHIS2Version: "2.40",
};

export default config;
