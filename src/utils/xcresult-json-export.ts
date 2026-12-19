import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { log } from './logger.ts';
import { toErrorMessage } from './errors.ts';

/**
 * Structured documents exported from an `.xcresult` bundle next to the
 * xcodebuild log. The bundle itself lives in DerivedData, is replaced or removed
 * by later runs, and can only be queried where `xcresulttool` exists. A consumer
 * that sees just the log directory (for example a container with the directory
 * mounted read-only) needs the answers as plain files.
 */
export type XcresultJsonDocument = 'test-summary' | 'build-results';

const DOCUMENT_QUERY: Record<XcresultJsonDocument, readonly string[]> = {
  'test-summary': ['get', 'test-results', 'summary'],
  'build-results': ['get', 'build-results'],
};

export type XcresulttoolRunner = (args: string[]) => string;

export interface XcresultJsonExportInput {
  xcresultPath: string;
  logPath: string;
  documents: readonly XcresultJsonDocument[];
  runXcresulttool?: XcresulttoolRunner;
}

/** Paths of the documents that were written; a document that failed is absent. */
export type XcresultJsonExportResult = Partial<Record<XcresultJsonDocument, string>>;

export type XcresultJsonExporter = (input: XcresultJsonExportInput) => XcresultJsonExportResult;

function runXcresulttool(args: string[]): string {
  return execFileSync('xcrun', ['xcresulttool', ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * `<log without .log>.<document>.json`, so every document is found from the log
 * path a tool already reports and two runs never share a file.
 */
export function xcresultJsonPath(logPath: string, document: XcresultJsonDocument): string {
  const base = logPath.endsWith('.log') ? logPath.slice(0, -'.log'.length) : logPath;
  return `${base}.${document}.json`;
}

/**
 * Returns the value of `-resultBundlePath` from xcodebuild arguments, resolved
 * against the directory xcodebuild runs in, or null when the caller did not ask
 * for a bundle.
 */
export function findResultBundlePath(
  extraArgs: readonly string[] | undefined,
  workingDirectory: string,
): string | null {
  if (!extraArgs) {
    return null;
  }
  const index = extraArgs.lastIndexOf('-resultBundlePath');
  const value = index >= 0 ? extraArgs[index + 1] : undefined;
  if (!value || value.startsWith('-')) {
    return null;
  }
  return path.isAbsolute(value) ? value : path.resolve(workingDirectory, value);
}

/**
 * Writes the requested documents next to the log. Best effort: a document that
 * cannot be produced is skipped and logged, and never fails the tool call. Each
 * file is validated as JSON and moved into place in one step, so a reader never
 * sees a partial document.
 */
export function exportXcresultJson(input: XcresultJsonExportInput): XcresultJsonExportResult {
  const run = input.runXcresulttool ?? runXcresulttool;
  const written: XcresultJsonExportResult = {};

  for (const document of input.documents) {
    const targetPath = xcresultJsonPath(input.logPath, document);
    const tempPath = `${targetPath}.tmp-${process.pid}`;
    try {
      const output = run([...DOCUMENT_QUERY[document], '--path', input.xcresultPath, '--compact']);
      JSON.parse(output);
      fs.writeFileSync(tempPath, output.endsWith('\n') ? output : `${output}\n`);
      fs.renameSync(tempPath, targetPath);
      written[document] = targetPath;
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      log(
        'warn',
        `xcresult JSON export: ${document} not written for ${input.xcresultPath}: ${toErrorMessage(error)}`,
      );
    }
  }

  return written;
}
