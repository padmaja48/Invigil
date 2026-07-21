// Delivers queued webhook payloads (best-effort HTTP POST).
import { createHmac } from "node:crypto";
import { db } from "./db.js";

export function startWebhookWorker(intervalMs = 5000) {
  setInterval(async () => {
    const queued = db.filter("webhookDeliveries", (d) => d.status === "queued").slice(0, 10);
    for (const delivery of queued) {
      const hook = db.find("webhooks", (w) => w.id === delivery.webhookId);
      if (!hook?.active) {
        db.update("webhookDeliveries", delivery.id, { status: "skipped", deliveredAt: new Date().toISOString() });
        continue;
      }
      try {
        const body = JSON.stringify({ event: delivery.event, payload: delivery.payload, at: delivery.at });
        const sig = createHmac("sha256", hook.secret || "").update(body).digest("hex");
        const res = await fetch(hook.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Invigil-Signature": sig },
          body,
          signal: AbortSignal.timeout(8000)
        });
        db.update("webhookDeliveries", delivery.id, {
          status: res.ok ? "delivered" : "failed",
          httpStatus: res.status,
          deliveredAt: new Date().toISOString()
        });
      } catch (err) {
        db.update("webhookDeliveries", delivery.id, {
          status: "failed",
          error: String(err.message || err),
          deliveredAt: new Date().toISOString()
        });
      }
    }
  }, intervalMs);
}
