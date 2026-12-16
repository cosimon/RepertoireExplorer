import { checkProfiles, importGames, importPgn } from './import.mjs';

self.onmessage = async ({ data: { checking, input, file } }) => {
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
    if (file) result = await importPgn(input, await file.text(), report);
    else if (checking) result = await checkProfiles(input, signal);
    else result = await importGames(input, signal, report);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
