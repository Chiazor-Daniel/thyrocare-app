import { describe, expect, it, vi } from "vitest";
import { eventsSince, listenerCount, publish, subscribe } from "@/lib/events";

describe("live-update bus", () => {
  it("delivers to the patient's listeners only and stops after unsubscribe", () => {
    const patient = vi.fn();
    const clinician = vi.fn();
    const offPatient = subscribe(1, patient);
    const offClinician = subscribe(3, clinician);
    publish(1, "checkin");
    expect(patient).toHaveBeenCalledTimes(1);
    expect(patient.mock.calls[0][0]).toMatchObject({ type: "checkin" });
    expect(clinician).not.toHaveBeenCalled();
    offPatient();
    offClinician();
    publish(1, "checkin");
    expect(patient).toHaveBeenCalledTimes(1);
    expect(listenerCount()).toBe(0);
  });

  it("reaches a listener that just lost access through the extra list", () => {
    const removed = vi.fn();
    const off = subscribe(99, removed);
    publish(1, "access", [99]);
    expect(removed).toHaveBeenCalledWith(expect.objectContaining({ type: "access" }));
    off();
  });

  it("persists a frame that another process can tail", () => {
    const before = eventsSince(3, 0).lastId;
    publish(2, "lab");
    const tail = eventsSince(3, before);
    expect(tail.events).toEqual([expect.objectContaining({ type: "lab" })]);
    expect(tail.lastId).toBeGreaterThan(before);
  });

  it("survives a throwing listener", () => {
    const off = subscribe(1, () => {
      throw new Error("stream closed");
    });
    expect(() => publish(1, "dose")).not.toThrow();
    off();
  });
});
