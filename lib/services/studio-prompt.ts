// Creative Studio: the words sent to the picture model for a frame, and to a video model for a clip. No server-only
// code here, so the screen can show and copy the clip's words (for making the clip in another tool).
import { STUDIO_CAMERAS, STUDIO_MOVES } from "@/lib/constants";

/** The words for the video model: how the model moves, how the camera moves, and what must not change. */
export function clipPrompt(movement: string, camera: string, note: string): string {
  const move = STUDIO_MOVES.find((m) => m.key === movement) ?? STUDIO_MOVES[0];
  const cam = STUDIO_CAMERAS.find((c) => c.key === camera) ?? STUDIO_CAMERAS[0];
  return [
    "A fashion video clip that starts exactly from this picture.",
    move.say,
    cam.say,
    note.trim() ? `Also: ${note.trim().slice(0, 400)}.` : "",
    "Keep the person's face, hair and body, and the outfit's colour, print, cut and details exactly as in the picture for the whole clip.",
    "Real, natural movement at normal speed, realistic fabric movement, one continuous shot with no cuts. No text, captions, logos or watermark.",
  ]
    .filter(Boolean)
    .join(" ");
}

export type TakeAsk = {
  /** The frame has no reference picture: the AI composes the shot itself. */
  blank: boolean;
  /** The chosen model: how many of their pictures are sent, and their description. Null keeps the person. */
  model: { pictures: number; description: string } | null;
  /** The chosen garment's name ("" when it has none). Null keeps the clothes. */
  outfit: string | null;
  background: string;
  direction: string;
};

/**
 * The edits a frame's picture is made in, in order. A new garment and a new person are two edits: asked for both at
 * once, with their photos competing, the AI often drops the reference and composes a shot of its own. What the
 * designer typed goes with the first edit, and the second keeps it.
 */
export function takeSteps(ask: TakeAsk): TakeAsk[] {
  if (ask.blank || !ask.model || ask.outfit === null) return [ask];
  return [
    { ...ask, model: null },
    { ...ask, outfit: null, background: "", direction: "" },
  ];
}

/**
 * The words for one AI picture, and one label for each picture sent, in the order they must be sent: the model's
 * pictures, the garment, then the photo being edited (unless blank). That photo goes last because the AI holds on to
 * the last picture best. Each picture is labelled with its job. Without that the AI copies the face of whoever wears
 * the garment, or the pose and studio of the model's own photos.
 */
export function takePrompt(ask: TakeAsk): { prompt: string; labels: string[] } {
  return ask.blank ? newShot(ask) : editShot(ask);
}

const REAL = "The result must look like a real photograph: natural skin, correct hands, real fabric folds. No added text, caption, watermark or logo. Give one picture.";

function span(first: number, count: number): string {
  return count > 1 ? `images ${first} to ${first + count - 1}` : `image ${first}`;
}

