import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useColors } from '@/hooks/useColors';
import { PrimaryButton } from '@/components/PrimaryButton';
import {
  getFpgaBuildFile,
  getGetFpgaBuildQueryKey,
  getGetProjectQueryKey,
  useGetFpgaBuild,
  useGetFpgaToolchain,
  useStartFpgaBuild,
  type FpgaBuild,
  type FpgaBuildInput,
} from '@workspace/api-client-react';

interface Props {
  projectId: number;
  hdlCode?: string | null;
  testbench?: string | null;
  latestBuild?: FpgaBuild | null;
}

interface SrcFile {
  name: string;
  content: string;
}

const SRC_EXT = /\.(v|sv|vh|svh|vhd|vhdl)$/i;
const VHDL_EXT = /\.(vhd|vhdl)$/i;
const SAMPLE_V = `module top(input clk, output led);
  reg [23:0] count = 24'd0;
  always @(posedge clk) count <= count + 24'd1;
  assign led = count[23];
endmodule
`;
const SAMPLE_PCF = 'set_io clk 35\nset_io led 11\n';
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

async function readAsset(asset: any): Promise<string> {
  if (Platform.OS === 'web') {
    if (asset.file && typeof asset.file.text === 'function') return asset.file.text();
    const res = await fetch(asset.uri);
    return (await res.blob()).text();
  }
  const FileSystem = require('expo-file-system/legacy');
  return FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
}

async function saveFile(fileName: string, mimeType: string, base64: string) {
  if (Platform.OS === 'web') {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const FileSystem = require('expo-file-system/legacy');
  const Sharing = require('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  const dir = (FileSystem.cacheDirectory ?? 'file:///tmp/') + 'chipforge-fpga/';
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const uri = dir + fileName.replace(/[^A-Za-z0-9._-]/g, '_');
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: fileName });
}

