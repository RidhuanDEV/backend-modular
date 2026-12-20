import { describe, expect, it } from "vitest";
import { endpoints } from "../api/endpoints";
import { LIMITS, newFile } from "../api/schemas";
import { fakeBackend, ID, ok } from "./backend";

const report = new File(["%PDF-1.7"], "report.pdf", {
  type: "application/pdf",
});

function problem(file: File): string | undefined {
  return newFile.safeParse({ file }).error?.issues[0]?.message;
}

describe("file uploads", () => {
  it("sends the file as a form and lets the browser set the content type", async () => {
    const saved = {
      id: ID,
      originalName: "report.pdf",
      mimeType: "application/pdf",
      size: 8,
      createdAt: "2026-01-02T03:04:05Z",
    };
    const { api, session, calls } = fakeBackend({
      "POST /api/upload": () => ok(saved),
    });
    session.start("fresh");
    const reply = await api.call(endpoints.uploads.create, {
      body: { file: report },
    });
    expect(reply.data).toEqual(saved);
    const [call] = calls;
    expect(call?.headers.has("Content-Type")).toBe(false);
    expect(call?.form?.get("file")).toEqual(report);
  });

  it("refuses other types, empty files and large files before sending", () => {
    expect(problem(report)).toBeUndefined();
    expect(problem(new File(["<p>"], "a.html", { type: "text/html" }))).toBe(
      "Choose a PNG, JPEG or PDF file",
    );
    expect(problem(new File([], "a.png", { type: "image/png" }))).toBe(
      "This file is empty",
    );
    const large = new File([new Uint8Array(LIMITS.fileBytes + 1)], "a.png", {
      type: "image/png",
    });
    expect(problem(large)).toBe("Use a file up to 10 MB");
  });
});
