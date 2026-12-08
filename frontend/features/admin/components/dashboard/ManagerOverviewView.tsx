"use client";

import Link from "next/link";
import { useAdminContentStatistics } from "../../queries/useAdminDashboardQueries";
import { AdminUrgentQueueCard } from "../charts";
import { AdminContentStatisticsView } from "./AdminContentStatisticsView";

const shortcuts = [
  { href: "/quan-ly/bao-cao", label: "Báo cáo vi phạm", description: "Xem và xử lý báo cáo nội dung." },
  { href: "/quan-ly/ho-tro", label: "Tiếp nhận hỗ trợ", description: "Theo dõi và phản hồi yêu cầu hỗ trợ." },
  { href: "/quan-ly/rut-tien", label: "Xử lý rút nhuận bút", description: "Tiếp tục xử lý các đơn rút nhuận bút." },
];

export function ManagerOverviewView() {
  // Không lọc theo ngày để các yêu cầu cũ còn chờ duyệt vẫn xuất hiện.
  const { data, isFetching, isError, refetch } = useAdminContentStatistics({});

  return (
    <AdminContentStatisticsView title="Tổng quan" showQueue={false}
      overviewError={isError ? { retry: () => void refetch({ cancelRefetch: false }), isFetching } : undefined} overview={
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Công việc chờ xử lý</h2>
          <p className="mt-1 text-sm text-gray-500">Theo dõi nội dung chờ duyệt và truy cập nhanh các công việc quản lý.</p>
        </div>
        <button type="button" onClick={() => void refetch()} disabled={isFetching}
          className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {isFetching ? "Đang tải..." : "Làm mới"}
        </button>
      </div>

      {isError ? null : data ? (
        <div aria-busy={isFetching}>
          <AdminUrgentQueueCard
            stories={data.urgentQueue.stories}
            chapters={data.urgentQueue.chapters}
            authorRequests={data.urgentQueue.authorRequests}
            totalPendingStories={data.pending.stories}
            totalPendingChapters={data.pending.chapters}
            totalPendingAuthorRequests={data.pending.authorRequests}
          />
        </div>
      ) : <p role="status" className="py-8 text-center text-sm text-gray-500">Đang tải công việc chờ xử lý...</p>}

      <section aria-labelledby="manager-shortcuts-title" className="space-y-3">
        <h2 id="manager-shortcuts-title" className="text-lg font-semibold text-gray-900">Lối tắt công việc</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {shortcuts.map(({ href, label, description }) => (
            <Link key={href} href={href} className="rounded-xl border border-gray-200 bg-white p-4 shadow-admin-card transition-colors hover:border-admin-brand-200 hover:bg-admin-brand-50">
              <h3 className="text-sm font-semibold text-admin-brand-700">{label}</h3>
              <p className="mt-2 text-xs text-gray-500">{description}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
    } />
  );
}
