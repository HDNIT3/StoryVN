"use client";

import React, { useState, useRef, useId, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCreateStory, useUpdateStory } from "@/features/stories";
import { useAllCategories } from "@/features/categories";
import { useTags } from "@/features/tags";
import {
  CreateStoryPayload,
  StoryAgeRating,
  StoryItem,
  StoryProgressState,
  StoryVisibility,
  UpdateStoryPayload,
} from "@/features/stories";
import { uploadService } from "@/features/upload";
import { toast } from "@/lib/toast";
import { GenrePickerModal } from "./GenrePickerModal";
import { TagPickerModal } from "./TagPickerModal";
import { ImageCropperModal } from "./ImageCropperModal";
import { StoryBasicInfoFields } from "./StoryBasicInfoFields";
import { StoryGenresAndTagsFields } from "./StoryGenresAndTagsFields";
import { StoryCoverUploader } from "./StoryCoverUploader";
import { StoryPublishSettings } from "./StoryPublishSettings";
import { StoryRevisionHistoryPanel } from "./StoryRevisionHistoryPanel";

interface StoryStepFormProps {
  isEdit?: boolean;
  initialStory?: StoryItem | null;
}

async function uploadedStoryCover(file: File) {
    const uploadRes = await uploadService.uploadImage(file, "covers");
    const fallbackUrl = "url" in uploadRes && typeof uploadRes.url === "string" ? uploadRes.url : "";
    const url = uploadRes.data?.url || fallbackUrl;
    if (!url) throw new Error("Không nhận được đường dẫn ảnh bìa");
    return url;
}

function resolveSelection(selection: string[], options: { _id: string; name: string }[]) {
  return selection.map((value) =>
    options.find(({ _id, name }) =>
      _id === value || name.trim().toLowerCase() === value.trim().toLowerCase()
    )?._id ?? value
  );
}

function sameSelection(current: string[], saved: string[]) {
  const savedIds = new Set(saved);
  const currentIds = new Set(current);
  return currentIds.size === savedIds.size && [...currentIds].every((id) => savedIds.has(id));
}

function savedStoryTaxonomies(initialStory: StoryItem | null | undefined, apiCategories: { _id: string; name: string }[], apiTags: { _id: string; name: string }[]) {
  const savedGenres = initialStory?.genreIds?.map((genre) =>
    typeof genre === "string" ? apiCategories.find((item) => item._id === genre)?.name ?? genre : genre.name
  ) ?? initialStory?.genres ?? [];
  const savedTags = initialStory?.tagIds?.map((tag) =>
    typeof tag === "string" ? apiTags.find((item) => item._id === tag)?.name ?? tag : tag.name
  ) ?? initialStory?.tags ?? [];
  return { savedGenres, savedTags };
}

function storyOperationalChanges(initialStory: StoryItem | null | undefined, progressState: StoryProgressState, savedProgress: StoryProgressState, visibility: StoryVisibility, savedVisibility: StoryVisibility, slug: string, resolvedGenreIds: string[], savedGenres: string[], apiCategories: { _id: string; name: string }[], resolvedTagIds: string[], savedTags: string[], apiTags: { _id: string; name: string }[]) {
  const settings: UpdateStoryPayload = {};
  if (progressState !== savedProgress) settings.progressState = progressState;
  if (!initialStory?.hiddenByModerator && visibility !== savedVisibility) settings.visibility = visibility;
  if (slug.trim() !== (initialStory?.slug ?? "") && slug.trim()) settings.slug = slug.trim();
  if (!sameSelection(resolvedGenreIds, resolveSelection(savedGenres, apiCategories))) {
    settings.genreIds = resolvedGenreIds;
  }
  if (!sameSelection(resolvedTagIds, resolveSelection(savedTags, apiTags))) {
    settings.tagIds = resolvedTagIds;
  }
  return settings;
}

