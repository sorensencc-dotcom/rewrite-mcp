import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sessionWrap } from "./index.js";

// sessionWrap runs `git add -A` and commits, so every test gets its own repository.
let cwd;
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "session-wrap-"));
  git("init", "-q");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", ".husky");
  fs.writeFileSync(path.join(cwd, "seed.txt"), "seed");
});

afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true });
});

describe("session-wrap", () => {
  it("requires commitMessage", async () => {
    await expect(sessionWrap({ summary: "test" }, { cwd })).rejects.toThrow("Invalid commit message format");
  });

  it("validates commit message format", async () => {
    await expect(sessionWrap({ commitMessage: "no prefix" }, { cwd })).rejects.toThrow("Invalid commit message format");
  });

  it.each(["[claude]", "[copilot]", "[gemini]", "[human]"])("accepts the %s prefix", async prefix => {
    const result = await sessionWrap({ commitMessage: `${prefix} Test message` }, { cwd });
    expect(result.success).toBe(true);
  });

  it("passes the commit message to git verbatim, not through a shell", async () => {
    const commitMessage = '[claude] a "quoted" & echo hi $(whoami) `id` %PATH%';
    await sessionWrap({ commitMessage }, { cwd });
    expect(git("log", "-1", "--format=%B").trim()).toBe(commitMessage);
  });

  it("writes documentation inside the repository", async () => {
    const result = await sessionWrap(
      { commitMessage: "[claude] Test", docUpdates: [{ path: "notes.md", content: "# Notes" }] },
      { cwd }
    );
    expect(result.docUpdates[0].status).toBe("updated");
    expect(fs.readFileSync(path.join(cwd, "notes.md"), "utf8")).toBe("# Notes");
  });

  it.each([
    "../escape.md",
    path.join(os.tmpdir(), "escape.md"),
    ".git/config",
    ".git/notes.md",
    ".GIT./notes.md",
    ".husky/pre-commit",
  ])("refuses to write %s", async docPath => {
    const result = await sessionWrap(
      { commitMessage: "[claude] Test", docUpdates: [{ path: docPath, content: "x" }] },
      { cwd }
    );
    expect(result.docUpdates[0]).toMatchObject({ status: "failed" });
    expect(result.docUpdates[0].error).toContain("Refused doc path");
  });

  it("returns proper report structure", async () => {
    const result = await sessionWrap({ commitMessage: "[claude] Test", summary: "Test session" }, { cwd });
    expect(result.report.checklistItems).toEqual(expect.any(Array));
    expect(result.report.nextSteps).toEqual(expect.any(Array));
  });
});
