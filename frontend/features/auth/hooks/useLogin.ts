"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { authService } from "../services/auth.service";
import { useAuth } from "@/lib/context/AuthContext";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/lib/toast";
import { getLoginReturnUrl } from "@/lib/utils/returnUrl";

export interface UseLoginOptions {
  initialEmail?: string;
}

export function useLogin(options?: UseLoginOptions) {
  const { login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState(options?.initialEmail || "");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [backendError, setBackendError] = useState("");

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setBackendError("");

      const emailTrimmed = email.trim().toLowerCase();
      if (!emailTrimmed || !password) {
        const msg = "Vui lòng nhập email và mật khẩu";
        setBackendError(msg);
        toast.warning(msg);
        return;
      }

      setIsLoading(true);
      try {
        const res = await authService.login({
          email: emailTrimmed,
          password,
        });

        if (!res.success || !res.data) {
          throw new Error(res.message || "Đăng nhập thất bại");
        }

        const { accessToken, refreshToken } = res.data;

        await login(accessToken, refreshToken);

        toast.success("Đăng nhập thành công!");

        // Điều hướng theo returnUrl (chỉ chấp nhận đường dẫn nội bộ) hoặc về trang chủ
        router.push(getLoginReturnUrl());
        router.refresh();
      } catch (err: unknown) {
        const msg = getApiErrorMessage(err, "Email hoặc mật khẩu không chính xác!");
        setBackendError(msg);
        toast.error(msg);
      } finally {
        setIsLoading(false);
      }
    },
    [email, password, login, router]
  );

  return {
    email,
    setEmail,
    password,
    setPassword,
    isLoading,
    backendError,
    setBackendError,
    handleSubmit,
  };
}
