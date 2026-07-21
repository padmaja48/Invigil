import express from "express";
import cors from "cors";
import authRoutes from "./src/routes/auth.js";
import examRoutes from "./src/routes/exams.js";
import sessionRoutes from "./src/routes/sessions.js";
import attemptRoutes from "./src/routes/attempts.js";
import proctoringRoutes from "./src/routes/proctoring.js";
import resultRoutes from "./src/routes/results.js";
import orgRoutes from "./src/routes/organizations.js";
import questionBankRoutes from "./src/routes/questionBank.js";
import gradingRoutes from "./src/routes/grading.js";
import complianceRoutes from "./src/routes/compliance.js";
import identityRoutes from "./src/routes/identity.js";
import integrationRoutes from "./src/routes/integrations.js";
import notificationRoutes from "./src/routes/notifications.js";
import realtimeRoutes from "./src/routes/realtime.js";
import { sessionConcurrency } from "./src/utils.js";
import { startWebhookWorker } from "./src/webhooks.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.get("/health", (req, res) => res.json({ ok: true, service: "invigil-api", version: "1.0.0" }));
app.get("/health/concurrency", (req, res) => {
  const conc = sessionConcurrency();
  res.json({ ok: true, ...conc, capacityHeadroom: "admission-controlled per session" });
});

app.use("/api/auth", authRoutes);
app.use("/api/organizations", orgRoutes);
app.use("/api/question-bank", questionBankRoutes);
app.use("/api/exams", examRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/attempts", attemptRoutes);
app.use("/api/proctoring", proctoringRoutes);
app.use("/api/results", resultRoutes);
app.use("/api/grading", gradingRoutes);
app.use("/api/compliance", complianceRoutes);
app.use("/api/identity", identityRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/realtime", realtimeRoutes);

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ error: "Request body is not valid JSON" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body is too large" });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Invigil API listening on http://localhost:${PORT}`);
  startWebhookWorker();
});
