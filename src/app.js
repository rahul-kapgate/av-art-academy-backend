import {admin as assessmentAdmin,student as assessmentStudent} from "./modules/assessments/routes.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import pinoHttp from "pino-http";
import logger from "./config/logger.js";
import cookieParser from "cookie-parser";
import swaggerUi from "swagger-ui-express";
import SwaggerParser from "@apidevtools/swagger-parser";
import path from "path";
import { fileURLToPath } from "url";
import { env } from "./config/env.js";

import authRoutes from "./routes/auth.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import {sessions} from "./modules/masterclass/student.routes.js";
import courseRoute from "./routes/course.route.js";
import {studentEnrollmentRoutes} from "./modules/enrollment/enrollment.routes.js";
import {checkoutRoutes,razorpayWebhook} from "./modules/checkout/checkout.routes.js";
import { profileRoutes } from "./modules/profile/profile.routes.js";
import { securityRoutes } from "./modules/security/security.routes.js";
import { studentPaymentRoutes } from "./modules/student-payments/student-payments.routes.js";
import { performanceRoutes } from "./modules/performance/performance.routes.js";
import { learningRoutes } from "./modules/learning/learning.routes.js";
import { studentVideoRoutes } from "./modules/video/student/student-video.routes.js";
import { pyqAttemptRoutes } from "./modules/pyq/attempts/attempt.routes.js";
import { mockAttemptRoutes, freeMockAttemptRoutes } from "./modules/mock-test/attempts/attempt.routes.js";
import { studentLiveRoutes } from "./modules/live-test/student/student-live.routes.js";
import { publicBlogRoutes } from "./modules/blog/blog.routes.js";
import { publicStoreRoutes } from "./modules/store/store.routes.js";
import { reviews } from "./modules/reviews/review.routes.js";
import { publicFreeMockRoutes, myFreeMockRoutes, adminFreeMockRoutes } from "./modules/mock-test/free/free.routes.js";
const app = express();

// Rate limits need the visitor's IP, not the proxy's shared IP.
app.set("trust proxy", env.trustProxyHops);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const openApiPath = path.join(__dirname, "../docs/openapi.yaml");

const swaggerDocument = await SwaggerParser.dereference(openApiPath);

app.use(cookieParser());
const allowedOrigins = (process.env.FRONTEND_URLS || "")
  .split(",")
  .map((url) => url.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);
// Security
app.use(helmet());

// Logging
app.use(
  pinoHttp({
    logger,

    customLogLevel: (req, res, err) => {
      // Log server errors
      if (err || res.statusCode >= 500) {
        return "error";
      }

      // Log client errors
      if (res.statusCode >= 400) {
        return "warn";
      }

      // Skip successful health check logs
      if (req.url?.split("?")[0] === "/health" && res.statusCode === 200) {
        return "silent";
      }

      return "info";
    },

    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        url: req.url,
      }),

      res: (res) => ({
        statusCode: res.statusCode,
      }),
    },
  }),
);

// Webhook signature covers exact bytes; mount BEFORE JSON parsing.
app.post("/api/v1/webhooks/razorpay",express.raw({type:"application/json",limit:"256kb"}),razorpayWebhook);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Compression
app.use(compression());

if (env.nodeEnv !== "production") {
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(swaggerDocument, {
      customSiteTitle: "Artistic Vicky API Docs",

      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
        filter: true,
        tryItOutEnabled: true,
        withCredentials: true,

        responseInterceptor: (response) => {
          if (
            response.url?.includes("/api/v1/auth/login") &&
            response.status >= 200 &&
            response.status < 300
          ) {
            const token =
              response.obj?.data?.accessToken || response.obj?.accessToken;

            if (token && window.ui) {
              window.ui.preauthorizeApiKey("bearerAuth", token);
            }
          }

          return response;
        },
      },
    }),
  );
}

// Health check
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is healthy",
  });
});

// API routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/reviews/home", reviews.home);
app.use("/api/v1/courses/:courseId/reviews", reviews.course);
app.use("/api/v1/me/courses/:courseId/review", reviews.student);
app.use("/api/v1/admin/reviews", reviews.admin);
app.use("/api/v1/me/courses/:course/assessments", assessmentStudent);
app.use("/api/v1/admin/assessments", assessmentAdmin);
app.use("/api/v1/admin/free-mock-tests", adminFreeMockRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/courses", courseRoute);
app.use("/api/v1/masterclasses",sessions);
app.use("/api/v1/blogs", publicBlogRoutes);
app.use("/api/v1/affiliate-products", publicStoreRoutes);
app.use("/api/v1/me/profile",profileRoutes);
app.use("/api/v1/me/security",securityRoutes);
app.use("/api/v1/me/payments",studentPaymentRoutes);
app.use("/api/v1/me/performance",performanceRoutes);
app.use("/api/v1/me/enrollments",studentEnrollmentRoutes);
app.use("/api/v1/checkout",checkoutRoutes);
app.use("/api/v1/free-mock-tests", publicFreeMockRoutes);
app.use("/api/v1/me/free-mock-tests/:testId", freeMockAttemptRoutes);
app.use("/api/v1/me/free-mock-tests", myFreeMockRoutes);
app.use("/api/v1/me/courses/:courseId/mock-tests", mockAttemptRoutes);
app.use("/api/v1/me/courses/:courseId/pyq-tests", pyqAttemptRoutes);
app.use("/api/v1/me/courses/:courseId/video-lessons", studentVideoRoutes);
app.use("/api/v1/me/courses/:courseId/live-tests", studentLiveRoutes);
app.use("/api/v1/me/courses", learningRoutes);
// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(err);

  res.status(err.statusCode || 500).json({
    success: false,
    message: err.message || "Internal server error",
  });
});

export default app;
