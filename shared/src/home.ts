import { HOME_BEACH_ID } from "./world.js";

export interface EggSlot {
  index: number;
  buried: boolean;
  shellId: string | null;
  label: string;
}

export function defaultEggSlots(): EggSlot[] {
  return [0, 1, 2].map((index) => ({
    index,
    buried: true,
    shellId: `backup-shell-${index + 1}`,
    label: `Buried backup shell ${index + 1}`,
  }));
}

export function homeRespawnPoint() {
  return {
    beachId: HOME_BEACH_ID,
    zoneId: "home-reef",
    position: { x: 0, y: 1.8, z: -34 },
  };
}
