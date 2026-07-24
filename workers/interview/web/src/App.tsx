import { useState } from "react";
import { KeyGate } from "./screens/KeyGate";
import { Chat } from "./screens/Chat";

export default function App() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  return sessionId ? <Chat sessionId={sessionId} /> : <KeyGate onEnter={setSessionId} />;
}
