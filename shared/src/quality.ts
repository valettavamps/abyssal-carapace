export const QUALITY_LEVELS = ["low", "medium", "high"] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface QualityPreset {
  level: QualityLevel;
  pixelRatioCap: number;
  shadowMapSize: number;
  shadows: boolean;
  bloom: boolean;
  ambientOcclusion: boolean;
  colorGrade: boolean;
  vignette: boolean;
  caustics: boolean;
  clearcoat: boolean;
  marineSnow: number;
  trailSegments: number;
  bubbleParticles: number;
  godRays: number;
  coralInstances: number;
  kelpInstances: number;
  seafloorSegments: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    level: "low",
    pixelRatioCap: 1,
    shadowMapSize: 0,
    shadows: false,
    bloom: false,
    ambientOcclusion: false,
    colorGrade: false,
    vignette: true,
    caustics: false,
    clearcoat: false,
    marineSnow: 0,
    trailSegments: 12,
    bubbleParticles: 18,
    godRays: 0,
    coralInstances: 3,
    kelpInstances: 2,
    seafloorSegments: 16,
  },
  medium: {
    level: "medium",
    pixelRatioCap: 1.25,
    shadowMapSize: 1024,
    shadows: true,
    bloom: true,
    ambientOcclusion: false,
    colorGrade: true,
    vignette: true,
    caustics: true,
    clearcoat: true,
    marineSnow: 280,
    trailSegments: 14,
    bubbleParticles: 36,
    godRays: 4,
    coralInstances: 48,
    kelpInstances: 22,
    seafloorSegments: 128,
  },
  high: {
    level: "high",
    pixelRatioCap: 2,
    shadowMapSize: 2048,
    shadows: true,
    bloom: true,
    ambientOcclusion: true,
    colorGrade: true,
    vignette: true,
    caustics: true,
    clearcoat: true,
    marineSnow: 520,
    trailSegments: 16,
    bubbleParticles: 96,
    godRays: 6,
    coralInstances: 78,
    kelpInstances: 32,
    seafloorSegments: 220,
  },
};

export interface QualityDetectInput {
  renderer?: string;
  hardwareConcurrency?: number;
  probeFps?: number;
}

export function isQualityLevel(value: string | null | undefined): value is QualityLevel {
  return value === "low" || value === "medium" || value === "high";
}

export function isSoftwareRenderer(renderer: string | null | undefined): boolean {
  const value = (renderer ?? "").toLowerCase();
  return (
    value.includes("swiftshader") ||
    value.includes("llvmpipe") ||
    value.includes("softpipe") ||
    value.includes("software") ||
    value.includes("microsoft basic render driver")
  );
}

export function antialiasForRenderer(
  renderer: string | null | undefined,
  options: { majorPerformanceCaveat?: boolean } = {},
): boolean {
  if (options.majorPerformanceCaveat) return false;
  return !isSoftwareRenderer(renderer);
}

export function detectQuality(input: QualityDetectInput = {}): QualityLevel {
  const renderer = (input.renderer ?? "").toLowerCase();
  const cores = input.hardwareConcurrency ?? 0;
  const fps = input.probeFps;

  if (isSoftwareRenderer(input.renderer)) {
    return "low";
  }
  if (fps != null && fps < 30) return "low";
  if (fps != null && fps < 50) return "medium";
  if (cores > 0 && cores <= 4) return "low";
  if (cores > 0 && cores <= 8) return "medium";
  if (!renderer && cores <= 0 && fps == null) return "medium";
  return "high";
}

export function resolveQuality(saved: string | null | undefined, detected: QualityLevel): QualityLevel {
  return isQualityLevel(saved) ? saved : detected;
}
