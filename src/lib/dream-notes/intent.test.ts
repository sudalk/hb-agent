import assert from "node:assert/strict";
import test from "node:test";
import { decideDreamIntent, type RecognizedNoteKind } from "./intent";

function decide(input: {
  transcription: string;
  noteKind: RecognizedNoteKind;
  visualSubject?: string;
  modelIntent?: "text" | "draw";
  drawPrompt?: string;
}) {
  return decideDreamIntent({
    transcription: input.transcription,
    noteKind: input.noteKind,
    visualSubject: input.visualSubject,
    modelIntent: input.modelIntent ?? "text",
    drawPrompt: input.drawPrompt,
  });
}

test("draws a visual-dominant mixed page with a short color label", () => {
  assert.equal(decide({
    transcription: "红色",
    noteKind: "mixed_visual",
    visualSubject: "一座房子、树、花、弯路和两个人",
  }), "draw");
});

test("draws the reported legacy mixed scene even with conservative model intent", () => {
  assert.equal(decide({
    transcription: "一幅简笔涂鸦：一座红色房子，旁边有树和花，前面有弯路和两个人",
    noteKind: "mixed",
    visualSubject: "房子、树、花、小路和人物组成的场景",
  }), "draw");
});

test("keeps meaningful writing conversational when doodles are decorative", () => {
  assert.equal(decide({
    transcription: "今天有点累",
    noteKind: "mixed_text",
    visualSubject: "旁边的一朵小花",
    modelIntent: "draw",
  }), "text");
});

test("keeps a greeting and random doodle conversational", () => {
  assert.equal(decide({
    transcription: "你好",
    noteKind: "random_doodle",
    visualSubject: "重叠线条",
  }), "text");
});

test("honors an explicit drawing command", () => {
  assert.equal(decide({
    transcription: "帮我画一只猫",
    noteKind: "text",
  }), "draw");
});
