import { Router } from "express";

import { login } from "./login.controller.js";

import { loginRateLimit, loginEmailRateLimit } from "../../../middlewares/authRateLimit.js";

const router = Router();

router.post("/", loginRateLimit, loginEmailRateLimit, login);

export default router;
