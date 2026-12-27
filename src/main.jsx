import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { LangProvider } from './context/LangContext.jsx';
import { SettingsProvider } from './context/SettingsContext.jsx';
import { CatalogProvider } from './context/CatalogContext.jsx';
import { SelectionProvider } from './context/SelectionContext.jsx';
import { DownloadsProvider } from './context/DownloadsContext.jsx';
import { InstallsProvider } from './context/InstallsContext.jsx';
import { UpdatesProvider } from './context/UpdatesContext.jsx';
import '@tabler/icons-webfont/tabler-icons.min.css';
import './styles/fonts.css';
import './styles/global.css';
import './styles/views.css';
import './styles/updates.css';
import './styles/installs.css';

// No StrictMode: it double-invokes effects in development, which mounts the
// single download-progress IPC subscription twice and makes every progress event
// arrive in duplicate. Production never runs StrictMode, so dropping it means
// development behaves like the build the user actually gets.
ReactDOM.createRoot(document.getElementById('root')).render(
  <LangProvider>
    <ThemeProvider>
      <SettingsProvider>
        <CatalogProvider>
          <DownloadsProvider>
            <InstallsProvider>
              <SelectionProvider>
                <UpdatesProvider>
                  <App />
                </UpdatesProvider>
              </SelectionProvider>
            </InstallsProvider>
          </DownloadsProvider>
        </CatalogProvider>
      </SettingsProvider>
    </ThemeProvider>
  </LangProvider>,
);
