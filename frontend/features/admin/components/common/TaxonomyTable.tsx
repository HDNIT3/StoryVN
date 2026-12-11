"use client";

import React from "react";

interface TaxonomyItem {
  _id: string;
  name: string;
  slug: string;
  description?: string | null;
  isActive: boolean;
  createdAt?: string;
}

export interface TaxonomyTableProps<T extends TaxonomyItem> {
  items: T[];
  isLoading: boolean;
  page?: number;
  limit?: number;
  onEdit: (item: T) => void;
  onDelete: (item: T) => void;
}

const tableConfig = {
  category: {
    entity: "thể loại",
    description: true,
    nameWidth: "w-28",
    emptyIcon:
      "M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z",
  },
  tag: {
    entity: "thẻ tag",
    description: false,
    nameWidth: "w-32",
    emptyIcon:
      "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z",
  },
};
type TableConfig = (typeof tableConfig)[keyof typeof tableConfig];

const formatDate = (dateString?: string) => {
  if (!dateString) return "—";
  try {
    const d = new Date(dateString);
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateString;
  }
};

function SkeletonRow({ config }: { config: TableConfig }) {
  return (
    <tr className="animate-pulse">
      <td className="py-4 px-5 text-center">
        <div className="h-4 bg-gray-200 rounded w-6 mx-auto" />
      </td>
      <td className="py-4 px-5">
        <div className={`h-4 bg-gray-200 rounded ${config.nameWidth}`} />
      </td>
      <td className="py-4 px-5">
        <div className="h-4 bg-gray-100 rounded w-24" />
      </td>
      {config.description && (
        <td className="py-4 px-5">
          <div className="h-4 bg-gray-100 rounded w-48" />
        </td>
      )}
      <td className="py-4 px-5 text-center">
        <div className="h-5 bg-gray-200 rounded-full w-20 mx-auto" />
      </td>
      <td className="py-4 px-5">
        <div className="h-4 bg-gray-100 rounded w-28" />
      </td>
      <td className="py-4 px-5 text-right">
        <div className="h-7 bg-gray-200 rounded w-16 ml-auto" />
      </td>
    </tr>
  );
}

function EmptyRow({ config }: { config: TableConfig }) {
  return (
    <tr>
      <td
        colSpan={config.description ? 7 : 6}
        className="py-4 text-center text-gray-400"
      >
        <div className="flex flex-col items-center justify-center gap-2">
          <div className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-1">
            <svg
              className="w-6 h-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d={config.emptyIcon}
              />
            </svg>
          </div>
          <p className="text-sm font-medium text-gray-600">{`Không tìm thấy ${config.entity} nào`}</p>
          <p className="text-xs text-gray-400">
            {`Hãy thử thay đổi bộ lọc hoặc thêm ${config.entity} mới`}
          </p>
        </div>
      </td>
    </tr>
  );
}

function TaxonomyRow<T extends TaxonomyItem>({
  cat,
  stt,
  config,
  onEdit,
  onDelete,
}: Pick<TaxonomyTableProps<T>, "onEdit" | "onDelete"> & {
  cat: T;
  stt: number;
  config: TableConfig;
}) {
  return (
    <tr className="hover:bg-gray-50/70 transition-colors group">
      {/* Cột STT */}
      <td className="py-4 px-5 text-center font-medium text-sm text-gray-400">
        {stt}
      </td>

      {/* Tên thể loại */}
      <td className="py-4 px-5 font-semibold text-gray-900">{cat.name}</td>

      {/* Slug */}
      <td className="py-4 px-5 font-mono text-sm text-gray-500">
        <span className="bg-gray-100 text-gray-600 px-2.5 py-1 rounded-md border border-gray-200">
          {cat.slug}
        </span>
      </td>

      {/* Mô tả */}
      {config.description && (
        <td
          className="py-4 px-5 text-sm text-gray-500 max-w-xs truncate"
          title={cat.description || undefined}
        >
          {cat.description || (
            <span className="text-gray-300 italic">Không có mô tả</span>
          )}
        </td>
      )}

      {/* Trạng thái */}
      <td className="py-4 px-5 text-center">
        {cat.isActive ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Hoạt động
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 border border-gray-200">
            <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
            Tạm khóa
          </span>
        )}
      </td>

      {/* Ngày tạo */}
      <td className="py-4 px-5 text-sm text-gray-500">
        {formatDate(cat.createdAt)}
      </td>

      {/* Thao tác */}
      <td className="py-4 px-5 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <button
            onClick={() => onEdit(cat)}
            className="w-8 h-8 rounded-lg border border-admin-brand-200 bg-admin-brand-50 text-admin-brand-700 hover:bg-admin-brand-600 hover:text-white hover:border-admin-brand-600 flex items-center justify-center transition-all cursor-pointer shadow-admin-card "
            title={`Chỉnh sửa ${config.entity}`}
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
              />
            </svg>
          </button>

          <button
            onClick={() => onDelete(cat)}
            className="w-8 h-8 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white hover:border-rose-600 flex items-center justify-center transition-all cursor-pointer shadow-admin-card "
            title={`Xóa ${config.entity}`}
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
          </button>
        </div>
      </td>
    </tr>
  );
}

function TaxonomyRows<T extends TaxonomyItem>({
  items,
  isLoading,
  page,
  limit,
  config,
  onEdit,
  onDelete,
}: TaxonomyTableProps<T> & {
  config: TableConfig;
  page: number;
  limit: number;
}) {
  if (isLoading && items.length === 0)
    return Array.from({ length: 5 }).map((_, index) => (
      <SkeletonRow key={index} config={config} />
    ));
  if (items.length === 0) return <EmptyRow config={config} />;
  return items.map((item, index) => (
    <TaxonomyRow
      key={item._id}
      cat={item}
      stt={(page - 1) * limit + index + 1}
      config={config}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  ));
}

export function TaxonomyTable<T extends TaxonomyItem>({
  variant,
  page = 1,
  limit = 10,
  ...props
}: TaxonomyTableProps<T> & { variant: keyof typeof tableConfig }) {
  const config = tableConfig[variant];
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-admin-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="admin-data-table w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-gray-50/80 border-b border-gray-200 text-gray-500 font-semibold text-xs tracking-wider uppercase">
              <th className="py-3.5 px-5 text-center w-16">STT</th>
              <th className="py-3.5 px-5">{`Tên ${config.entity}`}</th>
              <th className="py-3.5 px-5">Định danh (Slug)</th>
              {config.description && <th className="py-3.5 px-5">Mô tả</th>}
              <th className="py-3.5 px-5 text-center">Trạng thái</th>
              <th className="py-3.5 px-5">Ngày tạo</th>
              <th className="py-3.5 px-5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-700">
            <TaxonomyRows
              {...props}
              config={config}
              page={page}
              limit={limit}
            />
          </tbody>
        </table>
      </div>
    </div>
  );
}