function validStoryTaxonomySelection(isEdit: boolean, genreSelection: string[] | null, tagSelection: string[] | null, categoriesQuery: { isPending: boolean; isError: boolean }, tagsQuery: { isPending: boolean; isError: boolean }, resolvedGenreIds: string[], resolvedTagIds: string[], apiCategories: { _id: string }[], apiTags: { _id: string }[]): boolean {
    const checkGenres = !isEdit || genreSelection !== null;
    const checkTags = !isEdit || tagSelection !== null;
    if ((checkGenres && (categoriesQuery.isPending || categoriesQuery.isError)) ||
        (checkTags && (tagsQuery.isPending || tagsQuery.isError))) {
      toast.error("Chưa tải được thể loại hoặc thẻ. Vui lòng thử tải lại trước khi lưu.");
      return false;
    }
    if ((checkGenres && resolvedGenreIds.some((id) => !apiCategories.some((item) => item._id === id))) ||
        (checkTags && resolvedTagIds.some((id) => !apiTags.some((item) => item._id === id)))) {
      toast.error("Có thể loại hoặc thẻ không còn trong danh sách. Vui lòng chọn lại.");
      return false;
    }

    return true;
}

function newStoryPayload(title: string, description: string, finalCoverUrl: string, authorNote: string, ageRating: StoryAgeRating, slug: string, settings: UpdateStoryPayload, visibility: StoryVisibility, progressState: StoryProgressState): CreateStoryPayload {
        const payload: CreateStoryPayload = {
          title: title.trim(),
          description: description.trim(),
          coverImage: finalCoverUrl || undefined,
          authorNote: authorNote.trim() || undefined,
          ageRating,
          slug: slug.trim() || undefined,
          genreIds: settings.genreIds?.length ? settings.genreIds : undefined,
          tagIds: settings.tagIds?.length ? settings.tagIds : undefined,
          visibility,
          progressState,
        };
 return payload;
}

