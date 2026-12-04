import { useEffect, useState } from "react";
import Home from "./Home";
import RoomPage from "./RoomPage";

function parseRoute(): { roomId: string | null } {
  const m = location.pathname.match(/^\/room\/([a-z0-9]{4,12})\/?$/i);
  return { roomId: m ? m[1].toLowerCase() : null };
}

export function navigate(path: string) {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export default function App() {
  const [route, setRoute] = useState(parseRoute);
  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  if (route.roomId) return <RoomPage key={route.roomId} roomId={route.roomId} />;
  return <Home />;
}
