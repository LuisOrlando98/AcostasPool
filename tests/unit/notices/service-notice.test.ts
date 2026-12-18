import { describe, expect, it } from "vitest";
import {
  buildServiceNoticeEmail,
  personalizeNoticeText,
  readServiceNoticePayload,
  SERVICE_NOTICE_MESSAGE_MAX,
  SERVICE_NOTICE_SUBJECT_MAX,
  validateServiceNotice,
} from "@/lib/notices/service-notice";

describe("validateServiceNotice", () => {
  it("trims and collapses the subject to one line", () => {
    const result = validateServiceNotice({
      subject: "  Rain \n today ",
      message: " Line 1\r\nLine 2 ",
    });
    expect(result).toEqual({
      ok: true,
      notice: { subject: "Rain today", message: "Line 1\nLine 2" },
    });
  });

  it("rejects empty or oversized fields", () => {
    expect(validateServiceNotice({ subject: " ", message: "x" })).toEqual({
      ok: false,
      error: "subject",
    });
    expect(
      validateServiceNotice({ subject: "a".repeat(SERVICE_NOTICE_SUBJECT_MAX + 1), message: "x" })
    ).toEqual({ ok: false, error: "subject" });
    expect(validateServiceNotice({ subject: "x", message: 42 })).toEqual({
      ok: false,
      error: "message",
    });
    expect(
      validateServiceNotice({ subject: "x", message: "a".repeat(SERVICE_NOTICE_MESSAGE_MAX + 1) })
    ).toEqual({ ok: false, error: "message" });
  });
});

describe("personalizeNoticeText", () => {
  it("replaces every name token, tolerating spaces and case", () => {
    expect(
      personalizeNoticeText("Hola {{customer_name}} / {{ CUSTOMER_NAME }}", " Ana Perez ")
    ).toBe("Hola Ana Perez / Ana Perez");
  });
});

describe("readServiceNoticePayload", () => {
  it("returns null for payloads without content", () => {
    expect(readServiceNoticePayload(null)).toBeNull();
    expect(readServiceNoticePayload({ subject: "x" })).toBeNull();
    expect(readServiceNoticePayload(["x"])).toBeNull();
  });

  it("reads subject, message and broadcast id", () => {
    expect(
      readServiceNoticePayload({ subject: "S", message: "M", broadcastId: "b1", other: 1 })
    ).toEqual({ subject: "S", message: "M", broadcastId: "b1" });
  });
});

describe("buildServiceNoticeEmail", () => {
  it("escapes the content and keeps line breaks", () => {
    const email = buildServiceNoticeEmail({
      subject: "Rain <today>",
      message: "Hello <b>Ana</b>\nSecond line\n\nNew paragraph",
      locale: "EN",
      portalUrl: "https://example.com/client",
    });
    expect(email.subject).toBe("Rain <today>");
    expect(email.html).toContain("Rain &lt;today&gt;");
    expect(email.html).toContain("Hello &lt;b&gt;Ana&lt;/b&gt;<br />Second line");
    expect(email.html).not.toContain("<b>Ana</b>");
    expect(email.html).toContain('href="https://example.com/client"');
    expect(email.text).toContain("View in my portal: https://example.com/client");
  });

  it("uses Spanish chrome for Spanish customers", () => {
    const email = buildServiceNoticeEmail({ subject: "S", message: "M", locale: "ES" });
    expect(email.html).toContain("Aviso de servicio");
    expect(email.text).toBe("M");
  });
});
