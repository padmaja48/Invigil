import express from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

const API_TARGET = process.env.API_TARGET || "http://localhost:4000";

app.use("/api", express.raw({ type: "*/*", limit: "10mb" }), async (req, res) => {
  const url = API_TARGET + "/api" + req.url;
  try {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers["content-length"];
    const hasBody = !["GET", "HEAD"].includes(req.method);
    const upstream = await fetch(url, {
      method: req.method,
      headers,
      body: hasBody && req.body?.length ? req.body : undefined
    });

    res.status(upstream.status);
    const ct = upstream.headers.get("content-type") || "";
    upstream.headers.forEach((v, k) => {
      if (!["content-encoding", "transfer-encoding", "content-length"].includes(k)) res.setHeader(k, v);
    });

    // Stream SSE without buffering (required for real-time LMS updates)
    if (ct.includes("text/event-stream") && upstream.body) {
      Readable.fromWeb(upstream.body).pipe(res);
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(502).json({ error: "The exam service is unreachable. Is the API running on " + API_TARGET + "?" });
  }
});

app.use(express.static(join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(join(__dirname, "public", "enterprise-redirect.html")));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Invigil LEGACY web on http://localhost:${PORT} (use npm run dev at repo root for enterprise UI on :3000)`);
});
