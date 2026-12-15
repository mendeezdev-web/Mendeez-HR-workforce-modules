"use server";

import { COMPETITOR_PAGES } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { addCompetitor, CompetitorError, removeCompetitor, runScan } from "@/lib/services/competitors";

type Page = (typeof COMPETITOR_PAGES)[number];

/** The page the form was sent from. The CEO room's copy needs the CEO room; the Creative copy needs Creative. */
async function who(formData: FormData): Promise<{ email: string; page: Page }> {
  const from = String(formData.get("from") || "");
  const page: Page = from === "/ceo/creative" ? "/ceo/creative" : "/creative/competitors";
  return { email: await requireModule(page === "/ceo/creative" ? "ceo" : "creative"), page };
}

function back(page: Page, message?: string): never {
  redirect(`${page}${message ? `?cx=${encodeURIComponent(message)}` : ""}#competitors`);
}

function words(e: unknown) {
  return e instanceof CompetitorError ? e.message : "That did not work. Try again.";
}

export async function addCompetitorAction(formData: FormData) {
  const { email, page } = await who(formData);
  let problem = "";
  try {
    await addCompetitor(String(formData.get("username") || ""), String(formData.get("page") || ""), email);
  } catch (e) {
    problem = words(e);
  }
  back(page, problem);
}

export async function removeCompetitorAction(formData: FormData) {
  const { email, page } = await who(formData);
  let problem = "";
  try {
    await removeCompetitor(String(formData.get("username") || ""), email);
  } catch (e) {
    problem = words(e);
  }
  back(page, problem);
}

/** Reads every account now and writes new ideas. Takes up to a couple of minutes. */
export async function scanCompetitorsAction(formData: FormData) {
  const { email, page } = await who(formData);
  let problem = "";
  try {
    await runScan(email);
  } catch (e) {
    problem = words(e);
  }
  back(page, problem);
}
