import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { allowedMimeTypes, FILE_LIMIT } from "./resource.validation.js";
import * as controller from "./resource.controller.js";
import AppError from "../../utils/AppError.js";

const router = Router();
router.use(authenticate,requireRole("admin"));
router.get("/",controller.list);
router.post("/",controller.create);
// Register static category routes before the resource ID routes.
router.get("/categories",controller.listCategories);
router.post("/categories",controller.createCategory);
router.patch("/categories/assign",controller.bulkCategory);
router.patch("/categories/:id",controller.updateCategory);
router.get("/:id",controller.get);
router.patch("/:id",controller.update);
router.delete("/:id",controller.remove);
router.get("/:id/access",controller.preview);

// Limit the number of buffered admin uploads per process.
let activeUploads = 0;
function uploadSlot(req,res,next) {
  if (activeUploads >= 2) throw new AppError("Uploads busy. Please retry.",429);
  activeUploads++;
  let released = false;
  function release() { if (!released) { released = true; activeUploads--; } }
  res.once("finish",release);
  res.once("close",release);
  next();
}
router.put("/:id/file",rateLimit({windowMs:60000,limit:10,standardHeaders:true,legacyHeaders:false}),
  uploadSlot,express.raw({type:allowedMimeTypes,limit:FILE_LIMIT,inflate:false}),controller.upload);
export default router;
