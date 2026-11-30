import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";

describe("createLogger", () => {
  it("includes requestId on every log entry and redacts sensitive fields", () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });

    const log = createLogger({ requestId: "req-abc-123", destination: stream });
    log.info({ password: "secret-password", action: "test" }, "hello");

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed["requestId"]).toBe("req-abc-123");
    expect(parsed["msg"]).toBe("hello");
    expect(parsed["action"]).toBe("test");
    expect(parsed["password"]).toBe("[REDACTED]");
  });
});
