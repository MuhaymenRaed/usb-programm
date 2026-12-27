import { useLang } from '../context/LangContext.jsx';
import { useDownloads, useDownloadStatus } from '../context/DownloadsContext.jsx';
import { useInstalls, useInstallStatus } from '../context/InstallsContext.jsx';
import { programState } from '../lib/programState.js';

/**
 * Where one program stands right now, and `run` for whatever its button says
 * (lib/programState.js). Follows this program only.
 */
export function useProgram(app) {
  const { lang } = useLang();
  const { download: save, cancel, reveal } = useDownloads();
  const { start, retry, skip, show, view } = useInstalls();

  const download = useDownloadStatus(app.id);
  const install = useInstallStatus(app.id);
  const now = programState({ app, download, install, lang });

  const run = () => {
    switch (now.action.do) {
      case 'install': return start([app.id]);
      case 'retry': {
        // A list that was put away is gone in the main process too.
        const listed = view.get('list').items.some((item) => item.id === app.id);
        return listed ? retry([app.id]) : start([app.id]);
      }
      case 'skip': return skip(app.id);
      case 'watch': return show();
      case 'cancel': return cancel(app.id);
      case 'reveal': return reveal(app.id);
      default: return save([{ appId: app.id, appName: app.name }]);
    }
  };

  return { ...now, run };
}
