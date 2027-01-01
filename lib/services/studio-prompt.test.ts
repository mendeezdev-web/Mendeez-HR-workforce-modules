import { describe, expect, it } from "vitest";
import { takePrompt, takeSteps, type TakeAsk } from "@/lib/services/studio-prompt";

const ask: TakeAsk = { blank: false, model: { pictures: 2, description: "" }, outfit: "Check trousers", background: "", direction: "" };

describe("takeSteps", () => {
  it("changes the garment first and the person second", () => {
    const steps = takeSteps({ ...ask, background: "a park", direction: "arms crossed" });
    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ model: null, outfit: "Check trousers", background: "a park", direction: "arms crossed" });
    expect(steps[1]).toMatchObject({ model: ask.model, outfit: null, background: "", direction: "" });
  });
  it("is one step for a single change, a garment without a name, or a frame without a reference", () => {
    expect(takeSteps({ ...ask, model: null })).toHaveLength(1);
    expect(takeSteps({ ...ask, outfit: null })).toHaveLength(1);
    expect(takeSteps({ ...ask, blank: true })).toHaveLength(1);
    expect(takeSteps({ ...ask, outfit: "" })).toHaveLength(2);
  });
});

describe("takePrompt for a frame with a reference", () => {
  it("labels one picture each, the photo being edited last", () => {
    const { labels, prompt } = takePrompt(ask);
    expect(labels).toHaveLength(4);
    expect(labels[0]).toMatch(/^Image 1: FACE ONLY/);
    expect(labels[2]).toMatch(/^Image 3: GARMENT ONLY/);
    expect(labels[3]).toMatch(/^BASE PHOTO/);
    expect(prompt).toContain("images 1 to 2");
    expect(prompt).toContain("garment of image 3 (Check trousers)");
  });
  it("holds the pose, the other clothes, the background and the framing when nothing was typed", () => {
    const [change, keep] = takePrompt({ ...ask, model: null }).prompt.split("Keep all of this");
    expect(change).not.toMatch(/background|direction/i);
    for (const held of ["The person:", "Every other piece of clothing", "The background", "The pose, exactly", "The camera angle", "The body:"]) expect(keep).toContain(held);
    expect(keep).not.toMatch(/small natural difference|same kind of place/);
  });
  it("changes the background or the pose only when the designer typed one", () => {
    const [change, keep] = takePrompt({ ...ask, background: "a park", direction: "arms crossed" }).prompt.split("Keep all of this");
    expect(change).toContain("Change it to: a park");
    expect(change).toContain("direction: arms crossed");
    expect(keep).not.toContain("- The background");
    expect(keep).not.toContain("The pose, exactly");
  });
  it("keeps all the clothes when no garment is picked", () => {
    expect(takePrompt({ ...ask, outfit: null }).prompt).toContain("All the clothes");
  });
});

describe("takePrompt for a frame without a reference", () => {
  it("composes a new shot and never mentions a base photo", () => {
    const { labels, prompt } = takePrompt({ ...ask, blank: true });
    expect(labels).toHaveLength(3);
    expect(prompt).toContain("Compose the shot yourself");
    expect(prompt + labels.join()).not.toContain("BASE PHOTO");
  });
});
