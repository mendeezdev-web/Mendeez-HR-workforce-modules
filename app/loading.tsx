import { PageLoading } from "@/components/page-loading";

// Shown in the content area while any page without its own loading.tsx loads. The sidebar stays visible around it.
export default function Loading() {
  return <PageLoading />;
}
