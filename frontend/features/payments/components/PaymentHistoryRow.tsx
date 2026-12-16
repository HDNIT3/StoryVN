"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { walletKeys } from "@/features/wallet/queries/wallet.keys";
import { paymentKeys } from "../queries/payment.keys";
import { paymentService } from "../services/payment.service";
import Image from "next/image";
import { formatDateTime } from "@/lib/utils/format";
import type { PaymentHistoryItem } from "../types";
import { PaymentStatusBadge } from "./PaymentStatusBadge";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(value);
}

function ResumePayment({ orderCode, expiresAt }: { orderCode: string; expiresAt: string }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [seconds, setSeconds] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => {
      const left = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    };
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  async function resume() {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await paymentService.resumePayment(orderCode);
      if (data?.state === "RESUME") {
        window.location.assign(data.paymentUrl);
        return;
      }
      if (data?.state === "SUCCESS" || data?.state === "FAILED") {
        await Promise.all([
          client.invalidateQueries({ queryKey: paymentKeys.all }),
          client.invalidateQueries({ queryKey: walletKeys.all }),
        ]);
      } else if (data?.state === "EXPIRED") {
        setMessage("Link đã hết hạn.");
      } else {
        setMessage("VNPay chưa trả kết quả. Thử kiểm tra lại sau ít phút.");
      }
    } catch {
      setMessage("Chưa kiểm tra được đơn. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  if (seconds === null) return null;
  const remaining = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return (
    <div className="flex w-full flex-col items-start gap-1.5 text-xs lg:items-end">
      <button type="button" disabled={busy} onClick={resume}
        className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-amber-600 bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:border-amber-700 hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-wait disabled:opacity-60 lg:w-auto">
        {busy ? "Đang kiểm tra…" : message || !seconds ? "Kiểm tra trạng thái" : "Tiếp tục thanh toán"}
      </button>
      <p className="max-w-64 text-left leading-5 text-zinc-500 tabular-nums lg:text-right" role={message ? "status" : undefined}>
        {message || (seconds ? "Còn " + remaining : "Link đã hết hạn")}
      </p>
    </div>
  );
}

export function PaymentHistoryRow({ item }: { item: PaymentHistoryItem }) {
  const isSuccess = item.status === "SUCCESS";

  return (
    <div className="grid grid-cols-2 items-start gap-x-4 gap-y-3 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_8rem_10rem_15rem] lg:items-center lg:gap-5">
      <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50">
          <Image
            src="/icon/coin.svg"
            alt="Xu"
            width={22}
            height={22}
            className="h-5 w-5 object-contain"
          />
        </div>

        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-900">
            {item.packageName}
          </p>
          <p className="mt-1 break-all text-xs leading-5 text-zinc-500">
            Mã đơn: <span className="font-medium text-zinc-600">{item.orderCode}</span>
          </p>
        </div>
      </div>

      <div className="text-left lg:text-right">
        <p className="text-sm font-bold tabular-nums text-zinc-900">
          {formatCurrency(item.amount)}
        </p>
        <p
          className={`mt-0.5 text-xs font-semibold tabular-nums ${
            isSuccess ? "text-amber-600" : "text-zinc-400"
          }`}
        >
          {isSuccess ? `+${item.totalCoin.toLocaleString("vi-VN")} Xu` : `${item.totalCoin.toLocaleString("vi-VN")} Xu`}
        </p>
      </div>

      <div className="flex flex-col items-end gap-1.5 text-right">
        {item.linkExpired ? (
          <span className="text-xs font-semibold text-zinc-600">Hết hạn thanh toán</span>
        ) : (
          <PaymentStatusBadge status={item.status} />
        )}
        <p className="text-xs text-zinc-500">
          {formatDateTime(item.createdAt)}
        </p>
      </div>

      <div className="col-span-2 flex flex-col items-start border-t border-zinc-100 pt-3 lg:col-span-1 lg:items-end lg:border-0 lg:pt-0">
        {(item.status === "PENDING" || item.linkExpired) && item.expiresAt && (
          <ResumePayment orderCode={item.orderCode} expiresAt={item.expiresAt} />
        )}
        {item.status === "FAILED" && !item.linkExpired && item.expiresAt && (
          <Link href="/nap-xu" className="inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50">Nạp lại</Link>
        )}
      </div>
    </div>
  );
}
