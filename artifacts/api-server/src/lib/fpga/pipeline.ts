import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FpgaBuild, FpgaBuildInput, FpgaBuildFile } from "@workspace/api-zod";
import { isolationAvailable, runIsolated } from "./sandbox";

export const TARGET = "Lattice iCE40UP5K / SG48";
export const HOLD_LIMIT = "Not verified: this open-source flow does not provide full hold-time signoff. A bitstream is not proof of electrical safety or functional correctness.";
export const LIMITS = [
  "No proprietary FPGA-tool license is required. Hosting, subscription, and physical hardware costs still apply.",
  "Only iCE40UP5K in SG48 is supported. Verify your board's device, oscillator, pinout, and voltages before programming.",
  "Verilog/SystemVerilog and synthesizable VHDL subsets only. Mixed-language projects and vendor IP are not supported.",
  HOLD_LIMIT,
  "No automatic pin assignment, missing-clock waiver, timing-failure waiver, or foundry/manufacturing signoff.",
];
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function validateBuild(input: FpgaBuildInput) {
  if (!IDENTIFIER.test(input.topModule)) throw new Error("Choose a valid top module/entity identifier.");
  if (input.mode === "bitstream" && !IDENTIFIER.test(input.clockPort)) throw new Error("A valid primary clock port is required.");
  if (input.sources.length < 1 || input.sources.length > 12) throw new Error("Import between one and twelve source files.");
  let bytes = 0;
  const seen = new Set<string>();
  for (const source of input.sources) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*\.(v|sv|vh|svh|vhd|vhdl)$/.test(source.name) || seen.has(source.name)) {
      throw new Error("Source names must be unique, flat HDL filenames without paths.");
    }
    seen.add(source.name);
    bytes += Buffer.byteLength(source.content);
    if (input.language === "vhdl" ? !/\.vhdl?$/.test(source.name) : !/\.(v|sv|vh|svh)$/.test(source.name)) {
      throw new Error("Use one source language per build.");
    }
  }
  if (bytes + Buffer.byteLength(input.testbench ?? "") > 300_000) throw new Error("Source input exceeds the 300 KB limit.");
  if (input.testbench) {
    if (input.language !== "verilog" || !IDENTIFIER.test(input.testbenchTop ?? "")) {
      throw new Error("Simulation currently requires Verilog sources and a valid testbench top module.");
    }
    // A zero exit code from a testbench without assertions is not a verified test.
    if (!/\$fatal\b/.test(input.testbench) || !/\$finish\b/.test(input.testbench)) {
      throw new Error("A testbench must use $fatal for failed assertions and $finish to terminate.");
    }
  }
  if (input.mode === "bitstream") parsePcf(input.pcf);
}

