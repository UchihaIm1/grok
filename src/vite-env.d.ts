/// <reference types="vite/client" />

export type Pose = { x: number; z: number; yaw: number; pitch: number; foot: number; y: number };

declare global {
  interface Window {
    __roomReady?: boolean;
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      getPos: () => Pose;
      setPose: (x: number, z: number, yaw: number, pitch?: number, level?: 'auto' | 'upper' | 'ground') => void;
      setKeys: (keys: string[]) => void;
      setView: (thirdPerson: boolean) => void;
      look: (yaw: number, pitch: number) => void;
      previewGait: (phase: number | null, stair?: 'flat' | 'up' | 'down') => void;
      setFrame: (distance: number) => void;
      use: () => void;
      stand: () => void;
      getMode: () => string;
      getWardrobe: () => { minX: number; maxX: number; minZ: number; maxZ: number } | null;
      outfit: () => 'tony' | 'classic' | 'mark85';
      equip: (id: 'tony' | 'classic' | 'mark85') => Promise<'tony' | 'classic' | 'mark85' | void>;
      hold: () => string | null;
      takeBook: (id: string) => void;
      returnBook: () => void;
      openBook: () => void;
      closeBook: () => void;
      read: () => { open: boolean; title: string; page: number; pages: number; text: string };
      turnPage: (dir: number) => void;
      bookAt: () => {
        parent: string;
        x: number;
        y: number;
        z: number;
        visible: boolean;
        scale?: number[];
        local?: number[];
        axes?: Record<string, number[]>;
      } | null;
    };
  }
}
