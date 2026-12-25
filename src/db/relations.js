import { relations } from "drizzle-orm/relations";
import { pendingUsers, otpVerifications, users, passwordResetSessions, userSessions, roles, courses, courseDetails, modules, courseModules } from "./schema.js";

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
