import * as service from "./question-bank.service.js";
import {parse,parseId,bankCreate,bankUpdate,bankQuery,questionCreate,questionUpdate,questionQuery,bankAssignment,parseImage} from "./question-bank.validation.js";

const ok=(res,data,status=200)=>res.set("Cache-Control","no-store").status(status).json({success:true,data});
const bank=req=>parseId(req.params.bankId);
const question=req=>parseId(req.params.questionId);
const course=req=>parseId(req.params.id);
export const listBanks=async(req,res)=>ok(res,await service.listBanks(parse(bankQuery,req.query)));
export const createBank=async(req,res)=>ok(res,{bank:await service.createBank(parse(bankCreate,req.body),req.user.id)},201);
export const getBank=async(req,res)=>ok(res,{bank:await service.getBank(bank(req))});
export const updateBank=async(req,res)=>ok(res,{bank:await service.updateBank(bank(req),parse(bankUpdate,req.body))});
export const deleteBank=async(req,res)=>{await service.deleteBank(bank(req));return ok(res,{});};
export const listQuestions=async(req,res)=>ok(res,await service.listQuestions(bank(req),parse(questionQuery,req.query)));
export const getQuestion=async(req,res)=>ok(res,{question:await service.getQuestion(bank(req),question(req))});
export const createQuestion=async(req,res)=>ok(res,{question:await service.createQuestion(bank(req),parse(questionCreate,req.body))},201);
export const updateQuestion=async(req,res)=>ok(res,{question:await service.updateQuestion(bank(req),question(req),parse(questionUpdate,req.body))});
export const deleteQuestion=async(req,res)=>{await service.deleteQuestion(bank(req),question(req));return ok(res,{});};
export const uploadImage=async(req,res)=>ok(res,{question:await service.uploadImage(bank(req),question(req),
  parseImage(req.body,req.get("content-type")?.split(";")[0].toLowerCase(),req.query.fileName))});
export const removeImage=async(req,res)=>ok(res,{question:await service.removeImage(bank(req),question(req))});
export const imageAccess=async(req,res)=>ok(res,await service.imageAccess(bank(req),question(req)));
export const getCourseBank=async(req,res)=>ok(res,await service.getCourseBank(course(req)));
export const assignBank=async(req,res)=>ok(res,await service.assignBank(course(req),parse(bankAssignment,req.body).bankId));
export const unassignBank=async(req,res)=>{await service.unassignBank(course(req));return ok(res,{});};
