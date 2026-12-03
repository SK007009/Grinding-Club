import type { QuestionStatus } from "../types";

export interface StatusMeta {
  label: string;
  /** Solid palette square colour. */
  swatch: string;
  /** Active button styling in the palette grid. */
  tile: string;
}

/**
 * Official NTA CBT palette mapping:
 *  - Answered            -> green
 *  - Not Answered        -> red
 *  - Not Visited         -> grey
 *  - Marked for Review   -> purple
 *  - Answered & Marked   -> purple with a green tick
 */
export const STATUS_META: Record<QuestionStatus, StatusMeta> = {
  answered: {
    label: "Answered",
    swatch: "#4CAF50",
    tile: "border-[#43A047] bg-[#4CAF50] text-white",
  },
  notAnswered: {
    label: "Not Answered",
    swatch: "#E53935",
    tile: "border-[#C62828] bg-[#E53935] text-white",
  },
  notVisited: {
    label: "Not Visited",
    swatch: "#E0E0E0",
    tile: "border-[#9E9E9E] bg-[#E0E0E0] text-[#616161]",
  },
  marked: {
    label: "Marked for Review",
    swatch: "#673AB7",
    tile: "border-[#5E35B1] bg-[#673AB7] text-white",
  },
  answeredMarked: {
    label: "Answered & Marked for Review (will be evaluated)",
    swatch: "#673AB7",
    tile: "border-[#5E35B1] bg-[#673AB7] text-white",
  },
};

export const STATUS_ORDER: QuestionStatus[] = [
  "answered",
  "notAnswered",
  "notVisited",
  "marked",
  "answeredMarked",
];
