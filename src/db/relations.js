import { relations } from "drizzle-orm/relations";
import { pendingUsers, otpVerifications, users, passwordResetSessions, userSessions, roles, courses, masterclasses, courseDetails, modules, courseModules, resourceCategories, resources, courseResources, mockQuestionBanks, mockQuestions, courseMockBanks, pyqPapers, pyqQuestions, coursePyqPapers, videoSections, videoLectures, courseVideoSections, courseEnrollments, enrollmentOrders, installments, payments, coupons, couponCourses, couponRedemptions, mockTestAttempts, mockTestAttemptQuestions, pyqTestAttempts, pyqTestAttemptQuestions, videoLectureProgress, liveTests, courseLiveTests, liveTestQuestions, liveTestAttempts, liveTestAnswers } from "./schema.js";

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
  masterclasses: many(masterclasses),
	resources: many(resources),
	mockQuestionBanks: many(mockQuestionBanks),
  videoSections: many(videoSections),
  studentEnrollments: many(courseEnrollments,{relationName:"student"}),
  mockTestAttempts: many(mockTestAttempts),
  pyqTestAttempts: many(pyqTestAttempts),
  videoLectureProgress: many(videoLectureProgress),
  liveTests: many(liveTests),
  liveTestAttempts: many(liveTestAttempts),
  createdEnrollments: many(courseEnrollments,{relationName:"enroller"}),
  revokedEnrollments: many(courseEnrollments,{relationName:"revoker"}),
  enrollmentOrders: many(enrollmentOrders),
  recordedPayments: many(payments),
  coupons: many(coupons),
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
  mockTestAttempts: many(mockTestAttempts),
  pyqTestAttempts: many(pyqTestAttempts),
  videoLectureProgress: many(videoLectureProgress),
  courseLiveTests: many(courseLiveTests),
  liveTestAttempts: many(liveTestAttempts),
	coursePyqPapers: many(coursePyqPapers),
  courseVideoSections: many(courseVideoSections),
  enrollments: many(courseEnrollments),
  couponCourses: many(couponCourses),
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

export const resourceCategoriesRelations = relations(resourceCategories, ({many}) => ({ resources: many(resources) }));

export const resourcesRelations = relations(resources, ({one, many}) => ({
	category: one(resourceCategories, { fields: [resources.categoryId], references: [resourceCategories.id] }),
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
  mockTestAttempts: many(mockTestAttempts),
  liveTests: many(liveTests),
	courseMockBanks: many(courseMockBanks),
}));
export const mockQuestionsRelations = relations(mockQuestions, ({one,many}) => ({
  attemptSnapshots: many(mockTestAttemptQuestions),
  liveSnapshots: many(liveTestQuestions),
	bank: one(mockQuestionBanks, { fields: [mockQuestions.bankId], references: [mockQuestionBanks.id] }),
}));
export const courseMockBanksRelations = relations(courseMockBanks, ({one}) => ({
	course: one(courses, { fields: [courseMockBanks.courseId], references: [courses.id] }),
	bank: one(mockQuestionBanks, { fields: [courseMockBanks.bankId], references: [mockQuestionBanks.id] }),
}));

