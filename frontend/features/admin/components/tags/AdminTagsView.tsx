"use client";

import { useConfirmDialog } from "@/components/ui/ConfirmDialog";

import React, { useState } from "react";
import { Button } from "@/components/ui";
import {
  type TagItem,
  useCreateTag,
  useDeleteTag,
  useSeedTags,
  useTags,
  useUpdateTag,
} from "@/features/tags";
import {
  TagFilterBar,
  TagTable,
  TagFormModal,
  TagDeleteModal,
  TagPagination,
  AdminStatCard,
  AdminDonutChart,
  AdminBarChart,
} from "@/features/admin";

export const AdminTagsView: React.FC = () => {
  const confirmAction = useConfirmDialog();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">(
    "ALL"
  );
  const [showCharts, setShowCharts] = useState(false);

  // Modal State
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState<TagItem | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [tagToDelete, setTagToDelete] = useState<TagItem | null>(null);

  // Queries & Mutations
  const isActiveParam =
    statusFilter === "ACTIVE" ? true : statusFilter === "INACTIVE" ? false : undefined;

  const { data, isLoading, refetch } = useTags({
    page,
    limit: 10,
    search: search.trim() || undefined,
    isActive: isActiveParam,
    sortBy: "createdAt",
    sortOrder: "desc",
  });

  // Query tất cả thẻ tag để tính toán số liệu thống kê cho StatCards
  const { data: allTagsData } = useTags({
    page: 1,
    limit: 100,
  });

  const createMutation = useCreateTag();
  const updateMutation = useUpdateTag();
  const deleteMutation = useDeleteTag();
  const seedMutation = useSeedTags();

  const items = data?.items ?? [];
  const totalPages = data?.pagination?.totalPages ?? 1;
  const totalItems = data?.pagination?.totalItems ?? items.length;

  const allItems = allTagsData?.items ?? items;
  const totalTags = allTagsData?.pagination?.totalItems ?? allItems.length;
  const activeCount = allItems.filter((t) => t.isActive).length;
  const inactiveCount = allItems.filter((t) => !t.isActive).length;

  // Xử lý đổi filter hoặc search -> reset về trang 1
  const handleSearchChange = (val: string) => {
    setSearch(val);
    setPage(1);
  };

  const handleStatusFilterChange = (status: "ALL" | "ACTIVE" | "INACTIVE") => {
    setStatusFilter(status);
    setPage(1);
  };

  // Mở modal tạo mới
  const handleOpenCreate = () => {
    setSelectedTag(null);
    setFormModalOpen(true);
  };

  // Mở modal chỉnh sửa
  const handleOpenEdit = (tag: TagItem) => {
    setSelectedTag(tag);
    setFormModalOpen(true);
  };

  // Mở modal xác nhận xóa
  const handleOpenDelete = (tag: TagItem) => {
    setTagToDelete(tag);
    setDeleteModalOpen(true);
  };

  // Xử lý submit form (Tạo mới hoặc Sửa)
  const handleFormSubmit = async (formData: {
    name: string;
    slug?: string;
    isActive: boolean;
  }) => {
    if (selectedTag) {
      await updateMutation.mutateAsync({
        id: selectedTag._id,
        payload: formData,
      });
    } else {
      await createMutation.mutateAsync(formData);
    }
  };

  // Xử lý xác nhận xóa
  const handleConfirmDelete = async () => {
    if (!tagToDelete) return;
    try {
      await deleteMutation.mutateAsync(tagToDelete._id);
      setDeleteModalOpen(false);
      setTagToDelete(null);
    } catch {
      // Error handled by mutation
    }
  };

  // Xử lý nạp dữ liệu tag mẫu
  const handleSeed = async () => {
    const confirmed = await confirmAction({
      title: "Thêm thẻ tag mẫu?",
      description: "Thêm danh sách thẻ tag mặc định vào hệ thống.",
      confirmLabel: "Thêm thẻ tag mẫu",
      variant: "default",
    });
    if (!confirmed) return;
    await seedMutation.mutateAsync();
  };

  return (
    <div className="space-y-6">
      {/* Tiêu đề & Nút hành động */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="admin-page-title text-2xl font-semibold text-gray-900 tracking-tight">
            Quản lý Thẻ Tag
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Quản lý các thẻ phân loại đặc trưng của truyện (như Hệ thống, Xuyên không, Trùng sinh...)
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowCharts(!showCharts)}
            className="border-admin-brand-200 text-admin-brand-700 bg-admin-brand-50/60 hover:bg-admin-brand-100"
            leftIcon={
              <svg className="w-4 h-4 text-admin-brand-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            }
          >
            {showCharts ? "Ẩn biểu đồ" : "Biểu đồ phân bổ"}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleSeed}
            disabled={seedMutation.isPending}
            className="border-gray-200 text-gray-700 hover:bg-gray-50"
            leftIcon={
              <svg
                className={`w-4 h-4 text-gray-500 ${
                  seedMutation.isPending ? "animate-spin" : ""
                }`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
            }
          >
            {seedMutation.isPending ? "Đang nạp..." : "Nạp tag mẫu"}
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenCreate}
            className="bg-admin-brand-500 hover:bg-admin-brand-600 text-white shadow-admin-card font-semibold"
            leftIcon={
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
            }
          >
            Thêm thẻ tag
          </Button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard
          label="Tổng thẻ tag"
          value={totalTags}
          color="border-admin-brand-100 text-admin-brand-800"
          isActive={statusFilter === "ALL"}
          onClick={() => handleStatusFilterChange("ALL")}
          icon={
            <svg className="w-6 h-6 text-admin-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
            </svg>
          }
        />
        <AdminStatCard
          label="Đang hoạt động"
          value={activeCount}
          color="border-emerald-100 text-emerald-800"
          isActive={statusFilter === "ACTIVE"}
          onClick={() => handleStatusFilterChange("ACTIVE")}
          icon={
            <svg className="w-6 h-6 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
        />
        <AdminStatCard
          label="Đang ẩn / Khóa"
          value={inactiveCount}
          color="border-amber-100 text-amber-800"
          isActive={statusFilter === "INACTIVE"}
          onClick={() => handleStatusFilterChange("INACTIVE")}
          icon={
            <svg className="w-6 h-6 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
            </svg>
          }
        />
        <AdminStatCard
          label="Hiển thị theo trang"
          value={items.length}
          color="border-purple-100 text-purple-800"
          icon={
            <svg className="w-6 h-6 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
            </svg>
          }
        />
      </div>

      {/* Biểu đồ phân bổ trạng thái thẻ tag */}
      {showCharts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in duration-300">
          <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-admin-card">
            <AdminDonutChart
              title="Tỷ Lệ Trạng Thái Thẻ Tag"
              subtitle="Cơ cấu thẻ tag đang hoạt động so với tạm khóa"
              data={[
                { id: "active", name: "Đang hoạt động", value: activeCount, color: "#10b981" },
                { id: "inactive", name: "Tạm khóa", value: inactiveCount, color: "#f59e0b" },
              ]}
              size={170}
              thickness={24}
              centerLabel="Tổng thẻ"
              centerValue={totalTags}
            />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-admin-card">
            <AdminBarChart
              title="Số Lượng Thẻ Tag"
              subtitle="Thống kê số lượng thẻ tag theo trạng thái"
              data={[
                { label: "Hoạt động", value: activeCount, color: "#10b981" },
                { label: "Tạm khóa", value: inactiveCount, color: "#f59e0b" },
              ]}
              height={200}
              primaryLegend="Số lượng tag"
            />
          </div>
        </div>
      )}

      {/* Thanh tìm kiếm & Bộ lọc */}
      <TagFilterBar
        search={search}
        onSearchChange={handleSearchChange}
        statusFilter={statusFilter}
        onStatusFilterChange={handleStatusFilterChange}
        isLoading={isLoading}
        totalItems={totalItems}
        onRefresh={() => refetch()}
      />

      {/* Bảng danh sách thẻ tag */}
      <TagTable
        items={items}
        isLoading={isLoading}
        page={page}
        limit={10}
        onEdit={handleOpenEdit}
        onDelete={handleOpenDelete}
      />

      {/* Phân trang */}
      <TagPagination
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
      />

      {/* Modal Tạo mới / Chỉnh sửa */}
      <TagFormModal
        open={formModalOpen}
        tag={selectedTag}
        isLoading={createMutation.isPending || updateMutation.isPending}
        onClose={() => {
          setFormModalOpen(false);
          setSelectedTag(null);
        }}
        onSubmit={handleFormSubmit}
      />

      {/* Modal Xác nhận xóa */}
      <TagDeleteModal
        open={deleteModalOpen}
        tag={tagToDelete}
        isLoading={deleteMutation.isPending}
        onClose={() => {
          setDeleteModalOpen(false);
          setTagToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
