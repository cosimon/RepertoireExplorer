import { checkProfiles, importGames, importPgn, restoreGames } from './import.mjs';

self.onmessage = async ({ data: { checking, input, file, previous } }) => {
  const signal = AbortSignal.timeout(checking ? 30000 : 900000);
  let lastUpdate = 0;
  function report(progress) {
    const now = Date.now();
    if (now - lastUpdate < 100 && progress.provider && progress.completed !== progress.total) return;
    self.postMessage({ progress });
    lastUpdate = now;
  }
  try {
    let result;
    const records = PREVIEW && !checking && !input.savedGames ? [] : undefined;
    if (PREVIEW && input.savedGames) result = restoreGames(input.savedGames);
    else if (file) result = await importPgn(input, await file.text(), report, records);
    else if (checking) result = await checkProfiles(input, signal);
    else result = await importGames(input, signal, report, records, previous);
    if (records) result.savedGames = { input, records, online: !file };
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