export function FpgaBuildPanel({ projectId, hdlCode, testbench, latestBuild }: Props) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const toolchain = useGetFpgaToolchain();
  const start = useStartFpgaBuild();
  const [files, setFiles] = useState<SrcFile[]>([]);
  const [active, setActive] = useState(0);
  const [pcf, setPcf] = useState('');
  const [tb, setTb] = useState('');
  const [topModule, setTopModule] = useState('');
  const [tbTop, setTbTop] = useState('');
  const [mode, setMode] = useState<'synthesis' | 'bitstream'>('synthesis');
  const [clockMhz, setClockMhz] = useState('12');
  const [clockPort, setClockPort] = useState('clk');
  const [buildId, setBuildId] = useState<string | null>(latestBuild?.id ?? null);
  const [accepted, setAccepted] = useState<FpgaBuild | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const build = useGetFpgaBuild(projectId, buildId ?? '', {
    query: {
      enabled: !!buildId,
      queryKey: getGetFpgaBuildQueryKey(projectId, buildId ?? ''),
      refetchInterval: (q: any) => {
        const st = q?.state?.data?.status;
        return !st || st === 'running' ? 2000 : false;
      },
    },
  });
  const seed = accepted?.id === buildId ? accepted : latestBuild?.id === buildId ? latestBuild : undefined;
  const b = build.data ?? seed ?? undefined;

  const latestId = latestBuild?.id;
  useEffect(() => {
    if (!latestBuild || !latestId) return;
    setBuildId((cur) => {
      if (!cur) return latestId;
      if (cur === latestId) return cur;
      const curStart = accepted?.id === cur ? accepted.startedAt : undefined;
      // Never replace a build accepted in this session with stale parent data.
      if (curStart && Date.parse(latestBuild.startedAt) <= Date.parse(curStart)) return cur;
      return curStart || cur ? (accepted?.id === cur ? (Date.parse(latestBuild.startedAt) > Date.parse(curStart ?? '') ? latestId : cur) : latestId) : latestId;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestId]);

  const loadSample = () => {
    setFiles([{ name: 'top.v', content: SAMPLE_V }]);
    setActive(0);
    setTopModule('top');
    setClockPort('clk');
    setClockMhz('12');
    setMode('synthesis');
    setPcf(SAMPLE_PCF);
    setTb('');
    setTbTop('');
    setError(null);
  };
  const running = start.isPending || b?.status === 'running';

  const language: 'verilog' | 'vhdl' = files.some((f) => VHDL_EXT.test(f.name)) ? 'vhdl' : 'verilog';
  const mixed = files.some((f) => VHDL_EXT.test(f.name)) && files.some((f) => !VHDL_EXT.test(f.name));
  const available = toolchain.data?.available === true;

  const upd = (i: number, patch: Partial<SrcFile>) =>
    setFiles((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  const addBlank = () => {
    setFiles((fs) => [...fs, { name: `file${fs.length + 1}.v`, content: '' }]);
    setActive(files.length);
  };
  const useGenerated = () => {
    if (!hdlCode) return;
    setFiles((fs) => [...fs.filter((f) => f.name !== 'generated.v'), { name: 'generated.v', content: hdlCode }]);
    setActive(files.filter((f) => f.name !== 'generated.v').length);
    if (testbench && !tb) setTb(testbench);
  };
  const remove = (i: number) => {
    setFiles((fs) => fs.filter((_, j) => j !== i));
    setActive(0);
  };

  const importFiles = async () => {
    try {
      const DocumentPicker = require('expo-document-picker');
      const res = await DocumentPicker.getDocumentAsync({
        multiple: true,
        copyToCacheDirectory: true,
        type: '*/*',
      });
      if (res.canceled) return;
      const added: SrcFile[] = [];
      for (const asset of res.assets) {
        const name: string = asset.name ?? 'file';
        if (/\.pcf$/i.test(name)) {
          setPcf(await readAsset(asset));
        } else if (SRC_EXT.test(name)) {
          added.push({ name, content: await readAsset(asset) });
        } else {
          Alert.alert('Skipped', `${name}: only .v .sv .vh .svh .vhd .vhdl .pcf are supported (no ZIP).`);
        }
      }
      if (added.length) setFiles((fs) => [...fs, ...added]);
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Could not read the selected files.');
    }
  };

  const problem = (): string | null => {
    if (files.length === 0) return 'Add at least one source file.';
    if (files.length > 12) return 'At most 12 source files per build.';
    if (mixed) return 'One language per build: remove either the VHDL or the Verilog files.';
    if (files.some((f) => !f.content.trim())) return 'A source file is empty.';
    if (!topModule.trim()) return 'Enter the top module name.';
    const mhz = Number(clockMhz);
    if (!(mhz >= 0.1 && mhz <= 250)) return 'Clock must be between 0.1 and 250 MHz.';
    if (!clockPort.trim()) return 'Enter the clock port name.';
    if (mode === 'bitstream' && !pcf.trim()) return 'Bitstream mode requires PCF pin constraints.';
    if (tb.trim() && language === 'vhdl') return 'Testbench is supported for Verilog input only.';
    if (tb.trim() && !tbTop.trim()) return 'Enter the testbench top module.';
    return null;
  };

  const onStart = async () => {
    const p = problem();
    if (p) {
      setError(p);
      return;
    }
    setError(null);
    const data: FpgaBuildInput = {
      sources: files.map((f) => ({ name: f.name.trim(), content: f.content })),
      language,
      topModule: topModule.trim(),
      mode,
      clockMhz: Number(clockMhz),
      clockPort: clockPort.trim(),
      pcf,
      testbench: tb.trim() ? tb : null,
      testbenchTop: tb.trim() ? tbTop.trim() : null,
    };
    try {
      const acc = await start.mutateAsync({ id: projectId, data });
      setAccepted(acc);
      setBuildId(acc.id);
      queryClient.invalidateQueries({ queryKey: getGetProjectQueryKey(projectId) });
    } catch (e: any) {
      const status = e?.status;
      setError(
        status === 402
          ? 'Paid access is required to run real FPGA builds.'
          : status === 409
            ? 'A build is already running for this project. Wait for it to finish.'
            : status === 503
              ? 'The FPGA toolchain or its isolation is unavailable right now.'
              : e?.message ?? 'The build was not accepted.',
      );
    }
  };

  const download = async (name: string) => {
    if (!buildId) return;
    setDownloading(name);
    try {
      const f = await getFpgaBuildFile(projectId, buildId, name);
      await saveFile(f.fileName, f.mimeType, f.base64);
    } catch (e) {
      Alert.alert('Download failed', e instanceof Error ? e.message : 'Could not download the file.');
    } finally {
      setDownloading(null);
    }
  };

  const statusColor = (s: string) =>
    s === 'passed' ? colors.primary : s === 'failed' ? colors.destructive : colors.mutedForeground;

  const input = [
    styles.input,
    { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
  ];
  const cur = files[active];

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.foreground }]}>Real FPGA build</Text>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        Runs open-source tools (Yosys and nextpnr, not SI estimates) in an isolated process on our server. Target is
        fixed: Lattice iCE40UP5K SG48.
      </Text>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {toolchain.isLoading ? (
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>Checking toolchain...</Text>
        ) : toolchain.isError ? (
          <View style={styles.row}>
            <Feather name="alert-triangle" size={14} color={colors.warning} />
            <Text style={[styles.flex, styles.small, { color: colors.foreground }]}>
              Could not reach the toolchain status endpoint.
            </Text>
            <Pressable onPress={() => toolchain.refetch()}>
              <Text style={[styles.small, { color: colors.primary }]}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.row}>
              <Feather
                name={available ? 'check-circle' : 'x-circle'}
                size={14}
                color={available ? colors.primary : colors.destructive}
              />
              <Text style={[styles.flex, styles.small, { color: colors.foreground }]}>
                {available
                  ? `Isolated toolchain available - ${toolchain.data?.target}`
                  : 'Isolated toolchain unavailable. You can edit sources, but builds cannot start.'}
              </Text>
            </View>
            {toolchain.data?.tools?.length ? (
              <Text style={[styles.small, { color: colors.mutedForeground }]}>
                Tools: {toolchain.data.tools.join(', ')}
              </Text>
            ) : null}
            {(toolchain.data?.limitations ?? []).map((l, i) => (
              <Text key={i} style={[styles.small, { color: colors.mutedForeground }]}>
                - {l}
              </Text>
            ))}
          </>
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.small, { color: colors.warning }]}>Limits, stated plainly</Text>
        {[
          'No paid vendor-tool license is needed, but hosting and hardware still cost money.',
          'Only the exact iCE40UP5K SG48 is targeted. Do not program a different device or board with this bitstream.',
          'nextpnr timing checks are NOT a full hold-time check and NOT manufacturing signoff.',
          'Builds and files are private to your account. Failed builds still keep their reports.',
        ].map((t, i) => (
          <Text key={i} style={[styles.small, { color: colors.mutedForeground }]}>
            - {t}
          </Text>
        ))}
      </View>

      <Text style={[styles.small, { color: colors.mutedForeground }]}>
        Load sample inserts a small Verilog counter (top module top, ports clk and led) with example pins clk=35 and led=11. Those pins are only an example: they MUST match your actual board. The app does not identify your board. Synthesis mode needs no hardware.
      </Text>
      <PrimaryButton title="Load sample" variant="secondary" onPress={loadSample} />
      <Text style={[styles.label, { color: colors.mutedForeground }]}>SOURCES ({language.toUpperCase()})</Text>
      <View style={styles.btnRow}>
        <View style={styles.flex}>
          <PrimaryButton title="Use generated HDL" variant="secondary" onPress={useGenerated} disabled={!hdlCode} />
        </View>
        <View style={styles.flex}>
          <PrimaryButton title="Add file" variant="secondary" onPress={addBlank} />
        </View>
        <View style={styles.flex}>
          <PrimaryButton title="Import" variant="secondary" onPress={importFiles} />
        </View>
      </View>
      {files.length === 0 ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          No files yet. Paste source, use generated HDL, or import .v .sv .vh .svh .vhd .vhdl and .pcf files.
        </Text>
      ) : (
        <>
          <View style={styles.tabs}>
            {files.map((f, i) => (
              <Pressable
                key={i}
                onPress={() => setActive(i)}
                style={[
                  styles.tab,
                  { borderColor: i === active ? colors.primary : colors.border, backgroundColor: colors.card },
                ]}
              >
                <Text style={[styles.small, { color: i === active ? colors.primary : colors.foreground }]}>
                  {f.name}
                </Text>
              </Pressable>
            ))}
          </View>
          {mixed ? (
            <Text style={[styles.small, { color: colors.destructive }]}>
              Mixed Verilog and VHDL files. A build allows a single language.
            </Text>
          ) : null}
          {cur ? (
            <>
              <View style={styles.row}>
                <TextInput
                  value={cur.name}
                  onChangeText={(t) => upd(active, { name: t })}
                  maxLength={80}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[...input, styles.flex]}
                />
                <Pressable onPress={() => remove(active)} hitSlop={8}>
                  <Feather name="trash-2" size={18} color={colors.destructive} />
                </Pressable>
              </View>
              <TextInput
                value={cur.content}
                onChangeText={(t) => upd(active, { content: t })}
                multiline
                maxLength={120000}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste or type source"
                placeholderTextColor={colors.mutedForeground}
                style={[...input, styles.editor]}
              />
            </>
          ) : null}
        </>
      )}

      <Text style={[styles.label, { color: colors.mutedForeground }]}>BUILD SETTINGS</Text>
      <TextInput
        value={topModule}
        onChangeText={setTopModule}
        placeholder="Top module / entity"
        placeholderTextColor={colors.mutedForeground}
        maxLength={64}
        autoCapitalize="none"
        autoCorrect={false}
        style={input}
      />
      <View style={styles.btnRow}>
        {(['synthesis', 'bitstream'] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            style={[
              styles.flex,
              styles.seg,
              { borderColor: mode === m ? colors.primary : colors.border, backgroundColor: colors.card },
            ]}
          >
            <Text style={[styles.small, { color: mode === m ? colors.primary : colors.foreground }]}>
              {m === 'synthesis' ? 'Synthesis + timing' : 'Bitstream'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.btnRow}>
        <TextInput
          value={clockMhz}
          onChangeText={setClockMhz}
          keyboardType="decimal-pad"
          placeholder="Clock MHz"
          placeholderTextColor={colors.mutedForeground}
          style={[...input, styles.flex]}
        />
        <TextInput
          value={clockPort}
          onChangeText={setClockPort}
          placeholder="Clock port"
          placeholderTextColor={colors.mutedForeground}
          maxLength={64}
          autoCapitalize="none"
          autoCorrect={false}
          style={[...input, styles.flex]}
        />
      </View>
      <Text style={[styles.small, { color: colors.mutedForeground }]}>
        PCF pin constraints{mode === 'bitstream' ? ' (required for bitstream)' : ' (optional for synthesis)'}
      </Text>
      <TextInput
        value={pcf}
        onChangeText={setPcf}
        multiline
        maxLength={16000}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="set_io clk 35"
        placeholderTextColor={colors.mutedForeground}
        style={[...input, styles.editorSmall]}
      />
      <Text style={[styles.small, { color: colors.mutedForeground }]}>
        Optional Verilog testbench (Verilog input only). The testbench must call $fatal on failure and $finish when done, or the build is rejected.
      </Text>
      <TextInput
        value={tb}
        onChangeText={setTb}
        multiline
        maxLength={120000}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Testbench source"
        placeholderTextColor={colors.mutedForeground}
        style={[...input, styles.editorSmall]}
      />
      {testbench && !tb ? (
        <Pressable onPress={() => setTb(testbench)}>
          <Text style={[styles.small, { color: colors.primary }]}>Use generated testbench</Text>
        </Pressable>
      ) : null}
      {tb.trim() ? (
        <TextInput
          value={tbTop}
          onChangeText={setTbTop}
          placeholder="Testbench top module"
          placeholderTextColor={colors.mutedForeground}
          maxLength={64}
          autoCapitalize="none"
          autoCorrect={false}
          style={input}
        />
      ) : null}

      {mode === 'bitstream' && problem() ? (
        <Text style={[styles.small, { color: colors.warning }]}>Bitstream needs: {problem()}</Text>
      ) : null}
      {error ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
          <Text style={[styles.small, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : null}
      <PrimaryButton
        title={mode === 'bitstream' ? 'Run real bitstream build' : 'Run real synthesis build'}
        onPress={onStart}
        loading={running}
        disabled={!available}
      />

      {buildId ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.small, { color: colors.mutedForeground }]}>Build {buildId}</Text>
          {build.isError && !b ? (
            <View style={styles.row}>
              <Text style={[styles.flex, styles.small, { color: colors.destructive }]}>
                Could not load build status.
              </Text>
              <Pressable onPress={() => build.refetch()}>
                <Text style={[styles.small, { color: colors.primary }]}>Retry</Text>
              </Pressable>
            </View>
          ) : !b ? (
            <Text style={[styles.small, { color: colors.mutedForeground }]}>Waiting for first status...</Text>
          ) : (
            <>
              <View style={styles.row}>
                <Feather
                  name={b.status === 'passed' ? 'check-circle' : b.status === 'failed' ? 'x-circle' : 'loader'}
                  size={16}
                  color={b.status === 'running' ? colors.warning : statusColor(b.status)}
                />
                <Text style={[styles.value, { color: colors.foreground }]}>
                  {b.status === 'running' ? 'Running' : b.status === 'passed' ? 'Build passed' : 'Build failed'}
                  {' - '}
                  {b.mode} - {b.target}
                </Text>
              </View>
              {b.stages.length === 0 ? (
                <Text style={[styles.small, { color: colors.mutedForeground }]}>No stages reported yet.</Text>
              ) : null}
              {b.stages.map((s, i) => (
                <View key={i} style={[styles.stage, { borderColor: colors.border }]}>
                  <View style={styles.row}>
                    <Text style={[styles.flex, styles.small, { color: colors.foreground, fontWeight: '700' }]}>
                      {s.name}
                    </Text>
                    <Text style={[styles.small, { color: statusColor(s.status) }]}>{s.status.toUpperCase()}</Text>
                    <Text style={[styles.small, { color: colors.mutedForeground }]}>{fmtMs(s.durationMs)}</Text>
                  </View>
                  {s.log ? (
                    <Text selectable style={[styles.log, { color: colors.mutedForeground }]}>
                      {s.log}
                    </Text>
                  ) : null}
                </View>
              ))}
              {b.status === 'running' ? (
                <Text style={[styles.small, { color: colors.warning }]}>
                  Later stages have not run yet; polling every 2 seconds.
                </Text>
              ) : (
                <>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>TIMING SUMMARY</Text>
                  <Text selectable style={[styles.log, { color: colors.foreground }]}>
                    {b.timingSummary || 'No timing summary was produced.'}
                  </Text>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>HOLD STATUS</Text>
                  <Text selectable style={[styles.log, { color: colors.foreground }]}>
                    {b.holdStatus || 'Not reported.'}
                  </Text>
                  <Text style={[styles.small, { color: colors.warning }]}>
                    Not hold-time or manufacturing signoff. Verify the board matches iCE40UP5K SG48 before programming.
                  </Text>
                </>
              )}
              {b.files.length > 0 ? (
                <>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>FILES</Text>
                  {b.files.map((name) => (
                    <Pressable
                      key={name}
                      onPress={() => download(name)}
                      disabled={downloading !== null}
                      style={[styles.file, { borderColor: colors.border, opacity: downloading ? 0.6 : 1 }]}
                    >
                      <Feather name="download" size={14} color={colors.primary} />
                      <Text style={[styles.flex, styles.small, { color: colors.foreground }]}>{name}</Text>
                      <Text style={[styles.small, { color: colors.mutedForeground }]}>
                        {downloading === name ? 'Downloading...' : 'Download'}
                      </Text>
                    </Pressable>
                  ))}
                </>
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, gap: 10 },
  title: { fontSize: 15, fontWeight: '700', fontFamily: 'Inter_700Bold' },
  hint: { fontSize: 13, lineHeight: 20 },
  small: { fontSize: 12, lineHeight: 18 },
  value: { flex: 1, fontSize: 13, fontWeight: '700' },
  label: { fontSize: 11, letterSpacing: 0.6, marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  btnRow: { flexDirection: 'row', gap: 8 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  seg: { borderWidth: 1, borderRadius: 8, paddingVertical: 11, alignItems: 'center' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, fontFamily: MONO },
  editor: { minHeight: 200, textAlignVertical: 'top' },
  editorSmall: { minHeight: 90, textAlignVertical: 'top' },
  stage: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 4 },
  log: { fontFamily: MONO, fontSize: 11, lineHeight: 16 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, padding: 10 },
});
