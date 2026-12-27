import React, { useState, useCallback, useEffect, useRef } from 'react';
import Backdrop from './components/Backdrop.jsx';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import ExploreTab from './components/tabs/ExploreTab.jsx';
import CategoryTab from './components/tabs/CategoryTab.jsx';
import LibraryTab from './components/tabs/LibraryTab.jsx';
import SystemInfoTab from './components/tabs/SystemInfoTab.jsx';
import SettingsTab from './components/tabs/SettingsTab.jsx';
import AboutTab from './components/tabs/AboutTab.jsx';
import DownloadsPanel from './components/DownloadsPanel.jsx';
import SelectionBar from './components/SelectionBar.jsx';
import AppDetail from './components/AppDetail.jsx';
import InstallModal from './components/InstallModal.jsx';
import { useCatalog } from './context/CatalogContext.jsx';
import { useWheelSize } from './hooks/useView.js';

const SPECIAL_TABS = {
  library: LibraryTab,
  sysinfo: SystemInfoTab,
  settings: SettingsTab,
  about: AboutTab,
};

export default function App() {
  const { loading, categories } = useCatalog();
  const [activeTab, setActiveTab] = useState('explore');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef(null);

  const closeDetail = useCallback(() => setDetailId(null), []);

  // A category can disappear when the drive is rescanned — fall back to Explore
  // rather than rendering an empty page.
  useEffect(() => {
    if (loading || activeTab === 'explore' || SPECIAL_TABS[activeTab]) return;
    if (!categories.some((category) => category.id === activeTab)) setActiveTab('explore');
  }, [loading, categories, activeTab]);

  // Deep links from elsewhere in the UI (the empty-library call to action).
  useEffect(() => {
    const go = (event) => setActiveTab(event.detail);
    window.addEventListener('sf:goto-tab', go);
    return () => window.removeEventListener('sf:goto-tab', go);
  }, []);

  // Every page opens at its top. The scroller is shared between pages, so
  // without this, Settings would open halfway down because Explore was.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrolled(false);
  }, [activeTab]);

  // The header's hairline appears only once content scrolls beneath it.
  const handleScroll = useCallback((event) => {
    const next = event.currentTarget.scrollTop > 4;
    setScrolled((current) => (current === next ? current : next));
  }, []);

  const SpecialComponent = SPECIAL_TABS[activeTab];
  // Search only makes sense over the app list — a half-filled Add Application
  // form must not vanish because someone reached for the search box.
  const searchable = !SpecialComponent;
  const isSearching = searchable && searchQuery.trim().length > 0;
  useWheelSize(scrollRef, searchable);

  let content;
  if (SpecialComponent) {
    content = <SpecialComponent />;
  } else if (isSearching || activeTab === 'explore') {
    // Searching always spans the whole library — an app is findable from anywhere.
    content = <ExploreTab searchQuery={searchQuery} onInfo={setDetailId} />;
  } else {
    content = <CategoryTab categoryId={activeTab} searchQuery={searchQuery} onInfo={setDetailId} />;
  }

  return (
    <div className="app-window">
      <Backdrop section={activeTab} />

      <div className="app-shell">
        <h1 className="sr-only">Sajad Tech — سجاد تيك</h1>

        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

        <main className={`main${scrolled ? ' is-scrolled' : ''}`}>
          <TopBar
            activeTab={activeTab}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            isSearching={isSearching}
            searchable={searchable}
          />
          <div className="content" id="content-scroll" ref={scrollRef} onScroll={handleScroll}>
            {/* Keyed by page, so a new page settles in once — the one piece of
                unprompted motion in the app. Typing in the search box does not
                change the key, so results never flicker while you type. */}
            <div className="content__inner" key={activeTab}>
              {content}
            </div>
          </div>
        </main>

        <SelectionBar />
        <DownloadsPanel />
        {detailId && <AppDetail appId={detailId} onClose={closeDetail} />}
        <InstallModal />
      </div>
    </div>
  );
}
