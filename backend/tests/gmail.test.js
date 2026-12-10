import { describe, it, vi, expect } from "vitest";
vi.mock("../src/store.js", () => ({
  env: {},
  User: { findById: async () => ({ email: "me@example.org" }) },
  Mail: {
    findOne: async () => ({
      thread: "t1",
      subject: "Project",
      headers: {
        messageId: "<prior@example.org>",
        from: ["a@example.org"],
        to: ["me@example.org", "b@example.org"],
      },
    }),
  },
  Item: {},
  ai: {},
  opts: {},
  emit: vi.fn(),
}));
vi.mock("../src/auth.js", () => ({ googleClient: vi.fn() }));
import { parseMessage, buildMessage, formatMailHtml, readMailBody } from "../src/gmail.js";
import { simpleParser } from "mailparser";
describe("Gmail MIME adapter", () => {
  it("keeps Bcc on the Gmail submission and preserves Unicode and attachments", async () => {
    const m = await buildMessage("u", {
      to: ["a@example.org"],
      bcc: ["b@example.org"],
      subject: "भुगतान",
      text: "receipt",
      files: [{ name: "t.txt", base64: "aGk=" }],
    });
    const parsed = await simpleParser(Buffer.from(m.raw, "base64url"));
    expect(parsed.bcc.value[0].address).toBe("b@example.org");
    expect(parsed.subject).toBe("भुगतान");
    expect(parsed.attachments[0].content.toString()).toBe("hi");
  });
  it("threads reply-all and excludes the signed-in recipient", async () => {
    const m = await buildMessage("u", {
        mode: "replyAll",
        source: "m1",
        text: "OK",
      }),
      parsed = await simpleParser(Buffer.from(m.raw, "base64url"));
    expect(m.threadId).toBe("t1");
    expect(parsed.inReplyTo).toBe("<prior@example.org>");
    expect(parsed.cc.value.map((a) => a.address)).toEqual(["b@example.org"]);
  });
  it("reads the mocked Gmail raw response and computes a label-independent hash", async () => {
    const raw = Buffer.from(
        "From: T <t@example.org>\r\nSubject: Important\r\n\r\nDue tomorrow",
      ).toString("base64url"),
      data = {
        raw,
        threadId: "t",
        labelIds: ["INBOX"],
        internalDate: "1800000000000",
      };
    const g = { messages: { get: vi.fn().mockResolvedValue({ data }) } };
    const first = await parseMessage(g, "m");
    data.labelIds.push("UNREAD");
    const second = await parseMessage(g, "m");
    expect(second.record.hash).toBe(first.record.hash);
    expect(second.record.body).toContain("Due tomorrow");
    expect(first.record.hasHtml).toBe(false);
  });
  it("keeps formatted mail text and tables while removing external resources", async () => {
    const html = '<h2>Assessment</h2><p style="text-align:center;background-image:url(https://example.test/pixel)">',
      content = html + '<strong>Due Friday</strong></p><table><tr><td>5 PM</td></tr></table>' +
        '<img src="https://example.test/pixel"><form><input name="example"></form>' +
        '<a href="https://example.test/details">Details</a>';
    const raw = Buffer.from("From: tutor@example.test\r\nContent-Type: text/html; charset=utf-8\r\n\r\n" + content).toString("base64url");
    const g = { messages: { get: vi.fn().mockResolvedValue({ data: { raw, internalDate: "1800000000000" } }) } };
    const result = await parseMessage(g, "formatted");
    expect(result.record.hasHtml).toBe(true);
    expect(result.record.body).toContain("Due Friday");
    const formatted = formatMailHtml(result.html);
    expect(formatted).toContain("<strong>Due Friday</strong>");
    expect(formatted).toContain("<table>");
    expect(formatted).toContain("text-align:center");
    expect(formatted).toContain('rel="noopener noreferrer"');
    expect(formatted).not.toMatch(/pixel|background-image|<img|<form|<input/);
  });
  it("recovers nested HTML from Gmail when the raw message has no readable body", async () => {
    const encoded = Buffer.from('<p><strong>Application update</strong></p>').toString("base64url");
    const g = { messages: {
      get: vi.fn().mockResolvedValue({ data: { payload: { mimeType: "multipart/alternative", parts: [
        { mimeType: "text/html", body: { attachmentId: "body" } },
      ] } } }),
      attachments: { get: vi.fn().mockResolvedValue({ data: { data: encoded } }) },
    } };
    const result = await readMailBody(g, "message", { html: null, files: [], record: { body: "" } });
    expect(result.html).toContain("<strong>Application update</strong>");
    expect(g.messages.attachments.get).toHaveBeenCalledWith({ userId: "me", id: "body", messageId: "message" });
  });
  it("uses visible HTML for both display and text when the plain alternative contains unrelated mail", async () => {
    const html = '<p>Join the <strong>AWS Student AI Bootcamp</strong>.</p>' +
      '<a href="https://example.test/register" style="display:inline-block;background:#184274;border-radius:4px">Register now</a>' +
      '<div style="display:none !important"><p>An interview has been scheduled.</p></div>' +
      '<div hidden>Invisible assessment</div><p>Rewards apply after verification.</p>' +
      '&lt;!--Your interview is now scheduled with the assigned interviewer. &lt;select&gt;Other hidden mail';
    const mime = [
      'Content-Type: multipart/alternative; boundary="test"', "",
      '--test', 'Content-Type: text/plain', "", 'You have an assigned interviewer.',
      '--test', 'Content-Type: text/html', "", html, '--test--',
    ].join("\r\n");
    const g = { messages: { get: vi.fn().mockResolvedValue({ data: { raw: Buffer.from(mime).toString("base64url"), internalDate: "1800000000000" } }) } };
    const parsed = await parseMessage(g, "bootcamp");
    const rendered = await readMailBody(g, "bootcamp", parsed);
    for (const content of [rendered.html, rendered.text, parsed.record.body]) {
      expect(content).toContain("AWS Student AI Bootcamp");
      expect(content).toContain("Rewards apply after verification");
      expect(content).not.toMatch(/interview|invisible assessment|hidden mail/i);
    }
    expect(rendered.html).toContain("background:#184274");
    expect(rendered.html).toContain("Register now");
  });
  it("preserves image-only email and enables HTTPS images on request", () => {
    const image = '<img alt="Job alert" src="https://example.test/banner.png">';
    expect(formatMailHtml(image)).toContain('data-mail-image="blocked"');
    expect(formatMailHtml(image)).not.toContain("example.test");
    expect(formatMailHtml(image, { showImages: true })).toContain('src="https://example.test/banner.png"');
    expect(formatMailHtml(image, { showImages: true })).toContain('referrerpolicy="no-referrer"');
  });
  it("keeps the thread and selected attachments when editing a Gmail draft", async () => {
    const original = {
      record: { thread: "t1", headers: { inReplyTo: "<prior@example.org>", references: "<prior@example.org>" } },
      files: [
        { filename: "keep.txt", content: Buffer.from("keep"), contentType: "text/plain" },
        { filename: "remove.txt", content: Buffer.from("remove"), contentType: "text/plain" },
      ],
    };
    const m = await buildMessage("u", {
      to: ["a@example.org"], bcc: ["b@example.org"], text: "edited",
      keepFiles: [0], files: [{ name: "new.txt", base64: "bmV3" }],
    }, { original, allowIncomplete: true });
    const parsed = await simpleParser(Buffer.from(m.raw, "base64url"));
    expect(m.threadId).toBe("t1");
    expect(parsed.inReplyTo).toBe("<prior@example.org>");
    expect(parsed.bcc.value[0].address).toBe("b@example.org");
    expect(parsed.attachments.map(file => file.filename)).toEqual(["keep.txt", "new.txt"]);
  });
  it("allows saving without recipients while requiring them for direct send", async () => {
    await expect(buildMessage("u", { text: "work in progress" }, { allowIncomplete: true })).resolves.toHaveProperty("raw");
    await expect(buildMessage("u", { text: "work in progress" })).rejects.toThrow("Recipient required");
  });
});
