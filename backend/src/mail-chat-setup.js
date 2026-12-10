import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { embeddingModel } from "./mail-chat-index.js";
import { env } from "./store.js";

const base = "http://127.0.0.1:11434";

export async function ensureEmbeddingService() {
  if (env.MAIL_CHAT_OLLAMA_URL || env.MAIL_CHAT_AUTOSTART === "false") return;
  const connect = () => fetch(base + "/api/tags", { signal: AbortSignal.timeout(1000) })
    .then(response => response.ok ? response.json() : null).catch(() => null);
  let tags = await connect();
  if (!tags) {
    const executable = process.platform === "win32" && env.LOCALAPPDATA
      ? join(env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe") : "ollama";
    const processRef = spawn(executable, ["serve"], {
      env: { ...env, OLLAMA_HOST: "127.0.0.1:11434", OLLAMA_MODELS: resolve(".chat-models") },
      detached: true, windowsHide: true, stdio: "ignore",
    });
    let unavailable = false;
    processRef.once("error", () => { unavailable = true; });
    processRef.unref();
    for (let i = 0; i < 20 && !tags && !unavailable; i++) {
      await delay(750);
      tags = await connect();
    }
  }
  if (!tags) return;
  const model = embeddingModel();
  const tag = model.includes(":") ? model : model + ":latest";
  if (tags.models?.some(item => item.name === tag)) return;
  const response = await fetch(base + "/api/pull", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: false }), signal: AbortSignal.timeout(240000),
  });
  if (!response.ok) throw Error("Local embedding model setup failed.");
}
