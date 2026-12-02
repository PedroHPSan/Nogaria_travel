import React, { useEffect, useRef } from 'react';
import { Globe, Send, Sparkles } from 'lucide-react';
import { findSupportedModel } from '../../../services/ai/supportedModels';
import type { AiProviderConfig } from '../../../types/database.types';

export interface CopilotUiMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface AiCopilotChatPanelProps {
  activeProvider: AiProviderConfig | undefined;
  messages: CopilotUiMessage[];
  promptInput: string;
  isProcessing: boolean;
  onPromptChange: (value: string) => void;
  onSend: (textToSend?: string) => void;
}

const PRESET_PROMPTS = [
  { label: '📅 Roteiro de hoje', text: 'O que temos no roteiro de hoje?' },
  { label: '📋 Tarefas pendentes', text: 'Quais tarefas estão pendentes?' },
  { label: '✈️ Próximo voo', text: 'Quando é o próximo voo?' },
  { label: '🌦️ Clima hoje (web)', text: 'Como está o clima no destino hoje?' },
];

export const AiCopilotChatPanel: React.FC<AiCopilotChatPanelProps> = ({
  activeProvider,
  messages,
  promptInput,
  isProcessing,
  onPromptChange,
  onSend,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Sem isto a lista fica parada no topo a cada mensagem nova — o usuário
  // precisa rolar manualmente pra ver a resposta que acabou de chegar.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, isProcessing]);

  const handlePreset = (text: string) => {
    onPromptChange(text);
    onSend(text);
  };

  return (
    <div className="lg:col-span-2 glass-panel p-5 rounded-2xl border border-ink-800 flex flex-col h-[520px]">
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-ink-800">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-accent-600 flex items-center justify-center text-white font-bold shadow-md">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-ink-100">Assistente de Viagem IA</h3>
            <p className="text-[10px] text-success-400 font-semibold">
              Provedor: {activeProvider?.provider} • {activeProvider?.model_name}
            </p>
          </div>
        </div>
        <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-info-500/10 text-info-400 border border-info-500/20 flex items-center gap-1">
          <Globe className="w-3 h-3" /> Contexto + Web
        </span>
      </div>

      {activeProvider && !findSupportedModel(activeProvider.provider, activeProvider.model_name) && (
        <div className="flex items-center gap-2 mb-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300">
          O modelo "{activeProvider.model_name}" ({activeProvider.provider}) não está na lista validada — o backend usa o padrão do Gemini até você escolher um modelo suportado ao lado.
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2 no-scrollbar text-[11px]">
        {PRESET_PROMPTS.map(preset => (
          <button
            key={preset.label}
            type="button"
            onClick={() => handlePreset(preset.text)}
            className="px-2.5 py-1 rounded-lg bg-ink-900 hover:bg-ink-800 border border-ink-800 text-ink-300 transition whitespace-nowrap"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 p-2 text-xs">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                IA
              </div>
            )}
            <div
              className={`max-w-[85%] p-3 rounded-2xl whitespace-pre-line leading-relaxed ${
                m.role === 'user'
                  ? 'bg-info-600 text-white rounded-tr-none'
                  : 'bg-ink-900 border border-ink-800 text-ink-200 rounded-tl-none'
              }`}
            >
              {m.content}
              <div className="text-[9px] opacity-60 text-right mt-1">{m.timestamp}</div>
            </div>
          </div>
        ))}
        {isProcessing && (
          <div className="text-xs text-ink-400 animate-pulse flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-accent-400" />
            Processando consulta no modelo {activeProvider?.model_name}...
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form
        onSubmit={e => {
          e.preventDefault();
          onSend();
        }}
        className="pt-3 border-t border-ink-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={promptInput}
          onChange={e => onPromptChange(e.target.value)}
          placeholder="Faça uma pergunta sobre o planejamento da viagem..."
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-ink-950 border border-ink-800 text-xs text-ink-100 focus:outline-none focus:border-info-500"
        />
        <button
          type="submit"
          disabled={isProcessing || !promptInput.trim()}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-accent-600 hover:from-indigo-500 hover:to-accent-500 text-white font-bold text-xs shadow-md transition disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
