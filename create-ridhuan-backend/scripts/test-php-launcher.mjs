import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { phpCommand } from "../dist/runtime/php.js";

const header = "@ECHO off\r\nsetlocal DISABLEDELAYEDEXPANSION\r\n";
const launchers = {
  "setup-php 2.40": [header + "SET BIN_TARGET=%~dp0/composer\r\nphp %BIN_TARGET% %*\r\n", true],
  "setup-php 2.41": [header + 'php "%~dp0composer" %*\r\n', true],
  "Composer installer": ['@echo off\r\nphp "%~dp0composer.phar" %*\r\n', true],
  "an unknown command": [header + 'php "%~dp0other" %*\r\n', false],
  "an extra command": [header + 'php "%~dp0composer" %*\r\necho extra\r\n', false],
};

for (const [name, [body, accepted]] of Object.entries(launchers)) {
  for (const phar of [true, false]) {
    test(`${name} ${phar ? "with" : "without"} composer.phar`, { skip: process.platform !== "win32" }, () => {
      // CI temp folders may use a short name (RUNNER~1) while the launcher returns the long one.
      const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "php launcher-")));
      const saved = { ...process.env };
      try {
        writeFileSync(join(folder, "composer.bat"), body);
        writeFileSync(join(folder, "php.exe"), "");
        if (phar) writeFileSync(join(folder, "composer.phar"), "");
        for (const key of Object.keys(process.env)) if (key.toUpperCase() === "PATH") delete process.env[key];
        process.env.PATH = [folder, join(process.env.SystemRoot, "System32")].join(delimiter);
        delete process.env.RIDHUAN_COMPOSER_PHAR;
        delete process.env.RIDHUAN_PHP_BINARY;
        if (accepted && phar) {
          const result = phpCommand("composer", ["--version"], folder);
          assert.equal(result.executable.toLowerCase(), join(folder, "php.exe").toLowerCase());
          assert.deepEqual(result.args, [join(folder, "composer.phar"), "--version"]);
        } else assert.throws(() => phpCommand("composer", [], folder), /Cannot resolve Composer launcher/);
      } finally {
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, saved);
        for (const file of readdirSync(folder)) unlinkSync(join(folder, file));
        rmdirSync(folder);
      }
    });
  }
}
