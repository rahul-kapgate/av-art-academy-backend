import * as service from "./resource.service.js";
import * as categories from "./resource-category.service.js";
import {parse,parseId,createSchema,updateSchema,querySchema,assignSchema,mappingSchema,validateFile,categoryCreateSchema,categoryUpdateSchema,categoryAssignSchema} from "./resource.validation.js";

const ok = (res,data,status=200) => res.set("Cache-Control","no-store").status(status).json({success:true,data});
const id = req => parseId(req.params.id);
const resourceId = req => parseId(req.params.resourceId);
export const list = async (req,res) => ok(res,await service.listResources(parse(querySchema,req.query)));
export const get = async (req,res) => ok(res,{resource:await service.getResource(id(req))});
export const create = async (req,res) => ok(res,{resource:await service.createResource(parse(createSchema,req.body),req.user.id)},201);
export const update = async (req,res) => ok(res,{resource:await service.updateResource(id(req),parse(updateSchema,req.body))});
export const upload = async (req,res) => ok(res,{resource:await service.uploadResourceFile(id(req),
  validateFile(req.body,req.get("content-type")?.split(";")[0].toLowerCase(),req.query.fileName))});
export const remove = async (req,res) => {await service.deleteResource(id(req));return ok(res,{});};
export const preview = async (req,res) => ok(res,await service.adminAccess(id(req)));
export const assignments = async (req,res) => ok(res,await service.listAssignments(id(req)));
export const assign = async (req,res) => ok(res,await service.assignResources(id(req),parse(assignSchema,req.body).resourceIds));
export const changeAssignment = async (req,res) => ok(res,{assignment:await service.editAssignment(id(req),resourceId(req),parse(mappingSchema,req.body))});
export const unassign = async (req,res) => {await service.unassignResource(id(req),resourceId(req));return ok(res,{});};
export const visible = async (req,res) => ok(res,{resources:await service.publicResources(id(req))});
export const access = async (req,res) => ok(res,await service.publicAccess(id(req),resourceId(req)));


export const listCategories = async (_req,res) => ok(res,{categories:await categories.listCategories()});
export const createCategory = async (req,res) => ok(res,{category:await categories.createCategory(parse(categoryCreateSchema,req.body))},201);
export const updateCategory = async (req,res) => ok(res,{category:await categories.updateCategory(id(req),parse(categoryUpdateSchema,req.body))});
export const bulkCategory = async (req,res) => ok(res,await categories.bulkAssign(parse(categoryAssignSchema,req.body)));
