// The Ollama-compatibility transform must keep multi-byte UTF-8 whole across
// chunk boundaries.
//
// It used to rebuild a TextDecoder for every upstream network chunk, so any
// character straddling a boundary was decoded as U+FFFD and the client received
// mangled text — CJK answers and emoji are the common victims.
//
// The byte positions are derived, never typed: each case finds the glyph's own
// first byte in the encoded payload and cuts inside it.
import { describe, expect, it } from "vitest";

import { transformToOllama } from "../../open-sse/utils/ollamaTransform.js";

const encoder = new TextEncoder();

function chunkedResponse(chunks) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
}

async function readAll(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function contentOf(ndjson) {
  return ndjson
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .map((frame) => frame.message?.content || "")
    .join("");
}

const sseFor = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n` + "data: [DONE]\n";

async function transformSplitAt(payload, cut) {
  const bytes = encoder.encode(payload);
  return readAll(transformToOllama(chunkedResponse([bytes.slice(0, cut), bytes.slice(cut)]), "llama3.2"));
}

describe("transformToOllama: multi-byte characters split across chunks", () => {
  it("keeps a CJK character that straddles the chunk boundary intact", async () => {
    const payload = sseFor("你好世界");
    const bytes = encoder.encode(payload);
    // 你 is E4 BD A0 — cut one byte into it
    const cut = bytes.indexOf(0xe4) + 1;
    expect(bytes[cut - 1]).toBe(0xe4);

    expect(contentOf(await transformSplitAt(payload, cut))).toBe("你好世界");
  });

  it("keeps an emoji that straddles the chunk boundary intact", async () => {
    const payload = sseFor("🚀 go");
    const bytes = encoder.encode(payload);
    // 🚀 is F0 9F 9A 80 — cut two bytes into it
    const cut = bytes.indexOf(0xf0) + 2;
    expect(bytes[cut - 2]).toBe(0xf0);

    expect(contentOf(await transformSplitAt(payload, cut))).toBe("🚀 go");
  });

  it("keeps the text whole at EVERY split position — no chunking can mangle it", async () => {
    const payload = sseFor("naïve — façade 日本語 🌊💜 ok");
    const bytes = encoder.encode(payload);
    for (let cut = 1; cut < bytes.length; cut++) {
      expect(contentOf(await transformSplitAt(payload, cut)), `split at byte ${cut}`).toBe("naïve — façade 日本語 🌊💜 ok");
    }
  });

  it("an unsplit stream is unchanged (the single-chunk path still works)", async () => {
    const payload = sseFor("plain ascii + 中文");
    const bytes = encoder.encode(payload);
    expect(contentOf(await readAll(transformToOllama(chunkedResponse([bytes]), "llama3.2")))).toBe("plain ascii + 中文");
  });

  it("still emits the terminal done frame after a split payload", async () => {
    const payload = sseFor("海");
    const bytes = encoder.encode(payload);
    const out = await readAll(transformToOllama(chunkedResponse([bytes.slice(0, bytes.length - 1), bytes.slice(bytes.length - 1)]), "llama3.2"));
    const frames = out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    expect(frames.at(-1).done).toBe(true);
  });
});
