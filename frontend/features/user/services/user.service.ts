import api, { type ApiRequestInit } from "@/lib/api";
import type { UserApiResponse, UserProfileData } from "../types";

export interface UpdateProfilePayload {
  displayName?: string;
}

export interface UpdateAvatarPayload {
  avatarUrl: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export const userService = {
  getProfile(options?: ApiRequestInit) {
    return api.get<UserApiResponse<UserProfileData>>("/users/profile", options);
  },

  updateProfile(payload: UpdateProfilePayload) {
    return api.patch<UserApiResponse<UserProfileData>>("/users/profile", payload);
  },

  updateAvatar(payload: UpdateAvatarPayload) {
    return api.patch<UserApiResponse<{ avatarUrl: string }>>("/users/avatar", payload);
  },

  changePassword(payload: ChangePasswordPayload) {
    return api.put<UserApiResponse<Record<string, never>>>("/users/change-password", payload);
  },
};

export default userService;
