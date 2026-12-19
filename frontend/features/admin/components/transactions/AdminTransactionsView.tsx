"use client";

import React, { useState } from "react";
import Image from "next/image";
import { useAdminTransactions } from "@/features/admin/queries/useAdminTransactionQueries";
import { DateRangeToolbar, useDateRange } from "@/components/statistics";
import { toast } from "@/lib/toast";
import type { PaymentEnvironment } from "@/features/payments/types";
import { AdminStatCard } from "@/features/admin/components/common/AdminStatCard";
import { AdminAreaChart, AdminDonutChart } from "../charts";
import type { AdminTransactionItem, TransactionStatus } from "@/features/payments";
import { TransactionFilterBar } from "./TransactionFilterBar";
import { TransactionTable } from "./TransactionTable";
import { TransactionDetailModal } from "./TransactionDetailModal";

export function AdminTransactionsView() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TransactionStatus | "">("");
  const [selectedTx, setSelectedTx] = useState<AdminTransactionItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [showCharts, setShowCharts] = useState(true);

  const dates = useDateRange();
  const [environment, setEnvironment] = useState<PaymentEnvironment | "">("");
  const [exporting, setExporting] = useState<"pdf" | "xlsx" | null>(null);
  const dateRange = {
    ...dates,
    setMode: (mode: typeof dates.mode) => { dates.setMode(mode); setPage(1); },
    setValue: (value: React.SetStateAction<string>) => { dates.setValue(value); setPage(1); },
    setEndValue: (value: React.SetStateAction<string>) => { dates.setEndValue(value); setPage(1); },
  };
  const filters = {
    ...dates.range,
    environment: environment || undefined,
    search: search.trim() || undefined,
    status: status || undefined,
    sortBy: "reportAt",
    sortOrder: "desc" as const,
  };
  const { data, isLoading, isFetching, isError, refetch } = useAdminTransactions({
    ...filters, page, limit: 10,
  }, dates.isValid);

  const download = async (format: "pdf" | "xlsx") => {
    setExporting(format);
    try {
      const { exportTransactions } = await import("./transaction-report");
      await exportTransactions(filters, format);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể xuất báo cáo. Vui lòng thử lại.");
    } finally {
      setExporting(null);
    }
  };

  const items = data?.items || [];
  const meta = data?.meta || { page: 1, limit: 10, total: 0, totalPages: 1 };
  const stats = data?.stats || {
    liveAmount: 0, sandboxCount: 0, unknownCount: 0, missingPaidAt: 0,
    totalRevenue: 0,
    totalTransactions: 0,
    successCount: 0,
    pendingCount: 0,
    failedCount: 0,
    totalCoinSold: 0,
  };

  const handleSearchChange = (val: string) => {
    setSearch(val);
    setPage(1);
  };

  const handleStatusChange = (val: TransactionStatus | "") => {
    setStatus(val);
    setPage(1);
  };

  const handleReset = () => {
    dates.setMode("all");
    setEnvironment("");
    setSearch("");
    setStatus("");
    setPage(1);
  };

  const handleViewDetail = (tx: AdminTransactionItem) => {
    setSelectedTx(tx);
    setModalOpen(true);
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
    }).format(val);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="admin-page-title text-2xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
              Quản lý Giao Dịch Nạp Xu
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-admin-brand-50 text-admin-brand-700 border border-admin-brand-200">
              VNPay
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Đối soát tiền nạp và số Xu đã cấp theo kỳ. Thời gian hiển thị theo giờ Việt Nam (UTC+7).
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowCharts(!showCharts)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-admin-brand-50 hover:bg-admin-brand-100 text-admin-brand-700 border border-admin-brand-200 rounded-lg text-sm font-semibold transition-all shadow-admin-card cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            <span>{showCharts ? "Ẩn biểu đồ" : "Xem biểu đồ"}</span>
          </button>

          <button
            type="button"
            disabled={!dates.isValid || isFetching} onClick={() => refetch()}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-white hover:bg-gray-50 active:bg-gray-100 border border-gray-300 text-gray-700 rounded-lg text-sm font-semibold transition-all shadow-admin-card cursor-pointer"
          >
            <svg className="w-3.5 h-3.5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-80"><DateRangeToolbar dateRange={dateRange} allowQuarter /></div>
          <label className="text-xs font-semibold text-gray-600">Môi trường
            <select className="mt-1 block rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm" value={environment}
              onChange={e => { setEnvironment(e.target.value as PaymentEnvironment | ""); setPage(1); }}>
              <option value="">Tất cả môi trường</option>
              <option value="live">Thanh toán thật</option>
              <option value="sandbox">Thử nghiệm</option>
              <option value="unknown">Chưa xác định</option>
            </select>
          </label>
          <div className="flex gap-2">
            {(["xlsx", "pdf"] as const).map(format => (
              <button key={format} type="button" onClick={() => download(format)}
                disabled={!dates.isValid || isError || isFetching || !meta.total || !!exporting}
                className={`rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${format === "pdf" ? "border-admin-brand-600 bg-admin-brand-600 text-white hover:bg-admin-brand-700" : "border-admin-brand-200 bg-white text-admin-brand-700 hover:bg-admin-brand-50"}`}>
                {exporting === format ? "Đang xuất…" : format === "pdf" ? "Xuất PDF" : "Xuất Excel"}
              </button>
            ))}
          </div>
        </div>
      <TransactionFilterBar
        search={search}
        onSearchChange={handleSearchChange}
        status={status}
        onStatusChange={handleStatusChange}
        onReset={handleReset}
      />

        <div className="space-y-1 text-xs leading-relaxed text-gray-600">
          <p>Chỉ cộng đơn thành công theo thời điểm thanh toán VNPay. Đơn khác tính theo ngày tạo. Báo cáo chưa trừ phí, hoàn tiền hoặc tính thuế.</p>
          {stats.sandboxCount + stats.unknownCount > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-900">
            <strong>Tiền nạp thật trong bộ lọc {formatCurrency(stats.liveAmount)}.</strong> Kết quả có {stats.sandboxCount} đơn thử nghiệm và {stats.unknownCount} đơn chưa rõ nguồn. Chọn “Thanh toán thật” để tách riêng khi đối soát.
          </p>}
          {stats.missingPaidAt > 0 && <p className="text-amber-800">{stats.missingPaidAt} đơn thành công thiếu giờ thanh toán, tạm tính theo ngày tạo. Cần đối chiếu lại với VNPay.</p>}
        </div>
      </section>

      {isError && <p role="alert">Không tải được giao dịch. Vui lòng làm mới.</p>}
      {dates.isValid && !isError && !isLoading && <>
      {showCharts && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 animate-in fade-in duration-300">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-5 shadow-admin-card">
            <AdminAreaChart
              title="Tiền nạp thành công theo kỳ"
              subtitle="Các kỳ có giao dịch trong bộ lọc hiện tại · VND"
              data={(data?.timeline || []).map((t) => ({
                label: t.period.split("-").reverse().join("/"),
                value: t.revenue,
                secondaryValue: t.transactions,
                tooltipTitle: t.period.split("-").reverse().join("/"),
              }))}
              height={220}
              valuePrefix="₫"
              secondaryLabel="Số giao dịch"
              colorScheme="emerald"
              formatValue={(val) => {
                if (val >= 1_000_000) return (val / 1_000_000).toFixed(1) + "M";
                if (val >= 1_000) return (val / 1_000).toFixed(0) + "k";
                return val.toLocaleString("vi-VN");
              }}
            />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-admin-card">
            <AdminDonutChart
              title="Tỷ Lệ Trạng Thái Giao Dịch"
              subtitle="Cơ cấu các lệnh nạp xu theo trạng thái"
              data={[
                { id: "success", name: "Thành công", value: stats.successCount, color: "#10b981" },
                { id: "pending", name: "Chờ xác nhận", value: stats.pendingCount, color: "#3b82f6" },
                { id: "failed", name: "Thất bại / Hủy", value: stats.failedCount, color: "#f43f5e" },
              ]}
              size={170}
              thickness={24}
              centerLabel="Tổng lệnh"
              centerValue={stats.totalTransactions}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard
          label={stats.sandboxCount + stats.unknownCount ? "Tổng nạp gồm mọi nguồn đã lọc" : "Tiền nạp thành công"}
          value={formatCurrency(stats.totalRevenue)}
          icon={
            <svg className="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
          color="border-emerald-200 text-emerald-800"
        />

        <AdminStatCard
          label="Đã Thanh Toán (Thành công)"
          value={stats.successCount}
          icon={
            <svg className="w-5 h-5 text-admin-brand-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
          color="border-admin-brand-200 text-admin-brand-800"
          badge={
            <div className="flex items-center gap-1 font-medium text-amber-600 text-xs">
              <Image src="/icon/coin.svg" alt="Xu" width={14} height={14} className="w-3.5 h-3.5 object-contain" />
              <span>{stats.totalCoinSold.toLocaleString("vi-VN")} Xu</span>
            </div>
          }
        />

        <AdminStatCard
          label="Đang Chờ Xác Nhận"
          value={stats.pendingCount}
          icon={
            <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
          color="border-blue-200 text-blue-800"
          hasAlert={stats.pendingCount > 0}
          onClick={() => handleStatusChange(status === "PENDING" ? "" : "PENDING")}
          isActive={status === "PENDING"}
        />

        <AdminStatCard
          label="Thất Bại / Đã Hủy"
          value={stats.failedCount}
          icon={
            <svg className="w-5 h-5 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
          color="border-rose-200 text-rose-800"
          onClick={() => handleStatusChange(status === "FAILED" ? "" : "FAILED")}
          isActive={status === "FAILED"}
        />
      </div>

      </>}
      {dates.isValid && !isError && <TransactionTable
        items={items}
        isLoading={isLoading}
        onViewDetail={handleViewDetail}
      />}

      {meta.totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs text-gray-500">
          <span>
            Hiển thị <strong className="text-gray-800">{items.length}</strong> /{" "}
            <strong className="text-gray-800">{meta.total}</strong> giao dịch (Trang{" "}
            <strong className="text-gray-800">{meta.page}</strong> / {meta.totalPages})
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              ← Trước
            </button>

            {Array.from({ length: meta.totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === meta.totalPages || Math.abs(p - page) <= 1)
              .map((p, idx, arr) => {
                const prev = arr[idx - 1];
                const showEllipsis = prev && p - prev > 1;

                return (
                  <React.Fragment key={p}>
                    {showEllipsis && <span className="px-1 text-gray-400">...</span>}
                    <button
                      type="button"
                      onClick={() => setPage(p)}
                      className={`w-8 h-8 rounded-lg font-medium transition-all cursor-pointer ${
                        page === p
                          ? "bg-admin-brand-600 text-white shadow-admin-card"
                          : "border border-gray-200 bg-white hover:bg-gray-50 text-gray-700"
                      }`}
                    >
                      {p}
                    </button>
                  </React.Fragment>
                );
              })}

            <button
              type="button"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Sau →
            </button>
          </div>
        </div>
      )}

      <TransactionDetailModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        transaction={selectedTx}
      />
    </div>
  );
}

