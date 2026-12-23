"use client";

import { usePathname } from "next/navigation";
import { PageLoading } from "@/components/page-loading";

// Shown for the home page, and for a moment on other pages while their section's access check (layout.tsx) runs, so
// only the home page is given a title here. The sidebar stays visible around it.
export default function Loading() {
  return <PageLoading title={usePathname() === "/" ? "Retail today" : undefined} />;
}