export function parsePcf(pcf: string): Map<string, number> {
  const ports = new Map<string, number>();
  const pins = new Set<number>();
  for (const line of pcf.split(/\r?\n/)) {
    const clean = line.replace(/#.*/, "").trim();
    if (!clean) continue;
    const match = /^set_io\s+([A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?)\s+(\d{1,2})$/.exec(clean);
    if (!match) throw new Error("PCF accepts only set_io PORT PIN lines; use your board's documented pinout.");
    const pin = Number(match[2]);
    if (pin < 1 || pin > 48 || pins.has(pin) || ports.has(match[1]!)) throw new Error("PCF contains duplicate or invalid SG48 pin assignments.");
    pins.add(pin); ports.set(match[1]!, pin);
  }
  if (!ports.size) throw new Error("Complete PCF pin assignments are required for a bitstream.");
  return ports;
}

export function checkPins(netlist: any, top: string, pcf: Map<string, number>, clock: string) {
  const ports = netlist.modules?.[top]?.ports;
  if (!ports || !ports[clock] || ports[clock].direction !== "input" || ports[clock].bits.length !== 1) {
    throw new Error("The primary clock must name an existing one-bit top-level input.");
  }
  const expected = new Set<string>();
  for (const [name, port] of Object.entries(ports) as [string, any][]) {
    if (port.bits.length > 1) {
      for (let i = 0; i < port.bits.length; i++) expected.add(`${name}[${i + (port.offset ?? 0)}]`);
    } else expected.add(name);
  }
  if (pcf.size !== expected.size || [...expected].some((port) => !pcf.has(port))) {
    throw new Error(`Every top-level port needs exactly one PCF assignment. Required ports: ${[...expected].join(", ")}`);
  }
}

export function inspectTiming(report: any, clockPort: string, expectedMhz?: number): { pass: boolean; summary: string } {
  const clocks = Object.entries(report.fmax ?? {}) as [string, any][];
  if (!clocks.length) return { pass: false, summary: "No constrained sequential clock was analyzed. No bitstream was generated." };
  if (clocks.length !== 1 || !(clocks[0]![0] === clockPort || clocks[0]![0].startsWith(`${clockPort}$`))) {
    return { pass: false, summary: "Only a single identified primary clock is supported. Resolve additional or unrecognized clock domains." };
  }
  const failures = clocks.filter(([, timing]) => !Number.isFinite(timing.achieved) ||
    !Number.isFinite(timing.constraint) || timing.constraint <= 0 || timing.achieved < timing.constraint ||
    (expectedMhz !== undefined && Math.abs(timing.constraint - expectedMhz) > 0.001));
  const summary = clocks.map(([clock, timing]) =>
    `${clock}: achieved ${Number(timing.achieved).toFixed(3)} MHz; required ${Number(timing.constraint).toFixed(3)} MHz; setup period margin ${
      Number.isFinite(timing.achieved) && timing.achieved > 0
        ? (1000 / timing.constraint - 1000 / timing.achieved).toFixed(3) : "unknown"
    } ns.`).join("\n");
  // nextpnr emits explicit errors when its own supported checks fail. The
  // detailed report is retained verbatim; do not manufacture missing hold slack.
  return { pass: failures.length === 0, summary: `${failures.length ? "Setup timing failed." : "Reported clock setup target met."}\n${summary}\nExternal I/O delays and full hold signoff are not verified.` };
}

export async function runFpgaPipeline(
  input: FpgaBuildInput, build: FpgaBuild, changed: () => Promise<void> = async () => {},
): Promise<FpgaBuildFile[]> {
  validateBuild(input);
  if (!await isolationAvailable()) throw new Error("Secure process isolation is unavailable. Compilation is disabled.");
  const work = await mkdtemp(join(tmpdir(), "chipforge-fpga-"));
  const deadline = Date.now() + 300_000;
  const files: FpgaBuildFile[] = [];
  files.push({ fileName: "build-input.json", mimeType: "application/json",
    base64: Buffer.from(JSON.stringify(input, null, 2)).toString("base64") });
  const addFile = async (name: string, mimeType = "text/plain") => {
    const bytes = await readFile(join(work, name));
    if (bytes.length > 16_000_000) throw new Error("Generated file exceeds the build output limit.");
    files.push({ fileName: name, mimeType, base64: bytes.toString("base64") });
  };
  const step = async (name: string, tool: Parameters<typeof runIsolated>[1], args: string[], timeout = 60_000) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("The total five-minute build runtime limit was reached.");
    const result = await runIsolated(work, tool, args, Math.min(timeout, remaining));
    build.stages.push({ name, status: result.code === 0 ? "passed" : "failed", log: result.log, durationMs: result.durationMs });
    await changed();
    return result.code === 0;
  };
  try {
    for (const source of input.sources) await writeFile(join(work, source.name), source.content, { mode: 0o600 });
    let rtlFiles = input.sources.filter((s) => !/\.(vh|svh)$/.test(s.name)).map((s) => s.name);
    if (!rtlFiles.length) throw new Error("At least one source module, not just headers, is required.");
    if (input.language === "vhdl") {
      if (!await step("VHDL analysis", "ghdl", ["-a", "--std=08", ...rtlFiles])) return files;
      // Only trusted identifiers enter this generated script. Keep generated
      // Verilog separate from stderr so diagnostics cannot corrupt the source.
      await writeFile(join(work, "convert.sh"), `exec ghdl --synth --std=08 --out=verilog ${input.topModule} > converted.v\n`);
      if (!await step("VHDL conversion", "bash", ["convert.sh"])) return files;
      rtlFiles = ["converted.v"];
    }
    if (!await step("HDL compile / elaboration", "iverilog", ["-g2012", "-s", input.topModule, "-o", "elaborated.out", ...rtlFiles])) return files;
    if (input.testbench) {
      await writeFile(join(work, "chipforge_tb.v"), input.testbench, { mode: 0o600 });
      if (!await step("Testbench compile", "iverilog", ["-g2012", "-s", input.testbenchTop!, "-o", "simulation.out", ...rtlFiles, "chipforge_tb.v"])) return files;
      if (!await step("User-provided assertion simulation", "vvp", ["simulation.out"], 12_000)) return files;
    } else {
      build.stages.push({ name: "Functional simulation", status: "skipped", log: "No self-checking Verilog testbench was provided. Functional behavior is not verified.", durationMs: 0 });
    }
    const script = `read_verilog -sv ${rtlFiles.join(" ")}\nhierarchy -check -top ${input.topModule}\nsynth_ice40 -top ${input.topModule} -json netlist.json\ncheck -assert\nstat\n`;
    await writeFile(join(work, "synthesis.ys"), script);
    if (!await step("Yosys technology-mapped synthesis", "yosys", ["-s", "synthesis.ys"])) return files;
    await addFile("netlist.json", "application/json");
    if (input.mode === "synthesis") {
      build.timingSummary = "Real technology-mapped synthesis completed. Placement, routing, timing analysis, and bitstream generation were not requested.";
      build.status = "passed";
      return files;
    }
    checkPins(JSON.parse(await readFile(join(work, "netlist.json"), "utf8")), input.topModule, parsePcf(input.pcf), input.clockPort);
    await writeFile(join(work, "pins.pcf"), input.pcf);
    const routed = await step("Placement, routing, and supported timing checks", "nextpnr-ice40", [
      "--up5k", "--package", "sg48", "--json", "netlist.json", "--pcf", "pins.pcf",
      "--freq", String(input.clockMhz), "--threads", "1", "--seed", "1",
      "--asc", "routed.asc", "--report", "timing.json", "--detailed-timing-report",
    ], 90_000);
    // Failed timing still retains the critical path report emitted by nextpnr.
    try {
      await addFile("timing.json", "application/json");
      const timing = inspectTiming(JSON.parse(await readFile(join(work, "timing.json"), "utf8")), input.clockPort, input.clockMhz);
      build.timingSummary = timing.summary;
      build.stages.push({ name: "Bitstream timing gate", status: routed && timing.pass ? "passed" : "failed",
        log: timing.summary, durationMs: 0 });
      if (!routed || !timing.pass) return files;
    } catch {
      build.timingSummary = "Placement/routing or timing reporting failed. Inspect the tool log for critical paths and violations.";
      return files;
    }
    // Never use --timing-allow-fail, --pcf-allow-unconstrained, or ignore-loops.
    if (!await step("Device-specific bitstream packing", "icepack", ["routed.asc", "program.bin"])) return files;
    await addFile("program.bin", "application/octet-stream");
    await addFile("routed.asc");
    build.status = "passed";
    return files;
  } catch (error) {
    build.stages.push({ name: "Build checks", status: "failed",
      log: error instanceof Error ? error.message : "The build could not complete.", durationMs: 0 });
    return files;
  } finally {
    if (build.status !== "passed") build.status = "failed";
    build.finishedAt = new Date().toISOString();
    build.files = [...files.map((file) => file.fileName), "build-report.json"];
    files.push({ fileName: "build-report.json", mimeType: "application/json", base64: Buffer.from(JSON.stringify(build, null, 2)).toString("base64") });
    await rm(work, { recursive: true, force: true });
  }
}
