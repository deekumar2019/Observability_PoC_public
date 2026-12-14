import { useEffect, useState } from 'react';
import { EventDashboard } from './Dashboard';
import { isSupportHash } from '@/lib/support-state';
import { SupportConsole } from '@/support/SupportConsole';

function App() {
  const [support, setSupport] = useState(() => isSupportHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setSupport(isSupportHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return support ? <SupportConsole /> : <EventDashboard />;
}

export default App;
