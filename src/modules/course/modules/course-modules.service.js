import { db } from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import * as repo from "./course-modules.repository.js";
import { getModuleMetadata } from "./course-module-metadata.repository.js";

const notFound = () => new AppError("Course not found.", 404);

export const getModuleCatalog = () => repo.listModules();

export async function getCourseConfiguration(courseId) {
  const course = await repo.findCourse(courseId);
  if (!course) throw notFound();
  return { course, modules: await repo.listCourseModules(courseId) };
}

export async function updateCourseConfiguration(courseId, entries) {
  return db.transaction(async tx => {
    // Serialize configuration changes for the same course.
    const course = await repo.findCourse(courseId, tx, true);
    if (!course) throw notFound();
    const catalog = await repo.listModules(tx);
    const ids = new Set(catalog.map(module => module.id));
    if (entries.some(entry => !ids.has(entry.moduleId))) {
      throw new AppError("Unknown module ID.", 400);
    }
    if (entries.length !== catalog.length) {
      throw new AppError("Submit all available modules. Reload the module configuration and try again.", 409);
    }
    await repo.saveCourseModules(courseId, entries, tx);
    return { course, modules: await repo.listCourseModules(courseId, tx) };
  });
}

export async function getPublicCourseModules(courseId) {
  const modules = await repo.listPublicCourseModules(courseId);
  if (modules === null) throw notFound();
  return Promise.all(modules.map(async module => ({
    ...module,
    metadata: await getModuleMetadata(db, courseId, module.slug),
  })));
}

// Future student content endpoints should call this in addition to checking
// publication status and enrollment/access permissions.
export async function requireEnabledCourseModule(courseId, slug, client = db) {
  if (!await repo.isCourseModuleEnabled(courseId, slug, client)) {
    throw new AppError("Course module is not available.", 404);
  }
}
