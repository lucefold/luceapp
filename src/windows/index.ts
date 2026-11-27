/**
 * Windows evidence readers: byte-level parsers for shortcuts, internet
 * shortcuts, and program version resources, plus the launcher unwrapping and
 * path forms that turn them into app evidence. No COM, no blocking calls, no
 * file-system access of their own — callers pass bytes or a random-access
 * source.
 */
export { isShellLink, parseShellLink, type ShellLinkInfo } from "./shell-link.ts";
export { fileUrlPath, MAX_INTERNET_SHORTCUT_BYTES, parseInternetShortcut, type InternetShortcutInfo } from "./internet-shortcut.ts";
export { readPeVersionInfo, type PeVersionInfo, type RandomAccessFile } from "./pe-version.ts";
export { expandEnvironmentPath, PATH_PLACEHOLDERS, programPathForms, type WindowsEnvironment } from "./paths.ts";
export {
  internetShortcutEvidence,
  programEvidence,
  readItemEvidence,
  shortcutEvidence,
  withProgramVersion,
  programVersionTarget,
  type WindowsItemEvidence,
  type WindowsLauncher
} from "./evidence.ts";
