// Disposable synthetic account, using the same HTTP and worker paths as a client.
import assert from "node:assert/strict";
process.loadEnvFile();
const url = "http://localhost:" + process.env.PORT;
let jar = "";
async function call(path, method = "GET", data) {
  const r = await fetch(url + path, {
    method,
    headers: {
      "X-MailPilot": "1",
      Cookie: jar,
      "Content-Type": "application/json",
    },
    body: data && JSON.stringify(data),
  });
  const set = r.headers.getSetCookie();
  if (set.length) jar = set.map((x) => x.split(";")[0]).join("; ");
  if (!r.ok)
    throw Error(path + " returned " + r.status + " " + (await r.text()));
  return r.status === 204 ? null : r.json();
}
await call("/auth/demo", "POST", {});
try {
  assert.equal((await call("/api/me")).demo, true);
  assert.equal((await call("/api/mail")).rows[0].id, "example");
  const { jobId } = await call("/api/ai/analyze", "POST", { id: "example" });
  for (let n = 0; n < 60; n++) {
    const job = await call("/api/jobs/" + jobId);
    if (job.state === "completed") break;
    if (job.state === "failed") throw Error("Demo analysis failed");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const [item] = await call("/api/reminders");
  assert.equal(item.source, "example");
  assert.ok(item.dueAt);
  await call("/api/reminders/" + item._id, "PATCH", { status: "COMPLETED" });
  assert.equal((await call("/api/reminders?group=completed"))[0]._id, item._id);
  console.log(
    "PASS: session, inbox, AI job, evidence-linked reminder and completion.",
  );
} finally {
  await call("/api/account", "DELETE", { confirm: "DELETE" });
}
