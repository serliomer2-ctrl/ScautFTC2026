import React from 'react';

/** Yöneticiden gelen okunmamış mesajları gösteren kutu. */
export default function Inbox({ messages, onClose }) {
  if (!messages?.length) return null;
  const fmt = (iso) => {
    try {
      return new Date(iso).toLocaleString('tr', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-black/80 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Yönetici mesajları">
      <div className="card grid w-full max-w-md gap-3">
        <h2 className="text-xl font-extrabold">📣 Yöneticiden mesaj{messages.length > 1 ? `lar (${messages.length})` : ''}</h2>
        <div className="grid max-h-[60vh] gap-2 overflow-y-auto">
          {messages.map((m) => (
            <div key={m.id} className="grid gap-1 rounded-2xl border-2 border-line bg-raised p-3">
              <p className="whitespace-pre-wrap break-words font-medium">{m.text}</p>
              <div className="text-xs text-muted">{m.by || 'Yönetici'}{m.at ? ` · ${fmt(m.at)}` : ''}</div>
            </div>
          ))}
        </div>
        <button className="btn-primary min-h-[52px]" onClick={onClose}>Okudum</button>
      </div>
    </div>
  );
}
