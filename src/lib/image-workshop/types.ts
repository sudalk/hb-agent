export type ImageWorkshopMode = "text_to_image" | "image_edit" | "image_fusion" | "image_series" | "handdraw_story";
export type ImageWorkshopStatus = "pending" | "running" | "done" | "failed";
export type SeedreamModelId =
  | "doubao-seedream-5-0-260128"
  | "doubao-seedream-4-5-251128"
  | "doubao-seedream-4-0-250828";

export interface ImageWorkshopJob {
  id: string;
  owner_id: string;
  title: string;
  mode: ImageWorkshopMode;
  prompt: string;
  model: SeedreamModelId | string;
  size: string;
  output_format: "png" | "jpeg";
  watermark: boolean;
  input_image_urls: string[];
  output_image_urls: string[];
  status: ImageWorkshopStatus;
  error?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ImageWorkshopGenerateInput {
  ownerId: string;
  title?: string;
  mode: ImageWorkshopMode;
  prompt: string;
  model: SeedreamModelId;
  size: string;
  outputFormat: "png" | "jpeg";
  watermark: boolean;
  inputImageUrls: string[];
  maxImages?: number;
  optimizeMode?: "standard" | "fast";
}

export interface HanddrawStoryGenerateInput {
  ownerId: string;
  title: string;
  topic: string;
  style: string;
  duration: number;
  voiceEnabled: boolean;
  voiceName: string;
  voiceRate: string;
  voiceVolume: string;
  bgmVolume: number;
  narrationVolume: number;
  model: string;
  size: string;
  outputFormat: "png" | "jpeg";
  watermark: boolean;
}
