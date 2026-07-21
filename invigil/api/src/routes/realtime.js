import { Router } from "express";
import { verifyToken } from "../auth.js";
import { subscribe } from "../realtime.js";

const router = Router();

function sseAuth(req, res, next) {
  const token = req.query.token || (req.headers.authorization || "").replace("Bearer ", "");
  const payload = token && verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Not authenticated" });
  req.user = { id: payload.sub, role: payload.role };
  next();
}

function openStream(req, res, channels) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (payload) => {
    res.write(`event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`);
  };

  send({ event: "connected", data: { channels } });

  const handlers = channels.map((ch) => {
    const fn = (msg) => send(msg);
    const unsub = subscribe(ch, fn);
    return unsub;
  });

  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);

  req.on("close", () => {
    clearInterval(heartbeat);
    handlers.forEach((off) => off());
  });
}

router.get("/session/:id", sseAuth, (req, res) => {
  openStream(req, res, [`session:${req.params.id}`]);
});

router.get("/attempt/:id", sseAuth, (req, res) => {
  openStream(req, res, [`attempt:${req.params.id}`]);
});

router.get("/user/me", sseAuth, (req, res) => {
  openStream(req, res, [`user:${req.user.id}`]);
});

export default router;
