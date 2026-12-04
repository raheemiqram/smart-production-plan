"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, FormError, LoadingState, Modal, SelectField, TextAreaField, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import type { AIPreset, AIProvider, AIProviderKind, AIStatus, TestResult } from "@/lib/types";

function ProviderModal({ presets, provider, onClose }: { presets: AIPreset[]; provider?: AIProvider; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const first = presets[0];
  const [f, setF] = useState({
    kind: (provider?.kind || first?.kind || "anthropic") as AIProviderKind, name: provider?.name || first?.label || "", model: provider?.model || first?.model || "",
    base_url: provider?.base_url || first?.base_url || "", api_key: "", max_output_tokens: String(provider?.max_output_tokens ?? 2000), system_prompt: provider?.system_prompt || "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preset = presets.find((p) => p.kind === f.kind);
  const pickKind = (kind: AIProviderKind) => {
    const p = presets.find((x) => x.kind === kind);
    setF({ ...f, kind, name: f.name && presets.every((x) => x.label !== f.name) ? f.name : p?.label || "", model: p?.model || "", base_url: p?.base_url || "" });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!f.name.trim()) errs.name = "Enter a display name";
    if (!f.model.trim()) errs.model = "Enter a model id";
    if (f.kind === "openai_compatible" && !/^https?:\/\//.test(f.base_url)) errs.base_url = "Enter the API base URL (http/https)";
    if (!provider && f.kind !== "openai_compatible" && !f.api_key.trim()) errs.api_key = "An API key is required";
    const tokens = Number(f.max_output_tokens);
    if (!Number.isInteger(tokens) || tokens < 1) errs.max_output_tokens = "Enter a positive whole number";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setErr(null);
    const body: Record<string, unknown> = {
      name: f.name.trim(), model: f.model.trim(), base_url: f.base_url.trim() || null, max_output_tokens: tokens, system_prompt: f.system_prompt.trim() || null,
    };
    if (f.api_key.trim()) body.api_key = f.api_key.trim();
    try {
      if (provider) await api.patch(`/ai/providers/${provider.id}`, body);
      else await api.post("/ai/providers", { ...body, kind: f.kind });
      await qc.invalidateQueries({ queryKey: ["ai-providers"] });
      toast.success(`${f.name} saved.`, "AI provider");
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal title={provider ? "Edit AI provider" : "Add AI provider"} sub="API keys are encrypted on the server and never shown again." onClose={onClose}>
      <form onSubmit={save} noValidate>
        <div className="modal-grid">
          <SelectField label="Provider" value={f.kind} disabled={!!provider} onChange={(e) => pickKind(e.target.value as AIProviderKind)} options={presets.map((p) => ({ value: p.kind, label: p.label }))} />
          <TextField label="Display name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errors.name} />
          <TextField label="Model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} error={errors.model} list="ai-models" placeholder="e.g. gpt-4o-mini" />
          <datalist id="ai-models">{preset?.models.map((m) => <option key={m} value={m} />)}</datalist>
          <TextField label="Max output tokens" type="number" min={1} value={f.max_output_tokens} onChange={(e) => setF({ ...f, max_output_tokens: e.target.value })} error={errors.max_output_tokens} />
          {(f.kind === "openai_compatible" || f.base_url) && (
            <div style={{ gridColumn: "1 / -1" }}><TextField label="Base URL" value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} error={errors.base_url} placeholder="https://…/v1" /></div>
          )}
          <div style={{ gridColumn: "1 / -1" }}>
            <TextField label="API key" type="password" autoComplete="off" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} error={errors.api_key}
              placeholder={provider ? `Leave blank to keep the current key${provider.api_key_hint ? ` (${provider.api_key_hint})` : ""}` : "Paste the provider API key"} />
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <TextAreaField label="Extra system instructions (optional)" value={f.system_prompt} onChange={(e) => setF({ ...f, system_prompt: e.target.value })} style={{ minHeight: 70 }} />
          </div>
        </div>
        <FormError message={err} />
        <div className="modal-footer"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" icon="check" loading={busy}>Save Provider</Button></div>
      </form>
    </Modal>
  );
}

export function AIProviders() {
  const qc = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<AIStatus>("/ai/status") });
  const presets = useQuery({ queryKey: ["ai-presets"], queryFn: () => api.get<AIPreset[]>("/ai/presets"), staleTime: Infinity });
  const providers = useQuery({ queryKey: ["ai-providers"], queryFn: () => api.get<AIProvider[]>("/ai/providers") });
  const [modal, setModal] = useState<{ provider?: AIProvider } | null>(null);
  const [deleting, setDeleting] = useState<AIProvider | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [tests, setTests] = useState<Record<string, TestResult | "running">>({});
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => Promise.all([["ai-providers"], ["ai-status"]].map((k) => qc.invalidateQueries({ queryKey: k })));

  const test = async (p: AIProvider) => {
    setTests((t) => ({ ...t, [p.id]: "running" }));
    try { const r = await api.post<TestResult>(`/ai/providers/${p.id}/test`); setTests((t) => ({ ...t, [p.id]: r })); }
    catch (e) { setTests((t) => ({ ...t, [p.id]: { ok: false, message: errorMessage(e) } })); }
  };
  const activate = async (p: AIProvider) => {
    setBusy(p.id);
    try { await api.post(`/ai/providers/${p.id}/activate`); await refresh(); toast.success(`${p.name} is now the active assistant provider.`); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };

  return (
    <Card>
      <CardHeader title="AI assistant providers"
        sub={status.data?.enabled ? `Assistant enabled · ${status.data.provider} · ${status.data.model}` : "Assistant disabled — add a provider and activate it to enable the assistant for your company."}
        action={<div className="flex gap-2 flex-wrap">
          {status.data?.enabled && <Button variant="danger" onClick={() => setDisabling(true)}>Disable Assistant</Button>}
          <Button icon="plus" onClick={() => setModal({})} disabled={!presets.data}>Add Provider</Button>
        </div>} />
      {providers.isLoading ? <LoadingState rows={2} /> : providers.error ? <ErrorState error={providers.error} onRetry={() => providers.refetch()} /> : !providers.data?.length ? (
        <EmptyState icon="spark" title="No AI providers configured" message="Supported: Anthropic, OpenAI and OpenAI-compatible APIs (Azure, Gemini, Groq, OpenRouter, Ollama)." />
      ) : (
        <div data-testid="ai-providers">
          {providers.data.map((p) => {
            const t = tests[p.id];
            return (
              <div className="provider-row" key={p.id}>
                <span className="state-icon"><Icon name="spark" /></span>
                <div>
                  <b>{p.name} {p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</b>
                  <small>{presets.data?.find((x) => x.kind === p.kind)?.label ?? p.kind} · {p.model}{p.base_url ? ` · ${p.base_url}` : ""}</small>
                  <small><Icon name="key" size={12} /> {p.api_key_hint ? `Key ${p.api_key_hint}` : "No API key stored"}</small>
                  {t && t !== "running" && (
                    <div className={t.ok ? "notice" : "form-error"} role={t.ok ? "status" : "alert"} style={{ marginTop: 8 }}>
                      <Icon name={t.ok ? "check" : "alert"} size={16} /><span>{t.ok ? "Connection OK" : "Connection failed"}: {t.message}</span>
                    </div>
                  )}
                </div>
                <div className="actions">
                  <Button variant="secondary" className="btn-sm" loading={t === "running"} onClick={() => test(p)}>Test Connection</Button>
                  {!p.is_active && <Button className="btn-sm" loading={busy === p.id} onClick={() => activate(p)}>Activate</Button>}
                  <button className="more-btn" onClick={() => setModal({ provider: p })} aria-label={`Edit ${p.name}`}><Icon name="edit" size={16} /></button>
                  <button className="more-btn" onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`}><Icon name="trash" size={16} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {modal && presets.data && <ProviderModal presets={presets.data} provider={modal.provider} onClose={() => setModal(null)} />}
      {deleting && <ConfirmDialog danger title="Delete AI provider?" confirmLabel="Delete" onClose={() => setDeleting(null)}
        message={<>Delete <b>{deleting.name}</b> and its stored API key?{deleting.is_active ? " The assistant will be disabled." : ""}</>}
        onConfirm={async () => { await api.del(`/ai/providers/${deleting.id}`); await refresh(); toast.success("Provider deleted."); }} />}
      {disabling && <ConfirmDialog danger title="Disable the AI assistant?" confirmLabel="Disable" onClose={() => setDisabling(false)}
        message="The assistant will be hidden for everyone in your company until a provider is activated again."
        onConfirm={async () => { await api.post("/ai/disable"); await refresh(); toast.success("AI assistant disabled."); }} />}
      <FormError message={null} />
    </Card>
  );
}
