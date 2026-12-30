import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { db } from "../../config/database.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { createStoreService } from "./store.service.js";
import { uploadProductImage } from "./store-image.service.js";
import * as v from "./store.validation.js";

export function createStoreRoutes(service, auth = authenticate) {
  const admin = Router(), publicRoutes = Router();
  admin.use(auth, requireRole("admin"));
  const ok = (res, data, code = 200) => res.set("Cache-Control", "no-store").status(code).json({ success: true, data });
  const id = req => v.parse(v.uuid, req.params.id);
  admin.get("/analytics", async (req, res) => ok(res, await service.analytics()));
  admin.get("/categories", async (req, res) => ok(res, { categories: await service.categories() }));
  admin.post("/categories", async (req, res) => ok(res, { category: await service.createCategory(v.parse(v.createCategory, req.body)) }, 201));
  admin.patch("/categories/:id", async (req, res) => ok(res, { category: await service.updateCategory(id(req), v.parse(v.updateCategory, req.body)) }));
  admin.delete("/categories/:id", async (req, res) => ok(res, await service.deleteCategory(id(req))));
  admin.get("/", async (req, res) => ok(res, await service.list(v.parse(v.adminQuery, req.query))));
  admin.post("/", async (req, res) => ok(res, { product: await service.create(v.parse(v.createProduct, req.body), req.user.id) }, 201));
  admin.get("/:id", async (req, res) => ok(res, { product: await service.detail(id(req)) }));
  admin.patch("/:id", async (req, res) => ok(res, { product: await service.update(id(req), v.parse(v.updateProduct, req.body)) }));
  let active = 0;
  const slot = (req,res,next) => {
    if (active >= 2) throw new AppError("Image uploads busy. Please retry.", 429);
    active++;
    let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    res.once("finish", release); res.once("close", release); next();
  };
  admin.put("/:id/image", rateLimit({ windowMs: 60000, limit: 10, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }),
    slot, express.raw({ type: "image/webp", limit: v.IMAGE_LIMIT, inflate: false }), async (req,res) => {
      await v.validateProductImage(req.body, req.get("content-type")?.split(";")[0].toLowerCase());
      return ok(res, { product: await service.image(id(req), req.body) });
    });
  publicRoutes.get("/categories", async (req,res) => ok(res, { categories: await service.categories(true) }));
  publicRoutes.get("/", async (req,res) => ok(res, await service.list(v.parse(v.publicQuery, req.query), true)));
  publicRoutes.get("/:id", async (req,res) => ok(res, { product: await service.detail(id(req), true) }));
  publicRoutes.post("/:id/click", rateLimit({ windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false,
    handler: (req,res) => res.status(429).json({ success:false,message:"Too many requests. Wait a minute and try again." }) }),
    async (req,res) => {
      v.parse(v.emptyBody, req.body ?? {});
      return ok(res, await service.click(id(req)));
    });
  return { admin, publicRoutes };
}
const routes = createStoreRoutes(createStoreService(db, uploadProductImage));
export const adminStoreRoutes = routes.admin;
export const publicStoreRoutes = routes.publicRoutes;
