import React, { useState } from 'react';
import type { CompareResponse, HistoryItem, PageId, SummariseResponse } from './types/omnia';
import { useProviders } from './hooks/useProviders';
import { useHistory } from './hooks/useHistory';
import { usePreferences } from './hooks/usePreferences';
import { AppShell } from './components/layout/AppShell';
import { Dashboard } from './pages/Dashboard';
import { ChatPage } from './pages/ChatPage';
import { ArenaPage } from './pages/ArenaPage';
import { SummarisePage } from './pages/SummarisePage';
import { AudioStudio } from './pages/AudioStudio';
import { ImageStudio } from './pages/ImageStudio';
import { VideoStudio } from './pages/VideoStudio';
import { SmartRoutePage } from './pages/SmartRoutePage';
import { ProviderHubPage } from './pages/ProviderHubPage';
import { HistoryPage } from './pages/HistoryPage';

export function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const { providers, summary, health, loading, error, refresh } = useProviders();
  const { items: history, addItem, removeItem, clearAll } = useHistory();
  const { prefs, updatePrefs } = usePreferences();

  const [reopenChat, setReopenChat] = useState<{ prompt?: string; turns?: any[] } | null>(null);
  const [reopenArena, setReopenArena] = useState<CompareResponse | null>(null);
  const [reopenSummary, setReopenSummary] = useState<{ text?: string; result?: SummariseResponse } | null>(null);

  const handleReopenHistory = (item: HistoryItem) => {
    if (item.type === 'chat') {
      setReopenChat(item.payload as { prompt?: string; turns?: any[] });
      setActivePage('chat');
    } else if (item.type === 'arena') {
      setReopenArena(item.payload as CompareResponse);
      setActivePage('arena');
    } else if (item.type === 'summarise') {
      setReopenSummary(item.payload as { text?: string; result?: SummariseResponse });
      setActivePage('summarise');
    }
  };

  return (
    <AppShell
      activePage={activePage}
      onNavigate={setActivePage}
      health={health}
      configuredCount={summary.configured}
      totalProviders={summary.total}
      historyCount={history.length}
      onRefresh={() => void refresh(false)}
      refreshing={loading}
      backendError={error}
    >
      {activePage === 'dashboard' && (
        <Dashboard
          providers={providers}
          summary={summary}
          health={health}
          history={history}
          onNavigate={setActivePage}
        />
      )}
      {activePage === 'chat' && (
        <ChatPage
          providers={providers}
          prefs={prefs}
          onUpdatePrefs={updatePrefs}
          onSaveHistory={addItem}
          reopenPayload={reopenChat}
          onClearReopen={() => setReopenChat(null)}
        />
      )}
      {activePage === 'arena' && (
        <ArenaPage
          providers={providers}
          onSaveHistory={addItem}
          reopenPayload={reopenArena}
          onClearReopen={() => setReopenArena(null)}
        />
      )}
      {activePage === 'summarise' && (
        <SummarisePage
          defaultWordLimit={prefs.defaultWordLimit}
          onSaveHistory={addItem}
          reopenPayload={reopenSummary}
          onClearReopen={() => setReopenSummary(null)}
        />
      )}
      {activePage === 'audio' && <AudioStudio providers={providers} onSaveHistory={addItem} />}
      {activePage === 'image' && <ImageStudio providers={providers} onSaveHistory={addItem} />}
      {activePage === 'video' && <VideoStudio providers={providers} onSaveHistory={addItem} />}
      {activePage === 'smartroute' && <SmartRoutePage prefs={prefs} onUpdatePrefs={updatePrefs} />}
      {activePage === 'providers' && (
        <ProviderHubPage providers={providers} onRefreshLive={() => void refresh(true)} loading={loading} />
      )}
      {activePage === 'history' && (
        <HistoryPage
          items={history}
          onReopen={handleReopenHistory}
          onDelete={removeItem}
          onClearAll={clearAll}
        />
      )}
    </AppShell>
  );
}

export default App;
