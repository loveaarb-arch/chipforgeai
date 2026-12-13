import test from "node:test";
import assert from "node:assert/strict";
import type { FpgaBuild, FpgaBuildInput } from "@workspace/api-zod";
import { checkPins, HOLD_LIMIT, inspectTiming, parsePcf, runFpgaPipeline, TARGET, validateBuild } from "./pipeline";
import { isolationAvailable } from "./sandbox";

const input: FpgaBuildInput = {
  language: "verilog", topModule: "top", mode: "bitstream", clockPort: "clk", clockMhz: 12,
  pcf: "set_io clk 35\nset_io led 11\n",
  sources: [{ name: "top.v", content: "module top(input clk, output reg led); reg [23:0] count = 0; always @(posedge clk) begin count <= count + 1; led <= count[23]; end endmodule" }],
};
function build(mode: "synthesis" | "bitstream" = "bitstream"): FpgaBuild {
  return { id: "00000000-0000-4000-8000-000000000001", mode, target: TARGET, status: "running",
    stages: [], files: [], timingSummary: "Not run.", holdStatus: HOLD_LIMIT,
    startedAt: new Date().toISOString(), finishedAt: null };
}

test("rejects path/command injection, wrong source languages, unsafe pins, and incomplete testbenches", () => {
  assert.throws(() => validateBuild({ ...input, topModule: "top; exec anything" }));
  assert.throws(() => validateBuild({ ...input, sources: [{ name: "../private.v", content: "" }] }));
  assert.throws(() => validateBuild({ ...input, sources: [{ name: "same.vhd", content: "" }] }));
  assert.throws(() => parsePcf("set_io clk 35\nset_io led 35"));
  assert.throws(() => parsePcf("set_io clk 35; exec bad"));
  assert.throws(() => validateBuild({ ...input, testbench: "$finish;", testbenchTop: "tb" }));
  assert.throws(() => checkPins({ modules: { top: { ports: { clk: { direction: "input", bits: [1] }, led: { bits: [2] } } } } }, "top", parsePcf("set_io clk 35"), "clk"));
});

test("no missing/failed/unknown clock domain is accepted as passing timing", () => {
  assert.equal(inspectTiming({}, "clk").pass, false);
  assert.equal(inspectTiming({ fmax: { clk: { achieved: 10, constraint: 12 } } }, "clk").pass, false);
  assert.equal(inspectTiming({ fmax: { other: { achieved: 20, constraint: 12 } } }, "clk").pass, false);
  assert.equal(inspectTiming({ fmax: { clk: { achieved: 20, constraint: 12 } } }, "clk").pass, true);
  assert.equal(inspectTiming({ fmax: { clk: { achieved: 20, constraint: 12 } } }, "clk", 24).pass, false);
});

test("real isolated tools compile, synthesize, route, check timing and pack a device bitstream", { timeout: 180_000 }, async () => {
  assert.equal(await isolationAvailable(), true, "Secure isolation must work before accepting builds");
  const result = build();
  const files = await runFpgaPipeline(input, result);
  for (const stage of result.stages) if (stage.status === "failed") console.log(`${stage.name}: ${stage.log.slice(-3000)}`);
  assert.equal(result.status, "passed", result.timingSummary);
  assert.ok(files.some((file) => file.fileName === "program.bin" && Buffer.from(file.base64, "base64").length > 1000));
  assert.ok(files.some((file) => file.fileName === "timing.json"));
  assert.ok(result.stages.some((stage) => stage.name === "Bitstream timing gate" && stage.status === "passed"));
  assert.match(result.holdStatus, /Not verified/);
});

test("bad RTL fails with real diagnostics and no programming file", { timeout: 30_000 }, async () => {
  const result = build("synthesis");
  const files = await runFpgaPipeline({ ...input, mode: "synthesis", sources: [{ name: "broken.v", content: "module top(THIS IS INVALID" }] }, result);
  assert.equal(result.status, "failed");
  assert.ok(result.stages.some((s) => s.status === "failed" && s.log.length > 0));
  assert.equal(files.some((f) => f.fileName === "program.bin"), false);
});

test("a self-checking Verilog testbench really runs and fails on $fatal", { timeout: 30_000 }, async () => {
  const result = build("synthesis");
  const files = await runFpgaPipeline({
    ...input, mode: "synthesis", testbenchTop: "tb",
    testbench: "module tb; initial begin $fatal(1, \"intentional failed assertion\"); $finish; end endmodule",
  }, result);
  assert.equal(result.status, "failed");
  assert.ok(result.stages.some((s) => s.name === "User-provided assertion simulation" && s.status === "failed"));
  assert.equal(files.some((f) => f.fileName === "program.bin"), false);
});

test("synthesizable VHDL is analyzed, converted, and technology mapped with real GHDL/Yosys", { timeout: 90_000 }, async () => {
  const result = build("synthesis");
  await runFpgaPipeline({ ...input, mode: "synthesis", language: "vhdl", sources: [{
    name: "top.vhd",
    content: "library ieee; use ieee.std_logic_1164.all; entity top is port (clk: in std_logic; led: out std_logic); end top; architecture rtl of top is signal state: std_logic := '0'; begin process(clk) begin if rising_edge(clk) then state <= not state; end if; end process; led <= state; end rtl;",
  }] }, result);
  for (const stage of result.stages) if (stage.status === "failed") console.log(`${stage.name}: ${stage.log.slice(-1500)}`);
  assert.equal(result.status, "passed");
  assert.ok(result.stages.some((s) => s.name === "VHDL conversion" && s.status === "passed"));
});

test("an impossible clock target blocks packing and preserves violation evidence", { timeout: 180_000 }, async () => {
  const result = build();
  const files = await runFpgaPipeline({ ...input, clockMhz: 250 }, result);
  assert.equal(result.status, "failed");
  assert.equal(files.some((f) => f.fileName === "program.bin"), false);
  assert.ok(result.stages.some((s) => s.status === "failed"));
  assert.ok(files.some((f) => f.fileName === "build-report.json"));
});
