import { Router } from "express";
import AppError from "../../utils/AppError.js";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { parse, parseId } from "../resources/resource.validation.js";
import * as service from "./learning.service.js";

export const learningRoutes = Router();
learningRoutes.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

const ok = (res, data) => res.json({ success: true, data });
const slug = z.string().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const mode = z.enum(["view", "download"]).default("view");

learningRoutes.get("/by-slug/:slug", async (req, res) =>
  ok(res, await service.requireLearningAccess(req.user.id, { slug: parse(slug, req.params.slug) })));
learningRoutes.get("/:courseId/modules", async (req, res) =>
  ok(res, await service.requireLearningAccess(req.user.id, { id: parseId(req.params.courseId) })));
learningRoutes.get("/:courseId/resources", async (req, res) =>
  ok(res, await service.listResources(req.user.id, parseId(req.params.courseId))));
learningRoutes.get("/:courseId/resources/:resourceId/access", async (req, res) =>
  ok(res, await service.resourceAccess(req.user.id, parseId(req.params.courseId),
    parseId(req.params.resourceId), parse(mode, req.query.mode))));


// Bound peak memory while reading existing (maximum 10 MiB) resources.
let activeReads = 0;
learningRoutes.get("/:courseId/resources/:resourceId/file", async (req, res) => {
  if (activeReads >= 3) throw new AppError("Resource viewer is busy. Please retry.", 429);
  activeReads++;
  let released = false, readFinished = false, responseFinished = false;
  const release = () => {
    if (!released && readFinished && responseFinished) { released = true; activeReads--; }
  };
  const finishResponse = () => { responseFinished = true; release(); };
  res.once("finish", finishResponse);
  res.once("close", finishResponse);
  try {
    const file = await service.resourceFile(req.user.id, parseId(req.params.courseId), parseId(req.params.resourceId));
    if (res.destroyed) return;
    res.set({
      "Content-Type": file.mimeType,
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    }).send(file.bytes);
  } finally {
    readFinished = true;
    release();
  }
});
