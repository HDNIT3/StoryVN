export type UserRole = "USER" | "AUTHOR" | "MANAGER" | "ADMIN";

export type UserStatus = "ACTIVE" | "BANNED";

export interface UserProfile {
  _id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
  role: UserRole;
  status: UserStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfileData {
  user: UserProfile;
}

export interface UserApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}
