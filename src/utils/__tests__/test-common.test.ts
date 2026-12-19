import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMockExecutor,
  createMockFileSystemExecutor,
} from '../../test-utils/mock-executors.ts';
import { runToolLogic } from '../../test-utils/test-helpers.ts';
import { XcodePlatform } from '../../types/common.ts';
import { createTestExecutor, resolveTestProgressEnabled } from '../test-common.ts';
import { getHandlerContext } from '../typed-tool-factory.ts';
import { createStreamingExecutionContext } from '../xcodebuild-domain-results.ts';
import type { XcresultJsonExportInput } from '../xcresult-json-export.ts';

describe('resolveTestProgressEnabled', () => {
  const originalRuntime = process.env.XCODEBUILDMCP_RUNTIME;

  afterEach(() => {
    vi.restoreAllMocks();

    if (originalRuntime === undefined) {
      delete process.env.XCODEBUILDMCP_RUNTIME;
    } else {
      process.env.XCODEBUILDMCP_RUNTIME = originalRuntime;
    }
  });

  it('defaults to true in MCP runtime when progress is not provided', () => {
    process.env.XCODEBUILDMCP_RUNTIME = 'mcp';
    expect(resolveTestProgressEnabled(undefined)).toBe(true);
  });

  it('defaults to false in CLI runtime when progress is not provided', () => {
    process.env.XCODEBUILDMCP_RUNTIME = 'cli';
    expect(resolveTestProgressEnabled(undefined)).toBe(false);
  });

  it('defaults to false when runtime is unknown', () => {
    process.env.XCODEBUILDMCP_RUNTIME = 'unknown';
    expect(resolveTestProgressEnabled(undefined)).toBe(false);
  });

  it('honors explicit true override regardless of runtime', () => {
    process.env.XCODEBUILDMCP_RUNTIME = 'cli';
    expect(resolveTestProgressEnabled(true)).toBe(true);
  });

  it('honors explicit false override regardless of runtime', () => {
    process.env.XCODEBUILDMCP_RUNTIME = 'mcp';
    expect(resolveTestProgressEnabled(false)).toBe(false);
  });
});

describe('createTestExecutor xcresult JSON export', () => {
  const bundle = '/tmp/dd/Logs/Test/Test-MyScheme-2026.12.19_10-00-00-+0000.xcresult';

  const runWithOptIn = async (
    exportXcresultJson: boolean | undefined,
  ): Promise<XcresultJsonExportInput[]> => {
    const exports: XcresultJsonExportInput[] = [];
    const executor = createMockExecutor({
      success: true,
      output: 'Test Suite All Tests passed',
      onExecute: (_command, _logPrefix, _useShell, opts) => {
        opts?.onStdout?.(`\t${bundle}\n`);
      },
    });
    const executeTest = createTestExecutor(executor, {
      toolName: 'test_macos',
      target: 'macos',
      request: { scheme: 'MyScheme', configuration: 'Debug', platform: 'macOS' },
      fileSystemExecutor: createMockFileSystemExecutor({ rm: async () => {} }),
      exportXcresultJson,
      xcresultJsonExporter: (input) => {
        exports.push(input);
        return {};
      },
    });

    await runToolLogic(() =>
      executeTest(
        {
          projectPath: '/path/to/MyProject.xcodeproj',
          scheme: 'MyScheme',
          configuration: 'Debug',
          platform: XcodePlatform.macOS,
        },
        createStreamingExecutionContext(getHandlerContext()),
      ),
    );

    return exports;
  };

  it('exports only for a tool that opted in', async () => {
    expect(await runWithOptIn(undefined)).toEqual([]);
    expect(await runWithOptIn(false)).toEqual([]);
    expect((await runWithOptIn(true)).map((entry) => entry.xcresultPath)).toEqual([bundle]);
  });
});
