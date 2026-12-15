import api from "@/lib/api";
import type {
  MediaApiResponse,
  QueryMediaParams,
  UploadApiResponse,
} from "../types";

export const uploadService = {
  async uploadImage(
    file: File,
    folder: string = "images"
  ): Promise<UploadApiResponse> {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/jpg",
    ];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      throw new Error(
        "Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPG, PNG, WEBP, GIF"
      );
    }

    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      throw new Error("Kích thước file vượt quá giới hạn 5MB");
    }

    const formData = new FormData();
    formData.append("file", file);

    const query = folder ? `?folder=${encodeURIComponent(folder)}` : "";
    return api.upload<UploadApiResponse>(`/upload/image${query}`, formData);
  },

  async getAllMedia(
    params?: QueryMediaParams
  ): Promise<MediaApiResponse> {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.source) searchParams.append("source", params.source);

    const queryString = searchParams.toString();
    const endpoint = queryString ? `/upload/media?${queryString}` : "/upload/media";
    return api.get<MediaApiResponse>(endpoint);
  },
};

export default uploadService;
