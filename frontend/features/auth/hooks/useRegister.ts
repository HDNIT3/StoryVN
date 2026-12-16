"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { authService } from "../services/auth.service";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { RegisterStep } from "../types";

export function useRegister() {
  const router = useRouter();

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(true);

  const [step, setStep] = useState<RegisterStep>("form");
  const [otp, setOtp] = useState("");
  const [countdown, setCountdown] = useState(0);

  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [backendMessage, setBackendMessage] = useState("");
  const [backendError, setBackendError] = useState("");

  useEffect(() => {
    if (step !== "otp" || countdown <= 0) return;

    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [step, countdown]);

  const handleRegisterSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setBackendError("");
    setBackendMessage("");

    if (password !== confirmPassword) {
      const errText = "Mật khẩu xác nhận không khớp!";
      setBackendError(errText);
      toast.warning(errText);
      return;
    }

    if (!termsAccepted) {
      const errText = "Vui lòng đọc và đồng ý với Điều khoản dịch vụ và Chính sách bảo mật!";
      setBackendError(errText);
      toast.warning(errText);
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.register({
        displayName: displayName.trim(),
        email: email.trim().toLowerCase(),
        password,
      });

      setBackendMessage(res.message);
      toast.success(res.message || "Mã xác thực OTP đã được gửi đến email!");
      setStep("otp");
      setCountdown(60);
    } catch (err: unknown) {
      const errorMsg = getApiErrorMessage(err, "Đã có lỗi xảy ra khi đăng ký!");
      setBackendError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setBackendError("");
    setBackendMessage("");

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      const errText = "Mã OTP phải có đúng 6 chữ số!";
      setBackendError(errText);
      toast.warning(errText);
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.verifyRegister({
        email: email.trim().toLowerCase(),
        otp: cleanOtp,
      });

      setBackendMessage(res.message);
      toast.success(res.message || "Đăng ký tài khoản thành công!");

      const targetUrl = `/dang-nhap?registered=true&email=${encodeURIComponent(
        email.trim().toLowerCase()
      )}&message=${encodeURIComponent(res.message || "Đăng ký tài khoản thành công")}`;

      router.push(targetUrl);
    } catch (err: unknown) {
      const errorMsg = getApiErrorMessage(err, "Mã OTP không chính xác hoặc đã hết hạn!");
      setBackendError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = useCallback(async () => {
    if (countdown > 0 || isResending) return;

    setBackendError("");
    setBackendMessage("");
    setIsResending(true);

    try {
      const res = await authService.resendOtp({
        email: email.trim().toLowerCase(),
      });

      setBackendMessage(res.message);
      toast.success(res.message || "Đã gửi lại mã xác thực OTP!");
      setCountdown(60);
      setOtp("");
    } catch (err: unknown) {
      const errorMsg = getApiErrorMessage(err, "Không thể gửi lại mã OTP lúc này!");
      setBackendError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsResending(false);
    }
  }, [countdown, isResending, email]);

  const handleBackToForm = () => {
    setStep("form");
    setBackendError("");
    setBackendMessage("");
    setOtp("");
  };

  return {
    displayName,
    setDisplayName,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    termsAccepted,
    setTermsAccepted,
    step,
    otp,
    setOtp,
    countdown,
    canResend: countdown === 0,
    isLoading,
    isResending,
    backendMessage,
    backendError,
    setBackendError,
    setBackendMessage,
    handleRegisterSubmit,
    handleVerifyOtp,
    handleResendOtp,
    handleBackToForm,
  };
}