function useStoryStepFormState({ isEdit = false, initialStory }: StoryStepFormProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputId = useId();

  const createStoryMutation = useCreateStory();
  const updateStoryMutation = useUpdateStory();

  const storyId = initialStory?._id || initialStory?.id;

  // Luôn mở đúng bản sửa đang mở (chờ duyệt/nháp/bị từ chối) để tác giả chỉnh
  // tiếp trên chính bản đó, không quay về nội dung đang phát hành.
  const initialSource = useMemo<StoryItem | null | undefined>(() => {
    const revision = initialStory?.pendingRevision;
    if (!initialStory || !revision) return initialStory;
    return {
      ...initialStory,
      title: revision.title || initialStory.title,
      description: revision.description ?? initialStory.description,
      coverUrl: revision.coverUrl === undefined ? initialStory.coverUrl : revision.coverUrl,
      authorNote: revision.authorNote ?? initialStory.authorNote,
      ageRating: revision.ageRating ?? initialStory.ageRating,
    };
  }, [initialStory]);

  // Basic fields
  const [title, setTitle] = useState(initialSource?.title || "");
  const [slug, setSlug] = useState(initialStory?.slug || "");
  const [description, setDescription] = useState(initialSource?.description || "");
  const [ageRating, setAgeRating] = useState<StoryAgeRating>(
    initialSource?.ageRating || "ALL"
  );
  const [visibilityChoice, setVisibilityChoice] = useState<StoryVisibility>();
  const [authorNote, setAuthorNote] = useState(initialSource?.authorNote || "");
  const [progressChoice, setProgressChoice] = useState<StoryProgressState>();

  // Genres & Tags
  const [genreSelection, setGenreSelection] = useState<string[] | null>(null);
  const [genreModalOpen, setGenreModalOpen] = useState(false);
  const [tagSelection, setTagSelection] = useState<string[] | null>(null);
  const [tagModalOpen, setTagModalOpen] = useState(false);

  // Cover image
  const [coverSourceType, setCoverSourceType] = useState<"file" | "url">(
    initialSource?.coverUrl ? "url" : "file"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(initialSource?.coverUrl || "");
  const [imageUrlInput, setImageUrlInput] = useState<string>(initialSource?.coverUrl || "");
  const [imageLoadError, setImageLoadError] = useState(false);
  const [cropperOpen, setCropperOpen] = useState(false);
  const [rawImageSrcToCrop, setRawImageSrcToCrop] = useState<string>("");

  // Submitting states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // Categories & Tags
  const categoriesQuery = useAllCategories();
  const tagsQuery = useTags({ all: true });
  const apiCategories = categoriesQuery.data || [];
  const tagsData = tagsQuery.data;
  const apiTags = tagsData?.items || [];

  const { savedGenres, savedTags } = savedStoryTaxonomies(initialStory, apiCategories, apiTags);
  const selectedGenres = genreSelection ?? savedGenres;
  const selectedTags = tagSelection ?? savedTags;
  const resolvedGenreIds = resolveSelection(selectedGenres, apiCategories);
  const resolvedTagIds = resolveSelection(selectedTags, apiTags);

  const savedProgress = initialStory?.progressState ?? "ONGOING";
  const savedVisibility = initialStory?.visibility ?? "PUBLIC";
  const progressState = progressChoice ?? savedProgress;
  const visibility = initialStory?.hiddenByModerator ? "PRIVATE" : visibilityChoice ?? savedVisibility;
  const settings = storyOperationalChanges(initialStory, progressState, savedProgress, visibility, savedVisibility, slug, resolvedGenreIds, savedGenres, apiCategories, resolvedTagIds, savedTags, apiTags);
  const settingsChanged = Object.keys(settings).length > 0;
  const contentChanges: UpdateStoryPayload = {};
  if (title.trim() !== (initialSource?.title ?? "").trim()) contentChanges.title = title.trim();
  if (description.trim() !== (initialSource?.description ?? "").trim()) contentChanges.description = description.trim();
  if (authorNote.trim() !== (initialSource?.authorNote ?? "").trim()) contentChanges.authorNote = authorNote.trim();
  if (ageRating !== (initialSource?.ageRating ?? "ALL")) contentChanges.ageRating = ageRating;
  const coverChanged = Boolean(selectedFile) || previewUrl.trim() !== (initialSource?.coverUrl ?? "").trim();
  const contentChanged = coverChanged || Object.keys(contentChanges).length > 0;

  const generateSlug = (str: string) => {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d")
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-");
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!isEdit) {
      setSlug(generateSlug(val));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast.error("Chỉ chấp nhận file ảnh JPG, PNG, WEBP, GIF");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Kích thước file ảnh không được vượt quá 5MB");
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setImageLoadError(false);
    setImageUrlInput("");

    const img = new Image();
    img.onload = () => {
      const ratio = img.width / img.height;
      const targetRatio = 2 / 3;
      if (Math.abs(ratio - targetRatio) > 0.04) {
        setRawImageSrcToCrop(objectUrl);
        setCropperOpen(true);
      } else {
        setSelectedFile(file);
        setPreviewUrl(objectUrl);
      }
    };
    img.onerror = () => {
      setSelectedFile(file);
      setPreviewUrl(objectUrl);
    };
    img.src = objectUrl;
  };

  const handleCropComplete = (croppedFile: File, croppedUrl: string) => {
    setSelectedFile(croppedFile);
    setPreviewUrl(croppedUrl);
    setImageLoadError(false);
    setCropperOpen(false);
    toast.success("Đã căn chỉnh ảnh bìa theo chuẩn tỉ lệ 2:3!");
  };

  const handleUrlInputChange = (val: string) => {
    setImageUrlInput(val);
    setImageLoadError(false);
    setSelectedFile(null);
    setPreviewUrl(val.trim());
  };

  const handleRemoveCover = () => {
    setSelectedFile(null);
    setPreviewUrl("");
    setImageUrlInput("");
    setImageLoadError(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const persistStorySubmission = async (finalCoverUrl: string, action?: "DRAFT" | "SUBMIT") => {
      if (isEdit) {
        const identifier = storyId || initialStory?.slug;
        if (!identifier || (!settingsChanged && !contentChanged)) return false;
        const payload = { ...settings, ...contentChanges };
        if (coverChanged) payload.coverImage = finalCoverUrl;
        await updateStoryMutation.mutateAsync({
          id: identifier,
          payload,
          action: contentChanged ? "SUBMIT" : undefined,
        });
      } else {
        const payload = newStoryPayload(title, description, finalCoverUrl, authorNote, ageRating, slug, settings, visibility, progressState);
        await createStoryMutation.mutateAsync({ payload, action });
      }
    return true;
  };

  const handleSubmit = async (action?: "DRAFT" | "SUBMIT") => {
    if ((!isEdit || contentChanged) && title.trim().length < 2) {
      toast.error("Tên tác phẩm phải từ 2 ký tự trở lên");
      return;
    }

    if (!validStoryTaxonomySelection(isEdit, genreSelection, tagSelection, categoriesQuery, tagsQuery, resolvedGenreIds, resolvedTagIds, apiCategories, apiTags)) return;

    setIsSubmitting(true);
    let finalCoverUrl = "";

    if (selectedFile && (!isEdit || contentChanged)) {
      try {
        setIsUploadingImage(true);
        finalCoverUrl = await uploadedStoryCover(selectedFile);
      } catch (err) {
        setIsSubmitting(false);
        toast.error(err instanceof Error ? err.message : "Tải ảnh bìa thất bại, vui lòng thử lại");
        return;
      } finally {
        setIsUploadingImage(false);
      }
    } else if (previewUrl?.trim()) {
      finalCoverUrl = previewUrl.trim();
    }

    try {
      if (!await persistStorySubmission(finalCoverUrl, action)) return;
      router.push("/tac-gia/tac-pham");
    } catch {
      // toast notification is handled by mutation onError
    } finally {
      setIsSubmitting(false);
    }
  };

  const pendingRevision = initialStory?.pendingRevision ?? null;
  const isOfficialPublished = initialStory?.status === "PUBLISHED";
  const historyHref = `/tac-gia/tac-pham/lich-su?story=${initialStory?.slug || storyId || ""}`;
  const pendingRevisionLabel =
    pendingRevision?.status === "PENDING_REVIEW"
      ? "Bản sửa chờ duyệt"
      : pendingRevision?.status === "REJECTED"
      ? "Bản sửa bị từ chối"
      : "Bản sửa nháp";
  const pendingRevisionChipClass =
    pendingRevision?.status === "PENDING_REVIEW"
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : pendingRevision?.status === "REJECTED"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : "border-zinc-200 bg-zinc-50 text-zinc-600";

  const handleWithdrawRevision = async () => {
    const identifier = initialStory?.slug || storyId;
    if (!identifier) return;
    await updateStoryMutation.mutateAsync({
      id: identifier,
      payload: {},
      action: "WITHDRAW",
    });
    toast.success("Đã rút bản chờ duyệt, bạn có thể tiếp tục chỉnh sửa!");
    window.location.reload();
  };

  const handleDiscardRevision = async () => {
    const identifier = initialStory?.slug || storyId;
    if (!identifier) return;
    await updateStoryMutation.mutateAsync({
      id: identifier,
      payload: {},
      action: "DISCARD",
    });

    // Đưa biểu mẫu về đúng bản đang phát hành sau khi hủy bản sửa
    if (initialStory) {
      setTitle(initialStory.title);
      setDescription(initialStory.description || "");
      setAuthorNote(initialStory.authorNote || "");
      setAgeRating(initialStory.ageRating || "ALL");
      setPreviewUrl(initialStory.coverUrl || "");
      setImageUrlInput(initialStory.coverUrl || "");
      setSelectedFile(null);
      setGenreSelection(null);
      setTagSelection(null);
    }
    toast.success("Đã hủy bản sửa đổi!");
  };


 return { isEdit, initialStory, fileInputRef, coverInputId, createStoryMutation, updateStoryMutation, storyId, title, slug, setSlug, description, setDescription, ageRating, setAgeRating, setVisibilityChoice, authorNote, setAuthorNote, setProgressChoice, setGenreSelection, genreModalOpen, setGenreModalOpen, setTagSelection, tagModalOpen, setTagModalOpen, coverSourceType, setCoverSourceType, selectedFile, previewUrl, imageUrlInput, imageLoadError, setImageLoadError, cropperOpen, setCropperOpen, rawImageSrcToCrop, setRawImageSrcToCrop, isSubmitting, isUploadingImage, categoriesQuery, tagsQuery, apiCategories, apiTags, selectedGenres, selectedTags, progressState, visibility, settingsChanged, contentChanged, handleTitleChange, handleFileChange, handleCropComplete, handleUrlInputChange, handleRemoveCover, handleSubmit, pendingRevision, isOfficialPublished, historyHref, pendingRevisionLabel, pendingRevisionChipClass, handleWithdrawRevision, handleDiscardRevision };
}

function storyFormRevisionNotice(view: ReturnType<typeof useStoryStepFormState>) {
const { isEdit, pendingRevision, isOfficialPublished, pendingRevisionChipClass, pendingRevisionLabel, historyHref, handleWithdrawRevision, updateStoryMutation, handleDiscardRevision } = view;
return (isEdit && pendingRevision && (
        <div className="mb-6 rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  isOfficialPublished ? "bg-emerald-50 text-emerald-600" : "bg-zinc-100 text-zinc-500"
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  {isOfficialPublished ? (
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  ) : (
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  )}
                </svg>
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-zinc-900">
                    {isOfficialPublished ? "Đã xuất bản" : "Tác phẩm chưa xuất bản"}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${pendingRevisionChipClass}`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {pendingRevisionLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                  {pendingRevision.status === "PENDING_REVIEW"
                    ? "Nếu sửa nội dung, lần gửi tiếp theo sẽ cập nhật bản đang chờ duyệt."
                    : "Bản đang phát hành vẫn giữ nguyên cho tới khi bản sửa được duyệt."}
                </p>
                {pendingRevision.status === "REJECTED" && pendingRevision.rejectReason && (
                  <p className="mt-1 text-xs text-rose-600">
                    Lý do từ chối: {pendingRevision.rejectReason}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href={historyHref}
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
              >
                Xem bản sửa
              </Link>
              {pendingRevision.status === "PENDING_REVIEW" && (
                <button
                  type="button"
                  onClick={handleWithdrawRevision}
                  disabled={updateStoryMutation.isPending}
                  className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  Rút bản sửa
                </button>
              )}
              <button
                type="button"
                onClick={handleDiscardRevision}
                disabled={updateStoryMutation.isPending}
                className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Hủy bản sửa
              </button>
            </div>
          </div>
        </div>
      ));
}

export function StoryStepForm({ isEdit = false, initialStory }: StoryStepFormProps) {
 const view = useStoryStepFormState({ isEdit, initialStory });
 const { fileInputRef, coverInputId, createStoryMutation, updateStoryMutation, storyId, title, slug, setSlug, description, setDescription, ageRating, setAgeRating, setVisibilityChoice, authorNote, setAuthorNote, setProgressChoice, setGenreSelection, genreModalOpen, setGenreModalOpen, setTagSelection, tagModalOpen, setTagModalOpen, coverSourceType, setCoverSourceType, selectedFile, previewUrl, imageUrlInput, imageLoadError, setImageLoadError, cropperOpen, setCropperOpen, rawImageSrcToCrop, setRawImageSrcToCrop, isSubmitting, isUploadingImage, categoriesQuery, tagsQuery, apiCategories, apiTags, selectedGenres, selectedTags, progressState, visibility, settingsChanged, contentChanged, handleTitleChange, handleFileChange, handleCropComplete, handleUrlInputChange, handleRemoveCover, handleSubmit } = view;
 return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight">
            {isEdit ? "Chỉnh sửa tác phẩm" : "Khởi tạo tác phẩm mới"}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isEdit
              ? `Tác phẩm: ${title || "..."}`
              : "Điền thông tin và đăng ký xuất bản tác phẩm"}
          </p>
        </div>

        <Link
          href="/tac-gia/tac-pham"
          className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs text-zinc-600 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200 px-3 py-1.5 rounded-md transition font-medium"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Quay lại</span>
        </Link>
      </div>

      {/* Bản sửa đang mở của tác phẩm đã xuất bản */}
      {storyFormRevisionNotice(view)}

      {/* Main 2-Column Form Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* CỘT TRÁI: THÔNG TIN TÁC PHẨM (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          <StoryBasicInfoFields
            title={title}
            slug={slug}
            description={description}
            progressState={progressState}
            ageRating={ageRating}
            authorNote={authorNote}
            onTitleChange={handleTitleChange}
            onSlugChange={setSlug}
            onDescriptionChange={setDescription}
            onProgressStateChange={isEdit ? undefined : setProgressChoice}
            onAgeRatingChange={setAgeRating}
            onAuthorNoteChange={setAuthorNote}
          />

          <StoryGenresAndTagsFields
            selectedGenres={selectedGenres}
            selectedTags={selectedTags}
            onOpenGenreModal={() => setGenreModalOpen(true)}
            onOpenTagModal={() => setTagModalOpen(true)}
            onRemoveGenre={(genre) => setGenreSelection(selectedGenres.filter((g) => g !== genre))}
            onRemoveTag={(tag) => setTagSelection(selectedTags.filter((t) => t !== tag))}
          />
        </div>

        {/* CỘT PHẢI: ẢNH BÌA & XUẤT BẢN (1 col) */}
        <div className="space-y-6">
          <StoryCoverUploader
            coverSourceType={coverSourceType}
            previewUrl={previewUrl}
            imageUrlInput={imageUrlInput}
            selectedFile={selectedFile}
            imageLoadError={imageLoadError}
            coverInputId={coverInputId}
            fileInputRef={fileInputRef}
            onCoverSourceTypeChange={setCoverSourceType}
            onFileChange={handleFileChange}
            onUrlInputChange={handleUrlInputChange}
            onRemoveCover={handleRemoveCover}
            onOpenCropper={() => {
              setRawImageSrcToCrop(previewUrl);
              setCropperOpen(true);
            }}
            setImageLoadError={setImageLoadError}
          />

          <StoryPublishSettings
            visibility={visibility}
            isSubmitting={isSubmitting}
            isUploadingImage={isUploadingImage}
            isPendingMutation={createStoryMutation.isPending || updateStoryMutation.isPending}
            onVisibilityChange={setVisibilityChoice}
            onSubmit={handleSubmit}
            editSettings={isEdit ? {
              progressState,
              onProgressStateChange: setProgressChoice,
              hiddenByModerator: initialStory?.hiddenByModerator,
            } : undefined}
          />
        </div>
      </div>

      {isEdit && (settingsChanged || contentChanged) && (
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={isSubmitting || updateStoryMutation.isPending}
            onClick={() => handleSubmit()}
            className="rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50"
          >
            {isUploadingImage ? "Đang tải ảnh..." : isSubmitting ? "Đang xử lý..." : contentChanged ? "Gửi duyệt nội dung" : "Cập nhật"}
          </button>
        </div>
      )}

      {isEdit && (initialStory?.slug || storyId) && (
        <StoryRevisionHistoryPanel
          identifier={(initialStory?.slug || storyId) as string}
        />
      )}

      {/* Modals */}
      {genreModalOpen && <GenrePickerModal
        isOpen={genreModalOpen}
        onClose={() => setGenreModalOpen(false)}
        availableGenres={apiCategories}
        loading={categoriesQuery.isPending}
        error={categoriesQuery.isError}
        onRetry={() => { void categoriesQuery.refetch(); }}
        selectedGenres={selectedGenres}
        onConfirm={setGenreSelection}
      />}

      {tagModalOpen && <TagPickerModal
        isOpen={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        availableTags={apiTags}
        loading={tagsQuery.isPending}
        error={tagsQuery.isError}
        onRetry={() => { void tagsQuery.refetch(); }}
        selectedTags={selectedTags}
        onConfirm={setTagSelection}
      />}

      <ImageCropperModal
        isOpen={cropperOpen}
        imageSrc={rawImageSrcToCrop}
        onClose={() => setCropperOpen(false)}
        onCropComplete={handleCropComplete}
      />
    </div>
  );
}
