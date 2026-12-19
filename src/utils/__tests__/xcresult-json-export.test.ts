import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  exportXcresultJson,
  findResultBundlePath,
  xcresultJsonPath,
} from '../xcresult-json-export.ts';

const BUNDLE = '/dd/Logs/Test/Test-MyScheme-2026.12.19_10-00-00-+0000.xcresult';
const SUMMARY = '{"totalTestCount":3,"passedTests":3,"failedTests":0}';
const BUILD = '{"status":"succeeded","warnings":[],"errors":[]}';

function fakeXcresulttool(args: string[]): string {
  return args.includes('test-results') ? SUMMARY : BUILD;
}

describe('xcresultJsonPath', () => {
  it('replaces the .log extension with the document name', () => {
    expect(xcresultJsonPath('/logs/test_macos_2026_pid1.log', 'test-summary')).toBe(
      '/logs/test_macos_2026_pid1.test-summary.json',
    );
    expect(xcresultJsonPath('/logs/test_macos_2026_pid1.log', 'build-results')).toBe(
      '/logs/test_macos_2026_pid1.build-results.json',
    );
  });

  it('appends to a path that has no .log extension', () => {
    expect(xcresultJsonPath('/logs/run', 'build-results')).toBe('/logs/run.build-results.json');
  });
});

describe('findResultBundlePath', () => {
  it('returns an absolute bundle path as given', () => {
    expect(findResultBundlePath(['-quiet', '-resultBundlePath', '/out/Build.xcresult'], '/p')).toBe(
      '/out/Build.xcresult',
    );
  });

  it('resolves a relative bundle path against the xcodebuild working directory', () => {
    expect(findResultBundlePath(['-resultBundlePath', 'out/Build.xcresult'], '/path/to')).toBe(
      '/path/to/out/Build.xcresult',
    );
  });

  it('uses the last occurrence, as xcodebuild does', () => {
    expect(
      findResultBundlePath(
        ['-resultBundlePath', '/first.xcresult', '-resultBundlePath', '/second.xcresult'],
        '/p',
      ),
    ).toBe('/second.xcresult');
  });

  it('returns null when no bundle was requested or the value is missing', () => {
    expect(findResultBundlePath(undefined, '/p')).toBeNull();
    expect(findResultBundlePath(['-quiet'], '/p')).toBeNull();
    expect(findResultBundlePath(['-resultBundlePath'], '/p')).toBeNull();
    expect(findResultBundlePath(['-resultBundlePath', '-quiet'], '/p')).toBeNull();
  });
});

describe('exportXcresultJson', () => {
  let dir: string;
  let logPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcresult-json-export-'));
    logPath = path.join(dir, 'test_macos_2026-12-19T10-00-00-000Z_pid1.log');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writes each requested document next to the log and queries the bundle for it', () => {
    const calls: string[][] = [];

    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['test-summary', 'build-results'],
      runXcresulttool: (args) => {
        calls.push(args);
        return fakeXcresulttool(args);
      },
    });

    const summaryPath = path.join(
      dir,
      'test_macos_2026-12-19T10-00-00-000Z_pid1.test-summary.json',
    );
    const buildPath = path.join(dir, 'test_macos_2026-12-19T10-00-00-000Z_pid1.build-results.json');
    expect(calls).toEqual([
      ['get', 'test-results', 'summary', '--path', BUNDLE, '--compact'],
      ['get', 'build-results', '--path', BUNDLE, '--compact'],
    ]);
    expect(written).toEqual({ 'test-summary': summaryPath, 'build-results': buildPath });
    expect(JSON.parse(fs.readFileSync(summaryPath, 'utf8'))).toEqual(JSON.parse(SUMMARY));
    expect(JSON.parse(fs.readFileSync(buildPath, 'utf8'))).toEqual(JSON.parse(BUILD));
    expect(fs.readdirSync(dir).sort()).toEqual(
      [path.basename(buildPath), path.basename(summaryPath)].sort(),
    );
  });

  it('writes only the documents that were requested', () => {
    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['build-results'],
      runXcresulttool: fakeXcresulttool,
    });

    expect(Object.keys(written)).toEqual(['build-results']);
    expect(fs.readdirSync(dir)).toEqual([
      'test_macos_2026-12-19T10-00-00-000Z_pid1.build-results.json',
    ]);
  });

  it('skips a document the tool cannot produce and still writes the other', () => {
    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['test-summary', 'build-results'],
      runXcresulttool: (args) => {
        if (args.includes('test-results')) {
          throw new Error('xcresulttool: the bundle has no test results');
        }
        return BUILD;
      },
    });

    expect(Object.keys(written)).toEqual(['build-results']);
    expect(fs.readdirSync(dir)).toEqual([
      'test_macos_2026-12-19T10-00-00-000Z_pid1.build-results.json',
    ]);
  });

  it('does not write output that is not JSON', () => {
    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['test-summary'],
      runXcresulttool: () => 'Error: unknown subcommand',
    });

    expect(written).toEqual({});
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('replaces the document of an earlier export for the same log', () => {
    const target = xcresultJsonPath(logPath, 'test-summary');
    fs.writeFileSync(target, '{"totalTestCount":0}\n');

    exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['test-summary'],
      runXcresulttool: fakeXcresulttool,
    });

    expect(JSON.parse(fs.readFileSync(target, 'utf8'))).toEqual(JSON.parse(SUMMARY));
  });

  it('does not throw when the log directory cannot be written', () => {
    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath: path.join(dir, 'missing-directory', 'test_macos.log'),
      documents: ['test-summary', 'build-results'],
      runXcresulttool: fakeXcresulttool,
    });

    expect(written).toEqual({});
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('leaves no temporary file behind when the document cannot be moved into place', () => {
    const target = xcresultJsonPath(logPath, 'test-summary');
    fs.mkdirSync(target);

    const written = exportXcresultJson({
      xcresultPath: BUNDLE,
      logPath,
      documents: ['test-summary'],
      runXcresulttool: fakeXcresulttool,
    });

    expect(written).toEqual({});
    expect(fs.readdirSync(dir)).toEqual([path.basename(target)]);
  });
});
