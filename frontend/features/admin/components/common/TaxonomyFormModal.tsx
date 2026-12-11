"use client";

import { getApiErrorMessage } from "@/lib/api";

import React, { useState } from "react";
import { Button } from "@/components/ui";
import { toSlug } from "@/lib/utils/slug";
import { taxonomyFormConfig } from "./taxonomy-form.config";

type Kind = keyof typeof taxonomyFormConfig;
interface Entity { name: string; slug: string; description?: string | null; isActive: boolean }
interface Props {
  open: boolean;
  kind: Kind;
  entity: Entity | null;
  isLoading: boolean;
  onClose: () => void;
  onSubmit: (data: { name: string; slug?: string; description?: string; isActive: boolean }) => Promise<void>;
}

export function TaxonomyFormModal({
  open,
  entity,
  kind,
  isLoading,
  onClose,
  onSubmit,
}: Props) {
  const [name, setName] = useState(entity?.name ?? "");
  const [slug, setSlug] = useState(entity?.slug ?? "");
  const [description, setDescription] = useState(entity?.description ?? "");
  const [isManualSlug, setIsManualSlug] = useState(Boolean(entity));
  const [isActive, setIsActive] = useState(entity?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);

  const isEdit = Boolean(entity);
  const config = taxonomyFormConfig[kind];


  if (!open) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    setError(null);
    if (!isManualSlug) {
      setSlug(toSlug(val));
    }
  };

  const handleSlugChange = (val: string) => {
    setIsManualSlug(true);
    setSlug(toSlug(val));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(config.emptyName);
      return;
    }
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      setError(config.invalidName);
      return;
    }

    try {
      await onSubmit({
        name: trimmedName,
        slug: slug.trim() ? slug.trim() : undefined,
        ...(kind === "category" ? { description: description.trim() ? description.trim() : undefined } : {}),
        isActive,
      });
      onClose();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, "Đã có lỗi xảy ra"));
    }
  };

  return (
    <div className="admin-dialog-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-gray-900/40 transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className={`admin-dialog relative bg-white rounded-2xl shadow-xl border border-gray-200 w-full ${config.width} overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200`}>
        {/* Header */}
        <div className="admin-dialog-header px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-admin-brand-50 text-admin-brand-600 flex items-center justify-center border border-admin-brand-100/60">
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
                  d={config.iconPath}
                />
              </svg>
            </div>
            <h3 className="admin-dialog-title text-xl font-semibold text-gray-900">
              {isEdit ? config.editTitle : config.newTitle}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="admin-dialog-close p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit}>
          <div className={config.bodyClass}>
            {error && (
              <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-600 rounded-xl">
                {error}
              </div>
            )}

            {/* Tên Thể Loại */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                {config.nameLabel} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder={config.namePlaceholder}
                className="w-full px-3.5 py-2.5 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-colors"
                autoFocus
              />
              <p className="text-xs text-gray-400 mt-1">
                {config.nameHint}
              </p>
            </div>

            {/* Slug URL */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-gray-700">
                  Định danh URL (Slug)
                </label>
                {isManualSlug && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsManualSlug(false);
                      setSlug(toSlug(name));
                    }}
                    className="text-sm text-admin-brand-600 hover:underline cursor-pointer"
                  >
                    Tự sinh theo tên
                  </button>
                )}
              </div>
              <input
                type="text"
                value={slug}
                onChange={(e) => handleSlugChange(e.target.value)}
                placeholder={config.slugPlaceholder}
                className="w-full px-3.5 py-2.5 font-mono text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-colors"
              />
              <p className="text-xs text-gray-400 mt-1">
                {config.slugHint}
              </p>
            </div>

            {/* Mô tả thể loại */}
            {kind === "category" && <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Mô tả chi tiết (Tùy chọn)
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Mô tả tóm tắt về đặc trưng của thể loại này..."
                className="w-full px-3.5 py-2.5 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-colors resize-none"
              />
            </div>}

            {/* Trạng thái hoạt động */}
            <div className={config.activeClass}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 text-admin-brand-600 border-gray-300 rounded focus:ring-admin-brand-500 cursor-pointer"
                />
                <span className="text-sm font-medium text-gray-700">
                  {config.activeLabel}
                </span>
              </label>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="admin-dialog-footer px-6 py-4 bg-gray-50/70 border-t border-gray-100 flex items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isLoading}
              className="border-gray-200 text-gray-700 hover:bg-gray-100"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isLoading}
              className="bg-admin-brand-500 hover:bg-admin-brand-600 text-white"
            >
              {isLoading
                ? "Đang lưu..."
                : isEdit
                ? "Lưu thay đổi"
                : config.submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

