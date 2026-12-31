import { describe, expect, it } from "vitest";
import { resolveShellConnection } from "../utils/shellConfig";

describe("DHIS2 App Shell connection resolution", () => {
  it("defaults to local dev origin when no override or custom server is stored", () => {
    const res = resolveShellConnection({
      search: "",
      pathname: "/",
      origin: "http://localhost:3000",
      isDev: true,
      envBaseUrl: "",
      storedBaseUrl: null,
    });
    expect(res).toEqual({
      url: "http://localhost:3000",
      forceLogin: false,
      usingCustomServer: false,
    });
  });

  it("returns undefined url when ?shellLogin=1 so AppAdapter displays the official DHIS2 LoginModal", () => {
    const res = resolveShellConnection({
      search: "?shellLogin=1",
      pathname: "/",
      origin: "http://localhost:3000",
      isDev: true,
      envBaseUrl: "https://play.im.dhis2.org/stable-2-41-3",
      storedBaseUrl: "https://play.im.dhis2.org/stable-2-41-3",
    });
    expect(res).toEqual({
      url: undefined,
      forceLogin: true,
      usingCustomServer: false,
    });
  });

  it("defers to AppAdapter stored server when developer previously signed into an external DHIS2 server", () => {
    const res = resolveShellConnection({
      search: "",
      pathname: "/",
      origin: "http://localhost:3000",
      isDev: true,
      envBaseUrl: "",
      storedBaseUrl: "https://play.im.dhis2.org/stable-2-41-3",
    });
    expect(res).toEqual({
      url: undefined,
      forceLogin: false,
      usingCustomServer: true,
    });
  });

  it("connects directly when ?dhis2Url query parameter is provided", () => {
    const res = resolveShellConnection({
      search: "?dhis2Url=https://play.im.dhis2.org/stable-2-41-3/",
      pathname: "/",
      origin: "http://localhost:3000",
      isDev: true,
    });
    expect(res).toEqual({
      url: "https://play.im.dhis2.org/stable-2-41-3",
      forceLogin: false,
      usingCustomServer: true,
    });
  });

  it("derives DHIS2 instance root automatically when deployed under /api/apps/<slug>", () => {
    const res = resolveShellConnection({
      search: "",
      pathname: "/ephc/api/apps/laboratory/index.html",
      origin: "https://dhis2.health.gov",
      isDev: false,
    });
    expect(res).toEqual({
      url: "https://dhis2.health.gov/ephc",
      forceLogin: false,
      usingCustomServer: false,
    });
  });
});