export const pyqPapersRelations = relations(pyqPapers, ({one,many}) => ({
  creator: one(users, {fields:[pyqPapers.createdBy],references:[users.id]}),
  questions: many(pyqQuestions),
  attempts: many(pyqTestAttempts),
  coursePyqPapers: many(coursePyqPapers),
}));
export const pyqQuestionsRelations = relations(pyqQuestions, ({one,many}) => ({
  attemptSnapshots: many(pyqTestAttemptQuestions),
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
export const videoLecturesRelations = relations(videoLectures, ({one,many}) => ({
  progress: many(videoLectureProgress),
  section: one(videoSections,{fields:[videoLectures.sectionId],references:[videoSections.id]}),
}));
export const courseVideoSectionsRelations = relations(courseVideoSections, ({one}) => ({
  course: one(courses,{fields:[courseVideoSections.courseId],references:[courses.id]}),
  section: one(videoSections,{fields:[courseVideoSections.sectionId],references:[videoSections.id]}),
}));

export const masterclassesRelations = relations(masterclasses,({one,many})=>({
  creator:one(users,{fields:[masterclasses.createdBy],references:[users.id]}),
  enrollments:many(courseEnrollments),
}));
export const courseEnrollmentsRelations = relations(courseEnrollments,({one,many})=>({
  student:one(users,{fields:[courseEnrollments.userId],references:[users.id],relationName:"student"}),
  enroller:one(users,{fields:[courseEnrollments.enrolledBy],references:[users.id],relationName:"enroller"}),
  revoker:one(users,{fields:[courseEnrollments.revokedBy],references:[users.id],relationName:"revoker"}),
  course:one(courses,{fields:[courseEnrollments.courseId],references:[courses.id]}),
  masterclass:one(masterclasses,{fields:[courseEnrollments.masterclassId],references:[masterclasses.id]}),
  orders:many(enrollmentOrders),
}));
export const enrollmentOrdersRelations = relations(enrollmentOrders,({one,many})=>({
  enrollment:one(courseEnrollments,{fields:[enrollmentOrders.enrollmentId],references:[courseEnrollments.id]}),
  creator:one(users,{fields:[enrollmentOrders.createdBy],references:[users.id]}),
  installments:many(installments),payments:many(payments),couponRedemption:one(couponRedemptions),
}));
export const installmentsRelations = relations(installments,({one,many})=>({
  order:one(enrollmentOrders,{fields:[installments.orderId],references:[enrollmentOrders.id]}),
  payments:many(payments),
}));
export const paymentsRelations = relations(payments,({one,many})=>({
  order:one(enrollmentOrders,{fields:[payments.orderId,payments.environment],references:[enrollmentOrders.id,enrollmentOrders.environment]}),
  installment:one(installments,{fields:[payments.installmentId,payments.orderId],references:[installments.id,installments.orderId]}),
  recorder:one(users,{fields:[payments.recordedBy],references:[users.id]}),
  originalPayment:one(payments,{fields:[payments.originalPaymentId,payments.orderId],references:[payments.id,payments.orderId],relationName:"refunds"}),
  refunds:many(payments,{relationName:"refunds"}),
}));
export const couponsRelations = relations(coupons,({one,many})=>({
  creator:one(users,{fields:[coupons.createdBy],references:[users.id]}),
  courses:many(couponCourses),redemptions:many(couponRedemptions),
}));
export const couponCoursesRelations = relations(couponCourses,({one})=>({
  coupon:one(coupons,{fields:[couponCourses.couponId],references:[coupons.id]}),
  course:one(courses,{fields:[couponCourses.courseId],references:[courses.id]}),
}));
export const couponRedemptionsRelations = relations(couponRedemptions,({one})=>({
  coupon:one(coupons,{fields:[couponRedemptions.couponId],references:[coupons.id]}),
  order:one(enrollmentOrders,{fields:[couponRedemptions.orderId],references:[enrollmentOrders.id]}),
}));


export const mockTestAttemptsRelations = relations(mockTestAttempts, ({one,many}) => ({
  student:one(users,{fields:[mockTestAttempts.userId],references:[users.id]}),
  course:one(courses,{fields:[mockTestAttempts.courseId],references:[courses.id]}),
  bank:one(mockQuestionBanks,{fields:[mockTestAttempts.bankId],references:[mockQuestionBanks.id]}),
  questions:many(mockTestAttemptQuestions),
}));
export const mockTestAttemptQuestionsRelations = relations(mockTestAttemptQuestions, ({one}) => ({
  attempt:one(mockTestAttempts,{fields:[mockTestAttemptQuestions.attemptId],references:[mockTestAttempts.id]}),
  sourceQuestion:one(mockQuestions,{fields:[mockTestAttemptQuestions.sourceQuestionId],references:[mockQuestions.id]}),
}));

export const pyqTestAttemptsRelations = relations(pyqTestAttempts, ({one,many}) => ({
  student:one(users,{fields:[pyqTestAttempts.userId],references:[users.id]}),
  course:one(courses,{fields:[pyqTestAttempts.courseId],references:[courses.id]}),
  paper:one(pyqPapers,{fields:[pyqTestAttempts.paperId],references:[pyqPapers.id]}),
  questions:many(pyqTestAttemptQuestions),
}));
export const pyqTestAttemptQuestionsRelations = relations(pyqTestAttemptQuestions, ({one}) => ({
  attempt:one(pyqTestAttempts,{fields:[pyqTestAttemptQuestions.attemptId],references:[pyqTestAttempts.id]}),
  sourceQuestion:one(pyqQuestions,{fields:[pyqTestAttemptQuestions.sourceQuestionId],references:[pyqQuestions.id]}),
}));

export const videoLectureProgressRelations = relations(videoLectureProgress, ({one}) => ({
  student:one(users,{fields:[videoLectureProgress.userId],references:[users.id]}),
  course:one(courses,{fields:[videoLectureProgress.courseId],references:[courses.id]}),
  lecture:one(videoLectures,{fields:[videoLectureProgress.lectureId],references:[videoLectures.id]}),
}));

export const liveTestsRelations = relations(liveTests, ({one,many})=>({
  bank:one(mockQuestionBanks,{fields:[liveTests.bankId],references:[mockQuestionBanks.id]}),
  creator:one(users,{fields:[liveTests.createdBy],references:[users.id]}),
  courses:many(courseLiveTests),questions:many(liveTestQuestions),attempts:many(liveTestAttempts),
}));
export const courseLiveTestsRelations = relations(courseLiveTests, ({one})=>({
  course:one(courses,{fields:[courseLiveTests.courseId],references:[courses.id]}),
  test:one(liveTests,{fields:[courseLiveTests.liveTestId],references:[liveTests.id]}),
}));
export const liveTestQuestionsRelations = relations(liveTestQuestions, ({one,many})=>({
  test:one(liveTests,{fields:[liveTestQuestions.liveTestId],references:[liveTests.id]}),
  source:one(mockQuestions,{fields:[liveTestQuestions.sourceQuestionId],references:[mockQuestions.id]}),
  answers:many(liveTestAnswers),
}));

export const liveTestAttemptsRelations = relations(liveTestAttempts, ({one,many})=>({
  test:one(liveTests,{fields:[liveTestAttempts.liveTestId],references:[liveTests.id]}),
  student:one(users,{fields:[liveTestAttempts.userId],references:[users.id]}),
  course:one(courses,{fields:[liveTestAttempts.courseId],references:[courses.id]}),
  answers:many(liveTestAnswers),
}));
export const liveTestAnswersRelations = relations(liveTestAnswers, ({one})=>({
  attempt:one(liveTestAttempts,{fields:[liveTestAnswers.attemptId,liveTestAnswers.liveTestId],references:[liveTestAttempts.id,liveTestAttempts.liveTestId]}),
  question:one(liveTestQuestions,{fields:[liveTestAnswers.questionId,liveTestAnswers.liveTestId],references:[liveTestQuestions.id,liveTestQuestions.liveTestId]}),
}));
