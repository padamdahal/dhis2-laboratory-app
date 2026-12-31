import React from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { MOCK_EVENTS, createDefaultMockData, renderWithDhis2Provider } from "../test-utils";

interface TrackerMutationPayload {
  params?: { importStrategy?: string };
  data?: {
    events?: Array<{
      programStage: string;
      dataValues: Array<{ dataElement: string; value: string }>;
    }>;
  };
}

describe("DHIS2 Laboratory App (CustomDataProvider integration tests)", () => {
  it("loads lab events at startup using the logged-in user orgUnit with ACCESSIBLE mode and lists only order events", async () => {
    const trackerEventsSpy = vi.fn(
      (_type: string, query: { params?: Record<string, string> }) => {
        const stage = query.params?.programStage;
        return {
          events: stage
            ? MOCK_EVENTS.filter((e) => e.programStage === stage)
            : MOCK_EVENTS,
        };
      }
    );

    renderWithDhis2Provider(<App initialSearch="" initialPathname="/" />, {
      data: createDefaultMockData({
        "tracker/events": trackerEventsSpy,
      }),
    });

    // Wait for the worklist table & accessible scope badge to render
    expect(await screen.findByTestId("worklist-view")).toBeInTheDocument();
    expect(screen.getByTestId("orgunit-scope-indicator")).toHaveTextContent(
      "Central PHC (ACCESSIBLE)"
    );

    // Verify tracker/events was queried with ouMode=ACCESSIBLE and without orgUnit=
    await waitFor(() => {
      expect(trackerEventsSpy).toHaveBeenCalled();
    });
    const queries = trackerEventsSpy.mock.calls.map((call) => call[1]?.params);
    expect(queries.length).toBeGreaterThanOrEqual(2);
    queries.forEach((params) => {
      expect(params?.orgUnit).toBeUndefined();
      expect(params?.ouMode).toBe("ACCESSIBLE");
      expect(params?.program).toBe("progEphc001");
    });

    // Only the 2 order events appear as worklist rows (sample evtLab00005 is NOT listed as a row)
    expect(await screen.findByText("Asha Thapa")).toBeInTheDocument();
    expect(await screen.findByText("Nabin Shrestha")).toBeInTheDocument();
    expect(screen.getByText("evtOrd00001")).toBeInTheDocument();
    expect(screen.getByText("evtOrd00004")).toBeInTheDocument();
    expect(screen.queryByText("evtLab00005")).not.toBeInTheDocument();
  });

  it("opens an order and submits a new sample via DHIS2 tracker CREATE mutation", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    renderWithDhis2Provider(<App initialSearch="" initialPathname="/" />, {
      data: createDefaultMockData({
        tracker: trackerMutateSpy,
      }),
    });

    const patientCell = await screen.findByText("Asha Thapa");
    const row = patientCell.closest("tr");
    expect(row).not.toBeNull();

    // Open Asha's order (evtOrd00001) using the row's Open button
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Open" }));
    expect(await screen.findByTestId("order-detail-view")).toBeInTheDocument();

    // Select CBC checkbox and collect sample
    const cbcCheckbox = screen.getByRole("checkbox", { name: /CBC/i });
    await user.click(cbcCheckbox);
    await user.click(screen.getByRole("button", { name: "Collect sample" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });

    const mutation = trackerMutateSpy.mock.calls[0][1];
    expect(mutation.params?.importStrategy).toBe("CREATE");
    const created = mutation.data?.events?.[0];
    expect(created?.programStage).toBe("stgLab00001");
    expect(created?.dataValues).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrdEvt001", value: "evtOrd00001" },
        { dataElement: "deLabOrd001", value: "CBC" },
        { dataElement: "deStatus001", value: "COLLECTED" },
      ])
    );
  });

  it("renders standalone health worker order page from URL query params and posts comma-separated MULTI_TEXT option codes", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    renderWithDhis2Provider(
      <App
        initialPathname="/order.html"
        initialSearch="?teiId=teiPat00001&enrollmentId=enrPat00001&programId=progEphc001&requestedFrom=OPD"
      />,
      {
        data: createDefaultMockData({
          tracker: trackerMutateSpy,
        }),
      }
    );

    expect(await screen.findByTestId("standalone-order-view")).toBeInTheDocument();
    expect(await screen.findByText("Asha Thapa")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /Blood Grouping/i }));
    await user.click(screen.getByRole("checkbox", { name: /Blood Sugar \(RBS\)/i }));
    await user.click(screen.getByRole("button", { name: "Submit lab order" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });

    const mutation = trackerMutateSpy.mock.calls[0][1];
    const orderEvent = mutation.data?.events?.[0];
    expect(orderEvent?.programStage).toBe("stgOrd00001");
    expect(orderEvent?.dataValues).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrders001", value: "Blood Grouping,RBS" },
        { dataElement: "deReqFrm001", value: "OPD" },
      ])
    );
  });
});
