import { describe, expect, it } from "vite-plus/test";
import { deadlineDisplay, deadlineInputValue, parseDeadline, readDeadlineInput } from "./deadline";

const now = Date.UTC(2030, 0, 1, 12);

function localInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

describe("application deadlines", () => {
  it("interprets legacy naive strings as UTC, and keeps explicit offsets", () => {
    expect(parseDeadline("2030-01-02 12:00:00")?.toISOString()).toBe("2030-01-02T12:00:00.000Z");
    expect(parseDeadline("2030-01-02T07:00:00-05:00")?.toISOString()).toBe(
      "2030-01-02T12:00:00.000Z",
    );
    expect(parseDeadline("not a date")).toBeNull();
  });

  it("loads the deadline in local time and submits the same UTC instant", () => {
    const utc = "2030-01-02T12:34:00.000Z";
    const input = localInput(new Date(utc));
    expect(deadlineInputValue(utc)).toBe(input);
    expect(readDeadlineInput(input, now)).toBe(utc);
  });

  it("clears empty input and rejects invalid or nonfuture time", () => {
    expect(deadlineInputValue(null)).toBe("");
    expect(readDeadlineInput("", now)).toBeNull();
    expect(() => readDeadlineInput("2030-02-31T12:00", now)).toThrow(/valid date and time/);
    expect(() => readDeadlineInput(localInput(new Date(now)), now)).toThrow(/in the future/);
  });

  it("marks the next 48 hours as closing soon, but not already expired deadlines", () => {
    expect(deadlineDisplay(null, now)).toBeNull();
    expect(deadlineDisplay("2030-01-01T12:00:00Z", now)).toMatchObject({
      expired: true,
      closingSoon: false,
    });
    expect(deadlineDisplay("2030-01-03T12:00:00Z", now)).toMatchObject({
      expired: false,
      closingSoon: true,
    });
    expect(deadlineDisplay("2030-01-03T12:00:01Z", now)).toMatchObject({
      expired: false,
      closingSoon: false,
    });
  });
});
