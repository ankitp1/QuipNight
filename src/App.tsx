import { useCallback, useEffect, useState } from 'react';
import { LandingPage } from './pages/LandingPage';
import { HostPage } from './pages/HostPage';
import { PlayPage } from './pages/PlayPage';

interface RouteState {
  pathname: string;
  search: string;
}

function getRoute(): RouteState {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

export function App() {
  const [route, setRoute] = useState<RouteState>(getRoute);

  useEffect(() => {
    const onPopState = () => setRoute(getRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(getRoute());
  }, []);

  if (route.pathname.startsWith('/host')) {
    return <HostPage onNavigate={navigate} />;
  }

  if (route.pathname.startsWith('/play') || route.pathname.startsWith('/join')) {
    const params = new URLSearchParams(route.search);
    const roomParam = params.get('room') ?? undefined;
    return <PlayPage initialRoomCode={roomParam} onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
}
