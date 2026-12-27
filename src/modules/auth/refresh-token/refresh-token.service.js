import { acquireTransactionClient } from "../../../config/database.js";

import {
  env,
} from "../../../config/env.js";

import AppError
  from "../../../utils/AppError.js";

import {
  generateAccessToken,
} from "../../../utils/accessToken.js";

import {
  generateRefreshToken,
  hashRefreshToken,
} from "../../../utils/refreshToken.js";

import {
  getSessionForRefresh,
  rotateRefreshToken,
  revokeRefreshSession,
} from "./refresh-token.repository.js";

const invalidSession = () =>
  new AppError(
    "Session is invalid or expired.",
    401,
    {
      code:
        "INVALID_SESSION",
    }
  );

export const refreshSession =
  async ({
    refreshToken,
    ipAddress,
    userAgent,
    requiredRole,
  }) => {
    if (!refreshToken) {
      throw invalidSession();
    }

    const oldHash =
      hashRefreshToken(
        refreshToken
      );

    const newRefreshToken =
      generateRefreshToken();

    const newHash =
      hashRefreshToken(
        newRefreshToken
      );

    const client =
      await acquireTransactionClient();

    let session;
    let committed = false;

    try {
      await client.begin();

      session =
        await getSessionForRefresh(
          oldHash,
          client
        );

      if (
        !session ||
        session.revoked_at || session.account_status !== "active"
      ) {
        throw invalidSession();
      }

      if (requiredRole && (session.role !== requiredRole || session.platform !== "web")) {
        throw invalidSession();
      }

      if (
        new Date(
          session.expires_at
        ).getTime() <=
        Date.now()
      ) {
        await revokeRefreshSession(
          {
            sessionId:
              session.session_id,

            reason:
              "expired",
          },
          client
        );

        await client.commit();

        committed = true;

        throw invalidSession();
      }

      /*
       * Password changed after login.
       */
      if (
        session.password_changed_at &&
        new Date(
          session.password_changed_at
        ).getTime() >
          new Date(
            session.created_at
          ).getTime()
      ) {
        await revokeRefreshSession(
          {
            sessionId:
              session.session_id,

            reason:
              "password_changed",
          },
          client
        );

        await client.commit();

        committed = true;

        throw invalidSession();
      }

      await rotateRefreshToken(
        {
          sessionId:
            session.session_id,

          refreshTokenHash:
            newHash,

          ipAddress,
          userAgent,
        },
        client
      );

      await client.commit();

      committed = true;
    } catch (error) {
      if (!committed) {
        await client.rollback();
      }

      throw error;
    } finally {
      client.release();
    }

    const accessToken =
      generateAccessToken({
        userId:
          session.user_id,

        sessionId:
          session.session_id,
      });

    return {
      accessToken,
      ...(requiredRole ? { user: {
        id: session.user_id, name: session.name, email: session.email,
        mobile: session.mobile, profilePicture: session.profile_picture,
        authProvider: session.auth_provider, role: session.role,
      } } : {}),

      refreshToken:
        newRefreshToken,

      accessTokenExpiresIn:
        env.accessTokenExpiryMinutes *
        60,

      sessionExpiresAt:
        session.expires_at,

      platform:
        session.platform,
    };
  };