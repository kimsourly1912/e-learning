import { describe, expect, it } from "vitest";
import { clockOffset, formatClock, secondsLeft } from "~/features/learn/utils/exam-clock";

describe("exam countdown", () => {
  it("counts down on the server's clock, whatever the device clock says", () => {
    // The device is 5 minutes behind the server.
    const offset = clockOffset({ serverNow: 1_000_000 + 300_000, deviceNow: 1_000_000 });
    expect(offset).toBe(300_000);
    const deadlineAt = 1_000_000 + 300_000 + 60_000;
    expect(secondsLeft({ deadlineAt, offset, deviceNow: 1_000_000 })).toBe(60);
    expect(secondsLeft({ deadlineAt, offset, deviceNow: 1_000_000 + 59_001 })).toBe(1);
    expect(secondsLeft({ deadlineAt, offset, deviceNow: 1_000_000 + 60_000 })).toBe(0);
    expect(secondsLeft({ deadlineAt, offset, deviceNow: 1_000_000 + 90_000 })).toBe(0);
  });

  it("shows m:ss, and h:mm:ss from one hour", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(600)).toBe("10:00");
    expect(formatClock(3600 + 61)).toBe("1:01:01");
  });
});
