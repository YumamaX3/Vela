import { describe, it, expect } from "vitest";
import { fitHistory, estimateHistoryCost } from "../../open-sse/services/contextFit.js";
import { stripHistoryForContext } from "../../open-sse/services/capacityAdapter.js";

const user = (content) => ({ role: "user", content });
const assistant = (content) => ({ role: "assistant", content });

describe("Context Fit kernel", () => {
  it("(a) returns an under-budget long history unchanged", () => {
    const messages = [
      { role: "system", content: "be brief" },
      ...Array.from({ length: 12 }, (_, i) =>
        i % 2 === 0 ? user(`turn ${i} ${"x".repeat(20)}`) : assistant(`turn ${i} ${"x".repeat(20)}`)
      ),
      user("final question"),
    ];
    const body = { model: "test/model", messages };
    const out = fitHistory(body, { contextWindow: 200000, maxOutput: 32000 });
    expect(out).toBe(body);
  });

  it("(b) trims oldest groups first and keeps the current user turn", () => {
    const turns = Array.from({ length: 10 }, (_, i) => user(`turn ${i} ${"t".repeat(80)}`));
    const messages = [
      { role: "system", content: "sys" },
      ...turns,
      assistant("final"),
      user("current question"),
    ];
    const out = fitHistory({ messages }, { contextWindow: 200 });
    const contents = out.messages.map((m) => m.content);
    expect(contents).not.toContain(turns[0].content);
    expect(contents).not.toContain(turns[1].content);
    expect(contents).toContain(turns[9].content);
    expect(contents[contents.length - 1]).toBe("current question");
    expect(estimateHistoryCost(out)).toBeLessThanOrEqual(160);
  });

  it("(c) drops a tool-call group whole instead of splitting it", () => {
    const messages = [
      { role: "system", content: "sys" },
      user(`filler ${"y".repeat(60)}`),
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "call_1", type: "function", function: { name: "lookup", arguments: "{}" } }],
      },
      { role: "tool", tool_call_id: "call_1", content: "tool result payload" },
      ...Array.from({ length: 6 }, (_, i) => user(`mid ${i} ${"z".repeat(80)}`)),
      assistant("done"),
      user("current"),
    ];
    const out = fitHistory({ messages }, { contextWindow: 120 });
    const kept = out.messages;
    const hasCall = kept.some(
      (m) => m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.some((c) => c.id === "call_1")
    );
    const hasResult = kept.some((m) => m.role === "tool" && m.tool_call_id === "call_1");
    expect(hasCall).toBe(hasResult);
    expect(hasCall).toBe(false);
    const openCalls = new Set();
    for (const m of kept) {
      if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
        for (const c of m.tool_calls) openCalls.add(c.id);
      }
      if (m.role === "tool") expect(openCalls.has(m.tool_call_id)).toBe(true);
    }
    expect(kept.length).toBeLessThan(messages.length);
  });

  it("(d) counts media payload weight and keeps the media-bearing tail", () => {
    const payload = "B".repeat(800);
    const mediaMsg = {
      role: "user",
      content: [
        { type: "text", text: "what is this" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${payload}` } },
      ],
    };
    const textOnly = { role: "user", content: [{ type: "text", text: "what is this" }] };
    const mediaCost = estimateHistoryCost({ messages: [mediaMsg] });
    const textCost = estimateHistoryCost({ messages: [textOnly] });
    expect(mediaCost - textCost).toBeGreaterThanOrEqual(195);
    expect(mediaCost - textCost).toBeLessThanOrEqual(215);

    const pads = Array.from({ length: 10 }, (_, i) => user(`pad ${i} ${"p".repeat(120)}`));
    const current = user("current question");
    const body = {
      messages: [{ role: "system", content: "sys" }, mediaMsg, ...pads, assistant("ok"), current],
    };
    const out = fitHistory(body, { contextWindow: 375 });
    expect(out.messages).toContain(mediaMsg);
    expect(out.messages).toContain(current);
    expect(estimateHistoryCost(out)).toBeLessThanOrEqual(300);
  });

  it("(e) preserves the shape it was given", () => {
    const count = 8;
    const openai = {
      model: "m",
      messages: [
        { role: "system", content: "s" },
        ...Array.from({ length: count }, (_, i) => user(`${i} ${"x".repeat(100)}`)),
      ],
    };
    const responses = {
      model: "m",
      input: Array.from({ length: count }, (_, i) => user(`${i} ${"x".repeat(100)}`)),
    };
    const gemini = {
      model: "m",
      contents: Array.from({ length: count }, (_, i) => ({
        role: "user",
        parts: [{ text: `${i} ${"x".repeat(100)}` }],
      })),
    };

    const outOpenai = fitHistory(openai, { contextWindow: 100 });
    const outResponses = fitHistory(responses, { contextWindow: 100 });
    const outGemini = fitHistory(gemini, { contextWindow: 100 });

    expect(Array.isArray(outOpenai.messages)).toBe(true);
    expect(outOpenai.messages.length).toBeLessThan(openai.messages.length);
    expect(outOpenai.model).toBe("m");
    expect(outOpenai.input).toBeUndefined();

    expect(Array.isArray(outResponses.input)).toBe(true);
    expect(outResponses.input.length).toBeLessThan(responses.input.length);
    expect(outResponses.messages).toBeUndefined();

    expect(Array.isArray(outGemini.contents)).toBe(true);
    expect(outGemini.contents.length).toBeLessThan(gemini.contents.length);
    expect(outGemini.messages).toBeUndefined();
    expect(outGemini.input).toBeUndefined();
  });

  it("(f) capacityAdapter delegate leaves fitting histories unchanged", () => {
    const body = { model: "m", messages: [{ role: "system", content: "s" }, user("hello")] };
    expect(stripHistoryForContext(body, 200000)).toBe(body);

    const trimmedBody = {
      messages: [
        { role: "system", content: "s" },
        ...Array.from({ length: 12 }, (_, i) => user(`${i} ${"q".repeat(200)}`)),
      ],
    };
    const out = stripHistoryForContext(trimmedBody, 100);
    expect(Array.isArray(out.messages)).toBe(true);
    expect(out.messages.length).toBeLessThan(trimmedBody.messages.length);
  });
});
