import { describe, expect, it } from "vitest";
import { compilePathPattern, pathPatternProblems, portablePathPattern } from "../src/index.ts";

describe("path patterns", () => {
  it("match suffixes on segment boundaries, any case, either separator", () => {
    const pattern = compilePathPattern("Baidu/Infoflow\\iLauncher.exe");
    expect(pattern).toMatchObject({ key: "baidu\\infoflow\\ilauncher.exe", anchored: false, exe: "ilauncher.exe", wholeFolder: false });
    expect(pattern.test("D:\\Program Files\\baidu\\infoflow\\iLauncher.exe")).toBe(true);
    expect(pattern.test("baidu\\infoflow\\ilauncher.exe")).toBe(true);
    expect(pattern.test(" D:/BAIDU//InfoFlow\\iLauncher.EXE/ ")).toBe(true);
    expect(pattern.test("D:\\notbaidu\\infoflow\\iLauncher.exe")).toBe(false);
    expect(pattern.test("D:\\baidu\\infoflow\\x\\iLauncher.exe")).toBe(false);
  });

  it("tell a program segment with a wildcard from one that covers a whole folder", () => {
    expect(compilePathPattern("图吧工具箱*\\图吧工具箱*.exe")).toMatchObject({ exe: null, wholeFolder: false });
    expect(compilePathPattern("Windows Kits\\10\\**\\*.exe")).toMatchObject({ exe: null, wholeFolder: true });
  });

  it("expand * within one segment and ** across segments, and anchor at drives and placeholders", () => {

    expect(compilePathPattern("Steam\\steamapps\\common\\*\\*.exe").test("E:\\Steam\\steamapps\\common\\Hollow Knight\\hollow_knight.exe")).toBe(true);
    expect(compilePathPattern("Steam\\steamapps\\common\\*\\*.exe").test("E:\\Steam\\steamapps\\common\\A\\bin\\a.exe")).toBe(false);
    expect(compilePathPattern("Steam\\steamapps\\common\\**\\*.exe").test("E:\\Steam\\steamapps\\common\\A\\bin\\a.exe")).toBe(true);
    const anchored = compilePathPattern("%LOCALAPPDATA%\\Programs\\**\\app.exe");
    expect(anchored).toMatchObject({ anchored: true, exe: "app.exe" });
    expect(anchored.test("%LOCALAPPDATA%\\Programs\\app.exe")).toBe(true);
    expect(anchored.test("C:\\Users\\a\\AppData\\Local\\Programs\\app.exe")).toBe(false);
    expect(compilePathPattern("C:\\Tools\\app.exe").test("D:\\C\\Tools\\app.exe")).toBe(false);
    expect(compilePathPattern("a.b\\(x)+\\app.exe").test("Z:\\a.b\\(x)+\\app.exe")).toBe(true);
    expect(compilePathPattern("a.b\\(x)+\\app.exe").test("Z:\\aXb\\(x)+\\app.exe")).toBe(false);
  });

  it("reports unusable patterns", () => {
    expect(pathPatternProblems("Vendor\\App\\app.exe")).toEqual([]);
    expect(pathPatternProblems("%ProgramFiles%\\app.exe")).toEqual(["path pattern needs a folder and the program"]);
    expect(pathPatternProblems("Vendor\\app.dll")).toEqual(["path pattern must end in the program's file name (.exe, .msc, .cpl)"]);
    expect(pathPatternProblems("\\\\server\\share\\app.exe")).toContain("path pattern cannot be a network path");
    expect(pathPatternProblems("**\\Vendor\\app.exe")).toEqual(["a suffix pattern already matches under any folder; drop the leading **"]);
    expect(pathPatternProblems("Ven**dor\\app.exe")).toEqual(["** must be a whole segment"]);
    expect(pathPatternProblems("Vendor\\..\\app.exe")).toEqual(["path pattern has an empty or relative segment"]);
    expect(pathPatternProblems("Vendor\\a?.exe")).toEqual(["path pattern has characters a Windows path cannot contain"]);
    expect(pathPatternProblems("Vendor\\%Temp%\\app.exe")).toEqual([`segment "%temp%" cannot hold a drive or placeholder`]);
  });

  it("derive portable patterns from real program paths", () => {
    expect(portablePathPattern("D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe")).toBe("英雄联盟\\WeGameLauncher\\launcher.exe");
    expect(portablePathPattern("C:\\Program Files\\MI\\XiaomiPCManager\\5.3.0.334\\XiaomiPcManager.exe")).toBe("MI\\XiaomiPCManager\\*\\XiaomiPcManager.exe");
    expect(portablePathPattern("C:\\Program Files\\MI\\XiaomiPCManager\\5.3.0.334\\XiaomiPcManager.exe", { depth: 1 })).toBe("XiaomiPCManager\\*\\XiaomiPcManager.exe");
    expect(portablePathPattern("C:\\Users\\a\\AppData\\Local\\Discord\\app-1.0.9\\Discord.exe")).toBe("Discord\\app-*\\Discord.exe");
    expect(portablePathPattern("C:\\Program Files\\Mem Reduct\\memreduct.exe")).toBe("Mem Reduct\\memreduct.exe");
    expect(portablePathPattern("%ProgramFiles%\\Vendor\\App\\app.exe", { depth: 3 })).toBe("Vendor\\App\\app.exe");
    expect(portablePathPattern("C:\\Users\\a\\Desktop\\tool.exe")).toBeNull();
    expect(portablePathPattern("C:\\Users\\alice\\Tools\\x.exe")).toBe("Tools\\x.exe");
    expect(portablePathPattern("D:\\Users\\alice\\x.exe")).toBeNull();
    expect(portablePathPattern("C:\\Users\\alice\\.local\\bin\\claude.exe")).toBe(".local\\bin\\claude.exe");
    expect(portablePathPattern("C:\\Documents and Settings\\alice\\Tools\\x.exe")).toBe("Tools\\x.exe");

    expect(portablePathPattern("C:\\Program Files\\1.2.3\\tool.exe")).toBeNull();
    expect(portablePathPattern("D:\\app.exe")).toBeNull();
    expect(portablePathPattern("D:\\Vendor\\readme.txt")).toBeNull();
    for (const path of ["D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe", "C:\\Program Files\\MI\\XiaomiPCManager\\5.3.0.334\\XiaomiPcManager.exe"]) {
      const pattern = portablePathPattern(path);
      expect(pattern !== null && pathPatternProblems(pattern)).toEqual([]);
      expect(pattern !== null && compilePathPattern(pattern).test(path)).toBe(true);
    }
  });
});
