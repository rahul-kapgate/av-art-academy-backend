import { parseCourseId } from "../admin/course-admin.validation.js";
import { parseModuleConfiguration } from "./course-modules.validation.js";
import { getModuleCatalog, getCourseConfiguration, updateCourseConfiguration, getPublicCourseModules } from "./course-modules.service.js";

export async function listModules(req, res) {
  res.json({ success: true, data: { modules: await getModuleCatalog() } });
}

export async function getCourseModules(req, res) {
  const data = await getCourseConfiguration(parseCourseId(req.params.id));
  res.set("Cache-Control", "no-store").json({ success: true, data });
}

export async function updateCourseModules(req, res) {
  const courseId = parseCourseId(req.params.id);
  const entries = parseModuleConfiguration(req.body);
  const data = await updateCourseConfiguration(courseId, entries);
  res.set("Cache-Control", "no-store").json({ success: true, message: "Course modules updated successfully.", data });
}

export async function getVisibleModules(req, res) {
  const modules = await getPublicCourseModules(parseCourseId(req.params.id));
  res.json({ success: true, data: { modules } });
}
