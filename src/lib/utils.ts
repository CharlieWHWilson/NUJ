import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const APP_STORAGE_KEYS = [
  "nuj.mates.v1",
  "nuj.groups.v2",
  "nuj.joined_meetups",
  "nuj-sent",
  "nuj.daily_reminder",
  "nuj.last_checkin_at",
  "nuj_checkin_date_v2",
  "nuj.auto_checkin_on_open",
  "nuj.reminder.server_delivery",
];

export const clearAppStorage = () => {
  if (typeof window === "undefined") return;
  APP_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
};
