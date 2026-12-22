// Being the default video player on Windows.
//
// Windows 10 and 11 do not let an app make itself the default: the parent has to choose it in Settings. The
// installer (build/installer.nsh) registers the player for the types it really plays, plus Capabilities and
// RegisteredApplications, so Settings can open straight on this app's page:
//   ms-settings:defaultapps?registeredAppUser=<value name under HKCU\Software\RegisteredApplications>
// (learn.microsoft.com/windows/apps/develop/launch/launch-default-apps-settings; Windows 11 21H2+ with the 2023-04
// update; older builds open the general Default Apps page.)
// Whether the parent chose it is read from the user's choice per extension in the registry.
import { execFile } from 'node:child_process';

export const APP_NAME = 'Kids Video Lock'; // the RegisteredApplications value name; must match installer.nsh
export const PROGID = 'KidsVideoLock.Video'; // must match package.json fileAssociations[].name
export const EXTENSIONS = ['.mp4', '.mkv', '.webm', '.mov', '.m4v']; // what the player really plays
const FILE_EXTS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts';
// Windows 11 keeps the choice under UserChoice; newer builds may also write UserChoiceLatest. Read both.
const CHOICE_KEYS = ['UserChoiceLatest', 'UserChoice'];

export function settingsUri() {
  return `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(APP_NAME)}`;
}

// Output of `reg query <key> /v ProgId`, for example:
//   HKEY_CURRENT_USER\Software\...\UserChoice
//       ProgId    REG_SZ    KidsVideoLock.Video
export function parseProgId(stdout) {
  const line = String(stdout ?? '').split(/\r?\n/).find(l => /^\s+ProgId\s+REG_\w+\s+/i.test(l));
  if (!line) return null;
  const value = line.replace(/^\s+ProgId\s+REG_\w+\s+/i, '').trim();
  return value || null;
}

// choices: { '.mp4': 'KidsVideoLock.Video' | 'AppX…' | null, … }
export function summarize(choices) {
  const missing = EXTENSIONS.filter(ext => choices[ext] !== PROGID);
  const state = missing.length === 0 ? 'all' : missing.length === EXTENSIONS.length ? 'none' : 'some';
  // .mp4 and .mkv are what the child's videos are; being default for those two is what matters most.
  const main = ['.mp4', '.mkv'].every(ext => choices[ext] === PROGID);
  return { state, missing, main };
}

function regQuery(key) {
  return new Promise(resolve => {
    execFile('reg', ['query', key, '/v', 'ProgId'], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : parseProgId(stdout));
    });
  });
}

// Returns { state: 'unsupported' } off Windows; otherwise the summary plus the raw choices.
export async function checkDefaults({ platform = process.platform, query = regQuery } = {}) {
  if (platform !== 'win32') return { state: 'unsupported', missing: [], main: false, choices: {} };
  const choices = {};
  for (const ext of EXTENSIONS) {
    let progId = null;
    for (const sub of CHOICE_KEYS) {
      progId = await query(`${FILE_EXTS}\\${ext}\\${sub}`);
      if (progId) break;
    }
    choices[ext] = progId;
  }
  return { ...summarize(choices), choices };
}
