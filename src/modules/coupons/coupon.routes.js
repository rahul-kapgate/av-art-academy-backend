import {Router} from "express";
import rateLimit from "express-rate-limit";
import {authenticate} from "../../middlewares/authenticate.js";
import {requireRole} from "../../middlewares/requireRole.js";
import * as v from "./coupon.validation.js";
import * as s from "./coupon.service.js";
const ok=(res,data,status=200)=>res.set("Cache-Control","no-store").status(status).json({success:true,data});
const id=req=>v.parseId(req.params.id);

export const adminCouponRoutes=Router();
adminCouponRoutes.use(authenticate,requireRole("admin"));
adminCouponRoutes.get("/",async(req,res)=>ok(res,await s.list(v.parse(v.listQuery,req.query))));
adminCouponRoutes.post("/",async(req,res)=>ok(res,{coupon:await s.create(v.parse(v.createInput,req.body),req.user.id)},201));
adminCouponRoutes.post("/validate",async(req,res)=>ok(res,await s.preview(v.parse(v.adminPreview,req.body),"manual")));
adminCouponRoutes.get("/:id",async(req,res)=>ok(res,{coupon:await s.get(id(req))}));
adminCouponRoutes.patch("/:id",async(req,res)=>ok(res,{coupon:await s.update(id(req),v.parse(v.updateInput,req.body))}));
adminCouponRoutes.patch("/:id/status",async(req,res)=>ok(res,{coupon:await s.setStatus(id(req),v.parse(v.statusInput,req.body).isActive)}));
adminCouponRoutes.get("/:id/redemptions",async(req,res)=>ok(res,await s.history(id(req),v.parse(v.usageQuery,req.query))));

const previewLimit=rateLimit({windowMs:60_000,limit:30,keyGenerator:req=>req.user.id,standardHeaders:"draft-7",legacyHeaders:false,message:{success:false,message:"Too many coupon validation attempts. Try again shortly."}});
export const studentCouponHandlers=[authenticate,requireRole("user"),previewLimit,async(req,res)=>{
  const input=v.parse(v.studentPreview,req.body);
  return ok(res,await s.preview({...input,userId:req.user.id,[req.params.masterclassId?"masterclassId":"courseId"]:v.parseId(req.params.courseId??req.params.masterclassId)},"purchase"));
}];
