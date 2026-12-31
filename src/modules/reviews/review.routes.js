import { Router } from "express";
import { z } from "zod";
import { db } from "../../config/database.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { createReviewService } from "./review.service.js";
const uuid=z.uuid();
const status=z.enum(["pending","approved","rejected"]);
const pagination=z.object({page:z.coerce.number().int().min(1).max(10000).default(1),limit:z.coerce.number().int().min(1).max(50).default(12)}).strict();
const adminQuery=pagination.extend({courseId:uuid.optional(),status:status.optional(),rating:z.coerce.number().int().min(1).max(5).optional(),
  home:z.enum(["true","false"]).transform(v=>v==="true").optional(),search:z.string().trim().max(100).optional()});
const body=z.object({rating:z.number().int().min(1).max(5),reviewText:z.string().trim().min(1).max(2000)}).strict();
const version=z.iso.datetime({precision:3});
const moderation=z.object({status,expectedUpdatedAt:version,rejectionReason:z.string().trim().max(1000).optional()}).strict()
  .refine(v=>v.status==="rejected" || !v.rejectionReason,"Reason is only allowed when rejecting.");
const feature=z.object({showOnHome:z.boolean(),expectedUpdatedAt:version}).strict();
const remove=z.object({expectedUpdatedAt:version}).strict();
function parse(schema,value){const p=schema.safeParse(value);if(!p.success)throw new AppError(p.error.issues[0].message,400);return p.data;}
const send=(res,data,code=200)=>res.set("Cache-Control","no-store").status(code).json({success:true,data});
export function createReviewRoutes(service,auth=authenticate) {
  const home=Router(),course=Router({mergeParams:true}),student=Router({mergeParams:true}),admin=Router();
  const cid=req=>parse(uuid,req.params.courseId), id=req=>parse(uuid,req.params.id);
  home.get("/",async(req,res)=>send(res,await service.home(parse(pagination,req.query))));
  course.get("/",async(req,res)=>send(res,await service.byCourse(cid(req),parse(pagination,req.query))));
  course.get("/summary",async(req,res)=>send(res,await service.summary(cid(req))));
  student.use(auth,requireRole("user"));
  student.get("/",async(req,res)=>send(res,await service.mine(req.user.id,cid(req))));
  student.post("/",async(req,res)=>send(res,{review:await service.create(req.user.id,cid(req),parse(body,req.body))},201));
  student.patch("/",async(req,res)=>send(res,{review:await service.update(req.user.id,cid(req),parse(body,req.body))}));
  student.delete("/",async(req,res)=>send(res,await service.remove(req.user.id,cid(req))));
  admin.use(auth,requireRole("admin"));
  admin.get("/",async(req,res)=>send(res,await service.adminList(parse(adminQuery,req.query))));
  admin.get("/courses",async(req,res)=>send(res,{courses:await service.courseOptions()}));
  admin.get("/:id",async(req,res)=>send(res,{review:await service.adminDetail(id(req))}));
  admin.patch("/:id/status",async(req,res)=>send(res,{review:await service.moderate(id(req),req.user.id,parse(moderation,req.body))}));
  admin.patch("/:id/home-visibility",async(req,res)=>send(res,{review:await service.feature(id(req),parse(feature,req.body))}));
  admin.delete("/:id",async(req,res)=>send(res,await service.adminRemove(id(req),parse(remove,req.body).expectedUpdatedAt)));
  return {home,course,student,admin};
}
export const reviews=createReviewRoutes(createReviewService(db));
