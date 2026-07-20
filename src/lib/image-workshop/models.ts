import type { ImageWorkshopMode, SeedreamModelId } from "@/lib/image-workshop/types";

export const SEEDREAM_MODELS: Array<{
  id: SeedreamModelId;
  endpointEnv: string;
  label: string;
  sizes: string[];
  outputFormats: Array<"png" | "jpeg">;
  supportsSeries: boolean;
  maxReferenceImages: number;
  supportsFastMode: boolean;
}> = [
  {
    id: "doubao-seedream-5-0-260128",
    endpointEnv: "SEEDREAM_5_LITE_ENDPOINT",
    label: "Seedream 5.0 Lite",
    sizes: ["2K", "3K", "4K"],
    outputFormats: ["png", "jpeg"],
    supportsSeries: true,
    maxReferenceImages: 14,
    supportsFastMode: false,
  },
  {
    id: "doubao-seedream-4-5-251128",
    endpointEnv: "SEEDREAM_4_5_ENDPOINT",
    label: "Seedream 4.5",
    sizes: ["2K", "4K"],
    outputFormats: ["jpeg"],
    supportsSeries: true,
    maxReferenceImages: 14,
    supportsFastMode: false,
  },
  {
    id: "doubao-seedream-4-0-250828",
    endpointEnv: "SEEDREAM_4_0_ENDPOINT",
    label: "Seedream 4.0",
    sizes: ["1K", "2K", "4K"],
    outputFormats: ["jpeg"],
    supportsSeries: true,
    maxReferenceImages: 14,
    supportsFastMode: true,
  },
];

export function getSeedreamModel(id: string) {
  return SEEDREAM_MODELS.find((model) => model.id === id) ?? SEEDREAM_MODELS[1];
}

export function defaultModelForMode(mode: ImageWorkshopMode): SeedreamModelId {
  return "doubao-seedream-5-0-260128";
}

export function modeLabel(mode: ImageWorkshopMode): string {
  switch (mode) {
    case "text_to_image":
      return "文生图";
    case "image_edit":
      return "图片编辑";
    case "image_fusion":
      return "多图融合";
    case "image_series":
      return "组图生成";
    case "handdraw_story":
      return "手绘故事";
  }
}
