"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useMe } from "@/lib/auth";
import type { AIStatus, ChatResponse, ChatTurn } from "@/lib/types";
import { Markdown } from "./Markdown";
import { Icon } from "./Icon";

const SUGGESTIONS: Record<string, string[]> = {
  planner: ["Which orders are at risk of being late?", "Which machines are the bottleneck this week?", "Summarise the latest candidate schedule."],
  manager: ["Summarise schedules awaiting my approval.", "What are the main risks in the published plan?", "How is on-time delivery trending?"],
  supervisor: ["What should my team work on next?", "Which machines are unavailable today?", "Summarise today's progress."],
  admin: ["How many users are pending activation?", "Summarise the factory configuration.", "Which machines have upcoming maintenance?"],
};

export function Assistant({ open, onClose, status, scheduleId }: { open: boolean; onClose: () => void; status: AIStatus; scheduleId?: string }) {
  const me = useMe();
  const firstName = me.full_name.split(" ")[0];
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 250); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const send = async (text = input) => {
    const content = text.trim();
    if (!content || busy) return;
    const next: ChatTurn[] = [...messages, { role: "user", content }];
    setMessages(next); setInput(""); setBusy(true); setError(null);
    try {
      const res = await api.post<ChatResponse>("/ai/chat", { messages: next.slice(-20), schedule_id: scheduleId ?? null });
      setMessages([...next, { role: "assistant", content: res.reply }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally { setBusy(false); }
  };

  return (
    <>
      {open && <div className="assistant-scrim" onClick={onClose} />}
      <aside className={`assistant ${open ? "open" : ""}`} aria-hidden={!open} aria-label="DevPlanner AI assistant" role="complementary">
        <div className="assistant-head">
          <div><span><Icon name="spark" /></span><div><b>DevPlanner AI</b><small>{status.provider ? `${status.provider} · ${status.model}` : "Assistant"}</small></div></div>
          <div className="flex items-center gap-2">
            <button onClick={() => { setMessages([]); setError(null); }}>Clear</button>
            <button onClick={onClose} aria-label="Close assistant"><Icon name="close" /></button>
          </div>
        </div>
        <div className="assistant-body" ref={body}>
          <div className="message"><span><Icon name="spark" /></span><p>Hello, {firstName}. I can explain schedules, orders, resource availability and production risks using your company&apos;s live data. I can&apos;t change schedules or permissions.</p></div>
          {messages.map((m, i) => (
            <div className={`message ${m.role === "user" ? "user" : "ai"}`} key={i}>
              {m.role === "assistant" && <span><Icon name="spark" /></span>}
              {m.role === "assistant" ? <div className="bubble"><Markdown text={m.content} /></div> : <p>{m.content}</p>}
            </div>
          ))}
          {busy && <div className="message"><span><Icon name="spark" /></span><div className="typing" aria-label="Assistant is typing"><i /><i /><i /></div></div>}
          {error && <div className="form-error" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
          {messages.length === 0 && (
            <div className="suggestions">
              <span>Suggested questions</span>
              {(SUGGESTIONS[me.role] || SUGGESTIONS.planner).map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
            </div>
          )}
        </div>
        <form className="assistant-foot" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about production planning…" aria-label="Message" maxLength={4000} />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send message"><Icon name="send" /></button>
          </div>
          <small>Answers are generated from data you are permitted to see. Verify before acting.</small>
        </form>
      </aside>
    </>
  );
}
