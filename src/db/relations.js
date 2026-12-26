import { relations } from "drizzle-orm/relations";
import { pendingUsers, otpVerifications, users, passwordResetSessions, userSessions, roles, courses, courseDetails, modules, courseModules, resources, courseResources, mockQuestionBanks, mockQuestions, courseMockBanks, pyqPapers, pyqQuestions, coursePyqPapers, videoSections, videoLectures, courseVideoSections } from "./schema.js";

export const otpVerificationsRelations = relations(otpVerifications, ({one}) => ({
	pendingUser: one(pendingUsers, {
		fields: [otpVerifications.pendingUserId],
		references: [pendingUsers.id]
	}),
	user: one(users, {
		fields: [otpVerifications.userId],
		references: [users.id]
	}),
}));

export const pendingUsersRelations = relations(pendingUsers, ({many}) => ({
	otpVerifications: many(otpVerifications),
}));

export const usersRelations = relations(users, ({one, many}) => ({
	otpVerifications: many(otpVerifications),
	passwordResetSessions: many(passwordResetSessions),
	userSessions: many(userSessions),
	role: one(roles, {
		fields: [users.roleId],
		references: [roles.id]
	}),
	courses: many(courses),
	resources: many(resources),
	mockQuestionBanks: many(mockQuestionBanks),
  videoSections: many(videoSections),
}));

export const passwordResetSessionsRelations = relations(passwordResetSessions, ({one}) => ({
	user: one(users, {
		fields: [passwordResetSessions.userId],
		references: [users.id]
	}),
}));

export const userSessionsRelations = relations(userSessions, ({one}) => ({
	user: one(users, {
		fields: [userSessions.userId],
		references: [users.id]
	}),
}));

export const rolesRelations = relations(roles, ({many}) => ({
	users: many(users),
}));

export const coursesRelations = relations(courses, ({one, many}) => ({
	user: one(users, {
		fields: [courses.createdBy],
		references: [users.id]
	}),
	courseDetails: one(courseDetails),
	courseModules: many(courseModules),
	courseResources: many(courseResources),
	courseMockBanks: many(courseMockBanks),
	coursePyqPapers: many(coursePyqPapers),
  courseVideoSections: many(courseVideoSections),
}));

export const courseDetailsRelations = relations(courseDetails, ({one}) => ({
	course: one(courses, {
		fields: [courseDetails.courseId],
		references: [courses.id]
	}),
}));
export const modulesRelations = relations(modules, ({many}) => ({
	courseModules: many(courseModules),
}));

export const courseModulesRelations = relations(courseModules, ({one}) => ({
	course: one(courses, { fields: [courseModules.courseId], references: [courses.id] }),
	module: one(modules, { fields: [courseModules.moduleId], references: [modules.id] }),
}));

export const resourcesRelations = relations(resources, ({one, many}) => ({
	creator: one(users, { fields: [resources.createdBy], references: [users.id] }),
	courseResources: many(courseResources),
}));

export const courseResourcesRelations = relations(courseResources, ({one}) => ({
	course: one(courses, { fields: [courseResources.courseId], references: [courses.id] }),
	resource: one(resources, { fields: [courseResources.resourceId], references: [resources.id] }),
}));

export const mockQuestionBanksRelations = relations(mockQuestionBanks, ({one, many}) => ({
	creator: one(users, { fields: [mockQuestionBanks.createdBy], references: [users.id] }),
	questions: many(mockQuestions),
	courseMockBanks: many(courseMockBanks),
}));
export const mockQuestionsRelations = relations(mockQuestions, ({one}) => ({
	bank: one(mockQuestionBanks, { fields: [mockQuestions.bankId], references: [mockQuestionBanks.id] }),
}));
export const courseMockBanksRelations = relations(courseMockBanks, ({one}) => ({
	course: one(courses, { fields: [courseMockBanks.courseId], references: [courses.id] }),
	bank: one(mockQuestionBanks, { fields: [courseMockBanks.bankId], references: [mockQuestionBanks.id] }),
}));

export const pyqPapersRelations = relations(pyqPapers, ({one,many}) => ({
  creator: one(users, {fields:[pyqPapers.createdBy],references:[users.id]}),
  questions: many(pyqQuestions),
  coursePyqPapers: many(coursePyqPapers),
}));
export const pyqQuestionsRelations = relations(pyqQuestions, ({one}) => ({
  paper: one(pyqPapers,{fields:[pyqQuestions.paperId],references:[pyqPapers.id]}),
}));
export const coursePyqPapersRelations = relations(coursePyqPapers, ({one}) => ({
  course: one(courses,{fields:[coursePyqPapers.courseId],references:[courses.id]}),
  paper: one(pyqPapers,{fields:[coursePyqPapers.paperId],references:[pyqPapers.id]}),
}));

export const videoSectionsRelations = relations(videoSections, ({one,many}) => ({
  creator: one(users, {fields:[videoSections.createdBy],references:[users.id]}),
  lectures: many(videoLectures),
  courseVideoSections: many(courseVideoSections),
}));
export const videoLecturesRelations = relations(videoLectures, ({one}) => ({
  section: one(videoSections,{fields:[videoLectures.sectionId],references:[videoSections.id]}),
}));
export const courseVideoSectionsRelations = relations(courseVideoSections, ({one}) => ({
  course: one(courses,{fields:[courseVideoSections.courseId],references:[courses.id]}),
  section: one(videoSections,{fields:[courseVideoSections.sectionId],references:[videoSections.id]}),
}));
