import { NextRequest, NextResponse } from "next/server";
import { createAIJsonResponseWithSource } from "@/lib/openai-response";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "logline", "hook", "scenes", "cliffhanger", "caption", "hashtags"],
  properties: {
    title: { type: "string" },
    logline: { type: "string" },
    hook: { type: "string" },
    scenes: {
      type: "array",
      minItems: 5,
      maxItems: 8,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["number", "durationSeconds", "visualPrompt", "voiceover", "onScreenText"],
        properties: {
          number: { type: "integer" },
          durationSeconds: { type: "integer" },
          visualPrompt: { type: "string" },
          voiceover: { type: "string" },
          onScreenText: { type: "string" },
        },
      },
    },
    cliffhanger: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", minItems: 4, maxItems: 10, items: { type: "string" } },
  },
};

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 300) : "";
  const language = typeof body.language === "string" ? body.language.trim().slice(0, 40) : "Hinglish";
  const style = typeof body.style === "string" ? body.style.trim().slice(0, 120) : "mystery suspense, cinematic 2D animation";
  try {
    const result = await createAIJsonResponseWithSource({
      schemaName: "instagram_2d_suspense_episode",
      schema,
      instructions: "Write an original short episodic story for a vertical Instagram Reel with a strong first-three-seconds hook and a satisfying suspense cliffhanger that invites the next episode without begging for engagement. Return 5 to 8 production-ready scenes totaling about 45 to 60 seconds. Each visualPrompt must describe a clear 2D animated shot and preserve consistent character appearance across scenes; avoid text inside generated imagery. Each voiceover is spoken narration/dialogue in the requested language and must fit its scene duration. Keep onScreenText short. Make it original, safe, and coherent; do not imitate a named living creator or existing franchise.",
      input: JSON.stringify({ topic: topic || "An ordinary person discovers a strange secret in their neighborhood", language, style, format: "vertical 9:16 Instagram Reel; episode 1 with continuation possible" }),
      maxOutputTokens: 2400,
    });
    return NextResponse.json({ episode: result.data, provider: result.provider });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Episode script generate nahi hua." }, { status: 503 });
  }
}
