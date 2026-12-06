import { z } from 'zod';

export const userRoleSchema = z.enum(['participant', 'organizer', 'admin', 'judge']);

export const whitelistedUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  rollNo: z.string().nullable(),
  role: userRoleSchema,
  totpEnabled: z.boolean(),
  mustChangePassword: z.boolean(),
  isActive: z.boolean(),
  disqualified: z.boolean(),
  createdAt: z.string(),
});

export const registerBodySchema = z
  .object({
    email: z.string().trim().email().max(255),
    rollNo: z.string().trim().min(1).max(64),
    displayName: z.string().trim().min(2).max(100),
    password: z.string().min(10).max(128),
    registrationCode: z.string().trim().min(1).max(128),
    turnstileToken: z.string().trim().optional(),
  })
  .strict();

export const registerResponseSchema = z.object({
  user: whitelistedUserSchema,
});

export const loginBodySchema = z
  .object({
    email: z.string().trim().email().max(255),
    password: z.string().min(1).max(128),
    turnstileToken: z.string().trim().optional(),
  })
  .strict();

export const loginResponseSchema = z.union([
  z.object({
    requires2fa: z.literal(true),
    mfaToken: z.string(),
  }),
  z.object({
    requires2fa: z.literal(false),
    user: whitelistedUserSchema,
  }),
]);

export const mfaLoginBodySchema = z
  .object({
    mfaToken: z.string().min(1),
    code: z.string().trim().regex(/^\d{6}$/, 'TOTP code must be 6 digits').optional(),
    recoveryCode: z.string().trim().min(6).max(32).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.code) !== Boolean(data.recoveryCode), {
    message: 'Provide either a 6-digit TOTP code or a recovery code',
  });

export const mfaLoginResponseSchema = z.object({
  user: whitelistedUserSchema,
});

export const refreshResponseSchema = z.object({
  ok: z.literal(true),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(10).max(128),
  })
  .strict();

export const totpEnrollResponseSchema = z.object({
  otpauthUri: z.string(),
  qrDataUrl: z.string(),
});

export const totpVerifyBodySchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
  })
  .strict();

export const totpVerifyResponseSchema = z.object({
  totpEnabled: z.literal(true),
  recoveryCodes: z.array(z.string()).length(10),
});

export const adminUserIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const adminResetPasswordResponseSchema = z.object({
  userId: z.string().uuid(),
  tempPassword: z.string(),
  mustChangePassword: z.literal(true),
});

export const meResponseSchema = z.object({
  user: whitelistedUserSchema,
});

export type WhitelistedUser = z.infer<typeof whitelistedUserSchema>;
