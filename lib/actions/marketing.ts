"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { addPost, deleteInfluencer, saveInfluencer } from "@/lib/live/marketing-influencers";
import { marketingPolicies, proposePolicyChange } from "@/lib/live/marketing-policies";
import { deleteSpendItem, saveSpendItem } from "@/lib/live/marketing-spend";
import { invalidatePrefix } from "@/lib/services/cache";
import { userMessage } from "@/lib/services/errors";

// Every write on the Marketing tabs is saved to the Supabase app tables and nothing is sent to Meta,
// Shopify or GitHub. So no confirm box is needed for saves. Deletes still need a ticked box.
// Each action checks the same gate as the Marketing page (module "marketing") before it writes.

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

function msg(e: unknown): string {
  return userMessage(e, "Could not save that.");
}

function done(path: string): never {
  revalidatePath("/marketing");
  redirect(path);
}

export async function saveInfluencerAction(formData: FormData) {
  const email = await requireModule("marketing");
  const raw = text(formData, "id");
  try {
    await saveInfluencer(raw ? Number(raw) : null, {
      name: text(formData, "name"),
      handle: text(formData, "handle"),
      type: text(formData, "type"),
      niche: text(formData, "niche"),
      city: text(formData, "city"),
      followers: text(formData, "followers"),
      fee_pkr: text(formData, "fee_pkr"),
      notes: text(formData, "notes"),
    }, email);
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=influencers&edit=${raw || "new"}&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=influencers&ok=${encodeURIComponent("Influencer saved.")}`);
}

export async function deleteInfluencerAction(formData: FormData) {
  await requireModule("marketing");
  const raw = text(formData, "id");
  try {
    if (text(formData, "confirm") !== "yes") throw new Error("Tick the box to confirm the delete.");
    await deleteInfluencer(Number(raw));
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=influencers&edit=${raw}&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=influencers&ok=${encodeURIComponent("Influencer and their posts deleted.")}`);
}

export async function logInfluencerPostAction(formData: FormData) {
  const email = await requireModule("marketing");
  const raw = text(formData, "influencer_id");
  try {
    await addPost(Number(raw), {
      date: text(formData, "date"),
      format: text(formData, "format"),
      content_url: text(formData, "content_url"),
      topic: text(formData, "topic"),
      likes: text(formData, "likes"),
      comments: text(formData, "comments"),
      saves: text(formData, "saves"),
      shares: text(formData, "shares"),
      estimated_reach: text(formData, "estimated_reach"),
      notes: text(formData, "notes"),
    }, email);
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=influencers&edit=${raw}&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=influencers&edit=${raw}&ok=${encodeURIComponent("Post logged.")}`);
}

export async function saveSpendItemAction(formData: FormData) {
  const email = await requireModule("marketing");
  const raw = text(formData, "id");
  try {
    await saveSpendItem(raw ? Number(raw) : null, {
      platform: text(formData, "platform"),
      category: text(formData, "category"),
      status: text(formData, "status"),
      amount: text(formData, "amount"),
      currency: text(formData, "currency"),
      billing_cycle: text(formData, "billing_cycle"),
      card_label: text(formData, "card_label"),
      next_charge_date: text(formData, "next_charge_date"),
      notes: text(formData, "notes"),
    }, email);
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=spend&edit=${raw || "new"}&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=spend&ok=${encodeURIComponent("Spend line saved.")}`);
}

export async function deleteSpendItemAction(formData: FormData) {
  await requireModule("marketing");
  const raw = text(formData, "id");
  try {
    if (text(formData, "confirm") !== "yes") throw new Error("Tick the box to confirm the delete.");
    await deleteSpendItem(Number(raw));
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=spend&edit=${raw}&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=spend&ok=${encodeURIComponent("Spend line deleted.")}`);
}

// Answers one unanswered question on a policy. The answer is saved as a pending proposal, as the legacy tab did.
// The policy and the question are looked up on the server, so the form cannot point at anything else.
export async function answerPolicyGapAction(formData: FormData) {
  const email = await requireModule("marketing");
  const policyId = text(formData, "policy_id");
  const index = Number(text(formData, "index"));
  const answer = text(formData, "answer").trim();
  try {
    if (answer.length < 3) throw new Error("Write the answer first.");
    const policy = (await marketingPolicies()).find((p) => p.id === policyId);
    const gap = policy?.gaps.find((g) => g.index === index);
    if (!policy || !gap) throw new Error("That question is not in the marketing policy file.");
    if (gap.answered) throw new Error("That question already has an answer.");
    await proposePolicyChange(policy.id, `ANSWER TO BLANK "${gap.field}": ${answer}`.slice(0, 4000), email);
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=policies&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=policies&ok=${encodeURIComponent("Answer sent for approval. Nothing changes until it is approved.")}`);
}

export async function proposePolicyChangeAction(formData: FormData) {
  const email = await requireModule("marketing");
  const policyId = text(formData, "policy_id");
  try {
    await proposePolicyChange(policyId, text(formData, "change"), email);
    invalidatePrefix("marketing:");
  } catch (e) {
    done(`/marketing?view=policies&e=${encodeURIComponent(msg(e))}`);
  }
  done(`/marketing?view=policies&ok=${encodeURIComponent("Change sent for approval. Nothing changes until it is approved.")}`);
}
