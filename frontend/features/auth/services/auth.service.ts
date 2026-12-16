import api from "@/lib/api";
import type {
  RegisterPayload,
  VerifyRegisterPayload,
  ResendOtpPayload,
  LoginPayload,
  GoogleLoginPayload,
  LoginResponseData,
  RefreshTokenPayload,
  RefreshTokenResponseData,
  LogoutPayload,
  ForgotPasswordPayload,
  ResetPasswordPayload,
  AuthApiResponse,
} from "../types";

export const authService = {
  register(payload: RegisterPayload) {
    return api.post<AuthApiResponse>("/auth/register", payload);
  },

  verifyRegister(payload: VerifyRegisterPayload) {
    return api.post<AuthApiResponse<{ user: unknown }>>("/auth/verify-register", payload);
  },

  resendOtp(payload: ResendOtpPayload) {
    return api.post<AuthApiResponse>("/auth/resend-register-otp", payload);
  },

  login(payload: LoginPayload) {
    return api.post<AuthApiResponse<LoginResponseData>>("/auth/login", payload);
  },

  googleLogin(payload: GoogleLoginPayload) {
    return api.post<AuthApiResponse<LoginResponseData>>("/auth/google", payload);
  },

  refreshToken(payload: RefreshTokenPayload) {
    return api.post<AuthApiResponse<RefreshTokenResponseData>>("/auth/refresh", payload);
  },

  logout(payload?: LogoutPayload) {
    return api.post<AuthApiResponse<Record<string, never>>>("/auth/logout", payload);
  },

  forgotPassword(payload: ForgotPasswordPayload) {
    return api.post<AuthApiResponse<Record<string, never>>>("/auth/forgot-password", payload);
  },

  verifyPasswordOtp(payload: Pick<ResetPasswordPayload, "email" | "otp">) {
    return api.post<AuthApiResponse<Record<string, never>>>("/auth/verify-password-otp", payload);
  },

  resetPassword(payload: ResetPasswordPayload) {
    return api.post<AuthApiResponse<Record<string, never>>>("/auth/reset-password", payload);
  },
};

export default authService;
