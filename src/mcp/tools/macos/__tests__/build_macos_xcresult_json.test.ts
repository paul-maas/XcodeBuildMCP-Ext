import { describe, it, expect, beforeEach } from 'vitest';
import { createMockExecutor } from '../../../../test-utils/mock-executors.ts';
import { runToolLogic } from '../../../../test-utils/test-helpers.ts';
import { sessionStore } from '../../../../utils/session-store.ts';
import type { XcresultJsonExportInput } from '../../../../utils/xcresult-json-export.ts';
import { buildMacOSLogic } from '../build_macos.ts';

async function runBuild(
  extraArgs: string[] | undefined,
  success = true,
): Promise<XcresultJsonExportInput[]> {
  const exports: XcresultJsonExportInput[] = [];
  const executor = createMockExecutor(
    success ? { success: true, output: 'BUILD SUCCEEDED' } : { success: false, error: 'error: x' },
  );

  await runToolLogic(() =>
    buildMacOSLogic(
      { projectPath: '/path/to/MyProject.xcodeproj', scheme: 'MyScheme', extraArgs },
      executor,
      (input) => {
        exports.push(input);
        return {};
      },
    ),
  );

  return exports;
}

describe('build_macos xcresult JSON export', () => {
  beforeEach(() => {
    sessionStore.clear();
  });

  it('exports build results next to the log when the caller passes -resultBundlePath', async () => {
    const exports = await runBuild(['-resultBundlePath', '/out/Build.xcresult']);

    expect(exports).toHaveLength(1);
    expect(exports[0].xcresultPath).toBe('/out/Build.xcresult');
    expect(exports[0].documents).toEqual(['build-results']);
    expect(exports[0].logPath).toMatch(/build_macos_.*\.log$/);
  });

  it('resolves a relative bundle path against the project directory', async () => {
    const exports = await runBuild(['-resultBundlePath', 'out/Build.xcresult']);

    expect(exports.map((entry) => entry.xcresultPath)).toEqual(['/path/to/out/Build.xcresult']);
  });

  it('exports for a failed build as well', async () => {
    const exports = await runBuild(['-resultBundlePath', '/out/Build.xcresult'], false);

    expect(exports.map((entry) => entry.xcresultPath)).toEqual(['/out/Build.xcresult']);
  });

  it('does not export when no result bundle was requested', async () => {
    expect(await runBuild(undefined)).toEqual([]);
    expect(await runBuild(['-quiet'])).toEqual([]);
  });
});
