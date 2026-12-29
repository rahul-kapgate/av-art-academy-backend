import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { db } from "../../config/database.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { COURSE_IMAGE_LIMIT } from "../course/admin/course-image.validation.js";
import AppError from "../../utils/AppError.js";
import * as v from "./masterclass.validation.js";
import { createMasterclassService } from "./masterclass.service.js";
import { uploadMasterclassImage } from "./masterclass-image.service.js";

export function createMasterclassRoutes(service, auth = authenticate) {
  const router = Router();
  router.use(auth, requireRole("admin"));
  router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  const id = req => v.parse(v.uuid, req.params.id);
  const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
  router.get("/", async (req, res) => ok(res, await service.list(v.parse(v.adminQuery, req.query))));
  router.post("/", async (req, res) => ok(res, { masterclass: await service.create(v.parse(v.createInput, req.body), req.user.id) }, 201));
  router.get("/:id", async (req, res) => ok(res, { masterclass: await service.detail(id(req)) }));
  router.patch("/:id", async (req, res) => ok(res, { masterclass: await service.update(id(req), v.parse(v.updateInput, req.body)) }));
  router.post("/:id/publish", async (req, res) => ok(res, { masterclass: await service.publish(id(req)) }));
  router.post("/:id/cancel", async (req, res) => ok(res, { masterclass: await service.cancel(id(req)) }));
  router.post("/:id/archive", async (req, res) => ok(res, { masterclass: await service.archive(id(req)) }));
  let active = 0;
  function uploadSlot(req, res, next) {
    if (active >= 2) throw new AppError("Image uploads busy. Please retry.", 429);
    active++;
    let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    res.once("finish", release); res.once("close", release); next();
  }
  router.put("/:id/images/:kind",
    rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: req => req.user.id }),
    uploadSlot, express.raw({ type: "image/webp", limit: COURSE_IMAGE_LIMIT, inflate: false }),
    async (req, res) => ok(res, { masterclass: await service.image(id(req), v.parse(v.imageKind, req.params.kind),
      req.body, req.get("content-type")?.split(";")[0].toLowerCase()) }));
  // The generic app handler prints errors. Do not forward SQL/provider errors
  // containing private meeting or recording URLs.
  router.use((error, req, res, next) => {
    if (error instanceof AppError) return next(error);
    if (error.status === 413) return next(new AppError("Image must be at most 1 MB.", 413));
    if (error.status === 415) return next(new AppError("Only uncompressed WebP uploads are supported.", 415));
    return next(new AppError("Masterclass request failed. Please try again.", 500));
  });
  return router;
}
export default createMasterclassRoutes(createMasterclassService(db, uploadMasterclassImage));
