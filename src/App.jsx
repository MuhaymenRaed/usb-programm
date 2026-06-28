import React, { useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import TitleBar from './components/TitleBar.jsx';
import TabView from './components/TabView.jsx';
import SystemInfoTab from './components/tabs/SystemInfoTab.jsx';
import SettingsTab from './components/tabs/SettingsTab.jsx';
import AboutTab from './components/tabs/AboutTab.jsx';
import InstallProgressPanel from './components/InstallProgressPanel.jsx';

// Tabs driven by the central catalog (src/data/catalog.js)
const CATALOG_TABS = new Set(['drivers', 'browsers', 'testing', 'tweaks', 'utilities', 'media']);

// Tabs with bespoke components
const SPECIAL_TABS = {
  sysinfo: SystemInfoTab,
  settings: SettingsTab,
  about: AboutTab,
};

export default function App() {
  const [activeTab, setActiveTab] = useState('drivers');
  const [searchQuery, setSearchQuery] = useState('');

  const SpecialComponent = SPECIAL_TABS[activeTab];
  // When the user is searching, results span every category — not just the
  // current tab — so an app is always findable from anywhere in the app.
  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="app-window">
      <TitleBar />

      <div className="app-shell">
        <h1 className="sr-only">Service Flash USB — Sajjad Tech software manager</h1>

        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

        <main className="main">
          <TopBar activeTab={activeTab} searchQuery={searchQuery} setSearchQuery={setSearchQuery} />
          <div className="content">
            {isSearching ? (
              <TabView searchQuery={searchQuery} searchAll />
            ) : CATALOG_TABS.has(activeTab) ? (
              <TabView tabKey={activeTab} searchQuery={searchQuery} />
            ) : SpecialComponent ? (
              <SpecialComponent searchQuery={searchQuery} />
            ) : (
              <TabView tabKey="drivers" searchQuery={searchQuery} />
            )}
          </div>
        </main>

        {/* Floating install progress panel — renders above everything else */}
        <InstallProgressPanel />
      </div>
    </div>
  );
}
