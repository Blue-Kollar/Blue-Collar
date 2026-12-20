/** Availability slot shape shared by the calendar and its subcomponents (kept out of index.tsx to avoid an import cycle). */
export interface Slot {
  dayOfWeek: number; // 0 = Sun … 6 = Sat
  startTime: string;
  endTime: string;
}
