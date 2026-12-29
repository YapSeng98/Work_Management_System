import type { Quadrant } from "./types";

export const quadrantLabel: Record<Quadrant, string> = {
  do: "Do",
  schedule: "Schedule",
  delegate: "Delegate",
  later: "Later",
};

export const quadrantOrder: Quadrant[] = ["do", "schedule", "delegate", "later"];
