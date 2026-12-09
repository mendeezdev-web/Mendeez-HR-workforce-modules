import { SHOPS } from "@/lib/constants";

export function shopByCode(code: string) {
  return SHOPS.find((s) => s.code === code) || null;
}
