import { it, expect, vi, beforeEach, afterEach } from "vitest";
const m = vi.hoisted(() => ({
  history: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  profile: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  findUser: vi.fn(),
  count: vi.fn(),
  remove: vi.fn(),
  old: vi.fn(),
  write: vi.fn(),
  add: vi.fn(),
}));
vi.mock("googleapis", () => ({
  google: {
    gmail: () => ({
      users: {
        history: { list: m.history },
        messages: { list: m.list, get: m.get },
        getProfile: m.profile,
      },
    }),
  },
}));
vi.mock("../src/auth.js", () => ({ googleClient: vi.fn() }));
vi.mock("../src/store.js", () => ({
  env: { AI_PROVIDER: "ollama", BATCH_SIZE: 20 },
  User: { findById: m.findUser, updateOne: m.update },
  Mail: {
    countDocuments: m.count,
    findOne: () => ({ select: m.old }),
    updateOne: m.write,
    deleteMany: m.remove,
    find: () => ({
      sort: () => ({ skip: () => ({ select: () => ({ lean: () => [] }) }) }),
    }),
  },
  Item: {},
  ai: { add: m.add },
  opts: {},
  emit: vi.fn(),
}));
import { synchronize } from "../src/gmail.js";
const original = "184467440737095516991",
  next = "184467440737095516993";
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-10T08:00:00Z"));
  m.findUser.mockResolvedValue({
    connected: true,
    history: original,
    generation: "g",
    backfilled: true,
    mailWindowZone: "Asia/Kolkata",
    mailBodyVersion: 3,
    mailWindowStart: new Date("2026-12-03T18:30:00Z"),
    save: m.save,
  });
  m.count.mockResolvedValue(0);
});
afterEach(() => vi.restoreAllMocks());
it("resets expired history without treating it as a number", async () => {
  m.history.mockRejectedValue({ code: 404 });
  await synchronize("u");
  expect(m.update).toHaveBeenCalledWith(
    { _id: "u" },
    { history: null, page: null, backfilled: false },
  );
});
it("does not commit a new checkpoint after a failed message fetch", async () => {
  m.history.mockResolvedValue({
    data: {
      history: [{ messagesAdded: [{ message: { id: "m" } }] }],
      historyId: next,
    },
  });
  m.get.mockRejectedValue({ code: 503 });
  await expect(synchronize("u")).rejects.toMatchObject({ code: 503 });
  expect(m.update).not.toHaveBeenCalled();
  expect(m.history.mock.calls[0][0].startHistoryId).toBe(original);
});
it("persists the initial checkpoint and caches the parsed message without queuing analysis", async () => {
  m.findUser.mockResolvedValue({ connected: true, save: m.save });
  m.profile.mockResolvedValue({ data: { historyId: original } });
  m.history.mockResolvedValue({ data: { historyId: next } });
  m.list.mockResolvedValue({ data: { messages: [{ id: "m" }] } });
  m.get.mockResolvedValue({
    data: {
      threadId: "t",
      raw: Buffer.from("Subject: Hello\r\n\r\nMail").toString("base64url"),
      internalDate: String(Date.parse("2026-12-09T08:00:00Z")),
    },
  });
  await synchronize("u");
  expect(m.save.mock.invocationCallOrder[0]).toBeLessThan(
    m.list.mock.invocationCallOrder[0],
  );
  expect(m.add).not.toHaveBeenCalled();
  expect(m.write).toHaveBeenCalledOnce();
  expect(m.update).toHaveBeenCalledWith({ _id: "u" }, { history: next });
  expect(m.remove).toHaveBeenCalledWith({ owner: "u", received: { $lt: new Date("2026-12-03T18:30:00Z") } });
  expect(m.write).toHaveBeenCalledWith({ owner: "u", id: "m" }, expect.objectContaining({
    $set: expect.objectContaining({ expiresAt: new Date("2026-12-15T18:30:00Z") }),
  }), { upsert: true });
  expect(m.list).toHaveBeenCalledWith(expect.objectContaining({ q: "after:" + (Date.parse("2026-12-03T18:30:00Z") / 1000 - 1) }));
});
