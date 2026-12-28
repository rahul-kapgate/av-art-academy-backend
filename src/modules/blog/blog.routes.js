import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { db } from "../../config/database.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import * as v from "./blog.validation.js";
import { createBlogService } from "./blog.service.js";
import { uploadBlogCover } from "./blog-cover.service.js";

export function createBlogRoutes(service, auth = authenticate) {
  const admin = Router(), publicRoutes = Router();
  admin.use(auth, requireRole("admin"));
  const ok = (res, data, status = 200) => res.set("Cache-Control", "no-store").status(status).json({ success: true, data });
  const id = req => v.parse(v.uuid, req.params.id);

  admin.get("/categories", async (req, res) => ok(res, { categories: await service.categories(false) }));
  admin.post("/categories", async (req, res) => ok(res, { category: await service.createCategory(v.parse(v.createCategory, req.body)) }, 201));
  admin.patch("/categories/:id", async (req, res) => ok(res, { category: await service.updateCategory(id(req), v.parse(v.updateCategory, req.body)) }));
  admin.delete("/categories/:id", async (req, res) => { await service.deleteCategory(id(req)); return ok(res, {}); });
  admin.get("/", async (req, res) => ok(res, await service.list(v.parse(v.adminQuery, req.query))));
  admin.post("/", async (req, res) => ok(res, { blog: await service.create(v.parse(v.createBlog, req.body), req.user.id) }, 201));
  admin.get("/:id", async (req, res) => ok(res, await service.adminDetail(id(req))));
  admin.patch("/:id", async (req, res) => ok(res, { blog: await service.update(id(req), v.parse(v.updateBlog, req.body)) }));
  admin.post("/:id/publish", async (req, res) => ok(res, { blog: await service.publish(id(req)) }));
  admin.post("/:id/archive", async (req, res) => ok(res, { blog: await service.archive(id(req)) }));
  admin.put("/:id/courses", async (req, res) => ok(res, { courses: await service.assign(id(req), v.parse(v.assignments, req.body).courseIds) }));

  let active = 0;
  const slot = (req, res, next) => {
    if (active >= 2) throw new AppError("Image uploads busy. Please retry.", 429);
    active++;
    let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    res.once("finish", release); res.once("close", release); next();
  };
  admin.put("/:id/cover", rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: req => req.user.id }),
    slot, express.raw({ type: "image/webp", limit: v.COVER_LIMIT, inflate: false }), async (req, res) => {
      const blogId = id(req);
      await v.validateCover(req.body, req.get("content-type")?.split(";")[0].toLowerCase());
      return ok(res, { blog: await service.cover(blogId, req.body) });
    });

  publicRoutes.get("/categories", async (req, res) => ok(res, { categories: await service.categories(true) }));
  publicRoutes.get("/", async (req, res) => ok(res, await service.list(v.parse(v.publicQuery, req.query), true)));
  // An explicit HEAD avoids materializing article content and related courses
  // when the website only needs to determine the correct HTTP status.
  publicRoutes.head("/:slug", async (req, res) => {
    const slug = v.blogSlug.safeParse(req.params.slug);
    res.set("Cache-Control", "no-store");
    if (!slug.success) return res.status(404).end();
    return res.status(await service.publishedExists(slug.data) ? 200 : 404).end();
  });
  publicRoutes.get("/:slug", async (req, res) => ok(res, await service.publicDetail(v.parse(v.blogSlug, req.params.slug))));
  return { admin, publicRoutes };
}
const routes = createBlogRoutes(createBlogService(db, uploadBlogCover));
export const adminBlogRoutes = routes.admin;
export const publicBlogRoutes = routes.publicRoutes;
