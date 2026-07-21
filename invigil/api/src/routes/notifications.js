import { Router } from "express";
import { db } from "../db.js";
import { authenticate } from "../auth.js";

const router = Router();
router.use(authenticate);

router.get("/", (req, res) => {
  const items = db.filter("notifications", (n) => n.userId === req.user.id)
    .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt));
  res.json(items);
});

router.patch("/:id/read", (req, res) => {
  const n = db.find("notifications", (x) => x.id === req.params.id && x.userId === req.user.id);
  if (!n) return res.status(404).json({ error: "Notification not found" });
  res.json(db.update("notifications", n.id, { read: true }));
});

router.post("/mark-all-read", (req, res) => {
  const items = db.filter("notifications", (n) => n.userId === req.user.id && !n.read);
  items.forEach((n) => db.update("notifications", n.id, { read: true }));
  res.json({ marked: items.length });
});

export default router;