/** A frame with a reference: an edit of that picture. Only what the designer picked changes, all the rest is held. */
function editShot({ model, outfit, background, direction }: TakeAsk): { prompt: string; labels: string[] } {
  const labels: string[] = [];
  const change: string[] = [];
  const keep: string[] = [];

  if (model) {
    const which = span(1, model.pictures);
    for (let i = 0; i < model.pictures; i++) labels.push(`Image ${labels.length + 1}: FACE ONLY. Take the face, hair, beard and skin tone from here. Ignore the pose, clothes, background and light.`);
    change.push(
      `The person's identity. Give the person in the BASE PHOTO the face, hair colour, hair style, beard, skin tone and age of the person in ${which}${model.description ? ` (${model.description.slice(0, 300)})` : ""}. It must clearly be that same person, seen from the angle and with the expression that the BASE PHOTO has. Show only as much of the face and head as the BASE PHOTO shows. Their skin is one even tone: the neck, arms, hands and feet match the face, no darker and no lighter than in ${which}. The original person's face and hair must not remain.`,
    );
  } else {
    keep.push("The person: the same face, hair, skin and age.");
  }

  if (outfit !== null) {
    const n = labels.length + 1;
    labels.push(`Image ${n}: GARMENT ONLY. Take the garment's fabric and design from here. Ignore who is wearing it, the pose, the background and the light.`);
    change.push(
      `One garment. Put the garment of image ${n}${outfit ? ` (${outfit})` : ""} in place of the same kind of garment in the BASE PHOTO: trousers replace trousers, a shirt replaces a shirt. It must be fully visible: if a jacket or another layer in the BASE PHOTO would cover it, it takes the place of that layer too. Copy its colour (just as dark or light as in image ${n}), print, pattern size, fabric, texture, collar, buttons and details exactly, and add nothing it does not have. Nothing of the replaced garment stays, such as its drawstring or print. It sits on the body as the garment it replaces does in the BASE PHOTO: the same length, the same width and looseness, the same outline and the same hem position. Do not make it slimmer, shorter or more tailored. If image ${n} shows the garment from another side, work out the side that the BASE PHOTO shows.`,
    );
    keep.push("Every other piece of clothing, and bare feet or shoes: the same piece, the same colour and the same fit. A white t-shirt stays that white t-shirt.");
  } else {
    keep.push("All the clothes: the same pieces, colours, prints, fabric, length, width and fit.");
  }

  if (background) change.push(`The background. Change it to: ${background}. Light the person to fit it.`);
  else keep.push("The background, the floor and the line where they meet, the light, the shadows and the colour tone. Do not make them cooler, warmer, darker or cleaner.");

  if (direction) {
    change.push(`The designer's direction: ${direction}. Change only what these words ask for.`);
    keep.push("The pose and the framing, wherever the direction does not ask for something else.");
  } else {
    keep.push(
      "The pose, exactly: the way the body faces and leans, the tilt of the head, where the eyes look, the expression, the bend of each arm, what each hand is doing and where it is, the legs, and where each foot stands. Someone standing still stays standing still, and a hand in a pocket stays in that pocket.",
    );
    keep.push("The camera angle, distance, crop and framing. The head, hands, waist, hems and feet are at the same places in the picture as in the BASE PHOTO. What the edge of the BASE PHOTO cuts off stays cut off at the same place, even part of the face or the legs: do not zoom out, move the camera or complete the person.");
  }
  keep.push("The body: the same height, build, shoulder width and proportions, at the same size in the picture.");

  labels.push("BASE PHOTO: THE PHOTO TO EDIT. The result is this same photo with only the listed changes.");
  return {
    labels,
    prompt: [
      "Edit the BASE PHOTO. This is a retouch of that photo, not a new photo.",
      "Change only this:",
      ...change.map((line, i) => `${i + 1}. ${line}`),
      "Keep all of this exactly as it is in the BASE PHOTO:",
      ...keep.map((line) => `- ${line}`),
      "Laid over the BASE PHOTO, the result must line up with it everywhere except the listed changes. If another image disagrees with the BASE PHOTO about anything in the keep list, the BASE PHOTO is right.",
      REAL,
    ].join("\n"),
  };
}

/** A frame without a reference: the AI composes the shot. */
function newShot({ model, outfit, background, direction }: TakeAsk): { prompt: string; labels: string[] } {
  const labels: string[] = [];
  const lines = [
    "Make a new photorealistic fashion photograph for a menswear brand's advert. Compose the shot yourself: choose the framing, camera angle and lighting a professional fashion photographer would use, with the outfit clearly visible.",
  ];
  let identity = "";
  if (model) {
    const which = span(1, model.pictures);
    for (let i = 0; i < model.pictures; i++) labels.push(`Image ${labels.length + 1}: IDENTITY. This is the person who must appear in the result.`);
    identity = `Identity check before you finish: the face, hair colour, hair style, beard, skin tone and age in the result must match the IDENTITY ${model.pictures > 1 ? "images" : "image"} (${which})${model.description ? `, described as: ${model.description.slice(0, 300)}` : ""}. Do not use the face, hair or age of any person shown in the garment image.`;
    lines.push(`The person in the picture is the one shown in ${which}: the same face, hair, skin tone, age and build. It must clearly be that same person.`);
  } else {
    lines.push("Show one adult male model who suits a Pakistani menswear brand.");
  }
  if (outfit !== null) {
    const n = labels.length + 1;
    labels.push(`Image ${n}: GARMENT ONLY. Copy the garment. Ignore whoever is wearing it: their face, hair, beard, age and body must not appear in the result.`);
    lines.push(
      `Dress the person in the garment shown in image ${n}${outfit ? ` (${outfit})` : ""}. Copy that garment exactly: its colour, print, embroidery, cut, length, collar, buttons and fabric. Do not add logos, text or details it does not have. Take only the garment from that image, not its person or background. Complete the rest of the outfit with plain pieces that suit it.`,
    );
  } else {
    lines.push("Dress the person in plain smart-casual menswear with no logos, unless the direction says otherwise.");
  }
  lines.push(background ? `The place: ${background}. Light the person to fit it.` : "Choose a place that suits the outfit, such as a clean modern studio or an upscale city street.");
  lines.push(direction ? `Pose and other direction: ${direction}.` : "Choose a natural, confident pose.");
  if (identity) lines.push(identity);
  lines.push(REAL);
  return { labels, prompt: lines.join("\n") };
}
